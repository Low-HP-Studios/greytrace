"""Filters, levels and measures shared by the scripts that build the sounds of the guns."""
from __future__ import annotations

from fractions import Fraction

import numpy as np
from scipy.signal import butter, lfilter, resample_poly, sosfilt

SR = 48000
CEIL = 10 ** (-1 / 20)  # -1 dBFS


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


def add(mix, layer, gain=1.0, at_ms=0.0):
    s = int(SR * at_ms / 1000)
    e = min(len(mix), s + len(layer))
    if e > s:
        mix[s:e] += gain * layer[:e - s]


def residual_db(x, at_ms):
    """Level 10 ms around `at_ms` relative to the file's peak sample (dB)."""
    a = int(SR * (at_ms - 5) / 1000)
    seg = x[a:a + int(SR * 0.01)]
    if len(seg) == 0:
        return -120.0
    return float(db(np.sqrt(np.mean(seg ** 2))) - db(np.max(np.abs(x))))


