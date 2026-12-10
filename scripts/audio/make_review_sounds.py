"""Build the round-1 gun review sounds (Forge rifle, Wren pistol; options a/b/c).

Layers CC0 Freesound previews (see SOURCES.md in the input folder) with
synthesized sub, click and mechanical layers, then writes for every option:
shot_1..3.wav, tail.wav, far_shot.wav, far_tail.wav and info.json
(48 kHz, 16-bit, mono). Every option also gets shell casings (casing_1..6.wav,
casing_cascade.wav) and barrel hiss (hiss_short.wav, hiss_long.wav), listed
under "extras" in its info.json (forge/c is the fixed reference set). Also renders spray/tap previews and prints checks.

Usage (venv with numpy, scipy, soundfile; libsndfile >= 1.1 for MP3):
    python scripts/audio/make_review_sounds.py <freesound_dir> <out_dir> [--previews <dir>] [--inspect]

    <freesound_dir>  e.g. D:/claude/greytrace-assets/audio/freesound
    <out_dir>        e.g. review/assets/sounds   (gets <gun>/<option>/...)
"""
from __future__ import annotations

import argparse
import glob
import json
import os
from fractions import Fraction

import numpy as np
import soundfile as sf
from scipy.ndimage import maximum_filter1d
from scipy.signal import butter, fftconvolve, lfilter, resample_poly, sosfilt

SR = 48000
CEIL = 10 ** (-1 / 20)  # -1 dBFS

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
}


def credit(sid: str) -> str:
    return f"Freesound {sid} by {UPLOADERS[sid]} (CC0)"


# ---------------------------------------------------------------- helpers
def db(v):
    return 20 * np.log10(np.maximum(np.abs(v), 1e-9))


def t_axis(n):
    return np.arange(n) / SR


def hp(x, f, order=2):
    return sosfilt(butter(order, f, "high", fs=SR, output="sos"), x)


def lp(x, f, order=2):
    return sosfilt(butter(order, f, "low", fs=SR, output="sos"), x)


def bp(x, lo, hi, order=2):
    return sosfilt(butter(order, [lo, hi], "band", fs=SR, output="sos"), x)


def peak_eq(x, f, gain_db, q=1.0):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / SR
    al = np.sin(w) / (2 * q)
    b = [1 + al * a, -2 * np.cos(w), 1 - al * a]
    aa = [1 + al / a, -2 * np.cos(w), 1 - al / a]
    return lfilter(np.array(b) / aa[0], np.array(aa) / aa[0], x)


def shelf(x, f, gain_db, high=True):
    a = 10 ** (gain_db / 40)
    w = 2 * np.pi * f / SR
    cs, sn = np.cos(w), np.sin(w)
    al = sn / 2 * np.sqrt(2)
    s = 2 * np.sqrt(a) * al
    if high:
        b = [a * ((a + 1) + (a - 1) * cs + s), -2 * a * ((a - 1) + (a + 1) * cs), a * ((a + 1) + (a - 1) * cs - s)]
        aa = [(a + 1) - (a - 1) * cs + s, 2 * ((a - 1) - (a + 1) * cs), (a + 1) - (a - 1) * cs - s]
    else:
        b = [a * ((a + 1) - (a - 1) * cs + s), 2 * a * ((a - 1) - (a + 1) * cs), a * ((a + 1) - (a - 1) * cs - s)]
        aa = [(a + 1) + (a - 1) * cs + s, -2 * ((a - 1) + (a + 1) * cs), (a + 1) + (a - 1) * cs - s]
    return lfilter(np.array(b) / aa[0], np.array(aa) / aa[0], x)


def norm(x, peak=1.0):
    m = np.max(np.abs(x))
    return x * (peak / m) if m > 0 else x


def fit(x, n):
    return x[:n] if len(x) >= n else np.pad(x, (0, n - len(x)))


def decay(x, hold_ms, tau_ms):
    t = t_axis(len(x)) * 1000
    return x * np.exp(-np.maximum(t - hold_ms, 0) / tau_ms)


def fade_out(x, ms):
    n = min(len(x), int(SR * ms / 1000))
    y = x.copy()
    y[-n:] *= 0.5 * (1 + np.cos(np.linspace(0, np.pi, n)))
    return y


def fade_in(x, ms, start_ms=0.0):
    y = x.copy()
    s = int(SR * start_ms / 1000)
    n = max(1, int(SR * ms / 1000))
    y[:s] = 0
    seg = y[s:s + n]
    seg *= 0.5 * (1 - np.cos(np.linspace(0, np.pi, n)))[:len(seg)]
    return y


def pitch(x, ratio):
    """Resampling pitch shift (ratio > 1 = higher and shorter)."""
    if abs(ratio - 1) < 1e-4:
        return x
    fr = Fraction(1 / ratio).limit_denominator(300)
    return resample_poly(x, fr.numerator, fr.denominator)


def k_weight(x):
    """BS.1770 K-weighting at 48 kHz."""
    y = lfilter([1.53512485958697, -2.69169618940638, 1.19839281085285],
                [1.0, -1.69065929318241, 0.73248077421585], x)
    return lfilter([1.0, -2.0, 1.0], [1.0, -1.99004745483398, 0.99007225036621], y)


def loudness(x, win_s=0.4):
    """K-weighted loudness of the loudest `win_s` window (LUFS-like, mono)."""
    n = int(SR * win_s)
    y = k_weight(fit(x, max(n, len(x))))
    p = np.cumsum(np.concatenate([[0.0], y ** 2]))
    ms = (p[n:] - p[:-n]).max() / n
    return -0.691 + 10 * np.log10(ms + 1e-12)


def softclip(x, drive):
    """Soft clipper (linear to 0.5, tanh knee above), 4x oversampled."""
    u = resample_poly(x * drive, 4, 1)
    a = np.abs(u)
    t = 0.5
    u = np.where(a < t, u, np.sign(u) * (t + (1 - t) * np.tanh((a - t) / (1 - t))))
    return resample_poly(u, 1, 4)[:len(x)]


def band_db(x):
    out = []
    for lo, hi in [(20, 80), (80, 250), (250, 800), (800, 2500), (2500, 6000), (6000, 16000)]:
        y = sosfilt(butter(4, [lo, hi], "band", fs=SR, output="sos"), x)
        out.append(10 * np.log10(np.mean(y ** 2) + 1e-12))
    return out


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


# ---------------------------------------------------------------- synth layers
def sub_sweep(f0, f1, tau_ms, dur_ms, glide_ms=None):
    n = int(SR * dur_ms / 1000)
    t = t_axis(n)
    g = (glide_ms or tau_ms) / 1000
    f = f1 + (f0 - f1) * np.exp(-t / g)
    ph = 2 * np.pi * np.cumsum(f) / SR
    env = np.exp(-t * 1000 / tau_ms) * np.minimum(1, t / 0.0008)
    return fade_out(np.sin(ph) * env, min(20, dur_ms / 3))


def click(rng, tau_ms=0.5, lo=1800, hi=14000, dur_ms=6):
    n = int(SR * dur_ms / 1000)
    x = bp(rng.standard_normal(n), lo, hi)
    return norm(x * np.exp(-t_axis(n) * 1000 / tau_ms))


def noise_crack(rng, lo, hi, tau_ms, dur_ms=60):
    n = int(SR * dur_ms / 1000)
    x = bp(rng.standard_normal(n), lo, hi)
    return norm(x * np.exp(-t_axis(n) * 1000 / tau_ms))


def mech(rng, n, events):
    """Metallic action noise. events: (time_ms, gain, [freqs], tau_ms, noise_lo, noise_hi)."""
    out = np.zeros(n)
    for t_ms, gain, freqs, tau_ms, nlo, nhi in events:
        m = int(SR * 0.09)
        t = t_axis(m)
        y = np.zeros(m)
        for f in freqs:
            f = f * (1 + rng.uniform(-0.03, 0.03))
            y += rng.uniform(0.6, 1.0) * np.sin(2 * np.pi * f * t + rng.uniform(0, 6.28)) \
                * np.exp(-t * 1000 / (tau_ms * rng.uniform(0.7, 1.3)))
        y = norm(y) * 0.6 + 0.8 * norm(bp(rng.standard_normal(m), nlo, nhi) * np.exp(-t * 1000 / 3.0))
        y *= np.minimum(1, t / 0.0003)
        s = int(SR * (t_ms + rng.uniform(-1.5, 1.5)) / 1000)
        e = min(n, s + m)
        if s < n:
            out[s:e] += gain * norm(y)[:e - s]
    return out


def punch(x, amount, tau_ms):
    """Transient emphasis: lifts the first few milliseconds so the attack leads the body."""
    return x * (1 + amount * np.exp(-t_axis(len(x)) * 1000 / tau_ms))


def add(mix, layer, gain=1.0, at_ms=0.0):
    s = int(SR * at_ms / 1000)
    e = min(len(mix), s + len(layer))
    if e > s:
        mix[s:e] += gain * layer[:e - s]


# ---------------------------------------------------------------- recipes
# Each recipe returns the dry (pre-master) mix of one close shot for variation v (0..2).
RIFLE_BOLT = [1250, 2100, 3350, 4900]
PISTOL_SLIDE = [2900, 4300, 6100, 7900]


def forge_a(S, v, rng):
    """Tight, dry, mid-forward."""
    n = int(SR * 0.26)
    mix = np.zeros(n)
    pr = [1.0, 0.965, 1.04][v]
    main = pitch(S.shot("855655"), pr)
    crack_src = [main, pitch(S.shot("881733"), 1.02), pitch(S.shot("855653", 0), 0.99)][v]
    add(mix, fit(decay(hp(crack_src, 1100), 4, 13), n), 1.0)
    add(mix, fit(decay(bp(main, 170, 3200), 14, 48), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("556533"), pr * 1.03), 140, 1400), 10, 42), n), 0.7)
    add(mix, sub_sweep(150 * pr, 54, 24, 95, 18), 0.65)
    add(mix, click(rng, 0.6, 1800, 10000), 0.45)
    add(mix, noise_crack(rng, 1600, 7000, 7), 0.25)
    add(mix, mech(rng, n, [(44, 1.0, RIFLE_BOLT, 9, 2500, 9000)]), 0.10)
    mix = peak_eq(peak_eq(mix, 2800, 3.0, 0.9), 420, -2.5, 1.0)
    return mix


def forge_b(S, v, rng):
    """Heavy, saturated, long low end."""
    n = int(SR * 0.43)
    mix = np.zeros(n)
    pr = [1.0, 0.96, 1.03][v]
    crack_src = [S.shot("882374"), S.shot("881733"), pitch(S.shot("882374"), 0.95)][v]
    add(mix, fit(decay(hp(crack_src, 1000), 6, 22), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("388054"), pr), 55, 2600), 18, 75), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("391847"), pr * 0.97), 480), 20, 60), n), [0.45, 0.6, 0.35][v])
    add(mix, fit(decay(bp(S.shot("371041"), 90, 900), 10, 55), n), [0.0, 0.35, 0.2][v])
    add(mix, fit(decay(lp(S.shot("732089"), 170), 20, 60), n), 0.55)
    add(mix, sub_sweep(112 * pr, 37, 60, 200, 30), 0.8)
    add(mix, click(rng, 0.8, 1200, 9000), 0.75)
    add(mix, noise_crack(rng, 900, 5000, 14), 0.3)
    add(mix, mech(rng, n, [(62, 1.0, [780, 1250, 1900], 16, 900, 4000)]), 0.09)
    mix = np.tanh(1.6 * norm(mix)) / np.tanh(1.6)
    mix = punch(shelf(peak_eq(mix, 95, 3.0, 0.8), 5000, 1.5), 0.8, 5)
    return mix


def forge_c(S, v, rng):
    """Bright crack with a loud bolt and a metallic ring."""
    n = int(SR * 0.32)
    mix = np.zeros(n)
    pr = [1.0, 1.035, 0.97][v]
    main = pitch(S.shot("855842"), pr)
    add(mix, fit(decay(hp(main, 1400), 6, 20), n), 1.0)
    add(mix, fit(decay(bp(main, 200, 1400), 10, 40), n), 0.5)
    add(mix, fit(decay(bp(pitch(S.shot("556533"), pr * 0.98), 190, 4200), 10, 48), n), 0.8)
    add(mix, fit(decay(bp(pitch(S.shot("855653", v), pr), 250, 2500), 6, 30), n), 0.35)
    add(mix, fit(fade_in(decay(hp(main, 2200), 60, 55), 25, 30), n), 0.28)  # recorded rattle
    add(mix, sub_sweep(125 * pr, 60, 32, 100, 16), 0.7)
    add(mix, click(rng, 0.45, 2500, 11000), 0.55)
    t = t_axis(int(SR * 0.16))
    ring = sum(a * np.sin(2 * np.pi * f * pr * t + p) * np.exp(-t * 1000 / tau)
               for f, a, p, tau in [(1340, 1.0, 0.3, 32), (2230, 0.7, 1.1, 24), (3410, 0.5, 2.0, 17)])
    add(mix, norm(ring * np.minimum(1, t / 0.001)), 0.13)
    add(mix, mech(rng, n, [(36, 1.0, RIFLE_BOLT, 11, 2200, 10000),
                           (80, 0.75, [1600, 2700, 4100, 5600], 14, 1800, 9000)]), 0.26)
    mix = shelf(peak_eq(peak_eq(mix, 1900, 2.0, 1.0), 320, -2.0, 1.0), 4200, 3.5)
    return mix


def wren_a(S, v, rng):
    """Short dry snap."""
    n = int(SR * 0.2)
    mix = np.zeros(n)
    pr = [1.0, 1.04, 0.965][v]
    g = pitch(S.shot("828786"), pr)
    add(mix, fit(decay(hp(g, 1300), 3, 9), n), 1.0)
    add(mix, fit(decay(bp(g, 200, 5000), 5, 22), n), 0.6)
    add(mix, fit(decay(bp(pitch(S.shot("668348"), pr * [1.0, 0.97, 1.03][v]), 250, 5500), 4, 20), n), 0.7)
    add(mix, sub_sweep(215 * pr, 88, 16, 55, 10), 0.75)
    add(mix, click(rng, 0.4, 2500, 11000), 0.5)
    add(mix, mech(rng, n, [(27, 1.0, PISTOL_SLIDE, 6, 3500, 12000)]), 0.09)
    mix = peak_eq(peak_eq(mix, 3600, 3.0, 0.9), 500, -2.0, 1.0)
    return mix


def wren_b(S, v, rng):
    """Big-bore pistol with a low thump."""
    n = int(SR * 0.36)
    mix = np.zeros(n)
    pr = [1.0, 0.975, 1.02][v]
    main = pitch(S.shot("855652", v), pr)
    add(mix, fit(decay(hp(main, 900), 4, 16), n), 1.1)
    add(mix, fit(decay(bp(main, 120, 3500), 10, 48), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("371041"), pr * 1.12), 520), 8, 42), n), 0.35)
    add(mix, sub_sweep(165 * pr, 58, 36, 120, 20), 0.5)
    add(mix, click(rng, 0.6, 1800, 10000), 0.75)
    add(mix, mech(rng, n, [(40, 1.0, [1900, 3100, 4600], 10, 2000, 8000)]), 0.07)
    mix = np.tanh(1.3 * norm(mix)) / np.tanh(1.3)
    mix = punch(peak_eq(peak_eq(mix, 130, 1.0, 0.8), 2400, 3.0, 0.9), 0.8, 4)
    return mix


def wren_c(S, v, rng):
    """Bright 9 mm with a loud slide."""
    n = int(SR * 0.24)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("731942", [1, 3, 4][v]), pr)
    add(mix, fit(decay(hp(main, 350), 8, 32), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("386745"), pr), 300, 6000), 6, 30), n), 0.8)
    add(mix, fit(decay(bp(pitch(S.shot("556533"), pr * 1.3), 250, 1800), 6, 26), n), 0.45)
    add(mix, sub_sweep(195 * pr, 92, 14, 50, 9), 0.6)
    add(mix, click(rng, 0.35, 3000, 11000), 0.6)
    add(mix, mech(rng, n, [(21, 1.0, PISTOL_SLIDE, 7, 3200, 12000),
                           (57, 0.8, [3400, 5200, 6800], 9, 3000, 11000)]), 0.24)
    mix = shelf(peak_eq(mix, 400, -2.0, 1.0), 5000, 4.0)
    return mix


# Tail/far settings: natural tail sources (id, shot index, gain), IR decay, band, length, level.
OPTIONS = {
    "forge": {
        "a": dict(fn=forge_a, name="Tightline",
                  description="Tight and punchy: dry mid-forward crack, short sub kick, fast decay that stays clean on full auto.",
                  r_next=-26, tail_src=[("855655", 0, 1.0)], ir_tau=0.35, tail_lp=6000, tail_hp=110,
                  tail_len=1.0, tail_db=-14, wet=0.8, far_src=("541164", 0.35), far_lp=2300),
        "b": dict(fn=forge_b, name="Thunderhead",
                  description="Heavy and cinematic: saturated low-end punch with a long sub and a wide rolling forest echo.",
                  r_next=-17, tail_src=[("855653", 0, 1.0), ("388054", 0, 0.7)], ir_tau=0.9, tail_lp=4500,
                  tail_hp=60, tail_low=6.0, tail_len=1.9, tail_db=-9, wet=1.2, far_src=("541164", 0.8), far_lp=1700),
        "c": dict(fn=forge_c, name="Steelwork",
                  description="Crisp and mechanical: bright crack, loud bolt clack and a short metallic ring, with a crackly tail.",
                  r_next=-21, tail_src=[("881733", 0, 1.0), ("855842", 0, 0.5)], ir_tau=0.55, tail_lp=8000,
                  tail_hp=140, tail_len=1.35, tail_db=-12, wet=0.9, far_src=("541164", 0.45), far_lp=2700, extras=True),
    },
    "wren": {
        "a": dict(fn=wren_a, name="Snapshot",
                  description="Tight and punchy: a short dry snap with a small thump, built for fast clean taps.",
                  r_next=-34, tail_src=[("828786", 0, 1.0)], ir_tau=0.28, tail_lp=7000, tail_hp=180,
                  tail_len=0.75, tail_db=-16, wet=0.7, far_src=("385812", 0.5), far_lp=2900),
        "b": dict(fn=wren_b, name="Backstop",
                  description="Heavy and cinematic: big-bore thump under the snap and a long forest slap-back.",
                  r_next=-24, tail_src=[("855652", 0, 1.0)], ir_tau=0.7, tail_lp=5000, tail_hp=100, tail_low=4.0,
                  tail_len=1.4, tail_db=-11, wet=1.1, far_src=("385812", 0.8), far_lp=2200),
        "c": dict(fn=wren_c, name="Slidework",
                  description="Crisp and mechanical: bright 9 mm snap with a clearly audible slide cycling after each shot.",
                  r_next=-30, tail_src=[("731942", 1, 1.0), ("386745", 0, 0.5)], ir_tau=0.4, tail_lp=9000,
                  tail_hp=200, tail_len=0.95, tail_db=-14, wet=0.8, far_src=("385812", 0.55), far_lp=3300),
    },
}
INTERVAL_MS = {"forge": 125, "wren": 155}
WREN_OFFSET_DB = -2.5  # Wren loudness relative to Forge


# ---------------------------------------------------------------- mastering
def residual_db(x, at_ms):
    """Level 10 ms around `at_ms` relative to the file's peak sample (dB)."""
    a = int(SR * (at_ms - 5) / 1000)
    seg = x[a:a + int(SR * 0.01)]
    if len(seg) == 0:
        return -120.0
    return float(db(np.sqrt(np.mean(seg ** 2))) - db(np.max(np.abs(x))))


def master_once(dry, target_lufs, extra_tau_ms):
    x = hp(dry, 28)
    if extra_tau_ms:
        x = decay(x, 12, extra_tau_ms)
    x[:8] *= 0.5 * (1 - np.cos(np.linspace(0, np.pi, 8)))  # 0.17 ms de-click, not a fade
    x = fade_out(x, 10)
    x = norm(x)
    lo, hi = 0.8, 7.0

    def render(g):
        return fade_out(norm(hp(softclip(x, g), 20), CEIL), 10)

    if target_lufs is None:
        return render(1.6), 1.6
    if loudness(render(lo)) >= target_lufs:
        y = render(lo)
        return y * 10 ** ((target_lufs - loudness(y)) / 20), lo
    for _ in range(18):
        g = np.sqrt(lo * hi)
        if loudness(render(g)) < target_lufs:
            lo = g
        else:
            hi = g
    g = np.sqrt(lo * hi)
    return render(g), g


def master(dry, target_lufs, r_next, at_ms):
    """Loudness-matched soft clip; tightens the decay until the level at the next shot is <= r_next."""
    y, g = master_once(dry, target_lufs, None)
    if residual_db(y, at_ms) <= r_next:
        return y, g, None
    lo, hi = 8.0, 400.0
    for _ in range(12):
        tau = np.sqrt(lo * hi)
        y, g = master_once(dry, target_lufs, tau)
        if residual_db(y, at_ms) > r_next:
            hi = tau
        else:
            lo = tau
    y, g = master_once(dry, target_lufs, lo)
    return y, g, lo


def forest_ir(S, tau_s):
    m, ons = S.raw("734096")
    S.used.add("734096")
    ir = m[ons[0]:ons[0] + int(SR * 2.4)].copy()
    ir = hp(ir, 80) * np.exp(-t_axis(len(ir)) / tau_s)
    return ir / np.sqrt(np.sum(ir ** 2))


def make_tail(S, cfg, dry, far=False):
    length = min(2.0, cfg["tail_len"] * (1.45 if far else 1.0))
    n = int(SR * length)
    ir = forest_ir(S, cfg["ir_tau"] * (1.5 if far else 1.0))
    wet = fit(fftconvolve(bp(dry, 150, 6000), ir), n)
    wet = norm(fade_in(wet, 60, 0)) * cfg["wet"] * (1.4 if far else 1.0)
    nat = np.zeros(n)
    for sid, k, gain in cfg["tail_src"]:
        seg = S.shot(sid, k, dur=length)
        seg = fade_in(seg, 110, 45)  # mute the recorded blast, keep its echo in time
        nat += gain * norm(seg)
    if far:
        sid, gain = cfg["far_src"]
        nat += gain * 2.0 * norm(fade_in(S.shot(sid, 0, dur=length), 150, 60))
    x = norm(nat) + wet
    x = lp(hp(x, cfg["tail_hp"]), cfg["far_lp"] * 0.8 if far else cfg["tail_lp"])
    x = shelf(x, 220, cfg.get("tail_low", 0.0), high=False)
    t = t_axis(n)
    x *= np.exp(-t / (length / 4.2))  # extra ~-36 dB over the length so it ends in silence
    x = fade_out(fade_in(x, 25), 120)
    x -= np.mean(x)
    x = fade_out(fade_in(x, 5), 20)
    level = cfg["tail_db"] + (-1 if far else 0)
    return norm(x, 10 ** (level / 20))


def make_far_shot(S, cfg, dry, gun, rng):
    n = int(SR * 0.55)
    d = fit(hp(dry, 28), n)
    ir = forest_ir(S, 0.07)[:int(SR * 0.25)]
    body = lp(hp(d, 90), cfg["far_lp"])
    smear = fit(fftconvolve(body, ir), n)
    x = norm(body) * 0.9 + norm(smear) * 0.55
    echo_ms = 68 if gun == "forge" else 52
    add(x, norm(bp(d, 500, cfg["far_lp"])), 0.32, echo_ms)       # ground/treeline slap
    add(x, norm(bp(d, 300, 1500)), 0.16, echo_ms * 2.3)
    sid, gain = cfg["far_src"]
    real = S.shot(sid, 0, dur=0.55)
    x += gain * 0.7 * norm(lp(real, cfg["far_lp"] * 1.3))
    x = lp(x, cfg["far_lp"] * 1.6)
    # Air absorption rounds the attack: ~3 ms rise instead of a hard edge.
    r = int(SR * 0.003)
    x[:r] *= 0.5 * (1 - np.cos(np.linspace(0, np.pi, r)))
    x = decay(x, 120, 110)
    x -= np.mean(x)
    x = fade_out(x, 30)
    x[:r] *= np.linspace(0, 1, r)
    peak_db = -6.0 if gun == "forge" else -8.5
    return norm(np.tanh(1.2 * norm(x)), 10 ** (peak_db / 20))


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


def casing_shape(x, P, hold, fade_ms, div=None):
    n = len(x)
    x = lp(hp(x, P["hp"]), 14000)
    x = shelf(peak_eq(x, 4500, 3.0, 0.8), *P["shelf"])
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
    for sid, k, ratio, max_s in P["casings"]:
        x = pitch(S.event(sid, k), ratio)[:int(SR * max_s)]
        out.append(level_even(casing_shape(x, P, P["hold"], 50), P["loud"], P["peak"]))
    C = P["cascade"]
    mix = np.zeros(int(SR * C["dur"]))
    for sid, k, ratio, gain, at_ms in C["parts"]:
        add(mix, pitch(S.event(sid, k, C["dur"]), ratio), gain, at_ms)
    cascade = level_even(casing_shape(mix, P, C["hold"], C["fade"], 2.5), P["loud"] + 3.5, (C["peak"] - 2.5, C["peak"]))
    return out, cascade


def make_extras(S, out_dir, profile=None):
    """Casings and barrel hiss for one option. Returns (info `extras` object, arrays for the preview)."""
    S.used = set()
    if profile is None:  # forge/c, the approved reference: left exactly as built in round 2
        casings = make_casings(S)
        cascade = make_cascade(S)
        hiss_short, hiss_long = make_hiss(S, False), make_hiss(S, True)
        timing = RIFLE_JSON
    else:
        casings, cascade = make_casing_set(S, profile)
        hiss_short = make_hiss(S, False, **profile["hiss_short"])
        hiss_long = make_hiss(S, True, **profile["hiss_long"])
        timing = profile["json"]
    names = [f"casing_{i + 1}.wav" for i in range(len(casings))]
    for name, x in list(zip(names, casings)) + [("casing_cascade.wav", cascade),
                                                ("hiss_short.wav", hiss_short), ("hiss_long.wav", hiss_long)]:
        write(os.path.join(out_dir, name), x)
        describe(name[:-4], x)
        e = maximum_filter1d(np.abs(x), int(SR * 0.005))
        rise = np.argmax(e > 0.5 * e.max()) / SR * 1000
        rms = float(db(np.sqrt(np.mean(x ** 2))))
        print(f"      rms={rms:.1f}dBFS, envelope reaches half of peak after {rise:.0f} ms")
    info = {"casings": names, "casingCascade": "casing_cascade.wav", "casingDelayMs": list(timing["casingDelayMs"]),
            "hissShort": "hiss_short.wav", "hissLong": "hiss_long.wav", "hissMinShots": timing["hissMinShots"],
            "hissLongShots": timing["hissLongShots"], "sources": [credit(s) for s in sorted(S.used)]}
    loud = [loudness(c) for c in casings]
    print(f"      casing loudness spread: {min(loud):.1f} to {max(loud):.1f} ({max(loud) - min(loud):.1f} dB)")
    return info, dict(casings=casings, cascade=cascade, hiss_short=hiss_short, hiss_long=hiss_long)


def render_extras_preview(shots, tail, ex, info, count, interval_ms, rng):
    """A long spray the way the page plays it: a casing per shot, then cascade + long hiss."""
    last = (count - 1) * interval_ms
    n = int(SR * (last / 1000 + 1.0)) + len(ex["hiss_long"])
    out = np.zeros(n)
    extras_only = np.zeros(n)
    for i in range(count):
        add(out, pitch(shots[rng.integers(len(shots))], 1 + rng.uniform(-0.03, 0.03)), 1.0, i * interval_ms)
        delay = rng.uniform(*info["casingDelayMs"])
        add(extras_only, ex["casings"][rng.integers(len(ex["casings"]))], 1.0, i * interval_ms + delay)
    add(out, tail, 1.0, last)
    add(extras_only, ex["cascade"], 1.0, last + 450)
    add(extras_only, ex["hiss_long"] if count >= info["hissLongShots"] else ex["hiss_short"], 1.0, last + 150)
    return out + extras_only, out, extras_only


# ---------------------------------------------------------------- checks / io
def write(path, x):
    os.makedirs(os.path.dirname(path), exist_ok=True)
    sf.write(path, np.clip(x, -1, 1), SR, subtype="PCM_16")


def describe(label, x, interval_ms=None):
    pk = np.max(np.abs(x))
    att = np.max(np.abs(x[:int(SR * 0.005)]))
    b = band_db(x)
    msg = (f"  {label:13s} len={len(x) / SR:5.3f}s peak={db(pk):6.2f}dBFS loud={loudness(x):6.2f} "
           f"attack5ms={db(att) - db(pk):5.2f}dB dc={np.mean(x):+.5f} first={abs(x[0]):.4f} last={abs(x[-1]):.4f}")
    if interval_ms:
        msg += f" @{interval_ms}ms={residual_db(x, interval_ms):6.1f}dB"
    sp = np.abs(np.fft.rfft(x)) ** 2
    msg += f" centroid={np.sum(sp * np.fft.rfftfreq(len(x), 1 / SR)) / np.sum(sp):5.0f}Hz"
    msg += "  bands[20-80|80-250|250-800|800-2.5k|2.5-6k|6-16k]=" + " ".join(f"{v:5.1f}" for v in b)
    print(msg)


def render_burst(shots, tail, count, interval_ms, rng):
    n = int(SR * (count * interval_ms / 1000 + 0.6)) + len(tail)
    out = np.zeros(n)
    maxstep = 0.0
    for i in range(count):
        s = pitch(shots[rng.integers(len(shots))], 1 + rng.uniform(-0.03, 0.03))
        maxstep = max(maxstep, np.max(np.abs(np.diff(s))))
        add(out, s, 1.0, i * interval_ms)
    add(out, tail, 1.0, (count - 1) * interval_ms)
    return out, maxstep


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("input")
    ap.add_argument("output")
    ap.add_argument("--previews", default=None, help="folder for spray/tap test renders")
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

    # Pass 1: dry mixes. Pass 2: master to a common loudness.
    dry, used = {}, {}
    for gun, opts in OPTIONS.items():
        for opt, cfg in opts.items():
            S.used = set()
            seed = sum(map(ord, gun + opt))
            dry[gun, opt] = [cfg["fn"](S, v, np.random.default_rng(seed * 10 + v)) for v in range(3)]
            used[gun, opt] = set(S.used)
    nat = {k: loudness(master_once(d[0], None, None)[0]) for k, d in dry.items()}
    forge_target = max(v for (g, _), v in nat.items() if g == "forge") + 0.5
    targets = {"forge": forge_target, "wren": forge_target + WREN_OFFSET_DB}
    print("loudness targets:", {k: round(v, 2) for k, v in targets.items()},
          "natural:", {f"{g}/{o}": round(v, 2) for (g, o), v in nat.items()})

    for gun, opts in OPTIONS.items():
        iv = INTERVAL_MS[gun]
        for opt, cfg in opts.items():
            S.used = used[gun, opt]
            rng = np.random.default_rng(sum(map(ord, gun + opt)) + 99)
            out = os.path.join(args.output, gun, opt)
            print(f"\n== {gun}/{opt}  {cfg['name']}")
            shots = []
            for v, d in enumerate(dry[gun, opt]):
                y, g, tau = master(d, targets[gun], cfg["r_next"], iv)
                shots.append(y)
                write(os.path.join(out, f"shot_{v + 1}.wav"), y)
                describe(f"shot_{v + 1}", y, iv)
                print(f"      clip drive={db(g):.1f}dB extra decay tau={'none' if tau is None else f'{tau:.0f}ms'}")
            d0 = dry[gun, opt][0]
            tail = make_tail(S, cfg, d0)
            far_shot = make_far_shot(S, cfg, d0, gun, rng)
            far_tail = make_tail(S, cfg, d0, far=True)
            for name, x in [("tail", tail), ("far_shot", far_shot), ("far_tail", far_tail)]:
                write(os.path.join(out, name + ".wav"), x)
                describe(name, x)
            diffs = [float(np.sqrt(np.mean((fit(shots[0], len(s)) - s) ** 2)) / np.sqrt(np.mean(s ** 2))) for s in shots[1:]]
            print("      variation (rms of difference vs shot_1, 1.0 = unrelated):", [round(v, 2) for v in diffs])
            info = {"name": cfg["name"], "description": cfg["description"],
                    "sources": [credit(s) for s in sorted(S.used)]}
            extras = None
            if cfg.get("extras") or (gun, opt) in EXTRAS:
                info["extras"], extras = make_extras(S, out, EXTRAS.get((gun, opt)))
            with open(os.path.join(out, "info.json"), "w", encoding="utf-8") as f:
                json.dump(info, f, ensure_ascii=False, indent=2)
                f.write("\n")
            if args.previews:
                count = 12 if gun == "forge" else 5
                for kind, sh, tl in [("spray" if gun == "forge" else "tap", shots, tail), ("far", [far_shot], far_tail)]:
                    mixd, maxstep = render_burst(sh, tl, count, iv, rng)
                    pk = np.max(np.abs(mixd))
                    step = np.max(np.abs(np.diff(mixd)))
                    scale = min(1.0, CEIL / pk)
                    write(os.path.join(args.previews, f"{gun}_{opt}_{kind}.wav"), mixd * scale)
                    print(f"  preview {kind:5s} {count} shots @{iv}ms: sum peak={db(pk):+.2f}dBFS (written at {db(scale):+.2f}dB) "
                          f"dc={np.mean(mixd):+.5f} max sample step={step:.3f} (single shot {maxstep:.3f}) len={len(mixd) / SR:.2f}s")
                if extras:
                    n_ex = 25 if gun == "forge" else 12
                    full, dry_only, ex_only = render_extras_preview(shots, tail, extras, info["extras"], n_ex, iv, rng)
                    pk = np.max(np.abs(full))
                    scale = min(1.0, CEIL / pk)
                    write(os.path.join(args.previews, f"{gun}_{opt}_{'spray' if gun == 'forge' else 'tap'}{n_ex}_extras.wav"), full * scale)
                    write(os.path.join(args.previews, f"{gun}_{opt}_{'spray' if gun == 'forge' else 'tap'}{n_ex}_extras_only.wav"), ex_only)
                    a = int(SR * 0.6)
                    b = int(SR * (n_ex - 1) * iv / 1000)
                    print(f"  preview {n_ex}-shot burst + casings + cascade + long hiss: sum peak={db(pk):+.2f}dBFS "
                          f"(shots+tail alone {db(np.max(np.abs(dry_only))):+.2f}, extras alone {db(np.max(np.abs(ex_only))):+.2f}; "
                          f"written at {db(scale):+.2f}dB) dc={np.mean(full):+.5f} "
                          f"max sample step={np.max(np.abs(np.diff(full))):.3f} (shots alone {np.max(np.abs(np.diff(dry_only))):.3f}, "
                          f"extras alone {np.max(np.abs(np.diff(ex_only))):.3f}) len={len(full) / SR:.2f}s")
                    print(f"      during the burst: extras rms={db(np.sqrt(np.mean(ex_only[a:b] ** 2))):.1f}dBFS "
                          f"vs shots rms={db(np.sqrt(np.mean(dry_only[a:b] ** 2))):.1f}dBFS; "
                          f"extras 2.5-6k band={band_db(ex_only[a:b])[4]:.1f} vs shots {band_db(dry_only[a:b])[4]:.1f}")


if __name__ == "__main__":
    main()
