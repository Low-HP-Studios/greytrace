"""Synthesize the footsteps of the indoor range: shoes on concrete and on rubber mats.

Everything is generated from noise and sine partials (no recordings), so the
files are project-owned. The helpers are those of make_beach_steps.py.

Writes (48 kHz, mono, Ogg Vorbis) into <out_dir>:
    concrete_<n>.ogg  (n = 1..4)  a rubber sole on ground concrete, with the hall's short answer
    rubber_<n>.ogg    (n = 1..4)  the same shoe on a thick mat: duller, and nearly no answer

Usage (venv with numpy, scipy, soundfile):
    python scripts/audio/make_hall_steps.py public/assets/audio/footsteps/hall
"""
from __future__ import annotations

import argparse
import os

import numpy as np
import soundfile as sf
from scipy.signal import fftconvolve

from make_beach_steps import SR, band, env, finish, grains, lowpass

DURATION = 0.42


def hit(rng: np.random.Generator, n: int, start: int, body_hz: float, hard: float, body: float) -> np.ndarray:
    """One part of the sole meeting the floor: a knock, its body and a short smack of rubber."""
    t = np.maximum(np.arange(n) - start, 0) / SR
    # The body falls a little in pitch, as anything struck does. It is soft: no ringing tone.
    phase = 2 * np.pi * (body_hz * t + body_hz * 0.35 * 0.012 * (1 - np.exp(-t / 0.012)))
    low = np.sin(phase) * env(n, 0.0025, 0.022, start)
    knock = band(rng.standard_normal(n), 220, 1100) * env(n, 0.0015, 0.013, start) * 1.5
    smack = band(rng.standard_normal(n), 1300, 4200) * env(n, 0.0008, 0.007, start) * hard
    return low * body + knock * 1.4 + smack


def answer(rng: np.random.Generator, x: np.ndarray, amount: float) -> np.ndarray:
    """The roof and walls: a few early returns and a short, dark tail."""
    n = int(0.3 * SR)
    room = band(rng.standard_normal(n), 250, 2600) * np.exp(-np.arange(n) / SR / 0.07) * 0.02
    room[: int(0.012 * SR)] = 0.0
    for ms, gain in ((19.0, 0.2), (32.0, 0.26), (47.0, 0.14), (63.0, 0.1)):
        room[int((ms + rng.uniform(-1.5, 1.5)) / 1000 * SR)] += gain
    wet = lowpass(fftconvolve(x, room)[: len(x)], 2600.0)
    return x + wet * amount


def concrete_step(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(DURATION * SR)
    heel = int(rng.uniform(0.001, 0.005) * SR)
    toe = heel + int(rng.uniform(0.07, 0.1) * SR)
    x = hit(rng, n, heel, rng.uniform(105, 125), rng.uniform(1.0, 1.3), 0.3)
    x += hit(rng, n, toe, rng.uniform(140, 165), rng.uniform(0.7, 1.0), 0.2) * rng.uniform(0.45, 0.6)
    # Fine dust under the sole as it rolls off.
    x += grains(rng, n, toe, 0.05, int(rng.integers(30, 55)), 2500, 7500) * 0.22
    return finish(answer(rng, x, 1.0), fade=0.08)


def rubber_step(seed: int) -> np.ndarray:
    rng = np.random.default_rng(seed)
    n = int(DURATION * SR)
    heel = int(rng.uniform(0.001, 0.005) * SR)
    toe = heel + int(rng.uniform(0.075, 0.105) * SR)
    x = hit(rng, n, heel, rng.uniform(95, 110), 0.25, 0.42)
    x += hit(rng, n, toe, rng.uniform(120, 135), 0.2, 0.3) * rng.uniform(0.45, 0.6)
    x = lowpass(x, 1700.0)
    # The mat gives a little and grips: a soft rub.
    x += band(rng.standard_normal(n), 350, 1500) * env(n, 0.012, 0.03, toe) * 0.3
    return finish(answer(rng, x, 0.35), fade=0.08)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out_dir")
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    for i in range(4):
        for name, step, seed in (("concrete", concrete_step, 3100 + i * 19), ("rubber", rubber_step, 4300 + i * 23)):
            sf.write(os.path.join(args.out_dir, f"{name}_{i + 1}.ogg"), step(seed), SR, format="OGG", subtype="VORBIS")
    print("wrote", sorted(os.listdir(args.out_dir)))


if __name__ == "__main__":
    main()
