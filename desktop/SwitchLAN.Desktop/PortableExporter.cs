using System.Diagnostics;
using System.IO.Compression;
using System.Security.Cryptography;
using System.Text;

namespace SwitchLAN.Desktop;

internal sealed record PortableExportProgress(int Percent, string Stage, string Detail);

internal sealed record PortableExportResult(
    string OutputPath,
    long ZipBytes,
    int FileCount,
    bool Standalone,
    string Sha256);

/// <summary>
/// Builds the cleanest possible portable ZIP for sharing with friends:
/// only the executable, companion native DLLs, runtime web/audio assets, and essential PowerShell scripts.
/// Excludes source code, docs, tests, PDB/XML symbols, and any user/local state.
/// </summary>
internal static class PortableExporter
{
    private const string RootFolderName = "SwitchLAN Studio";
    private const string ExeDisplayName = "SwitchLAN Studio.exe";

    private static readonly HashSet<string> ExcludedUnusedNativeDlls = new(StringComparer.OrdinalIgnoreCase)
    {
        "D3DCompiler_47_cor3.dll",
        "PenImc_cor3.dll",
        "PresentationNative_cor3.dll",
        "wpfgfx_cor3.dll"
    };

    private static readonly string[] RequiredBackendScripts =
    [
        "Export-SwitchLANConnections.ps1",
        "Export-SwitchLANListeners.ps1",
        "Export-SwitchLANSecurity.ps1",
        "Export-SwitchLANSnapshot.ps1",
        "Test-SwitchLANEnvironment.ps1",
        Path.Combine("Stage2", "Invoke-SwitchLANManage.ps1")
    ];

    public static async Task<PortableExportResult> ExportAsync(
        BackendRunner backend,
        string destinationZipPath,
        Action<PortableExportProgress> onProgress,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(destinationZipPath))
            throw new InvalidOperationException("未指定导出文件路径。");

        var fullDest = Path.GetFullPath(destinationZipPath);
        var destDir = Path.GetDirectoryName(fullDest)
            ?? throw new InvalidOperationException("无效的导出目录。");
        Directory.CreateDirectory(destDir);

        var stagingRoot = Path.Combine(Path.GetTempPath(), "SwitchLAN-Export-" + Guid.NewGuid().ToString("N"));
        var publishDir = Path.Combine(stagingRoot, "publish");
        var packageDir = Path.Combine(stagingRoot, RootFolderName);
        var tempZip = fullDest + ".tmp";

        void Report(int percent, string stage, string detail = "")
        {
            onProgress(new PortableExportProgress(Math.Clamp(percent, 0, 100), stage, detail));
        }

        try
        {
            Report(3, "正在准备打包工作区…", "检查运行文件与目标目录");
            Directory.CreateDirectory(packageDir);

            bool standalone;
            var projectPath = FindDesktopProjectPath(backend.AppRoot);
            var existingSelfExe = FindPortableSelfExe(backend.AppRoot);

            if (existingSelfExe is not null && projectPath is null)
            {
                Report(12, "正在复制便携独立程序…", ExeDisplayName);
                File.Copy(existingSelfExe, Path.Combine(packageDir, ExeDisplayName), overwrite: true);
                CopyCompanionNativeDlls(backend.AppRoot, packageDir);
                Report(58, "便携程序主体已就绪", "跳过编译，极速封装模式");
                standalone = true;
            }
            else if (projectPath is not null)
            {
                Report(6, "正在编译独立单文件程序…", "免装 .NET · win-x64 自包含打包");
                Directory.CreateDirectory(publishDir);
                await PublishSelfContainedSingleFileAsync(projectPath, publishDir, Report, cancellationToken);

                var publishedExe = Path.Combine(publishDir, "SwitchLAN.Desktop.exe");
                if (!File.Exists(publishedExe))
                    throw new FileNotFoundException("独立发布未生成可执行文件。", publishedExe);

                Report(62, "正在封装独立可执行程序…", ExeDisplayName);
                File.Copy(publishedExe, Path.Combine(packageDir, ExeDisplayName), overwrite: true);
                CopyCompanionNativeDlls(publishDir, packageDir);
                standalone = true;
            }
            else
            {
                throw new InvalidOperationException("当前运行环境既不是便携单文件版，也未找到源码工程，无法导出独立压缩包。");
            }

            cancellationToken.ThrowIfCancellationRequested();
            Report(65, "正在筛选纯净界面与离线音效…", "剔除源码、文档与调试符号");
            CopyCleanWebAssets(backend.WebRoot, Path.Combine(packageDir, "web"), (done, total) =>
            {
                int pct = 65 + (int)Math.Round(7.0 * done / Math.Max(1, total));
                Report(pct, "正在筛选纯净界面与离线音效…", $"{done} / {total} 个前端与音频文件");
            });

            Report(73, "正在封装必需运行脚本…", "仅保留 6 个核心 Windows 管理脚本");
            CopyEssentialBackendScripts(backend.BackendRoot, Path.Combine(packageDir, "backend"));

            cancellationToken.ThrowIfCancellationRequested();
            if (File.Exists(tempZip)) File.Delete(tempZip);

            var allFiles = Directory.EnumerateFiles(packageDir, "*", SearchOption.AllDirectories)
                .Select(path => new FileInfo(path))
                .ToList();
            long totalBytes = Math.Max(1L, allFiles.Sum(f => f.Length));
            long processedBytes = 0;
            int fileCount = 0;
            long lastReportTick = 0;
            var buffer = new byte[65536];

            Report(75, "正在压缩为极简 ZIP 压缩包…", $"0.0 / {FormatMb(totalBytes)}");
            using (var archive = ZipFile.Open(tempZip, ZipArchiveMode.Create, Encoding.UTF8))
            {
                foreach (var file in allFiles)
                {
                    cancellationToken.ThrowIfCancellationRequested();
                    var rel = Path.GetRelativePath(stagingRoot, file.FullName).Replace('\\', '/');
                    var entry = archive.CreateEntry(rel, CompressionLevel.Optimal);
                    entry.LastWriteTime = file.LastWriteTime;

                    await using var src = new FileStream(file.FullName, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, useAsync: true);
                    await using var dst = entry.Open();
                    int read;
                    while ((read = await src.ReadAsync(buffer.AsMemory(0, buffer.Length), cancellationToken)) > 0)
                    {
                        await dst.WriteAsync(buffer.AsMemory(0, read), cancellationToken);
                        processedBytes += read;
                        long now = Environment.TickCount64;
                        if (now - lastReportTick >= 90)
                        {
                            lastReportTick = now;
                            int pct = 75 + (int)Math.Round(23.0 * processedBytes / totalBytes);
                            Report(Math.Min(98, pct), "正在压缩为极简 ZIP 压缩包…",
                                $"{file.Name} · {FormatMb(processedBytes)} / {FormatMb(totalBytes)}");
                        }
                    }
                    fileCount++;
                }
            }

            Report(99, "正在校验 SHA-256 并写入目标文件…", Path.GetFileName(fullDest));
            File.Move(tempZip, fullDest, overwrite: true);
            var size = new FileInfo(fullDest).Length;
            string sha256;
            await using (var fs = new FileStream(fullDest, FileMode.Open, FileAccess.Read, FileShare.Read, 65536, useAsync: true))
            {
                var hash = await SHA256.HashDataAsync(fs, cancellationToken);
                sha256 = Convert.ToHexString(hash).ToLowerInvariant();
            }
            Report(100, "导出完成", $"{Path.GetFileName(fullDest)} · {FormatMb(size)}");
            return new PortableExportResult(fullDest, size, fileCount, standalone, sha256);
        }
        finally
        {
            try { if (File.Exists(tempZip)) File.Delete(tempZip); } catch { }
            try { if (Directory.Exists(stagingRoot)) Directory.Delete(stagingRoot, recursive: true); } catch { }
        }
    }

    private static string FormatMb(long bytes)
    {
        if (bytes >= 1024L * 1024L) return (bytes / (1024.0 * 1024.0)).ToString("0.0") + " MB";
        return Math.Max(1, bytes / 1024) + " KB";
    }

    private static string? FindDesktopProjectPath(string appRoot)
    {
        var dir = new DirectoryInfo(appRoot);
        for (int i = 0; i < 6 && dir is not null; i++)
        {
            var candidate = Path.Combine(dir.FullName, "SwitchLAN.Desktop.csproj");
            if (File.Exists(candidate)) return candidate;
            var nested = Path.Combine(dir.FullName, "desktop", "SwitchLAN.Desktop", "SwitchLAN.Desktop.csproj");
            if (File.Exists(nested)) return nested;
            dir = dir.Parent;
        }
        return null;
    }

    private static string? FindPortableSelfExe(string appRoot)
    {
        var processPath = Environment.ProcessPath;
        if (!string.IsNullOrWhiteSpace(processPath) &&
            File.Exists(processPath) &&
            processPath.EndsWith(".exe", StringComparison.OrdinalIgnoreCase) &&
            !Path.GetFileName(processPath).Equals("dotnet.exe", StringComparison.OrdinalIgnoreCase) &&
            Path.GetFullPath(Path.GetDirectoryName(processPath) ?? "").Equals(Path.GetFullPath(appRoot), StringComparison.OrdinalIgnoreCase))
        {
            return processPath;
        }

        var named = Path.Combine(appRoot, ExeDisplayName);
        if (File.Exists(named)) return named;
        var defaultExe = Path.Combine(appRoot, "SwitchLAN.Desktop.exe");
        return File.Exists(defaultExe) ? defaultExe : null;
    }

    private static async Task PublishSelfContainedSingleFileAsync(
        string projectPath,
        string publishDir,
        Action<int, string, string> report,
        CancellationToken cancellationToken)
    {
        var startInfo = new ProcessStartInfo
        {
            FileName = "dotnet",
            WorkingDirectory = Path.GetDirectoryName(projectPath) ?? AppContext.BaseDirectory,
            UseShellExecute = false,
            RedirectStandardOutput = true,
            RedirectStandardError = true,
            CreateNoWindow = true,
            StandardOutputEncoding = Encoding.UTF8,
            StandardErrorEncoding = Encoding.UTF8
        };

        string[] args =
        [
            "publish", projectPath,
            "-c", "Release",
            "-r", "win-x64",
            "--self-contained", "true",
            "-p:UseAppHost=true",
            "-p:PublishSingleFile=true",
            "-p:IncludeNativeLibrariesForSelfExtract=false",
            "-p:EnableCompressionInSingleFile=true",
            "-p:DebugType=None",
            "-p:DebugSymbols=false",
            "-o", publishDir,
            "--nologo"
        ];
        foreach (var arg in args) startInfo.ArgumentList.Add(arg);

        using var process = Process.Start(startInfo)
            ?? throw new InvalidOperationException("无法调用 dotnet 工具进行独立打包。");

        var stdoutBuilder = new StringBuilder();
        var stderrBuilder = new StringBuilder();
        int currentPct = 8;
        string currentStage = "正在还原依赖并编译独立程序…";
        string currentDetail = "构建 win-x64 自包含运行时";

        void Bump(int targetPct, string stage, string detail)
        {
            if (targetPct > currentPct) currentPct = targetPct;
            currentStage = stage;
            currentDetail = detail;
            report(currentPct, currentStage, currentDetail);
        }

        process.OutputDataReceived += (_, e) =>
        {
            if (e.Data is null) return;
            stdoutBuilder.AppendLine(e.Data);
            var line = e.Data;
            if (line.Contains("还原", StringComparison.Ordinal) || line.Contains("Restor", StringComparison.OrdinalIgnoreCase))
                Bump(18, "正在检查运行库依赖…", "准备 .NET 8 Windows 桌面运行时");
            else if (line.Contains("SwitchLAN.Desktop.dll", StringComparison.OrdinalIgnoreCase))
                Bump(36, "正在合成单文件独立程序…", "压缩并捆绑运行时与桌面模块");
            else if (line.Contains(publishDir, StringComparison.OrdinalIgnoreCase))
                Bump(60, "独立单文件程序编译完成", "准备封装运行时资源");
        };
        process.ErrorDataReceived += (_, e) =>
        {
            if (e.Data is not null) stderrBuilder.AppendLine(e.Data);
        };
        process.BeginOutputReadLine();
        process.BeginErrorReadLine();

        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
        timeout.CancelAfter(TimeSpan.FromMinutes(4));
        using var tickerCts = CancellationTokenSource.CreateLinkedTokenSource(timeout.Token);

        var ticker = Task.Run(async () =>
        {
            try
            {
                while (!tickerCts.IsCancellationRequested)
                {
                    await Task.Delay(750, tickerCts.Token);
                    if (currentPct < 58)
                    {
                        currentPct += currentPct < 30 ? 2 : 1;
                        report(currentPct, currentStage, currentDetail);
                    }
                }
            }
            catch (OperationCanceledException) { }
        });

        try
        {
            await process.WaitForExitAsync(timeout.Token);
        }
        catch (OperationCanceledException)
        {
            try { process.Kill(entireProcessTree: true); } catch { }
            throw new InvalidOperationException("独立程序打包已取消或超时。");
        }
        finally
        {
            tickerCts.Cancel();
            try { await ticker; } catch { }
        }

        if (process.ExitCode != 0)
        {
            var stderr = stderrBuilder.ToString().Trim();
            var reason = string.IsNullOrWhiteSpace(stderr) ? stdoutBuilder.ToString().Trim() : stderr;
            if (reason.Length > 260) reason = reason[^260..];
            throw new InvalidOperationException("独立发布失败（退出码 " + process.ExitCode + "）：" + reason);
        }
    }

    private static void CopyCompanionNativeDlls(string sourceDir, string destDir)
    {
        foreach (var dll in Directory.EnumerateFiles(sourceDir, "*.dll", SearchOption.TopDirectoryOnly))
        {
            var name = Path.GetFileName(dll);
            if (ExcludedUnusedNativeDlls.Contains(name)) continue;
            File.Copy(dll, Path.Combine(destDir, name), overwrite: true);
        }
    }

    private static void CopyCleanWebAssets(string sourceWebRoot, string destWebRoot, Action<int, int>? onFileCopied = null)
    {
        if (!Directory.Exists(sourceWebRoot))
            throw new DirectoryNotFoundException("找不到内置网页资源目录：" + sourceWebRoot);

        Directory.CreateDirectory(destWebRoot);
        var files = Directory.EnumerateFiles(sourceWebRoot, "*", SearchOption.AllDirectories)
            .Select(full => (Full: full, Rel: Path.GetRelativePath(sourceWebRoot, full)))
            .Where(item => IsAllowedWebRuntimeFile(item.Rel))
            .ToList();

        int count = 0;
        foreach (var (full, rel) in files)
        {
            var target = Path.Combine(destWebRoot, rel);
            var parent = Path.GetDirectoryName(target);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
            File.Copy(full, target, overwrite: true);
            count++;
            if (count % 8 == 0 || count == files.Count)
                onFileCopied?.Invoke(count, files.Count);
        }
    }

    private static bool IsAllowedWebRuntimeFile(string relativePath)
    {
        var normalized = relativePath.Replace('\\', '/');
        if (normalized.Equals("index.html", StringComparison.OrdinalIgnoreCase)) return true;
        if (normalized.Equals("assets/style.css", StringComparison.OrdinalIgnoreCase)) return true;
        if (normalized.Equals("assets/audio/voices/index.json", StringComparison.OrdinalIgnoreCase)) return true;
        if (normalized.StartsWith("js/", StringComparison.OrdinalIgnoreCase) &&
            normalized.EndsWith(".js", StringComparison.OrdinalIgnoreCase)) return true;
        if (normalized.StartsWith("assets/audio/", StringComparison.OrdinalIgnoreCase) &&
            normalized.EndsWith(".wav", StringComparison.OrdinalIgnoreCase)) return true;
        return false;
    }

    private static void CopyEssentialBackendScripts(string sourceBackendRoot, string destBackendRoot)
    {
        if (!Directory.Exists(sourceBackendRoot))
            throw new DirectoryNotFoundException("找不到后端脚本目录：" + sourceBackendRoot);

        foreach (var script in RequiredBackendScripts)
        {
            var src = Path.Combine(sourceBackendRoot, script);
            if (!File.Exists(src))
                throw new FileNotFoundException("缺少必需运行脚本：" + script, src);
            var dst = Path.Combine(destBackendRoot, script);
            var parent = Path.GetDirectoryName(dst);
            if (!string.IsNullOrEmpty(parent)) Directory.CreateDirectory(parent);
            File.Copy(src, dst, overwrite: true);
        }
    }
}
