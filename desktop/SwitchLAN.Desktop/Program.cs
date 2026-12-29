using System.Runtime.InteropServices;
using System.Text;

namespace SwitchLAN.Desktop;

static class Program
{
    internal const string SingleInstanceMutexName = @"Local\SwitchLAN.Studio.SingleInstance.v1";
    internal static readonly int ActivateMessageId = RegisterWindowMessage("SwitchLAN.Studio.ActivateExisting.v1");
    private static readonly IntPtr HwndBroadcast = new(0xFFFF);

    [DllImport("user32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern int RegisterWindowMessage(string lpString);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool PostMessage(IntPtr hWnd, int msg, IntPtr wParam, IntPtr lParam);

    [STAThread]
    static void Main(string[] args)
    {
        EnsureWritableTempDirectory();
        DesktopLog.Write("Main entered. Temp=" + Path.GetTempPath());
        if (args.Any(a => string.Equals(a, "--self-test", StringComparison.OrdinalIgnoreCase)))
        {
            RunSelfTest(args);
            return;
        }
        if (args.Length >= 2 && string.Equals(args[0], "--test-export", StringComparison.OrdinalIgnoreCase))
        {
            var runner = new BackendRunner();
            var pcts = new List<int>();
            var res = PortableExporter.ExportAsync(runner, args[1], p => pcts.Add(p.Percent), CancellationToken.None).GetAwaiter().GetResult();
            Console.WriteLine($"EXPORT_OK|{res.OutputPath}|{res.ZipBytes}|{res.FileCount}|{res.Standalone}|SHA={res.Sha256[..12]}|PROGRESS_STEPS={pcts.Count}|MAX={pcts.DefaultIfEmpty(0).Max()}");
            return;
        }
        if (args.Any(a => string.Equals(a, "--test-mesh", StringComparison.OrdinalIgnoreCase)))
        {
            RunMeshSelfTest().GetAwaiter().GetResult();
            return;
        }
        if (args.Any(a => string.Equals(a, "--test-toolbox", StringComparison.OrdinalIgnoreCase)))
        {
            RunToolboxSelfTest().GetAwaiter().GetResult();
            return;
        }

        try
        {
            using var instanceMutex = new Mutex(initiallyOwned: true, SingleInstanceMutexName, out bool createdNew);
            if (!createdNew)
            {
                DesktopLog.Write("Secondary instance detected; signaling existing SwitchLAN window to activate.");
                if (ActivateMessageId != 0)
                {
                    PostMessage(HwndBroadcast, ActivateMessageId, IntPtr.Zero, IntPtr.Zero);
                }
                return;
            }

            Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
            Application.ThreadException += (_, e) =>
            {
                DesktopLog.Write("UI exception: " + e.Exception);
                MessageBox.Show(e.Exception.Message, "SwitchLAN Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            };
            AppDomain.CurrentDomain.UnhandledException += (_, e) =>
            {
                DesktopLog.Write("Unhandled exception: " + e.ExceptionObject);
            };

            DesktopLog.Write("Starting desktop host.");
            ApplicationConfiguration.Initialize();
            Application.Run(new MainForm());
            DesktopLog.Write("Desktop host exited normally.");
            GC.KeepAlive(instanceMutex);
        }
        catch (Exception ex)
        {
            DesktopLog.Write("Startup failure: " + ex);
            MessageBox.Show(
                "SwitchLAN Studio 无法启动。\r\n\r\n" + ex.Message,
                "SwitchLAN Studio",
                MessageBoxButtons.OK,
                MessageBoxIcon.Error);
        }
    }

    /// <summary>
    /// If the process runs at Low Integrity (e.g., extracted onto a Low-Mandatory-Level Desktop
    /// or sandboxed folder), the default %TEMP% is Medium Integrity and rejects writes.
    /// Redirect TEMP/TMP in-process to a verified writable location before WinForms/WebView2 starts.
    /// </summary>
    internal static void EnsureWritableTempDirectory()
    {
        if (IsDirectoryWritable(Path.GetTempPath()))
            return;

        var userProfile = Environment.GetFolderPath(Environment.SpecialFolder.UserProfile);
        string[] candidates =
        [
            Path.Combine(userProfile, "AppData", "LocalLow", "SwitchLAN Studio", "Temp"),
            Path.Combine(AppContext.BaseDirectory.TrimEnd(Path.DirectorySeparatorChar), ".tmp")
        ];

        foreach (var candidate in candidates)
        {
            if (string.IsNullOrWhiteSpace(candidate)) continue;
            if (IsDirectoryWritable(candidate))
            {
                Environment.SetEnvironmentVariable("TEMP", candidate);
                Environment.SetEnvironmentVariable("TMP", candidate);
                return;
            }
        }
    }

    internal static bool IsDirectoryWritable(string path)
    {
        if (string.IsNullOrWhiteSpace(path)) return false;
        try
        {
            Directory.CreateDirectory(path);
            var probe = Path.Combine(path, ".sl-probe-" + Guid.NewGuid().ToString("N"));
            using (File.Create(probe, 1, FileOptions.DeleteOnClose)) { }
            return true;
        }
        catch
        {
            return false;
        }
    }

    private static void RunSelfTest(string[] args)
    {
        var output = new StringBuilder();
        try
        {
            var runner = new BackendRunner();
            output.AppendLine("AppRoot=" + runner.AppRoot);
            output.AppendLine("WebRoot=" + runner.WebRoot);
            output.AppendLine("BackendRoot=" + runner.BackendRoot);
            output.AppendLine("DataRoot=" + runner.DataRoot);
            output.AppendLine("TempPath=" + Path.GetTempPath());
            output.AppendLine("WebIndex=" + File.Exists(Path.Combine(runner.WebRoot, "index.html")));

            var diagnostic = runner.RunDiagnosticsAsync().GetAwaiter().GetResult();
            output.AppendLine("DiagnosticExit=" + diagnostic.ExitCode);
            output.AppendLine("DiagnosticJson=" + File.Exists(runner.DiagnosticsJsonPath));
            output.AppendLine("DiagnosticMd=" + File.Exists(runner.DiagnosticsMarkdownPath));

            var snapshot = runner.ExportSnapshotAsync().GetAwaiter().GetResult();
            output.AppendLine("SnapshotExit=" + snapshot.ExitCode);
            output.AppendLine("SnapshotFile=" + File.Exists(runner.SnapshotPath));
            if (File.Exists(runner.SnapshotPath))
            {
                var bytes = File.ReadAllBytes(runner.SnapshotPath);
                output.AppendLine("SnapshotBom=" + (bytes.Length >= 3 && bytes[0] == 0xEF && bytes[1] == 0xBB && bytes[2] == 0xBF));
                output.AppendLine("SnapshotBytes=" + bytes.Length);
                using var parsed = System.Text.Json.JsonDocument.Parse(BackendRunner.ReadUtf8(runner.SnapshotPath));
                var payload = parsed.RootElement;
                var valid = payload.TryGetProperty("kind", out var kind) &&
                            kind.GetString() == "switchlan-readonly-snapshot" &&
                            payload.TryGetProperty("users", out var users) &&
                            users.ValueKind == System.Text.Json.JsonValueKind.Array &&
                            payload.TryGetProperty("shares", out var shares) &&
                            shares.ValueKind == System.Text.Json.JsonValueKind.Array;
                output.AppendLine("SnapshotSchemaValid=" + valid);
                if (!valid) throw new InvalidDataException("Snapshot schema was not recognized.");
            }

            output.AppendLine("OK");
        }
        catch (Exception ex)
        {
            output.AppendLine("FAIL=" + ex);
        }

        var path = args.Length >= 2 && !args[1].StartsWith("-", StringComparison.Ordinal)
            ? args[1]
            : Path.Combine(Path.GetTempPath(), "SwitchLAN.Desktop.selftest.txt");
        File.WriteAllText(path, output.ToString(), Encoding.UTF8);
    }

    private static async Task RunMeshSelfTest()
    {
        var tmpDir = Path.Combine(Path.GetTempPath(), "SwitchLAN-MeshTest-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(tmpDir);
        var srcFile = Path.Combine(tmpDir, "mesh-payload.bin");
        var dl1 = Path.Combine(tmpDir, "downloaded-after-a-left.bin");
        var dl2 = Path.Combine(tmpDir, "downloaded-after-b-left.bin");

        try
        {
            // Create a 3.4 MiB deterministic binary file (4 chunks)
            var payload = new byte[3_400_000];
            new Random(20261203).NextBytes(payload);
            await File.WriteAllBytesAsync(srcFile, payload);
            var expectedSha = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(payload)).ToLowerInvariant();

            await using var nodeA = new LanFilePool(46921, allowLoopback: true);
            await using var nodeB = new LanFilePool(46921, allowLoopback: true);
            await using var nodeC = new LanFilePool(46921, allowLoopback: true);

            await nodeA.StartAsync("127.0.0.1", "Node-Alpha", 46822);
            await nodeB.StartAsync("127.0.0.1", "Node-Beta", 46823);
            await nodeC.StartAsync("127.0.0.1", "Node-Gamma", 46824);

            await Task.WhenAll(nodeA.ScanPeersAsync(), nodeB.ScanPeersAsync(), nodeC.ScanPeersAsync());
            await Task.Delay(250);

            var snapA0 = System.Text.Json.JsonSerializer.SerializeToElement(nodeA.GetStateSnapshot());
            int peerCount = snapA0.GetProperty("peers").GetArrayLength();
            if (peerCount != 3) throw new InvalidOperationException($"Expected 3 peers, saw {peerCount}");

            // Upload 3.4 MiB file through Node-Alpha & verify shared clipboard note + mobile portal
            await nodeA.AddFilesAsync([srcFile]);
            await nodeA.AddNoteAsync("https://switchlan.local/test-note-2026");
            await Task.Delay(300);

            var snapC1 = System.Text.Json.JsonSerializer.SerializeToElement(nodeC.GetStateSnapshot());
            var filesC1 = snapC1.GetProperty("files");
            var notesC1 = snapC1.GetProperty("notes");
            if (filesC1.GetArrayLength() != 1) throw new InvalidOperationException("Node-Gamma did not receive catalog sync");
            if (notesC1.GetArrayLength() != 1) throw new InvalidOperationException("Node-Gamma did not receive shared clipboard note sync");
            var fileId = filesC1[0].GetProperty("fileId").GetString()!;
            int minRep = filesC1[0].GetProperty("minReplicas").GetInt32();
            if (minRep < 2) throw new InvalidOperationException($"Expected minReplicas>=2 across 3 nodes, got {minRep}");

            // Verify mobile browser QR portal (GET /m, GET /m/download, streaming POST /m/upload, 32-hex high-entropy token)
            var mobileUrl = snapC1.GetProperty("mobileUrl").GetString()!;
            using (var http = new HttpClient())
            {
                var portalHtml = await http.GetStringAsync(mobileUrl);
                if (!portalHtml.Contains("SwitchLAN 局域网文件池")) throw new InvalidOperationException("Mobile portal HTML missing");
                var token = mobileUrl[(mobileUrl.IndexOf("?t=", StringComparison.Ordinal) + 3)..];
                if (token.Length < 32) throw new InvalidOperationException($"Expected >=32-hex high-entropy mobile token, got {token.Length}");
                var baseUrl = mobileUrl[..mobileUrl.IndexOf("/m?", StringComparison.Ordinal)];
                var mobBytes = await http.GetByteArrayAsync($"{baseUrl}/m/download/{fileId}?t={token}");
                var mobSha = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(mobBytes)).ToLowerInvariant();
                if (mobSha != expectedSha) throw new InvalidOperationException("Mobile portal download SHA mismatch");

                // Streaming upload text note file & verify online preview + batch ZIP download
                using var upContent = new ByteArrayContent(Encoding.UTF8.GetBytes("SwitchLAN streaming preview test 2026"));
                using var upResp = await http.PostAsync($"{baseUrl}/m/upload?t={token}&name=hello.txt", upContent);
                if (!upResp.IsSuccessStatusCode) throw new InvalidOperationException("Mobile streaming upload failed");
                var upJson = System.Text.Json.JsonDocument.Parse(await upResp.Content.ReadAsStringAsync());
                var txtFileId = upJson.RootElement.GetProperty("fileId").GetString()!;

                var preview = System.Text.Json.JsonSerializer.SerializeToElement(await nodeC.ReadFilePreviewAsync(txtFileId));
                if (preview.GetProperty("kind").GetString() != "text") throw new InvalidOperationException("Text preview failed");

                var batchZip = Path.Combine(tmpDir, "batch.zip");
                await nodeC.DownloadBatchZipAsync([fileId, txtFileId], batchZip);
                if (!File.Exists(batchZip) || new FileInfo(batchZip).Length < 1000) throw new InvalidOperationException("Batch ZIP download failed");

                // Rotate mobile token and ensure old token is rejected with 403
                nodeC.RotateMobileToken();
                using var oldTokResp = await http.GetAsync($"{baseUrl}/m/state?t={token}");
                if (oldTokResp.StatusCode != System.Net.HttpStatusCode.Forbidden) throw new InvalidOperationException("Old mobile token was not revoked on rotate");
            }

            // Verify room passphrase isolation: a peer with a different roomCode must not join the public pool
            await using (var isolatedNode = new LanFilePool(46921, allowLoopback: true))
            {
                await isolatedNode.StartAsync("127.0.0.1", "Node-Isolated", 46826, roomCode: "secret-302");
                await isolatedNode.ScanPeersAsync();
                var isoSnap = System.Text.Json.JsonSerializer.SerializeToElement(isolatedNode.GetStateSnapshot());
                if (isoSnap.GetProperty("peers").GetArrayLength() != 1)
                    throw new InvalidOperationException("Room passphrase isolation failed!");
                await isolatedNode.LeaveAsync();
            }

            // Verify load balancing across multiple nodes
            var activeHolders = snapC1.GetProperty("peers").EnumerateArray().Count(p => p.GetProperty("chunkCount").GetInt32() > 0);
            if (activeHolders < 2) throw new InvalidOperationException($"Expected chunks balanced across >=2 nodes, got {activeHolders}");

            // Also verify automatic folder zip-packing into the mesh pool
            var sampleFolder = Path.Combine(tmpDir, "SharedFolderDemo");
            Directory.CreateDirectory(sampleFolder);
            await File.WriteAllTextAsync(Path.Combine(sampleFolder, "readme.txt"), "Folder auto-zip test");
            await nodeA.AddFilesAsync([sampleFolder]);
            await Task.Delay(250);
            var snapFolder = System.Text.Json.JsonSerializer.SerializeToElement(nodeC.GetStateSnapshot());
            if (!snapFolder.GetProperty("files").EnumerateArray().Any(f => f.GetProperty("name").GetString() == "SharedFolderDemo.zip"))
                throw new InvalidOperationException("Folder auto-zip ingestion failed!");

            // Node-Alpha (original uploader) leaves -> files MUST survive on Node-Beta & Node-Gamma!
            var cacheA = nodeA.CacheDirectory;
            await nodeA.LeaveAsync();
            await Task.Delay(350);
            if (Directory.Exists(cacheA)) throw new InvalidOperationException("Node-Alpha cache dir was not cleaned up on leave");

            await nodeC.DownloadFileAsync(fileId, dl1);
            var sha1 = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(dl1))).ToLowerInvariant();
            if (sha1 != expectedSha) throw new InvalidOperationException("SHA mismatch after uploader left!");

            // Node-Beta leaves -> hands off any sole chunks to last peer Node-Gamma!
            var cacheB = nodeB.CacheDirectory;
            await nodeB.LeaveAsync();
            await Task.Delay(350);
            if (Directory.Exists(cacheB)) throw new InvalidOperationException("Node-Beta cache dir was not cleaned up on leave");

            await nodeC.DownloadFileAsync(fileId, dl2);
            var sha2 = Convert.ToHexString(System.Security.Cryptography.SHA256.HashData(await File.ReadAllBytesAsync(dl2))).ToLowerInvariant();
            if (sha2 != expectedSha) throw new InvalidOperationException("SHA mismatch after second peer left!");

            // Last peer Node-Gamma leaves -> entire pool vanishes cleanly!
            var cacheC = nodeC.CacheDirectory;
            var lastLeave = System.Text.Json.JsonSerializer.SerializeToElement(await nodeC.LeaveAsync());
            if (!lastLeave.GetProperty("poolDestroyed").GetBoolean()) throw new InvalidOperationException("Expected poolDestroyed=true when last peer leaves");
            if (Directory.Exists(cacheC)) throw new InvalidOperationException("Last peer cache dir was not destroyed!");

            // Fresh node joins afterwards -> pool must be completely empty
            await using var nodeD = new LanFilePool(46921, allowLoopback: true);
            await nodeD.StartAsync("127.0.0.1", "Node-Fresh", 46825);
            await nodeD.ScanPeersAsync();
            var snapD = System.Text.Json.JsonSerializer.SerializeToElement(nodeD.GetStateSnapshot());
            if (snapD.GetProperty("files").GetArrayLength() != 0) throw new InvalidOperationException("Fresh pool was not empty after last peer exited!");
            await nodeD.LeaveAsync();

            Console.WriteLine($"MESH_TEST_PASS|peers={peerCount}|balancedNodes={activeHolders}|minReplicas={minRep}|sha={expectedSha[..12]}|lastPeerWiped=True");
        }
        finally
        {
            try { if (Directory.Exists(tmpDir)) Directory.Delete(tmpDir, true); } catch { }
        }
    }

    private static async Task RunToolboxSelfTest()
    {
        var adapters = NetworkToolbox.ListAdapters();
        if (adapters.Length == 0)
            throw new InvalidOperationException("No active IPv4 adapters detected.");

        var primary = adapters[0];
        var diag = await NetworkToolbox.RunOneClickDiagnosisAsync(primary.Name, null);
        if (diag.Steps.Length != 5)
            throw new InvalidOperationException($"Expected 5 diagnostic layers, got {diag.Steps.Length}");

        var dns = await NetworkToolbox.BenchmarkDnsAsync(primary.Name, "auto", null, null);
        if (dns.Results.Length == 0)
            throw new InvalidOperationException("DNS benchmark returned zero candidates.");

        var probe = await NetworkToolbox.ProbeHostAsync("223.5.5.5", 443);

        Console.WriteLine(
            $"TOOLBOX_TEST_PASS|adapters={adapters.Length}|adapter={primary.Name}|diagScore={diag.Score}|diagGrade={diag.Grade}|rootStep={diag.RootCauseStep}" +
            $"|geoResolved={dns.Location.Resolved}|city={dns.Location.City}|isp={dns.Location.IspKey}" +
            $"|dnsTested={dns.Results.Length}|bestDns={dns.RecommendedPrimary?.Ip ?? "none"}|bestMs={dns.RecommendedPrimary?.AvgMs?.ToString("0.0") ?? "na"}" +
            $"|probeTcpOk={probe.TcpOpen}");
    }
}
