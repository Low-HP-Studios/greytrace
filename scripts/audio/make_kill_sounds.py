"""Make the kill sounds: Mallet, Glass, Steel, String, Drop, Pop and Squash.

Everything is worked out here from sines, one plucked-string loop and a little
noise. No recordings and no samples, so the files are project-owned.

Every sound is built in the same layers: a soft low thump that is felt more
than heard, a tuned body that says which sound it is, a breath of air on top
and a very short room. The second note of the body comes 20 to 60 ms after the
first, a fifth or an octave higher: the lift is what makes it feel like a
reward. A head kill is the same sound with one more note on top. The thump
lies on a note of the same chord.

Squash belongs to a gun collection (Strake) and is not tuned. A kill is a
tomato: the skin gives, the inside is crushed, a few drops land. A head kill is
something else, a helmet that breaks: the hard shell is struck, cracks run
through it, it gives way and a few pieces land.

All seven are set to the same loudness, and stay under the same peak. The game
plays the files as they are (level 1 into the kill bus, src/game/audio/kill-sounds.ts).

Writes (48 kHz, mono, 16-bit FLAC) into <out_dir>:
    <sound>_<n>.flac       (n = 1..3)  a kill
    <sound>_head_<n>.flac  (n = 1..2)  a kill with a head shot

Usage (venv with numpy, scipy, soundfile):
    python -I scripts/audio/make_kill_sounds.py public/assets/audio/kills
"""
from __future__ import annotations

import argparse
import os
from typing import Callable

import numpy as np
import soundfile as sf
from scipy.signal import butter, lfilter, sosfilt, sosfiltfilt

SR = 48000
BODY_VARIANTS = 3
HEAD_VARIANTS = 2
# Loudness over 400 ms (K-weighted as in ITU-R BS.1770). The gun sets stand
# between -16 and -24.5 by the same measure, the hit sound at -32.
LOUDNESS = -25.0
# A head kill is a little more, not a jump.
HEAD_MORE = 1.0
PEAK_LIMIT = 10 ** (-8.5 / 20)


def seconds(t: float) -> int:
    return int(round(t * SR))


def note(semitones: float, base: float = 440.0) -> float:
    """Hz, counted in half tones from A4."""
    return base * 2 ** (semitones / 12)


class Take:
    """One take of a sound: its samples and the small differences of this take."""

    def __init__(self, seed: int, length: float, room_seed: int) -> None:
        self.rng = np.random.default_rng(seed)
        self.room_seed = room_seed
        self.x = np.zeros(seconds(length))

    def near(self, value: float, share: float) -> float:
        return value * self.rng.uniform(1 - share, 1 + share)

    def add(self, y: np.ndarray, at: float) -> None:
        start = seconds(at)
        end = min(len(self.x), start + len(y))
        self.x[start:end] += y[: end - start]

    def ring(self, at: float, hz: float, level: float, decay: float, attack: float = 0.002, glide: float = 0.0) -> None:
        """A sine that swells smoothly for `attack` and dies with time constant `decay` (s).

        `glide` starts it higher by that share and lets it settle within some 10 ms, as a struck thing does.
        """
        n = min(len(self.x) - seconds(at), seconds(attack + decay * 9))
        t = np.arange(n) / SR
        way = hz * t + hz * glide * 0.008 * (1 - np.exp(-t / 0.008))
        self.add(level * swell(t, attack) * np.exp(-t / decay) * np.sin(2 * np.pi * way), at)

    def sweep(self, at: float, start_hz: float, end_hz: float, bend: float, level: float, decay: float, attack: float = 0.003) -> None:
        """A sine going from one pitch to another with time constant `bend` (s)."""
        n = min(len(self.x) - seconds(at), seconds(attack + decay * 9))
        t = np.arange(n) / SR
        hz = end_hz * (start_hz / end_hz) ** np.exp(-t / bend)
        self.add(level * swell(t, attack) * np.exp(-t / decay) * np.sin(2 * np.pi * np.cumsum(hz) / SR), at)

    def noise(self, at: float, low: float, high: float, level: float, decay: float, attack: float = 0.001) -> None:
        n = seconds(attack + decay * 9)
        t = np.arange(n) / SR
        band = sosfilt(butter(2, [low, high], btype="bandpass", fs=SR, output="sos"), self.rng.standard_normal(n + 480))[480:]
        self.add(level * swell(t, attack) * np.exp(-t / decay) * band / (np.std(band) + 1e-9), at)

    def thump(self, level: float, hz: float, decay: float = 0.045) -> None:
        self.sweep(0.0, hz * 2.3, hz, 0.012, level, decay, 0.004)

    def pluck(self, at: float, hz: float, level: float, decay: float, bright: float) -> None:
        """A string: a burst of noise going round in a loop that loses its top at every turn."""
        n = len(self.x) - seconds(at)
        period = SR / hz - 0.5  # the filter below holds it back by half a sample
        whole = int(period)
        part = period - whole
        # Struck near the bridge, with the top of the noise off.
        first = self.rng.uniform(-1, 1, whole + 2)
        first = lfilter([bright], [1, bright - 1], np.concatenate([first, first]))[len(first):]
        first -= first.mean()
        first -= 0.75 * np.roll(first, max(1, whole // 7))
        keep = np.exp(-1 / (decay * hz))
        y = np.zeros(n)
        size = len(first)
        y[:size] = first
        for i in range(size, n):
            late = lambda d: (1 - part) * y[i - d] + part * y[i - d - 1] if i - d - 1 >= 0 else 0.0
            y[i] += keep * 0.5 * (late(whole) + late(whole + 1))
        t = np.arange(n) / SR
        self.add(level * swell(t, 0.0015) * y / (np.max(np.abs(y)) + 1e-9), at)

    def squelch(self, at: float, way: list[tuple[float, float]], sharp: float, level: float, decay: float, attack: float = 0.004, rough: float = 0.6) -> None:
        """Wet flesh giving way: noise through one narrow filter that wanders along `way` (seconds, Hz).

        `rough` (0 to 1) breaks the noise up into small slips, some 90 a second, as wet things do not slide evenly.
        """
        n = min(len(self.x) - seconds(at), seconds(decay * 7))
        t = np.arange(n) / SR
        hz = np.exp(np.interp(t, [p[0] for p in way], [np.log(p[1]) for p in way]))
        noise = self.rng.standard_normal(n)
        slips = sosfiltfilt(butter(2, 90, btype="lowpass", fs=SR, output="sos"), self.rng.standard_normal(n))
        slips = np.clip(slips / (np.std(slips) + 1e-9) * 0.6 + 0.5, 0, 1.8)
        noise *= 1 - rough + rough * slips
        band = np.zeros(n)
        low = mid = 0.0
        for i, turn in enumerate(2 * np.sin(np.pi * hz / SR)):
            low += turn * mid
            mid += turn * (noise[i] - low - mid / sharp)
            band[i] = mid
        loud = np.sqrt(np.mean(band[: seconds(0.05)] ** 2)) + 1e-9
        self.add(level * swell(t, attack) * np.exp(-t / decay) * band / loud, at)

    def bubbles(self, at: float, span: float, count: int, low: float, high: float, level: float) -> None:
        """Small bubbles that burst one after the other, most of them early: each a short tone running up."""
        for i in range(count):
            when = at + span * ((i + self.rng.uniform(0, 1)) / count) ** 1.6
            hz = np.exp(self.rng.uniform(np.log(low), np.log(high)))
            loud = level * self.rng.uniform(0.45, 1) * (1 - 0.6 * (when - at) / span)
            self.sweep(when, hz, hz * self.rng.uniform(1.35, 1.9), 0.010, loud, self.rng.uniform(0.005, 0.011), 0.0015)

    def shell(self, at: float, hz: float, level: float, decay: float) -> None:
        """A hard hollow shell, struck. Its tones do not fit each other and die at once, the high ones first: a knock, not a bell."""
        for ratio, share in ((1.0, 1.0), (1.73, 0.75), (2.61, 0.55), (3.94, 0.34), (5.6, 0.20)):
            self.ring(at, hz * self.near(ratio, 0.03), level * share, decay / ratio**0.75, 0.0008, 0.03)

    def crack(self, at: float, level: float) -> None:
        """One small crack: far too short to have a pitch, but each a little higher or lower."""
        middle = np.exp(self.rng.uniform(np.log(1500), np.log(4600)))
        self.noise(at, middle * 0.6, middle * 1.6, level, self.rng.uniform(0.0007, 0.0018), 0.0002)

    def piece(self, at: float, hz: float, level: float) -> None:
        """A broken-off piece lands, jumps and lands again, each time sooner and fainter."""
        gap = self.rng.uniform(0.036, 0.052)
        for _ in range(3):
            self.crack(at, level * 0.5)
            self.shell(at, hz * self.rng.uniform(0.94, 1.06), level, 0.0085)
            at += gap
            gap *= 0.62
            level *= 0.48

    def drops(self, at: float, span: float, count: int, level: float) -> None:
        """What flew off lands: a tick of something wet, each a little fainter."""
        for i in range(count):
            when = at + span * (i + self.rng.uniform(0.1, 0.9)) / count
            loud = level * self.rng.uniform(0.6, 1) * (1 - 0.55 * i / count)
            hz = self.rng.uniform(850, 1900)
            self.sweep(when, hz, hz * 1.5, 0.006, loud, 0.006, 0.001)
            self.noise(when, 1800, 5200, loud * 0.30, 0.0035)

    def saturate(self, drive: float) -> None:
        """Bends the peaks over softly; also gives the low thump overtones that a small speaker can play."""
        self.x = np.tanh(self.x * drive) / drive

    def room(self, level: float, length: float = 0.05, top: float = 3200.0) -> None:
        """A very short, dark room, so that the sound stands somewhere. All takes of a sound share it."""
        n = seconds(length * 2.2)
        t = np.arange(n) / SR
        tail = np.random.default_rng(self.room_seed).standard_normal(n) * np.exp(-t / (length * 0.45)) * swell(t, 0.006)
        tail = sosfilt(butter(2, [260, top], btype="bandpass", fs=SR, output="sos"), tail)
        tail /= np.sqrt(np.sum(tail**2))
        wet = np.convolve(self.x, tail)[: len(self.x)]
        self.x = self.x + level * np.roll(wet, seconds(0.004))


def swell(t: np.ndarray, attack: float) -> np.ndarray:
    return np.where(t < attack, 0.5 - 0.5 * np.cos(np.pi * np.minimum(t / attack, 1)), 1.0)


# ---- The sounds. `take.near` makes the takes differ a little. ----

def mallet(take: Take, head: bool) -> None:
    """A soft mallet on a wooden bar: two notes, a fifth apart."""
    def bar(at: float, hz: float, level: float) -> None:
        take.ring(at, hz, level, take.near(0.085, 0.08), 0.0022, 0.012)
        take.ring(at, hz * 1.003, level * 0.35, 0.11, 0.004)
        take.ring(at, hz * 3.97, level * take.near(0.29, 0.2), 0.032, 0.0012)
        take.ring(at, hz * 9.3, level * take.near(0.045, 0.3), 0.009, 0.0008)
        take.noise(at, 350, 1500, level * take.near(0.10, 0.2), 0.0045)
    take.thump(0.75, note(-31))
    bar(0.0, note(-2), 0.55)
    bar(take.near(0.030, 0.08), note(5), 0.75)
    if head:
        bar(take.near(0.066, 0.05), note(10), 0.72)
    take.noise(0.001, 4500, 9000, 0.02, 0.010)
    take.saturate(0.9)
    take.room(0.20)


def glass(take: Take, head: bool) -> None:
    """A finger-sized glass bowl, touched rather than struck."""
    def bowl(at: float, hz: float, level: float) -> None:
        beat = take.near(5.0, 0.2)
        take.ring(at, hz, level, take.near(0.105, 0.06), 0.003)
        take.ring(at, hz + beat, level * 0.45, 0.12, 0.005)
        take.ring(at, hz * 2.02, level * take.near(0.24, 0.15), 0.060, 0.002)
        take.ring(at, hz * 2.74, level * take.near(0.17, 0.15), 0.042, 0.0015)
        take.ring(at, hz * 5.2, level * take.near(0.022, 0.3), 0.010, 0.001)
    take.thump(0.5, note(-31), 0.035)
    bowl(0.0, note(5), 0.60)
    bowl(take.near(0.024, 0.1), note(12), 0.75)
    if head:
        bowl(take.near(0.062, 0.05), note(17), 0.55)
    take.noise(0.0, 5200, 10500, 0.028, 0.016, 0.002)
    take.saturate(0.7)
    take.room(0.24, 0.06, 4200)


def steel(take: Take, head: bool) -> None:
    """A short iron bar, struck once and stopped by the hand."""
    parts = ((1.0, 0.60, 0.11), (1.498, 0.34, 0.10), (2.003, 0.46, 0.095), (2.99, 0.46, 0.08), (4.21, 0.32, 0.055), (6.35, 0.10, 0.02))
    def bar(at: float, hz: float, level: float) -> None:
        for ratio, share, decay in parts:
            loud = level * share * (1 if ratio == 1 else take.near(1, 0.18))
            take.ring(at, hz * ratio, loud, take.near(decay, 0.06), 0.0014, 0.004)
            # Each tone is two that lie side by side: it shimmers.
            take.ring(at, hz * ratio * 1.0055, loud * 0.4, decay * 1.1, 0.002)
        take.noise(at, 900, 3000, level * 0.11, 0.0055)
    take.thump(0.72, note(-31), 0.05)
    bar(0.0, note(-7), 0.66)
    if head:
        bar(take.near(0.052, 0.05), note(5), 0.50)
    take.noise(0.0, 4200, 8500, 0.026, 0.008)
    take.saturate(1.25)
    take.room(0.22, 0.055, 3000)


def string(take: Take, head: bool) -> None:
    """Three low strings hit at once and damped: a chunk, not a chord that hangs on."""
    take.thump(0.7, note(-29), 0.04)
    for at, half, level, decay, bright in (
        (0.0, -17, 0.75, 0.10, 0.26), (0.004, -10, 0.62, 0.10, 0.26), (0.009, -5, 0.60, 0.11, 0.30),
    ):
        take.pluck(at, note(half + take.rng.uniform(-0.05, 0.05)), level, take.near(decay, 0.08), take.near(bright, 0.08))
    take.saturate(1.5)
    take.x *= 1.15
    # The clean string on top gives it a pitch that carries.
    take.ring(0.012, note(7), 0.20, 0.10, 0.003)
    take.ring(0.012, note(-5), 0.22, 0.10, 0.003)
    if head:
        for hz, level in ((note(14), 0.24), (note(19), 0.10)):
            take.ring(take.near(0.058, 0.04), hz, level, 0.11, 0.0025, 0.004)
        take.pluck(0.056, note(2), 0.34, 0.13, 0.34)
    take.x = sosfilt(butter(3, 2300, btype="lowpass", fs=SR, output="sos"), take.x)
    take.noise(0.0, 3000, 7000, 0.022, 0.006)
    take.room(0.16)


def drop(take: Take, head: bool) -> None:
    """A deep note that falls away under the feet."""
    take.sweep(0.0, take.near(470, 0.03), note(-34), 0.034, 1.0, 0.080, 0.003)
    take.sweep(0.0, take.near(940, 0.03), note(-22), 0.034, 0.36, 0.065, 0.003)
    take.saturate(2.4)
    take.ring(0.001, note(-5), 0.40, 0.075, 0.003)
    take.ring(0.001, note(2), 0.30, 0.065, 0.003)
    if head:
        take.ring(take.near(0.050, 0.05), note(7), 0.42, 0.085, 0.0025)
        take.ring(take.near(0.050, 0.05), note(14), 0.17, 0.06, 0.002)
    take.noise(0.0, 1200, 3600, 0.065, 0.005)
    take.noise(0.002, 5000, 9500, 0.022, 0.014, 0.002)
    take.room(0.16, 0.06, 2400)


def pop(take: Take, head: bool) -> None:
    """A bubble that bursts, and the drop that follows it."""
    def bubble(at: float, start_hz: float, end_hz: float, level: float) -> None:
        take.sweep(at, start_hz, end_hz, 0.016, level, take.near(0.036, 0.08), 0.0025)
        take.sweep(at, start_hz * 2, end_hz * 2, 0.016, level * 0.14, 0.020, 0.002)
    take.thump(0.6, note(-28), 0.030)
    bubble(0.0, take.near(290, 0.04), note(1), 0.85)
    bubble(take.near(0.046, 0.06), take.near(480, 0.04), note(8), 0.80)
    if head:
        bubble(take.near(0.090, 0.04), take.near(720, 0.04), note(13), 0.72)
    take.noise(0.0, 2200, 6000, 0.03, 0.004)
    take.saturate(0.9)
    take.room(0.22, 0.05, 3600)


def squash(take: Take, head: bool) -> None:
    """For the Strake collection. A ripe tomato: the skin bursts, the inside is crushed, a few drops land."""
    if head:
        helmet(take)
        return
    take.sweep(0.0, take.near(240, 0.05), take.near(98, 0.04), 0.014, 0.50, 0.036, 0.003)
    # The skin: a short dull snap, not a click.
    take.noise(0.0, 900, 3200, 0.34, 0.006)
    take.sweep(0.001, take.near(350, 0.06), take.near(800, 0.06), 0.008, 0.50, 0.012, 0.0015)
    # The inside, a moment later: pressed open and shut again, in a voice of its own well under the crack of a gun.
    turn = take.near(0.055, 0.1)
    take.squelch(0.014, [(0, take.near(430, 0.08)), (turn, take.near(1250, 0.08)), (0.18, take.near(480, 0.08))], 4.5, 0.40, 0.062, 0.016)
    take.squelch(0.012, [(0, 270), (0.07, take.near(460, 0.08)), (0.2, 250)], 3.0, 0.22, 0.055, 0.010)
    take.bubbles(0.016, 0.14, 14, 420, 1500, 0.24)
    take.drops(0.14, 0.15, 4, 0.20)
    take.saturate(1.2)
    take.room(0.15, 0.05, 3800)


def helmet(take: Take) -> None:
    """A helmet that breaks: a hard knock, cracks that run through the shell, the break, and the pieces landing."""
    low = take.near(520, 0.05)
    take.sweep(0.0, take.near(290, 0.05), take.near(125, 0.05), 0.010, 0.36, 0.022, 0.002)
    take.noise(0.0, 1200, 6500, 0.55, 0.0025, 0.0003)
    take.shell(0.0, low, 0.46, 0.017)
    # The cracks come faster and louder until it gives.
    gives = take.near(0.044, 0.07)
    for i in range(6):
        take.crack(gives * (0.30 + 0.70 * (i / 6) ** 0.7), 0.24 + 0.07 * i)
    take.noise(gives, 1100, 8000, 0.80, 0.0080, 0.0003)
    take.sweep(gives, take.near(230, 0.05), take.near(92, 0.05), 0.012, 0.42, 0.026, 0.002)
    # Two halves now, and neither sounds like the whole.
    take.shell(gives, low * 0.79, 0.46, 0.021)
    take.shell(gives + 0.006, low * 1.27, 0.42, 0.018)
    # The broken edges grind past each other.
    for i in range(22):
        take.crack(gives + 0.006 + 0.085 * ((i + take.rng.uniform(0, 1)) / 22) ** 1.4, 0.60 * (1 - 0.8 * i / 22) * take.rng.uniform(0.5, 1))
    for i, hz in enumerate(take.rng.permutation([980, 1320, 1750, 2300, 2900])):
        take.piece(0.145 + 0.050 * (i + take.rng.uniform(-0.25, 0.25)), hz, 0.27 * (1 - 0.11 * i))
    take.saturate(1.1)
    take.room(0.14, 0.05, 4200)


SOUNDS: dict[str, tuple[Callable[[Take, bool], None], float]] = {
    # name: (how it is made, length in seconds)
    "mallet": (mallet, 0.46),
    "glass": (glass, 0.50),
    "steel": (steel, 0.48),
    "string": (string, 0.42),
    "drop": (drop, 0.46),
    "pop": (pop, 0.34),
    "squash": (squash, 0.40),
}
# How much longer a head kill is: one more note, or the time the pieces need to land.
HEAD_LONGER = {"squash": 0.10}


def k_weighted(x: np.ndarray) -> np.ndarray:
    x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x)
    return lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], x)


def loudness(x: np.ndarray, window: float = 0.4) -> float:
    """The loudest `window` seconds, in LUFS."""
    n = seconds(window)
    power = np.cumsum(np.pad(k_weighted(np.pad(x, (0, n))), (n, 0)) ** 2)
    return float(-0.691 + 10 * np.log10(np.max(power[n:] - power[:-n]) / n + 1e-12))


def soft_limit(x: np.ndarray, limit: float) -> np.ndarray:
    """Only what stands above 70% of the limit is bent, and nothing passes it."""
    knee = 0.7 * limit
    over = np.maximum(np.abs(x) - knee, 0)
    return np.sign(x) * (np.minimum(np.abs(x), knee) + (limit - knee) * np.tanh(over / (limit - knee)))


def finish(x: np.ndarray, target: float) -> np.ndarray:
    x = sosfiltfilt(butter(1, 9500, btype="lowpass", fs=SR, output="sos"), x)
    x = sosfilt(butter(2, 38, btype="highpass", fs=SR, output="sos"), x)
    # In from nothing within 0.5 ms, out over the last 90 ms.
    head, tail = seconds(0.0005), seconds(0.09)
    x[:head] *= 0.5 - 0.5 * np.cos(np.linspace(0, np.pi, head))
    x[-tail:] *= 0.5 + 0.5 * np.cos(np.linspace(0, np.pi, tail))
    y = x
    gain = 1.0
    for _ in range(12):  # the limit takes a little loudness away: give it back
        y = soft_limit(x * gain, PEAK_LIMIT)
        gain *= 10 ** ((target - loudness(y)) / 20)
    return y


def make(name: str, head: bool, variant: int) -> np.ndarray:
    build, length = SOUNDS[name]
    seed = 4000 + 100 * list(SOUNDS).index(name)
    take = Take(seed + (50 if head else 0) + variant, length + (HEAD_LONGER.get(name, 0.05) if head else 0), seed)
    build(take, head)
    return finish(take.x, LOUDNESS + (HEAD_MORE if head else 0))


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out_dir")
    out_dir = parser.parse_args().out_dir
    os.makedirs(out_dir, exist_ok=True)
    noise = np.random.default_rng(1)
    for name in SOUNDS:
        for head, count in ((False, BODY_VARIANTS), (True, HEAD_VARIANTS)):
            for variant in range(1, count + 1):
                x = make(name, head, variant)
                file = f"{name}{'_head' if head else ''}_{variant}.flac"
                # Dither, so that the quiet end of a sound does not turn to grit in 16 bits.
                grain = (noise.random(len(x)) - noise.random(len(x))) / 32768 * (x != 0)
                sf.write(os.path.join(out_dir, file), x + grain, SR, format="FLAC", subtype="PCM_16")
                print(f"{file:22} {len(x) / SR:.2f} s  peak {20 * np.log10(np.max(np.abs(x))):6.1f} dB"
                      f"  loudness {loudness(x):6.1f}  over 50 ms {loudness(x, 0.05):6.1f}")


if __name__ == "__main__":
    main()
