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
bullet that goes through a tomato: a hard slap, the skin rips, the fruit bursts,
a little thick pulp tears. A head kill is a tomato with a hard shell: the shell
cracks and the same tomato bursts inside it. Nothing in it may run up in pitch,
ring in a narrow band, drip or hiss: that is what made the first one sound like
water. There are three versions, and SQUASH below says which one the game gets:
change that one letter and run this script again.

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
from typing import Callable, NamedTuple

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
# Which tomato Strake plays: "A" tight and dry, "B" heavier, with more body, "C" juicier.
SQUASH = "B"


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

    def crack(self, at: float, level: float, low: float = 1500, high: float = 4600) -> None:
        """One small dry crack: far too short to have a pitch, but each a little higher or lower."""
        middle = np.exp(self.rng.uniform(np.log(low), np.log(high)))
        self.noise(at, middle * 0.6, middle * 1.6, level, self.rng.uniform(0.0006, 0.0016), 0.0002)

    def rip(self, at: float, span: float, count: int, level: float) -> None:
        """Tight skin that tears: dry cracks, close together at first, over at once."""
        for i in range(count):
            when = at + span * ((i + self.rng.uniform(0, 1)) / count) ** 1.5
            self.crack(when, level * self.rng.uniform(0.5, 1) * (1 - 0.7 * i / count), 1300, 4000)

    def pulp(self, at: float, span: float, lumps: int, top: float, level: float) -> None:
        """Thick flesh that tears: a few uneven lumps of dull grit, each duller than the one before.

        A lump is a heap of single grains under one wide, soft filter: no tone, and no even stream of noise.
        """
        for i in range(lumps):
            part = i / lumps
            when = at + span * ((i + self.rng.uniform(0, 0.8)) / lumps) ** 1.15
            decay, attack = self.rng.uniform(0.006, 0.012), self.rng.uniform(0.001, 0.003)
            n = seconds(attack + decay * 7)
            t = np.arange(n) / SR
            grains = self.rng.standard_normal(n) * (self.rng.random(n) < 5000 / SR)
            grains = sosfilt(butter(1, [170, top * self.near(1 - 0.5 * part, 0.15)], btype="bandpass", fs=SR, output="sos"), grains)
            grains = sosfilt(butter(1, top * 1.6, btype="lowpass", fs=SR, output="sos"), grains)
            shape = swell(t, attack) * np.exp(-t / decay)
            grains *= shape
            grains *= np.sqrt(np.sum(shape**2) / (np.sum(grains**2) + 1e-12))
            self.add(level * self.rng.uniform(0.6, 1) * (1 - 0.7 * part) * grains, when)

    def shell(self, at: float, hz: float, level: float, decay: float) -> None:
        """A thick hard shell, struck. Four tones that do not fit each other and are gone in a moment: a knock, not a bell."""
        for ratio, share in ((1.0, 1.0), (1.59, 0.80), (2.47, 0.55), (3.86, 0.36)):
            self.ring(at, hz * self.near(ratio, 0.03), level * share, decay / ratio**0.6, 0.0004, 0.05)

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


class Tomato(NamedTuple):
    """One version of the pair. Levels are peaks of the layers before the loudness is set, times are seconds."""

    slap: float  # the bullet: the hard contact
    skin: float  # the rip
    tears: int  # how many cracks the rip has
    smack: float  # the wall of the fruit, struck: a wide dull knock
    burst: float  # the low thump
    burst_hz: tuple[float, float]  # it only falls
    burst_decay: float
    pulp: float
    pulp_span: float
    lumps: int
    pulp_top: float  # Hz: above this it gets duller and duller
    shell: float
    shell_hz: float
    drive: float
    room: float


TOMATOES = {
    "A": Tomato(slap=0.95, skin=0.62, tears=7, smack=0.36, burst=0.52, burst_hz=(215, 112), burst_decay=0.013,
                pulp=0.17, pulp_span=0.065, lumps=3, pulp_top=1000, shell=0.66, shell_hz=880, drive=1.2, room=0.04),
    "B": Tomato(slap=0.80, skin=0.50, tears=8, smack=0.62, burst=0.74, burst_hz=(190, 84), burst_decay=0.021,
                pulp=0.32, pulp_span=0.090, lumps=4, pulp_top=950, shell=0.80, shell_hz=640, drive=1.5, room=0.07),
    "C": Tomato(slap=0.66, skin=0.50, tears=12, smack=0.32, burst=0.62, burst_hz=(200, 98), burst_decay=0.017,
                pulp=0.36, pulp_span=0.115, lumps=6, pulp_top=1350, shell=0.66, shell_hz=740, drive=1.3, room=0.05),
}


def tomato(take: Take, kind: Tomato, at: float, slap: float) -> None:
    """A bullet goes through it: slap, rip, burst, pulp. All of it falls, nothing rings."""
    take.noise(at, 800, 7500, kind.slap * slap, take.near(0.0011, 0.15), 0.0002)
    take.rip(at + 0.0008, take.near(0.014, 0.15), kind.tears, kind.skin)
    take.noise(at + 0.0005, 320, 1500, kind.smack, take.near(0.0065, 0.12), 0.0006)
    start, end = kind.burst_hz
    take.sweep(at + 0.001, take.near(start, 0.05), take.near(end, 0.05), 0.012, kind.burst, take.near(kind.burst_decay, 0.08), 0.002)
    take.pulp(at + 0.010, take.near(kind.pulp_span, 0.08), kind.lumps, take.near(kind.pulp_top, 0.08), kind.pulp)


def squash(take: Take, head: bool) -> None:
    """For the Strake collection. A bullet through a tomato; for a head kill the tomato has a hard shell."""
    kind = TOMATOES[SQUASH]
    if not head:
        tomato(take, kind, 0.0, 1)
    else:
        # The same bullet a moment later, inside: the shell takes the top off it.
        tomato(take, kind, take.near(0.014, 0.12), 0.5)
        take.x = sosfilt(butter(1, 2300, btype="lowpass", fs=SR, output="sos"), take.x) * 1.1
        # Struck, and split a moment later: two knocks too close to be heard as two.
        hz = take.near(kind.shell_hz, 0.04)
        take.noise(0.0, 1100, 7500, 0.70, 0.0012, 0.0002)
        take.shell(0.0, hz, kind.shell, 0.0068)
        split = take.near(0.0055, 0.15)
        take.noise(split, 1500, 7000, 0.42, 0.0015, 0.0002)
        take.shell(split, hz * 0.83, kind.shell * 0.6, 0.0060)
        for i in range(3):
            # A dry piece of the shell comes down.
            when = 0.105 + 0.036 * (i + take.rng.uniform(-0.3, 0.3))
            take.crack(when, 0.075 - 0.014 * i)
            take.shell(when, hz * take.rng.uniform(1.6, 2.5), 0.062 - 0.013 * i, 0.0036)
    take.saturate(kind.drive)
    take.room(kind.room, 0.03, 2200)


SOUNDS: dict[str, tuple[Callable[[Take, bool], None], float]] = {
    # name: (how it is made, length in seconds)
    "mallet": (mallet, 0.46),
    "glass": (glass, 0.50),
    "steel": (steel, 0.48),
    "string": (string, 0.42),
    "drop": (drop, 0.46),
    "pop": (pop, 0.34),
    "squash": (squash, 0.22),
}
# How much longer a head kill is: one more note, or the time the pieces need to land.
HEAD_LONGER = {"squash": 0.06}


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
