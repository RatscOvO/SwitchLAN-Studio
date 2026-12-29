using System.ComponentModel;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Runtime.InteropServices;

namespace SwitchLAN.Desktop;

// Read the local IPv4 address mapping table. This sends no probes to peers.
internal static class LanNeighbors
{
    private const int InsufficientBuffer = 122;
    private const int NoData = 232;

    [DllImport("iphlpapi.dll", ExactSpelling = true)]
    private static extern int GetIpNetTable(IntPtr table, ref int size, [MarshalAs(UnmanagedType.Bool)] bool sorted);

    // MIB_IPNETROW has DWORD alignment on both x86 and x64.
    [StructLayout(LayoutKind.Sequential)]
    private struct Row
    {
        public uint InterfaceIndex;
        public uint MacLength;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 8)] public byte[] Mac;
        [MarshalAs(UnmanagedType.ByValArray, SizeConst = 4)] public byte[] Ip;
        public uint Type;
    }

    private sealed record Neighbor(string ip, string mac, string kind);

    public static object Capture(string localIp)
    {
        var config = GetActiveProperties(localIp);
        int index = config.GetIPv4Properties()?.Index
            ?? throw new InvalidOperationException("所选网卡没有可用的 IPv4 配置");
        var gateways = IPv4Gateways(config).Select(address => address.ToString()).ToArray();
        var neighbors = ReadRows(index, localIp);
        return new { localIp, gateways, neighbors, capturedAt = DateTimeOffset.Now };
    }

    private static IPInterfaceProperties GetActiveProperties(string localIp)
    {
        var nic = NetworkInterface.GetAllNetworkInterfaces().FirstOrDefault(n =>
            n.OperationalStatus == OperationalStatus.Up &&
            n.GetIPProperties().UnicastAddresses.Any(a => a.Address.ToString() == localIp))
            ?? throw new InvalidOperationException("所选网卡已断开或地址已变更");
        return nic.GetIPProperties();
    }

    private static IEnumerable<IPAddress> IPv4Gateways(IPInterfaceProperties config) =>
        config.GatewayAddresses.Select(g => g.Address)
            .Where(ip => ip.AddressFamily == AddressFamily.InterNetwork && !ip.Equals(IPAddress.Any))
            .Distinct();

    internal static async Task<object> PingGatewayAsync(string localIp, string gateway)
    {
        var config = GetActiveProperties(localIp);
        var target = IPv4Gateways(config).FirstOrDefault(ip => ip.ToString() == gateway)
            ?? throw new InvalidOperationException("默认网关已变更，请刷新邻居表");
        using var ping = new Ping();
        var samples = new long?[5];
        for (int i = 0; i < samples.Length; i++)
        {
            if (i > 0) await Task.Delay(120);
            var result = await ping.SendPingAsync(target, 700);
            if (result.Status == IPStatus.Success) samples[i] = result.RoundtripTime;
        }

        return new { localIp, gateway, samples, capturedAt = DateTimeOffset.Now };
    }

    private static List<Neighbor> ReadRows(int index, string localIp)
    {
        int size = 0;
        var result = GetIpNetTable(IntPtr.Zero, ref size, false);
        var rows = new List<Neighbor>();
        // The table can grow between the length query and the read.
        for (int attempt = 0; attempt < 3 && result == InsufficientBuffer; attempt++)
        {
            if (size < 4 || size > 16 * 1024 * 1024)
                throw new InvalidOperationException("邻居表长度超出可读取范围");
            int capacity = size;
            var table = Marshal.AllocHGlobal(capacity);
            try
            {
                result = GetIpNetTable(table, ref size, false);
                if (result != 0) continue;
                int count = Marshal.ReadInt32(table);
                int stride = Marshal.SizeOf<Row>();
                if (count < 0 || count > (capacity - 4) / stride)
                    throw new InvalidOperationException("Windows 返回的邻居表长度无效");
                for (int i = 0; i < count; i++)
                {
                    var row = Marshal.PtrToStructure<Row>(IntPtr.Add(table, 4 + i * stride));
                    if (row.InterfaceIndex != index || row.Type is not (3 or 4) ||
                        row.MacLength is 0 or > 8 || row.Ip[0] is 0 or 127 or >= 224 ||
                        (row.Mac[0] & 1) != 0) continue;
                    var mac = row.Mac.AsSpan(0, (int)row.MacLength).ToArray();
                    if (mac.All(b => b == 0)) continue;
                    var ip = new IPAddress(row.Ip).ToString();
                    if (ip != localIp)
                        rows.Add(new Neighbor(ip, BitConverter.ToString(mac), row.Type == 3 ? "dynamic" : "static"));
                }
            }
            finally { Marshal.FreeHGlobal(table); }
        }
        if (result != 0 && result != NoData) throw new Win32Exception(result);
        return rows;
    }
}
