"""Synthesize the beach footstep sounds: sand steps and shallow-water splashes.

Everything is generated from noise and sine partials (no recordings), so the
files are project-owned. Each variant gets its own random seed and small
changes in timing, brightness and grain density, so a walk does not sound like
one sample on repeat.

Writes (48 kHz, mono, Ogg Vorbis) into <out_dir>:
    sand_<n>.ogg   (n = 1..4)  heel and toe crunch on dry sand
    water_<n>.ogg  (n = 1..4)  a foot stepping through ankle-deep water

Usage (venv with numpy, scipy, soundfile):
    python -I scripts/audio/make_beach_steps.py public/assets/audio/footsteps/beach
"""
from __future__ import annotations

import argparse
import os

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt

SR = 48000
PEAK = 0.5  # in-file peak; the game levels every step to the same loudness


def band(x: np.ndarray, lo: float, hi: float, order: int = 2) -> np.ndarray:
    sos = butter(order, [lo, hi], btype="bandpass", fs=SR, output="sos")
    return sosfilt(sos, x)


def lowpass(x: np.ndarray, hz: float, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, hz, btype="lowpass", fs=SR, output="sos"), x)


def highpass(x: np.ndarray, hz: float, order: int = 2) -> np.ndarray:
    return sosfilt(butter(order, hz, btype="highpass", fs=SR, output="sos"), x)


def env(n: int, attack: float, decay: float, start: int = 0, total: int | None = None) -> np.ndarray:
    """Attack-decay envelope (seconds) starting at sample `start`."""
    total = total or n
    out = np.zeros(total)
    a = max(1, int(attack * SR))
    t = np.arange(total - start) / SR
    e = np.exp(-np.maximum(t - attack, 0.0) / decay)
    e[:a] *= np.linspace(0.0, 1.0, a)
    out[start:] = e
    return out


def finish(x: np.ndarray, fade: float = 0.03) -> np.ndarray:
    x = highpass(x, 45.0)
    f = int(fade * SR)
    x[-f:] *= np.linspace(1.0, 0.0, f)
    x[:64] *= np.linspace(0.0, 1.0, 64)
    return x / (np.max(np.abs(x)) + 1e-9) * PEAK


def grains(rng: np.random.Generator, n: int, start: int, span: float, count: int,
           lo: float, hi: float) -> np.ndarray:
    """Many tiny clicks (sand grains rubbing) spread over `span` seconds."""
    out = np.zeros(n)
    width = int(0.004 * SR)
    for _ in range(count):
        # Denser near the footfall, thinning out.
        at = start + int(rng.exponential(span / 3.0) * SR)
        if at + width >= n:
            continue
        click = rng.standard_normal(width) * np.hanning(width) * rng.uniform(0.2, 1.0)
        out[at:at + width] += click
    return band(out, lo, hi)


def sand_step(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 0.34
    n = int(dur * SR)
    heel = int(rng.uniform(0.0, 0.006) * SR)
    toe = heel + int(rng.uniform(0.075, 0.11) * SR)
    noise = rng.standard_normal(n)
    # Soft low thump of the heel sinking in (no hard transient: sand is muffled).
    thump = lowpass(noise, 260.0) * env(n, 0.006, 0.035, heel) * 2.6
    # Compression "shff": band noise that swells and fades for each footfall.
    bright = rng.uniform(0.85, 1.15)
    shff_heel = band(noise, 700 * bright, 3800 * bright) * env(n, 0.012, 0.05, heel) * 0.9
    shff_toe = band(rng.standard_normal(n), 900 * bright, 4600 * bright) * env(n, 0.01, 0.04, toe) * 0.6
    # Grain crunch layered over both.
    crunch = grains(rng, n, heel, 0.12, int(rng.integers(160, 240)), 2200 * bright, 9000)
    crunch += grains(rng, n, toe, 0.08, int(rng.integers(90, 150)), 2600 * bright, 10000) * 0.8
    x = thump + shff_heel + shff_toe + crunch * 0.55
    return finish(x)


def water_step(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    dur = 0.5
    n = int(dur * SR)
    t = np.arange(n) / SR
    noise = rng.standard_normal(n)
    # Slosh: the foot pushing water, a band of noise whose centre glides down.
    slosh = np.zeros(n)
    for lo, hi, g in ((260, 900, 1.0), (600, 1900, 0.7), (1500, 4200, 0.35)):
        slosh += band(noise, lo * rng.uniform(0.9, 1.1), hi * rng.uniform(0.9, 1.1)) * g
    slosh_env = env(n, rng.uniform(0.018, 0.03), rng.uniform(0.07, 0.1))
    x = slosh * slosh_env * 1.2
    # Low body of the plunge.
    x += lowpass(rng.standard_normal(n), 220.0) * env(n, 0.01, 0.06) * 2.0
    # Droplets falling back: short upward-gliding sine blips (bubble resonances).
    for _ in range(int(rng.integers(7, 12))):
        at = rng.uniform(0.04, 0.34)
        f0 = rng.uniform(900, 2600)
        length = rng.uniform(0.012, 0.03)
        idx = (t >= at) & (t < at + length)
        tt = t[idx] - at
        freq = f0 * (1.0 + 2.2 * tt / length)
        phase = 2 * np.pi * np.cumsum(freq) / SR
        blip = np.sin(phase) * np.exp(-tt / (length * 0.35)) * rng.uniform(0.15, 0.45)
        x[idx] += blip
    # A little spray hiss.
    x += band(rng.standard_normal(n), 3500, 11000) * env(n, 0.03, 0.08, int(0.02 * SR)) * 0.25
    return finish(x, fade=0.06)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out_dir")
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    for i in range(4):
        sf.write(os.path.join(args.out_dir, f"sand_{i + 1}.ogg"), sand_step(1100 + i * 17),
                 SR, format="OGG", subtype="VORBIS")
        sf.write(os.path.join(args.out_dir, f"water_{i + 1}.ogg"), water_step(2200 + i * 31),
                 SR, format="OGG", subtype="VORBIS")
    print("wrote", sorted(os.listdir(args.out_dir)))


if __name__ == "__main__":
    main()
