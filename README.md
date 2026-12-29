# SwitchLAN Studio

**Windows 11 本地账户、SMB 文件共享、局域网协作与联机诊断桌面控制台（Core 1.9.2 · Jelly UI）。**

基于 C# / .NET 8 WinForms + Edge WebView2 + Windows PowerShell 5.1 构建，提供果冻液态玻璃双主题、离线广播灵动岛与极客大屏视图。

![SwitchLAN Studio Core 1.9.2 拓扑界面预览](docs/previews-1.9.2/01-Light-Jelly-Topology.png)

## 核心特性
- **账户与共享管理**：标准本地账户增删改与密码重置、SMB 文件夹共享创建与权限巡检、入站会话与打开文件查看（主界面非提权运行，写操作通过一次性 UAC 助手执行）。
- **局域网发现与实时拓扑**：同网段 IPv4 设备扫描、mDNS / SSDP 服务发现、OUI 厂商识别与随机隐私 MAC 标注、邻居变化实时追踪与网络雷达（ICMP / TCP / 流量监控）。
- **局域网协作文件池与共享剪贴板**：文件夹自动打包、批量 ZIP 下载、手机扫码流式上传（最高 512 MB）、高熵令牌轮换与房间暗号隔离、跨机剪贴板同步。
- **游戏联机中心与运维工具箱**：支持 Minecraft Java / Bedrock 及 Steam `A2S_INFO` 游戏发现、SSH 快捷打开、DNS 优选、系统托盘驻留与 `Ctrl+K` 全局命令面板。
- **Jelly UI 与离线广播音效**：冰蓝奶白 / 柔雾蓝紫双主题、可移动灵动岛与极客大屏，内置 18 组离线双语 PA 广播音效试听台。

## 运行环境
- Windows 11 x64
- [.NET 8 SDK x64](https://dotnet.microsoft.com/download/dotnet/8.0)（源码构建运行）
- [Microsoft Edge WebView2 Runtime](https://developer.microsoft.com/microsoft-edge/webview2/)
- Windows PowerShell 5.1

## 快速运行
下载或克隆本仓库后，双击根目录的 **`Start-SwitchLAN.cmd`** 即可自动构建并启动桌面端，或在 PowerShell 中运行：

```powershell
dotnet build .\desktop\SwitchLAN.Desktop\SwitchLAN.Desktop.csproj -c Release
dotnet .\desktop\SwitchLAN.Desktop\bin\Release\net8.0-windows\SwitchLAN.Desktop.dll
```

> 直接在浏览器中打开 `index.html` 无法调用 Windows 底层管理能力。

## 源码检查
```powershell
node tests/test-policy.js
node tests/test-qrcode.js
python -X utf8 tests/test-core14-static.py
python -X utf8 tests/test-core131-static.py
powershell -NoProfile -ExecutionPolicy Bypass -File tests/Check-PowerShellScripts.ps1
dotnet build desktop/SwitchLAN.Desktop/SwitchLAN.Desktop.csproj -c Release
```

## 开源许可
本项目基于 [MIT License](LICENSE) 开源，第三方组件声明见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)，安全边界说明见 [SECURITY.md](SECURITY.md)。
