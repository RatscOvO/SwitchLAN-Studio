"""Render, space-enhance and QC the SwitchLAN PA instruments. Requires NumPy, SciPy and FFmpeg."""
from pathlib import Path
from fractions import Fraction
import argparse
import csv
import json
import re
import subprocess

import numpy as np
from scipy import signal
from scipy.io import wavfile

ROOT = Path(__file__).resolve().parents[1]
SAMPLE_RATE = 48_000

# Default score (Airport & Minimal base arrangement)
SCORE = {
    "startup": (2.04, [(60, 0, .76), (64, .12, .68), (71, .25, .66), (74, .39, .66)]),
    "disconnect": (1.54, [(62, 0, .74), (55, .34, .78)]),
    "hud-enter": (1.87, [(55, 0, .58), (60, .10, .63), (67, .20, .68), (76, .32, .63)]),
    "checkup-pass": (1.68, [(55, 0, .69), (62, 0, .52), (69, .27, .80), (74, .29, .57)]),
    "scan-start": (1.06, [(67, 0, .92)]),
    "scan-done": (1.81, [(60, 0, .78), (62, .16, .72), (67, .32, .78), (72, .48, .77)]),
    "device-join": (1.24, [(67, 0, .77), (72, .20, .74)]),
    "device-leave": (1.07, [(64, 0, .48), (60, .22, .47)]),
    "stranger-alert": (1.45, [(69, 0, .76), (64, .34, .77)]),
    "wol-sent": (1.60, [(55, 0, .74), (62, .16, .77), (69, .32, .76)]),
    "game-found": (1.49, [(64, 0, .72), (69, .15, .78), (76, .33, .76)]),
    "radar-start": (1.00, [(65, 0, .87), (72, .03, .28)]),
    "radar-spike": (1.38, [(59, 0, .80), (59, .34, .65)]),
    "smb-session-in": (1.37, [(65, 0, .80), (72, .24, .80)]),
    "admin-write-ok": (1.76, [(55, 0, .80), (60, .025, .74), (64, .06, .63), (69, .11, .48)]),
    "action-error": (1.16, [(59, 0, .79), (58, .245, .66)]),
    "copy-qr": (.27, [(81, 0, .72)]),
    "ui-tap": (.19, [(64, 0, .57)]),
    "ui-toggle": (.29, [(67, 0, .61), (71, .07, .42)]),
}

# Authentic High-Speed Rail / Shinkansen station chime motifs (bright C/G/E major & clear intervals)
HSR_SCORE = {
    "startup": (2.85, [(72, 0.00, .76), (76, 0.22, .78), (79, 0.44, .80), (84, 0.67, .86)]),
    "disconnect": (2.10, [(76, 0.00, .74), (71, 0.28, .72), (67, 0.56, .78)]),
    "hud-enter": (2.55, [(67, 0.00, .66), (72, 0.16, .72), (76, 0.32, .76), (84, 0.50, .82)]),
    "checkup-pass": (2.35, [(67, 0.00, .72), (71, 0.14, .70), (74, 0.28, .76), (79, 0.44, .84)]),
    "scan-start": (1.55, [(76, 0.00, .84), (79, 0.17, .66)]),
    "scan-done": (2.70, [(79, 0.00, .78), (76, 0.20, .74), (72, 0.40, .76), (79, 0.62, .84)]),
    "device-join": (1.85, [(76, 0.00, .76), (81, 0.21, .80)]),
    "device-leave": (1.65, [(79, 0.00, .64), (74, 0.23, .60)]),
    "stranger-alert": (2.25, [(71, 0.00, .78), (78, 0.25, .82), (71, 0.52, .76)]),
    "wol-sent": (2.25, [(67, 0.00, .72), (74, 0.19, .76), (79, 0.39, .82)]),
    "game-found": (2.50, [(76, 0.00, .74), (80, 0.17, .76), (83, 0.34, .80), (88, 0.52, .84)]),
    "radar-start": (1.60, [(74, 0.00, .80), (81, 0.16, .64)]),
    "radar-spike": (2.05, [(69, 0.00, .80), (64, 0.26, .76), (69, 0.52, .74)]),
    "smb-session-in": (1.95, [(74, 0.00, .76), (79, 0.22, .80)]),
    "admin-write-ok": (2.30, [(67, 0.00, .72), (72, 0.11, .74), (76, 0.23, .76), (79, 0.36, .78)]),
    "action-error": (1.70, [(71, 0.00, .78), (68, 0.24, .72)]),
    "copy-qr": (.28, [(86, 0.00, .72)]),
    "ui-tap": (.20, [(76, 0.00, .58)]),
    "ui-toggle": (.29, [(76, 0.00, .62), (81, 0.075, .48)]),
}

INSTRUMENT = {
    "airport": (0, [1, 3.99, 9.67, 12.58, 16.91], [1, .146, .078, .035, .026], [1, .29, .13, .067, .048], .37, .34),
    "hsr": (0, [1, 2.002, 2.758, 4.01, 5.404, 8.93], [1, .34, .21, .11, .062, .028], [1, .64, .48, .28, .17, .08], .68, .24),
    "minimal": (-1, [1, 3.84, 9.42, 11.03, 15.6], [1, .18, .062, .031, .015], [1, .32, .16, .075, .043], .215, .12),
}

# Realistic architectural acoustic profiles:
# (duration_s, wet_mix, hi_cutoff_hz, decay_rate_hi, decay_rate_lo, early_reflections[(sec, gain, pan)])
SPACE = {
    "airport": (
        2.45, 0.44, 4800, 6.2, 3.4,
        [
            (.022, .26, -.48), (.038, .22, .54), (.057, .19, -.62), (.079, .17, .60),
            (.106, .15, -.42), (.138, .13, .46), (.174, .11, -.58), (.214, .09, .52),
        ],
    ),
    "hsr": (
        1.95, 0.40, 6600, 7.2, 4.2,
        [
            (.015, .28, -.42), (.029, .24, .48), (.046, .20, -.56), (.066, .18, .54),
            (.091, .15, -.38), (.121, .12, .45), (.158, .09, -.50),
        ],
    ),
    "minimal": (
        0.72, 0.14, 3900, 9.5, 6.2,
        [(.009, .22, -.24), (.019, .14, .28), (.034, .09, -.22), (.051, .06, .24)],
    ),
}

RECORDINGS = {
    "airport": (
        "Vibraphone.sustain.mf.C4B4.aif",
        "University of Iowa EMS：真实颤音琴录音、逐音校调与国际航站楼大厅卷积",
        [.34, 25.18, 56.50, 81.00, 98.97, 128.22, 161.64, 183.04, 210.72, 236.66, 264.97, 293.40],
    ),
    "minimal": (
        "Marimba.yarn.mf.C4B4.aif",
        "University of Iowa EMS：真实马林巴纱槌录音、逐音校调与温暖木质短室卷积",
        [.52, 4.10, 8.04, 11.79, 15.84, 19.50, 22.88, 26.84, 30.44, 34.24, 37.51, 40.88],
    ),
}
HSR_SOURCE = "复合钢片琴与管钟物理建模、车站标志和声与高铁候车大厅卷积"
MODAL_SOURCE = "原创物理模态合成、统一和声与本包大厅卷积"


def hz(midi):
    return 440.0 * 2.0 ** ((midi - 69.0) / 12.0)


def recorded_notes(path, points):
    """Cut the attacks and verify the chromatic order against the fundamental."""
    notes = {}
    for midi, point in enumerate(points, start=60):
        left = max(0, point - .23)
        decoded = subprocess.run(
            ["ffmpeg", "-nostdin", "-v", "error", "-ss", str(left), "-i", str(path),
             "-t", "3.1", "-af", "aresample=resampler=soxr:precision=28", "-ar", str(SAMPLE_RATE),
             "-ac", "2", "-f", "f32le", "pipe:1"],
            stdout=subprocess.PIPE, check=True,
        ).stdout
        stereo = np.frombuffer(decoded, dtype="<f4").reshape(-1, 2).astype(np.float64)
        width = 120
        early = stereo[:(int(.43 * SAMPLE_RATE) // width) * width]
        rms = np.sqrt(np.mean(early.reshape(-1, width, 2) ** 2, axis=(1, 2)))
        threshold = max(np.median(rms[:18]) * 2.6, rms.max() * .11)
        hits = np.flatnonzero(rms >= threshold)
        if not hits.size:
            raise ValueError(f"No strike for MIDI {midi} near {point} s in {path.name}")
        onset = max(0, int(hits[0]) * width - round(.0015 * SAMPLE_RATE))
        clip = stereo[onset:onset + round(2.55 * SAMPLE_RATE)].copy()
        segment = clip[round(.03 * SAMPLE_RATE):round(.40 * SAMPLE_RATE)]
        fft_size = 65536
        spectrum = np.log(np.maximum(np.sum(np.abs(np.fft.rfft(
            np.hanning(len(segment))[:, None] * segment, fft_size, axis=0
        )) ** 2, axis=1), 1e-20))
        nominal = hz(midi)
        lower = round(nominal * .83 * fft_size / SAMPLE_RATE)
        upper = round(nominal * 1.20 * fft_size / SAMPLE_RATE)
        peak = lower + np.argmax(spectrum[lower:upper])
        p, q, r = spectrum[peak - 1:peak + 2]
        measured = (peak + .5 * (p - r) / (p - 2 * q + r)) * SAMPLE_RATE / fft_size
        if abs(1200 * np.log2(measured / nominal)) > 35:
            raise ValueError(f"Unexpected recorded fundamental for MIDI {midi}: {measured:.2f} Hz")
        clip = signal.sosfilt(signal.butter(2, 78, "highpass", fs=SAMPLE_RATE, output="sos"), clip, axis=0)
        onset_ramp = round(.0012 * SAMPLE_RATE)
        clip[:onset_ramp] *= np.sin(np.linspace(0, np.pi / 2, onset_ramp))[:, None] ** 2
        amplitude = np.sqrt(np.mean(clip[:round(.16 * SAMPLE_RATE)] ** 2))
        notes[midi] = (clip / max(amplitude, 1e-6), measured)
        print(f"{path.name}  MIDI {midi}  {left + onset / SAMPLE_RATE:.3f} s  {measured:.2f} Hz", flush=True)
    return notes


def recorded_strike(bank, note, time, pressure, pack, micro):
    pitch = note + INSTRUMENT[pack][0]
    nearest = min(bank, key=lambda original: abs(pitch - original))
    clip, measured = bank[nearest]
    ratio = Fraction(float(measured / hz(pitch))).limit_denominator(1000)
    shifted = signal.resample_poly(clip, ratio.numerator, ratio.denominator, axis=0, window=("kaiser", 10))
    count = min(len(time), len(shifted))
    result = np.zeros((len(time), 2))
    decay = .069 if micro else .82 if pack == "airport" else .55
    envelope = np.exp(-time[:count] / decay)
    stereo = shifted[:count]
    mid = np.mean(stereo, axis=1, keepdims=True)
    width = .76 if pack == "airport" else .40
    result[:count] = (mid + (stereo - mid) * width) * envelope[:, None] * pressure
    return result


def impulse(pack):
    """Synthesize a multi-band architectural hall IR with realistic early reflections and air absorption."""
    duration, _, cutoff, hi_decay, lo_decay, reflections = SPACE[pack]
    n = round(duration * SAMPLE_RATE)
    t = np.arange(n) / SAMPLE_RATE
    rng = np.random.default_rng(9103 + list(SPACE).index(pack) * 137)
    # Decorrelated binaural diffuse noise bed with gentle shared center core
    raw = rng.normal(size=(n, 3))
    diffuse = raw[:, :1] * .38 + raw[:, 1:] * .82

    hi = signal.sosfilt(signal.butter(2, cutoff, "lowpass", fs=SAMPLE_RATE, output="sos"), diffuse, axis=0)
    mid = signal.sosfilt(signal.butter(2, [220, cutoff * .52], "bandpass", fs=SAMPLE_RATE, output="sos"), diffuse, axis=0)
    low = signal.sosfilt(signal.butter(2, [95, 580], "bandpass", fs=SAMPLE_RATE, output="sos"), diffuse, axis=0)

    # Air absorbs high frequencies faster than mids/lows in large concourses
    late = (
        hi * np.exp(-hi_decay * t[:, None] / duration) * .55
        + mid * np.exp(-((hi_decay + lo_decay) * .5) * t[:, None] / duration) * .85
        + low * np.exp(-lo_decay * t[:, None] / duration) * .42
    )
    # Smooth pre-delay bloom into diffuse tail
    predelay = .028 if pack == "airport" else .018 if pack == "hsr" else .010
    late *= np.clip((t - predelay) / .055, 0.0, 1.0)[:, None]
    # Gentle tail fade so convolution never terminates abruptly
    tail_fade = round(min(duration * .18, .28) * SAMPLE_RATE)
    late[-tail_fade:] *= (np.cos(np.linspace(0, np.pi / 2, tail_fade)) ** 2)[:, None]
    late *= .44 / max(1e-9, np.linalg.norm(late[:, 0]))

    # Architectural early reflections (vaulted glass roof, stone concourse floor, concourse pillars)
    ir = late.copy()
    for idx, (offset, energy, pan) in enumerate(reflections):
        start = round(offset * SAMPLE_RATE)
        width = 25 + (idx % 3) * 8
        if start + width >= n:
            continue
        pulse = signal.windows.hann(width)
        pulse /= pulse.sum()
        # Slightly brighten early reflections for HSR metal canopy, soften for Airport concourse
        if pack == "airport":
            pulse = np.convolve(pulse, [.25, .5, .25], mode="same")
        ir[start:start + width] += pulse[:, None] * energy * np.array([1.0 - pan, 1.0 + pan]) * .55
    # Clean DC / sub-rumble below 80 Hz
    ir = signal.sosfilt(signal.butter(2, 80, "highpass", fs=SAMPLE_RATE, output="sos"), ir, axis=0)
    return ir


def strike_hsr(note, t, pressure, micro, seed_index=0):
    """Layered Celesta + Tubular Chime + soft EP body with realistic mallet contact transient."""
    f0 = hz(note)
    base_decay = (.14 if micro else .82) * (523.25 / f0) ** .22
    rng = np.random.default_rng(4200 + note * 17 + seed_index)

    # Layer 1: Bright stereo Celesta / Steel Bell partials with subtle +/-0.6 cent organic shimmer
    ratios = [1.0, 2.0018, 2.756, 3.998, 5.404, 8.93]
    levels = [1.0, .36, .20, .10, .055, .022]
    decays = [1.0, .68, .44, .28, .17, .09]

    stereo = np.zeros((len(t), 2))
    for ch, detune in enumerate((0.99965, 1.00035)):
        tone = np.zeros_like(t)
        for k, (ratio, amp, dec) in enumerate(zip(ratios, levels, decays)):
            f = f0 * ratio * detune
            if f > SAMPLE_RATE * .43:
                continue
            attack = (.0022 + .0010 * (1 - pressure)) / (1 + k * .32)
            env = (-np.expm1(-t / attack)) ** 1.35 * np.exp(-t / (base_decay * dec))
            # Gentle bell beating / tremolo on upper modes
            wobble = (0.012 if k == 0 else 0.018 * (k + 1)) * np.sin(2 * np.pi * (3.1 + ch * .35) * t) * np.exp(-1.1 * t)
            tone += pressure * amp * env * np.sin(2 * np.pi * f * t + wobble + .31 * k + ch * .14)

        # Layer 2: Warm electric-piano / resonant resonator body for authentic railway PA richness
        if not micro:
            body_env = (-np.expm1(-t / .006)) * np.exp(-t / (base_decay * 1.15))
            body = .26 * pressure * body_env * (
                np.sin(2 * np.pi * f0 * detune * t)
                + .22 * np.sin(2 * np.pi * (f0 * 2.0) * detune * t + .2) * np.exp(-t / (base_decay * .45))
            )
            tone += body

        # Layer 3: Band-limited felt/mallet strike transient (real physical impact)
        burst_len = min(len(t), round(.024 * SAMPLE_RATE))
        noise = rng.normal(size=burst_len)
        bp_low = min(max(1200.0, f0 * 2.2), 4500.0)
        bp_high = min(bp_low * 2.2, 9500.0)
        click = signal.sosfilt(signal.butter(2, [bp_low, bp_high], "bandpass", fs=SAMPLE_RATE, output="sos"), noise)
        click_t = t[:burst_len]
        click_env = (-np.expm1(-click_t / .0007)) * np.exp(-click_t / .0038)
        tone[:burst_len] += (.14 if micro else .11) * pressure * click * click_env
        stereo[:, ch] = tone

    return stereo


def strike(note, t, pressure, pack, micro):
    shift, ratios, levels, decays, speed, damping = INSTRUMENT[pack]
    f0 = 440 * 2 ** ((note + shift - 69) / 12)
    tone = np.zeros_like(t)
    base_decay = speed * (440 / f0) ** .23 * (.24 if micro else 1)
    for k, (ratio, amp, decay) in enumerate(zip(ratios, levels, decays)):
        f = f0 * ratio
        if f > SAMPLE_RATE * .43:
            continue
        attack = (.0042 + .0015 * (1 - pressure)) / (1 + k * .36)
        envelope = (-np.expm1(-t / attack)) ** 1.45 * np.exp(-t / (base_decay * decay))
        phase = 2 * np.pi * f * t + .024 * (k + 1) * np.sin(2 * np.pi * 4.1 * t) * np.exp(-damping * t)
        tone += pressure * amp * envelope * np.sin(phase + .27 * k)
    contact = .032 * pressure * np.sin(2 * np.pi * (f0 * 6.71) * t) * (-np.expm1(-t / .0015)) * np.exp(-t / .006)
    return tone + contact


def render(pack, name, duration, notes, ir, recorded=None):
    micro = name in {"copy-qr", "ui-tap", "ui-toggle"}
    frames = round(duration * SAMPLE_RATE)
    dry = np.zeros((frames, 2))
    for index, (note, offset, pressure) in enumerate(notes):
        start = round(offset * SAMPLE_RATE)
        t = np.arange(frames - start) / SAMPLE_RATE
        if recorded is not None:
            part = recorded_strike(recorded, note, t, pressure, pack, micro)
        elif pack == "hsr":
            part = strike_hsr(note, t, pressure, micro, seed_index=index)
        else:
            part = strike(note, t, pressure, pack, micro)[:, None]
        pan = (index % 3 - 1) * .12
        dry[start:] += part * np.sqrt([.5 - pan, .5 + pan])
    wet_level = SPACE[pack][1] * (.18 if micro else 1.0)
    wet = np.column_stack([
        signal.fftconvolve(dry[:, chan] * .7 + dry[:, 1 - chan] * .3, ir[:, chan])[:frames]
        for chan in (0, 1)
    ])
    audio = signal.sosfilt(signal.butter(2, 55, "highpass", fs=SAMPLE_RATE, output="sos"), dry + wet * wet_level, axis=0)
    fade = min(frames // 3, round((.045 if micro else .24) * SAMPLE_RATE))
    audio[-fade:] *= (np.cos(np.linspace(0, np.pi / 2, fade)) ** 2)[:, None]
    return audio


def trim_leading_silence(audio, max_onset_ms=10.0):
    """Ensure audible attack (-40 dBFS) arrives promptly without clipping transients."""
    first = np.flatnonzero(np.max(np.abs(audio), axis=1) >= 10 ** (-40 / 20))
    if not first.size:
        return audio
    if first[0] / SAMPLE_RATE * 1e3 <= max_onset_ms:
        return audio
    cut = max(0, int(first[0]) - round(0.002 * SAMPLE_RATE))
    trimmed = audio[cut:].copy()
    ramp = min(len(trimmed) // 4, round(0.0015 * SAMPLE_RATE))
    if ramp > 1:
        trimmed[:ramp] *= np.linspace(0.0, 1.0, ramp)[:, None]
    return trimmed


def enhance_existing_airport(path, ir, base_duration):
    """Idempotently expand real Iowa vibraphone strikes into a realistic 2.45s terminal concourse."""
    rate, values = wavfile.read(path)
    divisor = 2 ** (8 * values.dtype.itemsize - 1)
    dry = values.astype(np.float64) / divisor
    if dry.ndim == 1:
        dry = np.column_stack([dry, dry])
    if rate != SAMPLE_RATE:
        dry = signal.resample_poly(dry, SAMPLE_RATE, rate, axis=0)

    # Already expanded once: preserve single-pass hall acoustics and only verify prompt onset.
    if len(dry) / SAMPLE_RATE >= base_duration + 0.35:
        return trim_leading_silence(dry, max_onset_ms=14.0)

    ext_frames = min(round(3.05 * SAMPLE_RATE), len(dry) + round(0.75 * SAMPLE_RATE))
    padded = np.zeros((ext_frames, 2))
    padded[:len(dry)] = dry
    seam = min(len(dry) // 5, round(0.12 * SAMPLE_RATE))
    padded[len(dry) - seam:len(dry)] *= (np.cos(np.linspace(0, np.pi / 2, seam)) ** 2)[:, None]

    wet = np.column_stack([
        signal.fftconvolve(padded[:, ch] * .68 + padded[:, 1 - ch] * .32, ir[:, ch])[:ext_frames]
        for ch in (0, 1)
    ])
    mid = np.mean(wet, axis=1, keepdims=True)
    wet_wide = mid + (wet - mid) * 1.18
    audio = padded * 0.90 + wet_wide * 0.42
    audio = signal.sosfilt(signal.butter(2, 50, "highpass", fs=SAMPLE_RATE, output="sos"), audio, axis=0)
    fade = round(0.28 * SAMPLE_RATE)
    audio[-fade:] *= (np.cos(np.linspace(0, np.pi / 2, fade)) ** 2)[:, None]
    return trim_leading_silence(audio, max_onset_ms=14.0)


def measure(audio):
    inputs = np.ascontiguousarray(audio, dtype="<f4")
    if len(inputs) < 19_200:
        inputs = np.pad(inputs, ((0, 19_200 - len(inputs)), (0, 0)))
    result = subprocess.run(
        ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "info", "-f", "f32le", "-ar", "48000",
         "-ac", str(inputs.shape[1]), "-i", "pipe:0", "-af", "loudnorm=I=-14:TP=-1:LRA=7:print_format=json",
         "-f", "null", "-"],
        input=inputs.tobytes(), capture_output=True, check=True,
    )
    return json.loads(re.findall(rb"\{\s*\"input_i\".*?\}", result.stderr, re.S)[-1])


def write24(path, audio):
    import wave
    values = np.rint(np.clip(audio, -1.0, 1.0) * 8_388_607).astype("<i4").reshape(-1)
    pcm = values.view(np.uint8).reshape(-1, 4)[:, :3].copy()
    with wave.open(str(path), "wb") as out:
        out.setnchannels(audio.shape[1])
        out.setsampwidth(3)
        out.setframerate(SAMPLE_RATE)
        out.writeframes(pcm.tobytes())


def db(peak):
    return 20 * np.log10(max(peak, 1e-12))


def master(audio, target):
    initial = float(measure(audio)["input_i"])
    gain = 10 ** ((target - initial) / 20)
    up = signal.resample_poly(audio, 4, 1, axis=0)
    ceiling = .857
    for _ in range(4):
        values = up * gain
        magnitude = np.abs(values)
        knee = .69
        eased = knee + (ceiling - knee) * np.tanh((magnitude - knee) / (ceiling - knee))
        shaped = np.where(magnitude > knee, np.copysign(eased, values), values)
        mastered = signal.resample_poly(shaped, 1, 4, axis=0)[:len(audio)]
        oversampled_peak = np.max(np.abs(signal.resample_poly(mastered, 4, 1, axis=0)))
        if oversampled_peak > .878:
            mastered *= .878 / oversampled_peak
        measured = measure(mastered)
        delta = target - float(measured["input_i"])
        if abs(delta) <= .18:
            break
        gain *= 10 ** (delta / 20)
    return mastered


def quality(path, source, group, target=None):
    rate, values = wavfile.read(path)
    divisor = 2 ** (8 * values.dtype.itemsize - 1)
    audio = values.astype(np.float64) / divisor
    if audio.ndim == 1:
        audio = audio[:, None]
    peak = np.max(np.abs(audio))
    first = np.flatnonzero(np.max(np.abs(audio), axis=1) >= 10 ** (-40 / 20))
    onset = (first[0] / rate * 1e3) if first.size else None
    measured = measure(audio if rate == SAMPLE_RATE else signal.resample_poly(audio, SAMPLE_RATE, rate, axis=0))
    duration = len(audio) / rate
    lufs, true_peak = float(measured["input_i"]), float(measured["input_tp"])
    clipped = np.count_nonzero(np.abs(audio) >= .999)
    if group in {"main", "micro"}:
        assert onset is not None and onset <= 20 and peak <= 10 ** (-1 / 20) and not clipped and true_peak <= -1, (path, onset, db(peak), true_peak)
        assert duration <= .35 if group == "micro" else 1 <= duration <= 3.4, (path, duration)
        assert abs(lufs - target) <= 1, (path, lufs, target)
    return [path.relative_to(ROOT).as_posix(), source, group, rate, audio.shape[1], f"{duration:.3f}",
            f"{db(peak):.2f}", f"{true_peak:.2f}", f"{lufs:.2f}", f"{onset:.2f}" if onset is not None else "", clipped]


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--qc-only", action="store_true")
    parser.add_argument("--upgrade-packs", action="store_true",
                        help="Upgrade all 3 hall IRs, re-render HSR with layered station bells, and expand Airport concourse tails")
    parser.add_argument("--recordings", type=Path, help="Directory containing the original Iowa AIFF files")
    args = parser.parse_args()
    provenance_path = ROOT / "assets" / "audio" / "sources.json"
    sources = json.loads(provenance_path.read_text(encoding="utf-8")) if provenance_path.exists() else {}
    recorded = {}
    if not args.qc_only and not args.upgrade_packs:
        if sources and not args.recordings:
            parser.error("Pass --recordings with the source AIFFs to rerender this release, --upgrade-packs to upgrade IRs/HSR, or --qc-only to remeasure")
        if args.recordings:
            for pack, (filename, description, points) in RECORDINGS.items():
                path = args.recordings / filename
                if not path.is_file():
                    parser.error(f"Missing recorded source: {path}")
                recorded[pack] = recorded_notes(path, points)
                sources[pack] = {"filename": filename, "description": description}

    rows = []
    for pack in INSTRUMENT:
        output = ROOT / "assets" / "audio" / pack
        output.mkdir(parents=True, exist_ok=True)
        ir = impulse(pack)
        if pack == "hsr":
            source = HSR_SOURCE
        else:
            source = sources.get(pack, {}).get("description", MODAL_SOURCE)
        if not args.qc_only:
            write24(output / "room-ir.wav", ir)
        ir_label = (
            "2.45s 国际航站楼大穹顶多反射卷积 IR" if pack == "airport"
            else "1.95s 高铁候车大厅金属弧顶卷积 IR" if pack == "hsr"
            else "0.72s 温暖木质室内短反射卷积 IR"
        )
        rows.append(quality(output / "room-ir.wav", ir_label, "IR"))
        pack_score = HSR_SCORE if pack == "hsr" else SCORE
        for name, (duration, notes) in pack_score.items():
            path = output / (name + ".wav")
            group = "micro" if name in {"copy-qr", "ui-tap", "ui-toggle"} else "main"
            target = -14 if group == "main" else -22
            if args.upgrade_packs:
                if pack == "hsr":
                    write24(path, trim_leading_silence(master(render(pack, name, duration, notes, ir, None), target)))
                elif pack == "airport" and group == "main":
                    write24(path, trim_leading_silence(master(enhance_existing_airport(path, ir, duration), target)))
            elif not args.qc_only:
                write24(path, master(render(pack, name, duration, notes, ir, recorded.get(pack)), target))
            rows.append(quality(path, source, group, target))
        print(f"{pack}: {len(pack_score)} sounds + IR passed", flush=True)

    if recorded:
        provenance_path.write_text(json.dumps(sources, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    for voice in sorted((ROOT / "assets" / "audio" / "voices").glob("*.wav")):
        rows.append(quality(voice, "Microsoft Neural TTS (XiaoxiaoNeural + AriaNeural) 双语母带", "voice"))
    with (ROOT / "docs" / "PA-Audio-QC.csv").open("w", encoding="utf-8-sig", newline="") as report:
        writer = csv.writer(report)
        writer.writerow(["文件", "来源或制作", "分类", "Hz", "声道", "时长（秒）", "峰值 dBFS", "真峰值 dBTP", "LUFS", "起音阈值 −40 dBFS（毫秒）", "削波样本"])
        writer.writerows(rows)
    print(f"QC report updated: {len(rows)} assets verified.", flush=True)


if __name__ == "__main__":
    main()
