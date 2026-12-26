"""Build the sounds of our own gun collections (src/game/weapons/collections/).

A collection's shots are made from the gun's own shots in public/assets/audio/weapons/<gun>/ (their
CC0 sources are named in that folder's info.json) and from tones and clicks made here: no new source.
The gun's crack, a full short push under it, a ring of struck plates that dies fast, and small ticks
as the plates settle. Fuller than the normal gun, never louder: every file is set to the loudness of
the one it replaces, with peaks under -1 dBFS, and the script stops when a limit is broken.

Writes (48 kHz, 16-bit, mono) into public/assets/audio/weapons/:
    <gun>-<collection>/shot_1..3.wav, tail.wav, info.json, reload.json
    reload/<collection>/platesOpen_<n>.wav, platesClose_<n>.wav
Casings, hiss and the reload cues stay the normal gun's files, named with "../<gun>/...".

Usage (venv with numpy, scipy, soundfile):
    python scripts/audio/make_collection_sounds.py [--gun forge,wren] [--listen <dir>] [--out <dir>]
--gun: default every gun that has a file in collection_sounds/. --listen writes, for each gun, one file
with a spray of the normal gun and then of the collection. --out: somewhere else, to try things.

A gun's own numbers are in collection_sounds/<collection>_<gun>.py as SPEC; no list names the guns:
    modes   the ring of the plates: (Hz, ms, level) each; low and long for a heavy gun
    body    how much of the gun's own low part stays, and for how many ms
    sub     the push under it: from Hz, to Hz, ms; push: its level
    ticks   when the plates settle, ms
    action  where the gun's own bolt or slide is heard after the shot, ms from and to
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
from scipy.signal import fftconvolve

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from make_review_sounds import (CEIL, SR, add, band_db, bp, click, db, decay, fade_in, fade_out, fit, hp,  # noqa: E402
                                loudness, lp, norm, softclip, sub_sweep, t_axis)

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


def shot(x, spec, take, rng):
    n, t = len(x), t_axis(len(x))
    level, ring_ms = spec["body"]
    y = decay(hp(x, 1100), 7, 36) * 1.1 + decay(bp(x, 90, 2600), 8, ring_ms) * level
    plates = sum(l * np.sin(2 * np.pi * f * (1 + 0.012 * (take - 1)) * t + 0.3 * i) * np.exp(-t * 1000 / tau)
                 for i, (f, tau, l) in enumerate(spec["modes"]))
    f0, f1, tau = spec["sub"]
    y += 0.26 * fade_in(plates, 0.8) + spec["push"] * fit(sub_sweep(f0, f1, tau, 120), n)
    for k, ms in enumerate(spec["ticks"]):
        add(y, bp(click(rng, tau_ms=1.6, lo=2600, hi=7600, dur_ms=9), 2500 + 500 * k, 7800), 0.3 - 0.06 * k, ms + rng.uniform(-1, 1))
    # The gun's own action, back at half its level: it gives a spray its rhythm.
    a, b = (int(SR * ms / 1000) for ms in spec["action"])
    if n > b:
        own = fade_out(fade_in(hp(x, 1500)[a:b], 2), 8)
        y[a:b] += 0.5 * own
    return y


def tail(x, spec):
    n, t = len(x), t_axis(9600)
    y = hp(lp(x, 6500), 120)
    ring = fftconvolve(hp(x, 250), sum(l * np.sin(2 * np.pi * f * t) * np.exp(-t * 1000 / (tau * 3)) for f, tau, l in spec["modes"][:3]))[:n]
    y += 0.4 * ring * np.sqrt(np.mean(y ** 2) / (np.mean(ring ** 2) + 1e-12))
    return decay(y, 160, n / SR * 1000 * 0.42)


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


def plates(order, gap_ms, level, rng):
    """Small plates of metal, one after the other: rising as they shut, falling as they lift."""
    y, t = np.zeros(int(SR * 0.22)), t_axis(int(SR * 0.07))
    for k, f in enumerate(order):
        tone = sum(l * np.sin(2 * np.pi * f * m * t) * np.exp(-t * 1000 / (11 / m ** 0.5)) for m, l in ((0.5, 0.5), (1, 1), (1.63, 0.5), (2.76, 0.3)))
        add(y, fade_in(tone, 0.4), level, k * gap_ms)
        add(y, bp(click(rng, tau_ms=0.8, lo=2500, hi=9000), 2500, 8000), level * 0.6, k * gap_ms)
    return fade_out(y, 20)


def write(path, x):
    sf.write(path, x, SR, "PCM_16")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--gun")
    ap.add_argument("--listen")
    ap.add_argument("--out", default=ROOT)
    args = ap.parse_args()
    faults = []

    rng = np.random.default_rng(3)
    shared = os.path.join(args.out, "reload", COLLECTION)
    os.makedirs(shared, exist_ok=True)
    for take, pitch in enumerate((1.0, 1.04), 1):
        # Peaks like the other reload cues: soft handling -24, a stroke that seats -20 dBFS.
        write(os.path.join(shared, f"platesOpen_{take}.wav"), norm(plates([f * pitch for f in (760, 640, 560)], 34, 0.6, rng), 10 ** (-23 / 20)))
        write(os.path.join(shared, f"platesClose_{take}.wav"), norm(plates([f * pitch for f in (560, 700, 880)], 38, 1.0, rng), 10 ** (-20 / 20)))

    for gun in args.gun.split(",") if args.gun else guns():
        spec, rng = importlib.import_module(f"collection_sounds.{COLLECTION}_{gun}").SPEC, np.random.default_rng(7)
        own, out = os.path.join(ROOT, gun), os.path.join(args.out, f"{gun}-{COLLECTION}")
        os.makedirs(out, exist_ok=True)
        pairs = []
        for take in (1, 2, 3):
            x = read(os.path.join(own, f"shot_{take}.wav"))
            z = as_loud_as(shot(x, spec, take, rng), x)
            write(os.path.join(out, f"shot_{take}.wav"), z)
            pairs.append((x, z))
            louder, bands = loudness(z, 0.16) - loudness(x, 0.16), np.subtract(band_db(z), band_db(x))
            print(f"[sounds] {gun} shot {take}: {louder:+.2f} dB, peak {db(np.abs(z).max()):.1f}, after 90 ms {after(z, 90) - after(x, 90):+.1f} dB, bands {np.round(bands, 1)}")
            if abs(louder) > MOST_LOUDER_DB or np.abs(z).max() > CEIL + 1e-6 or after(z, 90) > after(x, 90) or np.abs(bands).max() > MOST_BAND_DB:
                faults.append(f"{gun} shot {take}")
        own_tail = read(os.path.join(own, "tail.wav"))
        new_tail = as_loud_as(tail(own_tail, spec), own_tail, -1.0)
        write(os.path.join(out, "tail.wav"), new_tail)
        print(f"[sounds] {gun} tail: {loudness(new_tail, 0.4) - loudness(own_tail, 0.4):+.2f} dB")

        info = json.load(open(os.path.join(own, "info.json"), encoding="utf-8"))
        elsewhere = lambda v: f"../{gun}/{v}" if isinstance(v, str) and v.endswith(".wav") else [elsewhere(e) for e in v] if isinstance(v, list) else v
        info = {key: value if key == "sources" else elsewhere(value) for key, value in info.items()}
        if "extras" in info:
            info["extras"] = {key: value if key == "sources" else elsewhere(value) for key, value in info["extras"].items()}
        info.update(name=COLLECTION.capitalize(), description="Made from the gun's own shots and tones of our own (scripts/audio/make_collection_sounds.py).")
        reload = json.load(open(os.path.join(own, "reload.json"), encoding="utf-8"))
        if spec["plates"]:
            reload["cues"] = {**reload.get("cues", {}), **{cue: {"files": [f"../reload/{COLLECTION}/{cue}_{n}.wav" for n in (1, 2)], "gain": 1} for cue in ("platesOpen", "platesClose")}}
        for name, data in (("info", info), ("reload", reload)):
            with open(os.path.join(out, f"{name}.json"), "w", encoding="utf-8", newline="\n") as f:
                f.write(json.dumps(data, indent=2, ensure_ascii=False) + "\n")

        if args.listen:
            os.makedirs(args.listen, exist_ok=True)
            both = []
            for shots, end in (([a for a, _ in pairs], own_tail), ([b for _, b in pairs], new_tail)):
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
