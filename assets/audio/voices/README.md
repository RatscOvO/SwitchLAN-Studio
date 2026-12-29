# 本地双语播报

当前 `index.json` 没有预生成语音。项目附带 `tools/generate_pa_voices.py`，可用有权限的 Azure Speech 资源生成七个 WAV 文件。请在工程根目录设置 `SPEECH_KEY` 与 `SPEECH_REGION` 后运行脚本。脚本只向所选 Azure Speech 区域发送固定播报句子。本机设备名、账户和 IP 不参与合成。可选 `SPEECH_VOICE_ZH` 和 `SPEECH_VOICE_EN` 用于替换音色。

应用从本地清单读取现成音轨。无本地音轨时，仅在系统同时报告本地中英文 Natural 或 Neural 音色时使用系统播报，否则显示事件文字并播放钟声。
