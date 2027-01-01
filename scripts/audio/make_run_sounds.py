"""Make the sounds of a run on a movement map: a checkpoint, the finish and a fall. All recordings, no tones.

A checkpoint is the latch of a carabiner that snaps shut, an octave down, so that it is a firm click and not a tinkle.
The finish is a blow on a sheet of metal under two of these latches. A fall is clothes that pull tight and the
air of a swung stick, slowed down: there is no recording of water on record here, so it makes no splash.

Sources (all CC0, not in the repo), <sound-sources>/freesound:
    854142 oldome, carabiner                262516 stereo-surgeon, metal sheet hit
    465299 SoftDistortionFX, concrete footsteps (the low weight under the checkpoint)
    719963 Kinoton, grab leather, soft      181906 CapsLok, short swooshes 2 (a stick)

Writes public/assets/audio/moves/run.flac, 48 kHz, mono, at the level it is played at: slots of SLOT, in the
order of KINDS. Both are repeated in src/game/audio/moves-sounds.ts (tests/real-sounds.test.mjs).

Usage (Python with numpy, scipy, soundfile):
    python scripts/audio/make_run_sounds.py <sound-sources> [--out <dir>]
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from make_hit_sounds import level, report  # noqa: E402
from make_move_sounds import boot, leather, rush  # noqa: E402
from recordings import ASSETS, Recordings, write_sheet  # noqa: E402
from sound_tools import SR, add, decay, fade_out, lp, pitch, shelf  # noqa: E402

SLOT = 0.9
KINDS = (("gate", 3), ("finish", 2), ("fall", 2))
# Loudest 160 ms, before the volume of the steps and moves.
LOUD = {"gate": -25.0, "finish": -21.0, "fall": -27.0}

LATCHES = (4.08, 12.14, 34.49, 18.52)


def latch(R, at, ratio, high=7000):
    x = pitch(R.cut("854142", at, 120, low=250), ratio)
    return shelf(lp(x, high), 900, 4.0, high=False)


def gate(R, k):
    mix = np.zeros(int(SR * 0.3))
    add(mix, latch(R, LATCHES[k], 0.5))
    # The weight of what it holds: without it the click is thin.
    add(mix, lp(decay(boot(R, (42.252, 9.212, 58.744)[k], 160, 0.9), 40, 30), 420), 0.5)
    # The tongue falls into its place.
    add(mix, latch(R, LATCHES[(k + 1) % 3], 0.42, 4500), 0.45, 46)
    return fade_out(decay(mix, 90, 60), 90)


def finish(R, k):
    mix = np.zeros(int(SR * 0.85))
    sheet = lp(pitch(R.cut("262516", 0.0, 900, low=90, find=False), (0.8, 0.76)[k]), 3200)
    add(mix, decay(sheet, 60, 190), 0.9)
    add(mix, latch(R, LATCHES[k], 0.5), 0.55)
    add(mix, latch(R, LATCHES[k + 2], 0.56), 0.5, 120)
    return fade_out(mix, 300)


def fall(R, k):
    mix = np.zeros(int(SR * 0.5))
    add(mix, rush(R, (1.94, 10.76)[k], 0.5, 2200), 1.0)
    add(mix, leather(R, (3.33, 9.35)[k], 260), 0.22, 60)
    return fade_out(mix, 200)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("sources")
    ap.add_argument("--out", default=ASSETS)
    args = ap.parse_args()
    R = Recordings(os.path.join(args.sources, "freesound"))
    makers = {"gate": gate, "finish": finish, "fall": fall}
    sheet, faults = [], []
    for name, count in KINDS:
        takes = [level(makers[name](R, k), LOUD[name], 0.16, -5.0) for k in range(count)]
        faults += [fault for fault in report(name, takes) if not (name == "fall" and "late" in fault)]
        sheet += takes
    write_sheet(os.path.join(args.out, "moves", "run.flac"), sheet, SLOT)
    if faults:
        raise SystemExit("[run] over a limit: " + "; ".join(faults))


if __name__ == "__main__":
    main()
