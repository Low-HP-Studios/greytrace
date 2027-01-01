"""Make Squash, the hits of the gun collection Strake: a bullet that goes through a tomato.

A hit is a hard slap, the skin rips, the fruit bursts, a little thick pulp tears.
A hit on the head is a tomato with a hard shell: the shell cracks and the same
tomato bursts inside it. Nothing in it may run up in pitch, ring in a narrow
band, drip or hiss: that is what made the first one sound like water. There are
three versions, and SQUASH below says which one the game gets: change that one
letter and run this script again.

It is the one sound of a hit that is not a recording; all guns without the
collection have those of make_hit_sounds.py. Slap, rip and burst are over before
the pulp: that much of it is left in a spray (`SPRAY` in src/game/audio/hit-sounds.ts).

Writes <out_dir>/hits-squash.flac, usually into public/assets/audio: 5 takes on
the body and 4 on the head, in slots as in hits.flac, at the level they are
played at.

Usage (venv with numpy, scipy, soundfile):
    python scripts/audio/make_squash_hits.py public/assets/audio
"""
from __future__ import annotations

import argparse
import os
import sys
from typing import NamedTuple

import numpy as np
from scipy.signal import butter, lfilter, sosfilt, sosfiltfilt

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from make_hit_sounds import HEAD_HIT, HIT, HIT_SLOT  # noqa: E402
from recordings import write_sheet  # noqa: E402

SR = 48000
BODY_VARIANTS = 5
HEAD_VARIANTS = 4
PEAK_LIMIT = 10 ** (-7 / 20)
# Which tomato Strake plays: "A" tight and dry, "B" heavier, with more body, "C" juicier.
SQUASH = "C"


def seconds(t: float) -> int:
    return int(round(t * SR))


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
    """A bullet through a tomato; on a head the tomato has a hard shell."""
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


# Seconds; on a head the pieces need time to land.
LENGTH, HEAD_LENGTH = 0.22, 0.28
# The chance behind the takes: another number makes other ones.
SEED = 4600


def k_weighted(x: np.ndarray) -> np.ndarray:
    x = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285], [1, -1.69065929318241, 0.73248077421585], x)
    return lfilter([1, -2, 1], [1, -1.99004745483398, 0.99007225036621], x)


def loudness(x: np.ndarray, window: float = 0.16) -> float:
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


def make(head: bool, variant: int) -> np.ndarray:
    take = Take(SEED + (50 if head else 0) + variant, HEAD_LENGTH if head else LENGTH, SEED)
    squash(take, head)
    return finish(take.x, HEAD_HIT if head else HIT)


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("out_dir")
    takes = []
    for head, count in ((False, BODY_VARIANTS), (True, HEAD_VARIANTS)):
        for variant in range(1, count + 1):
            x = make(head, variant)
            print(f"{'head' if head else 'body'} {variant}: {len(x) / SR:.2f} s  peak {20 * np.log10(np.max(np.abs(x))):.1f} dB"
                  f"  loudness {loudness(x):.1f}  over 50 ms {loudness(x, 0.05):.1f}")
            takes.append(x)
    write_sheet(os.path.join(parser.parse_args().out_dir, "hits-squash.flac"), takes, HIT_SLOT)


if __name__ == "__main__":
    main()
