"""Make the sounds of Rigger, the Strake knife: blade, cut, wall, shackle, glove and lights.

Everything is worked out here from falling sines and shaped noise. No recordings
and no samples, so the files are project-owned. The knife is only a look over the
punch, so its sounds stand where the punch sounds stand (make_melee_sounds.py): the
same moments, the same loudness rule (over 100 ms), level 1 into the bus of the hits.

slash    A flat blade through air: shorter and higher than the sleeve of a punch, but
         with a low push under it, so it is not thin. Loudest just before the
         landing at 120 ms, like the swing.
stab     The same blade straight ahead: lower, later and shorter.
cut      The edge slits a padded suit: a bite, 20 ms of cloth that parts, and a
         short dull body. No second knock, because on a kill Squash plays with it.
pierce   The blunt tip goes in and the boards stop it: a deeper body and one push more.
wall     Steel on concrete, stopped by the hand: a click, a short scrape or both,
         with a dull end.
draw     The knife turns twice round the shackle's pin and the grip lands in the
         glove: see DRAW_TICKS and DRAW_LANDS, the motion has to meet them.
away     One tick and the cloth of a pocket.
spin     One light turn, its tick near the end. catch: the grip in the glove.
bar, flash   The light: ticks without a pitch. bar-1 to bar-3 are the three bars,
         not takes. In the frame of a hit the cut covers them, so they are for the
         inspect and the draw, not for every hit.

The metal is that of the plates of the Strake guns (make_collection_sounds.py): the
same uneven tones, damped sooner. Nothing may ring, whistle, drip or hiss.

Writes (48 kHz, mono, 16-bit FLAC) into <out_dir>:
    slash-1..3  stab-1..2  cut-1..3  pierce-1..2  wall-1..3  draw  away
    spin-1..3  catch-1..2  bar-1..3  flash

Usage (venv with numpy, scipy, soundfile):
    python -I scripts/audio/make_rigger_sounds.py public/assets/audio/melee/rigger
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np
import soundfile as sf
from scipy.signal import butter, sosfilt, sosfiltfilt

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from make_kill_sounds import PEAK_LIMIT, SR, Take, loudness, seconds, soft_limit  # noqa: E402

# Seconds into draw.flac: the two ticks of the shackle, and the grip in the glove.
DRAW_TICKS = (0.120, 0.262)
DRAW_LANDS = 0.385
# Where the tick of a turn is, as a share of the file.
SPIN_TICK = 0.62
# Another number makes other takes.
SEED = 8000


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


def band(take: Take, low: float, high: float) -> np.ndarray:
    x = sosfilt(butter(2, [low, high], btype="bandpass", fs=SR, output="sos"), take.rng.standard_normal(len(take.x) + 480))[480:]
    return x / np.std(x)


def tick(take: Take, at: float, hz: float, level: float, decay: float = 0.0065) -> None:
    """The shackle on its pin, or a board: small thick steel that is held. Its tones do not fit each other."""
    for ratio, share in ((0.53, 0.55), (1.0, 1.0), (1.63, 0.5), (2.76, 0.3)):
        take.ring(at, hz * take.near(ratio, 0.02), level * share, decay / ratio**0.5, 0.0004, 0.02)
    take.noise(at, 2300, 7000, level * 0.55, 0.0008, 0.0002)


def grip(take: Take, at: float, level: float) -> None:
    """The grip lands in a glove: leather gives, the hand behind it stops it, the boards answer."""
    take.noise(at, 900, 4600, 0.66 * level, 0.0018, 0.0004)
    take.noise(at + 0.0006, 320, 1500, 0.62 * level, take.near(0.0075, 0.1), 0.0012)
    take.sweep(at + 0.0008, take.near(210, 0.05), take.near(118, 0.05), 0.010, 0.42 * level, 0.015, 0.002)
    tick(take, at + 0.0015, take.near(690, 0.04), 0.16 * level, 0.0050)
    # The fingers close a moment later.
    take.noise(at + take.near(0.024, 0.1), 260, 1300, 0.20 * level, 0.009, 0.004)


def air(take: Take, peak: float, rise: float, fall: float, hz: tuple[float, float], edge: float, push: float, level: float = 1.0) -> None:
    """Air parted by a flat blade: loudest at `peak`, in over it and out within some `fall`."""
    t = np.arange(len(take.x)) / SR
    fast = np.where(t < peak, np.clip(t / peak, 0, 1) ** rise, np.exp(-(((t - peak) / fall) ** 2)))
    start, top = (take.near(f, 0.05) for f in hz)
    body = moving_band(take.rng.standard_normal(len(t)), start + (top - start) * fast, 1.35)
    body = sosfilt(butter(2, 4600, btype="lowpass", fs=SR, output="sos"), body)
    take.x += level * 0.8 * fast * body / np.std(body)
    # The edge, only while it is fastest; and the push of air that is felt more than heard.
    take.x += level * edge * fast**3 * band(take, 2300, 4800)
    take.x += level * push * fast**1.4 * band(take, 120, 300)


def slash(take: Take, step: int) -> None:
    peak = 0.106 + take.rng.uniform(-0.003, 0.002)
    air(take, peak, 4.4, 0.0090, (560, 1450), 0.30, 0.42)
    # The sleeve comes along, and the shackle knocks once as the wrist turns.
    for part in (0.55, 0.78, 0.94):
        take.noise(peak * (part + take.rng.uniform(-0.04, 0.02)), 420, 2000, 0.36 * part**2, 0.005, 0.0035)
    tick(take, take.near(0.030, 0.2), take.near(980, 0.05), 0.055)


def stab(take: Take, step: int) -> None:
    peak = 0.108 + take.rng.uniform(-0.002, 0.002)
    air(take, peak, 5.6, 0.0085, (380, 860), 0.14, 0.60)
    for part in (0.45, 0.70, 0.88, 0.97):
        take.noise(peak * (part + take.rng.uniform(-0.03, 0.02)), 380, 1800, 0.55 * part**2, 0.006, 0.0035)


def slit(take: Take, at: float, span: float, count: int, level: float) -> None:
    """Cloth that parts along an edge: threads, close together and even, each a little duller than the one before."""
    for i in range(count):
        part = (i + take.rng.uniform(0, 1)) / count
        middle = 3900 * (1 - 0.55 * part) * take.near(1, 0.22)
        take.noise(at + span * part, middle * 0.6, middle * 1.5, level * take.rng.uniform(0.55, 1) * (1 - part) ** 0.8, take.rng.uniform(0.0006, 0.0014), 0.0002)


def cut(take: Take, step: int) -> None:
    take.noise(0.0, 1500, 7000, 0.95, take.near(0.0011, 0.12), 0.0002)
    slit(take, 0.0008, take.near(0.021, 0.1), 24, 0.80)
    tick(take, 0.0004, take.near(1050, 0.05), 0.16, 0.0035)
    take.noise(0.0008, 330, 1500, 0.52, take.near(0.0075, 0.1), 0.0010)
    take.sweep(0.0010, take.near(215, 0.05), take.near(98, 0.05), 0.010, 0.58, take.near(0.018, 0.08), 0.002)
    take.sweep(0.0010, 320, take.near(144, 0.04), 0.010, 0.30, 0.014, 0.002)
    take.noise(0.003, 130, 620, 0.26, take.near(0.015, 0.1), 0.004)
    take.saturate(1.4)
    take.room(0.045, 0.020, 2000)


def pierce(take: Take, step: int) -> None:
    take.noise(0.0, 1200, 6500, 0.95, take.near(0.0013, 0.12), 0.0003)
    slit(take, 0.0008, take.near(0.013, 0.1), 13, 0.75)
    take.noise(0.0006, 300, 1500, 0.70, take.near(0.0085, 0.1), 0.0010)
    take.sweep(0.0008, take.near(205, 0.05), take.near(80, 0.05), 0.011, 0.86, take.near(0.029, 0.06), 0.002)
    take.sweep(0.0008, 305, take.near(109, 0.04), 0.010, 0.42, 0.023, 0.002)
    take.noise(0.002, 110, 560, 0.36, take.near(0.022, 0.1), 0.004)
    # The boards reach the suit and stop the blade.
    stop = take.near(0.017, 0.1)
    take.noise(stop, 300, 1800, 0.55, 0.0060, 0.0012)
    tick(take, stop, take.near(640, 0.04), 0.24, 0.0045)
    take.sweep(stop, 150, 72, 0.010, 0.36, 0.022, 0.004)
    take.saturate(2.0)
    take.room(0.045, 0.022, 1800)


def wall(take: Take, step: int) -> None:
    """1: a click. 2: a scrape. 3: a click that slides off. Behind each of them the same dull knock."""
    click, scrape = ((1.0, 0.0), (0.55, 1.0), (0.85, 0.55))[step - 1]
    take.noise(0.0, 1500, 7500, 1.0 * click, 0.0011, 0.0002)
    tick(take, 0.0002, take.near(1310, 0.04), 0.62 * click, 0.0052)
    # A thin blade answers higher than a board. Three tones, gone in 10 ms.
    for hz, share in ((2870, 0.30), (4130, 0.24), (5690, 0.14)):
        take.ring(0.0002, take.near(hz, 0.02), share * click, 0.0030, 0.0003)
    take.shell(0.0003, take.near(430, 0.05), 0.26, 0.0050)
    take.noise(0.0008, 300, 1150, 0.50, take.near(0.0080, 0.1), 0.0012)
    take.sweep(0.0005, take.near(225, 0.05), take.near(128, 0.05), 0.008, 0.24, 0.011, 0.0015)
    if scrape:
        # The edge jumps from grain to grain, more slowly as it comes to a stop.
        at, gap = 0.003, 0.0011
        while at < 0.052:
            part = at / 0.052
            take.crack(at, scrape * 0.60 * (1 - part) ** 0.9 * take.rng.uniform(0.5, 1), 1500 - 500 * part, 4200 - 1900 * part)
            at += gap * take.rng.uniform(0.6, 1.4)
            gap *= 1.035
    for i in range(4):
        take.crack(take.near(0.026, 0.2) + 0.012 * (i + take.rng.uniform(-0.4, 0.4)), 0.05 - 0.009 * i, 1400, 3200)
    take.saturate(1.5)
    take.room(0.06, 0.020, 2400)


def turn(take: Take, middle: float, half: float, level: float) -> None:
    """The knife goes round once: a soft breath as the blade passes, with a low side to it."""
    t = np.arange(len(take.x)) / SR
    shape = np.exp(-(((t - middle) / half) ** 2)) * np.clip(t / 0.012, 0, 1)
    take.x += level * shape * (band(take, 330, 1500) + 0.5 * band(take, 130, 330))


def draw(take: Take, step: int) -> None:
    # Out of the cloth, then two turns, the second one faster.
    take.noise(0.004, 300, 1700, 0.11, 0.020, 0.012)
    for middle, half, level in ((0.090, 0.034, 0.042), (0.232, 0.030, 0.056), (0.345, 0.022, 0.060)):
        turn(take, middle, half, level)
    for at, hz, level in ((DRAW_TICKS[0], 1010, 0.30), (DRAW_TICKS[1], 1060, 0.34)):
        tick(take, at, hz, level)
        # The pin settles behind the bow.
        tick(take, at + take.near(0.013, 0.1), hz * 0.81, level * 0.30, 0.0045)
    grip(take, DRAW_LANDS, 1.0)
    take.saturate(1.2)
    take.room(0.05, 0.022, 2200)


def away(take: Take, step: int) -> None:
    tick(take, 0.012, 930, 0.30, 0.0055)
    take.noise(0.030, 300, 1600, 0.26, 0.020, 0.014)
    take.noise(0.074, 220, 1000, 0.36, 0.011, 0.004)
    take.sweep(0.074, 190, 108, 0.010, 0.34, 0.015, 0.003)
    take.room(0.05, 0.020, 1900)


def spin(take: Take, step: int) -> None:
    length = len(take.x) / SR
    turn(take, length * 0.50, length * 0.20, 0.085)
    hz = (990, 1050, 940)[step - 1]
    tick(take, length * SPIN_TICK, hz, 0.40, 0.0055)
    tick(take, length * SPIN_TICK + take.near(0.012, 0.1), hz * 0.81, 0.12, 0.0045)
    take.room(0.04, 0.018, 2200)


def catch(take: Take, step: int) -> None:
    grip(take, 0.0, 1.0)
    take.saturate(1.2)
    take.room(0.05, 0.022, 2200)


def spark(take: Take, at: float, hz: float, level: float) -> None:
    """A lamp that comes on: two or three soft contacts within 9 ms. Wide enough to have no pitch."""
    for i, (late, share) in enumerate(((0.0, 1.0), (0.0042, 0.5), (0.0088, 0.25))):
        take.noise(at + late * take.near(1, 0.1), hz * 0.55, hz * 1.6, level * share, 0.0017, 0.0005)
    take.noise(at, 260, 900, level * 0.35, 0.005, 0.0015)


def bar(take: Take, step: int) -> None:
    spark(take, 0.0, (1500, 1800, 2150)[step - 1], 0.6)


def flash(take: Take, step: int) -> None:
    # The bars run from the hand to the tip, 40 ms apart, then the slot opens up and goes out.
    for i, hz in enumerate((1500, 1800, 2150)):
        spark(take, 0.040 * i, hz, 0.42)
    spark(take, 0.120, 1700, 0.6)
    take.noise(0.120, 280, 1300, 0.28, 0.030, 0.006)


# name: (how it is made, seconds of each file, loudness over 100 ms in LUFS, fade at the end)
SOUNDS = {
    "slash": (slash, (0.136,) * 3, -29.0, 0.018),
    "stab": (stab, (0.134,) * 2, -28.5, 0.016),
    "cut": (cut, (0.180,) * 3, -22.5, 0.055),
    "pierce": (pierce, (0.230,) * 2, -21.0, 0.060),
    "wall": (wall, (0.140,) * 3, -24.5, 0.050),
    "draw": (draw, (0.520,), -29.0, 0.050),
    "away": (away, (0.170,), -33.0, 0.045),
    "spin": (spin, (0.170, 0.150, 0.190), -35.5, 0.030),
    "catch": (catch, (0.130,) * 2, -29.5, 0.045),
    "bar": (bar, (0.045,) * 3, -42.0, 0.015),
    "flash": (flash, (0.260,), -39.0, 0.080),
}


def make(name: str, step: int) -> np.ndarray:
    build, lengths, target, tail = SOUNDS[name]
    seed = SEED + 100 * list(SOUNDS).index(name)
    # The three bars are steps of one sound: only their color differs.
    take = Take(seed + (0 if name == "bar" else step), lengths[step - 1], seed)
    build(take, step)
    return finish(take.x, target, tail)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out_dir")
    out_dir = parser.parse_args().out_dir
    os.makedirs(out_dir, exist_ok=True)
    noise = np.random.default_rng(1)
    for name, (_, lengths, _, _) in SOUNDS.items():
        for step in range(1, len(lengths) + 1):
            x = make(name, step)
            file = f"{name}-{step}" if len(lengths) > 1 else name
            # Dither, so that the quiet end of a sound does not turn to grit in 16 bits.
            grain = (noise.random(len(x)) - noise.random(len(x))) / 32768 * (x != 0)
            sf.write(os.path.join(out_dir, f"{file}.flac"), x + grain, SR, format="FLAC", subtype="PCM_16")
            print(f"{file:9} {len(x) / SR * 1000:3.0f} ms  peak {20 * np.log10(np.max(np.abs(x))):6.1f} dB"
                  f"  loudness over 50 ms {loudness(x, 0.05):6.1f}  100 ms {loudness(x, 0.1):6.1f}  400 ms {loudness(x):6.1f}")


if __name__ == "__main__":
    main()
