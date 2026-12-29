using System.Buffers.Binary;
using System.Diagnostics;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace SwitchLAN.Desktop;

internal static class LanDeviceTools
{
    private static readonly int[] ServicePorts = [80, 443, 5000, 5001, 3389, 22];

    internal sealed record Source(IPAddress Ip, int PrefixLength, uint Mask, uint Network);

    internal static Source GetSource(string localIp)
    {
        var source = ParsePrivateIPv4(localIp);
        var unicast = NetworkInterface.GetAllNetworkInterfaces()
            .Where(n => n.OperationalStatus == OperationalStatus.Up)
            .SelectMany(n => n.GetIPProperties().UnicastAddresses)
            .FirstOrDefault(entry => entry.Address.Equals(source))
            ?? throw new InvalidOperationException("所选网卡地址已失效，请刷新");
        int prefix = unicast.PrefixLength;
        uint mask = prefix == 0 ? 0 : uint.MaxValue << (32 - prefix);
        return new(source, prefix, mask, Number(source) & mask);
    }

    private static IPAddress ParsePrivateIPv4(string text)
    {
        if (!IPAddress.TryParse(text, out var address) || address.AddressFamily != AddressFamily.InterNetwork ||
            !string.Equals(address.ToString(), text, StringComparison.Ordinal))
            throw new InvalidOperationException("需要标准 IPv4 地址");
        var bytes = address.GetAddressBytes();
        if (bytes[0] != 10 && !(bytes[0] == 192 && bytes[1] == 168) &&
            !(bytes[0] == 172 && bytes[1] is >= 16 and <= 31))
            throw new InvalidOperationException("设备工具仅用于私有 IPv4");
        return address;
    }

    private static uint Number(IPAddress address) =>
        BinaryPrimitives.ReadUInt32BigEndian(address.GetAddressBytes());

    internal static IPAddress ToAddress(uint value)
    {
        var bytes = new byte[4];
        BinaryPrimitives.WriteUInt32BigEndian(bytes, value);
        return new IPAddress(bytes);
    }

    private static IPAddress GetPeer(Source source, string ip)
    {
        var peer = ParsePrivateIPv4(ip);
        uint number = Number(peer);
        if (source.Ip.Equals(peer) || (number & source.Mask) != source.Network ||
            (number >> 8) != (Number(source.Ip) >> 8) ||
            (source.PrefixLength < 31 && (number == source.Network || number == (source.Network | ~source.Mask))))
            throw new InvalidOperationException("请选择所选网卡同一子网、同一 /24 范围内的另一台设备");
        return peer;
    }

    public static async Task<int[]> ProbeAsync(string ip, string localIp)
    {
        var source = GetSource(localIp);
        var peer = GetPeer(source, ip);
        var checks = await Task.WhenAll(ServicePorts.Select(async port => {
            using var client = new TcpClient(new IPEndPoint(source.Ip, 0));
            using var timeout = new CancellationTokenSource(TimeSpan.FromMilliseconds(1000));
            try
            {
                await client.ConnectAsync(peer, port, timeout.Token);
                return true;
            }
            catch (Exception ex) when (ex is SocketException or OperationCanceledException)
            {
                return false;
            }
        }));
        return ServicePorts.Where((_, i) => checks[i]).ToArray();
    }

    public static void Open(string ip, string localIp, int port)
    {
        var peer = GetPeer(GetSource(localIp), ip);
        if (port == 3389)
        {
            var process = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "mstsc.exe"))
                { UseShellExecute = false };
            process.ArgumentList.Add("/v:" + peer);
            Process.Start(process)?.Dispose();
            return;
        }
        if (port == 22)
        {
            var wtPath = Path.Combine(
                Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
                "Microsoft", "WindowsApps", "wt.exe");
            if (File.Exists(wtPath))
            {
                var wt = new ProcessStartInfo(wtPath) { UseShellExecute = false };
                wt.ArgumentList.Add("new-tab");
                wt.ArgumentList.Add("ssh");
                wt.ArgumentList.Add(peer.ToString());
                Process.Start(wt)?.Dispose();
            }
            else
            {
                var cmd = new ProcessStartInfo(Path.Combine(Environment.SystemDirectory, "cmd.exe"))
                    { UseShellExecute = false };
                cmd.ArgumentList.Add("/k");
                cmd.ArgumentList.Add("ssh");
                cmd.ArgumentList.Add(peer.ToString());
                Process.Start(cmd)?.Dispose();
            }
            return;
        }

        string scheme = port switch {
            80 or 5000 => "http",
            443 or 5001 => "https",
            _ => throw new InvalidOperationException("该服务不支持快捷打开")
        };
        var uri = new UriBuilder(scheme, peer.ToString(), port).Uri.AbsoluteUri;
        Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true })?.Dispose();
    }
}
