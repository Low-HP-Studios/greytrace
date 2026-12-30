"""Make the sounds of a punch: the swing, the fist on a body, the fist on a wall.

Everything is worked out here from falling sines and shaped noise. No recordings
and no samples, so the files are project-owned.

swing   Cloth and air of a fast arm. It starts with the press and is loudest
        SWING_PEAK (105 ms) later, just before the fist lands at 120 ms. When
        the time until the hit is tuned, start the file so much later or
        earlier, or the swing comes after the hit.
body    A gloved fist into a padded suit: the glove snaps, the padding gives in
        and stops the fist. Dull and tight; the snap is what carries outside.
wall    Four knuckles in a glove on concrete, a hair apart. Dry, and it has no
        low end to speak of: a wall does not give in.

Nothing in them may ring, drip or hiss, and no tone may run up in pitch (what the
owner did not like in earlier sounds). The air of the swing gets a little brighter
as the arm gets faster, but it is wide noise and has no pitch. Two characters are kept: "A", tight and dry, and "B",
heavier and slower. CHARACTER says which one the game gets.

Loudness goes by 100 ms, because these sounds are over by then. A body hit
stands between the tick of a bullet hit (-26.6 by that measure) and a kill
(-19.5), so that a punch that kills is still heard as the chosen kill sound with
a fist under it. The game plays the files at level 1 into the bus of the hits.

Writes (48 kHz, mono, 16-bit FLAC) into <out_dir>:
    swing-<n>.flac  body-<n>.flac  wall-<n>.flac   (n = 1..3)

Usage (venv with numpy, scipy, soundfile):
    python -I scripts/audio/make_melee_sounds.py public/assets/audio/melee [--character B]
"""
from __future__ import annotations

import argparse
import os
import sys
from typing import NamedTuple

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, sosfiltfilt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from make_kill_sounds import PEAK_LIMIT, SR, Take, loudness, seconds, soft_limit  # noqa: E402

CHARACTER = "B"
VARIANTS = 3
SWING_PEAK = 0.105


class Fist(NamedTuple):
    """One character. Levels are those of the layers before the loudness is set, times are seconds."""

    snap: float  # the glove: a hard contact, over in 1 ms
    smack: float  # the same contact, lower and wider
    smack_decay: float
    thump: float  # the weight; it only falls
    thump_hz: tuple[float, float]
    thump_decay: float
    pad: float  # the padding that gives in
    pad_decay: float
    follow: float  # the fist pushes on: a second, softer thump
    follow_at: float
    drive: float
    length: float
    air: tuple[float, float]  # Hz of the swing: at its start and when it is fastest


FISTS = {
    "A": Fist(snap=0.85, smack=0.70, smack_decay=0.0060, thump=0.95, thump_hz=(255, 104), thump_decay=0.020,
              pad=0.26, pad_decay=0.013, follow=0.22, follow_at=0.015, drive=1.7, length=0.17, air=(430, 740)),
    "B": Fist(snap=0.62, smack=0.72, smack_decay=0.0085, thump=1.00, thump_hz=(205, 78), thump_decay=0.032,
              pad=0.36, pad_decay=0.022, follow=0.34, follow_at=0.021, drive=2.0, length=0.23, air=(320, 540)),
}


def moving_band(x: np.ndarray, hz: np.ndarray, width: float) -> np.ndarray:
    """A band filter whose middle moves with the sample. `width` is 1/Q: 1 and more is wide, so nothing whistles."""
    out = np.zeros(len(x))
    low = band = 0.0
    g = np.tan(np.pi * hz / SR)
    for i in range(len(x)):
        high = (x[i] - low - (width + g[i]) * band) / (1 + g[i] * (g[i] + width))
        band += g[i] * high
        out[i] = band
        low += g[i] * band
        band += g[i] * high
        low += g[i] * band
    return out


def swing(take: Take, fist: Fist) -> None:
    """Air pushed aside, and a sleeve that comes along. Its weight is low and its top is off: no hiss."""
    n = len(take.x)
    t = np.arange(n) / SR
    peak = SWING_PEAK + take.rng.uniform(-0.003, 0.002)
    # Slowly in, quickly out: the arm is fastest just before it stops.
    fast = np.where(t < peak, np.clip(t / peak, 0, 1) ** 2.6, np.exp(-(((t - peak) / 0.014) ** 2)))
    start, top = fist.air
    air = moving_band(take.rng.standard_normal(n), take.near(start, 0.06) + (take.near(top, 0.06) - start) * fast, 1.5)
    air = sosfilt(butter(2, 3200, btype="lowpass", fs=SR, output="sos"), air)
    take.x += 0.8 * fast * air / np.std(air)
    # The push of air before the fist, felt more than heard.
    push = sosfilt(butter(2, [110, 260], btype="bandpass", fs=SR, output="sos"), take.rng.standard_normal(n))
    take.x += 0.35 * fast**1.5 * push / np.std(push)
    # The sleeve: a few soft folds, closer together and louder as the arm gets faster.
    for part in (0.20, 0.42, 0.60, 0.75, 0.87, 0.97):
        at = peak * (part + take.rng.uniform(-0.04, 0.02))
        take.noise(at, 420, 2300, (0.10 + 0.55 * part**2) * take.near(1, 0.25), take.near(0.0055, 0.2), 0.0035)


def body(take: Take, fist: Fist) -> None:
    start, end = fist.thump_hz
    take.noise(0.0, 1300, 6500, fist.snap * take.near(1, 0.10), take.near(0.0012, 0.12), 0.0003)
    take.noise(0.0004, 330, 1700, fist.smack, take.near(fist.smack_decay, 0.10), 0.0008)
    take.sweep(0.0006, take.near(start, 0.06), take.near(end, 0.05), 0.011, fist.thump * 0.8, take.near(fist.thump_decay, 0.08), 0.0018)
    # One clean tone would be a drum. A second one that does not fit it and a low grumble make it flesh and padding.
    take.sweep(0.0006, start * 1.5, end * take.near(1.47, 0.04), 0.010, fist.thump * 0.42, fist.thump_decay * 0.75, 0.0018)
    take.noise(0.0006, 85, 290, fist.thump * 0.20, fist.thump_decay * 0.9, 0.003)
    take.noise(0.003, 130, 620, fist.pad, take.near(fist.pad_decay, 0.10), 0.004)
    take.sweep(take.near(fist.follow_at, 0.12), start * 0.62, end * 0.86, 0.010, fist.follow, fist.thump_decay * 0.7, 0.005)
    # The bent peaks give the low thump overtones that a phone can play.
    take.saturate(fist.drive)
    take.room(0.045, 0.022, 1800)


def wall(take: Take, fist: Fist) -> None:
    """Concrete: hard, but through a glove. Four knuckles within 5 ms, a knock without a pitch, a little grit."""
    for i, at in enumerate(np.sort(take.rng.uniform(0, 0.0045, 3)).tolist()):
        take.noise(0.0006 + at, 700, 3600, 0.42 - 0.07 * i, 0.0016, 0.0003)
    take.noise(0.0, 700, 4200, 0.70, take.near(0.0018, 0.1), 0.0003)
    take.shell(0.0003, take.near(390, 0.05), 0.34, 0.0050)
    take.noise(0.0008, 300, 1100, 0.46, take.near(0.0075, 0.1), 0.0012)
    take.sweep(0.0005, take.near(230, 0.05), take.near(138, 0.05), 0.008, 0.26, 0.010, 0.0015)
    for i in range(5):  # dust comes off the wall
        take.crack(take.near(0.022, 0.2) + 0.011 * (i + take.rng.uniform(-0.4, 0.4)), 0.055 - 0.008 * i, 1500, 3400)
    take.saturate(1.4)
    take.room(0.06, 0.020, 2600)


# name: (how it is made, length in seconds or None for the fist's, loudness over 100 ms in LUFS, fade at the end)
SOUNDS = {
    "swing": (swing, 0.140, -29.5, 0.022),
    "body": (body, None, -22.0, 0.060),
    "wall": (wall, 0.130, -24.5, 0.050),
}


def finish(x: np.ndarray, target: float, tail: float) -> np.ndarray:
    x = sosfiltfilt(butter(1, 9000, btype="lowpass", fs=SR, output="sos"), x)
    x = sosfilt(butter(2, 45, btype="highpass", fs=SR, output="sos"), x)
    first, last = seconds(0.0004), seconds(tail)
    x[:first] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, first))
    x[-last:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, last))
    y, gain = x, 1.0
    for _ in range(12):  # the limit takes a little loudness away: give it back
        y = soft_limit(x * gain, PEAK_LIMIT)
        gain *= 10 ** ((target - loudness(y, 0.1)) / 20)
    return y


def make(name: str, variant: int, character: str = CHARACTER) -> np.ndarray:
    build, length, target, tail = SOUNDS[name]
    fist = FISTS[character]
    seed = 7000 + 100 * list(SOUNDS).index(name)
    take = Take(seed + variant, length or fist.length, seed)
    build(take, fist)
    return finish(take.x, target, tail)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out_dir")
    parser.add_argument("--character", choices=sorted(FISTS), default=CHARACTER)
    args = parser.parse_args()
    os.makedirs(args.out_dir, exist_ok=True)
    noise = np.random.default_rng(1)
    for name in SOUNDS:
        for variant in range(1, VARIANTS + 1):
            x = make(name, variant, args.character)
            # Dither, so that the quiet end of a sound does not turn to grit in 16 bits.
            grain = (noise.random(len(x)) - noise.random(len(x))) / 32768 * (x != 0)
            sf.write(os.path.join(args.out_dir, f"{name}-{variant}.flac"), x + grain, SR, format="FLAC", subtype="PCM_16")
            print(f"{name}-{variant}  {len(x) / SR * 1000:3.0f} ms  peak {20 * np.log10(np.max(np.abs(x))):6.1f} dB"
                  f"  loudness over 50 ms {loudness(x, 0.05):6.1f}  100 ms {loudness(x, 0.1):6.1f}  400 ms {loudness(x):6.1f}")


if __name__ == "__main__":
    main()
