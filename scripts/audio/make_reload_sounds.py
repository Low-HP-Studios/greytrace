"""Build the reload cue and dry-fire sounds for every reload family.

Cuts CC0 Freesound previews into single foley events (mag release, mag in,
charging handle, bolt strokes, pump strokes, shell inserts, cylinder, feed
cover, ...), cleans them (high-pass, optional low-pass, fades) and levels each
one to a fixed peak under the shots (every shot set peaks at -1 dBFS).

Writes (48 kHz, 16-bit, mono) into <out_dir>:
    reload/<family>/<cue>_<n>.wav, reload/<family>/dryfire.wav,
    reload/<family>/reload.json, reload/common/magPouch_<n>.wav
and a reload.json in every gun folder (<out_dir>/<gun>/reload.json) that
points the gun at its family with a playback-rate tweak.
See src/game/audio/gun-sounds.ts for the JSON format.

Usage (venv with numpy, scipy, soundfile; libsndfile >= 1.1 for MP3):
    python -I scripts/audio/make_reload_sounds.py <freesound_dir> <reload_dl_dir> <out_dir>

    <freesound_dir>  D:/claude/greytrace-assets/audio/freesound          (gun set rounds 1-4)
    <reload_dl_dir>  D:/claude/greytrace-assets/audio/freesound_reload   (reload round)
    <out_dir>        public/assets/audio/weapons
"""
from __future__ import annotations

import argparse
import glob
import json
import os
from fractions import Fraction

import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfilt

SR = 48000

# Peak targets in dBFS. Every shot set peaks at -1 dBFS (hush -2.8), so these sit
# 18 to 24 dB under the shot peaks: loud mechanical hits (slap, slam, close) at
# -19, ordinary strokes at -21, small handling (release button, pouch, belt) at -24.
LOUD, MID, SOFT = -19.0, -21.0, -24.0

UPLOADERS = {
    # Reload round (freesound_reload/).
    "725397": "serøutōnin--deprivəd", "725403": "serøutōnin--deprivəd", "854460": "serøutōnin--deprivəd",
    "674743": "serøutōnin--deprivəd", "854486": "serøutōnin--deprivəd", "882671": "serøutōnin--deprivəd",
    "881371": "serøutōnin--deprivəd", "693125": "serøutōnin--deprivəd", "725402": "serøutōnin--deprivəd",
    "536231": "Rudmer_Rotteveel", "555153": "nomerodin1", "435404": "moosegravy", "386698": "tommy_mooney",
    "589848": "NoonerBear",
    # Reused from the gun set rounds (freesound/).
    "802673": "Walking.With.Microphones", "249161": "MHockett", "755495": "TotallyPhilip",
    "881369": "serøutōnin--deprivəd", "683186": "Shark_Anthony", "402790": "acidsnowflake",
}


# ---------------------------------------------------------------- helpers
def hp(x, f):
    return sosfilt(butter(2, f, "high", fs=SR, output="sos"), x)


def lp(x, f):
    return sosfilt(butter(2, f, "low", fs=SR, output="sos"), x)


def pitch(x, ratio):
    """Resampling pitch shift (ratio > 1 = higher and shorter)."""
    if abs(ratio - 1) < 1e-4:
        return x
    fr = Fraction(1 / ratio).limit_denominator(300)
    return resample_poly(x, fr.numerator, fr.denominator)


def fades(x, in_ms, out_ms):
    y = x.copy()
    n = min(len(y), max(1, int(SR * in_ms / 1000)))
    y[:n] *= 0.5 * (1 - np.cos(np.linspace(0, np.pi, n)))
    n = min(len(y), max(1, int(SR * out_ms / 1000)))
    y[-n:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, n)))
    return y


def peak_db(x):
    return 20 * np.log10(max(np.max(np.abs(x)), 1e-9))


def rms_db(x):
    return 10 * np.log10(max(np.mean(x ** 2), 1e-18))


class Sources:
    def __init__(self, folders):
        self.files = {}
        for folder in folders:
            for path in glob.glob(os.path.join(folder, "*.mp3")):
                sid = os.path.basename(path).split("_")[0]
                self.files.setdefault(sid, path)
        self.cache = {}
        self.used = set()

    def raw(self, sid):
        if sid not in self.cache:
            x, sr = sf.read(self.files[sid], always_2d=True)
            x = x.mean(1)
            if sr != SR:
                fr = Fraction(SR, sr).limit_denominator(1000)
                x = resample_poly(x, fr.numerator, fr.denominator)
            self.cache[sid] = x
        self.used.add(sid)
        return self.cache[sid]

    def seg(self, sid, t0, t1):
        x = self.raw(sid)
        return x[int(t0 * SR):int(t1 * SR)].copy()


# A layer: (source id, start s, end s, pitch ratio, gain dB, offset ms).
def L(sid, t0, t1, rate=1.0, gain_db=0.0, at_ms=0.0):
    return (sid, t0, t1, rate, gain_db, at_ms)


def V(*layers, hp_hz=90.0, lp_hz=None, fade_in_ms=2.0, fade_out_ms=25.0, target=MID):
    """One variation of a cue: layers mixed, filtered, faded and peak-levelled."""
    return {"layers": layers, "hp": hp_hz, "lp": lp_hz, "fi": fade_in_ms, "fo": fade_out_ms, "target": target}


def render(S, v):
    parts = []
    for sid, t0, t1, rate, gain_db, at_ms in v["layers"]:
        x = fades(S.seg(sid, t0, t1), 1.0, 8.0)
        x = pitch(x, rate) * 10 ** (gain_db / 20)
        parts.append((int(SR * at_ms / 1000), x))
    n = max(o + len(x) for o, x in parts)
    mix = np.zeros(n)
    for o, x in parts:
        mix[o:o + len(x)] += x
    mix = hp(mix, v["hp"])
    if v["lp"]:
        mix = lp(mix, v["lp"])
    mix = fades(mix, v["fi"], v["fo"])
    return mix * 10 ** ((v["target"] - peak_db(mix)) / 20)


# ---------------------------------------------------------------- cue specs
M16 = "725397"      # M16 empty reload, full sequence
RIFLE = "725403"    # rifle handling with magazine removals
GLOCK = "854460"    # Glock mag out/in, 3 takes
HIPOWER = "674743"  # Hi-Power mag out/in, 3 takes
SLIDE = "854486"    # small pistol slide release
SPAS = "882671"     # SPAS-12 loaded with 3 shells
REV22 = "881371"    # .22 revolver loaded round by round, cylinder shut
EJECT = "693125"    # .22 revolver ejecting
RDRY = "725402"     # rifle dry fire
VELCRO = "536231"
VPOCKET = "555153"
RUSTLE = "435404"   # shells in pockets, cloth rustle
AMMOBOX = "386698"
TAURUS = "589848"   # Taurus G2c dry trigger pulls
MAUSER = "802673"   # Mauser bolt mechanism
BROWNING = "249161"
PUMP = "755495"     # Remington 870 racking, 17 takes
M60 = "881369"      # M60 full belt reload
REVDRY = "683186"   # .357 revolver dry fire
COCK = "402790"     # revolver cocking

POUCH = [  # shared by every family: reload/common/
    V(L(VELCRO, 0.04, 0.42), L(RUSTLE, 0.02, 0.40, 1.0, -2.0, 30), lp_hz=6500, fade_out_ms=60, target=SOFT),
    V(L(VPOCKET, 0.19, 0.56), L(RUSTLE, 2.54, 2.82, 1.0, -4.0, 40), lp_hz=6500, fade_out_ms=60, target=SOFT),
    V(L(VPOCKET, 1.80, 2.16), L(RUSTLE, 3.55, 3.90, 1.0, -4.0, 20), lp_hz=6000, fade_out_ms=60, target=SOFT),
]

RIFLE_CUES = {
    "magRelease": [V(L(M16, 0.15, 0.31), fade_out_ms=20, target=SOFT)],
    "magOut": [V(L(M16, 0.40, 0.66), fade_out_ms=50)],
    "magIn": [
        V(L(M16, 2.13, 2.71), fade_in_ms=10, fade_out_ms=40),
        V(L(RIFLE, 22.99, 23.26), fade_in_ms=5, fade_out_ms=40),
        V(L(M16, 2.13, 2.71, 0.965), fade_in_ms=10, fade_out_ms=40, lp_hz=9000),
    ],
    "magSlap": [V(L(M16, 3.11, 3.42), fade_out_ms=60, target=LOUD)],
    "chargingBack": [V(L(M16, 4.10, 4.72), fade_out_ms=40)],
    "chargingForward": [V(L(M16, 4.83, 5.30), fade_out_ms=80, target=LOUD)],
}

# Bolt guns keep the rifle mag cues a touch lower and darker.
BOLT_MAG = {
    "magRelease": [V(L(M16, 0.15, 0.31, 0.96), fade_out_ms=20, target=SOFT)],
    "magOut": [V(L(M16, 0.40, 0.66, 0.96), fade_out_ms=50, lp_hz=9000)],
    "magIn": [
        V(L(M16, 2.13, 2.71, 0.95), fade_in_ms=10, fade_out_ms=40, lp_hz=9000),
        V(L(RIFLE, 22.99, 23.26, 0.95), fade_in_ms=5, fade_out_ms=40, lp_hz=9000),
    ],
}

PISTOL_CUES = {
    "magRelease": [V(L(GLOCK, 6.39, 6.46), fade_out_ms=15, target=SOFT)],
    # A release click and the mag sliding out (no floor impact).
    "magOut": [
        V(L(GLOCK, 0.27, 0.49), fade_out_ms=40),
        V(L(GLOCK, 3.50, 3.71), fade_out_ms=40),
    ],
    "magIn": [
        V(L(GLOCK, 1.85, 2.12), fade_in_ms=4, fade_out_ms=40),
        V(L(GLOCK, 4.77, 4.96), fade_in_ms=4, fade_out_ms=40),
        V(L(GLOCK, 8.02, 8.22), fade_in_ms=4, fade_out_ms=40),
    ],
    "magSlap": [V(L(HIPOWER, 2.52, 2.66), fade_out_ms=40, target=LOUD)],
    "slideRelease": [V(L(SLIDE, 0.04, 0.45), fade_out_ms=80, target=LOUD)],
}

BOLT_CUES = {
    "boltUp": [V(L(MAUSER, 0.08, 0.34), fade_out_ms=30)],
    "boltBack": [V(L(MAUSER, 0.47, 0.72), fade_out_ms=40)],
    "boltForward": [V(L(MAUSER, 0.98, 1.34), fade_out_ms=40, target=LOUD)],
    "boltDown": [V(L(MAUSER, 1.35, 1.60), fade_out_ms=40)],
    **BOLT_MAG,
}

SHOTGUN_CUES = {
    "shellInsert": [
        V(L(SPAS, 0.00, 0.40), fade_in_ms=5, fade_out_ms=50),
        V(L(SPAS, 0.70, 1.10), fade_in_ms=5, fade_out_ms=50),
        V(L(SPAS, 1.50, 1.85), fade_in_ms=5, fade_out_ms=50),
    ],
    # Each rack is back (first burst) then forward (second burst); split at the gap.
    "pumpBack": [V(L(PUMP, 0.09, 0.30), fade_out_ms=20), V(L(PUMP, 2.31, 2.52), fade_out_ms=20)],
    "pumpForward": [
        V(L(PUMP, 0.31, 0.55), fade_in_ms=3, fade_out_ms=50, target=LOUD),
        V(L(PUMP, 2.53, 2.76), fade_in_ms=3, fade_out_ms=50, target=LOUD),
    ],
}

# Six rounds dropping into the cylinder at once: single .22 inserts stacked a few
# ms apart, then a soft release click.
SPEEDLOADER = V(
    L(REV22, 12.57, 12.64), L(REV22, 11.23, 11.30, 1.0, -2.0, 9), L(REV22, 7.575, 7.65, 1.0, -3.0, 21),
    L(REV22, 14.64, 14.70, 1.0, -4.0, 34), L(REV22, 4.95, 5.07, 1.0, -3.0, 60),
    L(COCK, 0.725, 0.80, 1.15, -8.0, 210),
    lp_hz=11000, fade_out_ms=40,
)

REVOLVER_CUES = {
    "cylinderOpen": [V(L(REV22, 1.10, 1.90), fade_out_ms=60)],
    "shellsEject": [V(L(EJECT, 0.00, 0.62), fade_out_ms=60), V(L(EJECT, 0.70, 1.30), fade_out_ms=60)],
    "speedloaderIn": [SPEEDLOADER],
    "cylinderClose": [V(L(REV22, 15.98, 16.32), fade_out_ms=50, target=LOUD)],
}

HEAVY_CUES = {
    "coverOpen": [V(L(M60, 0.78, 1.08), fade_out_ms=50)],
    "boxOut": [V(L(M60, 1.28, 1.82), fade_out_ms=60)],
    "boxIn": [V(L(M60, 5.20, 5.56), L(AMMOBOX, 0.49, 0.70, 0.9, -6.0, 15), fade_out_ms=60, target=LOUD)],
    "beltLay": [V(L(M60, 2.70, 3.65), fade_in_ms=10, fade_out_ms=120, target=SOFT)],
    "coverClose": [V(L(M60, 6.45, 6.73), fade_out_ms=50, target=LOUD)],
    "chargingBack": [V(L(M16, 4.10, 4.72, 0.85), lp_hz=7000, fade_out_ms=40)],
    "chargingForward": [V(L(M16, 4.83, 5.30, 0.85), lp_hz=7000, fade_out_ms=80, target=LOUD)],
}

DRYFIRE = {
    "rifle": V(L(RDRY, 0.03, 0.20), hp_hz=300, fade_out_ms=40, target=-20),
    "pistol": V(L(TAURUS, 1.905, 2.03, 1.08), hp_hz=500, fade_out_ms=30, target=-21),
    "revolver": V(L(REVDRY, 0.03, 0.42), hp_hz=120, fade_out_ms=60, target=-18),
    "shotgun": V(L(RDRY, 0.03, 0.20, 0.78), L(REVDRY, 0.03, 0.30, 0.85, -6.0), hp_hz=120, lp_hz=6000,
                 fade_out_ms=50, target=-18),
    "boltAction": V(L(BROWNING, 1.615, 1.70), hp_hz=400, fade_out_ms=25, target=-21),
    "heavy": V(L(RDRY, 0.03, 0.20, 0.68), L(M60, 5.67, 5.75, 1.0, -4.0, 6), hp_hz=100, lp_hz=3500,
               fade_out_ms=50, target=-19),
}

FAMILIES = {
    "rifle": RIFLE_CUES,
    "pistol": PISTOL_CUES,
    "boltAction": BOLT_CUES,
    "shotgun": SHOTGUN_CUES,
    "revolver": REVOLVER_CUES,
    "heavy": HEAVY_CUES,
}

# Gun -> (family, playback-rate tweak). Smaller guns a little higher, bigger lower.
GUNS = {
    "forge": ("rifle", 1.0), "viper": ("rifle", 1.06), "hush": ("rifle", 1.03),
    "arc": ("rifle", 0.97), "tally": ("rifle", 0.94),
    "wren": ("pistol", 1.0), "hornet": ("pistol", 1.05), "lancer": ("pistol", 0.97),
    "kestrel": ("boltAction", 0.97), "pike": ("boltAction", 1.04),
    "breach": ("shotgun", 1.0),
    "anvil": ("revolver", 1.0),
    "grinder": ("heavy", 1.0),
}
# Cues a gun takes from another family: the Lancer's family has no charging handle, the
# Kestrel's no touch on the magazine.
BORROWED = {
    "lancer": {
        cue: {"files": [f"../reload/rifle/{cue}_1.wav"], "gain": 0.9} for cue in ("chargingBack", "chargingForward")
    },
    "kestrel": {"magSlap": {"files": ["../reload/rifle/magSlap_1.wav"], "gain": 1}},
}


def write(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, np.clip(x, -1, 1), SR, subtype="PCM_16")


def report(label, x):
    print(f"  {label:28} {len(x) / SR * 1000:5.0f} ms  peak {peak_db(x):6.1f} dBFS  rms {rms_db(x):6.1f} dBFS")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("freesound_dir")
    ap.add_argument("reload_dir")
    ap.add_argument("out_dir")
    args = ap.parse_args()
    S = Sources([args.reload_dir, args.freesound_dir])
    root = os.path.join(args.out_dir, "reload")

    print("common")
    pouch_files = []
    for i, v in enumerate(POUCH, 1):
        x = render(S, v)
        name = f"magPouch_{i}.wav"
        write(os.path.join(root, "common", name), x)
        report(name, x)
        pouch_files.append(f"../common/{name}")

    for family, cues in FAMILIES.items():
        print(family)
        out = os.path.join(root, family)
        for old in glob.glob(os.path.join(out, "*.wav")):
            os.remove(old)
        family_sources = set()
        manifest = {"cues": {}, "dryfire": "dryfire.wav"}
        for cue, variations in cues.items():
            files = []
            for i, v in enumerate(variations, 1):
                x = render(S, v)
                name = f"{cue}_{i}.wav"
                write(os.path.join(out, name), x)
                report(name, x)
                files.append(name)
                family_sources.update(layer[0] for layer in v["layers"])
            manifest["cues"][cue] = {"files": files, "gain": 1}
        manifest["cues"]["magPouch"] = {"files": pouch_files, "gain": 1}
        family_sources.update(layer[0] for v in POUCH for layer in v["layers"])
        x = render(S, DRYFIRE[family])
        write(os.path.join(out, "dryfire.wav"), x)
        report("dryfire.wav", x)
        family_sources.update(layer[0] for layer in DRYFIRE[family]["layers"])
        manifest["sources"] = [f"Freesound {sid} by {UPLOADERS[sid]} (CC0)" for sid in sorted(family_sources)]
        with open(os.path.join(out, "reload.json"), "w", encoding="utf-8") as f:
            json.dump(manifest, f, indent=2, ensure_ascii=False)
            f.write("\n")

    for gun, (family, rate) in GUNS.items():
        with open(os.path.join(args.out_dir, gun, "reload.json"), "w", encoding="utf-8") as f:
            json.dump({"family": family, "rate": rate, "gain": 1, **({"cues": BORROWED[gun]} if gun in BORROWED else {})}, f, indent=2)
            f.write("\n")

    print("sources used:", ", ".join(sorted(S.used)))


if __name__ == "__main__":
    main()
