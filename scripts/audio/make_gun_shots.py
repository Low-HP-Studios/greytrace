"""Build the shots and their echo of all 13 guns from recordings of real guns. No tone and no noise is made here.

Every shot is cut from a recording of its own: close microphones for the crack, a farther one or the
echo of the place for the body, and the gun's own bolt or slide, lifted until it can be heard. Then
filters, an even fall of the level and a soft limit up to the loudness in LOUDNESS. Which recordings
a gun gets, and why, is written at its recipe.

Sources (CC0, not in the repo):
    The Free Firearm Sound Library, "Prepared SFX Library", by Ben Jaszczak and others
    https://opengameart.org/content/the-free-firearm-sound-library
    .357 Magnum, s0438.ogg, by Joseph Sardin, https://bigsoundbank.com/sound-s0438.html
    Freesound recordings, FREESOUND below: silenced pistols, a .50, a Saiga and so on. Most are phone
    recordings, squared off where the blast was too loud for them: only the parts that are whole are used.

Writes for every gun, 48 kHz, 16 bit, mono, into public/assets/audio/weapons/<gun>/:
    shot_1.wav to shot_3.wav   three takes, dry: the hall of the range is laid over them in the game
    tail.wav                   a short quiet echo of the place where the gun was recorded
and the text and sources of the shots in info.json (cases, steam and bolts there are not touched),
the Breach's pump.wav, and the table of the shots in SOURCES.md. It stops when a limit is broken (see check()).

Usage (Python with numpy, scipy, soundfile), then scripts/audio/make_collection_sounds.py and
scripts/phone/make-phone-set.py:
    python scripts/audio/make_gun_shots.py <sound-sources> [--gun wren,forge] [--out <dir>]
    <sound-sources>  the folder with firearm-unpacked/, bigsoundbank/ and freesound/
"""
from __future__ import annotations

import argparse
import csv
import glob
import json
import os
import sys

import numpy as np
import soundfile as sf
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, uniform_filter1d
from scipy.signal import resample_poly

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from sound_tools import (CEIL, SR, add, band_db, db, fade_in, fade_out, hp, loudness, lp, norm,  # noqa: E402
                         peak_eq, pitch, residual_db, shelf, softclip)
from source_list import write_part  # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "audio", "weapons")

# As loud as the shots before these, so the order between the guns stays (over the loudest 160 ms).
LOUDNESS = {"wren": -16.6, "hornet": -16.8, "anvil": -14.6, "lancer": -15.6, "viper": -16.1, "hush": -20.6, "breach": -12.6,
            "arc": -15.6, "forge": -14.1, "tally": -14.1, "pike": -13.1, "kestrel": -12.1, "grinder": -15.5}
# No two shots of a real gun are as loud as each other: the takes, dB.
TAKES = (0.0, -0.8, -0.4)
# Milliseconds to the next shot (gun-rules.ts; inside a burst for Lancer and Arc).
NEXT_MS = {"wren": 180, "hornet": 56, "anvil": 399, "lancer": 60, "viper": 45, "hush": 90, "breach": 850,
           "arc": 70, "forge": 109, "tally": 375, "pike": 450, "kestrel": 1500, "grinder": 70}


# CC0, each page read on 2026-12-31: https://freesound.org/s/<number>/
FREESOUND = {
    "828790": ("SIG Sauer P226 with a silencer", "areniporgen"),
    "827945": ("Springfield 1911 Operator with a silencer, .45", "areniporgen"),
    "740896": ("FN P90, a long burst", "areniporgen"),
    "712577": ("Heckler & Koch G3", "areniporgen"),
    "165809": ("machine gun, short bursts", "sidohzen"),
    "702672": ("Remington 870", "areniporgen"),
    "159710": ("Mossberg 500A, a shot and the pump", "anthonychan0"),
    "668071": (".50 caliber rifle", "ajhartman42295"),
    "410552": ("rifle in 6.5 x 55", "straget"),
    "696023": ("Izhmash Saiga MK-106", "areniporgen"),
    "377786": ("close single shots in .22, 7.5 mm and 9 mm", "johanwestling"),
}


# ---------------------------------------------------------------- the recordings
class Library:
    """Cuts out of the recordings. `t` is where a shot is in the file (s), `mic` 0 or 1: two microphones, not a stereo picture."""

    def __init__(self, folder):
        paths = glob.glob(os.path.join(folder, "firearm-unpacked", "*", "*", "*.wav")) + [os.path.join(folder, "bigsoundbank", "s0438.ogg")]
        self.paths = {os.path.splitext(os.path.basename(path))[0]: path for path in paths}
        self.mics, self.used = {}, []
        for number in FREESOUND:
            self.paths[number] = glob.glob(os.path.join(folder, "freesound", f"{number}__*"))[0]
        self.guns = {"s0438": ".357 Magnum, BigSoundBank s0438 by Joseph Sardin (CC0)"}
        self.guns.update({number: f"{what}, Freesound {number} by {author} (CC0)" for number, (what, author) in FREESOUND.items()})
        with open(glob.glob(os.path.join(folder, "firearm-unpacked", "*", "*.csv"))[0], encoding="utf-8", errors="replace", newline=None) as f:
            for row in csv.DictReader(f):
                words = [w.strip() for w in row["Description"].split(",")]
                far = next(w for w in words if w.endswith("distance"))
                caliber = next(w for w in words if w[0] in ".57912" and w != words[0] and not w.startswith("1911"))
                name = " ".join(words[:2]) if words[0] in ("Winchester", "Benelli", "Mossberg") else words[0]
                name = os.path.splitext(row["Filename"])[0], name
                self.guns[name[0]] = f"{name[1]}, {caliber}, {far}, Free Firearm Sound Library {name[0]} (CC0)"

    def onset(self, name, t, mic, exact=False):
        """The recording at 48 kHz and the sample on which the shot at `t` begins; `exact`: `t` is that sample."""
        if name not in self.used:
            self.used.append(name)
        if (name, mic) not in self.mics:
            x, rate = sf.read(self.paths[name], always_2d=True)
            up, down = {96000: (1, 2), 48000: (1, 1), 44100: (160, 147)}[rate]
            for c in (0, 1):
                # Below 25 Hz there is only wind and the pressure on the microphone.
                self.mics[name, c] = hp(resample_poly(x[:, min(c, x.shape[1] - 1)], up, down), 25)
        x = self.mics[name, mic]
        if exact:
            return x, int(t * SR)
        a = max(0, int((t - 0.008) * SR))
        level = np.abs(x[a:a + int(0.02 * SR)])
        return x, a + int(np.argmax(level > 0.3 * level.max()))

    def shot(self, name, t, mic, ms, exact=False):
        """From the first edge of the blast on."""
        x, k = self.onset(name, t, mic, exact)
        y = x[max(0, k - 24):max(0, k - 24) + int(SR * ms / 1000)].copy()
        y[:20] *= np.linspace(0, 1, 20)
        return norm(fade_out(y, 25))

    def part(self, name, t, mic, start, ms):
        """What is heard `start` ms after the blast, for `ms`: the bolt, or the echo of the place."""
        x, k = self.onset(name, t, mic)
        a = k + int(SR * start / 1000)
        return norm(x[a:a + int(SR * ms / 1000)].copy())


def level_of(x, ms=4.0):
    """The level over time, dB."""
    return 10 * np.log10(np.maximum(gaussian_filter1d(x ** 2, SR * ms / 2000), 0) + 1e-12)


def lift(x, most_db):
    """Gentle compression: what is quieter than the blast comes up by half of what it is quieter, at most `most_db`."""
    e = level_of(x)
    return x * 10 ** (np.minimum(0.5 * (e.max() - e), most_db) / 20)


def follow(x, curve, most_up=12.0):
    """Lets the level fall along `curve`, (ms after the blast, dB under it). Before the first point nothing changes.

    The three parts of the sound fall by themselves, as outdoors: what is high goes first, the push of the air last.
    """
    low = lp(x, 260)
    middle = lp(x - low, 3000)
    high = x - low - middle
    ms, down = zip(*curve)
    at = np.arange(len(x)) / SR * 1000
    out = np.zeros(len(x))
    for band, falls in ((low, 0.88), (middle, 1.0), (high, 1.12)):
        e = level_of(band, 8 if band is low else 5)
        gain = falls * np.interp(at, ms, down) - (e - e[:int(SR * 0.012)].max())
        gain = np.clip(gain, -70, most_up) * np.clip((at - ms[0] * 0.5) / (ms[0] * 0.5), 0, 1)
        out += band * 10 ** (gaussian_filter1d(gain, SR * 0.003) / 20)
    return out


# ---------------------------------------------------------------- the recipes
# A layer: how it is cut, its gain, when it starts (ms), a filter or two, a small change of pitch.
def blast(name, t, mic=0, gain=1.0, at=0.0, low=None, high=None, ratio=1.0, up=12.0, ms=140):
    return dict(kind="shot", name=name, t=t, mic=mic, gain=gain, at=at, low=low, high=high, ratio=ratio, up=up, ms=ms)


def body(name, t, mic, gain, low=120, high=6000, ratio=1.0, ms=200, at=1.0, exact=False, up=0.0):
    """The fall of a shot heard in a room or at a range, laid under the crack of a clean recording."""
    return dict(blast(name, t, mic, gain, at, low, high, ratio, up, ms), exact=exact)


def push(name, t, mic, gain, high=230):
    """The push of the air: the low part of the blast on a microphone farther away, which the close ones hardly have."""
    return blast(name, t, mic, gain, low=50, high=high, ms=90)


def action(name, t, mic, start, ms, gain, at, low=1200, high=None, ratio=1.0):
    """A real bolt or slide, cut out of the recording. It stands over the falling level of the blast."""
    return dict(kind="part", name=name, t=t, mic=mic, start=start, ms=ms, gain=gain, at=at, low=low, high=high, ratio=ratio, up=0.0)


def place(name, t, mic, gain, at=8.0, start=140, ms=330, low=120, high=None):
    """The first echo of the place, brought close to the shot as its body."""
    return dict(kind="echo", name=name, t=t, mic=mic, start=start, ms=ms, gain=gain, at=at, low=low, high=high, ratio=1.0, up=0.0)


# The three takes of a gun are three real shots wherever the library has them. A gun in the same place and the
# same hands repeats itself almost to the wave, so the second take leads with the other microphone. `tail`: recording, shot,
# microphone, seconds, loudness (3 dB under the echo of a forest that was there before).
GUNS = {
    # Three clean shots of a 9 mm service pistol: a dry snap with its own slide behind it. A second row of
    # pistol shots, recorded close, fills the fall that these microphones hardly have.
    "wren": dict(
        text="A Walther PPQ in 9 mm: a dry snap with its own slide behind it.", ms=190,
        curve=[(7, -7), (20, -15), (40, -22), (60, -28), (90, -40), (130, -58), (190, -80)],
        eq=lambda x: shelf(shelf(peak_eq(x, 3300, 3.5, 0.8), 190, 4.0, high=False), 6500, 4.0),
        takes=[[blast("X_39P", t, mic), blast("X_39P", t, 1 - mic, 0.6, low=700), body("377786", room, mic, 0.5, low=160, high=5000, ms=120), place("X_31P", far, 0, 0.1), push("X_31P", far, 1, 0.35),
                action("X_39P", t, 0, 44, 14, 0.12, 42)] for t, far, mic, room in ((1.41, 1.09, 0, 108.9716), (6.44, 5.24, 1, 113.7214), (10.66, 1.09, 0, 93.1462))],
        tail=("X_31P", 1.09, 0, 0.55, -30)),
    # A small .380, and under it the highest shots of a row in .22, 7.5 and 9 mm (which is which is not written there), whose
    # fall one can hear: the lightest and highest pistol.
    "hornet": dict(
        text="A Bersa in .380 over the close, sharp shots of a second small gun: high and gone at once.", ms=120,
        curve=[(6, -3), (12, -7), (22, -17), (34, -29), (56, -45), (90, -70), (120, -90)],
        eq=lambda x: shelf(shelf(peak_eq(peak_eq(x, 3600, 4.0, 0.7), 900, -4.0, 0.7), 300, -4.0, high=False), 6000, 4.0),
        takes=[[blast(near, t, mic, low=250, ratio=1.05), body("377786", room, mic, 0.6, low=500, high=9000, ratio=1.05, ms=70, at=0.0), action("F_47P", 0.334, 1, 54.5, 8, 0.1, 27)]
               for near, t, mic, room in (("F_47P", 0.334, 0, 18.6934), ("F_47P", 4.41, 1, 22.2231), ("F_41P", 4.81, 1, 10.1073))],
        tail=("F_41P", 0.44, 0, 0.45, -32)),
    # One .357 Magnum with its long natural fall, and a .38 revolver close by over it. Nothing slides.
    "anvil": dict(
        text="A .357 Magnum with a .38 revolver close by over it: one round, heavy shot.", ms=330,
        curve=[(10, -5), (25, -8), (45, -12), (70, -18), (100, -25), (150, -36), (220, -52), (330, -80)],
        eq=lambda x: shelf(peak_eq(peak_eq(x, 1700, 2.5, 0.8), 420, -1.5, 1.0), 170, 5.0, high=False),
        takes=[[blast("s0438", 0.0654, 0, ratio=ratio, ms=320), blast("V_27P", t, mic, 0.8), blast("V_22P", far, 0, 0.5, low=150)]
               for ratio, t, mic, far in ((1.0, 0.805, 0, 0.67), (0.95, 6.22, 0, 5.51), (1.04, 0.805, 1, 5.51))],
        tail=("V_22P", 0.67, 0, 0.8, -28)),
    # A .45 is slower and rounder than a 9 mm: a silenced one gives the round fall, which the close microphones lack. The slide falls before the next of the three.
    "lancer": dict(
        text="A Colt 1911 in .45: rounder and deeper than the 9 mm, three quick knocks.", ms=170,
        curve=[(8, -4), (18, -8), (34, -17), (50, -25), (70, -34), (110, -52), (170, -80)],
        eq=lambda x: shelf(shelf(peak_eq(x, 1300, 3.0, 0.8), 200, 3.0, high=False), 4500, 6.0),
        takes=[[blast("A_42P", 0.94, 0), blast("A_42P", 0.94, 1, 0.7, low=500), action("A_42P", 5.0, 1, 54.5, 10, 0.12, 36), push("A_34P", 1.54, 0, 0.45), body("827945", 0.0255, 0, 0.8, low=90, high=1500, ms=110)],
               [blast("A_42P", 5.0, 0), blast("A_42P", 5.0, 1, 0.7, low=500), action("A_42P", 0.94, 1, 52.5, 10, 0.12, 36), push("A_34P", 6.65, 0, 0.45), body("827945", 0.0263, 1, 0.8, low=90, high=1500, ms=110)],
               [blast("A_42P", 5.0, 1), blast("A_42P", 0.94, 0, 0.5, high=600), blast("A_34P", 6.65, 0, 0.6, low=300), action("A_42P", 5.0, 1, 54.5, 10, 0.12, 36), push("A_34P", 6.65, 1, 0.45), body("827945", 0.0255, 0, 0.8, low=90, high=1500, ratio=0.95, ms=110)]],
        tail=("A_34P", 1.54, 0, 0.55, -30.5)),
    # The hard front of a PPSh, and under it single rounds out of a burst of a P90, which fires a round every 60 ms.
    "viper": dict(
        text="Rounds of a FN P90 out of one burst under the hard front of a PPSh, two guns that really fire about this fast.", ms=110,
        curve=[(6, -3), (12, -6), (21, -12), (32, -20), (45, -30), (70, -52), (110, -90)],
        eq=lambda x: shelf(peak_eq(peak_eq(x, 1500, 2.0, 0.8), 3600, 1.0, 0.8), 230, 6.0, high=False),
        takes=[[blast("P_30P", t, mic), blast("P_30P", t, 1 - mic, 0.6, low=900), body("740896", round_at, mic, 0.9, low=140, high=9000, ms=56, exact=True),
                action("P_30P", 0.97, 0, 48.5, 9, 0.2, 21), push("P_16P", 13.0, 0, 0.3)]
               for t, mic, round_at in ((0.97, 0, 2.9185), (4.39, 1, 0.3500), (11.42, 0, 0.1692))],
        tail=("P_16P", 13.0, 0, 0.45, -31.5)),
    # A real silenced pistol: three shots with the click of its slide. Its low part is thin on a phone, so a
    # silenced .45 lends the push, and the bolt of the Swedish K falls with the slide, because this gun is heavier.
    "hush": dict(
        text="A SIG Sauer P226 with a silencer, the push of a silenced .45 under it and a heavier bolt behind it.", ms=170,
        curve=[(12, -3), (20, -9), (32, -17), (48, -26), (70, -38), (100, -54), (130, -70), (170, -90)],
        eq=lambda x: shelf(peak_eq(peak_eq(x, 420, 3.0, 0.8), 3200, -2.0, 0.8), 6500, -4.0),
        takes=[[body("828790", t, 0, 1.0, low=90, high=high, ratio=ratio, ms=170, at=0.0), push("827945", 0.0255, mic, 0.55, high=420),
                action("828790", t, 0, click, 7, 0.3, 42, low=900), action("G_31P", bolt, 0, lock - 1.5, 14, 0.2, 41, low=600)]
               for t, click, high, ratio, mic, bolt, lock in ((0.0226, 46.5, 9000, 1.0, 0, 0.312, 81), (0.7728, 43.0, 4200, 1.0, 1, 3.5, 87), (1.4708, 44.5, 9000, 0.97, 0, 6.73, 85))],
        tail=("828790", 0.0226, 0, 0.4, -36)),
    # Pump guns in 12 gauge, close and from in front: the farther microphones have the push of the air, near 60 Hz.
    # A Remington 870 at a range gives the long fall.
    "breach": dict(
        text="Benelli Nova and Winchester Model 12 in 12 gauge with the long fall of a Remington 870: the widest blast.", ms=430,
        curve=[(12, -3), (25, -6), (45, -9), (70, -12), (100, -16), (150, -24), (220, -36), (320, -54), (430, -80)],
        eq=lambda x: shelf(peak_eq(x, 700, 1.0, 0.7), 110, 4.5, high=False),
        takes=[[blast(near, t, 0, 0.6), blast(near, t, 1, 0.4), blast(push, a, mic, 0.7, ms=75), blast(wide, b, 0, 0.5, ms=75), body("702672", 0.0465, room, 0.8, low=55, high=7000, ratio=ratio, ms=400, at=2.0)]
               for near, t, push, a, mic, wide, b, room, ratio in (("O_21P", 0.431, "O_17P", 0.69, 0, "H_16P", 0.61, 0, 1.0),
                                                      ("O_21P", 3.465, "N_26P", 4.57, 0, "H_16P", 4.12, 1, 1.0),
                                                      ("K_22P", 0.842, "O_17P", 3.71, 1, "K_17P", 0.91, 1, 0.95))],
        tail=("H_16P", 0.61, 0, 1.0, -23)),
    # 5.56 mm: high, hard and short, the bolt behind each of the four. The ends of three bursts in a room fill the fall.
    "arc": dict(
        text="An AR-15 in 5.56 mm: high, hard and short, with its bolt behind every round.", ms=210,
        curve=[(7, -3), (16, -7), (30, -15), (50, -25), (70, -33), (110, -48), (160, -68), (210, -90)],
        eq=lambda x: shelf(shelf(peak_eq(peak_eq(x, 3200, 4.0, 0.8), 650, -4.0, 0.8), 160, 1.0, high=False), 6000, 5.0),
        takes=[[blast("D_32P", 0.704, 0), blast("D_32P", 0.704, 1, 0.7, low=600), action("D_32P", 0.704, 0, 71, 12, 0.13, 40), push("D_24P", 0.583, 0, 0.45), body("165809", 5.93, 0, 0.45, low=300, high=5000, ms=130, exact=True)],
               [blast("D_32P", 5.65, 1), blast("D_32P", 5.65, 0, 0.7, low=300), action("D_32P", 5.65, 0, 66, 12, 0.13, 40), push("D_24P", 3.937, 0, 0.45), body("165809", 2.9, 1, 0.45, low=300, high=5000, ms=130, exact=True)],
               [blast("D_32P", 0.704, 1), blast("D_32P", 0.704, 0, 0.5, high=500), blast("D_24P", 0.583, 1, 0.7, low=300), action("D_32P", 5.65, 1, 67, 12, 0.13, 40), push("D_24P", 0.583, 1, 0.45), body("165809", 4.1, 0, 0.45, low=300, high=5000, ms=130, exact=True)]],
        tail=("D_24P", 0.55, 0, 0.7, -27)),
    # 7.62 x 39: a harder, lower knock than the Arc, and the bolt before the next round.
    "forge": dict(
        text="An AK-47 in 7.62 x 39: a hard, dry knock with its bolt falling behind it.", ms=270,
        curve=[(8, -4), (20, -8), (40, -14), (60, -20), (85, -26), (120, -36), (180, -56), (270, -85)],
        eq=lambda x: shelf(peak_eq(peak_eq(x, 2400, 3.5, 0.8), 380, -1.5, 1.0), 160, 3.5, high=False),
        takes=[[blast("C_28P", t, mic), blast("C_28P", t, 1 - mic, 0.7, low=300), place("C_31P", 4.42, 0, 0.12), push("C_31P", 0.358, 0, 0.4),
                action("C_28P", t, 1, 80, 20, 0.16, 62)] for t, mic in ((0.612, 0), (3.26, 1), (9.16, 0))],
        tail=("C_31P", 4.42, 0, 0.7, -28)),
    # 7.62 x 54, full rifle power, three of four shots; an SKS lends its bolt, because the Tally loads itself.
    # A Saiga, an automatic rifle at a range, gives the long fall.
    "tally": dict(
        text="A Mosin-Nagant in 7.62 x 54, full rifle power, with the bolt of an SKS behind it.", ms=380,
        curve=[(9, -4), (22, -7), (45, -12), (75, -17), (110, -23), (160, -31), (230, -44), (310, -62), (380, -85)],
        eq=lambda x: shelf(peak_eq(x, 1100, 2.5, 0.7), 170, 4.0, high=False),
        takes=[[blast("M_21P", t, 0), blast("M_21P", t, 1, 0.6, low=300), blast("M_26P", far, 0, 0.35, low=200, ms=75), body("696023", 0.0229 + 0.0062 * mic, mic, 0.8, low=90, high=7000, ratio=ratio, ms=340, at=2.0), push("M_26P", far, 1, 0.6),
                action("U_14P", bolt, 0, lock, 14, 0.12, 74)]
               for t, far, mic, ratio, bolt, lock in ((1.035, 1.162, 0, 1.0, 3.58, 59), (5.02, 6.129, 1, 1.0, 6.76, 55), (14.14, 10.757, 0, 0.95, 13.29, 49))],
        tail=("M_26P", 1.14, 0, 0.9, -24)),
    # A light hunting rifle: thin and high, the crack long, little weight. The 6.5 x 55 has the fall of the open air.
    "pike": dict(
        text="A rifle in 6.5 x 55 with its long fall, the crack of a Tikka T3 over it: thin, long and with little weight.", ms=330,
        curve=[(6, -4), (16, -7), (35, -11), (60, -15), (95, -21), (140, -29), (200, -42), (270, -60), (330, -85)],
        eq=lambda x: shelf(shelf(peak_eq(x, 420, -5.0, 0.7), 2200, 6.0), 180, -3.0, high=False),
        takes=[[blast(near, t, 1, 0.3), blast(wide, far, mic, 0.25, low=500, ms=75), body("410552", start, room, 1.0, low=150, high=None, ratio=ratio, ms=320, at=0.0), push(wide, far, 0, 0.2)]
               for near, t, wide, far, mic, start, room, ratio in (("W_29P", 0.58, "E_18P", 0.382, 1, 0.5913, 0, 1.0), ("W_29P", 5.67, "W_24P", 5.402, 1, 0.5887, 1, 1.0),
                                                                   ("E_25P", 4.03, "E_18P", 4.515, 0, 0.5913, 0, 1.05))],
        tail=("410552", 0.5913, 0, 0.9, -25)),
    # A real .50 and the push of a 12 gauge under it. The crack in front is that of a .30-06: the microphone of the .50 has
    # pressed its own, and above 6 kHz that recording whistles.
    "kestrel": dict(
        text="A .50 caliber rifle with the crack of a Springfield 1917 in front and the push of a 12 gauge under it: the longest and heaviest.", ms=440,
        curve=[(14, -2), (30, -4), (55, -7), (85, -10), (120, -14), (170, -20), (240, -29), (330, -47), (440, -80)],
        eq=lambda x: shelf(peak_eq(peak_eq(x, 2600, 1.0, 0.8), 500, -1.5, 0.8), 105, 9.0, high=False),
        takes=[[blast(near, t, 0, ratio=0.95), blast(wide, far, 0, 0.6, ratio=0.95, ms=80), body("668071", start, room, 0.9, low=60, high=4500, ratio=ratio, ms=420, at=0.0),
                blast("N_26P", push, 1, 0.6, high=160, ms=75)]
               for near, t, wide, far, push, start, room, ratio in (("B_24P", 1.31, "B_16P", 0.632, 0.79, 0.0194, 0, 1.0), ("B_24P", 6.73, "B_16P", 6.001, 4.57, 0.0185, 1, 1.0),
                                                                    ("E_25P", 0.524, "E_18P", 0.382, 7.95, 0.0194, 0, 0.95))],
        tail=("B_16P", 0.61, 0, 1.0, -23.5)),
    # Three of five shots of an SKS, a little lower, with the knock of the farther microphone: a chug, not a crack.
    # Under it the fall of a G3; its blast is squared off in the recording and stays out.
    "grinder": dict(
        text="An SKS in 7.62 x 39, a little lower, with its bolt: an even, heavy chug.", ms=190,
        curve=[(9, -3), (20, -7), (34, -13), (50, -21), (65, -29), (95, -46), (140, -70), (190, -95)],
        eq=lambda x: shelf(shelf(peak_eq(x, 480, 3.0, 0.8), 160, 6.0, high=False), 3500, 2.0),
        takes=[[blast("U_14P", t, mic, ratio=0.95), blast("U_14P", t, 1 - mic, 0.5, low=400, ratio=0.95), blast("U_19P", far, 0, 0.5, low=60, high=900), body("712577", room, 0, 0.8, low=110, high=3500, ms=120, exact=True),
                action("U_14P", t, 0, lock, 12, 0.16, 34)] for t, far, lock, mic, room in ((3.58, 2.628, 59, 0, 0.128), (6.76, 8.030, 55, 1, 0.190), (13.29, 12.80, 49, 0, 0.245))],
        tail=("U_19P", 2.61, 0, 0.7, -26)),
}


# ---------------------------------------------------------------- putting it together
def build(library, gun, take):
    spec = GUNS[gun]
    n = int(SR * spec["ms"] / 1000)
    mix, moving = np.zeros(n), np.zeros(n)
    for layer in spec["takes"][take]:
        kind, ms = layer["kind"], layer["ms"]
        if kind == "shot":
            x = library.shot(layer["name"], layer["t"], layer["mic"], ms, layer.get("exact", False))
        else:
            x = library.part(layer["name"], layer["t"], layer["mic"], layer["start"], ms)
            x = fade_out(fade_in(x, 6), ms * 0.6) if kind == "echo" else fade_out(fade_in(x, 0.6), ms * 0.5)
        x = pitch(x, layer["ratio"])
        x = hp(x, layer["low"]) if layer["low"] else x
        x = norm(lp(x, layer["high"]) if layer["high"] else x)
        add(moving if kind == "part" else mix, lift(x, layer["up"]) if layer["up"] else x, layer["gain"], layer["at"])
    # The blast falls along the curve, the bolt or slide stands over it.
    return norm(spec["eq"](follow(mix, spec["curve"]))) + moving


SOFT = 10 ** (6 / 20)


def hold_down(x, most):
    """A limiter that turns the level down before a peak and lets it up again in 6 ms: it bends the level, not the wave."""
    ahead = int(SR * 0.0012)
    need = np.minimum(1, most / np.maximum(maximum_filter1d(np.abs(x), 2 * ahead + 1), 1e-9))
    gain, up, last = np.empty(len(x)), 1 - np.exp(-1 / (SR * 0.006)), 1.0
    for i, wanted in enumerate(need):
        last = wanted if wanted < last else last + (wanted - last) * up
        gain[i] = last
    return x * uniform_filter1d(gain, ahead)


def master(x, wanted):
    """Up to the wanted loudness: mostly by the limiter, the last 6 dB by rounding the peaks. Highest peak -1 dBFS."""
    x = norm(fade_out(hp(x, 32), 12))

    def render(drive):
        soft = min(drive, SOFT)
        return fade_out(norm(hp(softclip(norm(hold_down(x, soft / drive)), soft), 25), CEIL), 8)

    lo, hi = 1.0, 12.0
    y = render(lo)
    if loudness(y, 0.16) >= wanted:
        return y * 10 ** ((wanted - loudness(y, 0.16)) / 20), lo
    for _ in range(18):
        mid = (lo * hi) ** 0.5
        lo, hi = (mid, hi) if loudness(render(mid), 0.16) < wanted else (lo, mid)
    return render(lo), lo


def make_tail(library, gun):
    name, t, mic, seconds, level = GUNS[gun]["tail"]
    x = library.part(name, t, mic, 135, seconds * 1000)
    x = lp(hp(x, 110), 4200)
    x = fade_out(fade_in(lift(x, 10), 30), seconds * 600)
    return x * 10 ** ((level - loudness(x)) / 20)


def make_pump(library):
    """The Breach's pump: back and forward of a real Mossberg, their knocks where the fore end stops in the picture (ms)."""
    y = np.zeros(int(SR * 0.57))
    for start, ms, knock, at in ((1.225, 175, 80, 100), (1.62, 190, 97, 320)):
        x = library.shot("159710", start, 0, ms, exact=True)
        add(y, fade_in(fade_out(lift(hp(x, 150), 7), 60), 12), 1.0, at - knock)
    lo, hi = 1.0, 8.0
    for _ in range(18):
        mid = (lo * hi) ** 0.5
        lo, hi = (mid, hi) if loudness(softclip(norm(y), mid) * PUMP_PEAK, 0.5) < PUMP_LOUDNESS else (lo, mid)
    return softclip(norm(y), lo) * PUMP_PEAK


# ---------------------------------------------------------------- limits, files
# As loud as the pump before it, by ear and not by its highest peak.
PUMP_LOUDNESS, PUMP_PEAK = -21.6, 10 ** (-4 / 20)
# Level of a shot when the next one comes, dB under its peak: a spray stays apart and does not add up.
MOST_LEFT = -22.0


def check(gun, takes):
    faults = []
    for k, x in enumerate(takes, 1):
        left = residual_db(x, NEXT_MS[gun])
        if left > MOST_LEFT:
            faults.append(f"{gun} {k}: {left:.0f} dB left at the next shot")
        if np.abs(x).max() > CEIL + 1e-4 or abs(x[0]) > 0.004 or abs(x[-1]) > 0.002:
            faults.append(f"{gun} {k}: peak or edges")
        if abs(loudness(x, 0.16) - LOUDNESS[gun] - TAKES[k - 1]) > 0.3:
            faults.append(f"{gun} {k}: loudness {loudness(x, 0.16):.1f}")
    return faults


def write(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, x, SR, subtype="PCM_16")


def describe(gun, sources):
    """The text and sources of the shots in the gun's info.json; its cases, steam and bolt stay as they are."""
    path = os.path.join(ROOT, gun, "info.json")
    with open(path, encoding="utf-8") as f:
        info = json.load(f)
    info.update(description=GUNS[gun]["text"], sources=sources)
    if gun == "breach":
        pump = f"Freesound 159710 by {FREESOUND['159710'][1]} (CC0)"
        info["extras"]["sources"] = sorted({s for s in info["extras"]["sources"] if " 755495 " not in s} | {pump}, key=lambda s: int(s.split()[1]))
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        f.write(json.dumps(info, indent=2, ensure_ascii=False) + "\n")


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("sources")
    ap.add_argument("--gun")
    ap.add_argument("--out", default=ROOT)
    args = ap.parse_args()
    library, faults, sources = Library(args.sources), [], {}
    for gun in args.gun.split(",") if args.gun else GUNS:
        takes, library.used = [], []
        for take in range(3):
            x, drive = master(build(library, gun, take), LOUDNESS[gun] + TAKES[take])
            takes.append(x)
            write(os.path.join(args.out, gun, f"shot_{take + 1}.wav"), x)
            print(f"[shots] {gun} {take + 1}: loudness {loudness(x, 0.16):.1f}, limiter {db(drive):.1f} dB, "
                  f"{residual_db(x, NEXT_MS[gun]):.0f} dB left at the next shot, bands {np.round(band_db(x))}")
        write(os.path.join(args.out, gun, "tail.wav"), make_tail(library, gun))
        faults += check(gun, takes)
        sources[gun] = [library.guns[name] for name in library.used]
        if gun == "breach":
            write(os.path.join(args.out, gun, "pump.wav"), make_pump(library))
        if args.out == ROOT:
            describe(gun, sources[gun])
    if faults:
        raise SystemExit("[shots] over a limit: " + "; ".join(faults))
    if args.out == ROOT and not args.gun:
        write_part("Shots and their echo", [
            "Made by `scripts/audio/make_gun_shots.py` from recordings of real guns; no tone or noise is made by code.",
            "[The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library) by Ben",
            "Jaszczak and others, submitted by bart, CC0 1.0; [.357 Magnum](https://bigsoundbank.com/sound-s0438.html) by",
            "Joseph Sardin, BigSoundBank, CC0 1.0; and these from Freesound, CC0 1.0 (all pages read on 2026-12-31):",
            "; ".join(f"[{number}](https://freesound.org/s/{number}/) {author}, {what}" for number, (what, author) in FREESOUND.items()) + ".",
            "The shots of Strake are made from these.",
            "", "| Gun | Recordings |", "| --- | --- |",
            *(f"| {gun} | {'; '.join(line.replace(' (CC0)', '') for line in lines)} |" for gun, lines in sources.items())])
    print("[shots] all inside the limits")


if __name__ == "__main__":
    main()
