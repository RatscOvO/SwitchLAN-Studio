"""Create seven local bilingual WAVs using Microsoft Neural TTS (Azure Speech or Edge TTS).

Supports two modes:
  1. Edge Neural TTS (default when --edge is passed or SPEECH_KEY is unset): uses edge-tts
     with zh-CN-XiaoxiaoNeural and en-US-AriaNeural.
  2. Azure Speech REST API: set SPEECH_KEY and SPEECH_REGION environment variables.

Python NumPy, SciPy and FFmpeg are used for 48 kHz / 24-bit broadcast mastering.
The desktop app never imports this script or calls any online synthesis endpoint at runtime.
"""
import argparse
import asyncio
import json
import os
import re
import subprocess
import urllib.request
import xml.etree.ElementTree as ET
from io import BytesIO

import numpy as np
from scipy import signal
from scipy.io import wavfile

from render_pa_audio import ROOT, SAMPLE_RATE, master, quality, write24

SCRIPT = {
    "startup": ("您好，欢迎使用 SwitchLAN。Windows 系统已连接就绪。", "Welcome to SwitchLAN. Your Windows host is now ready."),
    "scan-done": ("局域网扫描已完成，已收到在线设备响应。", "Local network scan complete. Active devices have responded."),
    "device-join": ("请注意，局域网内发现新接入的设备。", "Attention please. A new device has joined the local network."),
    "stranger-alert": ("安全提示，检测到尚未标记的陌生设备。", "Security notice. An unrecognized device has been detected."),
    "wol-sent": ("网络唤醒指令已发送，请稍候设备启动。", "Wake on LAN signal transmitted. Please wait for the host to start."),
    "game-found": ("好消息，已发现可加入的局域网联机房间。", "Notice. A local multiplayer lobby has been found."),
    "radar-spike": ("请注意，监测到局域网延迟出现波动。", "Attention please. Network latency fluctuation has been detected."),
}

POOL_SCRIPT = {
    "pool-ready": ("局域网文件缓存池已开启，正在等待同网段同伴加入。", "The local file cache pool is now open, awaiting nearby peers."),
    "pool-peer-join": ("有新设备加入文件池，多机负载均衡已自动开启。", "A new peer has joined the file pool. Load balancing is now active."),
    "pool-file-in": ("新文件已存入共享缓存池，全网设备可立即下载。", "A new file is available in the shared pool for immediate download."),
    "pool-wiped": ("所有成员均已离开，局域网文件缓存池已自动清空。", "All members have left. The shared cache pool has been cleared."),
}

GAP_SECONDS = 0.44


def clean_voice_pcm(audio, rate):
    """Trim silence and apply broadcast-grade high-pass + gentle presence polish."""
    if rate != SAMPLE_RATE:
        audio = signal.resample_poly(audio, SAMPLE_RATE, rate)
    active = np.flatnonzero(np.abs(audio) >= 10 ** (-44 / 20))
    if not active.size:
        raise ValueError("Speech service returned silence")
    audio = audio[max(0, active[0] - 280):min(len(audio), active[-1] + 1200)]
    # 85 Hz rumble cut + subtle smooth de-harshing at 7.5 kHz
    audio = signal.sosfilt(signal.butter(2, 85, "highpass", fs=SAMPLE_RATE, output="sos"), audio)
    audio = signal.sosfilt(signal.butter(1, 9500, "lowpass", fs=SAMPLE_RATE, output="sos"), audio)
    # 4 ms micro fade-in/out to prevent clicks
    fade = min(len(audio) // 4, round(0.004 * SAMPLE_RATE))
    if fade > 1:
        audio[:fade] *= np.linspace(0.0, 1.0, fade)
        audio[-fade:] *= np.linspace(1.0, 0.0, fade)
    return audio


def synthesize_azure(phrase, locale, voice, region, key):
    document = ET.Element("speak", {"version": "1.0", "xml:lang": locale, "xmlns": "http://www.w3.org/2001/10/synthesis"})
    node = ET.SubElement(document, "voice", {"name": voice})
    ET.SubElement(node, "prosody", {"rate": "-6%"}).text = phrase
    req = urllib.request.Request(
        f"https://{region}.tts.speech.microsoft.com/cognitiveservices/v1",
        data=ET.tostring(document, encoding="utf-8"),
        headers={
            "Ocp-Apim-Subscription-Key": key,
            "Content-Type": "application/ssml+xml",
            "X-Microsoft-OutputFormat": "riff-48khz-16bit-mono-pcm",
            "User-Agent": "SwitchLAN PA Asset Builder",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as response:
        rate, raw = wavfile.read(BytesIO(response.read()))
    if rate != SAMPLE_RATE or raw.ndim != 1:
        raise ValueError("Speech service returned an unexpected audio format")
    return clean_voice_pcm(raw.astype(np.float64) / 32768.0, rate)


async def _edge_fetch(phrase, voice, rate_str, pitch_str="-2Hz"):
    import edge_tts

    comm = edge_tts.Communicate(phrase, voice=voice, rate=rate_str, pitch=pitch_str)
    chunks = bytearray()
    async for chunk in comm.stream():
        if chunk["type"] == "audio":
            chunks.extend(chunk["data"])
    if not chunks:
        raise RuntimeError(f"Edge TTS returned empty audio for {voice}")
    return bytes(chunks)


def synthesize_edge(phrase, voice, rate_str="-8%", pitch_str="-2Hz"):
    mp3_bytes = asyncio.run(_edge_fetch(phrase, voice, rate_str, pitch_str))
    decoded = subprocess.run(
        [
            "ffmpeg", "-nostdin", "-v", "error", "-i", "pipe:0",
            "-af", "aresample=resampler=soxr:precision=28",
            "-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "f32le", "pipe:1",
        ],
        input=mp3_bytes,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    audio = np.frombuffer(decoded, dtype="<f4").astype(np.float64)
    return clean_voice_pcm(audio, SAMPLE_RATE)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--edge", action="store_true", help="Use Microsoft Edge Neural TTS without an Azure key")
    parser.add_argument("--pool-only", action="store_true", help="Only generate the 4 LAN mesh pool voice WAVs and update manifest")
    args = parser.parse_args()

    region = os.environ.get("SPEECH_REGION", "")
    key = os.environ.get("SPEECH_KEY", "")
    use_azure = bool(key and re.fullmatch("[a-z][a-z0-9]*", region) and not args.edge)

    zh = os.environ.get("SPEECH_VOICE_ZH", "zh-CN-XiaoxiaoNeural")
    en = os.environ.get("SPEECH_VOICE_EN", "en-GB-SoniaNeural")
    provider = "Azure Speech" if use_azure else "Microsoft Neural TTS"

    folder = ROOT / "assets" / "audio" / "voices"
    folder.mkdir(parents=True, exist_ok=True)
    index_path = folder / "index.json"
    existing = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    completed = list(existing.get("files", [])) if args.pool_only else []
    pool_completed = []
    timings = dict(existing.get("timings", {})) if args.pool_only else {}

    targets = list(POOL_SCRIPT.items()) if args.pool_only else list(SCRIPT.items()) + list(POOL_SCRIPT.items())

    for name, (chinese, english) in targets:
        if use_azure:
            cn = synthesize_azure(chinese, "zh-CN", zh, region, key)
            us = synthesize_azure(english, "en-GB", en, region, key)
        else:
            cn = synthesize_edge(chinese, zh, "-8%", "-2Hz")
            us = synthesize_edge(english, en, "-7%", "-1Hz")

        gap_frames = round(GAP_SECONDS * SAMPLE_RATE)
        mono = np.concatenate((cn, np.zeros(gap_frames), us))
        track = np.column_stack((mono, mono))
        rendered = master(track, -15.0)
        audible = np.flatnonzero(np.max(np.abs(rendered), axis=1) >= 0.01)
        trim_start = 0
        if audible.size:
            trim_start = max(0, int(audible[0]) - 240)
            rendered = rendered[trim_start:]

        zh_end = max(0.2, (len(cn) - trim_start) / SAMPLE_RATE)
        en_start = max(zh_end + 0.05, (len(cn) + gap_frames - trim_start) / SAMPLE_RATE)
        timings[name] = {"zhEnd": round(zh_end, 3), "enStart": round(en_start, 3), "duration": round(len(rendered) / SAMPLE_RATE, 3)}

        output = folder / (name + ".wav")
        write24(output, rendered)
        row = quality(output, f"{provider} {zh} + {en}", "voice")
        if row[-1] or float(row[7]) > -1 or float(row[9]) > 25:
            output.unlink()
            raise RuntimeError(f"Voice QC failed for {name}: {row}")
        if name in POOL_SCRIPT:
            pool_completed.append(name)
        else:
            completed.append(name)
        print(f"{name}: {row[5]} s, {row[8]} LUFS, {row[7]} dBTP (en @ {en_start:.2f}s)", flush=True)

    manifest = {
        "files": completed,
        "poolFiles": pool_completed,
        "voices": [zh, en],
        "timings": timings,
    }
    temp = folder / "index.json.tmp"
    temp.write_text(json.dumps(manifest, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    temp.replace(index_path)
    print(f"Manifest updated: {len(completed)}/7 core voices + {len(pool_completed)}/4 mesh pool voices.", flush=True)


if __name__ == "__main__":
    main()
