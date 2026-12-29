using System.Drawing.Drawing2D;
using System.Runtime.InteropServices;
using System.Text.Json;

namespace SwitchLAN.Desktop;

public sealed partial class MainForm
{
    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    private static extern bool DestroyIcon(IntPtr hIcon);

    private NotifyIcon? _trayIcon;
    private ToolStripMenuItem? _trayMinimizeToggle;
    private Icon? _appIcon;
    private bool _minimizeToTray = true;
    private bool _forceExit;
    private bool _trayHintShown;

    private sealed class WindowPrefs
    {
        public int? X { get; set; }
        public int? Y { get; set; }
        public int? Width { get; set; }
        public int? Height { get; set; }
        public bool Maximized { get; set; }
        public bool MinimizeToTray { get; set; } = true;
    }

    private string WindowPrefsPath => Path.Combine(_backend.DataRoot, "window-state.json");

    private void InitializeTrayAndWindowState()
    {
        LoadWindowPrefs();
        _appIcon = BuildBrandIcon();
        if (_appIcon is not null)
        {
            Icon = _appIcon;
        }

        var menu = new ContextMenuStrip();
        var openItem = new ToolStripMenuItem("显示主窗口", null, (_, _) => ShowFromTray());
        openItem.Font = new Font(openItem.Font, FontStyle.Bold);
        var miniItem = new ToolStripMenuItem("切换桌面迷你岛", null, (_, _) =>
        {
            ShowFromTray();
            SetIslandWindow(!_beforeMini.HasValue);
        });
        var quickScanItem = new ToolStripMenuItem("⚡ 局域网秒扫邻居", null, (_, _) =>
        {
            ShowFromTray();
            PostSafe(new { type = "tray-command", command = "quick-scan" });
        });
        var toolboxItem = new ToolStripMenuItem("打开网络工具箱", null, (_, _) =>
        {
            ShowFromTray();
            PostSafe(new { type = "tray-command", command = "nav", page = "toolbox" });
        });
        var poolItem = new ToolStripMenuItem("打开局域网文件池", null, (_, _) =>
        {
            ShowFromTray();
            PostSafe(new { type = "tray-command", command = "nav", page = "pool" });
        });

        _trayMinimizeToggle = new ToolStripMenuItem("关闭窗口时最小化到托盘")
        {
            CheckOnClick = true,
            Checked = _minimizeToTray
        };
        _trayMinimizeToggle.CheckedChanged += (_, _) =>
        {
            _minimizeToTray = _trayMinimizeToggle.Checked;
            SaveWindowPrefs();
            PostSafe(new { type = "desktop-prefs", minimizeToTray = _minimizeToTray });
        };

        var exitItem = new ToolStripMenuItem("彻底退出 SwitchLAN Studio", null, (_, _) => RequestForceExit());

        menu.Items.Add(openItem);
        menu.Items.Add(miniItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(quickScanItem);
        menu.Items.Add(poolItem);
        menu.Items.Add(toolboxItem);
        menu.Items.Add(new ToolStripSeparator());
        menu.Items.Add(_trayMinimizeToggle);
        menu.Items.Add(exitItem);

        _trayIcon = new NotifyIcon
        {
            Icon = _appIcon ?? SystemIcons.Application,
            Text = "SwitchLAN Studio · 局域网控制台",
            Visible = true,
            ContextMenuStrip = menu
        };
        _trayIcon.DoubleClick += (_, _) => ShowFromTray();
    }

    private void UpdateTrayTooltip()
    {
        if (_trayIcon is null) return;
        try
        {
            var status = _filePool.IsRunning
                ? "SwitchLAN Studio · 文件池运行中"
                : "SwitchLAN Studio · 局域网控制台";
            _trayIcon.Text = status.Length <= 63 ? status : status[..63];
        }
        catch { }
    }

    private void HideToTray()
    {
        SaveWindowPrefs();
        ShowInTaskbar = false;
        Hide();
        UpdateTrayTooltip();
        if (!_trayHintShown && _trayIcon is not null)
        {
            _trayHintShown = true;
            try
            {
                _trayIcon.ShowBalloonTip(
                    2600,
                    "SwitchLAN Studio 已转入后台驻留",
                    _filePool.IsRunning
                        ? "局域网文件池与监测仍在后台运行，双击托盘图标可随时恢复窗口。"
                        : "双击系统托盘图标可随时恢复窗口，右键菜单可彻底退出。",
                    ToolTipIcon.Info);
            }
            catch { }
        }
    }

    private void ShowFromTray()
    {
        if (!Visible)
        {
            ShowInTaskbar = true;
            Show();
        }
        if (WindowState == FormWindowState.Minimized)
        {
            WindowState = FormWindowState.Normal;
        }
        Activate();
        BringToFront();
    }

    private void RequestForceExit()
    {
        _forceExit = true;
        Close();
    }

    private void CleanupTrayAndPersist()
    {
        SaveWindowPrefs();
        if (_trayIcon is not null)
        {
            try
            {
                _trayIcon.Visible = false;
                _trayIcon.Dispose();
            }
            catch { }
            _trayIcon = null;
        }
        if (_appIcon is not null)
        {
            try { _appIcon.Dispose(); } catch { }
            _appIcon = null;
        }
    }

    protected override void WndProc(ref Message m)
    {
        if (Program.ActivateMessageId != 0 && m.Msg == Program.ActivateMessageId)
        {
            ShowFromTray();
            return;
        }
        base.WndProc(ref m);
    }

    private void HandleDesktopPrefsMessage(string type, JsonElement message)
    {
        if (type == "desktop-prefs-get")
        {
            Post(new { type = "desktop-prefs", minimizeToTray = _minimizeToTray });
            return;
        }
        if (type == "desktop-prefs-set")
        {
            if (message.TryGetProperty("minimizeToTray", out var mt) &&
                (mt.ValueKind == JsonValueKind.True || mt.ValueKind == JsonValueKind.False))
            {
                _minimizeToTray = mt.GetBoolean();
                if (_trayMinimizeToggle is not null)
                    _trayMinimizeToggle.Checked = _minimizeToTray;
                SaveWindowPrefs();
            }
            Post(new { type = "desktop-prefs", minimizeToTray = _minimizeToTray });
            return;
        }
        if (type == "desktop-hide-tray")
        {
            HideToTray();
            return;
        }
        if (type == "desktop-exit")
        {
            RequestForceExit();
        }
    }

    private void LoadWindowPrefs()
    {
        try
        {
            if (!File.Exists(WindowPrefsPath)) return;
            var prefs = JsonSerializer.Deserialize<WindowPrefs>(File.ReadAllText(WindowPrefsPath));
            if (prefs is null) return;
            _minimizeToTray = prefs.MinimizeToTray;
            if (prefs.Width is >= 480 and <= 4096 && prefs.Height is >= 540 and <= 2400)
            {
                if (prefs.X.HasValue && prefs.Y.HasValue)
                {
                    var rect = new Rectangle(prefs.X.Value, prefs.Y.Value, prefs.Width.Value, prefs.Height.Value);
                    bool visibleOnAnyScreen = Screen.AllScreens.Any(s =>
                    {
                        var area = s.WorkingArea;
                        var inter = Rectangle.Intersect(area, rect);
                        return inter.Width >= 240 && inter.Height >= 180;
                    });
                    if (visibleOnAnyScreen)
                    {
                        StartPosition = FormStartPosition.Manual;
                        Bounds = rect;
                    }
                    else
                    {
                        Size = new Size(prefs.Width.Value, prefs.Height.Value);
                    }
                }
                else
                {
                    Size = new Size(prefs.Width.Value, prefs.Height.Value);
                }
            }
            if (prefs.Maximized)
            {
                WindowState = FormWindowState.Maximized;
            }
        }
        catch (Exception ex)
        {
            DesktopLog.Write("LoadWindowPrefs ignored: " + ex.Message);
        }
    }

    private void SaveWindowPrefs()
    {
        try
        {
            Rectangle rect;
            bool maximized;
            if (_beforeMini is { } miniPrev)
            {
                rect = miniPrev.Bounds;
                maximized = miniPrev.State == FormWindowState.Maximized;
            }
            else if (_beforeFullscreen is { } fsPrev)
            {
                rect = fsPrev.Bounds;
                maximized = fsPrev.State == FormWindowState.Maximized;
            }
            else
            {
                rect = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
                maximized = WindowState == FormWindowState.Maximized;
            }

            if (rect.Width < 480 || rect.Height < 540) return;

            var prefs = new WindowPrefs
            {
                X = rect.X,
                Y = rect.Y,
                Width = rect.Width,
                Height = rect.Height,
                Maximized = maximized,
                MinimizeToTray = _minimizeToTray
            };
            Directory.CreateDirectory(_backend.DataRoot);
            File.WriteAllText(WindowPrefsPath, JsonSerializer.Serialize(prefs));
        }
        catch (Exception ex)
        {
            DesktopLog.Write("SaveWindowPrefs ignored: " + ex.Message);
        }
    }

    private static Icon? BuildBrandIcon()
    {
        try
        {
            using var bmp = new Bitmap(32, 32);
            using var g = Graphics.FromImage(bmp);
            g.SmoothingMode = SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);

            using (var bgPath = RoundedRect(new Rectangle(2, 2, 28, 28), 8))
            using (var brush = new LinearGradientBrush(new Point(0, 0), new Point(32, 32),
                Color.FromArgb(255, 59, 130, 246), Color.FromArgb(255, 109, 94, 246)))
            {
                g.FillPath(brush, bgPath);
            }

            using (var glossPath = RoundedRect(new Rectangle(4, 4, 24, 11), 6))
            using (var gloss = new LinearGradientBrush(new Point(4, 4), new Point(4, 16),
                Color.FromArgb(110, 255, 255, 255), Color.FromArgb(0, 255, 255, 255)))
            {
                g.FillPath(gloss, glossPath);
            }

            using var pen = new Pen(Color.White, 2.2f) { StartCap = LineCap.Round, EndCap = LineCap.Round };
            g.DrawArc(pen, 8, 9, 16, 16, 215, 110);
            g.DrawArc(pen, 11, 13, 10, 10, 215, 110);
            using var dot = new SolidBrush(Color.White);
            g.FillEllipse(dot, 14, 20, 4, 4);

            IntPtr hIcon = bmp.GetHicon();
            try
            {
                using var temp = Icon.FromHandle(hIcon);
                return (Icon)temp.Clone();
            }
            finally
            {
                DestroyIcon(hIcon);
            }
        }
        catch
        {
            return null;
        }
    }

    private static GraphicsPath RoundedRect(Rectangle bounds, int radius)
    {
        var path = new GraphicsPath();
        int d = radius * 2;
        path.AddArc(bounds.X, bounds.Y, d, d, 180, 90);
        path.AddArc(bounds.Right - d, bounds.Y, d, d, 270, 90);
        path.AddArc(bounds.Right - d, bounds.Bottom - d, d, d, 0, 90);
        path.AddArc(bounds.X, bounds.Bottom - d, d, d, 90, 90);
        path.CloseFigure();
        return path;
    }
}
