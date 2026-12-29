using System.Collections.Concurrent;
using System.Net;
using System.Net.Sockets;
using System.Text;
using System.Text.RegularExpressions;

namespace SwitchLAN.Desktop;

/// <summary>
/// Bounded read-only LAN service discovery via SSDP (UDP 1900) and mDNS (UDP 5353).
/// Helps identify Apple/AirPlay devices, printers, NAS boxes, routers and smart TVs
/// on the selected private /24 subnet without credentials or intrusive port sweeps.
/// </summary>
internal static class LanServiceDiscovery
{
    internal sealed class DiscoveryHint
    {
        public string HostHint { get; set; } = "";
        public HashSet<string> Services { get; } = new(StringComparer.OrdinalIgnoreCase);
        public string DeviceTypeHint { get; set; } = "";
    }

    private static readonly IPAddress SsdpGroup = IPAddress.Parse("239.255.255.250");
    private static readonly IPAddress MdnsGroup = IPAddress.Parse("224.0.0.251");

    public static async Task<Dictionary<string, DiscoveryHint>> DiscoverAsync(IPAddress localIp, CancellationToken ct)
    {
        var map = new ConcurrentDictionary<string, DiscoveryHint>(StringComparer.Ordinal);
        var o = localIp.GetAddressBytes();
        bool Same24(IPAddress addr)
        {
            var b = addr.GetAddressBytes();
            return b.Length == 4 && b[0] == o[0] && b[1] == o[1] && b[2] == o[2] && !addr.Equals(localIp);
        }

        DiscoveryHint GetOrAdd(IPAddress addr) => map.GetOrAdd(addr.ToString(), _ => new DiscoveryHint());

        await Task.WhenAll(
            DiscoverSsdpAsync(localIp, Same24, GetOrAdd, ct),
            DiscoverMdnsAsync(localIp, Same24, GetOrAdd, ct));

        return new Dictionary<string, DiscoveryHint>(map, StringComparer.Ordinal);
    }

    private static async Task DiscoverSsdpAsync(
        IPAddress localIp,
        Func<IPAddress, bool> same24,
        Func<IPAddress, DiscoveryHint> getHint,
        CancellationToken ct)
    {
        try
        {
            using var udp = new UdpClient(new IPEndPoint(localIp, 0));
            const string msearch =
                "M-SEARCH * HTTP/1.1\r\n" +
                "HOST: 239.255.255.250:1900\r\n" +
                "MAN: \"ssdp:discover\"\r\n" +
                "MX: 1\r\n" +
                "ST: ssdp:all\r\n\r\n";
            var payload = Encoding.ASCII.GetBytes(msearch);
            await udp.SendAsync(payload, new IPEndPoint(SsdpGroup, 1900), ct);

            using var timer = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timer.CancelAfter(1050);
            while (!timer.IsCancellationRequested)
            {
                UdpReceiveResult res;
                try { res = await udp.ReceiveAsync(timer.Token); }
                catch (OperationCanceledException) { break; }
                catch (SocketException) { break; }

                if (!same24(res.RemoteEndPoint.Address)) continue;
                var text = Encoding.UTF8.GetString(res.Buffer);
                var hint = getHint(res.RemoteEndPoint.Address);
                hint.Services.Add("UPnP");

                var serverMatch = Regex.Match(text, @"(?im)^SERVER:\s*(.+)$");
                var stMatch = Regex.Match(text, @"(?im)^ST:\s*(.+)$");
                var combined = ((serverMatch.Success ? serverMatch.Groups[1].Value : "") + " " +
                                (stMatch.Success ? stMatch.Groups[1].Value : "")).ToLowerInvariant();

                if (combined.Contains("internetgatewaydevice") || combined.Contains("wanipconnection") || combined.Contains("router"))
                {
                    hint.Services.Add("路由器");
                    if (string.IsNullOrEmpty(hint.DeviceTypeHint)) hint.DeviceTypeHint = "router";
                }
                if (combined.Contains("synology") || combined.Contains("qnap") || combined.Contains("nas") || combined.Contains("mediaserver"))
                {
                    hint.Services.Add("媒体/NAS");
                    if (string.IsNullOrEmpty(hint.DeviceTypeHint) && (combined.Contains("synology") || combined.Contains("qnap") || combined.Contains("nas")))
                        hint.DeviceTypeHint = "nas";
                }
                if (combined.Contains("dlna") || combined.Contains("mediarenderer") || combined.Contains("dial-multiscreen") || combined.Contains("tv"))
                {
                    hint.Services.Add("投屏/TV");
                }
                if (combined.Contains("printer") || combined.Contains("printbasic"))
                {
                    hint.Services.Add("打印机");
                }
            }
        }
        catch { }
    }

    private static async Task DiscoverMdnsAsync(
        IPAddress localIp,
        Func<IPAddress, bool> same24,
        Func<IPAddress, DiscoveryHint> getHint,
        CancellationToken ct)
    {
        try
        {
            using var udp = new UdpClient(new IPEndPoint(localIp, 0));
            string[] queries =
            [
                "_services._dns-sd._udp.local",
                "_airplay._tcp.local",
                "_smb._tcp.local",
                "_ipp._tcp.local",
                "_googlecast._tcp.local",
                "_http._tcp.local"
            ];
            var ep = new IPEndPoint(MdnsGroup, 5353);
            foreach (var q in queries)
            {
                var pkt = BuildMdnsPtrQuery(q);
                try { await udp.SendAsync(pkt, ep, ct); } catch { }
            }

            using var timer = CancellationTokenSource.CreateLinkedTokenSource(ct);
            timer.CancelAfter(1050);
            while (!timer.IsCancellationRequested)
            {
                UdpReceiveResult res;
                try { res = await udp.ReceiveAsync(timer.Token); }
                catch (OperationCanceledException) { break; }
                catch (SocketException) { break; }

                if (!same24(res.RemoteEndPoint.Address)) continue;
                var hint = getHint(res.RemoteEndPoint.Address);
                hint.Services.Add("mDNS");

                var ascii = ExtractPrintableAscii(res.Buffer);
                var lower = ascii.ToLowerInvariant();
                if (lower.Contains("_airplay") || lower.Contains("_raop") || lower.Contains("_companion-link"))
                    hint.Services.Add("AirPlay/Apple");
                if (lower.Contains("_smb._tcp"))
                    hint.Services.Add("SMB");
                if (lower.Contains("_ipp._tcp") || lower.Contains("_printer._tcp"))
                    hint.Services.Add("打印机");
                if (lower.Contains("_googlecast"))
                    hint.Services.Add("Chromecast");
                if (lower.Contains("_ssh._tcp"))
                    hint.Services.Add("SSH");
                if (lower.Contains("_http._tcp"))
                    hint.Services.Add("Web");

                var localMatch = Regex.Match(ascii, @"([A-Za-z0-9][A-Za-z0-9\-_]{1,40})\.local\b");
                if (localMatch.Success && string.IsNullOrEmpty(hint.HostHint))
                {
                    var candidate = localMatch.Groups[1].Value;
                    if (!candidate.StartsWith("_", StringComparison.Ordinal) &&
                        !candidate.Equals("tcp", StringComparison.OrdinalIgnoreCase) &&
                        !candidate.Equals("udp", StringComparison.OrdinalIgnoreCase))
                    {
                        hint.HostHint = candidate + ".local";
                    }
                }
            }
        }
        catch { }
    }

    private static byte[] BuildMdnsPtrQuery(string name)
    {
        using var ms = new MemoryStream();
        // DNS header: ID=0, Flags=0, QDCOUNT=1
        ms.Write([0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
        foreach (var label in name.Split('.', StringSplitOptions.RemoveEmptyEntries))
        {
            var bytes = Encoding.ASCII.GetBytes(label);
            ms.WriteByte((byte)bytes.Length);
            ms.Write(bytes);
        }
        ms.WriteByte(0x00);
        // QTYPE = PTR (12), QCLASS = IN + QU bit (0x8001)
        ms.Write([0x00, 0x0C, 0x80, 0x01]);
        return ms.ToArray();
    }

    private static string ExtractPrintableAscii(byte[] buffer)
    {
        var sb = new StringBuilder(buffer.Length);
        foreach (byte b in buffer)
        {
            if (b is >= 32 and <= 126) sb.Append((char)b);
            else sb.Append('.');
        }
        return sb.ToString();
    }
}
