"""Make what a bullet does when it arrives, and what a case does: hits, the kill "Real", walls, cases. All recordings.

A target is a machine of metal plates. A hit is a sheet of metal struck once, cut short, with the first
edge of a tool box over it: a dry tick that is gone before the next round of a spray. A kill is heavier:
scrap falling, and right after it the short clatter of a dropped tool box. A bullet on concrete is a
stone on concrete, one on metal the edge of the tool box behind a filter. Nothing here is made by code:
no tone, no noise, only cuts, filters, levels and small changes of pitch.

Sources (all CC0, not in the repo), <sound-sources>/freesound:
    262516 stereo-surgeon, metal sheet hit        556648 Nox_Sound, toolbox metal drop
    587443 SamsterBirdies, scrap metal dropping   321477 DSLRguide, concrete hit
    834236 barryshamir, bullet casings falling
and for the cases of rifles, the shells and the links those of make_gun_extras.py, <older-sources>.

Writes FLAC, 48 kHz, 16 bit, mono, at the level they are played at, into public/assets/audio:
    hits.flac               4 hits and 3 on the head, in slots of HIT_SLOT
    walls.flac              3 on concrete and 3 on metal, in slots of HIT_SLOT
    kills/real_1..3, real_head_1..2.flac
    weapons/cases/<kind>.flac   pistol, rifle, shell, link: takes in slots of CASE_SLOT
Slots and counts are repeated in src/game/audio/hit-sounds.ts and case-sounds.ts (tests/real-sounds.test.mjs).

Usage (Python with numpy, scipy, soundfile):
    python scripts/audio/make_hit_sounds.py <sound-sources> <older-sources> [--out <dir>]
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from make_gun_extras import EXTRAS, UPLOADERS, Sources, make_casing_set, make_links  # noqa: E402
from source_list import write_part  # noqa: E402
from recordings import ASSETS, Recordings, write_flac, write_sheet  # noqa: E402
from sound_tools import SR, add, band_db, db, decay, fade_out, hp, loudness, lp, norm, peak_eq, pitch, shelf, softclip  # noqa: E402

HIT_SLOT = 0.2
CASE_SLOT = 0.95
# Loudest 160 ms, as heard: the hit is as loud as the one before it was in the game.
HIT, HEAD_HIT = -28.5, -27.5
WALL = {"concrete": -34.0, "metal": -36.0}
# Over 400 ms, as all kill sounds (make_kill_sounds.py).
KILL, HEAD_KILL = -25.0, -24.0
HIT_PEAK, KILL_PEAK = -9.0, -8.5


def level(x, wanted, window, most_peak):
    """To the wanted loudness. What stands over `most_peak` is rounded off, never more than 6 dB of it."""
    x = norm(x)
    for drive in np.geomspace(1, 2, 13):
        y = norm(hp(softclip(x, drive), 30)) if drive > 1 else x
        y = y * 10 ** ((wanted - loudness(y, window)) / 20)
        if db(np.abs(y).max()) <= most_peak:
            break
    return y


def tick(R, at, ms=22, low=1500):
    """Only the first edge of a dropped tool box."""
    return hp(R.cut("556648", at, ms, fade=ms * 0.8), low)


# ---------------------------------------------------------------- hits
# The microphone of the sheet, its pitch, where the edge over it is (s), and how loud.
HITS = [(0, 1.0, 5.595, 0.55), (1, 0.97, 6.957, 0.5), (0, 0.95, 14.247, 0.55), (1, 1.03, 10.785, 0.5)]
HEAD_HITS = [(1, 1.06, 6.812, 0.75), (0, 1.05, 7.59, 0.75), (1, 1.02, 8.96, 0.75)]


def make_hit(R, mic, ratio, at, edge, head):
    n = int(SR * (0.125 if head else 0.14))
    mix = np.zeros(n)
    # The sheet rings for 0.2 s by itself; here the hand is on it.
    plate = decay(pitch(R.cut("262516", 0.0, 170, mic, low=90, find=False), ratio), 6, 15 if head else 19)
    add(mix, lp(plate, 6500, 1))
    add(mix, tick(R, at), edge)
    x = peak_eq(mix, 3400, -3.0, 0.7)                    # where ears are most tender
    x = peak_eq(x, 420, 3.0, 0.8)                        # the plate
    x = shelf(x, 4500, -2.0 if head else -4.0)
    return fade_out(hp(x, 130 if head else 100), 45)


# ---------------------------------------------------------------- kills
# Scrap: where (s), its pitch. Tool box: where (s), its pitch, when it starts (ms). Edge on top: where (s).
KILLS = [((3.336, 0.96), (9.055, 1.0, 62), 5.595), ((12.512, 0.98), (7.03, 1.0, 58), 14.247), ((3.336, 1.0), (14.495, 0.96, 66), 10.46)]
HEAD_KILLS = [((3.336, 1.05), (10.66, 1.04, 48), 7.59), ((12.512, 1.05), (5.668, 1.05, 52), 6.812)]


def make_kill(R, scrap, box, at, head):
    n = int(SR * 0.32)
    mix = np.zeros(n)
    where_from, ratio = scrap
    add(mix, lp(decay(pitch(R.cut("587443", where_from, 200, low=60), ratio), 14, 26), 5200 if head else 3800, 1))
    # The push of something heavy: the low part of the same fall.
    add(mix, lp(decay(R.cut("587443", 8.095, 200, 0, low=60), 25, 34), 320), 0.5 if head else 0.75)
    where, ratio, start = box
    add(mix, decay(pitch(R.cut("556648", where, 270, low=160, fade=130), ratio), 60, 75), 0.5, start)
    add(mix, tick(R, at), 0.7 if head else 0.4)
    x = peak_eq(peak_eq(mix, 3400, -3.0, 0.7), 260, 3.0, 0.8)
    if where_from == 12.512:
        x = shelf(x, 1600, 4.0)  # this fall is duller than the other
    return fade_out(shelf(x, 5000, 1.5 if head else -3.0), 110)


# ---------------------------------------------------------------- walls
# Where (s), the pitch, how much of the crumbs (dB).
CONCRETE = [(0.0165, 1.0, 6), (0.0875, 1.05, 11), (0.0165, 1.06, 6)]
METAL = [(6.812, 1.0, 0), (5.595, 0.97, 0), (7.59, 0.94, 0)]


def make_wall(R, surface, at, ratio, crumbs):
    if surface == "concrete":
        x = decay(pitch(R.cut("321477", at, 68, low=180, fade=30), ratio), 10, 22)
        # Crumbs: the same knock without its body.
        return fade_out(shelf(peak_eq(x, 1100, -4.0, 0.8), 2500, crumbs), 25)
    x = decay(pitch(R.cut("556648", at, 80, low=350, fade=40), ratio), 6, 18)
    return fade_out(lp(peak_eq(x, 3400, -3.0, 0.7), 6000), 30)


# ---------------------------------------------------------------- cases
# 834236: one small case on concrete, dropped five times. Its ring lies at 11 kHz, the rest is lifted to it.
PISTOL = [(0.072, 1.0), (1.87, 1.0), (3.275, 0.97), (8.195, 1.0), (12.52, 0.96)]
PISTOL_LOUD, CASE_PEAK = -31.0, 10 ** (-15 / 20)

# The older recordings: number, which of its events, pitch, seconds.
RIFLE = [("210102", 3, 0.95, 0.85), ("210102", 0, 1.0, 0.8), ("210102", 7, 0.94, 0.8), ("490309", 2, 0.94, 0.7)]
SHELL = [("seg", "620929", 0.07, 1.0, 0.45), ("205126", 2, 0.94, 0.55), ("205126", 3, 0.95, 0.55)]
CASE_FROM = {"pistol": ["834236"], "rifle": ["210102", "490309"], "shell": ["205126", "620929"], "link": ["881369"]}


def case_credits():
    link = lambda number: f"[{number}](https://freesound.org/s/{number}/) {UPLOADERS[number]}"
    return [
        "Listed and made by `scripts/audio/make_hit_sounds.py`, one file for each kind of case. Every recording is CC0 1.0.",
        "The recordings of the cases of one gun in the table above are those of its older files, which are gone.",
        "",
        "| File | Recordings |",
        "| --- | --- |",
        *(f"| {kind} | {', '.join(map(link, numbers))} |" for kind, numbers in CASE_FROM.items()),
    ]


def make_cases(R, old):
    """Rifles, shells and links are the recordings the guns had before: brass on concrete, hulls, the belt of an M60."""
    pistol = []
    for at, ratio in PISTOL:
        x = pitch(R.cut("834236", at, 560, 0, low=900, fade=140), ratio)
        x = shelf(peak_eq(peak_eq(x, 1850, 6.0, 1.2), 5000, 9.0, 0.6), 9000, -13.0)
        # The first knock stands far over the bounces: rounded, or one hears only a click.
        x = norm(softclip(norm(x), 3.0))
        pistol.append(fade_out(x * min(CASE_PEAK, 10 ** ((PISTOL_LOUD - loudness(x)) / 20)), 20))
    return {
        "pistol": pistol,
        "rifle": make_casing_set(old, {**EXTRAS["tally", "c"], "loud": -29.0, "casings": RIFLE, "cascade": None})[0],
        "shell": make_casing_set(old, {**EXTRAS["breach", "a"], "casings": SHELL})[0],
        "link": make_links(old, EXTRAS["grinder", "a"])[:3],
    }


# ---------------------------------------------------------------- limits
def likeness(a, b):
    """1: the same wave. The highest agreement of two takes within 5 ms of each other."""
    n, k = max(len(a), len(b)), int(SR * 0.005)
    a, b = np.pad(a, (0, n - len(a))), np.pad(b, (0, n - len(b)))
    both = np.fft.irfft(np.fft.rfft(a, 2 * n) * np.conj(np.fft.rfft(b, 2 * n)))
    return float(np.abs(np.concatenate([both[:k], both[-k:]])).max() / np.sqrt((a ** 2).sum() * (b ** 2).sum()))


def report(name, takes):
    faults = []
    for k, x in enumerate(takes, 1):
        first = np.abs(x) > 0.5 * np.abs(x).max()
        spectrum = np.abs(np.fft.rfft(x)) ** 2
        middle = (spectrum * np.fft.rfftfreq(len(x), 1 / SR)).sum() / spectrum.sum()
        print(f"[hits] {name} {k}: {len(x) / SR * 1000:.0f} ms, peak {db(np.abs(x).max()):.1f}, loud {loudness(x, 0.16):.1f} / {loudness(x):.1f}, "
              f"half its peak after {np.argmax(first) / SR * 1000:.1f} ms, middle {middle:.0f} Hz, bands {np.round(np.array(band_db(x)) - max(band_db(x)))}, "
              f"like the others {max([likeness(x, y) for j, y in enumerate(takes, 1) if j != k], default=0):.2f}")
        if abs(x[0]) > 0.003 or abs(x[-1]) > 0.001:
            faults.append(f"{name} {k}: a click at an edge")
        if np.argmax(first) > SR * 0.02:
            faults.append(f"{name} {k}: comes late")
    return faults


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("sources")
    ap.add_argument("older")
    ap.add_argument("--out", default=ASSETS)
    args = ap.parse_args()
    R = Recordings(os.path.join(args.sources, "freesound"))
    path = lambda *parts: os.path.join(args.out, *parts)

    body = [level(make_hit(R, *spec, head=False), HIT, 0.16, HIT_PEAK) for spec in HITS]
    head = [level(make_hit(R, *spec, head=True), HEAD_HIT, 0.16, HIT_PEAK) for spec in HEAD_HITS]
    faults = report("hit", body) + report("head hit", head)
    write_sheet(path("hits.flac"), body + head, HIT_SLOT)

    for name, specs, is_head, wanted in (("real", KILLS, False, KILL), ("real_head", HEAD_KILLS, True, HEAD_KILL)):
        takes = [level(make_kill(R, *spec, head=is_head), wanted, 0.4, KILL_PEAK) for spec in specs]
        faults += report(name, takes)
        for k, x in enumerate(takes, 1):
            write_flac(path("kills", f"{name}_{k}.flac"), x)

    walls = []
    for surface, specs in (("concrete", CONCRETE), ("metal", METAL)):
        takes = [level(make_wall(R, surface, *spec), WALL[surface], 0.16, -14.0) for spec in specs]
        faults += report(surface, takes)
        walls += takes
    write_sheet(path("walls.flac"), walls, HIT_SLOT)

    for kind, takes in make_cases(R, Sources(args.older)).items():
        faults += report(kind, takes)
        write_sheet(path("weapons", "cases", f"{kind}.flac"), takes, CASE_SLOT)
    if args.out == ASSETS:
        write_part("Cases and belt links on hard ground, all guns (`cases/`)", case_credits())
    if faults:
        raise SystemExit("[hits] over a limit: " + "; ".join(faults))


if __name__ == "__main__":
    main()
