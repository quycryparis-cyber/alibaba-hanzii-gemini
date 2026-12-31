#!/usr/bin/env python3
"""
HanCidian v7.0.0 — HSK 3.0 Official-Style Audio Asset Builder
Generates & verifies 10 real MP3 audio files in `assets/audio/`:
  1. hsk3_prelude_music.mp3  (~12s Chinese pentatonic guzheng/piano prelude, 100% royalty-free)
  2. hsk3_chime_part.mp3     (~1.25s clear 2-tone ding-dong section chime)
  3. hsk3_chime_q.mp3        (~0.65s gentle 1-tone question transition chime)
  4. hsk3_intro_hsk1.mp3 .. hsk3_intro_hsk6.mp3 (6 authentic dual-voice announcements:
       Clip 1: zh-CN-XiaoxiaoNeural greeting -> 450ms silence ->
       Clip 2: zh-CN-YunxiNeural greeting    -> 550ms silence ->
       Clip 3: zh-CN-XiaoxiaoNeural structure announcement;
       encoded at 24kHz mono 48kbps MP3)
  5. hsk3_end.mp3            (zh-CN-XiaoxiaoNeural listening-section ending announcement)

Verifies every output MP3:
  - size > 3,000 bytes
  - total bundle size < 1.2 MB (1,200,000 bytes)
  - readable container, valid audio stream, duration > 0 via PyAV (av.open)
"""

from __future__ import annotations

import argparse
import asyncio
import io
import os
import sys
import time
from pathlib import Path
from typing import Dict, List, Tuple

import av
import edge_tts
import numpy as np
from scipy import signal

REPO_ROOT = Path(__file__).resolve().parent.parent
AUDIO_DIR = REPO_ROOT / "assets" / "audio"

VOICE_FEMALE = "zh-CN-XiaoxiaoNeural"
VOICE_MALE = "zh-CN-YunxiNeural"
VOICE_ANNOUNCER = VOICE_FEMALE

SAMPLE_RATE = 44100
TTS_SAMPLE_RATE = 24000
TTS_BIT_RATE = 48000
PAUSE_BETWEEN_GREETINGS_SEC = 0.450
PAUSE_BEFORE_STRUCTURE_SEC = 0.550

# Dual-voice HSK 1..6 official-style intros:
# (filename, greeting_text_spoken_by_F_then_M, structure_announcement_by_F, rate)
INTRO_SPECS: List[Tuple[str, str, str, str]] = [
    (
        "hsk3_intro_hsk1.mp3",
        "大家好！欢迎参加HSK3.0一级考试。",
        "HSK一级听力考试分四部分，共二十题。请大家注意，听力考试现在开始。",
        "-18%",
    ),
    (
        "hsk3_intro_hsk2.mp3",
        "大家好！欢迎参加HSK3.0二级考试。",
        "HSK二级听力考试分四部分，共二十五题。请大家注意，听力考试现在开始。",
        "-18%",
    ),
    (
        "hsk3_intro_hsk3.mp3",
        "大家好！欢迎参加HSK3.0三级考试。",
        "HSK三级听力考试分三部分，共三十题。请大家注意，听力考试现在开始。",
        "-15%",
    ),
    (
        "hsk3_intro_hsk4.mp3",
        "大家好！欢迎参加HSK3.0四级考试。",
        "HSK四级听力考试分三部分，共三十五题。请大家注意，听力考试现在开始。",
        "-8%",
    ),
    (
        "hsk3_intro_hsk5.mp3",
        "大家好！欢迎参加HSK3.0五级考试。",
        "HSK五级听力考试分两部分，共四十题。请大家注意，听力考试现在开始。",
        "+0%",
    ),
    (
        "hsk3_intro_hsk6.mp3",
        "大家好！欢迎参加HSK3.0六级考试。",
        "HSK六级听力考试分三部分，共四十五题。请大家注意，听力考试现在开始。",
        "+0%",
    ),
]

END_SPEC: Tuple[str, str, str] = (
    "hsk3_end.mp3",
    "听力考试现在结束，请继续完成阅读和书写部分。",
    "+0%",
)

# Note frequencies (Hz) in C major pentatonic (C-D-E-G-A)
NOTE_FREQ: Dict[str, float] = {
    "C3": 130.81,
    "D3": 146.83,
    "E3": 164.81,
    "G3": 196.00,
    "A3": 220.00,
    "C4": 261.63,
    "D4": 293.66,
    "E4": 329.63,
    "G4": 392.00,
    "A4": 440.00,
    "C5": 523.25,
    "D5": 587.33,
    "E5": 659.25,
    "G5": 783.99,
    "A5": 880.00,
    "C6": 1046.50,
}


def _synth_guzheng_note(
    freq: float,
    duration: float,
    amp: float = 0.25,
    sr: int = SAMPLE_RATE,
    brightness: float = 1.0,
) -> np.ndarray:
    """Synthesize a warm plucked guzheng / gentle piano note with harmonic decay."""
    n = int(round(duration * sr))
    if n <= 0:
        return np.zeros(0, dtype=np.float64)
    t = np.arange(n, dtype=np.float64) / sr

    # Smooth pluck attack (6 ms) + gentle exponential release
    attack_s = 0.006
    attack = np.minimum(1.0, t / attack_s) ** 1.3
    release_s = min(0.18, duration * 0.25)
    release = np.ones(n, dtype=np.float64)
    rel_n = int(round(release_s * sr))
    if rel_n > 1:
        release[-rel_n:] = 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, rel_n)))

    # Subtle string vibrato that blooms after 0.2s
    vib_depth = 0.0022 * np.clip((t - 0.18) / 0.35, 0.0, 1.0)
    phase_mod = np.cumsum(2.0 * np.pi * freq * (1.0 + vib_depth * np.sin(2.0 * np.pi * 5.2 * t)) / sr)

    harmonics = [
        (1.0, 1.00, 1.6),
        (2.0, 0.42 * brightness, 2.8),
        (3.0, 0.19 * brightness, 4.4),
        (4.0, 0.09 * brightness, 6.2),
        (5.0, 0.04 * brightness, 8.5),
    ]
    out = np.zeros(n, dtype=np.float64)
    for mult, weight, decay_rate in harmonics:
        # Slight unison chorus detuning on fundamental & 2nd harmonic
        env = np.exp(-decay_rate * t)
        wave = np.sin(mult * phase_mod)
        if mult <= 2.0:
            wave = 0.72 * wave + 0.28 * np.sin(mult * 1.0012 * phase_mod + 0.35)
        out += weight * env * wave

    # Very subtle wooden pluck transient
    rng = np.random.default_rng(int(freq * 100) & 0xFFFFFFFF)
    pluck_noise = rng.standard_normal(n) * np.exp(-95.0 * t) * 0.025 * brightness
    sos_bp = signal.butter(2, [min(freq * 1.5, sr * 0.4), min(freq * 5.0, sr * 0.45)], btype="bandpass", fs=sr, output="sos")
    out += signal.sosfilt(sos_bp, pluck_noise)

    return out * attack * release * amp


def _synth_pad_chord(
    freqs: List[float],
    duration: float,
    amp: float = 0.075,
    sr: int = SAMPLE_RATE,
) -> np.ndarray:
    """Warm mellow low-register chord pad under the pentatonic melody."""
    n = int(round(duration * sr))
    t = np.arange(n, dtype=np.float64) / sr
    env = np.minimum(1.0, t / 0.35) * np.minimum(1.0, np.maximum(0.0, (duration - t) / 0.45))
    env = env * np.exp(-0.22 * t)
    out = np.zeros(n, dtype=np.float64)
    for f in freqs:
        out += np.sin(2.0 * np.pi * f * t) * 0.75
        out += np.sin(2.0 * np.pi * (f * 2.0) * t) * 0.20 * np.exp(-0.6 * t)
    return (out / max(1, len(freqs))) * env * amp


def _apply_warm_reverb(audio: np.ndarray, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Simple multi-tap studio reverb for natural acoustic spaciousness."""
    wet = np.zeros_like(audio)
    taps = [
        (0.031, 0.22),
        (0.053, 0.17),
        (0.089, 0.13),
        (0.137, 0.09),
        (0.199, 0.06),
        (0.271, 0.04),
    ]
    for delay_s, gain in taps:
        shift = int(round(delay_s * sr))
        if shift < len(audio):
            wet[shift:] += audio[:-shift] * gain
    sos_lp = signal.butter(2, 3400.0, btype="lowpass", fs=sr, output="sos")
    wet = signal.sosfilt(sos_lp, wet)
    return audio * 0.84 + wet * 0.42


def _add_at(buf: np.ndarray, clip: np.ndarray, start_s: float, sr: int = SAMPLE_RATE) -> None:
    idx = int(round(start_s * sr))
    if idx >= len(buf) or len(clip) == 0:
        return
    end = min(len(buf), idx + len(clip))
    buf[idx:end] += clip[: end - idx]


def synthesize_prelude_music() -> np.ndarray:
    """Synthesize a ~12.2-second serene Chinese pentatonic HSK exam prelude."""
    total_s = 12.2
    buf = np.zeros(int(round(total_s * SAMPLE_RATE)), dtype=np.float64)

    # Gentle harmonic bass pads (C -> Am -> Dm7/G -> C)
    pads = [
        (0.10, 3.20, ["C3", "G3", "C4"], 0.11),
        (3.10, 3.10, ["A3", "E4"], 0.10),
        (6.00, 3.10, ["D3", "A3", "G3"], 0.10),
        (8.80, 3.20, ["C3", "G3", "E4"], 0.11),
    ]
    for start_s, dur_s, chord, amp in pads:
        _add_at(buf, _synth_pad_chord([NOTE_FREQ[c] for c in chord], dur_s, amp), start_s)

    # Opening guzheng ascending pentatonic glissando (0.2s .. 1.3s)
    gliss = ["C4", "D4", "E4", "G4", "A4", "C5", "E5"]
    for i, note in enumerate(gliss):
        _add_at(
            buf,
            _synth_guzheng_note(NOTE_FREQ[note], 1.45, amp=0.14 + i * 0.012, brightness=0.95),
            0.22 + i * 0.14,
        )

    # Serene HSK-style Chinese pentatonic main melody (1.5s .. 10.6s)
    melody: List[Tuple[float, str, float, float]] = [
        # Phrase 1: warm, welcoming, lyrical
        (1.55, "G5", 1.15, 0.28),
        (2.15, "A5", 0.95, 0.25),
        (2.65, "G5", 1.15, 0.26),
        (3.25, "E5", 1.45, 0.27),
        (4.05, "D5", 0.95, 0.24),
        (4.55, "E5", 1.15, 0.25),
        (5.15, "C5", 1.50, 0.26),
        # Subtle inner harmony plucks
        (2.15, "C4", 1.30, 0.13),
        (3.25, "A3", 1.40, 0.14),
        (4.55, "G4", 1.20, 0.13),
        (5.15, "G3", 1.50, 0.13),
        # Phrase 2: graceful resolution
        (6.05, "D5", 1.05, 0.25),
        (6.55, "E5", 1.05, 0.26),
        (7.05, "G5", 1.25, 0.28),
        (7.70, "E5", 1.00, 0.25),
        (8.20, "D5", 1.10, 0.24),
        (8.75, "C5", 1.85, 0.27),
        # Inner accompaniment
        (6.05, "A4", 1.20, 0.12),
        (7.05, "D4", 1.30, 0.13),
        (8.20, "G4", 1.25, 0.13),
        # Closing delicate crystal arpeggio (C5 - E5 - G5 - C6)
        (9.35, "C5", 2.40, 0.20),
        (9.65, "E5", 2.25, 0.20),
        (9.95, "G5", 2.10, 0.21),
        (10.25, "C6", 1.90, 0.22),
    ]
    for start_s, note, dur_s, amp in melody:
        _add_at(buf, _synth_guzheng_note(NOTE_FREQ[note], dur_s, amp=amp, brightness=0.88), start_s)

    # Apply studio reverb and warm low-pass polish
    buf = _apply_warm_reverb(buf)
    sos_polish = signal.butter(2, 6800.0, btype="lowpass", fs=SAMPLE_RATE, output="sos")
    buf = signal.sosfilt(sos_polish, buf)

    # Smooth fade-in (0.35s) and fade-out (1.3s)
    fade_in = int(round(0.35 * SAMPLE_RATE))
    fade_out = int(round(1.30 * SAMPLE_RATE))
    buf[:fade_in] *= np.linspace(0.0, 1.0, fade_in) ** 1.5
    buf[-fade_out:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, fade_out)))

    peak = float(np.max(np.abs(buf)))
    if peak > 1e-6:
        buf = (buf / peak) * 0.78
    return buf


def _synth_bell_tone(freq: float, duration: float, amp: float = 0.45, sr: int = SAMPLE_RATE) -> np.ndarray:
    """Synthesize a pure, crystalline exam broadcast chime tone."""
    n = int(round(duration * sr))
    t = np.arange(n, dtype=np.float64) / sr
    attack = np.minimum(1.0, t / 0.004)
    # Clean harmonic bell partials (fundamental + 2x + 3x + subtle shimmer 4.01x)
    tone = (
        1.00 * np.exp(-3.6 * t) * np.sin(2.0 * np.pi * freq * t)
        + 0.34 * np.exp(-6.5 * t) * np.sin(2.0 * np.pi * (freq * 2.0) * t)
        + 0.12 * np.exp(-10.5 * t) * np.sin(2.0 * np.pi * (freq * 3.0) * t)
        + 0.05 * np.exp(-16.0 * t) * np.sin(2.0 * np.pi * (freq * 4.01) * t)
    )
    rel_n = int(round(0.08 * sr))
    if rel_n > 1 and rel_n < n:
        tone[-rel_n:] *= 0.5 * (1.0 + np.cos(np.linspace(0.0, np.pi, rel_n)))
    return tone * attack * amp


def synthesize_chime_part() -> np.ndarray:
    """~1.25s clear 2-note broadcast ding-dong chime (G5 -> E5) for section transitions."""
    total_s = 1.28
    buf = np.zeros(int(round(total_s * SAMPLE_RATE)), dtype=np.float64)
    _add_at(buf, _synth_bell_tone(NOTE_FREQ["G5"], 0.72, amp=0.52), 0.03)
    _add_at(buf, _synth_bell_tone(NOTE_FREQ["E5"], 0.88, amp=0.56), 0.36)
    buf = _apply_warm_reverb(buf)
    peak = float(np.max(np.abs(buf)))
    if peak > 1e-6:
        buf = (buf / peak) * 0.80
    return buf


def synthesize_chime_question() -> np.ndarray:
    """~0.64s gentle 1-note chime (A5) for question transitions."""
    total_s = 0.64
    buf = np.zeros(int(round(total_s * SAMPLE_RATE)), dtype=np.float64)
    _add_at(buf, _synth_bell_tone(NOTE_FREQ["A5"], 0.58, amp=0.50), 0.02)
    buf = _apply_warm_reverb(buf)
    peak = float(np.max(np.abs(buf)))
    if peak > 1e-6:
        buf = (buf / peak) * 0.74
    return buf


def encode_mono_mp3(samples: np.ndarray, out_path: Path, sr: int = SAMPLE_RATE, bit_rate: int = 96000) -> None:
    """Encode float64 mono audio [-1, 1] into a standard MP3 file using PyAV."""
    out_path.parent.mkdir(parents=True, exist_ok=True)
    pcm = np.clip(samples, -1.0, 1.0)
    pcm_s16 = (pcm * 32767.0).astype(np.int16)

    with av.open(str(out_path), mode="w", format="mp3") as container:
        stream = container.add_stream("libmp3lame", rate=sr)
        stream.cctx.layout = "mono"
        stream.cctx.bit_rate = bit_rate

        chunk_size = 576 * 4 if sr <= 24000 else 1152 * 4
        pts = 0
        for offset in range(0, len(pcm_s16), chunk_size):
            chunk = pcm_s16[offset : offset + chunk_size]
            frame = av.AudioFrame.from_ndarray(chunk.reshape(1, -1), format="s16", layout="mono")
            frame.sample_rate = sr
            frame.pts = pts
            pts += len(chunk)
            for packet in stream.encode(frame):
                container.mux(packet)

        for packet in stream.encode(None):
            container.mux(packet)


def decode_mp3_bytes_to_mono(mp3_bytes: bytes, target_sr: int = TTS_SAMPLE_RATE) -> np.ndarray:
    """Decode MP3 bytes into a normalized 1D float64 mono array at `target_sr` via PyAV."""
    resampler = av.AudioResampler(format="fltp", layout="mono", rate=target_sr)
    chunks: List[np.ndarray] = []
    with av.open(io.BytesIO(mp3_bytes), mode="r") as container:
        for frame in container.decode(audio=0):
            resampled_frames = resampler.resample(frame)
            if not isinstance(resampled_frames, list):
                resampled_frames = [resampled_frames] if resampled_frames is not None else []
            for rf in resampled_frames:
                arr = rf.to_ndarray()
                if arr.ndim > 1:
                    arr = arr[0]
                chunks.append(arr.astype(np.float64, copy=False))
        flushed = resampler.resample(None)
        if not isinstance(flushed, list):
            flushed = [flushed] if flushed is not None else []
        for rf in flushed:
            arr = rf.to_ndarray()
            if arr.ndim > 1:
                arr = arr[0]
            chunks.append(arr.astype(np.float64, copy=False))
    if not chunks:
        raise RuntimeError("Decoded 0 PCM samples from edge_tts MP3 bytes")
    return np.concatenate(chunks)


def trim_edge_silence(samples: np.ndarray, sr: int = TTS_SAMPLE_RATE, threshold: float = 0.0025, pad_sec: float = 0.025) -> np.ndarray:
    """Trim leading/trailing dead silence while retaining a small natural breath margin."""
    if len(samples) == 0:
        return samples
    active = np.flatnonzero(np.abs(samples) > threshold)
    if len(active) == 0:
        return samples
    pad = int(round(pad_sec * sr))
    start = max(0, int(active[0]) - pad)
    end = min(len(samples), int(active[-1]) + 1 + pad)
    return samples[start:end]


def match_clip_loudness(samples: np.ndarray, target_rms: float = 0.145, peak_limit: float = 0.90) -> np.ndarray:
    """Gently balance RMS loudness across Female/Male clips and prevent clipping."""
    if len(samples) == 0:
        return samples
    rms = float(np.sqrt(np.mean(samples * samples)))
    if rms > 1e-6:
        gain = min(2.2, max(0.55, target_rms / rms))
        samples = samples * gain
    peak = float(np.max(np.abs(samples)))
    if peak > peak_limit:
        samples = samples * (peak_limit / peak)
    return samples


async def synth_edge_tts_bytes(text: str, voice: str, rate: str, retries: int = 3) -> bytes:
    """Synthesize a single Mandarin TTS clip into raw MP3 bytes via edge_tts with retry + backoff."""
    last_err: Exception | None = None
    for attempt in range(retries + 1):
        try:
            communicate = edge_tts.Communicate(text=text, voice=voice, rate=rate)
            buf = bytearray()
            async for chunk in communicate.stream():
                if chunk.get("type") == "audio":
                    buf.extend(chunk["data"])
            if len(buf) > 512:
                return bytes(buf)
            raise RuntimeError(f"edge_tts returned too few bytes ({len(buf)} B)")
        except Exception as exc:
            last_err = exc
            if attempt < retries:
                print(
                    f"[WARN] edge_tts failed for voice={voice} (attempt {attempt + 1}/{retries + 1}): {exc}; retrying in 2s..."
                )
                await asyncio.sleep(2.0)
    raise RuntimeError(f"Failed edge_tts ({voice}) after {retries + 1} attempts: {last_err}")


async def generate_dual_voice_intro_mp3(
    filename: str,
    greeting_text: str,
    structure_text: str,
    rate: str,
) -> Path:
    """
    Synthesize authentic HSK 3.0 dual-voice intro MP3 (24kHz mono 48kbps):
      Clip 1: zh-CN-XiaoxiaoNeural (greeting)
      450ms silence
      Clip 2: zh-CN-YunxiNeural (greeting)
      550ms silence
      Clip 3: zh-CN-XiaoxiaoNeural (exam structure announcement)
    """
    out_path = AUDIO_DIR / filename
    clip1_bytes = await synth_edge_tts_bytes(greeting_text, VOICE_FEMALE, rate)
    clip2_bytes = await synth_edge_tts_bytes(greeting_text, VOICE_MALE, rate)
    clip3_bytes = await synth_edge_tts_bytes(structure_text, VOICE_FEMALE, rate)

    clip1 = match_clip_loudness(trim_edge_silence(decode_mp3_bytes_to_mono(clip1_bytes, TTS_SAMPLE_RATE)))
    clip2 = match_clip_loudness(trim_edge_silence(decode_mp3_bytes_to_mono(clip2_bytes, TTS_SAMPLE_RATE)))
    clip3 = match_clip_loudness(trim_edge_silence(decode_mp3_bytes_to_mono(clip3_bytes, TTS_SAMPLE_RATE)))

    silence_450 = np.zeros(int(round(PAUSE_BETWEEN_GREETINGS_SEC * TTS_SAMPLE_RATE)), dtype=np.float64)
    silence_550 = np.zeros(int(round(PAUSE_BEFORE_STRUCTURE_SEC * TTS_SAMPLE_RATE)), dtype=np.float64)
    lead_in = np.zeros(int(round(0.06 * TTS_SAMPLE_RATE)), dtype=np.float64)
    tail_out = np.zeros(int(round(0.12 * TTS_SAMPLE_RATE)), dtype=np.float64)

    combined = np.concatenate([lead_in, clip1, silence_450, clip2, silence_550, clip3, tail_out])
    encode_mono_mp3(combined, out_path, sr=TTS_SAMPLE_RATE, bit_rate=TTS_BIT_RATE)
    if not out_path.exists() or out_path.stat().st_size <= 3000:
        raise RuntimeError(f"Generated dual-voice intro too small: {out_path}")
    return out_path


async def generate_tts_mp3(filename: str, text: str, rate: str, retries: int = 2) -> Path:
    """Generate a real Mandarin announcer MP3 using edge_tts with retry + backoff."""
    out_path = AUDIO_DIR / filename
    raw_bytes = await synth_edge_tts_bytes(text, VOICE_ANNOUNCER, rate, retries=retries)
    pcm = match_clip_loudness(decode_mp3_bytes_to_mono(raw_bytes, TTS_SAMPLE_RATE))
    encode_mono_mp3(pcm, out_path, sr=TTS_SAMPLE_RATE, bit_rate=TTS_BIT_RATE)
    if not out_path.exists() or out_path.stat().st_size <= 3000:
        raise RuntimeError(f"Generated file too small: {out_path.stat().st_size if out_path.exists() else 0} B")
    return out_path


def verify_mp3_file(path: Path) -> Tuple[int, float]:
    """Verify MP3 size > 3,000 B and valid PyAV container + decodable frames + duration > 0."""
    if not path.exists():
        raise FileNotFoundError(f"Missing MP3 file: {path}")
    size_bytes = path.stat().st_size
    if size_bytes <= 3000:
        raise ValueError(f"MP3 file too small ({size_bytes} B <= 3000 B): {path.name}")

    decoded_samples = 0
    sample_rate = 0
    duration_sec = 0.0
    with av.open(str(path), mode="r") as container:
        audio_streams = [s for s in container.streams if s.type == "audio"]
        if not audio_streams:
            raise ValueError(f"No audio stream found in {path.name}")
        stream = audio_streams[0]
        sample_rate = int(stream.cctx.rate or 0)
        if container.duration and container.duration > 0:
            duration_sec = float(container.duration) / 1_000_000.0
        for frame in container.decode(audio=0):
            decoded_samples += frame.samples
    if duration_sec <= 0.0 and sample_rate > 0 and decoded_samples > 0:
        duration_sec = decoded_samples / float(sample_rate)
    if duration_sec <= 0.0 or decoded_samples <= 0:
        raise ValueError(f"Invalid decoded audio in {path.name} (duration={duration_sec}, samples={decoded_samples})")
    return size_bytes, duration_sec


async def main() -> int:
    parser = argparse.ArgumentParser(description="Build & verify HSK 3.0 MP3 audio assets")
    parser.add_argument(
        "--rebuild-all",
        action="store_true",
        help="Force rebuild of prelude, chimes, and end MP3s even if they already exist",
    )
    args = parser.parse_args()

    t0 = time.perf_counter()
    AUDIO_DIR.mkdir(parents=True, exist_ok=True)
    print(f"[build_v5_hsk_audio] Output directory: {AUDIO_DIR}")

    # 1. Ensure musical prelude, broadcast chimes & ending announcement exist
    prelude_path = AUDIO_DIR / "hsk3_prelude_music.mp3"
    chime_part_path = AUDIO_DIR / "hsk3_chime_part.mp3"
    chime_q_path = AUDIO_DIR / "hsk3_chime_q.mp3"
    end_path = AUDIO_DIR / END_SPEC[0]

    print("[1/3] Checking / synthesizing static prelude, chimes & end MP3s...")
    if args.rebuild_all or not (prelude_path.exists() and prelude_path.stat().st_size > 3000):
        encode_mono_mp3(synthesize_prelude_music(), prelude_path, sr=SAMPLE_RATE, bit_rate=64000)
        print("  + hsk3_prelude_music.mp3 (built)")
    if args.rebuild_all or not (chime_part_path.exists() and chime_part_path.stat().st_size > 3000):
        encode_mono_mp3(synthesize_chime_part(), chime_part_path, sr=SAMPLE_RATE, bit_rate=96000)
        print("  + hsk3_chime_part.mp3 (built)")
    if args.rebuild_all or not (chime_q_path.exists() and chime_q_path.stat().st_size > 3000):
        encode_mono_mp3(synthesize_chime_question(), chime_q_path, sr=SAMPLE_RATE, bit_rate=96000)
        print("  + hsk3_chime_q.mp3 (built)")
    if args.rebuild_all or not (end_path.exists() and end_path.stat().st_size > 3000):
        await generate_tts_mp3(*END_SPEC, retries=2)
        print(f"  + {END_SPEC[0]} (built)")

    # 2. Synthesize 6 dual-voice HSK 1..6 intro MP3s (Xiaoxiao -> 450ms -> Yunxi -> 550ms -> Xiaoxiao)
    print(f"[2/3] Synthesizing 6 dual-voice HSK 1-6 intros ({VOICE_FEMALE} + {VOICE_MALE}, 24kHz mono 48kbps)...")
    for filename, greeting_text, structure_text, rate in INTRO_SPECS:
        await generate_dual_voice_intro_mp3(filename, greeting_text, structure_text, rate)
        print(f"  + {filename} ({rate}: F -> 450ms -> M -> 550ms -> F)")

    # 3. Strict verification of all 10 MP3 files
    print("[3/3] Verifying all 10 MP3 files with PyAV...")
    expected_files = [
        "hsk3_prelude_music.mp3",
        "hsk3_chime_part.mp3",
        "hsk3_chime_q.mp3",
        *[f for f, _, _, _ in INTRO_SPECS],
        END_SPEC[0],
    ]
    total_bytes = 0
    for fname in expected_files:
        fpath = AUDIO_DIR / fname
        size_b, dur_s = verify_mp3_file(fpath)
        total_bytes += size_b
        print(f"  [OK] {fname:24s} | {size_b:7d} B ({size_b / 1024:6.1f} KB) | {dur_s:5.2f}s")

    total_mb = total_bytes / (1024 * 1024)
    print(f"[SUMMARY] 10/10 MP3 files verified | Total: {total_bytes:,} B ({total_mb:.3f} MB) | Elapsed: {time.perf_counter() - t0:.2f}s")
    if total_bytes >= 1_200_000:
        raise ValueError(f"Total audio size {total_bytes} B exceeds 1.2 MB limit (1,200,000 B)")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(asyncio.run(main()))
    except Exception as err:
        print(f"[ERROR] {err}", file=sys.stderr)
        raise SystemExit(1)
