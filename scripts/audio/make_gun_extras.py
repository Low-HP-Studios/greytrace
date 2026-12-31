"""Build what the guns leave and move besides the shot: cases, belt links, steam, bolts, the pump, the
Anvil's cylinder. All from CC0 Freesound recordings (audio/weapons/SOURCES.md), cut, filtered and
levelled; nothing is made by code. The shots themselves, and the pump the
Breach has in the game, are made by scripts/audio/make_gun_shots.py.

Writes for every option of the review page (<gun>/<a, b or c>): casing_1..6.wav, casing_cascade.wav,
hiss_short.wav, hiss_long.wav, and where the gun has them bolt.wav, pump.wav, cyl_1..3.wav and
link_1..4.wav (48 kHz, 16-bit, mono), listed under "extras" in its info.json (forge/c is the fixed
reference set). scripts/weapons/promote_picks.py brings the picked ones into the game.

Usage (venv with numpy, scipy, soundfile; libsndfile >= 1.1 for MP3):
    python scripts/audio/make_gun_extras.py <freesound_dir> <out_dir> [--gun grinder] [--inspect]

    <freesound_dir>  e.g. D:/claude/greytrace-assets/audio/freesound
    <out_dir>        e.g. review/assets/sounds   (gets <gun>/<option>/...)
"""
from __future__ import annotations

import argparse
import glob
import json
import os
import sys
from fractions import Fraction

import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d
from scipy.signal import resample_poly

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sound_tools import (SR, add, band_db, bp, db, decay, fade_in, fade_out, fit, hp, loudness, lp,  # noqa: E402
                         norm, peak_eq, pitch, shelf, softclip, t_axis)

UPLOADERS = {
    "855655": "serøutōnin--deprivəd", "855842": "serøutōnin--deprivəd",
    "882374": "serøutōnin--deprivəd", "881733": "serøutōnin--deprivəd",
    "855653": "serøutōnin--deprivəd", "855652": "serøutōnin--deprivəd",
    "371041": "morganpurkis", "391847": "morganpurkis", "388054": "morganpurkis",
    "385812": "morganpurkis", "556533": "Uberproduktion", "828786": "areniporgen",
    "386745": "ken788", "668348": "DeltaCode", "731942": "DledeSOUND",
    "734096": "modusmogulus", "541164": "Resaural", "486077": "craigsmith",
    "732089": "GammaGool",
    # Round 2: shell casings and barrel hiss.
    "210102": "GrayJoy", "490309": "Nox_Sound", "834236": "barryshamir", "337236": "Anthousai",
    "318964": "GryffDavid", "205126": "Danwardvs", "460859": "MPierluissi", "347603": "NicJonesAudio",
    "581083": "magnuswaker", "234782": "wubitog", "398077": "SukritSen", "675575": "craigsmith",
    "457294": "brunoboselli", "862443": "bassimat",
    # Round 2 guns: Anvil (revolver), Viper (SMG), Kestrel (bolt-action sniper).
    "683175": "Shark_Anthony", "683186": "Shark_Anthony", "675641": "craigsmith", "541818": "Nox_Sound",
    "795318": "Guy_Personface", "402790": "acidsnowflake", "431838": "moosegravy",
    "802673": "Walking.With.Microphones", "249161": "MHockett", "706404": "AlexCoover", "204204": "Danwardvs",
    "740896": "areniporgen", "390663": "morganpurkis", "417689": "SuperPhat", "676588": "hyperix6",
    # Round 3 guns: Hornet (machine pistol), Lancer (burst pistol), Hush (suppressed SMG), Breach (pump shotgun).
    "702672": "areniporgen", "159710": "AnthonyChan0", "660299": "hyperix6", "486060": "craigsmith",
    "755495": "TotallyPhilip", "449614": "dasBUTCHER84", "796560": "Guy_Personface", "620929": "Metrolynn",
    "828790": "areniporgen", "693855": "areniporgen", "242846": "mnslugger20", "867604": "Biro2131",
    "159708": "AnthonyChan0",
    # Round 4 guns: Arc (bullpup rifle), Tally (marksman rifle), Pike (light bolt sniper), Grinder (belt-fed).
    "486053": "craigsmith", "417688": "SuperPhat", "165809": "sidohzen", "881369": "serøutōnin--deprivəd",
    "712577": "areniporgen", "764954": "Christian.Combrinck", "883067": "serøutōnin--deprivəd",
    "385785": "Rijam", "696023": "areniporgen", "416417": "SuperPhat",
}


def credit(sid: str) -> str:
    return f"Freesound {sid} by {UPLOADERS[sid]} (CC0)"


# ---------------------------------------------------------------- sources
class Sources:
    def __init__(self, folder):
        self.folder = folder
        self.cache = {}
        self.used = None

    def raw(self, sid):
        if sid not in self.cache:
            hits = glob.glob(os.path.join(self.folder, sid + "_*.mp3"))
            if not hits:
                raise FileNotFoundError(f"no source {sid} in {self.folder}")
            x, sr = sf.read(hits[0], always_2d=True)
            if x.shape[1] > 1:
                c = np.corrcoef(x[:, 0], x[:, 1])[0, 1]
                # Poorly correlated stereo combs when summed: keep the louder side.
                m = x.mean(1) if c > 0.5 else x[:, int(np.argmax((x ** 2).sum(0)))]
            else:
                m = x[:, 0]
            if sr != SR:
                fr = Fraction(SR, sr)
                m = resample_poly(m, fr.numerator, fr.denominator)
            m = np.concatenate([np.zeros(int(0.02 * SR)), m])
            self.cache[sid] = (norm(m), self.onsets(m))
        return self.cache[sid]

    @staticmethod
    def onsets(m):
        w = int(SR * 0.004)
        nb = len(m) // w
        r = np.sqrt(np.mean(m[:nb * w].reshape(nb, w) ** 2, axis=1)) + 1e-7
        top = r.max()
        out, last = [], -10 ** 9
        for i in range(2, nb):
            # A shot: loud block after a quieter one, at least 300 ms after the previous shot.
            if r[i] > 0.25 * top and r[i - 2] < 0.5 * r[i] and (i - last) * w > 0.3 * SR:
                lo, hi = max(0, (i - 2) * w), min(len(m), i * w + int(0.03 * SR))
                seg = np.abs(m[lo:hi])
                k = lo + int(np.argmax(seg > 0.4 * seg.max()))  # leading edge of the blast
                stop = max(0, k - 48)
                while k > stop and m[k] * m[k - 1] > 0:
                    k -= 1
                out.append(k)
                last = i
        if not out:  # slow-building recordings (the forest tail)
            out = [int(np.argmax(np.abs(m) > 0.03 * np.max(np.abs(m))))]
        return out

    def events(self, sid, gap_s=0.2):
        """Separate sound events (e.g. single casing drops) as (start, end) sample ranges."""
        m, _ = self.raw(sid)
        w = int(SR * 0.01)
        nb = len(m) // w
        r = np.sqrt(np.mean(m[:nb * w].reshape(nb, w) ** 2, axis=1))
        thr = max(4 * np.percentile(r, 20), 0.012)
        out, start, quiet = [], None, 0
        for i in range(nb):
            if r[i] > thr:
                if start is None:
                    start = i
                quiet = 0
            elif start is not None:
                quiet += 1
                if quiet * w >= gap_s * SR:
                    out.append((start * w, (i - quiet + 1) * w))
                    start = None
        if start is not None:
            out.append((start * w, nb * w))
        return [(a, b) for a, b in out if b - a > 0.08 * SR]

    def event(self, sid, k, max_s=None):
        """The k-th event, starting on its first transient, peak-normalised."""
        if self.used is not None:
            self.used.add(sid)
        m, _ = self.raw(sid)
        a, b = self.events(sid)[k]
        a = max(0, a - int(0.012 * SR))
        seg = np.abs(m[a:b])
        a += int(np.argmax(seg > 0.25 * seg.max()))  # skip any faint lead-in
        if max_s:
            b = min(b, a + int(SR * max_s))
        return norm(m[a:b].copy())

    def seg(self, sid, t0, dur):
        """A stretch of the recording by file time (seconds), peak-normalised."""
        if self.used is not None:
            self.used.add(sid)
        m, _ = self.raw(sid)
        a = int((t0 + 0.02) * SR)  # raw() prepends 20 ms of silence
        return norm(fit(m[a:a + int(dur * SR)], int(dur * SR)))

    def shot(self, sid, k=0, dur=0.45):
        """Slice starting at the k-th detected shot onset, peak-normalised."""
        if self.used is not None:
            self.used.add(sid)
        m, ons = self.raw(sid)
        o = ons[k % len(ons)]
        return norm(fit(m[o:o + int(SR * dur)], int(SR * dur)))


# ---------------------------------------------------------------- extras: casings and barrel hiss
# (source id, event index, pitch ratio, max seconds, soft-clip drive) - one rifle casing each.
# The drive lifts the bounces and ring of sparse takes towards the first hit. The bright close
# recordings are pitched down so the ring sits where a rifle casing's does.
CASINGS = [
    ("210102", 3, 0.95, 0.85, 3.0),
    ("210102", 0, 1.00, 0.80, 3.0),
    ("210102", 7, 0.92, 0.80, 3.0),
    ("490309", 2, 0.72, 0.70, 1.0),
    ("318964", 18, 0.85, 0.85, 3.0),
    ("490309", 0, 0.70, 0.88, 1.0),
]
CASING_LOUDNESS = -29.0          # common loudness target ...
CASING_PEAK_DB = (-18.0, -14.0)  # ... as long as the peak stays in this range


def casing_polish(x, peak_db, hold_s, fade_ms):
    """peak_db None = level by loudness, clamped to CASING_PEAK_DB."""
    """Shared casing chain: remove handling thumps, add high-mid presence, fade the room out."""
    n = len(x)
    x = lp(hp(x, 700), 14000)
    x = shelf(peak_eq(x, 4500, 3.0, 0.8), 9000, -4.0)
    t = t_axis(n)
    x = x * np.exp(-np.maximum(t - hold_s, 0) / max(0.05, (n / SR - hold_s) / 2.5))
    r = int(SR * 0.0004)
    x[:r] *= np.linspace(0, 1, r)
    x = fade_out(x, fade_ms)
    if peak_db is None:
        x = norm(x)
        peak_db = float(np.clip(CASING_LOUDNESS - loudness(x), *CASING_PEAK_DB))
    return norm(x, 10 ** (peak_db / 20))


def make_casings(S):
    out = []
    for sid, k, ratio, max_s, drive in CASINGS:
        x = pitch(S.event(sid, k), ratio)[:int(SR * max_s)]
        if drive > 1:
            x = softclip(norm(x), drive)
        out.append(casing_polish(x, None, 0.12, 60))
    return out


def make_cascade(S):
    n = int(SR * 1.3)
    mix = np.zeros(n)
    add(mix, S.event("337236", 5), 1.0, 0)                      # two real handfuls
    add(mix, pitch(S.event("337236", 6), 0.93), 0.9, 240)
    add(mix, S.event("834236", 0, 1.3), 0.5, 30)                # loose casings falling
    add(mix, pitch(S.event("490309", 3), 0.8), 0.55, 120)      # a few single stragglers
    add(mix, pitch(S.event("318964", 9), 0.9), 0.45, 410)
    add(mix, pitch(S.event("460859", 0), 0.96), 0.45, 560)
    return casing_polish(mix, -14.0, 0.45, 160)


def make_hiss(S, long, dur=None, peak_db=None, scale=1.0, top=None, shift=0.0):
    """Barrel vent. Defaults are the forge/c reference; `scale` stretches every time constant,
    `top` is the low-pass (Hz), `shift` moves the steady source windows so options differ."""
    dur = dur or (2.2 if long else 0.65)
    n = int(SR * dur)
    t = t_axis(n)
    if long:
        air = hp(S.seg("457294", 0.0, dur), 900)                       # air release, decays by itself
        bed = bp(S.seg("675575", 2.0 + shift * 4, dur), 1200, 5000) * np.exp(-t / (0.7 * scale))
        mix = norm(air) + 0.5 * norm(bed)
        fizz_tau, sizzle_tau, env_tau, dark_tau, attack, fade = 0.5, 0.35, 1.1, 0.9, 45, 450
    else:
        mix = norm(hp(S.seg("581083", 0.0, dur), 1000))                # short pressure hiss
        fizz_tau, sizzle_tau, env_tau, dark_tau, attack, fade = 0.2, 0.15, 0.3, 0.3, 30, 180
    fizz_tau, sizzle_tau, env_tau, dark_tau = (v * scale for v in (fizz_tau, sizzle_tau, env_tau, dark_tau))
    attack, fade = attack * min(1.0, scale * 1.2), fade * scale
    fizz = norm(hp(S.seg("398077", 1.1, dur), 4000) * np.exp(-t / fizz_tau))
    sizzle = norm(hp(S.seg("862443", 0.4 + shift, dur), 3500) * np.exp(-t / sizzle_tau))
    mix = norm(mix) + (0.35 if long else 0.25) * fizz + 0.25 * sizzle
    # Faint metal: narrow resonances excited by the hiss itself.
    metal = sum(g * norm(bp(mix, f * 0.985, f * 1.015, 1)) for f, g in [(3300, 1.0), (5400, 0.8), (7900, 0.6)])
    mix = norm(mix) + 0.15 * norm(metal) * np.exp(-t / (env_tau * 0.6))
    # The vent loses its top as the barrel cools.
    w = np.exp(-t / dark_tau)
    mix = w * mix + (1 - w) * lp(mix, 2500)
    mix = lp(hp(mix, 700), top or (12000 if long else 8000)) * np.exp(-t / env_tau)
    mix = fade_out(fade_in(mix, attack), fade)
    return norm(mix, 10 ** ((peak_db or (-17.0 if long else -18.0)) / 20))


# Round 3: per-option extras. Casings: (source id, event index, pitch ratio, max seconds).
RIFLE_JSON = dict(casingDelayMs=[380, 520], hissMinShots=6, hissLongShots=15)
PISTOL_JSON = dict(casingDelayMs=[320, 440], hissMinShots=8, hissLongShots=12)
EXTRAS = {
    ("forge", "a"): dict(  # drier, tighter
        json=RIFLE_JSON, loud=-29.0, peak=(-18.0, -14.0), hp=900, shelf=(9000, -4.0), hold=0.08, decay_div=3.5,
        casings=[("210102", 6, 0.95, 0.50), ("210102", 7, 1.00, 0.60), ("318964", 16, 0.90, 0.50),
                 ("318964", 14, 0.90, 0.60), ("490309", 2, 0.88, 0.55), ("210102", 0, 0.95, 0.60)],
        cascade=dict(dur=1.0, peak=-14.0, hold=0.3, fade=120,
                     parts=[("337236", 6, 1.0, 1.0, 0), ("337236", 2, 0.95, 0.8, 210), ("834236", 2, 1.0, 0.45, 40),
                            ("210102", 7, 1.0, 0.5, 330), ("318964", 14, 0.9, 0.45, 480)]),
        hiss_short=dict(dur=0.5, scale=0.75), hiss_long=dict(dur=1.6, scale=0.72, shift=0.3)),
    ("forge", "b"): dict(  # darker, longer
        json=RIFLE_JSON, loud=-29.0, peak=(-18.0, -14.0), hp=600, shelf=(7000, -6.0), hold=0.14, decay_div=2.2,
        casings=[("210102", 3, 0.88, 0.90), ("210102", 4, 0.90, 0.90), ("210102", 0, 0.88, 0.85),
                 ("318964", 18, 0.82, 0.90), ("490309", 4, 0.85, 0.88), ("490309", 0, 0.85, 0.88)],
        cascade=dict(dur=1.45, peak=-14.0, hold=0.5, fade=200,
                     parts=[("337236", 5, 0.9, 1.0, 0), ("337236", 7, 0.88, 0.9, 280), ("834236", 5, 0.9, 0.5, 20),
                            ("490309", 4, 0.85, 0.5, 150), ("210102", 3, 0.88, 0.5, 520), ("318964", 18, 0.82, 0.45, 700)]),
        hiss_short=dict(dur=0.8, scale=1.25, top=6500), hiss_long=dict(dur=2.5, scale=1.2, top=9000, shift=0.6)),
    ("wren", "a"): dict(
        json=PISTOL_JSON, loud=-31.0, peak=(-19.0, -15.0), hp=1000, shelf=(11000, -3.0), hold=0.05, decay_div=3.0,
        casings=[("318964", 7, 1.00, 0.40), ("318964", 15, 1.00, 0.42), ("210102", 6, 1.12, 0.40),
                 ("490309", 2, 1.00, 0.50), ("834236", 4, 1.00, 0.40), ("318964", 3, 1.05, 0.45)],
        cascade=dict(dur=0.75, peak=-16.0, hold=0.2, fade=120,
                     parts=[("337236", 1, 1.12, 1.0, 0), ("834236", 4, 1.05, 0.5, 60), ("318964", 7, 1.0, 0.5, 230),
                            ("318964", 15, 1.05, 0.4, 380)]),
        hiss_short=dict(dur=0.45, scale=0.65, peak_db=-20.0), hiss_long=dict(dur=1.1, scale=0.5, peak_db=-19.5, shift=0.9)),
    ("wren", "b"): dict(
        json=PISTOL_JSON, loud=-31.0, peak=(-19.0, -15.0), hp=850, shelf=(10000, -4.0), hold=0.07, decay_div=2.6,
        casings=[("318964", 16, 0.98, 0.45), ("318964", 10, 1.00, 0.45), ("210102", 7, 1.12, 0.55),
                 ("490309", 1, 0.96, 0.55), ("318964", 13, 1.00, 0.35), ("210102", 2, 1.10, 0.50)],
        cascade=dict(dur=0.95, peak=-16.0, hold=0.3, fade=160,
                     parts=[("337236", 0, 1.08, 1.0, 0), ("337236", 3, 1.1, 0.7, 260), ("834236", 4, 1.0, 0.5, 90),
                            ("318964", 16, 1.0, 0.5, 420)]),
        hiss_short=dict(dur=0.58, scale=0.85, peak_db=-19.5, top=7000),
        hiss_long=dict(dur=1.55, scale=0.7, peak_db=-18.5, top=10000, shift=1.2)),
    ("wren", "c"): dict(
        json=PISTOL_JSON, loud=-31.0, peak=(-19.0, -15.0), hp=1100, shelf=(12000, -2.0), hold=0.05, decay_div=2.8,
        casings=[("318964", 1, 1.00, 0.45), ("318964", 17, 1.02, 0.34), ("210102", 0, 1.18, 0.55),
                 ("490309", 4, 1.00, 0.50), ("834236", 4, 1.06, 0.38), ("318964", 12, 1.00, 0.32)],
        cascade=dict(dur=0.85, peak=-16.0, hold=0.25, fade=140,
                     parts=[("337236", 4, 1.15, 1.0, 0), ("834236", 4, 1.1, 0.5, 150), ("210102", 6, 1.15, 0.5, 300),
                            ("318964", 4, 1.0, 0.45, 430)]),
        hiss_short=dict(dur=0.5, scale=0.72, peak_db=-20.0), hiss_long=dict(dur=1.3, scale=0.6, peak_db=-19.0, shift=1.5)),
}


VIPER_JSON = dict(casingDelayMs=[300, 420], hissMinShots=8, hissLongShots=20)
KESTREL_JSON = dict(casingDelayMs=[520, 640], hissMinShots=3, hissLongShots=5)
ANVIL_JSON = dict(hissMinShots=4, hissLongShots=6)
_SMALL = dict(json=VIPER_JSON, loud=-33.5, peak=(-21.0, -17.0), hold=0.05)  # a bit under the Wren's
_BIG = dict(json=KESTREL_JSON, loud=-29.0, peak=(-18.0, -14.0), hp=600, hold=0.14, decay_div=2.2, cascade=None,
            hiss_long=None)
# Bolt stages cut from the Mauser recording 802673 (file time, seconds): lift, pull back, push, lock.
_LIFT, _BACK, _PUSH, _LOCK = (0.10, 0.22), (0.45, 0.23), (1.0, 0.27), (1.44, 0.1)
# Bolt parts: (source id, file time, length, pitch, gain, start ms).
EXTRAS.update({
    ("viper", "a"): dict(
        _SMALL, hp=1000, shelf=(11000, -3.0), decay_div=3.0,
        casings=[("318964", 3, 1.05, 0.40), ("318964", 7, 1.00, 0.40), ("210102", 6, 1.15, 0.40),
                 ("834236", 4, 1.00, 0.40), ("318964", 16, 1.00, 0.42), ("490309", 2, 1.00, 0.45)],
        cascade=dict(dur=1.0, peak=-16.0, hold=0.35, fade=150,
                     parts=[("337236", 1, 1.12, 1.0, 0), ("337236", 6, 1.1, 0.8, 200), ("834236", 4, 1.05, 0.5, 60),
                            ("318964", 7, 1.0, 0.5, 330), ("318964", 16, 1.05, 0.4, 520)]),
        hiss_short=dict(dur=0.55, scale=0.8), hiss_long=dict(dur=1.8, scale=0.8, shift=0.2)),
    ("viper", "b"): dict(
        _SMALL, hp=850, shelf=(10000, -4.0), decay_div=2.6,
        casings=[("318964", 10, 0.98, 0.45), ("318964", 13, 0.98, 0.35), ("210102", 7, 1.10, 0.50),
                 ("318964", 15, 0.98, 0.42), ("490309", 1, 0.96, 0.50), ("210102", 2, 1.08, 0.45)],
        cascade=dict(dur=1.2, peak=-16.0, hold=0.45, fade=180,
                     parts=[("337236", 0, 1.08, 1.0, 0), ("337236", 3, 1.1, 0.8, 240), ("337236", 5, 1.05, 0.6, 480),
                            ("834236", 4, 1.0, 0.5, 90), ("318964", 15, 1.0, 0.5, 620)]),
        hiss_short=dict(dur=0.7, scale=1.0, top=7000), hiss_long=dict(dur=2.2, scale=1.0, top=10000, shift=0.8)),
    ("viper", "c"): dict(
        _SMALL, hp=1100, shelf=(12000, -2.0), decay_div=2.8,
        casings=[("318964", 1, 1.02, 0.42), ("318964", 17, 1.04, 0.34), ("210102", 0, 1.20, 0.50),
                 ("834236", 4, 1.08, 0.38), ("318964", 12, 1.02, 0.32), ("490309", 4, 1.02, 0.45)],
        cascade=dict(dur=1.1, peak=-16.0, hold=0.4, fade=160,
                     parts=[("337236", 4, 1.15, 1.0, 0), ("337236", 2, 1.12, 0.8, 220), ("834236", 4, 1.1, 0.5, 150),
                            ("210102", 6, 1.15, 0.5, 400), ("318964", 1, 1.0, 0.45, 560)]),
        hiss_short=dict(dur=0.6, scale=0.9), hiss_long=dict(dur=2.0, scale=0.9, shift=1.4)),
    ("kestrel", "a"): dict(
        _BIG, shelf=(8000, -5.0),
        casings=[("210102", 3, 0.85, 0.90), ("210102", 0, 0.86, 0.85), ("318964", 18, 0.80, 0.90),
                 ("490309", 0, 0.84, 0.88)],
        hiss_short=dict(dur=0.7, scale=1.1, top=7000),
        bolt=dict(dur=0.76, peak=-9.0, low=0.0, high=0.0, parts=[
            ("802673", *_LIFT, 1.0, 0.8, 0), ("802673", *_BACK, 1.0, 1.0, 200),
            ("802673", *_PUSH, 1.0, 0.9, 420), ("802673", *_LOCK, 1.0, 1.0, 650)])),
    ("kestrel", "b"): dict(
        _BIG, shelf=(7000, -6.0),
        casings=[("210102", 4, 0.86, 0.90), ("210102", 3, 0.82, 0.90), ("490309", 4, 0.84, 0.88),
                 ("210102", 7, 0.84, 0.85)],
        hiss_short=dict(dur=0.8, scale=1.25, top=6500),
        bolt=dict(dur=0.89, peak=-8.0, low=4.0, high=-2.0, parts=[
            ("802673", *_LIFT, 0.86, 0.8, 0), ("802673", *_BACK, 0.86, 1.0, 240),
            ("706404", 0.22, 0.14, 0.78, 0.5, 250), ("802673", *_PUSH, 0.86, 0.9, 500),
            ("802673", *_LOCK, 0.86, 1.0, 765), ("706404", 0.63, 0.12, 0.78, 0.45, 770)])),
    ("kestrel", "c"): dict(
        _BIG, shelf=(9000, -4.0),
        casings=[("210102", 0, 0.90, 0.85), ("318964", 18, 0.85, 0.90), ("210102", 7, 0.90, 0.80),
                 ("490309", 0, 0.88, 0.88)],
        hiss_short=dict(dur=0.65, scale=1.0),
        bolt=dict(dur=0.8, peak=-9.0, low=-1.0, high=3.0, parts=[
            ("204204", 0.25, 0.2, 0.9, 0.8, 0), ("802673", *_BACK, 1.04, 1.0, 190),
            ("706404", 0.60, 0.26, 0.85, 0.9, 410), ("802673", *_LOCK, 1.04, 1.0, 680),
            ("249161", 1.62, 0.12, 1.0, 0.5, 690)])),
    # The revolver keeps its brass: a cylinder click instead of casings.
    ("anvil", "a"): dict(json=ANVIL_JSON, casings=[], cascade=None, hiss_long=None,
                         hiss_short=dict(dur=0.5, scale=0.75, peak_db=-19.5),
                         cylinder=dict(clicks=[0, 2, 4], pitch=1.0, peak=-14.0, tick=0.35)),
    ("anvil", "b"): dict(json=ANVIL_JSON, casings=[], cascade=None, hiss_long=None,
                         hiss_short=dict(dur=0.6, scale=0.95, peak_db=-19.0, top=6500),
                         cylinder=dict(clicks=[1, 3, 5], pitch=0.88, peak=-13.0, tick=0.45)),
    ("anvil", "c"): dict(json=ANVIL_JSON, casings=[], cascade=None, hiss_long=None,
                         hiss_short=dict(dur=0.5, scale=0.8, peak_db=-19.5),
                         cylinder=dict(clicks=[6, 0, 3], pitch=1.08, peak=-13.5, tick=0.5)),
})


HORNET_JSON = dict(casingDelayMs=[300, 420], hissMinShots=8, hissLongShots=18)
LANCER_JSON = dict(casingDelayMs=[320, 440], hissMinShots=6, hissLongShots=15)
HUSH_JSON = dict(casingDelayMs=[320, 440], hissMinShots=6, hissLongShots=15)
BREACH_JSON = dict(casingDelayMs=[450, 560], hissMinShots=3, hissLongShots=6)
# Shotgun hulls: duller and bouncier than brass. Sliced from the one hull recording (620929)
# and from a casing dropped on a wooden desk (205126), with the top rolled off.
_HULL = dict(json=BREACH_JSON, loud=-28.0, peak=(-18.0, -13.0), hp=250, lp=9000, presence=1.0, hold=0.1,
             decay_div=2.5, cascade=None, hiss_long=None)
_PISTOL_SETS = [
    [("318964", 7, 1.00, 0.40), ("318964", 15, 1.00, 0.42), ("210102", 6, 1.12, 0.40),
     ("490309", 2, 1.00, 0.50), ("834236", 4, 1.00, 0.40), ("318964", 3, 1.05, 0.45)],
    [("318964", 16, 0.98, 0.45), ("318964", 10, 1.00, 0.45), ("210102", 7, 1.12, 0.55),
     ("490309", 1, 0.96, 0.55), ("318964", 13, 1.00, 0.35), ("210102", 2, 1.10, 0.50)],
    [("318964", 1, 1.00, 0.45), ("318964", 17, 1.02, 0.34), ("210102", 0, 1.18, 0.55),
     ("490309", 4, 1.00, 0.50), ("834236", 4, 1.06, 0.38), ("318964", 12, 1.00, 0.32)],
]
_PISTOL_TONE = [dict(hp=1000, shelf=(11000, -3.0), decay_div=3.0), dict(hp=850, shelf=(10000, -4.0), decay_div=2.6),
                dict(hp=1100, shelf=(12000, -2.0), decay_div=2.8)]
_PISTOL_CASCADE = [
    dict(dur=0.9, peak=-16.0, hold=0.3, fade=140,
         parts=[("337236", 1, 1.12, 1.0, 0), ("337236", 6, 1.1, 0.7, 210), ("834236", 4, 1.05, 0.5, 60),
                ("318964", 7, 1.0, 0.5, 330)]),
    dict(dur=1.05, peak=-16.0, hold=0.35, fade=170,
         parts=[("337236", 0, 1.08, 1.0, 0), ("337236", 3, 1.1, 0.7, 260), ("834236", 4, 1.0, 0.5, 90),
                ("318964", 16, 1.0, 0.5, 420)]),
    dict(dur=0.95, peak=-16.0, hold=0.3, fade=150,
         parts=[("337236", 4, 1.15, 1.0, 0), ("834236", 4, 1.1, 0.5, 150), ("210102", 6, 1.15, 0.5, 300),
                ("318964", 1, 1.0, 0.45, 430)]),
]


def _pistol_extras(i, json, loud, peak, pitch_mul, hiss_short, hiss_long):
    """Pistol-calibre casing set i (0..2), retuned by `pitch_mul` so each gun's brass differs."""
    return dict(_PISTOL_TONE[i], json=json, loud=loud, peak=peak, hold=0.05,
                casings=[(sid, k, round(r * pitch_mul, 3), m) for sid, k, r, m in _PISTOL_SETS[i]],
                cascade=dict(_PISTOL_CASCADE[i], parts=[(sid, k, round(r * pitch_mul, 3), g, at)
                                                        for sid, k, r, g, at in _PISTOL_CASCADE[i]["parts"]]),
                hiss_short=hiss_short, hiss_long=hiss_long)


EXTRAS.update({
    # Hornet: a touch under the Wren's casing level, so 16 rounds a second stay tidy.
    ("hornet", "a"): _pistol_extras(1, HORNET_JSON, -33.0, (-21.0, -17.0), 1.04,
                                    dict(dur=0.5, scale=0.75), dict(dur=1.6, scale=0.75, shift=0.5)),
    ("hornet", "b"): _pistol_extras(2, HORNET_JSON, -33.0, (-21.0, -17.0), 0.97,
                                    dict(dur=0.65, scale=0.95, top=7000), dict(dur=2.0, scale=0.95, top=10000, shift=1.1)),
    ("hornet", "c"): _pistol_extras(0, HORNET_JSON, -33.0, (-21.0, -17.0), 1.05,
                                    dict(dur=0.55, scale=0.85), dict(dur=1.8, scale=0.85, shift=1.7)),
    ("lancer", "a"): _pistol_extras(2, LANCER_JSON, -31.0, (-19.0, -15.0), 1.03,
                                    dict(dur=0.45, scale=0.65, peak_db=-20.0), dict(dur=1.2, scale=0.55, peak_db=-19.5, shift=0.4)),
    ("lancer", "b"): _pistol_extras(0, LANCER_JSON, -31.0, (-19.0, -15.0), 0.96,
                                    dict(dur=0.58, scale=0.85, peak_db=-19.5, top=7000),
                                    dict(dur=1.55, scale=0.7, peak_db=-18.5, top=10000, shift=1.0)),
    ("lancer", "c"): _pistol_extras(1, LANCER_JSON, -31.0, (-19.0, -15.0), 1.05,
                                    dict(dur=0.5, scale=0.72, peak_db=-20.0), dict(dur=1.35, scale=0.6, peak_db=-19.0, shift=1.6)),
    # Hush: the shot is quiet, so the same brass reads louder; rifle-length hiss.
    ("hush", "a"): _pistol_extras(0, HUSH_JSON, -30.5, (-19.0, -15.0), 0.98,
                                  dict(dur=0.6, scale=0.9), dict(dur=1.9, scale=0.85, shift=0.25)),
    ("hush", "b"): _pistol_extras(1, HUSH_JSON, -30.5, (-19.0, -15.0), 0.94,
                                  dict(dur=0.75, scale=1.15, top=6500), dict(dur=2.4, scale=1.15, top=9000, shift=0.7)),
    ("hush", "c"): _pistol_extras(2, HUSH_JSON, -30.5, (-19.0, -15.0), 1.02,
                                  dict(dur=0.65, scale=1.0), dict(dur=2.1, scale=1.0, shift=1.3)),
    ("breach", "a"): dict(
        _HULL, shelf=(5000, -6.0),
        casings=[("seg", "620929", 0.07, 1.00, 0.45), ("205126", 2, 0.85, 0.55),
                 ("seg", "620929", 0.36, 0.95, 0.50), ("205126", 3, 0.80, 0.55)],
        hiss_short=dict(dur=0.7, scale=1.1, top=7000),
        pump=dict(dur=0.5, peak=-9.0, low=0.0, high=1.0, parts=[("755495", 1.36, 0.5, 1.0, 1.0, 0)])),
    ("breach", "b"): dict(
        _HULL, shelf=(4500, -8.0),
        casings=[("seg", "620929", 0.07, 0.90, 0.50), ("205126", 1, 0.78, 0.60),
                 ("seg", "620929", 0.36, 0.88, 0.55), ("205126", 4, 0.80, 0.60)],
        hiss_short=dict(dur=0.8, scale=1.25, top=6500),
        pump=dict(dur=0.57, peak=-8.0, low=4.0, high=-1.0, parts=[("755495", 6.99, 0.5, 0.88, 1.0, 0)])),
    ("breach", "c"): dict(
        _HULL, shelf=(5500, -4.0),
        casings=[("seg", "620929", 0.07, 1.05, 0.42), ("205126", 2, 0.92, 0.50),
                 ("seg", "620929", 0.36, 1.00, 0.48), ("205126", 0, 0.90, 0.50)],
        hiss_short=dict(dur=0.65, scale=1.0),
        pump=dict(dur=0.55, peak=-9.0, low=-1.0, high=3.0, parts=[("796560", 4.36, 0.58, 1.06, 1.0, 0)])),
})


ARC_JSON = dict(casingDelayMs=[380, 520], hissMinShots=6, hissLongShots=15)
TALLY_JSON = dict(casingDelayMs=[400, 540], hissMinShots=6, hissLongShots=15)
PIKE_JSON = dict(casingDelayMs=[300, 400], hissMinShots=3, hissLongShots=5)
GRINDER_JSON = dict(casingDelayMs=[380, 520], hissMinShots=15, hissLongShots=40)
_RIFLE = dict(loud=-29.0, peak=(-18.0, -14.0))
# Quick straight-pull bolt: one clack back, one clack home.
_PIKE = dict(_RIFLE, json=PIKE_JSON, cascade=None, hold=0.1, decay_div=2.6)
# Belt links trickling through the cascade (event in the M60 belt recording, start ms, gain).
_LINKS = [(1, 70, 0.5), (4, 110, 0.45), (6, 50, 0.5), (0, 130, 0.4), (2, 90, 0.45), (5, 60, 0.4)]
# Separate link files, one played per shot by the page: (belt event, pitch).
_LINK_FILES = [(1, 1.0), (4, 1.06), (6, 0.95), (2, 1.03)]
_GRINDER = dict(json=GRINDER_JSON, loud=-27.5, peak=(-17.0, -13.0), cascade_links=_LINKS, link_files=_LINK_FILES)
EXTRAS.update({
    ("arc", "a"): dict(
        _RIFLE, json=ARC_JSON, hp=900, shelf=(9500, -3.0), hold=0.08, decay_div=3.4,
        casings=[("210102", 7, 1.04, 0.55), ("318964", 14, 0.95, 0.55), ("210102", 6, 1.00, 0.50),
                 ("490309", 2, 0.90, 0.55), ("318964", 16, 0.94, 0.50), ("210102", 2, 1.00, 0.55)],
        cascade=dict(dur=1.0, peak=-14.0, hold=0.3, fade=120,
                     parts=[("337236", 2, 1.0, 1.0, 0), ("337236", 6, 0.98, 0.8, 220), ("834236", 2, 1.0, 0.45, 40),
                            ("210102", 6, 1.0, 0.5, 340), ("318964", 16, 0.94, 0.45, 500)]),
        hiss_short=dict(dur=0.55, scale=0.8), hiss_long=dict(dur=1.7, scale=0.75, shift=0.45)),
    ("arc", "b"): dict(
        _RIFLE, json=ARC_JSON, hp=650, shelf=(7500, -5.0), hold=0.12, decay_div=2.4,
        casings=[("210102", 0, 0.92, 0.80), ("210102", 4, 0.94, 0.85), ("318964", 18, 0.86, 0.85),
                 ("490309", 0, 0.87, 0.85), ("210102", 3, 0.92, 0.85), ("490309", 4, 0.88, 0.85)],
        cascade=dict(dur=1.35, peak=-14.0, hold=0.45, fade=180,
                     parts=[("337236", 7, 0.92, 1.0, 0), ("337236", 5, 0.9, 0.9, 260), ("834236", 5, 0.92, 0.5, 30),
                            ("490309", 0, 0.87, 0.5, 160), ("210102", 4, 0.9, 0.5, 520)]),
        hiss_short=dict(dur=0.75, scale=1.15, top=6800), hiss_long=dict(dur=2.3, scale=1.1, top=9500, shift=0.9)),
    ("arc", "c"): dict(
        _RIFLE, json=ARC_JSON, hp=800, shelf=(10000, -2.0), hold=0.1, decay_div=2.8,
        casings=[("210102", 3, 1.00, 0.70), ("318964", 5, 0.95, 0.65), ("210102", 7, 0.97, 0.70),
                 ("490309", 4, 0.93, 0.70), ("318964", 9, 0.95, 0.58), ("210102", 0, 1.03, 0.70)],
        cascade=dict(dur=1.2, peak=-14.0, hold=0.4, fade=150,
                     parts=[("337236", 5, 1.0, 1.0, 0), ("337236", 0, 0.97, 0.9, 230), ("834236", 0, 1.0, 0.5, 30),
                            ("318964", 9, 0.95, 0.5, 400), ("210102", 3, 1.0, 0.45, 540)]),
        hiss_short=dict(dur=0.65, scale=1.0), hiss_long=dict(dur=2.0, scale=0.95, shift=1.3)),
    # Tally: bigger .30-calibre brass, including the .30 cal drop recording 460859.
    ("tally", "a"): dict(
        _RIFLE, json=TALLY_JSON, hp=700, shelf=(8500, -4.0), hold=0.12, decay_div=2.6,
        casings=[("460859", 0, 0.92, 0.85), ("460859", 5, 0.86, 0.60), ("210102", 3, 0.86, 0.85),
                 ("210102", 0, 0.88, 0.80), ("318964", 18, 0.82, 0.85), ("490309", 0, 0.85, 0.85)],
        cascade=dict(dur=1.2, peak=-14.0, hold=0.4, fade=150,
                     parts=[("337236", 6, 0.9, 1.0, 0), ("337236", 2, 0.88, 0.8, 250), ("460859", 5, 0.86, 0.6, 120),
                            ("210102", 3, 0.86, 0.5, 420), ("460859", 0, 0.92, 0.5, 600)]),
        hiss_short=dict(dur=0.6, scale=0.9), hiss_long=dict(dur=1.9, scale=0.85, shift=0.35)),
    ("tally", "b"): dict(
        _RIFLE, json=TALLY_JSON, hp=550, shelf=(7000, -6.0), hold=0.14, decay_div=2.2,
        casings=[("460859", 0, 0.84, 0.90), ("460859", 5, 0.80, 0.70), ("210102", 4, 0.84, 0.90),
                 ("210102", 3, 0.82, 0.90), ("490309", 4, 0.83, 0.88), ("210102", 7, 0.83, 0.85)],
        cascade=dict(dur=1.45, peak=-14.0, hold=0.5, fade=200,
                     parts=[("337236", 5, 0.86, 1.0, 0), ("337236", 7, 0.84, 0.9, 290), ("460859", 5, 0.8, 0.6, 140),
                            ("490309", 4, 0.83, 0.5, 480), ("460859", 0, 0.84, 0.5, 700)]),
        hiss_short=dict(dur=0.8, scale=1.25, top=6500), hiss_long=dict(dur=2.5, scale=1.2, top=9000, shift=1.0)),
    ("tally", "c"): dict(
        _RIFLE, json=TALLY_JSON, hp=750, shelf=(9500, -3.0), hold=0.11, decay_div=2.6,
        casings=[("460859", 0, 0.98, 0.80), ("460859", 5, 0.92, 0.55), ("210102", 0, 0.92, 0.80),
                 ("318964", 18, 0.87, 0.85), ("210102", 7, 0.90, 0.80), ("490309", 0, 0.89, 0.85)],
        cascade=dict(dur=1.3, peak=-14.0, hold=0.45, fade=170,
                     parts=[("337236", 0, 0.93, 1.0, 0), ("337236", 6, 0.9, 0.8, 240), ("460859", 5, 0.92, 0.6, 100),
                            ("318964", 18, 0.87, 0.5, 450), ("460859", 0, 0.98, 0.5, 640)]),
        hiss_short=dict(dur=0.65, scale=1.0), hiss_long=dict(dur=2.1, scale=1.0, shift=1.6)),
    ("pike", "a"): dict(
        _PIKE, hp=850, shelf=(9500, -3.0),
        casings=[("210102", 7, 1.00, 0.60), ("210102", 0, 0.98, 0.60), ("318964", 14, 0.92, 0.60),
                 ("490309", 2, 0.90, 0.60)],
        hiss_short=dict(dur=0.5, scale=0.75), hiss_long=dict(dur=1.4, scale=0.65, shift=0.6),
        bolt=dict(dur=0.32, peak=-10.0, low=0.0, high=1.0, parts=[
            ("802673", 0.495, 0.15, 1.05, 1.0, 0), ("802673", 1.06, 0.1, 1.05, 0.4, 85),
            ("802673", 1.44, 0.11, 1.05, 1.0, 150)])),
    ("pike", "b"): dict(
        _PIKE, hp=650, shelf=(8000, -5.0),
        casings=[("210102", 3, 0.92, 0.70), ("210102", 4, 0.93, 0.70), ("490309", 4, 0.88, 0.70),
                 ("318964", 18, 0.86, 0.70)],
        hiss_short=dict(dur=0.6, scale=0.95, top=7000), hiss_long=dict(dur=1.7, scale=0.8, top=10000, shift=1.1),
        bolt=dict(dur=0.43, peak=-9.5, low=3.0, high=-1.0, parts=[
            ("706404", 0.22, 0.15, 0.85, 1.0, 0), ("802673", 0.45, 0.17, 0.92, 0.6, 10),
            ("802673", 1.06, 0.1, 0.92, 0.35, 120), ("706404", 0.63, 0.16, 0.85, 1.0, 205)])),
    ("pike", "c"): dict(
        _PIKE, hp=900, shelf=(10500, -2.0),
        casings=[("210102", 0, 1.05, 0.60), ("318964", 5, 0.97, 0.60), ("210102", 6, 1.02, 0.50),
                 ("490309", 0, 0.92, 0.65)],
        hiss_short=dict(dur=0.55, scale=0.85), hiss_long=dict(dur=1.5, scale=0.7, shift=1.7),
        bolt=dict(dur=0.32, peak=-10.0, low=-1.0, high=3.0, parts=[
            ("204204", 0.25, 0.15, 1.0, 1.0, 0), ("802673", 1.06, 0.1, 1.1, 0.4, 90),
            ("802673", 1.44, 0.11, 1.1, 1.0, 160), ("249161", 1.62, 0.1, 1.0, 0.5, 167)])),
    # Grinder: rifle brass a little louder than the rifles', each with a belt-link clink; long cascade.
    ("grinder", "a"): dict(
        _GRINDER, hp=850, shelf=(9500, -3.0), hold=0.09, decay_div=3.0,
        casings=[("210102", 7, 0.98, 0.60), ("318964", 14, 0.92, 0.60), ("210102", 0, 0.96, 0.60),
                 ("490309", 2, 0.89, 0.60), ("318964", 16, 0.92, 0.50), ("210102", 3, 0.95, 0.60)],
        cascade=dict(dur=1.6, peak=-13.0, hold=0.7, fade=220, links=True,
                     parts=[("337236", 6, 0.96, 1.0, 0), ("337236", 2, 0.94, 0.9, 230), ("337236", 5, 0.97, 0.8, 520),
                            ("834236", 2, 0.95, 0.5, 60), ("210102", 7, 0.98, 0.5, 760), ("318964", 14, 0.92, 0.45, 950)]),
        hiss_short=dict(dur=0.7, scale=1.0), hiss_long=dict(dur=2.2, scale=1.0, shift=0.3)),
    ("grinder", "b"): dict(
        _GRINDER, link_pitch=0.92, link_shelf=-2.0, hp=600, shelf=(7200, -5.0), hold=0.14, decay_div=2.2,
        casings=[("210102", 3, 0.86, 0.88), ("210102", 4, 0.88, 0.88), ("490309", 4, 0.85, 0.88),
                 ("318964", 18, 0.83, 0.88), ("210102", 0, 0.86, 0.85), ("490309", 0, 0.86, 0.88)],
        cascade=dict(dur=2.0, peak=-13.0, hold=0.9, fade=280, links=True,
                     parts=[("337236", 5, 0.88, 1.0, 0), ("337236", 7, 0.86, 0.9, 290), ("337236", 0, 0.9, 0.8, 640),
                            ("834236", 5, 0.9, 0.5, 20), ("490309", 4, 0.85, 0.5, 900), ("210102", 3, 0.86, 0.5, 1150)]),
        hiss_short=dict(dur=0.8, scale=1.25, top=6500), hiss_long=dict(dur=2.5, scale=1.2, top=9000, shift=0.8)),
    ("grinder", "c"): dict(
        _GRINDER, link_pitch=1.06, link_shelf=2.0, hp=800, shelf=(10000, -2.0), hold=0.1, decay_div=2.6,
        casings=[("210102", 0, 1.00, 0.72), ("318964", 5, 0.93, 0.66), ("210102", 7, 0.94, 0.72),
                 ("490309", 0, 0.90, 0.75), ("318964", 9, 0.93, 0.58), ("210102", 4, 0.98, 0.72)],
        cascade=dict(dur=1.8, peak=-13.0, hold=0.8, fade=250, links=True,
                     parts=[("337236", 0, 0.95, 1.0, 0), ("337236", 6, 0.93, 0.9, 250), ("337236", 4, 0.98, 0.8, 560),
                            ("834236", 0, 1.0, 0.5, 40), ("318964", 9, 0.93, 0.5, 820), ("210102", 0, 1.0, 0.5, 1050)]),
        hiss_short=dict(dur=0.7, scale=1.05), hiss_long=dict(dur=2.4, scale=1.1, shift=1.4)),
})


def link_clink(S, k):
    """One belt link: a short bright clink cut from the M60 belt recording."""
    x = hp(S.event("881369", k, 0.12), 1800)
    return norm(fade_out(decay(x, 15, 30), 30))


def make_links(S, P):
    """Belt-link clinks: a recorded M60 link hit, each at a pitch of its own."""
    out = []
    shift = P.get("link_pitch", 1.0)
    for k, ratio in P["link_files"]:
        n = int(SR * 0.15)
        mix = fit(norm(decay(hp(pitch(S.event("881369", k, 0.14), ratio * shift), 2000), 10, 28)), n)
        mix = fade_out(shelf(mix, 6000, P.get("link_shelf", 0.0)), 30)
        out.append(level_even(mix, -30.0, (-17.0, -15.0)))
    return out


def make_bolt(S, B):
    """Bolt cycle (open, eject, close) assembled from recorded stages."""
    n = int(SR * B["dur"])
    mix = np.zeros(n)
    for sid, t0, length, ratio, gain, at_ms in B["parts"]:
        part = pitch(S.seg(sid, t0, length), ratio)
        add(mix, fade_out(fade_in(part, 2), 20), gain, at_ms)
    mix = hp(mix, 110)
    mix = shelf(shelf(mix, 300, B["low"], high=False), 4000, B["high"])
    mix = softclip(norm(mix), 1.5)  # a little glue so the four stages read as one motion
    mix = fade_out(fade_in(mix, 3), 40)
    return norm(mix, 10 ** (B["peak"] / 20))


def make_cylinder(S, C):
    """Hammer/cylinder: a soft rotate tick, then the lock click."""
    out = []
    for i, k in enumerate(C["clicks"]):
        n = int(SR * 0.16)
        mix = np.zeros(n)
        tick = pitch(S.seg("402790", [0.74, 0.84, 0.69][i], 0.05), C["pitch"])
        add(mix, fade_out(fade_in(tick, 2), 15), C["tick"], 0)
        add(mix, fade_out(pitch(S.shot("795318", k, 0.1), C["pitch"]), 30), 1.0, 48 + 4 * i)
        mix = softclip(norm(hp(mix, 500)), 2.0)  # brings the rotate tick up towards the lock click
        mix = fade_out(fade_in(mix, 2), 30)
        out.append(norm(mix, 10 ** (C["peak"] / 20)))
    return out


def casing_shape(x, P, hold, fade_ms, div=None):
    n = len(x)
    x = lp(hp(x, P["hp"]), P.get("lp", 14000))
    x = shelf(peak_eq(x, 4500, P.get("presence", 3.0), 0.8), *P["shelf"])
    t = t_axis(n)
    x = x * np.exp(-np.maximum(t - hold, 0) / max(0.04, (n / SR - hold) / (div or P["decay_div"])))
    r = int(SR * 0.0004)
    x[:r] *= np.linspace(0, 1, r)
    return fade_out(x, fade_ms)


def level_even(x, loud, peak_range):
    """Hit a common loudness with the peak inside `peak_range`: soft-clip sparse takes just
    enough that their bounces and ring come up to the first hit."""
    x = norm(x)
    want = peak_range[1] - loud  # largest peak-to-loudness gap that still fits
    y = x
    if -loudness(x) > want:
        lo, hi = 1.0, 40.0
        for _ in range(16):
            d = np.sqrt(lo * hi)
            y = norm(softclip(x, d))
            if -loudness(y) > want:
                lo = d
            else:
                hi = d
        y = norm(softclip(x, hi))
        r = int(SR * 0.0004)
        y[:r] *= np.linspace(0, 1, r)
        y = fade_out(y, 8)
    return norm(y, 10 ** (float(np.clip(loud - loudness(norm(y)), *peak_range)) / 20))


def make_casing_set(S, P):
    out = []
    for entry in P["casings"]:
        if entry[0] == "seg":  # a window of a recording by file time (hull slices)
            _, sid, t0, ratio, max_s = entry
            x = pitch(S.seg(sid, t0, max_s * ratio + 0.05), ratio)[:int(SR * max_s)]
        else:
            sid, k, ratio, max_s = entry
            x = pitch(S.event(sid, k), ratio)[:int(SR * max_s)]
        if P.get("links"):
            k_link, at_ms, gain = P["links"][len(out) % len(P["links"])]
            x = norm(x)
            add(x, link_clink(S, k_link), gain, at_ms)
        out.append(level_even(casing_shape(x, P, P["hold"], 50), P["loud"], P["peak"]))
    C = P.get("cascade")
    if C is None:
        return out, None
    mix = np.zeros(int(SR * C["dur"]))
    for sid, k, ratio, gain, at_ms in C["parts"]:
        add(mix, pitch(S.event(sid, k, C["dur"]), ratio), gain, at_ms)
    if C.get("links"):  # links keep trickling through a belt-fed cascade
        for i, (k_link, at_ms, gain) in enumerate(P["cascade_links"] * 2):
            add(mix, link_clink(S, k_link), gain * 0.5, 60 + i * C["dur"] * 1000 * 0.07 + at_ms * 0.3)
    cascade = level_even(casing_shape(mix, P, C["hold"], C["fade"], 2.5), P["loud"] + 3.5, (C["peak"] - 2.5, C["peak"]))
    return out, cascade


def make_extras(S, out_dir, profile=None):
    """Casings, barrel hiss and action sounds for one option. Returns the `extras` of its info.json."""
    S.used = set()
    bolt, cylinder, pump, links = None, [], None, []
    if profile is None:  # forge/c, the approved reference: left exactly as built in round 2
        casings = make_casings(S)
        cascade = make_cascade(S)
        hiss_short, hiss_long = make_hiss(S, False), make_hiss(S, True)
        timing = RIFLE_JSON
    else:
        casings, cascade = make_casing_set(S, profile)
        hiss_short = make_hiss(S, False, **profile["hiss_short"])
        hiss_long = make_hiss(S, True, **profile["hiss_long"]) if profile.get("hiss_long") else None
        timing = profile["json"]
        if profile.get("bolt"):
            bolt = make_bolt(S, profile["bolt"])
        if profile.get("cylinder"):
            cylinder = make_cylinder(S, profile["cylinder"])
        if profile.get("pump"):
            pump = make_bolt(S, profile["pump"])  # same assembly: recorded rack, toned and levelled
        if profile.get("link_files"):
            links = make_links(S, profile)
    names = [f"casing_{i + 1}.wav" for i in range(len(casings))]
    cyl_names = [f"cyl_{i + 1}.wav" for i in range(len(cylinder))]
    files = list(zip(names, casings))
    files += [("casing_cascade.wav", cascade)] if cascade is not None else []
    files += [("hiss_short.wav", hiss_short)]
    files += [("hiss_long.wav", hiss_long)] if hiss_long is not None else []
    files += [("bolt.wav", bolt)] if bolt is not None else []
    files += [("pump.wav", pump)] if pump is not None else []
    files += list(zip(cyl_names, cylinder))
    link_names = [f"link_{i + 1}.wav" for i in range(len(links))]
    files += list(zip(link_names, links))
    for name, x in files:
        write(os.path.join(out_dir, name), x)
        describe(name[:-4], x)
        e = maximum_filter1d(np.abs(x), int(SR * 0.005))
        rise = np.argmax(e > 0.5 * e.max()) / SR * 1000
        rms = float(db(np.sqrt(np.mean(x ** 2))))
        print(f"      rms={rms:.1f}dBFS, envelope reaches half of peak after {rise:.0f} ms")
    info = {"casings": names}
    if cascade is not None:
        info["casingCascade"] = "casing_cascade.wav"
    if "casingDelayMs" in timing:
        info["casingDelayMs"] = list(timing["casingDelayMs"])
    info["hissShort"] = "hiss_short.wav"
    if hiss_long is not None:
        info["hissLong"] = "hiss_long.wav"
    info["hissMinShots"] = timing["hissMinShots"]
    info["hissLongShots"] = timing["hissLongShots"]
    if bolt is not None:
        info["bolt"] = "bolt.wav"
    if cylinder:
        info["cylinder"] = cyl_names
    if pump is not None:
        info["pump"] = "pump.wav"
    if links:
        info["links"] = link_names
    info["sources"] = [credit(s) for s in sorted(S.used)]
    if casings:
        loud = [loudness(c) for c in casings]
        print(f"      casing loudness spread: {min(loud):.1f} to {max(loud):.1f} ({max(loud) - min(loud):.1f} dB)")
    return info


# ---------------------------------------------------------------- checks / io
def write(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, np.clip(x, -1, 1), SR, subtype="PCM_16")


def describe(label, x):
    pk = np.max(np.abs(x))
    att = np.max(np.abs(x[:int(SR * 0.005)]))
    b = band_db(x)
    msg = (f"  {label:13s} len={len(x) / SR:5.3f}s peak={db(pk):6.2f}dBFS loud={loudness(x):6.2f} "
           f"attack5ms={db(att) - db(pk):5.2f}dB dc={np.mean(x):+.5f} first={abs(x[0]):.4f} last={abs(x[-1]):.4f}")
    sp = np.abs(np.fft.rfft(x)) ** 2
    msg += f" centroid={np.sum(sp * np.fft.rfftfreq(len(x), 1 / SR)) / np.sum(sp):5.0f}Hz"
    msg += "  bands[20-80|80-250|250-800|800-2.5k|2.5-6k|6-16k]=" + " ".join(f"{v:5.1f}" for v in b)
    print(msg)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--gun")
    ap.add_argument("--inspect", action="store_true", help="print detected shot onsets of every source and exit")
    args = ap.parse_args()
    S = Sources(args.input)
    if args.inspect:
        for sid in sorted(UPLOADERS):
            m, ons = S.raw(sid)
            print(sid, len(m) / SR, [round(o / SR, 3) for o in ons])
            ev = S.events(sid)
            print("   events (start, length, peak dB):", [(round(a / SR, 2), round((b - a) / SR, 2),
                  round(float(db(np.max(np.abs(m[a:b])))), 0)) for a, b in ev][:40])
        return
    for gun, opt in [("forge", "c"), *EXTRAS]:
        if args.gun and gun not in args.gun.split(","):
            continue
        out = os.path.join(args.output, gun, opt)
        print(f"\n== {gun}/{opt}")
        os.makedirs(out, exist_ok=True)
        with open(os.path.join(out, "info.json"), "w", encoding="utf-8") as f:
            json.dump({"extras": make_extras(S, out, EXTRAS.get((gun, opt)))}, f, ensure_ascii=False, indent=2)
            f.write("\n")


if __name__ == "__main__":
    main()
