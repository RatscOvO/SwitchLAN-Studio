# SwitchLAN Desktop（只读诊断 + 受控本机管理）

这是一个 .NET 8 WinForms + WebView2 桌面壳，加载项目的 `index.html`。

## 只读功能

1. `run-diagnostic` → `backend/Test-SwitchLANEnvironment.ps1`
2. `export-snapshot` → `backend/Export-SwitchLANSnapshot.ps1`
3. `open-diagnostics` → 打开最近一次诊断 Markdown

## 本机管理（Stage 2B，需 UAC）

“本机管理”页面显示 Windows 真实的本地账户与共享。创建和删除功能仍对 **SwitchLAN 托管** 的对象施加保护限制；修改已有普通账户和普通 SMB 共享的直接权限时，另有 SID 与状态前置核对：

- 创建标准本地用户（随机一次性强密码，不加入 Administrators）；
- 删除托管用户（保留用户目录；不是当前用户/管理员）；
- 创建 SMB 共享（选定已有文件夹和账户，Read/Change，添加 NTFS 权限，不加 Everyone）；
- 删除托管共享（只删共享入口，不删文件）；
- 打开共享文件夹（用资源管理器处理文件）。

网页进程始终以标准用户运行。每次写操作由桌面壳启动一个 **一次性提权 helper**（`backend/Stage2/Invoke-SwitchLANManage.ps1`），Windows 会弹 UAC；helper 执行一个动作后退出。

## 安全边界

- 页面不能指定任意脚本路径或命令；helper 只接受固定字段。
- 删除用户/共享必须同时存在于 `%PROGRAMDATA%\SwitchLAN Studio\managed.json`，且对象描述/SID 匹配。手工篡改清单不能删除现有 `pclshare` 等对象。
- 删除用户保留用户目录；删除共享保留文件。
- 外部 URL 导航和新窗口请求会被阻止。
- 默认关闭 DevTools；如需调试，设置 `SWITCHLAN_DEV=1`。

## 构建与启动

```powershell
dotnet build .\desktop\SwitchLAN.Desktop\SwitchLAN.Desktop.csproj -c Debug
cd ..
.\Start-SwitchLAN.cmd
```

需要 .NET 8 Desktop Runtime、Microsoft Edge WebView2 Runtime。

## 为什么使用 `Start-SwitchLAN.cmd`

当前构建不生成 apphost（`UseAppHost=false`），启动脚本通过 `dotnet SwitchLAN.Desktop.dll` 运行桌面壳，避免在受限环境中出现空的 `.exe` 启动失败。正式发布时应改为带签名、可自包含的安装包。

## 数据位置

```text
%LOCALAPPDATA%\SwitchLAN Studio\
  snapshot.json
  diagnostics\
  requests\        （临时请求/结果，操作后删除）
  WebView2\
```

可能含真实主机名、IP、路径、账户信息。删除 `%LOCALAPPDATA%\SwitchLAN Studio` 即可清理。

## 自测

```powershell
dotnet .\desktop\SwitchLAN.Desktop\bin\Debug\net8.0-windows\SwitchLAN.Desktop.dll --self-test
```

仅验证只读诊断/快照链路；自测文件在 `%TEMP%`。

Stage 3.3 补充：托管清单实际位于 `%PROGRAMDATA%\SwitchLAN Studio\managed.json`，而非 `%LOCALAPPDATA%`。请勿手动编辑；界面和后端更改详情见 `docs/STAGE3.3-FLUENT-PERMISSIONS.md`。


Core 1.4.2：新增 `NetworkRadar.cs` 和固定读取脚本 `backend/Export-SwitchLANListeners.ps1`；请参见 `README-CORE1.4.2-RADAR.md`。
