using System.Buffers.Binary;
using System.Collections.Concurrent;
using System.Diagnostics;
using System.Net;
using System.Net.Http;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Text;
using System.Text.Json;
using Microsoft.Win32;

namespace SwitchLAN.Desktop;

/// <summary>
/// Native Windows network diagnostics, geolocation-aware nearby DNS discovery/benchmarking
/// (using genuine RFC 1035 UDP/53 wire queries), traceroute, host/port probe and quick repair tools.
/// Read-only probes run without elevation; interface DNS changes go through the reviewed UAC helper.
/// </summary>
internal static class NetworkToolbox
{
    private static readonly HttpClient GeoHttp = CreateHttpClient();

    private static HttpClient CreateHttpClient()
    {
        var handler = new HttpClientHandler
        {
            AutomaticDecompression = DecompressionMethods.GZip | DecompressionMethods.Deflate,
            UseProxy = true
        };
        var client = new HttpClient(handler)
        {
            Timeout = TimeSpan.FromMilliseconds(3800)
        };
        client.DefaultRequestHeaders.UserAgent.ParseAdd("SwitchLAN-Studio/1.9.2");
        return client;
    }

    internal sealed record AdapterDnsInfo(
        string Name,
        string Description,
        int InterfaceIndex,
        string Status,
        string Type,
        long SpeedMbps,
        string Mac,
        string Ipv4,
        string SubnetMask,
        string Gateway,
        string[] DnsServers,
        bool IsDhcpEnabled,
        bool HasGateway);

    internal sealed record GeoLocationInfo(
        bool Resolved,
        string Country,
        string CountryCode,
        string Region,
        string City,
        string Isp,
        string IspKey,
        string RegionKey,
        string PublicIp,
        string Source,
        string Note);

    internal sealed record DnsCandidate(
        string Ip,
        string Name,
        string Provider,
        string Region,
        string Category, // "current" | "nearby" | "domestic" | "global" | "custom"
        string Tag,
        string? CompanionIp,
        bool NearbyRecommended,
        bool IsCurrent);

    internal sealed record DnsBenchRow(
        string Ip,
        string Name,
        string Provider,
        string Region,
        string Category,
        string Tag,
        string? CompanionIp,
        bool NearbyRecommended,
        bool IsCurrent,
        bool Reachable,
        double? AvgMs,
        double? MinMs,
        double? MaxMs,
        int SuccessCount,
        int TotalQueries,
        int SuccessRate,
        string SampleAnswer,
        string StatusText,
        int Score);

    internal sealed record DnsBenchmarkReport(
        string CapturedAt,
        AdapterDnsInfo? Adapter,
        GeoLocationInfo Location,
        string Scope,
        string[] CurrentDns,
        double? CurrentBestMs,
        DnsBenchRow? RecommendedPrimary,
        DnsBenchRow? RecommendedSecondary,
        double? SpeedupMs,
        int? SpeedupPercent,
        DnsBenchRow[] Results,
        int DurationMs);

    internal sealed record DiagStepResult(
        string Id,
        string Label,
        string Status, // "ok" | "warn" | "fail" | "info"
        string Summary,
        string Detail,
        double? LatencyMs,
        Dictionary<string, object?> Metrics);

    internal sealed record DiagActionHint(
        string Id,
        string Label,
        string Description,
        string TargetAction,
        string Severity);

    internal sealed record DiagnosticReport(
        string CapturedAt,
        int Score,
        string Grade, // "excellent" | "good" | "degraded" | "broken"
        string Headline,
        string RootCause,
        string RootCauseStep,
        AdapterDnsInfo? Adapter,
        DiagStepResult[] Steps,
        DiagActionHint[] Actions,
        int DurationMs);

    internal sealed record TraceHop(
        int Hop,
        string Ip,
        string Hostname,
        double? RttMs,
        int Received,
        int Sent,
        string Status,
        string Tag);

    internal sealed record TraceReport(
        string Target,
        string ResolvedIp,
        bool Reached,
        TraceHop[] Hops,
        int DurationMs);

    internal sealed record HostProbeReport(
        string Host,
        string[] ResolvedIps,
        double? DnsMs,
        bool DnsOk,
        int PingSent,
        int PingReceived,
        double? PingAvgMs,
        double? PingMinMs,
        double? PingMaxMs,
        double? PingJitterMs,
        int? TcpPort,
        bool? TcpOpen,
        double? TcpMs,
        string Summary);

    // -------------------------------------------------------------------------
    // 1. Network Adapters & System Overview
    // -------------------------------------------------------------------------

    public static AdapterDnsInfo[] ListAdapters()
    {
        var list = new List<AdapterDnsInfo>();
        foreach (var nic in NetworkInterface.GetAllNetworkInterfaces())
        {
            if (nic.NetworkInterfaceType is NetworkInterfaceType.Loopback or NetworkInterfaceType.Tunnel)
                continue;
            if (nic.OperationalStatus != OperationalStatus.Up)
                continue;

            IPInterfaceProperties props;
            try { props = nic.GetIPProperties(); }
            catch { continue; }

            var ipv4Info = props.UnicastAddresses
                .FirstOrDefault(u => u.Address.AddressFamily == AddressFamily.InterNetwork
                                     && !IPAddress.IsLoopback(u.Address)
                                     && !u.Address.ToString().StartsWith("169.254.", StringComparison.Ordinal));
            if (ipv4Info is null) continue;

            int ifIndex = 0;
            bool dhcp = false;
            try
            {
                var v4Props = props.GetIPv4Properties();
                ifIndex = v4Props.Index;
                dhcp = v4Props.IsDhcpEnabled;
            }
            catch { }

            var gateway = props.GatewayAddresses
                .Select(g => g.Address)
                .FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork && !a.Equals(IPAddress.Any))
                ?.ToString() ?? string.Empty;

            var dns = props.DnsAddresses
                .Where(a => a.AddressFamily == AddressFamily.InterNetwork)
                .Select(a => a.ToString())
                .Distinct(StringComparer.Ordinal)
                .ToArray();

            var macBytes = nic.GetPhysicalAddress().GetAddressBytes();
            var mac = macBytes.Length == 6
                ? string.Join(":", macBytes.Select(b => b.ToString("X2")))
                : string.Empty;

            long speedMbps = nic.Speed > 0 ? nic.Speed / 1_000_000L : 0;

            list.Add(new AdapterDnsInfo(
                Name: nic.Name,
                Description: nic.Description,
                InterfaceIndex: ifIndex,
                Status: nic.OperationalStatus.ToString(),
                Type: nic.NetworkInterfaceType.ToString(),
                SpeedMbps: speedMbps,
                Mac: mac,
                Ipv4: ipv4Info.Address.ToString(),
                SubnetMask: ipv4Info.IPv4Mask?.ToString() ?? string.Empty,
                Gateway: gateway,
                DnsServers: dns,
                IsDhcpEnabled: dhcp,
                HasGateway: !string.IsNullOrWhiteSpace(gateway)));
        }

        return list
            .OrderByDescending(a => a.HasGateway)
            .ThenByDescending(a => a.DnsServers.Length > 0)
            .ThenBy(a => a.Description.Contains("Virtual", StringComparison.OrdinalIgnoreCase)
                      || a.Description.Contains("Hyper-V", StringComparison.OrdinalIgnoreCase)
                      || a.Description.Contains("VMware", StringComparison.OrdinalIgnoreCase)
                      || a.Name.Contains("vEthernet", StringComparison.OrdinalIgnoreCase) ? 1 : 0)
            .ThenByDescending(a => a.SpeedMbps)
            .ToArray();
    }

    public static AdapterDnsInfo? ResolveAdapter(string? interfaceNameOrIp)
    {
        var all = ListAdapters();
        if (all.Length == 0) return null;
        if (!string.IsNullOrWhiteSpace(interfaceNameOrIp))
        {
            var match = all.FirstOrDefault(a =>
                string.Equals(a.Name, interfaceNameOrIp, StringComparison.OrdinalIgnoreCase) ||
                string.Equals(a.Ipv4, interfaceNameOrIp, StringComparison.OrdinalIgnoreCase));
            if (match is not null) return match;
        }
        return all[0];
    }

    // -------------------------------------------------------------------------
    // 2. Geolocation Detection & Nearby DNS Catalog
    // -------------------------------------------------------------------------

    public static async Task<GeoLocationInfo> DetectLocationAsync(CancellationToken ct = default)
    {
        // Try multiple lightweight, zero-key public IP geolocation endpoints with strict timeouts.
        // Never fails the workflow: gracefully falls back to offline/local inference.
        var providers = new Func<CancellationToken, Task<GeoLocationInfo?>>[]
        {
            TryIpApiComAsync,
            TryIpSbAsync,
            TryIpWhoIsAsync
        };

        foreach (var probe in providers)
        {
            if (ct.IsCancellationRequested) break;
            try
            {
                var info = await probe(ct);
                if (info is not null && info.Resolved)
                    return info;
            }
            catch
            {
                // Try next geolocation source.
            }
        }

        return new GeoLocationInfo(
            Resolved: false,
            Country: "本地网络",
            CountryCode: "CN",
            Region: "自动推断",
            City: "未获取公网定位",
            Isp: "未知运营商",
            IspKey: "generic",
            RegionKey: "generic",
            PublicIp: string.Empty,
            Source: "offline-fallback",
            Note: "未能访问公网定位接口（可能离线或超时），已自动使用全国低延迟公共 DNS 与本地网关 DNS 进行扫描。");
    }

    private static async Task<GeoLocationInfo?> TryIpApiComAsync(CancellationToken ct)
    {
        using var resp = await GeoHttp.GetAsync("http://ip-api.com/json/?lang=zh-CN&fields=status,country,countryCode,regionName,city,isp,org,query", ct);
        if (!resp.IsSuccessStatusCode) return null;
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        var r = doc.RootElement;
        if (GetJsonString(r, "status") != "success") return null;

        var country = GetJsonString(r, "country");
        var code = GetJsonString(r, "countryCode");
        var region = GetJsonString(r, "regionName");
        var city = GetJsonString(r, "city");
        var isp = FirstNonEmpty(GetJsonString(r, "isp"), GetJsonString(r, "org"));
        var ip = GetJsonString(r, "query");

        return BuildGeoInfo(country, code, region, city, isp, ip, "ip-api.com");
    }

    private static async Task<GeoLocationInfo?> TryIpSbAsync(CancellationToken ct)
    {
        using var resp = await GeoHttp.GetAsync("https://api.ip.sb/geoip", ct);
        if (!resp.IsSuccessStatusCode) return null;
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        var r = doc.RootElement;
        var ip = GetJsonString(r, "ip");
        if (string.IsNullOrWhiteSpace(ip)) return null;

        var country = GetJsonString(r, "country");
        var code = GetJsonString(r, "country_code");
        var region = GetJsonString(r, "region");
        var city = GetJsonString(r, "city");
        var isp = FirstNonEmpty(GetJsonString(r, "isp"), GetJsonString(r, "organization"));

        return BuildGeoInfo(country, code, region, city, isp, ip, "ip.sb");
    }

    private static async Task<GeoLocationInfo?> TryIpWhoIsAsync(CancellationToken ct)
    {
        using var resp = await GeoHttp.GetAsync("https://ipwho.is/", ct);
        if (!resp.IsSuccessStatusCode) return null;
        using var doc = JsonDocument.Parse(await resp.Content.ReadAsStringAsync(ct));
        var r = doc.RootElement;
        if (r.TryGetProperty("success", out var okEl) && okEl.ValueKind == JsonValueKind.False)
            return null;

        var ip = GetJsonString(r, "ip");
        if (string.IsNullOrWhiteSpace(ip)) return null;

        var country = GetJsonString(r, "country");
        var code = GetJsonString(r, "country_code");
        var region = GetJsonString(r, "region");
        var city = GetJsonString(r, "city");
        var isp = string.Empty;
        if (r.TryGetProperty("connection", out var conn) && conn.ValueKind == JsonValueKind.Object)
            isp = FirstNonEmpty(GetJsonString(conn, "isp"), GetJsonString(conn, "org"));

        return BuildGeoInfo(country, code, region, city, isp, ip, "ipwho.is");
    }

    private static GeoLocationInfo BuildGeoInfo(string country, string code, string region, string city, string isp, string ip, string source)
    {
        var ispKey = ClassifyIsp(isp);
        var regionKey = ClassifyRegion(region + " " + city, code);
        var ispLabel = ispKey switch
        {
            "telecom" => string.IsNullOrWhiteSpace(isp) ? "中国电信" : $"中国电信 ({isp})",
            "unicom" => string.IsNullOrWhiteSpace(isp) ? "中国联通" : $"中国联通 ({isp})",
            "mobile" => string.IsNullOrWhiteSpace(isp) ? "中国移动" : $"中国移动 ({isp})",
            "cernet" => string.IsNullOrWhiteSpace(isp) ? "中国教育网 CERNET" : $"教育网 ({isp})",
            _ => string.IsNullOrWhiteSpace(isp) ? "常规宽带" : isp
        };

        return new GeoLocationInfo(
            Resolved: true,
            Country: string.IsNullOrWhiteSpace(country) ? "未知" : country,
            CountryCode: string.IsNullOrWhiteSpace(code) ? "CN" : code.ToUpperInvariant(),
            Region: string.IsNullOrWhiteSpace(region) ? "未知地区" : region,
            City: string.IsNullOrWhiteSpace(city) ? region : city,
            Isp: ispLabel,
            IspKey: ispKey,
            RegionKey: regionKey,
            PublicIp: ip,
            Source: source,
            Note: $"已根据当前出口定位到 {FirstNonEmpty(city, region, country)}，优先纳入就近运营商与同区域低延迟 DNS 节点。");
    }

    private static string ClassifyIsp(string isp)
    {
        var s = (isp ?? string.Empty).ToLowerInvariant();
        if (s.Contains("telecom") || s.Contains("chinanet") || s.Contains("电信") || s.Contains("ctnet"))
            return "telecom";
        if (s.Contains("unicom") || s.Contains("cnc") || s.Contains("联通") || s.Contains("china169"))
            return "unicom";
        if (s.Contains("mobile") || s.Contains("cmcc") || s.Contains("cmnet") || s.Contains("移动") || s.Contains("tietong") || s.Contains("铁通"))
            return "mobile";
        if (s.Contains("cernet") || s.Contains("education") || s.Contains("university") || s.Contains("教育"))
            return "cernet";
        return "generic";
    }

    private static string ClassifyRegion(string text, string countryCode)
    {
        if (!string.Equals(countryCode, "CN", StringComparison.OrdinalIgnoreCase) &&
            !string.IsNullOrWhiteSpace(countryCode))
        {
            return countryCode.ToUpperInvariant() is "HK" or "TW" or "MO" or "SG" or "JP" or "KR"
                ? "ap"
                : "intl";
        }
        var s = (text ?? string.Empty).ToLowerInvariant();
        if (ContainsAny(s, "北京", "beijing", "天津", "tianjin", "河北", "hebei", "山西", "shanxi", "内蒙古")) return "north";
        if (ContainsAny(s, "上海", "shanghai", "江苏", "jiangsu", "南京", "苏州", "浙江", "zhejiang", "杭州", "宁波", "安徽", "anhui", "福建", "fujian", "福州", "厦门", "山东", "shandong", "济南", "青岛")) return "east";
        if (ContainsAny(s, "广东", "guangdong", "广州", "深圳", "guangzhou", "shenzhen", "广西", "guangxi", "海南", "hainan")) return "south";
        if (ContainsAny(s, "四川", "sichuan", "成都", "chengdu", "重庆", "chongqing", "云南", "贵州", "陕西", "shaanxi", "西安", "xian")) return "west";
        if (ContainsAny(s, "湖北", "hubei", "武汉", "wuhan", "湖南", "hunan", "长沙", "河南", "henan", "郑州", "江西")) return "central";
        if (ContainsAny(s, "辽宁", "吉林", "黑龙江", "沈阳", "大连", "哈尔滨")) return "northeast";
        return "generic";
    }

    private static bool ContainsAny(string haystack, params string[] needles) =>
        needles.Any(n => haystack.Contains(n, StringComparison.OrdinalIgnoreCase));

    public static List<DnsCandidate> BuildDnsCandidates(
        GeoLocationInfo loc,
        AdapterDnsInfo? adapter,
        string scope, // "auto" | "domestic" | "all"
        IEnumerable<string>? customIps = null)
    {
        var seen = new HashSet<string>(StringComparer.Ordinal);
        var list = new List<DnsCandidate>();

        void Add(string ip, string name, string provider, string region, string category, string tag,
                 string? companion = null, bool nearby = false, bool isCurrent = false)
        {
            if (!TryParseValidDnsIp(ip, out var clean)) return;
            if (!seen.Add(clean)) return;
            list.Add(new DnsCandidate(clean, name, provider, region, category, tag, companion, nearby, isCurrent));
        }

        var currentSet = new HashSet<string>(adapter?.DnsServers ?? Array.Empty<string>(), StringComparer.Ordinal);

        // 1. Current active DNS servers & local gateway DNS (as comparison baseline)
        if (adapter is not null)
        {
            foreach (var cur in adapter.DnsServers)
            {
                bool isGw = string.Equals(cur, adapter.Gateway, StringComparison.Ordinal);
                Add(cur,
                    isGw ? "当前路由器 / 网关 DNS" : "当前网卡正在使用的 DNS",
                    isGw ? "本地网关转发" : "本机当前配置",
                    "本机当前",
                    "current",
                    "当前使用",
                    null,
                    nearby: isGw,
                    isCurrent: true);
            }
            if (!string.IsNullOrWhiteSpace(adapter.Gateway) && !currentSet.Contains(adapter.Gateway))
            {
                Add(adapter.Gateway, "局域网默认网关 DNS", "本地路由器", "局域网直连", "nearby", "路由器缓存", null, nearby: true, isCurrent: false);
            }
        }

        // 2. Custom user-entered DNS IPs
        if (customIps is not null)
        {
            foreach (var raw in customIps)
            {
                var trimmed = (raw ?? string.Empty).Trim();
                if (TryParseValidDnsIp(trimmed, out var clean))
                {
                    Add(clean, $"自定义 DNS ({clean})", "用户指定", "自定义", "custom", "自定义", null, nearby: false, isCurrent: currentSet.Contains(clean));
                }
            }
        }

        bool isChinaMainland = string.Equals(loc.CountryCode, "CN", StringComparison.OrdinalIgnoreCase) || !loc.Resolved;

        // 3. Geolocation & ISP matched nearby regional DNS servers (China mainland)
        if (isChinaMainland)
        {
            void AddRegional(string ip, string name, string provider, string region, string? companion = null) =>
                Add(ip, name, provider, region, "nearby", "定位附近", companion, nearby: true, isCurrent: currentSet.Contains(ip));

            // Match region + ISP
            if (loc.RegionKey == "north")
            {
                if (loc.IspKey is "telecom" or "generic") AddRegional("219.141.136.10", "北京电信 DNS", "中国电信", "华北·北京", "219.141.140.10");
                if (loc.IspKey is "unicom" or "generic") AddRegional("202.106.0.20", "北京联通 DNS", "中国联通", "华北·北京", "202.106.196.115");
                if (loc.IspKey is "mobile" or "generic") AddRegional("221.130.33.52", "北京移动 DNS", "中国移动", "华北·北京", "221.130.33.60");
            }
            else if (loc.RegionKey == "east")
            {
                if (loc.IspKey is "telecom" or "generic")
                {
                    AddRegional("202.96.209.133", "上海电信 DNS", "中国电信", "华东·上海", "202.96.209.5");
                    AddRegional("218.2.135.1", "江苏电信 DNS", "中国电信", "华东·江苏", "61.147.37.1");
                    AddRegional("202.101.172.35", "浙江电信 DNS", "中国电信", "华东·浙江", "202.101.172.47");
                }
                if (loc.IspKey is "unicom" or "generic")
                {
                    AddRegional("210.22.70.3", "上海联通 DNS", "中国联通", "华东·上海", "210.22.84.3");
                    AddRegional("221.6.4.66", "江苏联通 DNS", "中国联通", "华东·江苏", "221.6.4.67");
                }
                if (loc.IspKey is "mobile" or "generic")
                {
                    AddRegional("211.136.112.50", "上海移动 DNS", "中国移动", "华东·上海", "211.136.150.66");
                    AddRegional("221.131.143.69", "江苏移动 DNS", "中国移动", "华东·江苏", "112.4.0.55");
                }
            }
            else if (loc.RegionKey == "south")
            {
                if (loc.IspKey is "telecom" or "generic")
                {
                    AddRegional("202.96.128.86", "广东电信主 DNS", "中国电信", "华南·广东", "202.96.134.133");
                    AddRegional("202.96.134.133", "深圳电信 DNS", "中国电信", "华南·深圳", "202.96.128.86");
                }
                if (loc.IspKey is "unicom" or "generic") AddRegional("221.5.88.88", "广东联通 DNS", "中国联通", "华南·广东", "210.21.196.6");
                if (loc.IspKey is "mobile" or "generic") AddRegional("211.136.192.6", "广东移动 DNS", "中国移动", "华南·广东", "211.136.192.10");
            }
            else if (loc.RegionKey == "west")
            {
                if (loc.IspKey is "telecom" or "generic")
                {
                    AddRegional("61.139.2.69", "四川电信 DNS", "中国电信", "西南·四川", "218.6.200.139");
                    AddRegional("218.30.19.40", "陕西电信 DNS", "中国电信", "西北·陕西", "61.134.1.4");
                }
                if (loc.IspKey is "unicom" or "generic") AddRegional("119.6.6.6", "四川联通 DNS", "中国联通", "西南·四川", "124.161.87.155");
                if (loc.IspKey is "mobile" or "generic") AddRegional("211.137.96.205", "四川移动 DNS", "中国移动", "西南·四川", "211.137.82.4");
            }
            else if (loc.RegionKey == "central")
            {
                if (loc.IspKey is "telecom" or "generic") AddRegional("202.103.24.68", "湖北电信 DNS", "中国电信", "华中·湖北", "202.103.0.117");
                if (loc.IspKey is "unicom" or "generic") AddRegional("221.232.129.1", "湖北联通 DNS", "中国联通", "华中·湖北", "221.232.129.2");
                if (loc.IspKey is "mobile" or "generic") AddRegional("211.137.58.20", "湖北移动 DNS", "中国移动", "华中·湖北", "211.137.64.163");
            }
            else if (loc.RegionKey == "northeast")
            {
                if (loc.IspKey is "unicom" or "generic") AddRegional("202.96.64.68", "辽宁联通 DNS", "中国联通", "东北·辽宁", "202.96.69.38");
                if (loc.IspKey is "telecom" or "generic") AddRegional("219.149.194.55", "东北电信 DNS", "中国电信", "东北", "219.148.204.66");
            }

            if (loc.IspKey == "cernet")
            {
                AddRegional("101.6.6.6", "清华 TUNA 教育网 DNS", "清华大学", "教育网骨干", "202.38.64.1");
                AddRegional("202.38.64.1", "中科大教育网 DNS", "中科大", "教育网骨干", "101.6.6.6");
            }

            // National Anycast domestic public DNS (BGP multi-line, always near users in CN)
            void AddDomestic(string ip, string name, string provider, string tag, string? companion = null, bool markNear = true) =>
                Add(ip, name, provider, "全国 BGP 就近", "domestic", tag, companion, nearby: markNear, isCurrent: currentSet.Contains(ip));

            AddDomestic("223.5.5.5", "阿里公共 DNS（首选）", "阿里云 AliDNS", "BGP 极速", "223.6.6.6");
            AddDomestic("223.6.6.6", "阿里公共 DNS（备用）", "阿里云 AliDNS", "BGP 极速", "223.5.5.5", markNear: false);
            AddDomestic("119.29.29.29", "腾讯 DNSPod（首选）", "腾讯云", "BGP 极速", "182.254.116.116");
            AddDomestic("180.184.1.1", "火山引擎 TrafficRoute", "字节跳动", "BGP 低延迟", "180.184.2.2");
            AddDomestic("114.114.114.114", "114DNS 公共解析", "114DNS", "老牌稳定", "114.114.115.115");
            AddDomestic("180.76.76.76", "百度公共 DNS", "百度云", "BGP 多线", "223.5.5.5", markNear: false);
            AddDomestic("1.2.4.8", "CNNIC SDNS", "中国互联网络信息中心", "权威公益", "210.2.4.8", markNear: false);
            AddDomestic("101.226.4.6", "DNSPai 电信优化", "360 / 电信", "华东/全国", "218.30.118.6", markNear: false);
        }
        else
        {
            // Overseas or Asia-Pacific exit (or proxy active): include regional AP nodes + top CN BGP for direct comparison.
            if (loc.RegionKey == "ap")
            {
                Add("168.95.1.1", "HiNet 中华电信 DNS", "中华电信", "亚太·台北", "nearby", "亚太就近", "168.95.192.1", nearby: true, isCurrent: currentSet.Contains("168.95.1.1"));
                Add("101.101.101.101", "Quad101 TWNIC DNS", "TWNIC", "亚太·台北", "nearby", "亚太就近", "101.102.103.104", nearby: true, isCurrent: currentSet.Contains("101.101.101.101"));
            }
            if (!string.Equals(scope, "global", StringComparison.OrdinalIgnoreCase))
            {
                Add("223.5.5.5", "阿里公共 DNS（首选）", "阿里云 AliDNS", "中国 BGP", "domestic", "国内极速", "223.6.6.6", nearby: false, isCurrent: currentSet.Contains("223.5.5.5"));
                Add("119.29.29.29", "腾讯 DNSPod（首选）", "腾讯云", "中国 BGP", "domestic", "国内极速", "182.254.116.116", nearby: false, isCurrent: currentSet.Contains("119.29.29.29"));
                Add("114.114.114.114", "114DNS 公共解析", "114DNS", "中国公共", "domestic", "老牌稳定", "114.114.115.115", nearby: false, isCurrent: currentSet.Contains("114.114.114.114"));
                Add("180.184.1.1", "火山引擎 TrafficRoute", "字节跳动", "中国 BGP", "domestic", "BGP 低延迟", "180.184.2.2", nearby: false, isCurrent: currentSet.Contains("180.184.1.1"));
            }
        }

        // 4. Global Anycast DNS (included when scope != "domestic" or when outside CN)
        if (!string.Equals(scope, "domestic", StringComparison.OrdinalIgnoreCase) || !isChinaMainland)
        {
            bool nearIntl = !isChinaMainland;
            void AddGlobal(string ip, string name, string provider, string tag, string? companion = null) =>
                Add(ip, name, provider, "全球 Anycast", "global", tag, companion, nearby: nearIntl, isCurrent: currentSet.Contains(ip));

            AddGlobal("1.1.1.1", "Cloudflare DNS（首选）", "Cloudflare", "全球最快 Anycast", "1.0.0.1");
            AddGlobal("1.0.0.1", "Cloudflare DNS（备用）", "Cloudflare", "全球 Anycast", "1.1.1.1");
            AddGlobal("8.8.8.8", "Google Public DNS", "Google", "全球稳定", "8.8.4.4");
            AddGlobal("8.8.4.4", "Google DNS（备用）", "Google", "全球稳定", "8.8.8.8");
            AddGlobal("9.9.9.9", "Quad9 安全 DNS", "Quad9", "恶意拦截", "149.112.112.112");
            AddGlobal("208.67.222.222", "OpenDNS", "Cisco OpenDNS", "企业级稳定", "208.67.220.220");
            AddGlobal("94.140.14.14", "AdGuard DNS", "AdGuard", "清爽去广告", "94.140.15.15");
        }

        return list;
    }

    // -------------------------------------------------------------------------
    // 3. Genuine RFC 1035 UDP/53 Wire-Protocol DNS Benchmark Engine
    // -------------------------------------------------------------------------

    public static async Task<DnsBenchmarkReport> BenchmarkDnsAsync(
        string? interfaceNameOrIp,
        string scope,
        IEnumerable<string>? customIps,
        Action<int, int, string>? onProgress,
        CancellationToken ct = default)
    {
        var totalSw = Stopwatch.StartNew();
        var adapter = ResolveAdapter(interfaceNameOrIp);

        onProgress?.Invoke(0, 100, "正在定位当前网络区域与运营商…");
        var location = await DetectLocationAsync(ct);

        var candidates = BuildDnsCandidates(location, adapter, scope, customIps);
        if (candidates.Count == 0)
            throw new InvalidOperationException("未找到可用的 DNS 候选节点。");

        // Test domains chosen to be globally / domestically reliable and fast without censorship hangs.
        bool isChina = string.Equals(location.CountryCode, "CN", StringComparison.OrdinalIgnoreCase) || !location.Resolved;
        string[] probeDomains = isChina
            ? new[] { "www.baidu.com", "www.qq.com", "www.aliyun.com" }
            : new[] { "www.cloudflare.com", "www.google.com", "www.microsoft.com" };

        int total = candidates.Count;
        int done = 0;
        var results = new ConcurrentBag<DnsBenchRow>();
        using var gate = new SemaphoreSlim(6, 6);

        var tasks = candidates.Select(async cand =>
        {
            await gate.WaitAsync(ct);
            try
            {
                var row = await BenchmarkSingleDnsAsync(cand, probeDomains, ct);
                results.Add(row);
            }
            finally
            {
                gate.Release();
                int finished = Interlocked.Increment(ref done);
                int pct = Math.Min(98, 12 + (int)Math.Round(finished * 86.0 / total));
                onProgress?.Invoke(pct, 100, $"已完成 {finished}/{total} · 正在测速 {cand.Name} ({cand.Ip})");
            }
        });

        await Task.WhenAll(tasks);

        var ordered = results
            .OrderByDescending(r => r.Reachable)
            .ThenByDescending(r => r.SuccessRate >= 66)
            .ThenBy(r => r.AvgMs ?? double.MaxValue)
            .ThenByDescending(r => r.NearbyRecommended)
            .ToArray();

        // Pick best primary & secondary (avoid private gateway unless nothing else works, prefer reachable >= 66%)
        var viable = ordered.Where(r => r.Reachable && r.SuccessRate >= 66).ToArray();
        var recPrimary = viable.FirstOrDefault(r => !IsPrivateIp(r.Ip)) ?? viable.FirstOrDefault();
        DnsBenchRow? recSecondary = null;
        if (recPrimary is not null)
        {
            // Prefer companion if it was also tested and fast, else second fastest distinct server.
            recSecondary = viable.FirstOrDefault(r =>
                !string.Equals(r.Ip, recPrimary.Ip, StringComparison.Ordinal) &&
                !string.IsNullOrWhiteSpace(recPrimary.CompanionIp) &&
                string.Equals(r.Ip, recPrimary.CompanionIp, StringComparison.Ordinal));
            recSecondary ??= viable.FirstOrDefault(r =>
                !string.Equals(r.Ip, recPrimary.Ip, StringComparison.Ordinal) &&
                !IsPrivateIp(r.Ip));
            recSecondary ??= viable.FirstOrDefault(r => !string.Equals(r.Ip, recPrimary.Ip, StringComparison.Ordinal));
        }

        // Compare against current DNS latency
        var currentRows = ordered.Where(r => r.IsCurrent && r.Reachable && r.AvgMs.HasValue).ToArray();
        double? currentBestMs = currentRows.Length > 0 ? currentRows.Min(r => r.AvgMs!.Value) : null;
        double? speedupMs = null;
        int? speedupPct = null;
        if (currentBestMs.HasValue && recPrimary?.AvgMs is double bestMs && currentBestMs.Value > 0.5)
        {
            double diff = Math.Round(currentBestMs.Value - bestMs, 1);
            if (diff > 0)
            {
                speedupMs = diff;
                speedupPct = (int)Math.Clamp(Math.Round(diff * 100.0 / currentBestMs.Value), 1, 99);
            }
        }

        totalSw.Stop();
        onProgress?.Invoke(100, 100, "附近 DNS 扫描与解析测速完成");

        return new DnsBenchmarkReport(
            CapturedAt: DateTime.Now.ToString("HH:mm:ss"),
            Adapter: adapter,
            Location: location,
            Scope: scope,
            CurrentDns: adapter?.DnsServers ?? Array.Empty<string>(),
            CurrentBestMs: currentBestMs,
            RecommendedPrimary: recPrimary,
            RecommendedSecondary: recSecondary,
            SpeedupMs: speedupMs,
            SpeedupPercent: speedupPct,
            Results: ordered,
            DurationMs: (int)totalSw.ElapsedMilliseconds);
    }

    private static async Task<DnsBenchRow> BenchmarkSingleDnsAsync(
        DnsCandidate cand,
        string[] domains,
        CancellationToken ct)
    {
        var latencies = new List<double>();
        string sampleAnswer = string.Empty;
        int totalQueries = domains.Length;

        foreach (var domain in domains)
        {
            ct.ThrowIfCancellationRequested();
            var (ok, ms, answer) = await QueryDnsUdpAsync(cand.Ip, domain, 1100, ct);
            if (ok)
            {
                latencies.Add(ms);
                if (string.IsNullOrWhiteSpace(sampleAnswer) && !string.IsNullOrWhiteSpace(answer))
                    sampleAnswer = answer;
            }
        }

        bool reachable = latencies.Count > 0;
        double? avg = reachable ? Math.Round(latencies.Average(), 1) : null;
        double? min = reachable ? Math.Round(latencies.Min(), 1) : null;
        double? max = reachable ? Math.Round(latencies.Max(), 1) : null;
        int rate = (int)Math.Round(latencies.Count * 100.0 / Math.Max(1, totalQueries));

        string statusText = !reachable ? "超时不可达"
            : avg <= 20 ? "极速"
            : avg <= 45 ? "很快"
            : avg <= 90 ? "良好"
            : "偏慢";

        int score = 0;
        if (reachable && avg.HasValue)
        {
            double speedScore = Math.Clamp(100.0 - (avg.Value - 8.0) * 0.72, 15.0, 100.0);
            score = (int)Math.Clamp(Math.Round(speedScore * (rate / 100.0)), 1, 100);
        }

        return new DnsBenchRow(
            Ip: cand.Ip,
            Name: cand.Name,
            Provider: cand.Provider,
            Region: cand.Region,
            Category: cand.Category,
            Tag: cand.Tag,
            CompanionIp: cand.CompanionIp,
            NearbyRecommended: cand.NearbyRecommended,
            IsCurrent: cand.IsCurrent,
            Reachable: reachable,
            AvgMs: avg,
            MinMs: min,
            MaxMs: max,
            SuccessCount: latencies.Count,
            TotalQueries: totalQueries,
            SuccessRate: rate,
            SampleAnswer: sampleAnswer,
            StatusText: statusText,
            Score: score);
    }

    /// <summary>
    /// Sends a real RFC 1035 DNS A-record query over UDP port 53 and parses the wire response.
    /// Measures true resolver RTT without OS resolver cache interference.
    /// </summary>
    internal static async Task<(bool Ok, double ElapsedMs, string AnswerIp)> QueryDnsUdpAsync(
        string dnsServerIp,
        string domain,
        int timeoutMs,
        CancellationToken ct)
    {
        if (!IPAddress.TryParse(dnsServerIp, out var serverAddr))
            return (false, 0, string.Empty);

        ushort txId = (ushort)Random.Shared.Next(1, 65535);
        byte[] packet = BuildDnsQueryPacket(txId, domain);

        using var udp = new UdpClient(AddressFamily.InterNetwork);
        var endpoint = new IPEndPoint(serverAddr, 53);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
        linked.CancelAfter(timeoutMs);

        var sw = Stopwatch.StartNew();
        try
        {
            await udp.SendAsync(packet, endpoint, linked.Token);
            var result = await udp.ReceiveAsync(linked.Token);
            sw.Stop();
            var buf = result.Buffer;
            if (buf.Length < 12) return (false, 0, string.Empty);

            ushort respId = BinaryPrimitives.ReadUInt16BigEndian(buf.AsSpan(0, 2));
            ushort flags = BinaryPrimitives.ReadUInt16BigEndian(buf.AsSpan(2, 2));
            bool isResponse = (flags & 0x8000) != 0;
            int rcode = flags & 0x000F;
            ushort anCount = BinaryPrimitives.ReadUInt16BigEndian(buf.AsSpan(6, 2));

            if (respId != txId || !isResponse || (rcode != 0 && rcode != 3))
                return (false, 0, string.Empty);

            string answerIp = anCount > 0 ? ExtractFirstARecord(buf) : string.Empty;
            return (true, Math.Round(sw.Elapsed.TotalMilliseconds, 1), answerIp);
        }
        catch
        {
            return (false, 0, string.Empty);
        }
    }

    private static byte[] BuildDnsQueryPacket(ushort txId, string domain)
    {
        var bytes = new List<byte>(64);
        // Header: ID, Flags (0x0100 = Standard Query + Recursion Desired), QDCOUNT=1, ANCOUNT=0, NSCOUNT=0, ARCOUNT=0
        bytes.Add((byte)(txId >> 8));
        bytes.Add((byte)(txId & 0xFF));
        bytes.Add(0x01);
        bytes.Add(0x00);
        bytes.Add(0x00); bytes.Add(0x01);
        bytes.Add(0x00); bytes.Add(0x00);
        bytes.Add(0x00); bytes.Add(0x00);
        bytes.Add(0x00); bytes.Add(0x00);

        foreach (var label in domain.Trim('.').Split('.'))
        {
            var raw = Encoding.ASCII.GetBytes(label);
            bytes.Add((byte)raw.Length);
            bytes.AddRange(raw);
        }
        bytes.Add(0x00); // Root terminator
        bytes.Add(0x00); bytes.Add(0x01); // QTYPE = A
        bytes.Add(0x00); bytes.Add(0x01); // QCLASS = IN
        return bytes.ToArray();
    }

    private static string ExtractFirstARecord(byte[] buf)
    {
        try
        {
            int pos = 12;
            // Skip QNAME
            while (pos < buf.Length && buf[pos] != 0)
            {
                if ((buf[pos] & 0xC0) == 0xC0) { pos += 2; goto AfterQName; }
                pos += buf[pos] + 1;
            }
            pos++; // zero byte
        AfterQName:
            pos += 4; // QTYPE + QCLASS

            ushort anCount = BinaryPrimitives.ReadUInt16BigEndian(buf.AsSpan(6, 2));
            for (int i = 0; i < anCount && pos + 12 <= buf.Length; i++)
            {
                // Skip NAME
                if ((buf[pos] & 0xC0) == 0xC0)
                {
                    pos += 2;
                }
                else
                {
                    while (pos < buf.Length && buf[pos] != 0) pos += buf[pos] + 1;
                    pos++;
                }
                if (pos + 10 > buf.Length) break;
                ushort rtype = BinaryPrimitives.ReadUInt16BigEndian(buf.AsSpan(pos, 2));
                ushort rdlen = BinaryPrimitives.ReadUInt16BigEndian(buf.AsSpan(pos + 8, 2));
                pos += 10;
                if (rtype == 1 && rdlen == 4 && pos + 4 <= buf.Length)
                {
                    return new IPAddress(buf.AsSpan(pos, 4)).ToString();
                }
                pos += rdlen;
            }
        }
        catch { }
        return string.Empty;
    }

    // -------------------------------------------------------------------------
    // 4. One-Click 5-Layer Network Problem Locator (Diagnostics)
    // -------------------------------------------------------------------------

    public static async Task<DiagnosticReport> RunOneClickDiagnosisAsync(
        string? interfaceNameOrIp,
        Action<int, string, DiagStepResult?>? onProgress,
        CancellationToken ct = default)
    {
        var sw = Stopwatch.StartNew();
        var steps = new List<DiagStepResult>();
        var actions = new List<DiagActionHint>();
        int score = 100;
        string rootCause = "网络各层指标健康，未发现明显阻塞。";
        string rootCauseStep = "none";

        void RecordProblem(string stepId, string cause, int penalty)
        {
            score = Math.Max(0, score - penalty);
            if (rootCauseStep == "none")
            {
                rootCauseStep = stepId;
                rootCause = cause;
            }
        }

        // --- Layer 1: Local Adapter & IP ---
        onProgress?.Invoke(12, "① 正在检查本机活动网卡与 IP 配置…", null);
        var adapter = ResolveAdapter(interfaceNameOrIp);
        DiagStepResult s1;
        if (adapter is null)
        {
            s1 = new DiagStepResult("adapter", "本机网卡与 IP", "fail",
                "未检测到已连接的 IPv4 网卡",
                "所有物理或无线网卡均处于断开状态，或仅分配了 169.254.x.x 自动私有地址。",
                null, new Dictionary<string, object?> { ["connected"] = false });
            RecordProblem("adapter", "本机没有可用的 IPv4 网络连接，请检查网线、Wi-Fi 开关或网卡驱动。", 45);
            actions.Add(new DiagActionHint("refresh-adapters", "刷新网卡状态", "重新读取 Windows 活动网络适配器。", "toolbox-refresh", "high"));
        }
        else if (!adapter.HasGateway)
        {
            s1 = new DiagStepResult("adapter", "本机网卡与 IP", "warn",
                $"{adapter.Name} ({adapter.Ipv4}) · 无默认网关",
                $"网卡已启用（{adapter.SpeedMbps} Mbps），但未配置默认网关，无法访问外网。",
                null, new Dictionary<string, object?> { ["name"] = adapter.Name, ["ip"] = adapter.Ipv4, ["speedMbps"] = adapter.SpeedMbps });
            RecordProblem("adapter", $"网卡 {adapter.Name} 缺少默认网关，请检查路由器 DHCP 或手动 IP 设置。", 30);
        }
        else
        {
            s1 = new DiagStepResult("adapter", "本机网卡与 IP", "ok",
                $"{adapter.Name} · {adapter.Ipv4}",
                $"{adapter.Description} · 速率 {(adapter.SpeedMbps > 0 ? adapter.SpeedMbps + " Mbps" : "未知")} · {(adapter.IsDhcpEnabled ? "DHCP 自动分配" : "静态 IP")}",
                null, new Dictionary<string, object?>
                {
                    ["name"] = adapter.Name,
                    ["ip"] = adapter.Ipv4,
                    ["gateway"] = adapter.Gateway,
                    ["speedMbps"] = adapter.SpeedMbps,
                    ["dhcp"] = adapter.IsDhcpEnabled
                });
        }
        steps.Add(s1);
        onProgress?.Invoke(24, "① 网卡检查完成", s1);

        // --- Layer 2: Default Gateway Reachability & Jitter ---
        onProgress?.Invoke(32, "② 正在检测默认网关连通性与局域网抖动…", null);
        DiagStepResult s2;
        if (adapter is null || !adapter.HasGateway)
        {
            s2 = new DiagStepResult("gateway", "路由器 / 默认网关", "fail",
                "跳过：无可用默认网关",
                "必须先获得有效的默认网关地址才能排查路由器链路。",
                null, new Dictionary<string, object?>());
            RecordProblem("gateway", "未配置默认网关，数据包无法发往路由器。", 25);
        }
        else
        {
            var gwPing = await PingHostStatsAsync(adapter.Gateway, 4, 900, ct);
            if (gwPing.Received == 0)
            {
                s2 = new DiagStepResult("gateway", "路由器 / 默认网关", "fail",
                    $"网关 {adapter.Gateway} 无响应（丢包 100%）",
                    "本机无法 Ping 通路由器（可能是 Wi-Fi 信号中断、网线松动、IP 冲突，或路由器禁用了 ICMP）。",
                    null, new Dictionary<string, object?> { ["gateway"] = adapter.Gateway, ["lossPct"] = 100 });
                RecordProblem("gateway", $"无法连通默认网关 {adapter.Gateway}，请优先排查路由器、Wi-Fi 或网线连接。", 30);
            }
            else if (gwPing.LossPct > 0 || (gwPing.AvgMs ?? 0) > 25)
            {
                s2 = new DiagStepResult("gateway", "路由器 / 默认网关", "warn",
                    $"网关延迟偏高或有丢包（{gwPing.AvgMs:0.0} ms · 丢包 {gwPing.LossPct}%）",
                    $"网关 {adapter.Gateway}：最小 {gwPing.MinMs:0.0} ms / 平均 {gwPing.AvgMs:0.0} ms / 抖动 {gwPing.JitterMs:0.0} ms。局域网无线干扰或信道拥堵会导致全局卡顿。",
                    gwPing.AvgMs, new Dictionary<string, object?>
                    {
                        ["gateway"] = adapter.Gateway,
                        ["avgMs"] = gwPing.AvgMs,
                        ["jitterMs"] = gwPing.JitterMs,
                        ["lossPct"] = gwPing.LossPct
                    });
                RecordProblem("gateway", $"本机到路由器 ({adapter.Gateway}) 出现丢包或高延迟，建议切换 5GHz Wi-Fi 或改用有线网口。", 15);
            }
            else
            {
                s2 = new DiagStepResult("gateway", "路由器 / 默认网关", "ok",
                    $"网关 {adapter.Gateway} 极速响应 · {gwPing.AvgMs:0.0} ms",
                    $"4 次探测全部成功，抖动仅 {gwPing.JitterMs:0.0} ms，局域网第一跳非常稳定。",
                    gwPing.AvgMs, new Dictionary<string, object?>
                    {
                        ["gateway"] = adapter.Gateway,
                        ["avgMs"] = gwPing.AvgMs,
                        ["jitterMs"] = gwPing.JitterMs,
                        ["lossPct"] = 0
                    });
            }
        }
        steps.Add(s2);
        onProgress?.Invoke(48, "② 网关检查完成", s2);

        // --- Layer 3: Current DNS Resolution Health ---
        onProgress?.Invoke(56, "③ 正在检测当前 DNS 解析速度与可用性…", null);
        DiagStepResult s3;
        var primaryDns = adapter?.DnsServers.FirstOrDefault() ?? string.Empty;
        bool dnsOk = false;
        double? dnsMs = null;
        string dnsAnswer = string.Empty;
        if (!string.IsNullOrWhiteSpace(primaryDns))
        {
            var r1 = await QueryDnsUdpAsync(primaryDns, "www.baidu.com", 1400, ct);
            var r2 = await QueryDnsUdpAsync(primaryDns, "www.qq.com", 1400, ct);
            var okTimes = new List<double>();
            if (r1.Ok) { okTimes.Add(r1.ElapsedMs); dnsAnswer = r1.AnswerIp; }
            if (r2.Ok) { okTimes.Add(r2.ElapsedMs); if (string.IsNullOrEmpty(dnsAnswer)) dnsAnswer = r2.AnswerIp; }
            if (okTimes.Count > 0)
            {
                dnsOk = true;
                dnsMs = Math.Round(okTimes.Average(), 1);
            }
        }

        // Also test OS resolver fallback
        bool osDnsOk = false;
        double? osDnsMs = null;
        try
        {
            var dnsSw = Stopwatch.StartNew();
            using var dnsCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            dnsCts.CancelAfter(1800);
            var addrs = await Dns.GetHostAddressesAsync("www.baidu.com", dnsCts.Token);
            dnsSw.Stop();
            if (addrs.Length > 0)
            {
                osDnsOk = true;
                osDnsMs = Math.Round(dnsSw.Elapsed.TotalMilliseconds, 1);
            }
        }
        catch { }

        if (!dnsOk && !osDnsOk)
        {
            s3 = new DiagStepResult("dns", "DNS 域名解析", "fail",
                $"当前 DNS ({(string.IsNullOrWhiteSpace(primaryDns) ? "未配置" : primaryDns)}) 解析失败",
                "无法将域名解析为 IP 地址，网页打开会提示 DNS_PROBE_FINISHED 或找不到服务器。建议立即扫描附近极速 DNS 并应用。",
                null, new Dictionary<string, object?> { ["primaryDns"] = primaryDns, ["allDns"] = adapter?.DnsServers ?? Array.Empty<string>() });
            RecordProblem("dns", $"当前 DNS 服务器 ({primaryDns}) 无法正常解析域名，建议立即使用「极速 DNS 优选」更换更快的服务器。", 30);
            actions.Add(new DiagActionHint("goto-dns", "扫描并应用最快 DNS", "根据当前定位扫描附近 DNS，一键切换最快解析服务器。", "toolbox-goto-dns", "high"));
            actions.Add(new DiagActionHint("flush-dns", "刷新本地 DNS 缓存", "立即清理 Windows 过期或污染的 DNS 缓存。", "toolbox-flush-dns", "medium"));
        }
        else if ((dnsMs ?? osDnsMs ?? 0) > 85)
        {
            var showMs = dnsMs ?? osDnsMs ?? 0;
            s3 = new DiagStepResult("dns", "DNS 域名解析", "warn",
                $"当前 DNS ({primaryDns}) 响应偏慢 · {showMs:0.0} ms",
                $"域名解析耗时较高，会导致网页首屏白屏或应用连接变慢。建议扫描附近低延迟 DNS 优化提速。",
                showMs, new Dictionary<string, object?> { ["primaryDns"] = primaryDns, ["dnsMs"] = showMs, ["sampleIp"] = dnsAnswer });
            RecordProblem("dns", $"当前 DNS ({primaryDns}) 解析耗时 {showMs:0.0} ms 偏慢，推荐切换附近低延迟公共 DNS。", 14);
            actions.Add(new DiagActionHint("goto-dns", "一键寻找更快 DNS", "对比附近运营商与公共 DNS，挑选延迟最低的方案应用。", "toolbox-goto-dns", "medium"));
        }
        else
        {
            var showMs = dnsMs ?? osDnsMs ?? 0;
            s3 = new DiagStepResult("dns", "DNS 域名解析", "ok",
                $"DNS 解析正常 · {showMs:0.0} ms ({(string.IsNullOrWhiteSpace(primaryDns) ? "系统默认" : primaryDns)})",
                $"UDP 53 真实查询解析成功{(string.IsNullOrWhiteSpace(dnsAnswer) ? "" : "（示例解析 " + dnsAnswer + "）")}，当前解析体验良好。",
                showMs, new Dictionary<string, object?> { ["primaryDns"] = primaryDns, ["dnsMs"] = showMs, ["sampleIp"] = dnsAnswer });
        }
        steps.Add(s3);
        onProgress?.Invoke(66, "③ DNS 解析检查完成", s3);

        // --- Layer 4: External Internet TCP/HTTPS Connectivity ---
        onProgress?.Invoke(74, "④ 正在测试互联网多点 TCP 连通性…", null);
        var extTargets = new[]
        {
            ("阿里 223.5.5.5:443", "223.5.5.5", 443),
            ("腾讯 119.29.29.29:443", "119.29.29.29", 443),
            ("Cloudflare 1.1.1.1:443", "1.1.1.1", 443)
        };
        var extChecks = await Task.WhenAll(extTargets.Select(async t =>
        {
            var (ok, ms) = await ProbeTcpAsync(t.Item2, t.Item3, 1800, ct);
            return (t.Item1, t.Item2, ok, ms);
        }));
        var reachableExt = extChecks.Where(c => c.ok).ToArray();
        DiagStepResult s4;
        if (reachableExt.Length == 0)
        {
            s4 = new DiagStepResult("internet", "互联网外网连通", "fail",
                "所有外网直连节点均无法握手（3/3 失败）",
                "直接通过公网 IP 连接 TCP 443 失败，说明问题出在宽带拨号、光猫欠费/断网、路由出口或防火墙拦截，而不仅是 DNS 问题。",
                null, new Dictionary<string, object?> { ["okCount"] = 0, ["total"] = extChecks.Length });
            RecordProblem("internet", "外网 IP 直连完全不通，请检查光猫/宽带是否断线、路由器 WAN 口拨号或上游防火墙。", 35);
        }
        else if (reachableExt.Length < extChecks.Length)
        {
            double bestExtMs = Math.Round(reachableExt.Min(c => c.ms), 1);
            var failedNames = string.Join("、", extChecks.Where(c => !c.ok).Select(c => c.Item1));
            s4 = new DiagStepResult("internet", "互联网外网连通", "warn",
                $"部分外网可达（{reachableExt.Length}/{extChecks.Length}）· 最低 {bestExtMs:0.0} ms",
                $"可达节点正常，但 {failedNames} 连接超时（常见于跨境链路波动或运营商出口策略）。",
                bestExtMs, new Dictionary<string, object?> { ["okCount"] = reachableExt.Length, ["total"] = extChecks.Length, ["bestMs"] = bestExtMs });
            score = Math.Max(0, score - 6);
        }
        else
        {
            double bestExtMs = Math.Round(reachableExt.Min(c => c.ms), 1);
            s4 = new DiagStepResult("internet", "互联网外网连通", "ok",
                $"外网多线畅通（{reachableExt.Length}/{extChecks.Length}）· 最低 {bestExtMs:0.0} ms",
                string.Join(" · ", extChecks.Select(c => $"{c.Item2} {c.ms:0.0}ms")),
                bestExtMs, new Dictionary<string, object?> { ["okCount"] = reachableExt.Length, ["total"] = extChecks.Length, ["bestMs"] = bestExtMs });
        }
        steps.Add(s4);
        onProgress?.Invoke(86, "④ 外网连通检查完成", s4);

        // --- Layer 5: Windows Proxy, Hosts & LAN Context ---
        onProgress?.Invoke(92, "⑤ 正在排查系统代理、Hosts 与局域网环境…", null);
        var (proxyEnabled, proxyServer, proxyReachable) = await InspectWindowsProxyAsync(ct);
        int hostsEntries = CountCustomHostsEntries();
        DiagStepResult s5;
        if (proxyEnabled && !proxyReachable)
        {
            s5 = new DiagStepResult("env", "系统代理与 Hosts", "fail",
                $"系统代理已开启但端口无响应（{proxyServer}）",
                "检测到 Windows 开启了全局代理，但代理地址当前不可达！这是导致“QQ/微信能上但浏览器全部打不开”的最常见元凶。",
                null, new Dictionary<string, object?> { ["proxyEnabled"] = true, ["proxyServer"] = proxyServer, ["proxyReachable"] = false, ["hostsEntries"] = hostsEntries });
            RecordProblem("env", $"Windows 系统代理 ({proxyServer}) 已开启但未运行，导致网页请求被黑洞拦截！请关闭系统代理或重启代理软件。", 28);
            actions.Add(new DiagActionHint("open-proxy-settings", "打开 Windows 代理设置", "直接跳转系统代理设置页面检查并关闭失效代理。", "toolbox-open-proxy", "high"));
        }
        else if (proxyEnabled)
        {
            s5 = new DiagStepResult("env", "系统代理与 Hosts", "warn",
                $"检测到活动系统代理（{proxyServer}）",
                $"代理端口响应正常，Hosts 自定义规则 {hostsEntries} 条。若部分国内网站或局域网页面异常，请核对代理分流规则。",
                null, new Dictionary<string, object?> { ["proxyEnabled"] = true, ["proxyServer"] = proxyServer, ["proxyReachable"] = true, ["hostsEntries"] = hostsEntries });
            score = Math.Max(0, score - 4);
        }
        else
        {
            s5 = new DiagStepResult("env", "系统代理与 Hosts", "ok",
                $"直连无代理 · Hosts 规则 {hostsEntries} 条",
                "未发现异常的 Windows 系统代理拦截，本机网络出口配置干净。",
                null, new Dictionary<string, object?> { ["proxyEnabled"] = false, ["hostsEntries"] = hostsEntries });
        }
        steps.Add(s5);

        // Always provide helpful follow-up actions
        if (!actions.Any(a => a.Id == "goto-dns"))
            actions.Add(new DiagActionHint("goto-dns", "优选附近最快 DNS", "扫描附近 DNS 服务器并对比当前速度，进一步降低解析延迟。", "toolbox-goto-dns", "low"));
        if (!actions.Any(a => a.Id == "flush-dns"))
            actions.Add(new DiagActionHint("flush-dns", "刷新 DNS 缓存", "清空系统旧解析缓存，让最新路由生效。", "toolbox-flush-dns", "low"));

        string grade = score >= 90 ? "excellent" : score >= 72 ? "good" : score >= 45 ? "degraded" : "broken";
        string headline = grade switch
        {
            "excellent" => "网络链路极佳 · 全层畅通无阻",
            "good" => "网络基本正常 · 存在轻微可优化项",
            "degraded" => "检测到网络瓶颈 · 建议立即按引导优化",
            _ => "已定位到关键网络故障 · 请按下方建议处理"
        };

        sw.Stop();
        onProgress?.Invoke(100, "一键网络诊断完成", null);

        return new DiagnosticReport(
            CapturedAt: DateTime.Now.ToString("HH:mm:ss"),
            Score: score,
            Grade: grade,
            Headline: headline,
            RootCause: rootCause,
            RootCauseStep: rootCauseStep,
            Adapter: adapter,
            Steps: steps.ToArray(),
            Actions: actions.ToArray(),
            DurationMs: (int)sw.ElapsedMilliseconds);
    }

    // -------------------------------------------------------------------------
    // 5. Traceroute (Visual Hop Locator)
    // -------------------------------------------------------------------------

    public static async Task<TraceReport> RunTracerouteAsync(
        string target,
        int maxHops,
        Action<TraceHop>? onHop,
        CancellationToken ct = default)
    {
        var clean = SanitizeHost(target);
        maxHops = Math.Clamp(maxHops, 4, 24);
        var sw = Stopwatch.StartNew();

        IPAddress destIp;
        if (!IPAddress.TryParse(clean, out destIp!))
        {
            var ips = await Dns.GetHostAddressesAsync(clean, ct);
            destIp = ips.FirstOrDefault(a => a.AddressFamily == AddressFamily.InterNetwork)
                ?? throw new InvalidOperationException("无法解析目标主机的 IPv4 地址：" + clean);
        }

        var hops = new List<TraceHop>();
        bool reached = false;
        byte[] payload = Encoding.ASCII.GetBytes("SwitchLAN-Trace-Probe-32bytes!!");

        for (int ttl = 1; ttl <= maxHops; ttl++)
        {
            ct.ThrowIfCancellationRequested();
            IPAddress? hopAddr = null;
            var rtts = new List<double>();
            bool hitDest = false;
            const int probes = 2;

            for (int p = 0; p < probes; p++)
            {
                ct.ThrowIfCancellationRequested();
                using var ping = new Ping();
                var opts = new PingOptions(ttl, true);
                var pSw = Stopwatch.StartNew();
                try
                {
                    var reply = await ping.SendPingAsync(destIp, 950, payload, opts);
                    pSw.Stop();
                    if (reply.Status is IPStatus.Success or IPStatus.TtlExpired or IPStatus.TimeExceeded)
                    {
                        hopAddr ??= reply.Address;
                        double ms = reply.RoundtripTime > 0 ? reply.RoundtripTime : Math.Round(pSw.Elapsed.TotalMilliseconds, 1);
                        rtts.Add(ms);
                        if (reply.Status == IPStatus.Success || (reply.Address is not null && reply.Address.Equals(destIp)))
                            hitDest = true;
                    }
                }
                catch { }
            }

            string ipText = hopAddr?.ToString() ?? "*";
            string tag = ttl == 1 ? "本地网关"
                : hitDest ? "目标主机"
                : hopAddr is null ? "禁 ICMP 隐藏跳"
                : IsPrivateIp(ipText) ? "内网/运营商内跳"
                : "骨干路由";

            var hop = new TraceHop(
                Hop: ttl,
                Ip: ipText,
                Hostname: string.Empty,
                RttMs: rtts.Count > 0 ? Math.Round(rtts.Average(), 1) : null,
                Received: rtts.Count,
                Sent: probes,
                Status: hitDest ? "reached" : rtts.Count > 0 ? "ok" : "timeout",
                Tag: tag);

            hops.Add(hop);
            onHop?.Invoke(hop);

            if (hitDest)
            {
                reached = true;
                break;
            }
        }

        sw.Stop();
        return new TraceReport(clean, destIp.ToString(), reached, hops.ToArray(), (int)sw.ElapsedMilliseconds);
    }

    // -------------------------------------------------------------------------
    // 6. Multi-Protocol Host Probe (DNS + Ping + TCP Port)
    // -------------------------------------------------------------------------

    public static async Task<HostProbeReport> ProbeHostAsync(
        string host,
        int? tcpPort,
        CancellationToken ct = default)
    {
        var clean = SanitizeHost(host);
        if (tcpPort.HasValue && (tcpPort.Value < 1 || tcpPort.Value > 65535))
            throw new InvalidOperationException("TCP 端口必须在 1–65535 之间。");

        string[] resolvedIps = Array.Empty<string>();
        double? dnsMs = null;
        bool dnsOk = false;

        if (IPAddress.TryParse(clean, out var parsedIp) && parsedIp.AddressFamily == AddressFamily.InterNetwork)
        {
            resolvedIps = new[] { parsedIp.ToString() };
            dnsOk = true;
            dnsMs = 0;
        }
        else
        {
            var dSw = Stopwatch.StartNew();
            try
            {
                using var dnsCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
                dnsCts.CancelAfter(2500);
                var addrs = await Dns.GetHostAddressesAsync(clean, dnsCts.Token);
                dSw.Stop();
                resolvedIps = addrs.Where(a => a.AddressFamily == AddressFamily.InterNetwork)
                    .Select(a => a.ToString()).Distinct().Take(6).ToArray();
                dnsOk = resolvedIps.Length > 0;
                dnsMs = Math.Round(dSw.Elapsed.TotalMilliseconds, 1);
            }
            catch { }
        }

        if (!dnsOk || resolvedIps.Length == 0)
        {
            return new HostProbeReport(clean, Array.Empty<string>(), dnsMs, false,
                0, 0, null, null, null, null, tcpPort, null, null,
                $"无法解析主机 {clean}，请检查域名拼写或更换 DNS。");
        }

        var targetIp = resolvedIps[0];
        var pingTask = PingHostStatsAsync(targetIp, 4, 1100, ct);
        Task<(bool ok, double ms)>? tcpTask = tcpPort.HasValue
            ? ProbeTcpAsync(targetIp, tcpPort.Value, 1800, ct)
            : null;

        var pingStats = await pingTask;
        bool? tcpOpen = null;
        double? tcpMs = null;
        if (tcpTask is not null)
        {
            var (ok, ms) = await tcpTask;
            tcpOpen = ok;
            tcpMs = ok ? Math.Round(ms, 1) : null;
        }

        string summary;
        if (tcpPort.HasValue && tcpOpen == true)
            summary = $"主机 {clean} ({targetIp}) TCP/{tcpPort} 握手成功（{tcpMs:0.0} ms）" + (pingStats.Received > 0 ? $"，Ping 平均 {pingStats.AvgMs:0.0} ms。" : "（目标禁 Ping 但端口畅通）。");
        else if (pingStats.Received > 0)
            summary = $"主机 {clean} ({targetIp}) 可达：Ping 平均 {pingStats.AvgMs:0.0} ms，抖动 {pingStats.JitterMs:0.0} ms，丢包 {pingStats.LossPct}%。";
        else if (tcpPort.HasValue && tcpOpen == false)
            summary = $"域名解析成功 ({targetIp})，但 Ping 与 TCP/{tcpPort} 均未响应（可能被防火墙拦截或服务未启动）。";
        else
            summary = $"域名解析成功 ({targetIp})，但 ICMP Ping 超时（目标服务器可能禁用了 Ping）。";

        return new HostProbeReport(
            Host: clean,
            ResolvedIps: resolvedIps,
            DnsMs: dnsMs,
            DnsOk: dnsOk,
            PingSent: 4,
            PingReceived: pingStats.Received,
            PingAvgMs: pingStats.AvgMs,
            PingMinMs: pingStats.MinMs,
            PingMaxMs: pingStats.MaxMs,
            PingJitterMs: pingStats.JitterMs,
            TcpPort: tcpPort,
            TcpOpen: tcpOpen,
            TcpMs: tcpMs,
            Summary: summary);
    }

    // -------------------------------------------------------------------------
    // 7. Quick Non-Elevated Utility: Flush DNS Cache
    // -------------------------------------------------------------------------

    public static async Task<(bool Ok, string Message)> FlushDnsCacheAsync(CancellationToken ct = default)
    {
        var ipconfig = Path.Combine(Environment.SystemDirectory, "ipconfig.exe");
        var psi = new ProcessStartInfo
        {
            FileName = File.Exists(ipconfig) ? ipconfig : "ipconfig.exe",
            Arguments = "/flushdns",
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true
        };
        using var proc = Process.Start(psi) ?? throw new InvalidOperationException("无法启动 ipconfig.exe。");
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(8000);
        await proc.WaitForExitAsync(timeout.Token);
        return proc.ExitCode == 0
            ? (true, "已成功刷新 Windows 本地 DNS 解析缓存。")
            : (false, "刷新 DNS 缓存未成功（退出码 " + proc.ExitCode + "）。");
    }

    // -------------------------------------------------------------------------
    // Helpers
    // -------------------------------------------------------------------------

    private sealed record PingStats(int Received, int LossPct, double? AvgMs, double? MinMs, double? MaxMs, double? JitterMs);

    private static async Task<PingStats> PingHostStatsAsync(string ip, int count, int timeoutMs, CancellationToken ct)
    {
        var samples = new List<double>();
        for (int i = 0; i < count; i++)
        {
            ct.ThrowIfCancellationRequested();
            using var ping = new Ping();
            var sw = Stopwatch.StartNew();
            try
            {
                var reply = await ping.SendPingAsync(ip, timeoutMs);
                sw.Stop();
                if (reply.Status == IPStatus.Success)
                {
                    double ms = reply.RoundtripTime > 0 ? reply.RoundtripTime : Math.Round(sw.Elapsed.TotalMilliseconds, 1);
                    samples.Add(ms);
                }
            }
            catch { }
        }
        int rec = samples.Count;
        int loss = (int)Math.Round((count - rec) * 100.0 / Math.Max(1, count));
        if (rec == 0) return new PingStats(0, 100, null, null, null, null);
        double avg = Math.Round(samples.Average(), 1);
        double min = Math.Round(samples.Min(), 1);
        double max = Math.Round(samples.Max(), 1);
        double jitter = samples.Count > 1
            ? Math.Round(samples.Zip(samples.Skip(1), (a, b) => Math.Abs(a - b)).Average(), 1)
            : 0;
        return new PingStats(rec, loss, avg, min, max, jitter);
    }

    private static async Task<(bool Ok, double Ms)> ProbeTcpAsync(string ip, int port, int timeoutMs, CancellationToken ct)
    {
        using var client = new TcpClient(AddressFamily.InterNetwork);
        using var linked = CancellationTokenSource.CreateLinkedTokenSource(ct);
        linked.CancelAfter(timeoutMs);
        var sw = Stopwatch.StartNew();
        try
        {
            await client.ConnectAsync(ip, port, linked.Token);
            sw.Stop();
            return (true, Math.Round(sw.Elapsed.TotalMilliseconds, 1));
        }
        catch
        {
            return (false, 0);
        }
    }

    private static async Task<(bool Enabled, string Server, bool Reachable)> InspectWindowsProxyAsync(CancellationToken ct)
    {
        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(@"Software\Microsoft\Windows\CurrentVersion\Internet Settings", false);
            if (key is null) return (false, string.Empty, true);
            int enabled = Convert.ToInt32(key.GetValue("ProxyEnable", 0));
            string server = Convert.ToString(key.GetValue("ProxyServer", ""))?.Trim() ?? string.Empty;
            if (enabled == 0 || string.IsNullOrWhiteSpace(server))
                return (false, string.Empty, true);

            // Parse host:port (handle "http=127.0.0.1:7890;..." or "127.0.0.1:7890")
            var first = server.Split(';', StringSplitOptions.RemoveEmptyEntries)[0];
            if (first.Contains('=')) first = first[(first.IndexOf('=') + 1)..];
            first = first.Replace("http://", "", StringComparison.OrdinalIgnoreCase)
                         .Replace("https://", "", StringComparison.OrdinalIgnoreCase);

            var parts = first.Split(':');
            if (parts.Length == 2 && int.TryParse(parts[1], out int port) && port is >= 1 and <= 65535)
            {
                var (ok, _) = await ProbeTcpAsync(parts[0], port, 900, ct);
                return (true, server, ok);
            }
            return (true, server, true);
        }
        catch
        {
            return (false, string.Empty, true);
        }
    }

    private static int CountCustomHostsEntries()
    {
        try
        {
            var path = Path.Combine(Environment.SystemDirectory, "drivers", "etc", "hosts");
            if (!File.Exists(path)) return 0;
            int count = 0;
            foreach (var raw in File.ReadLines(path))
            {
                var line = raw.Trim();
                if (string.IsNullOrEmpty(line) || line.StartsWith('#')) continue;
                count++;
            }
            return count;
        }
        catch
        {
            return 0;
        }
    }

    public static bool TryParseValidDnsIp(string? raw, out string clean)
    {
        clean = string.Empty;
        if (string.IsNullOrWhiteSpace(raw)) return false;
        var s = raw.Trim();
        if (!IPAddress.TryParse(s, out var addr) || addr.AddressFamily != AddressFamily.InterNetwork)
            return false;
        var b = addr.GetAddressBytes();
        // Reject 0.x, loopback 127.x, multicast >= 224.x
        if (b[0] == 0 || b[0] == 127 || b[0] >= 224) return false;
        clean = addr.ToString();
        return true;
    }

    private static bool IsPrivateIp(string ip)
    {
        if (!IPAddress.TryParse(ip, out var addr) || addr.AddressFamily != AddressFamily.InterNetwork)
            return false;
        var b = addr.GetAddressBytes();
        return b[0] == 10 || (b[0] == 192 && b[1] == 168) || (b[0] == 172 && b[1] is >= 16 and <= 31);
    }

    private static string SanitizeHost(string raw)
    {
        var s = (raw ?? string.Empty).Trim();
        if (s.StartsWith("http://", StringComparison.OrdinalIgnoreCase)) s = s[7..];
        if (s.StartsWith("https://", StringComparison.OrdinalIgnoreCase)) s = s[8..];
        int slash = s.IndexOf('/');
        if (slash >= 0) s = s[..slash];
        int colon = s.IndexOf(':');
        if (colon >= 0) s = s[..colon];
        if (string.IsNullOrWhiteSpace(s) || s.Length > 253)
            throw new InvalidOperationException("请输入有效的域名或 IPv4 地址。");
        foreach (var ch in s)
        {
            if (!(char.IsLetterOrDigit(ch) || ch is '.' or '-'))
                throw new InvalidOperationException("主机名包含不支持的字符。");
        }
        return s;
    }

    private static string GetJsonString(JsonElement el, string prop) =>
        el.TryGetProperty(prop, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString() ?? string.Empty : string.Empty;

    private static string FirstNonEmpty(params string[] values) =>
        values.FirstOrDefault(v => !string.IsNullOrWhiteSpace(v)) ?? string.Empty;
}
