using System.Diagnostics;
using System.Text.Json;

namespace SwitchLAN.Desktop;

public sealed partial class MainForm
{
    private async Task HandleToolboxMessageAsync(string type, JsonElement message)
    {
        if (type == "toolbox-cancel")
        {
            TryCancel(_toolboxCancellation);
            return;
        }

        if (type == "toolbox-overview")
        {
            try
            {
                var adapters = await Task.Run(NetworkToolbox.ListAdapters);
                Post(new { type = "toolbox-overview-result", ok = true, adapters });
            }
            catch (Exception ex)
            {
                Post(new { type = "toolbox-overview-result", ok = false, message = Trim(ex.Message) });
            }
            return;
        }

        if (type == "toolbox-flush-dns")
        {
            try
            {
                var (ok, msg) = await NetworkToolbox.FlushDnsCacheAsync();
                Post(new { type = "toolbox-action-result", action = type, ok, message = msg });
            }
            catch (Exception ex)
            {
                Post(new { type = "toolbox-action-result", action = type, ok = false, message = Trim(ex.Message) });
            }
            return;
        }

        if (type == "toolbox-open-proxy")
        {
            try
            {
                Process.Start(new ProcessStartInfo("ms-settings:network-proxy") { UseShellExecute = true })?.Dispose();
                Post(new { type = "toolbox-action-result", action = type, ok = true, message = "已打开 Windows 系统代理设置。" });
            }
            catch (Exception ex)
            {
                Post(new { type = "toolbox-action-result", action = type, ok = false, message = Trim(ex.Message) });
            }
            return;
        }

        if (type is "toolbox-dns-apply" or "toolbox-dns-reset")
        {
            if (_busy || _toolboxBusy)
            {
                Post(new { type = "toolbox-dns-apply-result", ok = false, message = "当前有其他网络操作正在执行，请稍候。" });
                return;
            }
            _busy = true;
            _toolboxBusy = true;
            try
            {
                var alias = ReadString(message, "interfaceAlias");
                var ifIndex = ReadBoundedInt(message, "interfaceIndex", 0, 0, 100000);
                var req = new Dictionary<string, object?>
                {
                    ["action"] = type == "toolbox-dns-apply" ? "set-interface-dns" : "reset-interface-dns",
                    ["interfaceAlias"] = alias,
                    ["interfaceIndex"] = ifIndex
                };
                if (type == "toolbox-dns-apply")
                {
                    var primary = ReadString(message, "primaryDns");
                    var secondary = ReadString(message, "secondaryDns");
                    if (!NetworkToolbox.TryParseValidDnsIp(primary, out var cleanPrimary))
                        throw new InvalidOperationException("主选 DNS 地址无效，请输入标准 IPv4 地址。");
                    req["primaryDns"] = cleanPrimary;
                    if (!string.IsNullOrWhiteSpace(secondary))
                    {
                        if (!NetworkToolbox.TryParseValidDnsIp(secondary, out var cleanSecondary))
                            throw new InvalidOperationException("备选 DNS 地址无效，请输入标准 IPv4 地址。");
                        if (!string.Equals(cleanPrimary, cleanSecondary, StringComparison.Ordinal))
                            req["secondaryDns"] = cleanSecondary;
                    }
                }

                var result = await _backend.RunAdminRequestAsync(req);
                var adapters = await Task.Run(NetworkToolbox.ListAdapters);
                Post(new
                {
                    type = "toolbox-dns-apply-result",
                    action = type,
                    ok = result.Ok,
                    message = result.Ok
                        ? (type == "toolbox-dns-apply" ? "DNS 服务器已应用并刷新本地缓存。" : "已恢复自动获取 DNS（DHCP）并刷新缓存。")
                        : Trim(result.Message),
                    data = result.Data,
                    adapters
                });
            }
            catch (System.ComponentModel.Win32Exception ex) when (ex.NativeErrorCode == 1223)
            {
                Post(new { type = "toolbox-dns-apply-result", action = type, ok = false, cancelled = true, message = "已取消 UAC 管理员授权，未修改网卡 DNS。" });
            }
            catch (Exception ex)
            {
                Post(new { type = "toolbox-dns-apply-result", action = type, ok = false, message = Trim(ex.Message) });
            }
            finally
            {
                _toolboxBusy = false;
                _busy = false;
            }
            return;
        }

        if (_toolboxBusy)
        {
            Post(new { type = "toolbox-action-result", action = type, ok = false, message = "工具箱正在执行上一项任务，可点击取消或稍候。" });
            return;
        }

        _toolboxBusy = true;
        using var cts = new CancellationTokenSource(TimeSpan.FromSeconds(50));
        _toolboxCancellation = cts;
        try
        {
            if (type == "toolbox-diag-run")
            {
                var iface = ReadString(message, "interfaceName");
                var report = await NetworkToolbox.RunOneClickDiagnosisAsync(iface, (pct, label, step) =>
                {
                    PostSafe(new { type = "toolbox-diag-progress", percent = pct, label, step });
                }, cts.Token);
                var adapters = await Task.Run(NetworkToolbox.ListAdapters);
                PostSafe(new { type = "toolbox-diag-result", ok = true, report, adapters });
            }
            else if (type == "toolbox-dns-scan")
            {
                var iface = ReadString(message, "interfaceName");
                var scope = ReadString(message, "scope");
                if (string.IsNullOrWhiteSpace(scope)) scope = "auto";
                var custom = ReadStringList(message, "customIps");
                var report = await NetworkToolbox.BenchmarkDnsAsync(iface, scope, custom, (pct, total, label) =>
                {
                    PostSafe(new { type = "toolbox-dns-progress", percent = pct, total, label });
                }, cts.Token);
                var adapters = await Task.Run(NetworkToolbox.ListAdapters);
                PostSafe(new { type = "toolbox-dns-result", ok = true, report, adapters });
            }
            else if (type == "toolbox-trace-run")
            {
                var target = ReadString(message, "target");
                var maxHops = ReadBoundedInt(message, "maxHops", 18, 4, 24);
                var report = await NetworkToolbox.RunTracerouteAsync(target, maxHops, hop =>
                {
                    PostSafe(new { type = "toolbox-trace-hop", hop });
                }, cts.Token);
                PostSafe(new { type = "toolbox-trace-result", ok = true, report });
            }
            else if (type == "toolbox-probe-run")
            {
                var host = ReadString(message, "host");
                int? port = null;
                if (message.TryGetProperty("port", out var portEl) && portEl.ValueKind == JsonValueKind.Number && portEl.TryGetInt32(out var p) && p > 0)
                    port = Math.Clamp(p, 1, 65535);
                var report = await NetworkToolbox.ProbeHostAsync(host, port, cts.Token);
                PostSafe(new { type = "toolbox-probe-result", ok = true, report });
            }
        }
        catch (OperationCanceledException)
        {
            var replyType = type switch
            {
                "toolbox-diag-run" => "toolbox-diag-result",
                "toolbox-dns-scan" => "toolbox-dns-result",
                "toolbox-trace-run" => "toolbox-trace-result",
                "toolbox-probe-run" => "toolbox-probe-result",
                _ => "toolbox-action-result"
            };
            PostSafe(new { type = replyType, ok = false, cancelled = true, message = "已取消当前检测任务。" });
        }
        catch (Exception ex)
        {
            var replyType = type switch
            {
                "toolbox-diag-run" => "toolbox-diag-result",
                "toolbox-dns-scan" => "toolbox-dns-result",
                "toolbox-trace-run" => "toolbox-trace-result",
                "toolbox-probe-run" => "toolbox-probe-result",
                _ => "toolbox-action-result"
            };
            DesktopLog.Write($"Toolbox {type} error: " + ex.Message);
            PostSafe(new { type = replyType, ok = false, message = Trim(ex.Message) });
        }
        finally
        {
            _toolboxCancellation = null;
            _toolboxBusy = false;
        }
    }
}
