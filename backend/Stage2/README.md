# Stage 2A 独立测试脚本 / Stage 3 真实管理 helper

`Invoke-SwitchLANStage2Test.ps1` 保留原有独立固定测试项目；`Invoke-SwitchLANManage.ps1` 已升级到 Stage 3，用于一次性 UAC 托管操作。**请以根目录 README 和 docs/STAGE3-CHANGELOG-AND-TEST.md 为准**，旧 Stage 2B 报告是历史记录。

Helper 接收带 `callerSid` 的 JSON 请求与结果文件路径，必须管理员身份且 UAC 身份与调用桌面进程相同。允许的动作：`create-user`、`delete-user`、`set-user-enabled`、`reset-user-password`、`create-share`、`delete-share`。

新托管清单：`%ProgramData%\SwitchLAN Studio\managed.json`。旧 Stage 2B 的 LocalAppData 清单不做自动迁移。密码生成后返回给调用者但不落入清单；结果文件由 .NET 宿主读取后删除。修改防火墙及非托管对象一律不支持。
