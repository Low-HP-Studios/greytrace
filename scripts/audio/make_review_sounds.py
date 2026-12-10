"""Build the gun review sounds: Forge rifle, Wren pistol (round 1), Anvil revolver,
Viper SMG, Kestrel bolt-action sniper (round 2), Hornet machine pistol, Lancer burst
pistol, Hush suppressed SMG, Breach pump shotgun (round 3), Arc bullpup rifle, Tally
marksman rifle, Pike light bolt sniper, Grinder belt-fed (round 4); options a/b/c each.

Layers CC0 Freesound previews (see SOURCES.md in the input folder) with
synthesized sub, click and mechanical layers, then writes for every option:
shot_1..3.wav, tail.wav, far_shot.wav, far_tail.wav and info.json
(48 kHz, 16-bit, mono). Every option also gets shell casings (casing_1..6.wav,
casing_cascade.wav) and barrel hiss (hiss_short.wav, hiss_long.wav), listed
under "extras" in its info.json (forge/c is the fixed reference set). The
Kestrel adds bolt.wav, the Breach pump.wav and shotgun hulls, and the Anvil
cyl_1..3.wav instead of casings. Also renders spray/tap previews and prints checks.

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


def ring(freqs, pr, dur=0.18):
    """Short metallic ring: damped partials (freq, gain, tau_ms)."""
    t = t_axis(int(SR * dur))
    y = sum(a * np.sin(2 * np.pi * f * pr * t + 0.9 * i) * np.exp(-t * 1000 / tau)
            for i, (f, a, tau) in enumerate(freqs))
    return norm(y * np.minimum(1, t / 0.001))


# ---- Anvil: heavy revolver (500 ms between shots)
def anvil_a(S, v, rng):
    """Dry .357 punch."""
    n = int(SR * 0.32)
    mix = np.zeros(n)
    pr = [1.0, 0.965, 1.035][v]
    main = pitch(S.shot("683186"), pr)
    b2 = pitch(S.shot("541818", [0, 2, 4][v]), pr)
    add(mix, fit(decay(hp(main, 1000), 4, 14), n), 1.0)
    add(mix, fit(decay(bp(main, 120, 3500), 14, 60), n), 1.0)
    add(mix, fit(decay(bp(b2, 150, 2500), 10, 48), n), 0.6)
    add(mix, sub_sweep(145 * pr, 50, 40, 130, 22), 0.8)
    add(mix, click(rng, 0.6, 1800, 10000), 0.5)
    add(mix, noise_crack(rng, 1500, 6500, 8), 0.25)
    return punch(peak_eq(peak_eq(mix, 2400, 2.5, 0.9), 400, -2.0, 1.0), 0.5, 4)


def anvil_b(S, v, rng):
    """Huge saturated boom."""
    n = int(SR * 0.44)
    mix = np.zeros(n)
    pr = [1.0, 0.96, 1.03][v]
    boom = pitch(S.shot("675641", [0, 4, 8][v]), pr)
    crack = [S.shot("683175"), pitch(S.shot("683186"), 0.97), pitch(S.shot("683175"), 0.95)][v]
    add(mix, fit(decay(hp(crack, 900), 5, 20), n), 1.0)
    add(mix, fit(decay(bp(boom, 45, 2000), 20, 85), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("388054"), pr), 80, 2200), 15, 60), n), 0.5)
    add(mix, fit(decay(lp(S.shot("732089"), 170), 20, 60), n), 0.5)
    add(mix, sub_sweep(108 * pr, 36, 65, 210, 32), 0.85)
    add(mix, click(rng, 0.8, 1200, 9000), 0.75)
    add(mix, noise_crack(rng, 900, 5000, 14), 0.3)
    mix = np.tanh(1.6 * norm(mix)) / np.tanh(1.6)
    return punch(shelf(peak_eq(mix, 90, 3.0, 0.8), 5000, 1.5), 1.2, 5)


def anvil_c(S, v, rng):
    """Bright crack with a steel-frame ring and a hammer clack."""
    n = int(SR * 0.36)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    main = pitch(S.shot("541818", [1, 3, 5][v]), pr)
    add(mix, fit(decay(hp(main, 1300), 5, 18), n), 1.0)
    add(mix, fit(decay(bp(main, 180, 3800), 10, 45), n), 0.9)
    add(mix, fit(decay(bp(pitch(S.shot("683186"), pr * 0.97), 150, 1500), 10, 42), n), 0.55)
    add(mix, sub_sweep(135 * pr, 55, 34, 110, 18), 0.7)
    add(mix, click(rng, 0.45, 2500, 11000), 0.55)
    add(mix, ring([(920, 1.0, 34), (1650, 0.7, 26), (2740, 0.5, 18)], pr), 0.14)
    add(mix, mech(rng, n, [(30, 1.0, [1500, 2400, 3700], 12, 1800, 8000)]), 0.14)
    return shelf(peak_eq(mix, 320, -2.0, 1.0), 4000, 3.0)


# ---- Viper: fast SMG (66 ms between shots)
def viper_a(S, v, rng):
    """Tiny dry snap, real full-auto slices."""
    n = int(SR * 0.15)
    mix = np.zeros(n)
    pr = [1.0, 1.035, 0.97][v]
    main = pitch(S.shot("740896", [0, 3, 6][v], 0.2), pr)
    add(mix, fit(decay(hp(main, 1200), 2, 7), n), 1.0)
    add(mix, fit(decay(bp(main, 250, 4500), 4, 13), n), 0.9)
    add(mix, sub_sweep(210 * pr, 85, 12, 45, 8), 0.55)
    add(mix, click(rng, 0.4, 2500, 11000), 0.5)
    add(mix, mech(rng, n, [(22, 1.0, PISTOL_SLIDE, 5, 3500, 11000)]), 0.07)
    return peak_eq(mix, 3200, 3.0, 0.9)


def viper_b(S, v, rng):
    """Thick, saturated bark."""
    n = int(SR * 0.19)
    mix = np.zeros(n)
    pr = [1.0, 0.97, 1.03][v]
    main = pitch(S.shot("676588", [1, 2, 3][v], 0.25), pr)
    add(mix, fit(decay(hp(main, 900), 3, 9), n), 1.0)
    add(mix, fit(decay(bp(main, 120, 3000), 6, 20), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("390663"), pr), 450), 5, 18), n), 0.45)
    add(mix, sub_sweep(170 * pr, 62, 18, 70, 12), 0.7)
    add(mix, click(rng, 0.6, 1800, 10000), 0.6)
    mix = np.tanh(1.4 * norm(mix)) / np.tanh(1.4)
    return punch(peak_eq(mix, 2200, 2.0, 0.9), 0.6, 4)


def viper_c(S, v, rng):
    """Bright rattle with a loud bolt."""
    n = int(SR * 0.16)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("417689", 1, 0.2), pr)
    alt = pitch(S.shot("740896", [4, 5, 7][v], 0.2), pr * 1.03)
    add(mix, fit(decay(hp(alt, 1500), 2, 8), n), 1.0)
    add(mix, fit(decay(bp(main, 200, 5000), 6, 19), n), 1.0)
    add(mix, sub_sweep(200 * pr, 90, 11, 40, 8), 0.45)
    add(mix, click(rng, 0.35, 3000, 11000), 0.6)
    add(mix, mech(rng, n, [(16, 1.0, PISTOL_SLIDE, 5, 3500, 11000),
                           (38, 0.8, [3400, 5200, 6800], 6, 3000, 10000)]), 0.2)
    return shelf(peak_eq(mix, 400, -2.0, 1.0), 4500, 3.5)


# ---- Kestrel: bolt-action sniper (1300 ms between shots)
def kestrel_a(S, v, rng):
    """Hard, focused crack over a deep kick."""
    n = int(SR * 0.40)
    mix = np.zeros(n)
    pr = [1.0, 1.0, 0.96][v]
    main = pitch(S.shot("431838", [0, 3, 0][v]), pr)
    crack = [S.shot("882374"), S.shot("881733"), pitch(S.shot("882374"), 0.96)][v]
    add(mix, fit(decay(hp(crack, 1100), 5, 18), n), 0.9)
    add(mix, fit(decay(hp(main, 900), 5, 20), n), 0.7)
    add(mix, fit(decay(bp(main, 80, 3000), 18, 70), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("556533"), pr), 140, 1400), 10, 45), n), 0.5)
    add(mix, sub_sweep(125 * pr, 42, 55, 180, 28), 0.85)
    add(mix, click(rng, 0.7, 1500, 10000), 0.6)
    add(mix, noise_crack(rng, 1200, 6000, 10), 0.3)
    return punch(peak_eq(mix, 2500, 2.5, 0.9), 0.6, 5)


def kestrel_b(S, v, rng):
    """The biggest boom: stacked low end, heavy saturation."""
    n = int(SR * 0.45)
    mix = np.zeros(n)
    pr = [1.0, 0.97, 1.02][v]
    main = pitch(S.shot("431838", [3, 0, 3][v]), pr * 0.94)
    crack = [S.shot("882374"), S.shot("881733"), pitch(S.shot("882374"), 0.94)][v]
    add(mix, fit(decay(hp(crack, 1000), 6, 24), n), 1.0)
    add(mix, fit(decay(bp(main, 50, 2600), 25, 95), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("391847"), 0.95 * pr), 480), 25, 75), n), 0.5)
    add(mix, fit(decay(bp(pitch(S.shot("675641", [4, 8, 0][v]), 0.95 * pr), 45, 1200), 25, 90), n), 0.6)
    add(mix, fit(decay(lp(S.shot("732089"), 170), 20, 70), n), 0.6)
    add(mix, sub_sweep(98 * pr, 30, 85, 260, 40), 0.95)
    add(mix, click(rng, 0.9, 1100, 9000), 0.8)
    add(mix, noise_crack(rng, 800, 4500, 18), 0.35)
    mix = np.tanh(1.8 * norm(mix)) / np.tanh(1.8)
    return punch(shelf(peak_eq(mix, 80, 3.5, 0.8), 5000, 1.5), 0.9, 5)


def kestrel_c(S, v, rng):
    """Bright crack with a long receiver ring."""
    n = int(SR * 0.42)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    main = pitch(S.shot("431838", [0, 3, 3][v]), pr * 1.02)
    met = pitch(S.shot("855842"), pr * 0.94)
    add(mix, fit(decay(hp(met, 1400), 6, 22), n), 1.0)
    add(mix, fit(decay(bp(main, 120, 3500), 15, 65), n), 0.95)
    add(mix, fit(decay(bp(pitch(S.shot("556533"), 0.92 * pr), 170, 3500), 10, 50), n), 0.6)
    add(mix, fit(fade_in(decay(hp(met, 2200), 60, 60), 25, 30), n), 0.25)
    add(mix, sub_sweep(118 * pr, 48, 48, 160, 24), 0.75)
    add(mix, click(rng, 0.5, 2500, 11000), 0.6)
    add(mix, ring([(780, 1.0, 45), (1420, 0.7, 34), (2380, 0.5, 24), (3550, 0.35, 16)], pr, 0.24), 0.15)
    add(mix, mech(rng, n, [(48, 1.0, [1100, 1800, 2900], 16, 1500, 7000)]), 0.12)
    return shelf(peak_eq(peak_eq(mix, 1700, 2.0, 1.0), 300, -2.0, 1.0), 4000, 3.0)


def with_room(S, mix, gain, tau_s=0.05):
    """Adds a short diffuse room to the shot body itself (for guns whose tail plays rarely)."""
    ir = forest_ir(S, tau_s)[:int(SR * 0.22)]
    room = fit(fftconvolve(bp(mix, 300, 5000), ir), len(mix))
    return norm(mix) + gain * norm(fade_in(room, 25, 8))


# ---- Hornet: machine pistol (62 ms between shots)
def hornet_a(S, v, rng):
    """Very short dry crack."""
    n = int(SR * 0.13)
    mix = np.zeros(n)
    pr = [1.0, 1.04, 0.965][v]
    g = pitch(S.shot("828786", 0, 0.2), pr)
    add(mix, fit(decay(hp(g, 1400), 2, 6), n), 1.0)
    add(mix, fit(decay(bp(g, 250, 5000), 3, 11), n), 0.6)
    add(mix, fit(decay(bp(pitch(S.shot("668348", 0, 0.2), pr * [1.0, 0.97, 1.03][v]), 280, 5500), 3, 11), n), 0.7)
    add(mix, sub_sweep(230 * pr, 95, 10, 40, 7), 0.6)
    add(mix, click(rng, 0.4, 2500, 11000), 0.5)
    return peak_eq(peak_eq(mix, 3800, 3.0, 0.9), 500, -2.0, 1.0)


def hornet_b(S, v, rng):
    """Thicker bark from a real rapid-fire .380."""
    n = int(SR * 0.16)
    mix = np.zeros(n)
    pr = [1.0, 0.975, 1.03][v]
    main = pitch(S.shot("159708", v, 0.2), pr)
    add(mix, fit(decay(hp(pitch(S.shot("855652", v, 0.2), pr), 1000), 2, 8), n), 0.9)
    add(mix, fit(decay(bp(main, 150, 3500), 5, 16), n), 1.0)
    add(mix, sub_sweep(190 * pr, 75, 14, 55, 9), 0.65)
    add(mix, click(rng, 0.5, 2000, 10000), 0.6)
    mix = np.tanh(1.3 * norm(mix)) / np.tanh(1.3)
    return punch(peak_eq(mix, 2600, 2.5, 0.9), 0.6, 3)


def hornet_c(S, v, rng):
    """Bright 9 mm with the slide rattling."""
    n = int(SR * 0.14)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("731942", [0, 2, 3][v], 0.2), pr)
    add(mix, fit(decay(hp(main, 400), 6, 18), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("386745", 0, 0.2), pr), 400, 6000), 6, 16), n), 0.9)
    add(mix, sub_sweep(210 * pr, 95, 10, 40, 7), 0.5)
    add(mix, click(rng, 0.35, 3000, 11000), 0.6)
    add(mix, mech(rng, n, [(14, 1.0, PISTOL_SLIDE, 5, 3500, 11000),
                           (34, 0.8, [3400, 5200, 6800], 6, 3000, 10000)]), 0.2)
    return shelf(peak_eq(mix, 400, -2.0, 1.0), 5000, 4.0)


# ---- Lancer: 3-round burst pistol (68 ms inside a burst)
def lancer_a(S, v, rng):
    """Punchy snap with a magnum-style body."""
    n = int(SR * 0.24)
    mix = np.zeros(n)
    pr = [1.0, 1.035, 0.97][v]
    g = pitch(S.shot("828786"), pr)
    add(mix, fit(decay(hp(g, 1200), 3, 9), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("668348"), pr), 250, 5000), 4, 16), n), 0.6)
    add(mix, fit(decay(bp(pitch(S.shot("683186"), pr * 1.1), 140, 2500), 6, 20), n), 0.8)
    add(mix, sub_sweep(190 * pr, 70, 18, 70, 11), 0.7)
    add(mix, click(rng, 0.45, 2200, 11000), 0.55)
    mix = peak_eq(peak_eq(mix, 3000, 3.0, 0.9), 450, -2.0, 1.0)
    return punch(with_room(S, mix, 0.16), 0.5, 4)


def lancer_b(S, v, rng):
    """Heavy thump under each of the three."""
    n = int(SR * 0.27)
    mix = np.zeros(n)
    pr = [1.0, 0.975, 1.02][v]
    main = pitch(S.shot("855652", v), pr)
    add(mix, fit(decay(hp(main, 900), 3, 11), n), 1.1)
    add(mix, fit(decay(bp(main, 120, 3500), 6, 22), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("371041"), pr * 1.12), 520), 6, 22), n), 0.4)
    add(mix, sub_sweep(160 * pr, 55, 24, 90, 14), 0.6)
    add(mix, click(rng, 0.6, 1800, 10000), 0.75)
    mix = np.tanh(1.3 * norm(mix)) / np.tanh(1.3)
    mix = peak_eq(peak_eq(mix, 130, 1.0, 0.8), 2400, 3.0, 0.9)
    return punch(with_room(S, mix, 0.2, 0.07), 0.8, 4)


def lancer_c(S, v, rng):
    """Bright crack and a loud slide."""
    n = int(SR * 0.24)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("731942", [1, 3, 4][v]), pr)
    add(mix, fit(decay(hp(main, 350), 6, 24), n), 1.0)
    add(mix, fit(decay(hp(pitch(S.shot("541818", [0, 2, 5][v]), pr * 1.08), 1200), 3, 10), n), 0.7)
    add(mix, fit(decay(bp(pitch(S.shot("386745"), pr), 300, 6000), 6, 22), n), 0.9)
    add(mix, sub_sweep(195 * pr, 85, 15, 55, 9), 0.6)
    add(mix, click(rng, 0.35, 3000, 11000), 0.6)
    add(mix, mech(rng, n, [(19, 1.0, PISTOL_SLIDE, 6, 3200, 12000),
                           (44, 0.8, [3400, 5200, 6800], 8, 3000, 11000)]), 0.22)
    mix = shelf(peak_eq(mix, 400, -2.0, 1.0), 5000, 4.0)
    return with_room(S, mix, 0.16)


# ---- Hush: integrally suppressed SMG (90 ms between shots)
HUSH_BOLT = [1100, 1750, 2600, 3700]


def hush_a(S, v, rng):
    """Short soft chuff, light action."""
    n = int(SR * 0.18)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    main = pitch(S.shot("828790", v, 0.25), pr)
    add(mix, fit(decay(bp(main, 150, 4000), 5, 18), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("693855", 0, 0.2), pr), 200, 3000), 4, 16), n), 0.5)
    add(mix, sub_sweep(160 * pr, 70, 16, 60, 10), 0.6)
    add(mix, click(rng, 1.0, 800, 5000), 0.3)
    add(mix, mech(rng, n, [(24, 1.0, HUSH_BOLT, 8, 1500, 7000), (52, 0.7, [1400, 2200, 3300], 9, 1500, 6000)]), 0.3)
    return lp(peak_eq(mix, 700, 2.0, 0.9), 6000)


def hush_b(S, v, rng):
    """Deep thud, the darkest of the three."""
    n = int(SR * 0.21)
    mix = np.zeros(n)
    pr = [1.0, 0.97, 1.03][v]
    main = pitch(S.shot("242846", [0, 2, 4][v], 0.25), pr * 0.92)
    add(mix, fit(decay(lp(main, 4000), 6, 22), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("693855", 0, 0.2), pr * 0.9), 120, 2000), 6, 22), n), 0.7)
    add(mix, sub_sweep(130 * pr, 50, 26, 90, 14), 0.45)
    add(mix, click(rng, 1.2, 600, 4000), 0.4)
    mix = np.tanh(1.5 * norm(mix)) / np.tanh(1.5)
    add(mix, mech(rng, n, [(28, 1.0, [800, 1300, 2000], 11, 900, 4500), (58, 0.7, [1000, 1600, 2400], 11, 900, 4000)]), 0.4)
    return lp(peak_eq(mix, 110, 1.0, 0.8), 5500)


def hush_c(S, v, rng):
    """Mostly machine: a muted pop under a loud bolt clack."""
    n = int(SR * 0.19)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("867604", 0, 0.2), pr)
    add(mix, fit(decay(bp(main, 200, 5000), 4, 16), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("828790", [2, 0, 1][v], 0.2), pr), 150, 3000), 5, 18), n), 0.6)
    add(mix, sub_sweep(150 * pr, 65, 18, 65, 10), 0.6)
    add(mix, click(rng, 0.8, 1000, 6000), 0.35)
    add(mix, fade_out(pitch(S.shot("795318", [0, 3, 5][v], 0.08), pr * 0.9), 20), 0.45, 30)  # real steel click
    add(mix, mech(rng, n, [(22, 1.0, HUSH_BOLT, 9, 1800, 8000), (55, 0.85, [1500, 2400, 3500, 4800], 10, 1800, 8000)]), 0.45)
    return lp(peak_eq(mix, 2800, 2.0, 0.9), 7500)


# ---- Breach: pump shotgun (900 ms between shots)
def breach_a(S, v, rng):
    """Tight, hard 12-gauge slam."""
    n = int(SR * 0.38)
    mix = np.zeros(n)
    pr = [1.0, 0.965, 1.035][v]
    main = pitch(S.shot("702672"), pr)
    add(mix, fit(decay(hp(main, 900), 5, 18), n), 1.0)
    add(mix, fit(decay(bp(main, 90, 3000), 22, 90), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("159710"), pr), 120, 2500), 16, 70), n), 0.8)
    add(mix, sub_sweep(125 * pr, 42, 50, 170, 26), 0.55)
    add(mix, click(rng, 0.7, 1500, 10000), 0.6)
    add(mix, noise_crack(rng, 500, 7000, 22, 120), 0.4)
    return punch(shelf(peak_eq(peak_eq(mix, 2200, 2.5, 0.9), 400, -1.5, 1.0), 4500, 2.0), 0.6, 5)


def breach_b(S, v, rng):
    """The widest blast: stacked boom and long sub."""
    n = int(SR * 0.45)
    mix = np.zeros(n)
    pr = [1.0, 0.96, 1.03][v]
    add(mix, fit(decay(hp([S.shot("159710"), S.shot("702672"), pitch(S.shot("159710"), 0.95)][v], 900), 6, 24), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("660299"), pr), 45, 2800), 25, 95), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("486060", [0, 2, 6][v]), pr), 45, 1500), 25, 90), n), 0.6)
    add(mix, fit(decay(lp(S.shot("732089"), 170), 20, 70), n), 0.55)
    add(mix, sub_sweep(98 * pr, 30, 85, 260, 40), 0.9)
    add(mix, click(rng, 0.9, 1100, 9000), 0.8)
    add(mix, noise_crack(rng, 400, 6000, 32, 160), 0.5)
    mix = np.tanh(1.8 * norm(mix)) / np.tanh(1.8)
    return punch(shelf(peak_eq(mix, 85, 3.5, 0.8), 4500, 2.5), 1.0, 5)


def breach_c(S, v, rng):
    """Bright, ragged blast with a receiver ring."""
    n = int(SR * 0.42)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    main = pitch(S.shot("159710"), pr)
    add(mix, fit(decay(hp(pitch(S.shot("702672"), pr * 1.04), 1300), 6, 22), n), 1.0)
    add(mix, fit(decay(bp(main, 110, 4000), 20, 85), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("660299"), pr * 1.05), 150, 2000), 16, 70), n), 0.6)
    add(mix, sub_sweep(118 * pr, 46, 46, 160, 24), 0.6)
    add(mix, click(rng, 0.5, 2500, 11000), 0.6)
    add(mix, noise_crack(rng, 1200, 9000, 26, 140), 0.5)
    add(mix, ring([(640, 1.0, 40), (1180, 0.7, 30), (2050, 0.5, 22), (3300, 0.35, 15)], pr, 0.22), 0.13)
    add(mix, mech(rng, n, [(46, 1.0, [1000, 1700, 2700], 16, 1500, 7000)]), 0.12)
    return shelf(peak_eq(peak_eq(mix, 1700, 2.0, 1.0), 300, -2.0, 1.0), 4000, 3.5)


# ---- Arc: bullpup auto rifle (95 ms between shots). Higher, tighter and more mechanical than the Forge.
ARC_BOLT = [1700, 2800, 4300, 6100]


def arc_a(S, v, rng):
    """Short high crack with the action clacking right behind it."""
    n = int(SR * 0.22)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("416417", [2, 3, 4][v], 0.3), pr * 1.05)
    add(mix, fit(decay(hp(main, 1300), 5, 17), n), 1.0)
    add(mix, fit(decay(bp(main, 250, 4000), 12, 38), n), 1.0)
    add(mix, sub_sweep(165 * pr, 62, 22, 80, 14), 0.4)
    add(mix, click(rng, 0.45, 2500, 11000), 0.5)
    add(mix, mech(rng, n, [(30, 1.0, ARC_BOLT, 8, 2500, 10000), (62, 0.8, [2000, 3300, 5000], 9, 2200, 9000)]), 0.22)
    return peak_eq(peak_eq(mix, 3200, 3.0, 0.9), 450, -2.0, 1.0)


def arc_b(S, v, rng):
    """Thicker bark with a low thump."""
    n = int(SR * 0.25)
    mix = np.zeros(n)
    pr = [1.0, 0.97, 1.03][v]
    main = pitch(S.shot("165809", [0, 2, 4][v], 0.3), pr)
    add(mix, fit(decay(hp(main, 1100), 4, 14), n), 1.0)
    add(mix, fit(decay(bp(main, 180, 3500), 12, 34), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("696023", 0, 0.3), pr), 600), 10, 32), n), 0.5)
    add(mix, sub_sweep(140 * pr, 52, 28, 100, 16), 0.55)
    add(mix, click(rng, 0.6, 1800, 10000), 0.6)
    mix = np.tanh(1.4 * norm(mix)) / np.tanh(1.4)
    add(mix, mech(rng, n, [(32, 1.0, ARC_BOLT, 9, 2200, 9000), (66, 0.8, [1800, 2900, 4400], 10, 2000, 8000)]), 0.18)
    return punch(peak_eq(mix, 2600, 2.5, 0.9), 0.6, 4)


def arc_c(S, v, rng):
    """The most mechanical: bright crack, a real steel click and a short ring."""
    n = int(SR * 0.24)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    crack = pitch(S.shot("855655", 0, 0.3), pr * 1.06)
    body = pitch(S.shot("416417", [3, 4, 2][v], 0.3), pr * 1.03)
    add(mix, fit(decay(hp(crack, 1600), 4, 13), n), 1.0)
    add(mix, fit(decay(bp(body, 250, 4500), 10, 30), n), 0.9)
    add(mix, sub_sweep(160 * pr, 64, 20, 75, 13), 0.45)
    add(mix, click(rng, 0.4, 3000, 11000), 0.55)
    add(mix, ring([(2100, 1.0, 22), (3500, 0.7, 16), (5200, 0.5, 11)], pr, 0.12), 0.12)
    add(mix, fade_out(pitch(S.shot("795318", [1, 4, 6][v], 0.08), pr), 20), 0.4, 34)
    add(mix, mech(rng, n, [(28, 1.0, ARC_BOLT, 9, 2500, 10000), (60, 0.85, [2000, 3300, 5000, 6800], 10, 2200, 10000)]), 0.32)
    return shelf(peak_eq(mix, 350, -2.0, 1.0), 4000, 4.0)


# ---- Tally: semi-auto marksman rifle (222 ms between shots). The body carries a little room.
def tally_a(S, v, rng):
    """Hard, dry .308 crack."""
    n = int(SR * 0.34)
    mix = np.zeros(n)
    pr = [1.0, 0.97, 1.03][v]
    main = pitch(S.shot("712577"), pr)
    add(mix, fit(decay(hp(main, 1100), 5, 16), n), 1.0)
    add(mix, fit(decay(bp(main, 110, 3500), 16, 55), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("764954", [1, 3, 6][v]), pr), 200, 3000), 12, 45), n), 0.6)
    add(mix, sub_sweep(135 * pr, 46, 42, 150, 22), 0.6)
    add(mix, click(rng, 0.6, 1800, 10000), 0.55)
    mix = peak_eq(peak_eq(mix, 2600, 2.5, 0.9), 400, -1.5, 1.0)
    return punch(with_room(S, mix, 0.16), 0.5, 5)


def tally_b(S, v, rng):
    """Big wooded-valley rifle: warm body, long low push."""
    n = int(SR * 0.40)
    mix = np.zeros(n)
    pr = [1.0, 0.965, 1.03][v]
    main = pitch(S.shot("883067"), pr)
    add(mix, fit(decay(hp(main, 1000), 6, 20), n), 1.0)
    add(mix, fit(decay(bp(main, 90, 3000), 20, 70), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("385785"), pr), 700), 18, 60), n), 0.5)
    add(mix, fit(decay(bp(pitch(S.shot("696023"), pr * [1.0, 1.04, 0.96][v]), 150, 2500), 14, 55), n), 0.5)
    add(mix, sub_sweep(112 * pr, 38, 55, 190, 30), 0.6)
    add(mix, click(rng, 0.8, 1300, 9000), 0.7)
    mix = np.tanh(1.5 * norm(mix)) / np.tanh(1.5)
    mix = shelf(peak_eq(mix, 100, 2.0, 0.8), 5000, 2.0)
    return punch(with_room(S, mix, 0.22, 0.08), 0.8, 5)


def tally_c(S, v, rng):
    """Bright crack with a receiver ping and an op-rod clack."""
    n = int(SR * 0.36)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    main = pitch(S.shot("764954", [1, 3, 6][v]), pr)
    add(mix, fit(decay(hp(pitch(S.shot("712577"), pr * 1.04), 1400), 5, 17), n), 1.0)
    add(mix, fit(decay(bp(main, 150, 4500), 16, 60), n), 1.0)
    add(mix, fit(decay(bp(pitch(S.shot("696023"), pr), 150, 1800), 14, 50), n), 0.5)
    add(mix, sub_sweep(128 * pr, 48, 40, 140, 20), 0.55)
    add(mix, click(rng, 0.45, 2500, 11000), 0.6)
    add(mix, ring([(1900, 1.0, 38), (3150, 0.7, 28), (4700, 0.4, 18)], pr, 0.2), 0.13)
    add(mix, mech(rng, n, [(55, 1.0, [1300, 2100, 3400, 5000], 13, 1800, 9000),
                           (105, 0.7, [1600, 2600, 4000], 12, 1800, 8000)]), 0.2)
    mix = shelf(peak_eq(mix, 320, -2.0, 1.0), 4000, 3.5)
    return with_room(S, mix, 0.16)


# ---- Pike: light, fast bolt sniper (600 ms rechamber). Whip crack, lean low end of its own.
def pike_a(S, v, rng):
    """Whip-thin crack, very little boom."""
    n = int(SR * 0.28)
    mix = np.zeros(n)
    pr = [1.0, 1.035, 0.97][v]
    crack = pitch(S.shot("712577"), pr * 1.08)  # one clean, dense crack instead of three uneven takes
    add(mix, fit(decay(hp(crack, 1300), 8, 30), n), 1.0)
    add(mix, fit(decay(bp(crack, 450, 3500), 14, 50), n), 0.7)
    add(mix, fit(decay(hp(pitch(S.shot("764954", 3), pr * 1.06), 1800), 5, 16), n), 0.5)
    add(mix, sub_sweep(155 * pr, 62, 24, 80, 14), 0.32)
    add(mix, click(rng, 0.4, 3000, 12000), 0.5)
    add(mix, noise_crack(rng, 2200, 9000, 6), 0.35)
    return peak_eq(mix, 3000, 2.5, 0.9)


def pike_b(S, v, rng):
    """Fuller body under the whip, still lean."""
    n = int(SR * 0.33)
    mix = np.zeros(n)
    pr = [1.0, 0.97, 1.03][v]
    main = pitch(S.shot("883067"), pr * 1.06)
    add(mix, fit(decay(hp(main, 1300), 8, 28), n), 1.0)
    add(mix, fit(decay(bp(main, 300, 3200), 16, 60), n), 0.9)
    add(mix, fit(decay(lp(pitch(S.shot("385785"), pr * 1.1), 800), 12, 42), n), 0.3)
    add(mix, sub_sweep(135 * pr, 52, 36, 120, 18), 0.32)
    add(mix, click(rng, 0.5, 2200, 11000), 0.65)
    add(mix, noise_crack(rng, 1800, 8000, 6), 0.35)
    mix = np.tanh(1.3 * norm(mix)) / np.tanh(1.3)
    return punch(peak_eq(mix, 2800, 2.5, 0.9), 0.7, 4)


def pike_c(S, v, rng):
    """Brightest: metallic snap with a thin high ring."""
    n = int(SR * 0.30)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.97][v]
    met = pitch(S.shot("855842"), pr * 1.12)
    add(mix, fit(decay(hp(met, 1700), 6, 20), n), 1.0)
    add(mix, fit(decay(hp(pitch(S.shot("712577"), pr * 1.08), 1200), 8, 28), n), 0.8)
    add(mix, fit(decay(bp(pitch(S.shot("696023"), pr * 1.08), 300, 3800), 14, 50), n), 0.7)
    add(mix, sub_sweep(150 * pr, 60, 26, 90, 14), 0.28)
    add(mix, click(rng, 0.35, 3000, 12000), 0.6)
    add(mix, ring([(1500, 1.0, 34), (2600, 0.7, 26), (4100, 0.5, 18), (5900, 0.3, 12)], pr, 0.2), 0.15)
    add(mix, mech(rng, n, [(40, 1.0, [1800, 2900, 4500], 11, 2200, 9000)]), 0.12)
    return shelf(peak_eq(mix, 350, -2.0, 1.0), 4000, 4.0)


# ---- Grinder: belt-fed heavy (77 ms between shots). Low end from the machine-gun recordings themselves.
def grinder_a(S, v, rng):
    """Tight, even chug."""
    n = int(SR * 0.19)
    mix = np.zeros(n)
    pr = [1.0, 0.975, 1.025][v]
    low = pitch(S.shot("486053", 1, 0.25), pr)
    add(mix, fit(decay(hp(pitch(S.shot("165809", 3, 0.25), pr * 0.96), 1000), 3, 10), n), 1.0)
    add(mix, fit(decay(bp(low, 60, 2200), 12, 26), n), 1.0)
    add(mix, sub_sweep(125 * pr, 50, 20, 70, 12), 0.45)
    add(mix, click(rng, 0.6, 1800, 10000), 0.55)
    add(mix, mech(rng, n, [(26, 1.0, [1000, 1700, 2700], 9, 1500, 7000)]), 0.12)
    return punch(peak_eq(mix, 2200, 2.5, 0.9), 0.5, 4)


def grinder_b(S, v, rng):
    """Deep hammering: the heaviest per shot."""
    n = int(SR * 0.21)
    mix = np.zeros(n)
    pr = [1.0, 0.965, 1.03][v]
    main = pitch(S.shot("417688", [8, 9, 10][v], 0.25), pr * 0.95)
    add(mix, fit(decay(hp(main, 900), 4, 12), n), 1.0)
    add(mix, fit(decay(bp(main, 80, 2600), 12, 28), n), 1.0)
    add(mix, fit(decay(lp(pitch(S.shot("486053", [1, 3, 0][v], 0.25), pr * 0.92), 320), 12, 28), n), 0.7)
    add(mix, fit(decay(lp(pitch(S.shot("385785", 0, 0.25), pr * 0.9), 500), 10, 26), n), 0.4)
    add(mix, sub_sweep(110 * pr, 42, 24, 80, 14), 0.5)
    add(mix, click(rng, 0.8, 1300, 9000), 0.7)
    mix = np.tanh(1.6 * norm(mix)) / np.tanh(1.6)
    return punch(shelf(peak_eq(mix, 95, 2.0, 0.8), 4500, 2.0), 0.9, 4)


def grinder_c(S, v, rng):
    """Bright bark with the feed tray and belt rattling."""
    n = int(SR * 0.2)
    mix = np.zeros(n)
    pr = [1.0, 1.03, 0.975][v]
    main = pitch(S.shot("165809", 4, 0.25), pr * 0.94)
    add(mix, fit(decay(hp(main, 1200), 4, 12), n), 1.0)
    add(mix, fit(decay(bp(main, 200, 4000), 10, 26), n), 0.9)
    add(mix, fit(decay(bp(pitch(S.shot("486053", 0, 0.25), pr), 60, 1500), 12, 26), n), 0.7)
    add(mix, sub_sweep(120 * pr, 50, 20, 70, 12), 0.4)
    add(mix, click(rng, 0.45, 2500, 11000), 0.55)
    add(mix, fade_out(hp(S.event("881369", [1, 6, 4][v], 0.07), 1200), 25), 0.22, 30)  # belt/link foley
    add(mix, mech(rng, n, [(24, 1.0, [900, 1500, 2400, 3800], 10, 1500, 8000),
                           (50, 0.8, [1200, 2000, 3100], 10, 1500, 8000)]), 0.28)
    return shelf(peak_eq(mix, 350, -2.0, 1.0), 4000, 3.5)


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
OPTIONS.update({
    "anvil": {
        "a": dict(fn=anvil_a, name="Gavel",
                  description="Tight and punchy: a dry magnum crack with a hard low kick and a short, clean echo.",
                  r_next=-10, tail_src=[("683175", 0, 1.0)], ir_tau=0.45, tail_lp=6000, tail_hp=110,
                  tail_len=1.2, tail_db=-13, wet=0.8, far_src=("385812", 0.5), far_lp=2500),
        "b": dict(fn=anvil_b, name="Landslide",
                  description="Heavy and cinematic: a huge saturated boom with a long sub and a rolling echo.",
                  r_next=-10, tail_src=[("683175", 0, 1.0), ("675641", 0, 0.7), ("388054", 0, 0.5)], ir_tau=0.9,
                  tail_lp=4500, tail_hp=60, tail_low=6.0, tail_len=1.9, tail_db=-9, wet=1.2,
                  far_src=("541164", 0.7), far_lp=1800),
        "c": dict(fn=anvil_c, name="Bellfounder",
                  description="Crisp and mechanical: bright crack, a steel-frame ring and a hammer clack.",
                  r_next=-10, tail_src=[("683175", 0, 0.8), ("541818", 1, 0.6)], ir_tau=0.6, tail_lp=8000,
                  tail_hp=130, tail_len=1.5, tail_db=-12, wet=1.0, far_src=("385812", 0.5), far_lp=2800),
    },
    "viper": {
        "a": dict(fn=viper_a, name="Stitch",
                  description="Tight and punchy: tiny dry snaps that stay separate at full rate.",
                  r_next=-24, tail_src=[("seg", "740896", 2.98, 1.0)], ir_tau=0.3, tail_lp=7000, tail_hp=170,
                  tail_len=0.8, tail_db=-15, wet=0.7, far_src=("385812", 0.45), far_lp=3000),
        "b": dict(fn=viper_b, name="Buzzsaw",
                  description="Heavy and cinematic: a thick saturated bark with more low end and a wider echo.",
                  r_next=-19, tail_src=[("390663", 0, 1.0), ("seg", "740896", 2.98, 0.6)], ir_tau=0.55,
                  tail_lp=5000, tail_hp=110, tail_low=3.0, tail_len=1.2, tail_db=-12, wet=1.0,
                  far_src=("385812", 0.7), far_lp=2300),
        "c": dict(fn=viper_c, name="Ratchet",
                  description="Crisp and mechanical: a bright rattle with the bolt clattering between shots.",
                  r_next=-22, tail_src=[("seg", "417689", 1.22, 1.0)], ir_tau=0.4, tail_lp=9000, tail_hp=190,
                  tail_len=0.95, tail_db=-14, wet=0.8, far_src=("385812", 0.5), far_lp=3300),
    },
    "kestrel": {
        "a": dict(fn=kestrel_a, name="Longshot",
                  description="Tight and punchy: a hard focused crack over a deep kick, with a clean valley echo.",
                  r_next=-10, tail_src=[("431838", 0, 1.0)], ir_tau=0.8, tail_lp=6000, tail_hp=90,
                  tail_len=1.7, tail_db=-10, wet=1.0, far_src=("541164", 0.6), far_lp=2200),
        "b": dict(fn=kestrel_b, name="Thunderclap",
                  description="Heavy and cinematic: the biggest boom, stacked low end and a long rolling tail.",
                  r_next=-10, tail_src=[("431838", 3, 1.0), ("388054", 0, 0.6), ("855653", 0, 0.6)], ir_tau=1.2,
                  tail_lp=4500, tail_hp=50, tail_low=6.0, tail_len=2.0, tail_db=-7, wet=1.3,
                  far_src=("541164", 0.9), far_lp=1600),
        "c": dict(fn=kestrel_c, name="Ironbolt",
                  description="Crisp and mechanical: bright crack, a long receiver ring and a crackly tail.",
                  r_next=-10, tail_src=[("431838", 0, 1.0), ("881733", 0, 0.6)], ir_tau=0.95, tail_lp=8000,
                  tail_hp=110, tail_len=1.85, tail_db=-9, wet=1.1, far_src=("541164", 0.6), far_lp=2500),
    },
})
OPTIONS.update({
    "hornet": {
        "a": dict(fn=hornet_a, name="Wasp",
                  description="Tight and punchy: a very short dry crack that buzzes cleanly at full rate.",
                  r_next=-26, tail_src=[("828786", 0, 1.0)], ir_tau=0.28, tail_lp=7000, tail_hp=190,
                  tail_len=0.7, tail_db=-16, wet=0.7, far_src=("385812", 0.45), far_lp=3000),
        "b": dict(fn=hornet_b, name="Swarm",
                  description="Heavy and cinematic: a thicker bark with more low end and a wider echo.",
                  r_next=-20, tail_src=[("855652", 0, 1.0), ("seg", "159708", 1.75, 0.6)], ir_tau=0.5,
                  tail_lp=5000, tail_hp=120, tail_low=3.0, tail_len=1.1, tail_db=-12, wet=1.0,
                  far_src=("385812", 0.7), far_lp=2300),
        "c": dict(fn=hornet_c, name="Stinger",
                  description="Crisp and mechanical: bright 9 mm snaps with the slide rattling in between.",
                  r_next=-22, tail_src=[("731942", 1, 1.0), ("386745", 0, 0.5)], ir_tau=0.35, tail_lp=9000,
                  tail_hp=200, tail_len=0.85, tail_db=-14, wet=0.8, far_src=("385812", 0.5), far_lp=3300),
    },
    "lancer": {
        "a": dict(fn=lancer_a, name="Triplet",
                  description="Tight and punchy: three hard snaps with a short room on each.",
                  r_next=-18, tail_src=[("828786", 0, 1.0), ("683175", 0, 0.5)], ir_tau=0.35, tail_lp=7000,
                  tail_hp=160, tail_len=0.9, tail_db=-14, wet=0.8, far_src=("385812", 0.5), far_lp=2900),
        "b": dict(fn=lancer_b, name="Trident",
                  description="Heavy and cinematic: a thump under every round and a long slap-back after the burst.",
                  r_next=-16, tail_src=[("855652", 0, 1.0)], ir_tau=0.7, tail_lp=5000, tail_hp=100, tail_low=4.0,
                  tail_len=1.4, tail_db=-11, wet=1.1, far_src=("385812", 0.8), far_lp=2200),
        "c": dict(fn=lancer_c, name="Rivet",
                  description="Crisp and mechanical: bright cracks with the slide hammering through the burst.",
                  r_next=-18, tail_src=[("731942", 1, 1.0), ("386745", 0, 0.5)], ir_tau=0.45, tail_lp=9000,
                  tail_hp=190, tail_len=1.0, tail_db=-13, wet=0.9, far_src=("385812", 0.55), far_lp=3300),
    },
    "hush": {
        "a": dict(fn=hush_a, name="Whisper",
                  description="Tight and punchy: a short soft chuff with a light, quick action.",
                  r_next=-24, tail_src=[("828790", 2, 1.0)], ir_tau=0.2, tail_lp=3200, tail_hp=180,
                  tail_len=0.6, tail_db=-19, wet=0.6, far_src=("385812", 0.2), far_lp=1500),
        "b": dict(fn=hush_b, name="Thud",
                  description="Heavy and cinematic: a deep muffled thud with a low bolt knock.",
                  r_next=-20, tail_src=[("828790", 2, 1.0), ("seg", "660299", 0.3, 0.4)], ir_tau=0.3, tail_lp=2400,
                  tail_hp=110, tail_low=3.0, tail_len=0.8, tail_db=-17, wet=0.8, far_src=("385812", 0.2), far_lp=1200),
        "c": dict(fn=hush_c, name="Piston",
                  description="Crisp and mechanical: a muted pop under a loud, steely bolt clack.",
                  r_next=-22, tail_src=[("828790", 0, 1.0)], ir_tau=0.22, tail_lp=3800, tail_hp=200,
                  tail_len=0.65, tail_db=-18, wet=0.6, far_src=("385812", 0.2), far_lp=1700),
    },
    "breach": {
        "a": dict(fn=breach_a, name="Slamfire",
                  description="Tight and punchy: a hard 12-gauge slam with a deep kick and a clean echo.",
                  r_next=-10, tail_src=[("702672", 0, 1.0), ("660299", 0, 0.6)], ir_tau=0.8, tail_lp=6000,
                  tail_hp=90, tail_len=1.7, tail_db=-10, wet=1.0, far_src=("541164", 0.6), far_lp=2200),
        "b": dict(fn=breach_b, name="Avalanche",
                  description="Heavy and cinematic: the widest blast, stacked boom and a long rolling tail.",
                  r_next=-10, tail_src=[("660299", 0, 1.0), ("486060", 2, 0.7), ("388054", 0, 0.5)], ir_tau=1.2,
                  tail_lp=4800, tail_hp=50, tail_low=6.0, tail_len=2.0, tail_db=-7, wet=1.3,
                  far_src=("541164", 0.9), far_lp=1700),
        "c": dict(fn=breach_c, name="Gatecrash",
                  description="Crisp and mechanical: a bright ragged blast with a ringing receiver and a crackly tail.",
                  r_next=-10, tail_src=[("660299", 0, 0.8), ("881733", 0, 0.7)], ir_tau=0.95, tail_lp=8500,
                  tail_hp=110, tail_len=1.85, tail_db=-9, wet=1.1, far_src=("541164", 0.6), far_lp=2600),
    },
})
OPTIONS.update({
    "arc": {
        "a": dict(fn=arc_a, name="Shortstroke",
                  description="Tight and punchy: a short high crack with the action clacking right behind it.",
                  r_next=-24, tail_src=[("416417", 2, 1.0)], ir_tau=0.35, tail_lp=7000, tail_hp=140,
                  tail_len=0.95, tail_db=-14, wet=0.8, far_src=("541164", 0.35), far_lp=2600),
        "b": dict(fn=arc_b, name="Cheekweld",
                  description="Heavy and cinematic: a thicker bark with a low thump and a wider echo.",
                  r_next=-20, tail_src=[("seg", "165809", 1.2, 1.0), ("696023", 0, 0.6)], ir_tau=0.7, tail_lp=5200,
                  tail_hp=90, tail_low=3.0, tail_len=1.5, tail_db=-11, wet=1.1, far_src=("541164", 0.6), far_lp=2000),
        "c": dict(fn=arc_c, name="Clockwork",
                  description="Crisp and mechanical: bright crack, a steel click and a short ring on every round.",
                  r_next=-22, tail_src=[("416417", 3, 1.0), ("855655", 0, 0.6)], ir_tau=0.5, tail_lp=9000,
                  tail_hp=150, tail_len=1.2, tail_db=-12, wet=0.9, far_src=("541164", 0.4), far_lp=3000),
    },
    "tally": {
        "a": dict(fn=tally_a, name="Plumbline",
                  description="Tight and punchy: a hard dry .308 crack with a clean, long echo.",
                  r_next=-24, tail_src=[("712577", 0, 1.0), ("883067", 0, 0.6)], ir_tau=0.7, tail_lp=6500,
                  tail_hp=100, tail_len=1.5, tail_db=-11, wet=0.9, far_src=("541164", 0.5), far_lp=2300),
        "b": dict(fn=tally_b, name="Longacre",
                  description="Heavy and cinematic: a warm, weighty rifle with a long rolling valley tail.",
                  r_next=-20, tail_src=[("883067", 0, 1.0), ("385785", 0, 0.5), ("696023", 0, 0.5)], ir_tau=1.1,
                  tail_lp=4800, tail_hp=60, tail_low=5.0, tail_len=2.0, tail_db=-8, wet=1.2,
                  far_src=("541164", 0.8), far_lp=1800),
        "c": dict(fn=tally_c, name="Sear",
                  description="Crisp and mechanical: bright crack, a receiver ping and the op-rod clacking home.",
                  r_next=-22, tail_src=[("764954", 1, 1.0), ("883067", 0, 0.7)], ir_tau=0.85, tail_lp=8500,
                  tail_hp=120, tail_len=1.7, tail_db=-10, wet=1.0, far_src=("541164", 0.5), far_lp=2700),
    },
    "pike": {
        "a": dict(fn=pike_a, name="Whipcrack",
                  description="Tight and punchy: a whip-thin crack with almost no boom and a quick echo.",
                  r_next=-10, tail_src=[("764954", 3, 1.0), ("696023", 0, 0.6)], ir_tau=0.6, tail_lp=7500,
                  tail_hp=150, tail_len=1.3, tail_db=-12, wet=0.9, far_src=("541164", 0.4), far_lp=2800),
        "b": dict(fn=pike_b, name="Longbow",
                  description="Heavy and cinematic: a fuller body under the whip and a longer wooded tail.",
                  r_next=-10, tail_src=[("883067", 0, 1.0), ("696023", 0, 0.5)], ir_tau=0.9, tail_lp=5500,
                  tail_hp=100, tail_low=2.0, tail_len=1.7, tail_db=-10, wet=1.1, far_src=("541164", 0.6), far_lp=2200),
        "c": dict(fn=pike_c, name="Needle",
                  description="Crisp and mechanical: the brightest snap, with a thin high ring off the barrel.",
                  r_next=-10, tail_src=[("696023", 0, 0.8), ("881733", 0, 0.7)], ir_tau=0.7, tail_lp=9500,
                  tail_hp=170, tail_len=1.45, tail_db=-11, wet=1.0, far_src=("541164", 0.4), far_lp=3200),
    },
    "grinder": {
        "a": dict(fn=grinder_a, name="Treadmill",
                  description="Tight and punchy: an even, dry chug that stays separate at full rate.",
                  r_next=-22, tail_src=[("seg", "165809", 1.2, 1.0)], ir_tau=0.5, tail_lp=6000, tail_hp=100,
                  tail_len=1.3, tail_db=-12, wet=0.9, far_src=("541164", 0.5), far_lp=2300),
        "b": dict(fn=grinder_b, name="Jackhammer",
                  description="Heavy and cinematic: deep hammering rounds and a long, low roll after the burst.",
                  r_next=-18, tail_src=[("seg", "417688", 2.62, 1.0), ("seg", "165809", 3.2, 0.5)], ir_tau=1.0,
                  tail_lp=4800, tail_hp=55, tail_low=5.0, tail_len=1.9, tail_db=-9, wet=1.2,
                  far_src=("541164", 0.8), far_lp=1800),
        "c": dict(fn=grinder_c, name="Chainlink",
                  description="Crisp and mechanical: a bright bark with the feed tray and belt rattling through it.",
                  r_next=-20, tail_src=[("seg", "165809", 3.2, 1.0), ("seg", "417688", 7.75, 0.5)], ir_tau=0.7,
                  tail_lp=8500, tail_hp=120, tail_len=1.5, tail_db=-11, wet=1.0, far_src=("541164", 0.5), far_lp=2700),
    },
})
INTERVAL_MS = {"forge": 125, "wren": 155, "anvil": 500, "viper": 66, "kestrel": 1300,
               "hornet": 62, "lancer": 68, "hush": 90, "breach": 900,
               "arc": 95, "tally": 222, "pike": 600, "grinder": 77}
# Round 4: wanted loudness relative to the Forge, lowered if any shot would need more clip than MAX_DRIVE.
ROUND4_OFFSET_DB = {"arc": -0.3, "tally": 1.0, "pike": 1.0, "grinder": -0.5}
MAX_DRIVE = 2.4  # x2.4 = 7.6 dB into the soft clipper
BURST = {"lancer": (3, 68, 420)}  # rounds, gap inside the burst, gap between bursts (catalog)


def shot_times(gun, count):
    """Shot start times (ms) the way the review page builds its pattern."""
    if gun in BURST:
        rounds, gap, rest = BURST[gun]
        period = rest + (rounds - 1) * gap
        return [(i // rounds) * period + (i % rounds) * gap for i in range(count)]
    return [i * INTERVAL_MS[gun] for i in range(count)]
FAR = {  # slap-back delay (ms) and far-shot peak (dBFS); forge/wren keep their round-1 values
    "anvil": (60, -7.0), "viper": (45, -9.5), "kestrel": (80, -4.5),
    "hornet": (45, -10.0), "lancer": (50, -8.5), "hush": (40, -18.0), "breach": (75, -5.0),
    "arc": (60, -6.5), "tally": (72, -5.5), "pike": (70, -5.5), "grinder": (62, -6.5),
}
# (preview name, shots in the plain preview, shots in the preview with extras)
PREVIEW = {"forge": ("spray", 12, 25), "wren": ("tap", 5, 12), "anvil": ("tap", 6, 6),
           "viper": ("spray", 16, 24), "kestrel": ("bolt", 3, 5), "hornet": ("spray", 12, 18),
           "lancer": ("burst", 9, 15), "hush": ("spray", 12, 30), "breach": ("pump", 3, 6),
           "arc": ("spray", 12, 30), "tally": ("tap", 5, 18), "pike": ("bolt", 3, 5), "grinder": ("spray", 16, 45)}
WREN_OFFSET_DB = -2.5  # Wren loudness relative to Forge


# ---------------------------------------------------------------- mastering
def residual_db(x, at_ms):
    """Level 10 ms around `at_ms` relative to the file's peak sample (dB)."""
    a = int(SR * (at_ms - 5) / 1000)
    seg = x[a:a + int(SR * 0.01)]
    if len(seg) == 0:
        return -120.0
    return float(db(np.sqrt(np.mean(seg ** 2))) - db(np.max(np.abs(x))))


def master_once(dry, target_lufs, extra_tau_ms, fixed=1.6):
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
        return render(fixed), fixed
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
    for src in cfg["tail_src"]:
        if src[0] == "seg":  # the ring-out after a recorded burst, by file time
            _, sid, t0, gain = src
            seg = S.seg(sid, t0, length)
        else:
            sid, k, gain = src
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
    echo_ms = FAR[gun][0] if gun in FAR else (68 if gun == "forge" else 52)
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
    peak_db = FAR[gun][1] if gun in FAR else (-6.0 if gun == "forge" else -8.5)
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
# Separate link files, one played per shot by the page: (belt event, pitch, ring base Hz).
_LINK_FILES = [(1, 1.0, 3900), (4, 1.08, 4600), (6, 0.94, 3400), (2, 1.04, 5200)]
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
    """Belt-link clinks: a recorded M60 link hit with a thin synthesized ring so it reads over the brass."""
    out = []
    shift = P.get("link_pitch", 1.0)
    for k, ratio, f0 in P["link_files"]:
        n = int(SR * 0.15)
        mix = np.zeros(n)
        add(mix, fit(norm(decay(hp(pitch(S.event("881369", k, 0.14), ratio * shift), 2000), 10, 28)), n), 1.0)
        add(mix, ring([(f0, 1.0, 22), (f0 * 1.53, 0.6, 15), (f0 * 2.21, 0.35, 10)], ratio * shift, 0.12), 0.3)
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
    """Casings, barrel hiss and action sounds for one option. Returns (info `extras` object, arrays)."""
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
    return info, dict(casings=casings, cascade=cascade, hiss_short=hiss_short, hiss_long=hiss_long,
                      bolt=bolt, cylinder=cylinder, pump=pump, links=links)


TAIL_EVERY_SHOT_MIN_GAP_MS = 400  # review page: slow guns get the tail on every shot


def render_extras_preview(shots, tail, ex, info, times, rng):
    """A burst the way the review page plays it: bolt, pump or cylinder and a casing per shot
    (casing delay measured from the shot), then the cascade and hiss if the burst is long enough."""
    count, last = len(times), times[-1]
    every = count > 1 and min(np.diff(times)) >= TAIL_EVERY_SHOT_MIN_GAP_MS
    n = int(SR * (last / 1000 + 1.2)) + int(SR * 2.6)
    out = np.zeros(n)
    extras_only = np.zeros(n)
    last_casing = last
    for i, t in enumerate(times):
        add(out, pitch(shots[rng.integers(len(shots))], 1 + rng.uniform(-0.03, 0.03)), 1.0, t)
        if every or i == count - 1:
            add(out, tail, 1.0, t)
        if ex["bolt"] is not None:
            add(extras_only, ex["bolt"], 1.0, t + 120)
        if ex.get("pump") is not None:
            add(extras_only, ex["pump"], 1.0, t + 250)
        if ex["cylinder"]:
            add(extras_only, ex["cylinder"][rng.integers(len(ex["cylinder"]))], 1.0, t + 270)
        if ex["casings"]:
            last_casing = t + rng.uniform(*info["casingDelayMs"])
            add(extras_only, ex["casings"][rng.integers(len(ex["casings"]))], 1.0, last_casing)
            if ex.get("links"):  # belt-fed: one link per shot, 10-40 ms after the casing timing
                add(extras_only, ex["links"][rng.integers(len(ex["links"]))], 1.0, last_casing + rng.uniform(10, 40))
    if count >= info["hissLongShots"]:
        if ex["cascade"] is not None:
            add(extras_only, ex["cascade"], 1.0, last_casing + 90)
        add(extras_only, ex["hiss_long"] if ex["hiss_long"] is not None else ex["hiss_short"], 1.0, last + 120)
    elif count >= info["hissMinShots"]:
        add(extras_only, ex["hiss_short"], 1.0, last + 120)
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


def render_burst(shots, tail, times, rng):
    every = len(times) > 1 and min(np.diff(times)) >= TAIL_EVERY_SHOT_MIN_GAP_MS
    n = int(SR * (times[-1] / 1000 + 0.7)) + len(tail)
    out = np.zeros(n)
    maxstep = 0.0
    for i, t in enumerate(times):
        s = pitch(shots[rng.integers(len(shots))], 1 + rng.uniform(-0.03, 0.03))
        maxstep = max(maxstep, np.max(np.abs(np.diff(s))))
        add(out, s, 1.0, t)
        if every or i == len(times) - 1:
            add(out, tail, 1.0, t)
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
    targets = {"forge": forge_target, "wren": forge_target + WREN_OFFSET_DB,
               # The revolver sits just under the rifle; the sniper is the loudest gun. An SMG shot is so
               # short that its own densest option sets the level (a spray adds up to far more).
               "anvil": forge_target - 0.5, "kestrel": forge_target + 2.0,
               "viper": max(v for (g, _), v in nat.items() if g == "viper") + 0.5,
               "hornet": max(v for (g, _), v in nat.items() if g == "hornet") + 0.5,
               # Lancer is the punchier pistol; the suppressed Hush is far quieter (its peak is
               # allowed to sit below -1 dBFS); the shotgun is second only to the sniper.
               "lancer": forge_target + WREN_OFFSET_DB + 1.0, "hush": forge_target - 6.5,
               "breach": forge_target + 1.5}
    for gun, offset in ROUND4_OFFSET_DB.items():
        caps = {o: min(loudness(master_once(d, None, None, MAX_DRIVE)[0]) for d in ds)
                for (g, o), ds in dry.items() if g == gun}
        print(f"{gun}: loudest level each option reaches at the drive cap: "
              + ", ".join(f"{o} {c:.2f}" for o, c in sorted(caps.items())) + f" (wanted {forge_target + offset:.2f})")
        cap = min(caps.values())
        targets[gun] = min(forge_target + offset, cap)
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
                pname, count, n_ex = PREVIEW[gun]
                for kind, sh, tl in [(pname, shots, tail), ("far", [far_shot], far_tail)]:
                    mixd, maxstep = render_burst(sh, tl, shot_times(gun, count), rng)
                    pk = np.max(np.abs(mixd))
                    step = np.max(np.abs(np.diff(mixd)))
                    scale = min(1.0, CEIL / pk)
                    write(os.path.join(args.previews, f"{gun}_{opt}_{kind}.wav"), mixd * scale)
                    print(f"  preview {kind:5s} {count} shots @{iv}ms: sum peak={db(pk):+.2f}dBFS (written at {db(scale):+.2f}dB) "
                          f"dc={np.mean(mixd):+.5f} max sample step={step:.3f} (single shot {maxstep:.3f}) len={len(mixd) / SR:.2f}s")
                if extras:
                    full, dry_only, ex_only = render_extras_preview(shots, tail, extras, info["extras"],
                                                                      shot_times(gun, n_ex), rng)
                    pk = np.max(np.abs(full))
                    scale = min(1.0, CEIL / pk)
                    write(os.path.join(args.previews, f"{gun}_{opt}_{pname}{n_ex}_extras.wav"), full * scale)
                    write(os.path.join(args.previews, f"{gun}_{opt}_{pname}{n_ex}_extras_only.wav"), ex_only)
                    a = int(SR * 0.6)
                    b = max(a + SR // 2, int(SR * shot_times(gun, n_ex)[-1] / 1000))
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
