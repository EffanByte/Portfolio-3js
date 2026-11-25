"""Separate the existing recording into a quiet hum loop and three tink samples.

Run: python scripts/prepare-light-audio.py
Requires NumPy and FFmpeg. The original CC0 MP3 is preserved.
"""

import json
from pathlib import Path
import subprocess

import numpy as np


ROOT = Path(__file__).resolve().parents[1]
DIRECTORY = ROOT / "public" / "audio"
SOURCE = DIRECTORY / "fluorescent-flicker.mp3"
RATE = 44100
OUTPUT_RATE = 22050


def decode(filters):
    result = subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-i", str(SOURCE),
         "-af", filters, "-ac", "1", "-ar", str(RATE), "-f", "f32le", "pipe:1"],
        check=True, capture_output=True,
    )
    return np.frombuffer(result.stdout, dtype="<f4").astype(np.float64)


def write_wav(name, samples):
    if not np.isfinite(samples).all() or np.max(np.abs(samples)) >= 1:
        raise ValueError(f"Invalid or clipping audio: {name}")
    subprocess.run(
        ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-f", "f32le",
         "-ar", str(RATE), "-ac", "1", "-i", "pipe:0", "-ar", str(OUTPUT_RATE),
         "-c:a", "pcm_s16le", str(DIRECTORY / name)],
        input=samples.astype("<f4").tobytes(), check=True, capture_output=True,
    )
    spectrum = np.abs(np.fft.rfft(samples)) ** 2
    frequencies = np.fft.rfftfreq(len(samples), 1 / RATE)
    return {
        "file": name,
        "duration": round(len(samples) / RATE, 5),
        "bytes": (DIRECTORY / name).stat().st_size,
        "rmsDbFS": round(float(20 * np.log10(np.sqrt(np.mean(samples ** 2)) + 1e-12)), 2),
        "peakDbFS": round(float(20 * np.log10(np.max(np.abs(samples)) + 1e-12)), 2),
        "energyBelow500Hz": round(float(spectrum[frequencies < 500].sum() / spectrum.sum()), 5),
        "energyAbove800Hz": round(float(spectrum[frequencies > 800].sum() / spectrum.sum()), 5),
    }


# The metallic attack/ring is above the mains hum. Noise suppression lowers the
# steady broadband bed without replacing the recording's original transients.
tinks = decode("highpass=f=900:p=2,lowpass=f=9500:p=2,afftdn=nr=16:nf=-48")
frame_size = round(RATE * 0.005)
frames = tinks[:len(tinks) // frame_size * frame_size].reshape(-1, frame_size)
energy = np.sqrt(np.mean(frames ** 2, axis=1))
baseline = float(np.quantile(energy, 0.25))
peaks = []
for index in np.argsort(energy)[::-1]:
    if all(abs(int(index) - previous) * frame_size / RATE >= 0.65 for previous in peaks):
        peaks.append(int(index))
    if len(peaks) == 3:
        break
if len(peaks) != 3 or min(energy[peaks]) < baseline * 4:
    raise ValueError("Could not identify three distinct metallic transients.")

report = {"source": SOURCE.name, "sampleRate": OUTPUT_RATE, "hum": None, "tinks": []}
for number, peak in enumerate(sorted(peaks), 1):
    onset = peak
    threshold = max(baseline * 3, energy[peak] * 0.12)
    while onset > 0 and energy[onset - 1] > threshold:
        onset -= 1
    start = max(0, onset * frame_size - round(RATE * 0.002))
    clip = tinks[start:start + round(RATE * 0.32)].copy()
    clip -= np.mean(clip)
    attack, release = round(RATE * 0.002), round(RATE * 0.045)
    clip[:attack] *= np.linspace(0, 1, attack)
    clip[-release:] *= np.linspace(1, 0, release)
    clip *= 0.65 / np.max(np.abs(clip))
    entry = write_wav(f"light-tink-{number}.wav", clip)
    entry["sourceStartSeconds"] = round(start / RATE, 5)
    entry["sourceEndSeconds"] = round((start + len(clip)) / RATE, 5)
    if entry["energyAbove800Hz"] < 0.9:
        raise ValueError("A tink still contains excessive low-frequency hum.")
    report["tinks"].append(entry)

# Select the two-second interval with the least metallic activity, then retain
# its low-frequency electrical hum. A wraparound crossfade avoids a loop click.
window_frames = round(2 * RATE / frame_size)
scores = np.convolve(energy ** 2, np.ones(window_frames) / window_frames, mode="valid")
quiet_start = int(np.argmin(scores)) * frame_size
hum_filtered = decode("highpass=f=40:p=2,lowpass=f=380:p=2,lowpass=f=380:p=2")
hum = hum_filtered[quiet_start:quiet_start + round(2 * RATE)].copy()
hum -= np.mean(hum)
crossfade = round(RATE * 0.1)
blend = np.sin(np.linspace(0, np.pi / 2, crossfade)) ** 2
hum = np.concatenate([hum[crossfade:-crossfade], hum[-crossfade:] * (1 - blend) + hum[:crossfade] * blend])
hum *= min(0.1 / np.sqrt(np.mean(hum ** 2)), 0.8 / np.max(np.abs(hum)))
report["hum"] = write_wav("light-hum.wav", hum)
report["hum"]["sourceStartSeconds"] = round(quiet_start / RATE, 5)
report["hum"]["sourceEndSeconds"] = round((quiet_start + 2 * RATE) / RATE, 5)
report["hum"]["loopBoundaryStep"] = round(float(abs(hum[-1] - hum[0])), 7)
if report["hum"]["energyBelow500Hz"] < 0.98:
    raise ValueError("The hum loop still contains excessive high-frequency transients.")

sources_path = DIRECTORY / "sources.json"
sources = json.loads(sources_path.read_text(encoding="utf-8"))
original = sources[SOURCE.name]
for entry in [report["hum"], *report["tinks"]]:
    is_hum = entry["file"] == "light-hum.wav"
    sources[entry["file"]] = {
        "derivedFrom": SOURCE.name,
        "source": original["source"],
        "author": original["author"],
        "license": original["license"],
        "licenseUrl": original["licenseUrl"],
        "attributionRequired": False,
        "processing": "Quiet interval, 40-380 Hz filtering, 100 ms wraparound crossfade" if is_hum
        else "900-9500 Hz filtering, steady-noise reduction, transient isolation, short attack/release fades",
        "sourceRangeSeconds": [entry["sourceStartSeconds"], entry["sourceEndSeconds"]],
        "preparedWith": "scripts/prepare-light-audio.py",
    }
sources_path.write_text(json.dumps(sources, indent=2) + "\n", encoding="utf-8")
(ROOT / "design" / "light-audio-separation.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
print(json.dumps(report, indent=2))
