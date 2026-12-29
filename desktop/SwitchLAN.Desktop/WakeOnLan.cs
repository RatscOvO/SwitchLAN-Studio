using System.Net;
using System.Net.Sockets;
using System.Text.RegularExpressions;

namespace SwitchLAN.Desktop;

internal static class WakeOnLan
{
    public static async Task<object> SendAsync(string mac, string localIp)
    {
        var source = LanDeviceTools.GetSource(localIp);
        var packet = CreatePacket(mac);
        var addresses = new List<IPAddress>();
        if (source.PrefixLength is > 0 and < 31)
            addresses.Add(LanDeviceTools.ToAddress(source.Network | ~source.Mask));
        addresses.Add(IPAddress.Broadcast);

        using var udp = new UdpClient(new IPEndPoint(source.Ip, 0)) { EnableBroadcast = true };
        var sends = new List<object>();
        var sent = 0;
        foreach (var address in addresses)
        {
            try
            {
                using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(2));
                await udp.SendAsync(packet.AsMemory(), new IPEndPoint(address, 9), timeout.Token);
                sent++;
                sends.Add(new { address = address.ToString(), sent = true });
            }
            catch (Exception ex) when (ex is SocketException or OperationCanceledException)
            {
                sends.Add(new { address = address.ToString(), sent = false });
            }
        }
        string status = sent switch {
            0 => "广播发送失败",
            1 when sends.Count > 1 => "已发送到 1 个广播地址，另一个发送失败",
            _ => "已发送唤醒包"
        };
        return new { sent, sends, message = status + "。目标的有线网卡及 BIOS/UEFI 需支持并启用 WOL，是否唤醒请观察设备。" };
    }

    internal static byte[] CreatePacket(string mac)
    {
        if (!Regex.IsMatch(mac, "\\A[0-9A-Fa-f]{12}\\z"))
            throw new InvalidOperationException("MAC 需要 12 位十六进制字符");
        var address = Convert.FromHexString(mac);
        if ((address[0] & 1) != 0 || address.All(value => value == 0))
            throw new InvalidOperationException("需要有效的单播 MAC 地址");

        var packet = new byte[102];
        Array.Fill(packet, (byte)0xff, 0, 6);
        for (int i = 6; i < packet.Length; i += address.Length)
            address.CopyTo(packet, i);
        return packet;
    }
}
