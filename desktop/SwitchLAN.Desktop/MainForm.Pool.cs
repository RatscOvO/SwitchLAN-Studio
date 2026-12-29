using System.Diagnostics;
using System.Text.Json;
using Microsoft.Web.WebView2.Core;

namespace SwitchLAN.Desktop;

public sealed partial class MainForm
{
    private async Task HandleFilePoolMessageAsync(string type, JsonElement message, CoreWebView2WebMessageReceivedEventArgs rawArgs)
    {
        try
        {
            if (type == "pool-state-get")
            {
                Post(new { type = "pool-state", state = _filePool.GetStateSnapshot() });
                return;
            }

            if (type == "pool-open-downloaded")
            {
                if (string.IsNullOrWhiteSpace(_lastDownloadedPoolPath) || !File.Exists(_lastDownloadedPoolPath))
                {
                    PostError("找不到刚才下载的文件。");
                    return;
                }
                Process.Start(new ProcessStartInfo("explorer.exe")
                {
                    UseShellExecute = true,
                    Arguments = "/select,\"" + _lastDownloadedPoolPath.Replace("\"", "") + "\""
                });
                return;
            }

            if (type == "pool-start")
            {
                var localIp = RequireString(message, "localIp");
                var hostName = GetOptionalString(message, "hostName");
                var roomCode = GetOptionalString(message, "roomCode");
                var state = await _filePool.StartAsync(localIp, hostName, roomCode: roomCode);
                Post(new { type = "pool-action-result", action = type, ok = true, state });
                var hints = ReadStringList(message, "hintIps");
                _ = Task.Run(async () =>
                {
                    try { await _filePool.ScanPeersAsync(hints); } catch { }
                });
                return;
            }

            if (type == "pool-scan")
            {
                var hints = ReadStringList(message, "hintIps");
                var state = await Task.Run(() => _filePool.ScanPeersAsync(hints));
                Post(new { type = "pool-action-result", action = type, ok = true, state });
                return;
            }

            if (type == "pool-leave")
            {
                var leaveInfo = await Task.Run(() => _filePool.LeaveAsync());
                Post(new { type = "pool-action-result", action = type, ok = true, leaveInfo, state = _filePool.GetStateSnapshot() });
                return;
            }

            if (type == "pool-rotate-token")
            {
                var state = _filePool.RotateMobileToken();
                Post(new { type = "pool-action-result", action = type, ok = true, state });
                return;
            }

            if (type == "pool-pick-files")
            {
                string[] picked;
                using (var dialog = new OpenFileDialog
                {
                    Title = "选择要加入局域网缓存池的共享文件",
                    Multiselect = true,
                    CheckFileExists = true,
                    RestoreDirectory = true
                })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK || dialog.FileNames.Length == 0)
                    {
                        Post(new { type = "pool-action-result", action = type, ok = false, cancelled = true });
                        return;
                    }
                    picked = dialog.FileNames;
                }
                var res = await Task.Run(() => _filePool.AddFilesAsync(picked));
                Post(new { type = "pool-action-result", action = type, ok = true, result = res, state = _filePool.GetStateSnapshot() });
                return;
            }

            if (type == "pool-pick-folder")
            {
                string pickedDir;
                using (var dialog = new FolderBrowserDialog
                {
                    Description = "选择要自动打包并加入局域网缓存池的文件夹",
                    UseDescriptionForTitle = true,
                    ShowNewFolderButton = false
                })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK || string.IsNullOrWhiteSpace(dialog.SelectedPath))
                    {
                        Post(new { type = "pool-action-result", action = type, ok = false, cancelled = true });
                        return;
                    }
                    pickedDir = dialog.SelectedPath;
                }
                var res = await Task.Run(() => _filePool.AddFilesAsync([pickedDir]));
                Post(new { type = "pool-action-result", action = type, ok = true, result = res, state = _filePool.GetStateSnapshot() });
                return;
            }

            if (type == "pool-drop-files")
            {
                var droppedPaths = new List<string>();
                if (rawArgs.AdditionalObjects is not null)
                {
                    foreach (var obj in rawArgs.AdditionalObjects)
                    {
                        if (obj is CoreWebView2File file && !string.IsNullOrWhiteSpace(file.Path))
                        {
                            droppedPaths.Add(file.Path);
                        }
                    }
                }
                if (droppedPaths.Count == 0)
                {
                    Post(new { type = "pool-action-result", action = type, ok = false, message = "未能读取拖入的文件路径，请点击「选择文件/文件夹加入」或从资源管理器直接拖入。" });
                    return;
                }
                var res = await Task.Run(() => _filePool.AddFilesAsync(droppedPaths));
                Post(new { type = "pool-action-result", action = type, ok = true, result = res, state = _filePool.GetStateSnapshot() });
                return;
            }

            if (type == "pool-download-file")
            {
                var fileId = RequireString(message, "fileId");
                var fileName = SanitizeFileName(GetOptionalString(message, "fileName"));
                string dest;
                using (var dialog = new SaveFileDialog
                {
                    Title = "从局域网文件池保存到本地",
                    FileName = string.IsNullOrWhiteSpace(fileName) ? "shared-file" : fileName,
                    OverwritePrompt = true,
                    InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
                })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK || string.IsNullOrWhiteSpace(dialog.FileName))
                    {
                        Post(new { type = "pool-action-result", action = type, ok = false, cancelled = true });
                        return;
                    }
                    dest = dialog.FileName;
                }
                var dl = await Task.Run(() => _filePool.DownloadFileAsync(fileId, dest));
                _lastDownloadedPoolPath = dest;
                Post(new { type = "pool-action-result", action = type, ok = true, download = dl });
                return;
            }

            if (type == "pool-download-batch")
            {
                var fileIds = ReadStringList(message, "fileIds");
                if (fileIds.Count == 0)
                {
                    Post(new { type = "pool-action-result", action = type, ok = false, message = "请先勾选至少一个要打包下载的文件。" });
                    return;
                }
                string dest;
                using (var dialog = new SaveFileDialog
                {
                    Title = $"批量打包下载 {fileIds.Count} 个共享文件",
                    Filter = "ZIP 压缩包 (*.zip)|*.zip",
                    DefaultExt = "zip",
                    FileName = $"SwitchLAN-Pool-{DateTime.Now:yyyyMMdd-HHmm}.zip",
                    OverwritePrompt = true,
                    InitialDirectory = Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory)
                })
                {
                    if (dialog.ShowDialog(this) != DialogResult.OK || string.IsNullOrWhiteSpace(dialog.FileName))
                    {
                        Post(new { type = "pool-action-result", action = type, ok = false, cancelled = true });
                        return;
                    }
                    dest = dialog.FileName;
                }
                var dl = await Task.Run(() => _filePool.DownloadBatchZipAsync(fileIds, dest));
                _lastDownloadedPoolPath = dest;
                Post(new { type = "pool-action-result", action = type, ok = true, download = dl });
                return;
            }

            if (type == "pool-preview-file")
            {
                var fileId = RequireString(message, "fileId");
                var preview = await Task.Run(() => _filePool.ReadFilePreviewAsync(fileId));
                Post(new { type = "pool-preview-result", ok = true, preview });
                return;
            }

            if (type == "pool-remove-file")
            {
                var fileId = RequireString(message, "fileId");
                var state = await Task.Run(() => _filePool.RemoveFileAsync(fileId));
                Post(new { type = "pool-action-result", action = type, ok = true, state });
                return;
            }

            if (type == "pool-add-note")
            {
                var text = RequireString(message, "text");
                var res = await Task.Run(() => _filePool.AddNoteAsync(text));
                Post(new { type = "pool-action-result", action = type, ok = true, result = res, state = _filePool.GetStateSnapshot() });
                return;
            }

            if (type == "pool-remove-note")
            {
                var noteId = RequireString(message, "noteId");
                var state = await Task.Run(() => _filePool.RemoveNoteAsync(noteId));
                Post(new { type = "pool-action-result", action = type, ok = true, state });
                return;
            }

            if (type == "pool-rebalance")
            {
                var state = await Task.Run(() => _filePool.RebalanceNowAsync());
                Post(new { type = "pool-action-result", action = type, ok = true, state });
                return;
            }
        }
        catch (Exception ex)
        {
            DesktopLog.Write($"FilePool {type} error: " + ex.Message);
            if (type == "pool-preview-file")
                Post(new { type = "pool-preview-result", ok = false, message = Trim(ex.Message) });
            else
                Post(new { type = "pool-action-result", action = type, ok = false, message = Trim(ex.Message) });
        }
    }
}
