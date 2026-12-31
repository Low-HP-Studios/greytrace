"""The Freesound recordings behind hits, kills, walls, cases and steps: how they are cut, and how the takes are written.

A sheet is one file with several takes in slots of the same length: the game starts one with an offset
(src/game/audio/take-sheet.ts), so many takes cost one request. FLAC makes the silence in between free.
"""
from __future__ import annotations

import glob
import os
from fractions import Fraction

import numpy as np
import soundfile as sf
from scipy.signal import resample_poly

from sound_tools import SR, fade_out, fit, hp, norm

ASSETS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "audio")


class Recordings:
    """`folder` holds files named <number>__<author>__<title>.<wav or flac>. Everything comes out at 48 kHz, mono."""

    def __init__(self, folder):
        self.folder, self.known = folder, {}

    def all_of(self, number, mic=None):
        """The whole recording. `mic` 0 or 1: one of its two channels; None: both, which only fits a true stereo pair."""
        if (number, mic) not in self.known:
            x, rate = sf.read(glob.glob(os.path.join(self.folder, f"{number}__*"))[0], always_2d=True)
            x = x.mean(1) if mic is None else x[:, mic]
            step = Fraction(SR, rate)
            self.known[number, mic] = x if rate == SR else resample_poly(x, step.numerator, step.denominator)
        return self.known[number, mic]

    def cut(self, number, at, ms, mic=None, low=40, fade=None, find=True):
        """`ms` from `at` (s) on, its highest peak at 1. `find`: from the first edge of what begins within 15 ms of `at`."""
        x = hp(np.concatenate([np.zeros(SR // 50), self.all_of(number, mic)]), low)
        a = int((at + 0.02) * SR)
        if find:
            near = np.abs(x[max(0, a - 480):a + 720])
            a = max(0, a - 480) + int(np.argmax(near > 0.3 * near.max())) - 24
        y = fit(x[a:a + int(SR * ms / 1000)], int(SR * ms / 1000)).copy()
        y[:24] *= np.linspace(0, 1, 24)
        return norm(fade_out(y, fade or ms * 0.4))


def write_flac(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, x, SR, format="FLAC", subtype="PCM_16")


def write_sheet(path, takes, slot):
    """`takes` in slots of `slot` seconds; each has to end at least 10 ms before the next one."""
    n = int(round(slot * SR))
    longest = max(len(x) for x in takes)
    assert longest <= n - SR // 100, f"{path}: a take of {longest / SR:.3f} s"
    write_flac(path, np.concatenate([fit(x, n) for x in takes]))
