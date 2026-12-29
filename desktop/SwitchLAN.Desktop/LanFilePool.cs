using System.Collections.Concurrent;
using System.Diagnostics;
using System.IO.Compression;
using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace SwitchLAN.Desktop;

/// <summary>
/// Ephemeral, load-balanced distributed LAN file cache pool across SwitchLAN peers.
/// - Discovers SwitchLAN peers on the selected private IPv4 /24 subnet via UDP beacon + active subnet probing.
/// - Splits shared files into 1 MiB SHA-256 verified chunks and balances storage across all active peers
///   with replication factor R = min(2, onlinePeers) so leaving peers never drop files.
/// - On leave: hands off any sole-copy chunks to remaining peers; when the last peer leaves,
///   the entire ephemeral pool directory is wiped cleanly so the pool vanishes until files are added again.
/// </summary>
internal sealed class LanFilePool : IAsyncDisposable
{
    public const int DefaultDiscoveryPort = 46821;
    public const int DefaultTcpPortStart = 46822;
    public const int ChunkSize = 1024 * 1024; // 1 MiB
    public const long MaxSingleFileBytes = 1024L * 1024 * 1024; // 1 GiB
    public const long MaxMobileUploadBytes = 512L * 1024 * 1024; // 512 MiB streaming upload
    private const long MaxNodeQuotaBytes = 2L * 1024 * 1024 * 1024; // 2 GiB cap per peer
    private const int PeerStaleSeconds = 10;
    private static readonly IPAddress MulticastGroup = IPAddress.Parse("239.255.46.82");

    private static readonly JsonSerializerOptions JsonOpts = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull
    };

    private readonly object _sync = new();
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(15) };
    private readonly ConcurrentDictionary<string, PeerRecord> _peers = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, PoolFileEntry> _files = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, PoolNoteEntry> _notes = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, long> _tombstones = new(StringComparer.Ordinal);
    private readonly ConcurrentDictionary<string, string> _localChunks = new(StringComparer.Ordinal); // "fileId:index" -> path

    private readonly int _discoveryPort;
    private readonly bool _allowLoopback;

    private string _nodeId = Guid.NewGuid().ToString("N")[..12];
    private string _mobileToken = "";
    private string _roomKey = "";
    private string _hostName = Environment.MachineName;
    private IPAddress _localIp = IPAddress.Loopback;
    private string _subnet = "";
    private int _tcpPort;
    private string _cacheDir = "";
    private long _capacityBytes = MaxNodeQuotaBytes;
    private long _usedBytes;
    private int _inflight;
    private long _catalogVersion;
    private int _lanDeviceCount;
    private bool _running;
    private bool _leaving;
    private int _rebalancing;

    private TcpListener? _tcpListener;
    private UdpClient? _udpClient;
    private CancellationTokenSource? _cts;
    private Task? _tcpLoop;
    private Task? _udpLoop;
    private Task? _heartbeatLoop;

    public event Action<object>? StateChanged;
    public event Action<object>? TransferProgress;
    public event Action<string, string>? PoolActivity;

    public bool IsRunning => _running;
    public string NodeId => _nodeId;
    public string LocalIpString => _localIp.ToString();
    public int TcpPort => _tcpPort;
    public string CacheDirectory => _cacheDir;

    public LanFilePool(int discoveryPort = DefaultDiscoveryPort, bool allowLoopback = false)
    {
        _discoveryPort = discoveryPort;
        _allowLoopback = allowLoopback;
    }

    public sealed class PeerRecord
    {
        public string NodeId { get; set; } = "";
        public string HostName { get; set; } = "";
        public string Ip { get; set; } = "";
        public int Port { get; set; }
        public string Subnet { get; set; } = "";
        public long UsedBytes { get; set; }
        public long CapacityBytes { get; set; }
        public long FreeDiskBytes { get; set; }
        public int ChunkCount { get; set; }
        public int Inflight { get; set; }
        public long CatalogVersion { get; set; }
        public string RoomKey { get; set; } = "";
        public bool IsSelf { get; set; }
        public long LastSeenMs { get; set; }
        public double? RttMs { get; set; }
    }

    public sealed class PoolChunkMeta
    {
        public int Index { get; set; }
        public int Size { get; set; }
        public string Sha256 { get; set; } = "";
        public List<string> Holders { get; set; } = [];
    }

    public sealed class PoolFileEntry
    {
        public string FileId { get; set; } = "";
        public string Name { get; set; } = "";
        public long Size { get; set; }
        public string Sha256 { get; set; } = "";
        public string UploadedBy { get; set; } = "";
        public string UploadedByNodeId { get; set; } = "";
        public string UploadedByIp { get; set; } = "";
        public long UploadedAtMs { get; set; }
        public int ChunkSize { get; set; }
        public List<PoolChunkMeta> Chunks { get; set; } = [];
    }

    public sealed class PoolNoteEntry
    {
        public string NoteId { get; set; } = "";
        public string Text { get; set; } = "";
        public string Author { get; set; } = "";
        public string AuthorIp { get; set; } = "";
        public long CreatedAtMs { get; set; }
    }

    private sealed class CatalogWire
    {
        public long Version { get; set; }
        public string FromNodeId { get; set; } = "";
        public string RoomKey { get; set; } = "";
        public PeerRecord? Sender { get; set; }
        public List<PoolFileEntry> Files { get; set; } = [];
        public List<PoolNoteEntry> Notes { get; set; } = [];
        public Dictionary<string, long> Tombstones { get; set; } = [];
    }

    private sealed class BeaconPacket
    {
        public string Kind { get; set; } = "switchlan-pool-v1";
        public string Type { get; set; } = "hello"; // hello | probe | leave
        public string NodeId { get; set; } = "";
        public string HostName { get; set; } = "";
        public string Ip { get; set; } = "";
        public int Port { get; set; }
        public string Subnet { get; set; } = "";
        public long UsedBytes { get; set; }
        public long CapacityBytes { get; set; }
        public long FreeDiskBytes { get; set; }
        public int ChunkCount { get; set; }
        public int Inflight { get; set; }
        public long CatalogVersion { get; set; }
        public string RoomKey { get; set; } = "";
    }

    public async Task<object> StartAsync(string localIp, string? customHostName = null, int preferredTcpPort = DefaultTcpPortStart, string? roomCode = null)
    {
        if (_running)
            await LeaveAsync();

        if (!IPAddress.TryParse(localIp, out var ip) || ip.AddressFamily != AddressFamily.InterNetwork)
            throw new InvalidOperationException("请选择有效的私有 IPv4 网卡。");

        if (!IsAllowedLanIp(ip))
            throw new InvalidOperationException("局域网文件池仅允许在私有 IPv4 网段内启用。");

        _nodeId = Guid.NewGuid().ToString("N")[..12];
        _mobileToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        _roomKey = ComputeRoomKey(roomCode);
        _hostName = string.IsNullOrWhiteSpace(customHostName) ? Environment.MachineName : customHostName.Trim();
        _localIp = ip;
        var b = ip.GetAddressBytes();
        _subnet = $"{b[0]}.{b[1]}.{b[2]}.0/24";
        _usedBytes = 0;
        _inflight = 0;
        _catalogVersion = 0;
        _lanDeviceCount = 1;
        _leaving = false;
        _peers.Clear();
        _files.Clear();
        _notes.Clear();
        _tombstones.Clear();
        _localChunks.Clear();

        _cacheDir = Path.Combine(Path.GetTempPath(), "SwitchLAN-MeshPool", _nodeId);
        Directory.CreateDirectory(_cacheDir);
        _capacityBytes = ComputeNodeQuota(_cacheDir);

        // Start TCP peer service without admin privileges / HttpListener URLACL.
        _tcpListener = BindTcpListener(ip, preferredTcpPort, out _tcpPort);
        _cts = new CancellationTokenSource();
        _running = true;

        UpsertSelfPeer();

        // Start UDP discovery listener (best-effort; active TCP scan still works if UDP port is busy).
        TryStartUdpListener(ip);

        _tcpLoop = Task.Run(() => TcpAcceptLoopAsync(_cts.Token));
        if (_udpClient is not null)
            _udpLoop = Task.Run(() => UdpReceiveLoopAsync(_cts.Token));
        _heartbeatLoop = Task.Run(() => HeartbeatLoopAsync(_cts.Token));

        await SendBeaconAsync("probe");
        await SendBeaconAsync("hello");

        EmitState();
        return GetStateSnapshot();
    }

    /// <summary>
    /// Actively discovers LAN devices and SwitchLAN peers on the selected /24 subnet.
    /// </summary>
    public async Task<object> ScanPeersAsync(IEnumerable<string>? hintIps = null, CancellationToken cancel = default)
    {
        if (!_running)
            throw new InvalidOperationException("请先开启局域网文件共享池。");

        var linked = CancellationTokenSource.CreateLinkedTokenSource(cancel, _cts?.Token ?? CancellationToken.None);
        var ct = linked.Token;

        await SendBeaconAsync("probe");
        await SendBeaconAsync("hello");

        if (_allowLoopback && IPAddress.IsLoopback(_localIp))
        {
            // Local multi-node verification path across DefaultTcpPortStart..DefaultTcpPortStart+10
            var probeTasks = Enumerable.Range(DefaultTcpPortStart, 12)
                .Where(p => p != _tcpPort)
                .Select(p => ProbePeerHttpAsync("127.0.0.1", p, ct));
            await Task.WhenAll(probeTasks);
            _lanDeviceCount = Math.Max(1, _peers.Count);
            EmitState();
            return GetStateSnapshot();
        }

        var octets = _localIp.GetAddressBytes();
        var targets = new HashSet<string>(StringComparer.Ordinal);
        if (hintIps is not null)
        {
            foreach (var h in hintIps)
            {
                if (IPAddress.TryParse(h, out var hip) && SameSubnet(_localIp, hip) && !hip.Equals(_localIp))
                    targets.Add(hip.ToString());
            }
        }

        // Also pull live OS IPv4 neighbor cache for instant zero-latency peer hints.
        try
        {
            var neighbors = LanNeighbors.Capture(_localIp.ToString());
            var json = JsonSerializer.Serialize(neighbors);
            using var doc = JsonDocument.Parse(json);
            if (doc.RootElement.TryGetProperty("neighbors", out var arr) && arr.ValueKind == JsonValueKind.Array)
            {
                foreach (var n in arr.EnumerateArray())
                {
                    if (n.TryGetProperty("ip", out var ipEl) && ipEl.ValueKind == JsonValueKind.String)
                    {
                        var nip = ipEl.GetString() ?? "";
                        if (IPAddress.TryParse(nip, out var parsed) && SameSubnet(_localIp, parsed) && !parsed.Equals(_localIp))
                            targets.Add(nip);
                    }
                }
            }
        }
        catch { }

        // Bounded ICMP + UDP probe across /24 so even machines not yet in ARP table respond.
        var responsive = new ConcurrentBag<string>();
        responsive.Add(_localIp.ToString());
        using var pingSem = new SemaphoreSlim(32);
        var allHosts = Enumerable.Range(1, 254)
            .Select(i => $"{octets[0]}.{octets[1]}.{octets[2]}.{i}")
            .Where(ipStr => ipStr != _localIp.ToString())
            .ToArray();

        // Send directed UDP probes to every host on the /24 (fast fire-and-forget for routers blocking broadcast)
        _ = SendDirectedProbesAsync(allHosts, ct);

        await Task.WhenAll(allHosts.Select(async host =>
        {
            await pingSem.WaitAsync(ct);
            try
            {
                bool alive = targets.Contains(host);
                if (!alive)
                {
                    using var ping = new Ping();
                    var reply = await ping.SendPingAsync(host, 240);
                    alive = reply.Status == IPStatus.Success;
                }
                if (alive)
                {
                    responsive.Add(host);
                    await ProbePeerHttpAsync(host, DefaultTcpPortStart, ct);
                }
            }
            catch { }
            finally { pingSem.Release(); }
        }));

        _lanDeviceCount = Math.Max(responsive.Distinct().Count(), _peers.Count);
        await SyncWithAllPeersAsync(ct);
        _ = TriggerRebalanceAsync();
        EmitState();
        return GetStateSnapshot();
    }

    /// <summary>
    /// Adds local files or folders (via drag-and-drop or picker) into the distributed load-balanced cache pool.
    /// Folders are zipped into a temporary archive automatically before chunking.
    /// </summary>
    public async Task<object> AddFilesAsync(IReadOnlyList<string> filePaths, CancellationToken cancel = default)
    {
        if (!_running || _leaving)
            throw new InvalidOperationException("请先启动局域网文件共享池后再拖入文件。");

        var validEntries = filePaths
            .Where(p => !string.IsNullOrWhiteSpace(p) && (File.Exists(p) || Directory.Exists(p)))
            .Distinct(StringComparer.OrdinalIgnoreCase)
            .Take(40)
            .ToList();

        if (validEntries.Count == 0)
            throw new InvalidOperationException("未找到可共享的文件或文件夹。");

        var linked = CancellationTokenSource.CreateLinkedTokenSource(cancel, _cts?.Token ?? CancellationToken.None);
        var ct = linked.Token;

        var added = new List<PoolFileEntry>();
        foreach (var path in validEntries)
        {
            ct.ThrowIfCancellationRequested();
            if (Directory.Exists(path))
            {
                var (tempZip, displayName) = await PackFolderToTempZipAsync(path, ct);
                try
                {
                    var info = new FileInfo(tempZip);
                    if (info.Length <= 0)
                        throw new InvalidOperationException($"文件夹「{displayName}」为空，无法加入缓存池。");
                    if (info.Length > MaxSingleFileBytes)
                        throw new InvalidOperationException($"文件夹「{displayName}」打包后超过单文件 1 GB 上限。");

                    var entry = await IngestSingleFileAsync(info, ct, displayNameOverride: displayName);
                    added.Add(entry);
                }
                finally
                {
                    try { if (File.Exists(tempZip)) File.Delete(tempZip); } catch { }
                }
            }
            else
            {
                var info = new FileInfo(path);
                if (info.Length <= 0)
                    throw new InvalidOperationException($"文件「{info.Name}」为空文件，无法加入缓存池。");
                if (info.Length > MaxSingleFileBytes)
                    throw new InvalidOperationException($"文件「{info.Name}」超过单文件 1 GB 缓存池上限。");

                var entry = await IngestSingleFileAsync(info, ct);
                added.Add(entry);
            }
        }

        await SyncWithAllPeersAsync(ct);
        EmitState();
        return new { added = added.Count, state = GetStateSnapshot() };
    }

    private async Task<(string TempZipPath, string DisplayName)> PackFolderToTempZipAsync(string folderPath, CancellationToken ct)
    {
        var dirInfo = new DirectoryInfo(folderPath);
        if (!dirInfo.Exists) throw new DirectoryNotFoundException("找不到指定文件夹。");
        var folderName = string.IsNullOrWhiteSpace(dirInfo.Name) ? "folder" : dirInfo.Name.Trim();
        var displayName = folderName + ".zip";
        var tempZip = Path.Combine(_cacheDir, "dir_" + Guid.NewGuid().ToString("N") + ".zip");

        var files = new List<(string FullPath, string RelPath, long Length)>();
        long totalRaw = 0;
        var stack = new Stack<DirectoryInfo>();
        stack.Push(dirInfo);
        while (stack.Count > 0)
        {
            ct.ThrowIfCancellationRequested();
            var cur = stack.Pop();
            if (cur.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
            foreach (var sub in cur.EnumerateDirectories())
            {
                if (!sub.Attributes.HasFlag(FileAttributes.ReparsePoint))
                    stack.Push(sub);
            }
            foreach (var f in cur.EnumerateFiles())
            {
                if (f.Attributes.HasFlag(FileAttributes.ReparsePoint)) continue;
                totalRaw += f.Length;
                if (totalRaw > MaxSingleFileBytes * 2)
                    throw new InvalidOperationException($"文件夹「{folderName}」体积过大，请分批或手动压缩后加入。");
                var rel = Path.GetRelativePath(dirInfo.FullName, f.FullName).Replace('\\', '/');
                files.Add((f.FullName, rel, f.Length));
                if (files.Count > 2000)
                    throw new InvalidOperationException($"文件夹「{folderName}」包含超过 2000 个文件，请先压缩再加入。");
            }
        }

        if (files.Count == 0)
            throw new InvalidOperationException($"文件夹「{folderName}」内没有可共享的文件。");

        await Task.Run(() =>
        {
            using var zip = ZipFile.Open(tempZip, ZipArchiveMode.Create, Encoding.UTF8);
            foreach (var (full, rel, _) in files)
            {
                ct.ThrowIfCancellationRequested();
                zip.CreateEntryFromFile(full, rel, CompressionLevel.Fastest);
            }
        }, ct);

        return (tempZip, displayName);
    }

    private async Task<PoolFileEntry> IngestSingleFileAsync(FileInfo info, CancellationToken ct, string? displayNameOverride = null)
    {
        Interlocked.Increment(ref _inflight);
        UpsertSelfPeer();
        var fileId = Guid.NewGuid().ToString("N")[..16];
        var shownName = string.IsNullOrWhiteSpace(displayNameOverride) ? info.Name : displayNameOverride.Trim();
        int totalChunks = (int)Math.Ceiling((double)info.Length / ChunkSize);
        var chunks = new List<PoolChunkMeta>(totalChunks);
        var pendingLoad = new Dictionary<string, long>(StringComparer.Ordinal);
        var sw = Stopwatch.StartNew();

        try
        {
            using var fileHasher = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            await using var stream = new FileStream(info.FullName, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, useAsync: true);
            var buffer = new byte[ChunkSize];
            long transferred = 0;

            for (int index = 0; index < totalChunks; index++)
            {
                ct.ThrowIfCancellationRequested();
                int toRead = (int)Math.Min(ChunkSize, info.Length - transferred);
                int offset = 0;
                while (offset < toRead)
                {
                    int n = await stream.ReadAsync(buffer.AsMemory(offset, toRead - offset), ct);
                    if (n == 0) break;
                    offset += n;
                }

                var chunkData = offset == buffer.Length ? buffer : buffer[..offset];
                fileHasher.AppendData(chunkData);
                var chunkHash = Convert.ToHexString(SHA256.HashData(chunkData)).ToLowerInvariant();

                // Load-balanced placement across all online peers with R = min(2, onlinePeers)
                var targets = SelectTargetNodes(fileId, index, offset, pendingLoad, excludeNodeIds: null);
                var holders = new List<string>();

                foreach (var target in targets)
                {
                    if (target.IsSelf)
                    {
                        SaveLocalChunk(fileId, index, chunkData);
                        holders.Add(_nodeId);
                        pendingLoad[_nodeId] = pendingLoad.GetValueOrDefault(_nodeId) + offset;
                    }
                    else
                    {
                        bool ok = await PushChunkToPeerAsync(target, fileId, index, chunkHash, chunkData, ct);
                        if (ok)
                        {
                            holders.Add(target.NodeId);
                            pendingLoad[target.NodeId] = pendingLoad.GetValueOrDefault(target.NodeId) + offset;
                            target.UsedBytes += offset;
                            target.ChunkCount += 1;
                        }
                    }
                }

                // Fallback guarantee: never lose a chunk if a remote peer dropped mid-upload.
                if (holders.Count == 0)
                {
                    SaveLocalChunk(fileId, index, chunkData);
                    holders.Add(_nodeId);
                }

                chunks.Add(new PoolChunkMeta
                {
                    Index = index,
                    Size = offset,
                    Sha256 = chunkHash,
                    Holders = holders
                });

                transferred += offset;
                int pct = (int)Math.Round(100.0 * transferred / Math.Max(1L, info.Length));
                double elapsedSec = Math.Max(0.05, sw.Elapsed.TotalSeconds);
                double bps = transferred / elapsedSec;
                double etaSec = bps > 1 ? Math.Max(0, (info.Length - transferred) / bps) : 0;
                TransferProgress?.Invoke(new
                {
                    direction = "upload",
                    fileId,
                    fileName = shownName,
                    percent = pct,
                    doneBytes = transferred,
                    totalBytes = info.Length,
                    bytesPerSec = Math.Round(bps),
                    etaSeconds = Math.Round(etaSec, 1),
                    chunk = index + 1,
                    totalChunks
                });
            }

            var entry = new PoolFileEntry
            {
                FileId = fileId,
                Name = shownName,
                Size = info.Length,
                Sha256 = Convert.ToHexString(fileHasher.GetHashAndReset()).ToLowerInvariant(),
                UploadedBy = _hostName,
                UploadedByNodeId = _nodeId,
                UploadedByIp = _localIp.ToString(),
                UploadedAtMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                ChunkSize = ChunkSize,
                Chunks = chunks
            };

            lock (_sync)
            {
                _files[fileId] = entry;
                _catalogVersion++;
            }
            UpsertSelfPeer();
            PoolActivity?.Invoke("pool-file-added", $"{shownName} 已均衡分发至 {chunks.SelectMany(c => c.Holders).Distinct().Count()} 台节点");
            return entry;
        }
        finally
        {
            Interlocked.Decrement(ref _inflight);
            UpsertSelfPeer();
        }
    }

    /// <summary>
    /// Downloads a file from the distributed cache pool by fetching chunks from local or least-loaded peers.
    /// </summary>
    public async Task<object> DownloadFileAsync(string fileId, string destinationPath, CancellationToken cancel = default)
    {
        if (!_running)
            throw new InvalidOperationException("局域网文件共享池未启动。");
        if (!_files.TryGetValue(fileId, out var entry))
            throw new InvalidOperationException("缓存池中找不到该文件，可能已被移除。");

        var fullDest = Path.GetFullPath(destinationPath);
        var dir = Path.GetDirectoryName(fullDest);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var tempDest = fullDest + ".part";

        var linked = CancellationTokenSource.CreateLinkedTokenSource(cancel, _cts?.Token ?? CancellationToken.None);
        var ct = linked.Token;

        Interlocked.Increment(ref _inflight);
        UpsertSelfPeer();

        try
        {
            using var fileHasher = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
            long written = 0;
            var sw = Stopwatch.StartNew();

            await using (var outStream = new FileStream(tempDest, FileMode.Create, FileAccess.Write, FileShare.None, 65536, useAsync: true))
            {
                foreach (var chunk in entry.Chunks.OrderBy(c => c.Index))
                {
                    ct.ThrowIfCancellationRequested();
                    var bytes = await FetchChunkBytesAsync(fileId, chunk, ct)
                        ?? throw new IOException($"无法获取分片 #{chunk.Index + 1}，持有该分片的节点可能已离线。");

                    var actualHash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
                    if (!string.Equals(actualHash, chunk.Sha256, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException($"分片 #{chunk.Index + 1} 校验和不一致，传输已中止。");

                    await outStream.WriteAsync(bytes, ct);
                    fileHasher.AppendData(bytes);
                    written += bytes.Length;

                    int pct = (int)Math.Round(100.0 * written / Math.Max(1L, entry.Size));
                    double elapsedSec = Math.Max(0.05, sw.Elapsed.TotalSeconds);
                    double bps = written / elapsedSec;
                    double etaSec = bps > 1 ? Math.Max(0, (entry.Size - written) / bps) : 0;
                    TransferProgress?.Invoke(new
                    {
                        direction = "download",
                        fileId,
                        fileName = entry.Name,
                        percent = pct,
                        doneBytes = written,
                        totalBytes = entry.Size,
                        bytesPerSec = Math.Round(bps),
                        etaSeconds = Math.Round(etaSec, 1),
                        chunk = chunk.Index + 1,
                        totalChunks = entry.Chunks.Count
                    });
                }
            }

            var finalHash = Convert.ToHexString(fileHasher.GetHashAndReset()).ToLowerInvariant();
            if (!string.Equals(finalHash, entry.Sha256, StringComparison.OrdinalIgnoreCase))
                throw new InvalidDataException("完整文件 SHA-256 校验未通过。");

            File.Move(tempDest, fullDest, overwrite: true);
            return new { fileId, fileName = entry.Name, path = fullDest, size = entry.Size, sha256 = finalHash };
        }
        catch
        {
            try { if (File.Exists(tempDest)) File.Delete(tempDest); } catch { }
            throw;
        }
        finally
        {
            Interlocked.Decrement(ref _inflight);
            UpsertSelfPeer();
        }
    }

    public async Task<object> RemoveFileAsync(string fileId, CancellationToken cancel = default)
    {
        if (!_running)
            throw new InvalidOperationException("局域网文件共享池未启动。");

        lock (_sync)
        {
            _tombstones[fileId] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            _files.TryRemove(fileId, out _);
            _catalogVersion++;
        }

        DeleteLocalChunksForFile(fileId);
        UpsertSelfPeer();
        await SyncWithAllPeersAsync(cancel);
        EmitState();
        return GetStateSnapshot();
    }

    /// <summary>
    /// Adds a shared text snippet / link / clipboard note to the ephemeral mesh pool.
    /// </summary>
    public async Task<object> AddNoteAsync(string text, string? authorOverride = null, string? authorIpOverride = null, CancellationToken cancel = default)
    {
        if (!_running || _leaving)
            throw new InvalidOperationException("请先启动局域网文件共享池。");
        var clean = (text ?? "").Trim();
        if (clean.Length == 0) throw new InvalidOperationException("请输入要共享的文本或链接。");
        if (clean.Length > 4000) clean = clean[..4000];

        var note = new PoolNoteEntry
        {
            NoteId = "n_" + Guid.NewGuid().ToString("N")[..12],
            Text = clean,
            Author = string.IsNullOrWhiteSpace(authorOverride) ? _hostName : authorOverride.Trim(),
            AuthorIp = string.IsNullOrWhiteSpace(authorIpOverride) ? _localIp.ToString() : authorIpOverride.Trim(),
            CreatedAtMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds()
        };
        lock (_sync)
        {
            _notes[note.NoteId] = note;
            _catalogVersion++;
        }
        UpsertSelfPeer();
        await SyncWithAllPeersAsync(cancel);
        EmitState();
        return new { note, state = GetStateSnapshot() };
    }

    public async Task<object> RemoveNoteAsync(string noteId, CancellationToken cancel = default)
    {
        if (!_running) throw new InvalidOperationException("局域网文件共享池未启动。");
        lock (_sync)
        {
            _tombstones[noteId] = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            _notes.TryRemove(noteId, out _);
            _catalogVersion++;
        }
        UpsertSelfPeer();
        await SyncWithAllPeersAsync(cancel);
        EmitState();
        return GetStateSnapshot();
    }

    public async Task<object> RebalanceNowAsync(CancellationToken cancel = default)
    {
        if (!_running) throw new InvalidOperationException("局域网文件共享池未启动。");
        await SyncWithAllPeersAsync(cancel);
        await TriggerRebalanceAsync();
        EmitState();
        return GetStateSnapshot();
    }

    public object RotateMobileToken()
    {
        if (!_running) throw new InvalidOperationException("局域网文件共享池未启动。");
        _mobileToken = Convert.ToHexString(RandomNumberGenerator.GetBytes(16)).ToLowerInvariant();
        EmitState();
        return GetStateSnapshot();
    }

    public async Task<object> DownloadBatchZipAsync(IReadOnlyList<string> fileIds, string destinationZipPath, CancellationToken cancel = default)
    {
        if (!_running)
            throw new InvalidOperationException("局域网文件共享池未启动。");

        var entries = fileIds
            .Where(id => !string.IsNullOrWhiteSpace(id))
            .Distinct(StringComparer.Ordinal)
            .Select(id => _files.TryGetValue(id, out var e) ? e : null)
            .Where(e => e is not null)
            .Cast<PoolFileEntry>()
            .ToList();

        if (entries.Count == 0)
            throw new InvalidOperationException("没有找到可打包下载的共享文件。");

        var fullDest = Path.GetFullPath(destinationZipPath);
        var dir = Path.GetDirectoryName(fullDest);
        if (!string.IsNullOrEmpty(dir)) Directory.CreateDirectory(dir);
        var tempDest = fullDest + ".part";
        var linked = CancellationTokenSource.CreateLinkedTokenSource(cancel, _cts?.Token ?? CancellationToken.None);
        var ct = linked.Token;

        Interlocked.Increment(ref _inflight);
        UpsertSelfPeer();

        try
        {
            long totalSize = Math.Max(1L, entries.Sum(e => e.Size));
            long written = 0;
            int totalChunks = Math.Max(1, entries.Sum(e => e.Chunks.Count));
            int doneChunks = 0;
            var sw = Stopwatch.StartNew();
            var usedNames = new HashSet<string>(StringComparer.OrdinalIgnoreCase);

            using (var zip = ZipFile.Open(tempDest, ZipArchiveMode.Create, Encoding.UTF8))
            {
                foreach (var entry in entries)
                {
                    ct.ThrowIfCancellationRequested();
                    string entryName = entry.Name;
                    if (!usedNames.Add(entryName))
                    {
                        var stem = Path.GetFileNameWithoutExtension(entry.Name);
                        var ext = Path.GetExtension(entry.Name);
                        int seq = 2;
                        do { entryName = $"{stem} ({seq++}){ext}"; } while (!usedNames.Add(entryName));
                    }

                    var zipEntry = zip.CreateEntry(entryName, CompressionLevel.Fastest);
                    using var fileHasher = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
                    await using (var dst = zipEntry.Open())
                    {
                        foreach (var chunk in entry.Chunks.OrderBy(c => c.Index))
                        {
                            ct.ThrowIfCancellationRequested();
                            var bytes = await FetchChunkBytesAsync(entry.FileId, chunk, ct)
                                ?? throw new IOException($"文件「{entry.Name}」分片 #{chunk.Index + 1} 获取失败。");
                            var actualHash = Convert.ToHexString(SHA256.HashData(bytes)).ToLowerInvariant();
                            if (!string.Equals(actualHash, chunk.Sha256, StringComparison.OrdinalIgnoreCase))
                                throw new InvalidDataException($"文件「{entry.Name}」分片 #{chunk.Index + 1} 校验不一致。");

                            await dst.WriteAsync(bytes, ct);
                            fileHasher.AppendData(bytes);
                            written += bytes.Length;
                            doneChunks++;

                            int pct = (int)Math.Round(100.0 * written / totalSize);
                            double elapsedSec = Math.Max(0.05, sw.Elapsed.TotalSeconds);
                            double bps = written / elapsedSec;
                            double etaSec = bps > 1 ? Math.Max(0, (totalSize - written) / bps) : 0;
                            TransferProgress?.Invoke(new
                            {
                                direction = "download",
                                fileId = "batch",
                                fileName = $"批量打包 ({entries.Count} 个文件)",
                                percent = pct,
                                doneBytes = written,
                                totalBytes = totalSize,
                                bytesPerSec = Math.Round(bps),
                                etaSeconds = Math.Round(etaSec, 1),
                                chunk = doneChunks,
                                totalChunks
                            });
                        }
                    }

                    var finalHash = Convert.ToHexString(fileHasher.GetHashAndReset()).ToLowerInvariant();
                    if (!string.Equals(finalHash, entry.Sha256, StringComparison.OrdinalIgnoreCase))
                        throw new InvalidDataException($"文件「{entry.Name}」SHA-256 校验未通过。");
                }
            }

            File.Move(tempDest, fullDest, overwrite: true);
            return new { count = entries.Count, fileName = Path.GetFileName(fullDest), path = fullDest, size = new FileInfo(fullDest).Length };
        }
        catch
        {
            try { if (File.Exists(tempDest)) File.Delete(tempDest); } catch { }
            throw;
        }
        finally
        {
            Interlocked.Decrement(ref _inflight);
            UpsertSelfPeer();
        }
    }

    public async Task<object> ReadFilePreviewAsync(string fileId, CancellationToken cancel = default)
    {
        if (!_running) throw new InvalidOperationException("局域网文件共享池未启动。");
        if (!_files.TryGetValue(fileId, out var entry))
            throw new InvalidOperationException("找不到该文件，可能已被移除。");

        var ext = Path.GetExtension(entry.Name).ToLowerInvariant();
        string? imageMime = ext switch
        {
            ".png" => "image/png",
            ".jpg" or ".jpeg" => "image/jpeg",
            ".gif" => "image/gif",
            ".webp" => "image/webp",
            ".bmp" => "image/bmp",
            _ => null
        };

        var linked = CancellationTokenSource.CreateLinkedTokenSource(cancel, _cts?.Token ?? CancellationToken.None);
        var ct = linked.Token;

        if (imageMime is not null)
        {
            if (entry.Size > 8L * 1024 * 1024)
                return new { fileId, name = entry.Name, size = entry.Size, kind = "unsupported", reason = "图片超过 8 MB，建议直接保存到本地查看。" };

            using var ms = new MemoryStream((int)entry.Size);
            foreach (var chunk in entry.Chunks.OrderBy(c => c.Index))
            {
                var bytes = await FetchChunkBytesAsync(fileId, chunk, ct)
                    ?? throw new IOException($"无法读取分片 #{chunk.Index + 1}。");
                ms.Write(bytes, 0, bytes.Length);
            }
            return new
            {
                fileId,
                name = entry.Name,
                size = entry.Size,
                kind = "image",
                mime = imageMime,
                dataUrl = $"data:{imageMime};base64,{Convert.ToBase64String(ms.ToArray())}"
            };
        }

        bool isText = ext is ".txt" or ".md" or ".json" or ".js" or ".ts" or ".css" or ".html" or ".htm"
            or ".xml" or ".csv" or ".log" or ".ps1" or ".cs" or ".py" or ".yml" or ".yaml"
            or ".ini" or ".conf" or ".sh" or ".bat" or ".cmd" or ".sql" or ".env";
        if (isText)
        {
            if (entry.Size > 2L * 1024 * 1024)
                return new { fileId, name = entry.Name, size = entry.Size, kind = "unsupported", reason = "文本文件超过 2 MB，请下载后查看。" };

            const int maxPreviewBytes = 64 * 1024;
            using var ms = new MemoryStream((int)Math.Min(entry.Size, maxPreviewBytes));
            foreach (var chunk in entry.Chunks.OrderBy(c => c.Index))
            {
                var bytes = await FetchChunkBytesAsync(fileId, chunk, ct)
                    ?? throw new IOException($"无法读取分片 #{chunk.Index + 1}。");
                int take = (int)Math.Min(bytes.Length, maxPreviewBytes - ms.Length);
                if (take > 0) ms.Write(bytes, 0, take);
                if (ms.Length >= maxPreviewBytes) break;
            }
            var raw = ms.ToArray();
            var text = Encoding.UTF8.GetString(raw);
            return new
            {
                fileId,
                name = entry.Name,
                size = entry.Size,
                kind = "text",
                text,
                truncated = entry.Size > maxPreviewBytes
            };
        }

        return new { fileId, name = entry.Name, size = entry.Size, kind = "unsupported", reason = "该文件格式暂不支持在线预览，请点击保存后打开。" };
    }

    /// <summary>
    /// Ingests a streamed temporary upload file (e.g. from mobile QR browser upload) into the load-balanced mesh.
    /// </summary>
    private async Task<PoolFileEntry> IngestUploadedTempFileAsync(string tempFile, string fileName, string uploader, string uploaderIp, CancellationToken ct)
    {
        var safeName = string.IsNullOrWhiteSpace(fileName) ? "mobile-upload.bin" : Path.GetFileName(fileName);
        try
        {
            var info = new FileInfo(tempFile);
            if (!info.Exists || info.Length <= 0)
                throw new InvalidOperationException("上传文件为空。");
            var entry = await IngestSingleFileAsync(info, ct, displayNameOverride: safeName);
            lock (_sync)
            {
                entry.Name = safeName;
                entry.UploadedBy = uploader;
                entry.UploadedByIp = uploaderIp;
                _catalogVersion++;
            }
            await SyncWithAllPeersAsync(ct);
            EmitState();
            return entry;
        }
        finally
        {
            try { if (File.Exists(tempFile)) File.Delete(tempFile); } catch { }
        }
    }

    /// <summary>
    /// Graceful leave:
    /// - If other peers remain online, hands off any sole-copy chunks to them so all files stay intact.
    /// - If this node is the LAST peer in the pool, wipes the pool cleanly so it disappears until files are added again.
    /// </summary>
    public async Task<object> LeaveAsync()
    {
        if (!_running) return GetStateSnapshot();
        _leaving = true;

        bool wasLastPeer = false;
        int handedOffChunks = 0;

        try
        {
            var others = GetRemoteOnlinePeers();
            if (others.Count > 0)
            {
                using var handoffCts = new CancellationTokenSource(TimeSpan.FromSeconds(10));
                handedOffChunks = await HandoffSoleChunksAsync(others, handoffCts.Token);

                // Sync updated holder list first so peers know where handed-off chunks live.
                await SyncWithAllPeersAsync(handoffCts.Token);

                // Notify peers that this node is leaving (peers keep all files, only drop this nodeId).
                var leavePayload = JsonSerializer.Serialize(new { nodeId = _nodeId }, JsonOpts);
                await Task.WhenAll(others.Select(async peer =>
                {
                    try
                    {
                        using var content = new StringContent(leavePayload, Encoding.UTF8, "application/json");
                        using var req = CreatePeerRequest(HttpMethod.Post, $"http://{peer.Ip}:{peer.Port}/api/pool/leave", content);
                        await _http.SendAsync(req, handoffCts.Token);
                    }
                    catch { }
                }));
                await SendBeaconAsync("leave");
            }
            else
            {
                wasLastPeer = true;
            }
        }
        catch { }
        finally
        {
            _running = false;
            try { _cts?.Cancel(); } catch { }
            try { _tcpListener?.Stop(); } catch { }
            try { _udpClient?.Close(); _udpClient?.Dispose(); } catch { }
            _tcpListener = null;
            _udpClient = null;
            _cts?.Dispose();
            _cts = null;

            _peers.Clear();
            _files.Clear();
            _notes.Clear();
            _tombstones.Clear();
            _localChunks.Clear();
            _mobileToken = "";
            _usedBytes = 0;
            _leaving = false;

            if (!string.IsNullOrEmpty(_cacheDir))
            {
                try { if (Directory.Exists(_cacheDir)) Directory.Delete(_cacheDir, recursive: true); } catch { }
            }
        }

        EmitState();
        return new
        {
            wasLastPeer,
            handedOffChunks,
            poolDestroyed = wasLastPeer,
            state = GetStateSnapshot()
        };
    }

    private async Task<int> HandoffSoleChunksAsync(List<PeerRecord> others, CancellationToken ct)
    {
        int handedOff = 0;
        var pendingLoad = new Dictionary<string, long>(StringComparer.Ordinal);
        var excludeSelf = new HashSet<string>(StringComparer.Ordinal) { _nodeId };

        foreach (var entry in _files.Values.ToList())
        {
            foreach (var chunk in entry.Chunks)
            {
                bool iHold = chunk.Holders.Contains(_nodeId);
                bool othersHold = chunk.Holders.Any(h => h != _nodeId && _peers.ContainsKey(h));
                if (!iHold || othersHold) continue;

                var localBytes = ReadLocalChunk(entry.FileId, chunk.Index);
                if (localBytes is null) continue;

                var targets = SelectTargetNodes(entry.FileId, chunk.Index, localBytes.Length, pendingLoad, excludeSelf);
                foreach (var target in targets.Take(Math.Min(2, others.Count)))
                {
                    if (await PushChunkToPeerAsync(target, entry.FileId, chunk.Index, chunk.Sha256, localBytes, ct))
                    {
                        lock (_sync)
                        {
                            if (!chunk.Holders.Contains(target.NodeId)) chunk.Holders.Add(target.NodeId);
                            chunk.Holders.Remove(_nodeId);
                            _catalogVersion++;
                        }
                        pendingLoad[target.NodeId] = pendingLoad.GetValueOrDefault(target.NodeId) + localBytes.Length;
                        handedOff++;
                        break;
                    }
                }
            }
        }

        return handedOff;
    }

    private async Task TriggerRebalanceAsync()
    {
        if (!_running || _leaving) return;
        if (Interlocked.CompareExchange(ref _rebalancing, 1, 0) != 0) return;

        try
        {
            var ct = _cts?.Token ?? CancellationToken.None;
            var online = GetAllOnlinePeers();
            if (online.Count < 2) return;

            int desiredReplicas = Math.Min(2, online.Count);
            var pendingLoad = new Dictionary<string, long>(StringComparer.Ordinal);
            bool changed = false;

            // Phase 1: Auto-heal under-replicated chunks held locally.
            foreach (var entry in _files.Values.ToList())
            {
                foreach (var chunk in entry.Chunks)
                {
                    ct.ThrowIfCancellationRequested();
                    if (!chunk.Holders.Contains(_nodeId)) continue;
                    var activeHolders = chunk.Holders.Where(h => _peers.ContainsKey(h)).Distinct().ToList();
                    if (activeHolders.Count >= desiredReplicas) continue;

                    var data = ReadLocalChunk(entry.FileId, chunk.Index);
                    if (data is null) continue;

                    var exclude = new HashSet<string>(activeHolders, StringComparer.Ordinal);
                    var candidates = SelectTargetNodes(entry.FileId, chunk.Index, data.Length, pendingLoad, exclude);
                    foreach (var target in candidates)
                    {
                        if (target.IsSelf) continue;
                        if (await PushChunkToPeerAsync(target, entry.FileId, chunk.Index, chunk.Sha256, data, ct))
                        {
                            lock (_sync)
                            {
                                if (!chunk.Holders.Contains(target.NodeId)) chunk.Holders.Add(target.NodeId);
                                _catalogVersion++;
                            }
                            pendingLoad[target.NodeId] = pendingLoad.GetValueOrDefault(target.NodeId) + data.Length;
                            changed = true;
                            if (chunk.Holders.Count(h => _peers.ContainsKey(h)) >= desiredReplicas)
                                break;
                        }
                    }
                }
            }

            if (changed)
            {
                await SyncWithAllPeersAsync(ct);
                EmitState();
            }
        }
        catch { }
        finally
        {
            Interlocked.Exchange(ref _rebalancing, 0);
        }
    }

    private List<PeerRecord> SelectTargetNodes(
        string fileId,
        int chunkIndex,
        long chunkBytes,
        Dictionary<string, long> pendingLoad,
        HashSet<string>? excludeNodeIds)
    {
        var online = GetAllOnlinePeers()
            .Where(p => excludeNodeIds is null || !excludeNodeIds.Contains(p.NodeId))
            .Where(p => p.CapacityBytes - (p.UsedBytes + pendingLoad.GetValueOrDefault(p.NodeId)) >= chunkBytes)
            .ToList();

        if (online.Count == 0)
            online = GetAllOnlinePeers().Where(p => excludeNodeIds is null || !excludeNodeIds.Contains(p.NodeId)).ToList();

        int replicas = Math.Min(2, online.Count);
        if (replicas == 0) return [];

        // Deterministic tie-breaker offset + real-time weighted load score so chunks spread evenly across machines.
        int seed = Math.Abs(HashCode.Combine(fileId, chunkIndex));
        return online
            .OrderBy(p =>
            {
                double effectiveUsed = p.UsedBytes + pendingLoad.GetValueOrDefault(p.NodeId);
                double utilization = effectiveUsed / Math.Max(1.0, p.CapacityBytes);
                double inflightPenalty = p.Inflight * 0.12;
                double tinyTieBreaker = ((Math.Abs(HashCode.Combine(p.NodeId, seed)) % 1000) / 1_000_000.0);
                return utilization + inflightPenalty + tinyTieBreaker;
            })
            .Take(replicas)
            .ToList();
    }

    private async Task<byte[]?> FetchChunkBytesAsync(string fileId, PoolChunkMeta chunk, CancellationToken ct)
    {
        // Fast path: local disk cache.
        var local = ReadLocalChunk(fileId, chunk.Index);
        if (local is not null) return local;

        // Remote path: prefer least-loaded / lowest-RTT online holder.
        var holders = chunk.Holders
            .Where(h => h != _nodeId && _peers.TryGetValue(h, out _))
            .Select(h => _peers[h])
            .OrderBy(p => p.Inflight * 0.2 + (p.RttMs ?? 15.0) / 100.0)
            .ToList();

        foreach (var peer in holders)
        {
            try
            {
                using var req = CreatePeerRequest(HttpMethod.Get, $"http://{peer.Ip}:{peer.Port}/api/pool/chunk/{fileId}/{chunk.Index}");
                using var resp = await _http.SendAsync(req, ct);
                if (resp.IsSuccessStatusCode)
                    return await resp.Content.ReadAsByteArrayAsync(ct);
            }
            catch { }
        }

        return null;
    }

    private async Task<bool> PushChunkToPeerAsync(PeerRecord peer, string fileId, int index, string sha256, byte[] data, CancellationToken ct)
    {
        try
        {
            using var content = new ByteArrayContent(data);
            content.Headers.ContentType = new System.Net.Http.Headers.MediaTypeHeaderValue("application/octet-stream");
            using var req = CreatePeerRequest(HttpMethod.Put, $"http://{peer.Ip}:{peer.Port}/api/pool/chunk/{fileId}/{index}?sha256={sha256}", content);
            using var resp = await _http.SendAsync(req, ct);
            return resp.IsSuccessStatusCode;
        }
        catch
        {
            return false;
        }
    }

    private async Task SyncWithAllPeersAsync(CancellationToken ct)
    {
        var others = GetRemoteOnlinePeers();
        if (others.Count == 0) return;

        var wire = BuildCatalogWire();
        var payload = JsonSerializer.Serialize(wire, JsonOpts);

        await Task.WhenAll(others.Select(async peer =>
        {
            try
            {
                using var content = new StringContent(payload, Encoding.UTF8, "application/json");
                using var req = CreatePeerRequest(HttpMethod.Post, $"http://{peer.Ip}:{peer.Port}/api/pool/sync", content);
                using var resp = await _http.SendAsync(req, ct);
                if (resp.IsSuccessStatusCode)
                {
                    var body = await resp.Content.ReadAsStringAsync(ct);
                    var remote = JsonSerializer.Deserialize<CatalogWire>(body, JsonOpts);
                    if (remote is not null && string.Equals(remote.RoomKey ?? "", _roomKey, StringComparison.Ordinal))
                        MergeCatalog(remote);
                }
            }
            catch { }
        }));
    }

    private CatalogWire BuildCatalogWire()
    {
        lock (_sync)
        {
            return new CatalogWire
            {
                Version = _catalogVersion,
                FromNodeId = _nodeId,
                RoomKey = _roomKey,
                Sender = _peers.TryGetValue(_nodeId, out var self) ? self : null,
                Files = _files.Values.ToList(),
                Notes = _notes.Values.ToList(),
                Tombstones = new Dictionary<string, long>(_tombstones)
            };
        }
    }

    private bool MergeCatalog(CatalogWire incoming)
    {
        bool changed = false;
        lock (_sync)
        {
            if (incoming.Sender is { } sender && !string.IsNullOrWhiteSpace(sender.NodeId) && sender.NodeId != _nodeId)
            {
                sender.IsSelf = false;
                sender.LastSeenMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                if (!_peers.ContainsKey(sender.NodeId)) changed = true;
                _peers[sender.NodeId] = sender;
            }

            foreach (var (fid, ts) in incoming.Tombstones)
            {
                if (!_tombstones.TryGetValue(fid, out var existingTs) || ts > existingTs)
                {
                    _tombstones[fid] = ts;
                    if (_files.TryRemove(fid, out _))
                    {
                        DeleteLocalChunksForFile(fid);
                        changed = true;
                    }
                    if (_notes.TryRemove(fid, out _))
                    {
                        changed = true;
                    }
                }
            }

            foreach (var note in incoming.Notes ?? [])
            {
                if (_tombstones.ContainsKey(note.NoteId)) continue;
                if (!_notes.ContainsKey(note.NoteId))
                {
                    _notes[note.NoteId] = note;
                    changed = true;
                }
            }

            foreach (var file in incoming.Files)
            {
                if (_tombstones.ContainsKey(file.FileId)) continue;
                if (!_files.TryGetValue(file.FileId, out var existing))
                {
                    _files[file.FileId] = file;
                    changed = true;
                }
                else
                {
                    // Merge chunk holder sets monotonically with online peers.
                    for (int i = 0; i < Math.Min(existing.Chunks.Count, file.Chunks.Count); i++)
                    {
                        foreach (var h in file.Chunks[i].Holders)
                        {
                            if (!existing.Chunks[i].Holders.Contains(h))
                            {
                                existing.Chunks[i].Holders.Add(h);
                                changed = true;
                            }
                        }
                    }
                }
            }

            if (changed) _catalogVersion++;
        }

        if (changed) UpsertSelfPeer();
        return changed;
    }

    private void RemovePeerAndPruneHolders(string peerNodeId)
    {
        if (string.IsNullOrWhiteSpace(peerNodeId) || peerNodeId == _nodeId) return;
        bool removed = _peers.TryRemove(peerNodeId, out _);
        bool changed = removed;
        lock (_sync)
        {
            foreach (var file in _files.Values)
            {
                foreach (var chunk in file.Chunks)
                {
                    if (chunk.Holders.Remove(peerNodeId)) changed = true;
                }
            }
            if (changed) _catalogVersion++;
        }

        if (changed)
        {
            EmitState();
            _ = TriggerRebalanceAsync();
        }
    }

    private void SaveLocalChunk(string fileId, int index, byte[] data)
    {
        var key = $"{fileId}:{index}";
        var filePath = Path.Combine(_cacheDir, $"{fileId}_{index}.chk");
        bool existed = File.Exists(filePath);
        long oldLen = existed ? new FileInfo(filePath).Length : 0;
        File.WriteAllBytes(filePath, data);
        _localChunks[key] = filePath;
        Interlocked.Add(ref _usedBytes, data.Length - oldLen);
        UpsertSelfPeer();
    }

    private byte[]? ReadLocalChunk(string fileId, int index)
    {
        var key = $"{fileId}:{index}";
        if (_localChunks.TryGetValue(key, out var path) && File.Exists(path))
            return File.ReadAllBytes(path);
        var fallback = Path.Combine(_cacheDir, $"{fileId}_{index}.chk");
        if (File.Exists(fallback))
        {
            _localChunks[key] = fallback;
            return File.ReadAllBytes(fallback);
        }
        return null;
    }

    private void DeleteLocalChunksForFile(string fileId)
    {
        var prefix = fileId + ":";
        foreach (var kv in _localChunks.ToArray())
        {
            if (!kv.Key.StartsWith(prefix, StringComparison.Ordinal)) continue;
            if (_localChunks.TryRemove(kv.Key, out var path) && File.Exists(path))
            {
                try
                {
                    long len = new FileInfo(path).Length;
                    File.Delete(path);
                    Interlocked.Add(ref _usedBytes, -len);
                }
                catch { }
            }
        }
        if (Interlocked.Read(ref _usedBytes) < 0) Interlocked.Exchange(ref _usedBytes, 0);
    }

    private void UpsertSelfPeer()
    {
        long freeDisk = GetFreeDiskBytes(_cacheDir);
        _peers[_nodeId] = new PeerRecord
        {
            NodeId = _nodeId,
            HostName = _hostName,
            Ip = _localIp.ToString(),
            Port = _tcpPort,
            Subnet = _subnet,
            UsedBytes = Interlocked.Read(ref _usedBytes),
            CapacityBytes = _capacityBytes,
            FreeDiskBytes = freeDisk,
            ChunkCount = _localChunks.Count,
            Inflight = _inflight,
            CatalogVersion = _catalogVersion,
            RoomKey = _roomKey,
            IsSelf = true,
            LastSeenMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
            RttMs = 0
        };
    }

    private List<PeerRecord> GetAllOnlinePeers()
    {
        UpsertSelfPeer();
        long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        return _peers.Values
            .Where(p => p.IsSelf || now - p.LastSeenMs <= PeerStaleSeconds * 1000L)
            .OrderByDescending(p => p.IsSelf)
            .ThenBy(p => p.HostName, StringComparer.OrdinalIgnoreCase)
            .ToList();
    }

    private List<PeerRecord> GetRemoteOnlinePeers() => GetAllOnlinePeers().Where(p => !p.IsSelf).ToList();

    public object GetStateSnapshot()
    {
        if (!_running)
        {
            return new
            {
                running = false,
                nodeId = "",
                hostName = Environment.MachineName,
                localIp = "",
                subnet = "",
                tcpPort = 0,
                lanDeviceCount = 0,
                peers = Array.Empty<object>(),
                files = Array.Empty<object>(),
                notes = Array.Empty<object>(),
                mobileUrl = "",
                roomProtected = false,
                roomTag = "",
                totalCapacityBytes = 0L,
                totalUsedBytes = 0L,
                replicationTarget = 0
            };
        }

        var online = GetAllOnlinePeers();
        var onlineIds = online.Select(p => p.NodeId).ToHashSet(StringComparer.Ordinal);

        // Derive live per-node chunk count & bytes immediately from the synchronized catalog
        // so UI load-balance bars update instantaneously without waiting for the next heartbeat.
        var derivedChunks = new Dictionary<string, int>(StringComparer.Ordinal);
        var derivedBytes = new Dictionary<string, long>(StringComparer.Ordinal);
        foreach (var f in _files.Values)
        {
            foreach (var c in f.Chunks)
            {
                foreach (var h in c.Holders.Distinct())
                {
                    if (!onlineIds.Contains(h)) continue;
                    derivedChunks[h] = derivedChunks.GetValueOrDefault(h) + 1;
                    derivedBytes[h] = derivedBytes.GetValueOrDefault(h) + c.Size;
                }
            }
        }

        long totalCap = online.Sum(p => p.CapacityBytes);
        var effectivePeerStats = online.Select(p =>
        {
            int chunks = p.IsSelf ? p.ChunkCount : Math.Max(p.ChunkCount, derivedChunks.GetValueOrDefault(p.NodeId));
            long used = p.IsSelf ? p.UsedBytes : Math.Max(p.UsedBytes, derivedBytes.GetValueOrDefault(p.NodeId));
            return (Peer: p, Chunks: chunks, Used: used);
        }).ToList();
        long totalUsed = effectivePeerStats.Sum(x => x.Used);
        int repTarget = Math.Min(2, online.Count);

        var peerViews = effectivePeerStats.Select(x => new
        {
            nodeId = x.Peer.NodeId,
            hostName = x.Peer.HostName,
            ip = x.Peer.Ip,
            port = x.Peer.Port,
            isSelf = x.Peer.IsSelf,
            usedBytes = x.Used,
            capacityBytes = x.Peer.CapacityBytes,
            chunkCount = x.Chunks,
            inflight = x.Peer.Inflight,
            rttMs = x.Peer.RttMs,
            loadPercent = x.Peer.CapacityBytes > 0 ? Math.Round(100.0 * x.Used / x.Peer.CapacityBytes, 1) : 0.0,
            sharePercent = totalUsed > 0 ? Math.Round(100.0 * x.Used / totalUsed, 1) : (online.Count > 0 ? Math.Round(100.0 / online.Count, 1) : 0.0)
        }).ToArray();

        var fileViews = _files.Values
            .OrderByDescending(f => f.UploadedAtMs)
            .Select(f =>
            {
                var minReplicas = f.Chunks.Count == 0
                    ? 0
                    : f.Chunks.Min(c => c.Holders.Count(h => onlineIds.Contains(h)));
                var holderNames = f.Chunks
                    .SelectMany(c => c.Holders)
                    .Where(h => onlineIds.Contains(h))
                    .Distinct()
                    .Select(h => _peers.TryGetValue(h, out var pr) ? pr.HostName : h)
                    .ToArray();
                return new
                {
                    fileId = f.FileId,
                    name = f.Name,
                    size = f.Size,
                    sha256 = f.Sha256[..Math.Min(12, f.Sha256.Length)],
                    uploadedBy = f.UploadedBy,
                    uploadedByIp = f.UploadedByIp,
                    uploadedAtMs = f.UploadedAtMs,
                    chunkCount = f.Chunks.Count,
                    minReplicas,
                    available = minReplicas > 0,
                    replicated = minReplicas >= 2,
                    holderNodes = holderNames
                };
            }).ToArray();

        var noteViews = _notes.Values
            .OrderByDescending(n => n.CreatedAtMs)
            .Select(n => new
            {
                noteId = n.NoteId,
                text = n.Text,
                author = n.Author,
                authorIp = n.AuthorIp,
                createdAtMs = n.CreatedAtMs
            }).ToArray();

        return new
        {
            running = true,
            nodeId = _nodeId,
            hostName = _hostName,
            localIp = _localIp.ToString(),
            subnet = _subnet,
            tcpPort = _tcpPort,
            mobileUrl = $"http://{_localIp}:{_tcpPort}/m?t={_mobileToken}",
            roomProtected = !string.IsNullOrEmpty(_roomKey),
            roomTag = string.IsNullOrEmpty(_roomKey) ? "" : _roomKey[..Math.Min(6, _roomKey.Length)].ToUpperInvariant(),
            lanDeviceCount = Math.Max(_lanDeviceCount, online.Count),
            peers = peerViews,
            files = fileViews,
            notes = noteViews,
            totalCapacityBytes = totalCap,
            totalUsedBytes = totalUsed,
            replicationTarget = repTarget
        };
    }

    private void EmitState() => StateChanged?.Invoke(GetStateSnapshot());

    #region Lightweight TCP HTTP/1.1 Server (No Admin/URLACL Required)

    private static TcpListener BindTcpListener(IPAddress ip, int preferredPort, out int boundPort)
    {
        for (int port = preferredPort; port < preferredPort + 30; port++)
        {
            var listener = new TcpListener(ip, port);
            try
            {
                listener.Start(32);
                boundPort = port;
                return listener;
            }
            catch (SocketException)
            {
                try { listener.Stop(); } catch { }
            }
        }
        throw new InvalidOperationException($"无法在 {ip} 上绑定局域网文件池端口（{preferredPort}–{preferredPort + 29} 均被占用）。");
    }

    private async Task TcpAcceptLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _tcpListener is not null)
        {
            TcpClient client;
            try { client = await _tcpListener.AcceptTcpClientAsync(ct); }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException) { break; }

            _ = Task.Run(() => HandleTcpClientAsync(client, ct), ct);
        }
    }

    private async Task HandleTcpClientAsync(TcpClient client, CancellationToken ct)
    {
        using (client)
        {
            try
            {
                if (client.Client.RemoteEndPoint is not IPEndPoint remoteEp ||
                    !IsPeerIpPermitted(remoteEp.Address))
                {
                    return;
                }

                client.ReceiveTimeout = 15000;
                client.SendTimeout = 15000;
                await using var stream = client.GetStream();

                var headerBytes = await ReadHttpHeaderAsync(stream, ct);
                if (headerBytes is null) return;

                var headerText = Encoding.ASCII.GetString(headerBytes);
                var lines = headerText.Split("\r\n", StringSplitOptions.RemoveEmptyEntries);
                if (lines.Length == 0) return;

                var reqParts = lines[0].Split(' ');
                if (reqParts.Length < 2) return;
                var method = reqParts[0].ToUpperInvariant();
                var rawTarget = reqParts[1];
                var qIdx = rawTarget.IndexOf('?');
                var path = qIdx >= 0 ? rawTarget[..qIdx] : rawTarget;
                var query = qIdx >= 0 ? rawTarget[(qIdx + 1)..] : "";

                long contentLength = 0;
                string roomHeader = "";
                for (int i = 1; i < lines.Length; i++)
                {
                    var colon = lines[i].IndexOf(':');
                    if (colon <= 0) continue;
                    var k = lines[i][..colon].Trim();
                    var v = lines[i][(colon + 1)..].Trim();
                    if (k.Equals("Content-Length", StringComparison.OrdinalIgnoreCase))
                        long.TryParse(v, out contentLength);
                    else if (k.Equals("X-SwitchLAN-Room", StringComparison.OrdinalIgnoreCase))
                        roomHeader = v;
                }

                bool isMobileUpload = method == "POST" && path == "/m/upload";
                long maxBody = isMobileUpload ? MaxMobileUploadBytes : ChunkSize + 256 * 1024;
                if (contentLength < 0 || contentLength > maxBody)
                {
                    await WriteHttpResponseAsync(stream, 413, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Payload too large (mobile direct upload limit 512 MB)"), ct);
                    return;
                }

                // Token-guarded LAN-only mobile browser web portal (zero install for phones / tablets / Macs)
                if (path == "/m" || path.StartsWith("/m/", StringComparison.Ordinal))
                {
                    var tok = ParseQueryParam(query, "t");
                    if (string.IsNullOrEmpty(_mobileToken) || !string.Equals(tok, _mobileToken, StringComparison.Ordinal))
                    {
                        await WriteHttpResponseAsync(stream, 403, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Invalid or expired SwitchLAN pool token."), ct);
                        return;
                    }
                    if (isMobileUpload)
                    {
                        var fname = ParseQueryParam(query, "name");
                        if (contentLength <= 0)
                        {
                            await WriteHttpResponseAsync(stream, 400, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Empty file"), ct);
                            return;
                        }
                        client.ReceiveTimeout = 120000;
                        var tempFile = Path.Combine(_cacheDir, "mob_" + Guid.NewGuid().ToString("N") + ".upload");
                        try
                        {
                            await ReadExactToFileAsync(stream, contentLength, tempFile, ct);
                            var entry = await IngestUploadedTempFileAsync(tempFile, fname, "移动设备", remoteEp.Address.ToString(), ct);
                            await WriteJsonAsync(stream, 200, new { ok = true, fileId = entry.FileId, name = entry.Name }, ct);
                        }
                        catch
                        {
                            try { if (File.Exists(tempFile)) File.Delete(tempFile); } catch { }
                            throw;
                        }
                        return;
                    }

                    byte[] mobileBody = contentLength > 0 ? await ReadExactAsync(stream, (int)contentLength, ct) : [];
                    if (method == "GET" && path == "/m")
                    {
                        var html = BuildMobilePortalHtml();
                        await WriteHttpResponseAsync(stream, 200, "text/html; charset=utf-8", Encoding.UTF8.GetBytes(html), ct);
                        return;
                    }
                    if (method == "GET" && path == "/m/state")
                    {
                        await WriteJsonAsync(stream, 200, GetStateSnapshot(), ct);
                        return;
                    }
                    if (method == "POST" && path == "/m/note")
                    {
                        using var doc = JsonDocument.Parse(mobileBody);
                        var txt = doc.RootElement.TryGetProperty("text", out var te) && te.ValueKind == JsonValueKind.String ? te.GetString() ?? "" : "";
                        await AddNoteAsync(txt, "移动设备", remoteEp.Address.ToString(), ct);
                        await WriteJsonAsync(stream, 200, new { ok = true }, ct);
                        return;
                    }
                    if (method == "GET" && path.StartsWith("/m/download/", StringComparison.Ordinal))
                    {
                        var fid = path["/m/download/".Length..];
                        if (!IsSafeId(fid) || !_files.TryGetValue(fid, out var fileEntry))
                        {
                            await WriteHttpResponseAsync(stream, 404, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("File not found"), ct);
                            return;
                        }
                        var encodedName = Uri.EscapeDataString(fileEntry.Name);
                        var dlHead = $"HTTP/1.1 200 OK\r\nContent-Type: application/octet-stream\r\nContent-Disposition: attachment; filename*=UTF-8''{encodedName}\r\nContent-Length: {fileEntry.Size}\r\nConnection: close\r\n\r\n";
                        await stream.WriteAsync(Encoding.ASCII.GetBytes(dlHead), ct);
                        foreach (var c in fileEntry.Chunks.OrderBy(x => x.Index))
                        {
                            var bytes = await FetchChunkBytesAsync(fid, c, ct);
                            if (bytes is null) break;
                            await stream.WriteAsync(bytes, ct);
                        }
                        await stream.FlushAsync(ct);
                        return;
                    }
                    await WriteHttpResponseAsync(stream, 404, "text/plain", Encoding.UTF8.GetBytes("Not Found"), ct);
                    return;
                }

                // Peer-to-peer API endpoints: enforce room passphrase hash isolation when configured.
                if (path.StartsWith("/api/pool/", StringComparison.Ordinal))
                {
                    if (!string.Equals(roomHeader, _roomKey, StringComparison.Ordinal))
                    {
                        await WriteHttpResponseAsync(stream, 403, "text/plain; charset=utf-8", Encoding.UTF8.GetBytes("Room passphrase mismatch."), ct);
                        return;
                    }
                }

                byte[] body = contentLength > 0 ? await ReadExactAsync(stream, (int)contentLength, ct) : [];

                if (method == "GET" && path == "/api/pool/info")
                {
                    UpsertSelfPeer();
                    var self = _peers[_nodeId];
                    await WriteJsonAsync(stream, 200, self, ct);
                    return;
                }

                if (method == "GET" && path == "/api/pool/catalog")
                {
                    await WriteJsonAsync(stream, 200, BuildCatalogWire(), ct);
                    return;
                }

                if (method == "POST" && path == "/api/pool/sync")
                {
                    var incoming = JsonSerializer.Deserialize<CatalogWire>(body, JsonOpts);
                    if (incoming is not null && MergeCatalog(incoming))
                    {
                        EmitState();
                        _ = TriggerRebalanceAsync();
                    }
                    await WriteJsonAsync(stream, 200, BuildCatalogWire(), ct);
                    return;
                }

                if (method == "POST" && path == "/api/pool/leave")
                {
                    using var doc = JsonDocument.Parse(body);
                    if (doc.RootElement.TryGetProperty("nodeId", out var nid) && nid.ValueKind == JsonValueKind.String)
                    {
                        RemovePeerAndPruneHolders(nid.GetString() ?? "");
                    }
                    await WriteJsonAsync(stream, 200, new { ok = true }, ct);
                    return;
                }

                if (path.StartsWith("/api/pool/chunk/", StringComparison.Ordinal))
                {
                    var segs = path["/api/pool/chunk/".Length..].Split('/', StringSplitOptions.RemoveEmptyEntries);
                    if (segs.Length == 2 && IsSafeId(segs[0]) && int.TryParse(segs[1], out int chunkIdx) && chunkIdx >= 0)
                    {
                        var fileId = segs[0];
                        if (method == "PUT")
                        {
                            var expectedSha = ParseQueryParam(query, "sha256");
                            var actualSha = Convert.ToHexString(SHA256.HashData(body)).ToLowerInvariant();
                            if (!string.IsNullOrEmpty(expectedSha) &&
                                !expectedSha.Equals(actualSha, StringComparison.OrdinalIgnoreCase))
                            {
                                await WriteHttpResponseAsync(stream, 400, "text/plain", Encoding.UTF8.GetBytes("Checksum mismatch"), ct);
                                return;
                            }
                            SaveLocalChunk(fileId, chunkIdx, body);
                            EmitState();
                            await WriteJsonAsync(stream, 200, new { ok = true, nodeId = _nodeId }, ct);
                            return;
                        }
                        if (method == "GET")
                        {
                            var chunkData = ReadLocalChunk(fileId, chunkIdx);
                            if (chunkData is null)
                            {
                                await WriteHttpResponseAsync(stream, 404, "text/plain", Encoding.UTF8.GetBytes("Chunk not found"), ct);
                                return;
                            }
                            await WriteHttpResponseAsync(stream, 200, "application/octet-stream", chunkData, ct);
                            return;
                        }
                    }
                }

                await WriteHttpResponseAsync(stream, 404, "text/plain", Encoding.UTF8.GetBytes("Not Found"), ct);
            }
            catch { }
        }
    }

    private static async Task<byte[]?> ReadHttpHeaderAsync(NetworkStream stream, CancellationToken ct)
    {
        using var ms = new MemoryStream();
        var one = new byte[1];
        int match = 0;
        while (ms.Length < 16384)
        {
            int n = await stream.ReadAsync(one.AsMemory(0, 1), ct);
            if (n == 0) return null;
            byte b = one[0];
            ms.WriteByte(b);
            if ((match == 0 || match == 2) && b == '\r') match++;
            else if ((match == 1 || match == 3) && b == '\n') match++;
            else match = b == '\r' ? 1 : 0;
            if (match == 4) return ms.ToArray();
        }
        return null;
    }

    private static async Task ReadExactToFileAsync(NetworkStream stream, long length, string filePath, CancellationToken ct)
    {
        var buf = new byte[65536];
        long remaining = length;
        await using var fs = new FileStream(filePath, FileMode.Create, FileAccess.Write, FileShare.None, 65536, useAsync: true);
        while (remaining > 0)
        {
            int toRead = (int)Math.Min(buf.Length, remaining);
            int n = await stream.ReadAsync(buf.AsMemory(0, toRead), ct);
            if (n == 0) throw new EndOfStreamException();
            await fs.WriteAsync(buf.AsMemory(0, n), ct);
            remaining -= n;
        }
        await fs.FlushAsync(ct);
    }

    private static async Task<byte[]> ReadExactAsync(NetworkStream stream, int length, CancellationToken ct)
    {
        var data = new byte[length];
        int offset = 0;
        while (offset < length)
        {
            int n = await stream.ReadAsync(data.AsMemory(offset, length - offset), ct);
            if (n == 0) throw new EndOfStreamException();
            offset += n;
        }
        return data;
    }

    private static Task WriteJsonAsync(NetworkStream stream, int statusCode, object payload, CancellationToken ct)
    {
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(payload, JsonOpts));
        return WriteHttpResponseAsync(stream, statusCode, "application/json; charset=utf-8", bytes, ct);
    }

    private static async Task WriteHttpResponseAsync(NetworkStream stream, int statusCode, string contentType, byte[] body, CancellationToken ct)
    {
        string reason = statusCode switch { 200 => "OK", 400 => "Bad Request", 403 => "Forbidden", 404 => "Not Found", 413 => "Payload Too Large", _ => "Error" };
        var head = $"HTTP/1.1 {statusCode} {reason}\r\nContent-Type: {contentType}\r\nContent-Length: {body.Length}\r\nConnection: close\r\n\r\n";
        var headBytes = Encoding.ASCII.GetBytes(head);
        await stream.WriteAsync(headBytes, ct);
        if (body.Length > 0) await stream.WriteAsync(body, ct);
        await stream.FlushAsync(ct);
    }

    private string BuildMobilePortalHtml()
    {
        var tok = _mobileToken;
        return $$"""
<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>SwitchLAN 局域网文件池 · 移动直连</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI","PingFang SC","Microsoft YaHei UI",sans-serif;background:linear-gradient(155deg,#eef6ff,#e7effd 55%,#ece8fb);color:#1b324c;min-height:100vh;padding:16px}
.wrap{max-width:620px;margin:0 auto;display:grid;gap:14px}
.card{background:rgba(255,255,255,.86);border:1px solid #c6dcf2;border-radius:20px;padding:16px;box-shadow:inset 0 1px 0 #fff,0 10px 28px rgba(56,96,144,.10);backdrop-filter:blur(16px)}
h1{font-size:20px;margin:0 0 4px}h2{font-size:15px;margin:0 0 10px;color:#176bc4}.sub{font-size:12px;color:#56708a;margin:0}
.row{display:flex;align-items:center;justify-content:space-between;gap:10px;padding:10px 0;border-top:1px solid #e4eef7}.row:first-of-type{border-top:0}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;padding:8px 14px;border-radius:999px;border:1px solid #bfd7ef;background:#eaf4ff;color:#1468be;font-weight:600;font-size:13px;text-decoration:none;cursor:pointer}
.btn.pri{background:linear-gradient(130deg,#3da8f0,#4b78ee 56%,#7e6ce8);color:#fff;border-color:transparent}
.notebox{display:flex;gap:8px}textarea{flex:1;min-height:42px;border-radius:14px;border:1px solid #c6dcf2;padding:9px 12px;font:inherit;resize:vertical}
.fileinfo{min-width:0;flex:1}.fileinfo b{display:block;font-size:13.5px;word-break:break-all}.fileinfo small{color:#5e768e;font-size:11.5px}
.msg{font-size:12px;color:#167a64;margin-top:8px}
</style></head><body><div class="wrap">
<div class="card"><h1>SwitchLAN 局域网文件池</h1><p class="sub" id="meta">正在连接同网段协作节点…</p></div>
<div class="card"><h2>上传文件到电脑池</h2><input id="pick" type="file" multiple style="width:100%;margin-bottom:10px"><button class="btn pri" id="upBtn" style="width:100%">流式上传选中文件（单文件 ≤ 512 MB）</button><div class="msg" id="upMsg"></div></div>
<div class="card"><h2>共享剪贴板 / 文本便签</h2><div class="notebox"><textarea id="noteIn" placeholder="输入文字或链接，秒发给局域网所有电脑…"></textarea><button class="btn pri" id="noteBtn">发送</button></div><div id="notes"></div></div>
<div class="card"><h2>共享文件列表</h2><div id="files">载入中…</div></div>
</div><script>
const T={{JsonSerializer.Serialize(tok)}};
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const fmt=b=>b>=1048576?(b/1048576).toFixed(1)+' MB':Math.max(1,Math.round(b/1024))+' KB';
async function load(){
  const r=await fetch('/m/state?t='+T); if(!r.ok)return;
  const d=await r.json();
  document.getElementById('meta').textContent=`${d.subnet} · ${d.peers.length} 台 SwitchLAN 协同节点 · ${d.files.length} 个文件`;
  document.getElementById('files').innerHTML=d.files.length?d.files.map(f=>`<div class="row"><div class="fileinfo"><b>${esc(f.name)}</b><small>${fmt(f.size)} · 来自 ${esc(f.uploadedBy)}</small></div><a class="btn pri" href="/m/download/${encodeURIComponent(f.fileId)}?t=${T}">下载</a></div>`).join(''):'<p class="sub">暂无共享文件，可以从电脑拖入或在上方上传。</p>';
  document.getElementById('notes').innerHTML=(d.notes||[]).map(n=>`<div class="row"><div class="fileinfo"><b>${esc(n.text)}</b><small>来自 ${esc(n.author)}</small></div><button class="btn" onclick="navigator.clipboard?.writeText(${JSON.stringify(n.text)}).then(()=>alert('已复制'))">复制</button></div>`).join('');
}
document.getElementById('noteBtn').onclick=async()=>{
  const el=document.getElementById('noteIn'), text=el.value.trim(); if(!text)return;
  await fetch('/m/note?t='+T,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({text})});
  el.value=''; load();
};
document.getElementById('upBtn').onclick=async()=>{
  const files=Array.from(document.getElementById('pick').files||[]); if(!files.length)return;
  const msg=document.getElementById('upMsg');
  for(const f of files){
    msg.textContent='正在流式上传：'+f.name+' ('+fmt(f.size)+')…';
    const res=await fetch('/m/upload?t='+T+'&name='+encodeURIComponent(f.name),{method:'POST',body:f});
    if(!res.ok){msg.textContent='上传失败：'+f.name;return;}
  }
  msg.textContent='上传完成，所有电脑端已同步可见！';
  document.getElementById('pick').value=''; load();
};
load(); setInterval(load, 4000);
</script></body></html>
""";
    }

    #endregion

    #region UDP Discovery & Heartbeat

    private void TryStartUdpListener(IPAddress localIp)
    {
        try
        {
            var udp = new UdpClient(AddressFamily.InterNetwork);
            udp.Client.SetSocketOption(SocketOptionLevel.Socket, SocketOptionName.ReuseAddress, true);
            udp.ExclusiveAddressUse = false;
            udp.EnableBroadcast = true;
            udp.Client.Bind(new IPEndPoint(IPAddress.Any, _discoveryPort));
            try { udp.JoinMulticastGroup(MulticastGroup, localIp); } catch { }
            _udpClient = udp;
        }
        catch
        {
            _udpClient = null;
        }
    }

    private async Task SendBeaconAsync(string type)
    {
        if (!_running) return;
        UpsertSelfPeer();
        var self = _peers[_nodeId];
        var packet = new BeaconPacket
        {
            Type = type,
            NodeId = _nodeId,
            HostName = _hostName,
            Ip = _localIp.ToString(),
            Port = _tcpPort,
            Subnet = _subnet,
            UsedBytes = self.UsedBytes,
            CapacityBytes = self.CapacityBytes,
            FreeDiskBytes = self.FreeDiskBytes,
            ChunkCount = self.ChunkCount,
            Inflight = self.Inflight,
            CatalogVersion = _catalogVersion,
            RoomKey = _roomKey
        };
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(packet, JsonOpts));
        var oct = _localIp.GetAddressBytes();
        var broadcastEp = new IPEndPoint(new IPAddress([oct[0], oct[1], oct[2], 255]), _discoveryPort);
        var multicastEp = new IPEndPoint(MulticastGroup, _discoveryPort);

        try
        {
            using var sender = new UdpClient(new IPEndPoint(_localIp, 0)) { EnableBroadcast = true };
            await sender.SendAsync(bytes, broadcastEp);
            try { await sender.SendAsync(bytes, multicastEp); } catch { }
        }
        catch { }
    }

    private async Task SendDirectedProbesAsync(string[] hosts, CancellationToken ct)
    {
        if (!_running) return;
        UpsertSelfPeer();
        var self = _peers[_nodeId];
        var packet = new BeaconPacket
        {
            Type = "probe",
            NodeId = _nodeId,
            HostName = _hostName,
            Ip = _localIp.ToString(),
            Port = _tcpPort,
            Subnet = _subnet,
            UsedBytes = self.UsedBytes,
            CapacityBytes = self.CapacityBytes,
            FreeDiskBytes = self.FreeDiskBytes,
            ChunkCount = self.ChunkCount,
            Inflight = self.Inflight,
            CatalogVersion = _catalogVersion,
            RoomKey = _roomKey
        };
        var bytes = Encoding.UTF8.GetBytes(JsonSerializer.Serialize(packet, JsonOpts));
        try
        {
            using var sender = new UdpClient(new IPEndPoint(_localIp, 0));
            foreach (var h in hosts)
            {
                if (ct.IsCancellationRequested) break;
                try { await sender.SendAsync(bytes, new IPEndPoint(IPAddress.Parse(h), _discoveryPort), ct); } catch { }
            }
        }
        catch { }
    }

    private async Task UdpReceiveLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _udpClient is not null)
        {
            UdpReceiveResult received;
            try { received = await _udpClient.ReceiveAsync(ct); }
            catch (OperationCanceledException) { break; }
            catch (ObjectDisposedException) { break; }
            catch (SocketException) { continue; }

            try
            {
                if (!IsPeerIpPermitted(received.RemoteEndPoint.Address)) continue;
                var beacon = JsonSerializer.Deserialize<BeaconPacket>(received.Buffer, JsonOpts);
                if (beacon is null || beacon.Kind != "switchlan-pool-v1") continue;
                if (string.IsNullOrWhiteSpace(beacon.NodeId) || beacon.NodeId == _nodeId) continue;
                if (!string.Equals(beacon.Subnet, _subnet, StringComparison.Ordinal)) continue;
                if (!string.Equals(beacon.RoomKey ?? "", _roomKey, StringComparison.Ordinal)) continue;

                if (beacon.Type == "leave")
                {
                    RemovePeerAndPruneHolders(beacon.NodeId);
                    continue;
                }

                bool isNewPeer = !_peers.ContainsKey(beacon.NodeId);
                var prevVersion = _peers.TryGetValue(beacon.NodeId, out var prev) ? prev.CatalogVersion : -1;
                _peers[beacon.NodeId] = new PeerRecord
                {
                    NodeId = beacon.NodeId,
                    HostName = beacon.HostName,
                    Ip = received.RemoteEndPoint.Address.ToString(),
                    Port = beacon.Port,
                    Subnet = beacon.Subnet,
                    UsedBytes = beacon.UsedBytes,
                    CapacityBytes = beacon.CapacityBytes,
                    FreeDiskBytes = beacon.FreeDiskBytes,
                    ChunkCount = beacon.ChunkCount,
                    Inflight = beacon.Inflight,
                    CatalogVersion = beacon.CatalogVersion,
                    IsSelf = false,
                    LastSeenMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds(),
                    RttMs = prev?.RttMs
                };

                if (beacon.Type == "probe")
                    _ = SendBeaconAsync("hello");

                if (isNewPeer)
                {
                    PoolActivity?.Invoke("pool-peer-joined", $"{beacon.HostName} ({received.RemoteEndPoint.Address}) 已加入文件池");
                    EmitState();
                    _ = SyncWithAllPeersAsync(ct).ContinueWith(_ => TriggerRebalanceAsync(), ct);
                }
                else if (beacon.CatalogVersion > prevVersion)
                {
                    _ = SyncWithAllPeersAsync(ct);
                }
            }
            catch { }
        }
    }

    private async Task HeartbeatLoopAsync(CancellationToken ct)
    {
        while (!ct.IsCancellationRequested && _running)
        {
            try
            {
                await Task.Delay(2400, ct);
                if (!_running || _leaving) break;

                await SendBeaconAsync("hello");

                // Prune stale peers that stopped sending heartbeats.
                long now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
                foreach (var peer in _peers.Values.Where(p => !p.IsSelf).ToList())
                {
                    if (now - peer.LastSeenMs > PeerStaleSeconds * 1000L)
                    {
                        bool alive = await ProbePeerHttpAsync(peer.Ip, peer.Port, ct);
                        if (!alive) RemovePeerAndPruneHolders(peer.NodeId);
                    }
                }
            }
            catch (OperationCanceledException) { break; }
            catch { }
        }
    }

    private async Task<bool> ProbePeerHttpAsync(string ip, int port, CancellationToken ct)
    {
        try
        {
            var sw = System.Diagnostics.Stopwatch.StartNew();
            using var probeCts = CancellationTokenSource.CreateLinkedTokenSource(ct);
            probeCts.CancelAfter(650);
            using var req = CreatePeerRequest(HttpMethod.Get, $"http://{ip}:{port}/api/pool/info");
            using var resp = await _http.SendAsync(req, probeCts.Token);
            if (!resp.IsSuccessStatusCode) return false;
            var body = await resp.Content.ReadAsStringAsync(probeCts.Token);
            sw.Stop();

            var peer = JsonSerializer.Deserialize<PeerRecord>(body, JsonOpts);
            if (peer is null || string.IsNullOrWhiteSpace(peer.NodeId) || peer.NodeId == _nodeId) return false;
            if (!string.Equals(peer.Subnet, _subnet, StringComparison.Ordinal)) return false;
            if (!string.Equals(peer.RoomKey ?? "", _roomKey, StringComparison.Ordinal)) return false;

            bool isNew = !_peers.ContainsKey(peer.NodeId);
            peer.Ip = ip;
            peer.Port = port;
            peer.IsSelf = false;
            peer.RttMs = Math.Round(sw.Elapsed.TotalMilliseconds, 1);
            peer.LastSeenMs = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
            _peers[peer.NodeId] = peer;

            if (isNew)
            {
                PoolActivity?.Invoke("pool-peer-joined", $"{peer.HostName} ({ip}) 已加入文件池");
                EmitState();
            }
            return true;
        }
        catch
        {
            return false;
        }
    }

    #endregion

    #region Helpers

    private static string ComputeRoomKey(string? roomCode)
    {
        var clean = (roomCode ?? "").Trim();
        if (clean.Length == 0) return "";
        if (clean.Length > 32) clean = clean[..32];
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes("switchlan-room-v1:" + clean));
        return Convert.ToHexString(hash)[..16].ToLowerInvariant();
    }

    private HttpRequestMessage CreatePeerRequest(HttpMethod method, string url, HttpContent? content = null)
    {
        var req = new HttpRequestMessage(method, url) { Content = content };
        if (!string.IsNullOrEmpty(_roomKey))
            req.Headers.TryAddWithoutValidation("X-SwitchLAN-Room", _roomKey);
        return req;
    }

    private bool IsAllowedLanIp(IPAddress ip)
    {
        if (_allowLoopback && IPAddress.IsLoopback(ip)) return true;
        var o = ip.GetAddressBytes();
        bool priv = o[0] == 10 || (o[0] == 172 && o[1] is >= 16 and <= 31) || (o[0] == 192 && o[1] == 168);
        return priv && o[3] is > 0 and < 255;
    }

    private bool IsPeerIpPermitted(IPAddress remote)
    {
        if (_allowLoopback && IPAddress.IsLoopback(remote)) return true;
        return SameSubnet(_localIp, remote);
    }

    private static bool SameSubnet(IPAddress a, IPAddress b)
    {
        var x = a.GetAddressBytes();
        var y = b.GetAddressBytes();
        return x.Length == 4 && y.Length == 4 && x[0] == y[0] && x[1] == y[1] && x[2] == y[2];
    }

    private static bool IsSafeId(string value) =>
        value.Length is >= 8 and <= 40 && value.All(c => char.IsLetterOrDigit(c) || c == '-' || c == '_');

    private static string ParseQueryParam(string query, string key)
    {
        foreach (var pair in query.Split('&', StringSplitOptions.RemoveEmptyEntries))
        {
            var eq = pair.IndexOf('=');
            if (eq > 0 && pair[..eq].Equals(key, StringComparison.OrdinalIgnoreCase))
                return Uri.UnescapeDataString(pair[(eq + 1)..]);
        }
        return "";
    }

    private static long GetFreeDiskBytes(string path)
    {
        try
        {
            var root = Path.GetPathRoot(Path.GetFullPath(path));
            if (string.IsNullOrEmpty(root)) return MaxNodeQuotaBytes;
            return new DriveInfo(root).AvailableFreeSpace;
        }
        catch { return MaxNodeQuotaBytes; }
    }

    private static long ComputeNodeQuota(string path)
    {
        long free = GetFreeDiskBytes(path);
        long fifteenPct = (long)(free * 0.15);
        return Math.Clamp(fifteenPct, 256L * 1024 * 1024, MaxNodeQuotaBytes);
    }

    public async ValueTask DisposeAsync()
    {
        if (_running) await LeaveAsync();
        _http.Dispose();
    }

    #endregion
}
