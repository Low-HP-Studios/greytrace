"""Build the sounds of our own gun collections (src/game/weapons/collections/).

A collection's shots are the gun's own shots in public/assets/audio/weapons/<gun>/ (make_gun_shots.py),
a little fuller, with one click of metal as its plates settle. The click is the bolt of a real gun, cut
out of a recording; no tone and no noise is made here. Never louder than the normal gun: every shot is
set to the loudness of the one it replaces, with peaks under -1 dBFS, and the script stops when a limit
is broken.

Writes (48 kHz, 16-bit, mono) into public/assets/audio/weapons/:
    <gun>-<collection>/shot_1..3.wav, tail.wav, info.json, reload.json
    reload/<collection>/platesOpen_<n>.wav, platesClose_<n>.wav   three such clicks, one after the other
Casings, hiss and the reload cues stay the normal gun's files, named with "../<gun>/...".

Usage (venv with numpy, scipy, soundfile):
    python scripts/audio/make_collection_sounds.py <sound-sources> [--gun forge,wren] [--listen <dir>] [--out <dir>]
<sound-sources>: as for make_gun_shots.py. --gun: default every gun that has a file in collection_sounds/.
--listen writes, for each gun, one file with a spray of the normal gun and then of the collection.
--out: somewhere else, to try things.

A gun's own numbers are in collection_sounds/<collection>_<gun>.py as SPEC; no list names the guns:
    click   the recording, its shot (s), the microphone, where the click is after it and how long (ms),
            when it is heard after our shot (ms), its level and a small change of pitch
    plates  whether plates open in its reload (the two plate sounds)
    gap, shots   only for --listen: ms between two shots, and how many
"""
from __future__ import annotations

import argparse
import glob
import importlib
import json
import os
import sys

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from make_gun_shots import Library  # noqa: E402
from sound_tools import CEIL, SR, add, band_db, db, fade_in, fade_out, hp, loudness, lp, norm, pitch, shelf, softclip  # noqa: E402

ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "audio", "weapons")
COLLECTION = "strake"
SPECS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "collection_sounds")
MOST_LOUDER_DB = 0.5
MOST_BAND_DB = 6.0


def guns():
    start = os.path.join(SPECS, f"{COLLECTION}_")
    return sorted(path[len(start):-len(".py")] for path in glob.glob(f"{start}*.py"))


def read(path):
    x, rate = sf.read(path)
    assert rate == SR and x.ndim == 1, path
    return x


def metal(library, name, t, mic, start, ms, ratio=1.0, low=1100):
    """A bolt that locks, out of a recording."""
    x = hp(library.part(name, t, mic, start, ms), low)
    return pitch(norm(fade_out(fade_in(x, 0.5), ms * 0.6)), ratio)


def shot(x, spec, library):
    y = shelf(x, 220, 1.5, high=False)
    click = {**spec["click"]}
    at, level = click.pop("at"), click.pop("level")
    add(y, metal(library, **click), level, at)
    return y


def as_loud_as(y, x, extra=0.0):
    """As loud as `x`, with peaks under the ceiling of all shots."""
    window = min(0.16, len(x) / SR)
    want, gain, y = loudness(x, window) + extra, 1.0, norm(y)
    for _ in range(20):
        z = np.clip(softclip(y * gain, 1.0), -CEIL, CEIL)
        gain *= 10 ** ((want - loudness(z, window)) * 0.8 / 20)
    return fade_out(z, 6)


def after(x, ms):
    """Level of what is left after `ms`, dB: shots of a spray must stay apart."""
    return float(10 * np.log10(np.mean(x[int(SR * ms / 1000):] ** 2) + 1e-12))


# Three locks of one bolt, the Swedish K's: where they are in the recording, and how many ms after the shot.
LOCKS = ((0.312, 79.5), (3.5, 85.5), (6.73, 83.5))


def plates(library, take, gap_ms, high, ratios):
    """Small plates of metal, one after the other: higher as they shut, lower as they lift."""
    y = np.zeros(int(SR * 0.16))
    for k, ratio in enumerate(ratios):
        t, start = LOCKS[(k + take) % 3]
        add(y, metal(library, "G_31P", t, take % 2, start, 24, ratio, 700), 0.8 + 0.1 * k, k * gap_ms)
    return fade_out(lp(y, high), 20)


def write(path, x):
    sf.write(path, x, SR, "PCM_16")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("sources")
    ap.add_argument("--gun")
    ap.add_argument("--listen")
    ap.add_argument("--out", default=ROOT)
    args = ap.parse_args()
    faults = []

    library = Library(args.sources)
    shared = os.path.join(args.out, "reload", COLLECTION)
    os.makedirs(shared, exist_ok=True)
    for take in (1, 2):
        # Peaks like the other reload cues: soft handling -24, a stroke that seats -20 dBFS.
        write(os.path.join(shared, f"platesOpen_{take}.wav"), norm(plates(library, take, 34, 6500, (1.0, 0.97, 0.94)), 10 ** (-23 / 20)))
        write(os.path.join(shared, f"platesClose_{take}.wav"), norm(plates(library, take, 38, 11000, (0.98, 1.02, 1.06)), 10 ** (-20 / 20)))

    for gun in args.gun.split(",") if args.gun else guns():
        spec = importlib.import_module(f"collection_sounds.{COLLECTION}_{gun}").SPEC
        own, out = os.path.join(ROOT, gun), os.path.join(args.out, f"{gun}-{COLLECTION}")
        os.makedirs(out, exist_ok=True)
        pairs = []
        for take in (1, 2, 3):
            x = read(os.path.join(own, f"shot_{take}.wav"))
            z = as_loud_as(shot(x, spec, library), x)
            write(os.path.join(out, f"shot_{take}.wav"), z)
            pairs.append((x, z))
            louder, bands = loudness(z, 0.16) - loudness(x, 0.16), np.subtract(band_db(z), band_db(x))
            print(f"[sounds] {gun} shot {take}: {louder:+.2f} dB, peak {db(np.abs(z).max()):.1f}, after 90 ms {after(z, 90) - after(x, 90):+.1f} dB, bands {np.round(bands, 1)}")
            if abs(louder) > MOST_LOUDER_DB or np.abs(z).max() > CEIL + 1e-6 or after(z, 90) > max(after(x, 90) + 1.5, -60) or np.abs(bands).max() > MOST_BAND_DB:
                faults.append(f"{gun} shot {take}")
        own_tail = read(os.path.join(own, "tail.wav"))
        write(os.path.join(out, "tail.wav"), own_tail)

        info = json.load(open(os.path.join(own, "info.json"), encoding="utf-8"))
        elsewhere = lambda v: f"../{gun}/{v}" if isinstance(v, str) and v.endswith(".wav") else [elsewhere(e) for e in v] if isinstance(v, list) else v
        info = {key: value if key == "sources" else elsewhere(value) for key, value in info.items()}
        if "extras" in info:
            info["extras"] = {key: value if key == "sources" else elsewhere(value) for key, value in info["extras"].items()}
        info.update(name=COLLECTION.capitalize(), description="The gun's own shots with one click of a real bolt (scripts/audio/make_collection_sounds.py).")
        click = library.guns[spec["click"]["name"]]
        info["sources"] = info["sources"] + [click] * (click not in info["sources"])
        reload = json.load(open(os.path.join(own, "reload.json"), encoding="utf-8"))
        if spec["plates"]:
            reload["cues"] = {**reload.get("cues", {}), **{cue: {"files": [f"../reload/{COLLECTION}/{cue}_{n}.wav" for n in (1, 2)], "gain": 1} for cue in ("platesOpen", "platesClose")}}
        for name, data in (("info", info), ("reload", reload)):
            with open(os.path.join(out, f"{name}.json"), "w", encoding="utf-8", newline="\n") as f:
                f.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")

        if args.listen:
            os.makedirs(args.listen, exist_ok=True)
            both = []
            for shots, end in (([a for a, _ in pairs], own_tail), ([b for _, b in pairs], own_tail)):
                line = np.zeros(int(SR * (spec["gap"] * spec["shots"] / 1000 + 1.8)))
                for i in range(spec["shots"]):
                    add(line, shots[i % 3] * 0.7, 1, i * spec["gap"])
                add(line, end * 0.7, 1, (spec["shots"] - 1) * spec["gap"])
                both.append(line)
            write(os.path.join(args.listen, f"{gun}-normal-then-{COLLECTION}.wav"), np.clip(np.concatenate(both), -1, 1))
    if faults:
        raise SystemExit("[sounds] over a limit: " + ", ".join(faults))
    print("[sounds] all inside the limits")


if __name__ == "__main__":
    main()
