"""Cut the sounds of hands from recordings: punches, voices, fingers and the knife Fantail. No tone and no noise is made here.

Everything is a piece of a real recording: cut, filtered, laid over another one, its peaks held down by a
limiter that bends the level and not the wave, changed in pitch by at most 6%. What each file is made of
stands at its recipe below, with the second in the recording at which it begins.

Sources (all CC0, not in the repo; page of a number: https://freesound.org/s/<number>/):
    s2459 to s2468  Punch #4 to #13, Joseph Sardin, https://bigsoundbank.com/sound-s2459.html and on
    389690  Small knife whoosh, shamewap             217656  Knuckles cracking, reitanna
    511023  Male fight grunts, ale-batec             218908  Female grunts breaths, martian
    465299  Concrete footsteps, softdistortionfx     556648  Metal drop, nox_sound
    321477  Concrete hit, dslrguide

Writes (48 kHz, mono, 16-bit FLAC) into <out_dir>, usually public/assets/audio/melee. What stands together in PACKS goes
into one file, each take at a slot of its own (`src/game/audio/takes.ts`); --apart writes them one by one, to listen to.
  punches.flac:
    swing-1..3  heavySwing-1..2   the arm in the air: loudest just before LANDS, when the fist lands
    body-1..3   heavy-1..3        a fist on somebody, light and heavy
    wall-1..3                     a fist on concrete
  voice/male.flac, voice/female.flac:
    light-1..3  heavy-1..3  breath-1..2
    fists/      crack-1..3  squeeze-1..2  knock-1..2  neck-1..2   what he does with them for himself
    fantail/    slash-1..3  stab-1..2  cut-1..3  pierce-1..2  wall-1..3  tick-1..4  catch-1..3  clap-1..2  away

Loudness goes by 100 ms, because most of these are over by then. The game plays them at level 1 into the
bus of the hits, a voice with a level of its own. It stops when a limit is broken (see check()).

Usage (Python with numpy, scipy, soundfile; ffmpeg reads the punches), then scripts/phone/make-phone-set.py:
    python -I scripts/audio/make_melee_sounds.py <sound-sources> <out_dir> [--apart] [--ffmpeg <path>]
    <sound-sources>  the folder with bigsoundbank/ and freesound/
"""
from __future__ import annotations

import argparse
import glob
import os
import subprocess
import sys
from typing import Callable, NamedTuple

import numpy as np
import soundfile as sf
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, uniform_filter1d
from scipy.signal import iirnotch, resample_poly, tf2sos, sosfilt

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sound_tools import SR, add, db, fade_in, fade_out, hp, loudness, lp, norm, peak_eq, pitch, shelf  # noqa: E402

PEAK = 10 ** (-3 / 20)
# Seconds into a swing, a slash and a stab at which it lands (`SWING_LANDS_MS` in src/game/audio/melee-sounds.ts).
LANDS = 0.120


# ---------------------------------------------------------------- the recordings
class Library:
    def __init__(self, folder: str, ffmpeg: str) -> None:
        self.folder, self.ffmpeg, self.kept = folder, ffmpeg, {}

    def __call__(self, name: str) -> np.ndarray:
        if name not in self.kept:
            path = (glob.glob(os.path.join(self.folder, "bigsoundbank", f"{name}.*")) + glob.glob(os.path.join(self.folder, "freesound", f"{name}__*")))[0]
            if path.endswith(".flac"):
                raw = subprocess.run([self.ffmpeg, "-v", "error", "-nostdin", "-i", path, "-ac", "1", "-ar", str(SR), "-f", "f32le", "-"], capture_output=True, check=True).stdout
                x = np.frombuffer(raw, dtype="<f4").astype(float)
            else:
                x, rate = sf.read(path, always_2d=True)
                x = x[:, 0] if rate == SR else resample_poly(x[:, 0], 160, 147)
            self.kept[name] = x
        return self.kept[name]


lib: Library


def cut(name: str, start: float, ms: float, fade: float = 10, first: float = 0.4) -> np.ndarray:
    """From `start` (seconds in the recording), with short soft edges, so that neither end clicks."""
    a = int(round(start * SR))
    x = lib(name)[a:a + int(SR * ms / 1000)].copy()
    return norm(fade_out(fade_in(x, first), fade))


def edge(name: str) -> float:
    """When the fist lands in a recording of a punch (seconds)."""
    x = np.abs(lib(name))
    return int(np.argmax(x > 0.3 * x.max())) / SR


def level_of(x: np.ndarray, ms: float = 3.0) -> np.ndarray:
    return 10 * np.log10(np.maximum(gaussian_filter1d(x**2, SR * ms / 2000), 0) + 1e-12)


def hold_down(x: np.ndarray, down_db: float, release_ms: float = 8) -> np.ndarray:
    """The peaks come down by this much against the rest: a fist close to a microphone is one spike of 2 ms and hardly any body."""
    most = np.max(np.abs(x)) * 10 ** (-down_db / 20)
    ahead = int(SR * 0.0006)
    need = np.minimum(1, most / np.maximum(maximum_filter1d(np.abs(x), 2 * ahead + 1), 1e-9))
    gain, up, last = np.empty(len(x)), 1 - np.exp(-1 / (SR * release_ms / 1000)), 1.0
    for i, wanted in enumerate(need):
        last = wanted if wanted < last else last + (wanted - last) * up
        gain[i] = last
    return norm(x * uniform_filter1d(gain, ahead))


def fall(x: np.ndarray, hold_ms: float, tau_ms: float) -> np.ndarray:
    """The level falls evenly after `hold_ms`: the room of the recording goes, the game has one of its own."""
    t = np.arange(len(x)) / SR * 1000
    return x * np.exp(-np.maximum(t - hold_ms, 0) / tau_ms)


def notch(x: np.ndarray, hz: float, q: float) -> np.ndarray:
    return sosfilt(tf2sos(*iirnotch(hz, q, fs=SR)), x)


def mix(ms: float, *layers: tuple[np.ndarray, float, float]) -> np.ndarray:
    """(sound, level, when it starts in ms)"""
    out = np.zeros(int(SR * ms / 1000))
    for x, gain, at in layers:
        add(out, x, gain, at)
    return out


# ---------------------------------------------------------------- the fist
def fist(name: str, ms: float, ratio: float, down: float, tau: float) -> np.ndarray:
    """A real punch, its spike held down so that the flesh behind it is heard."""
    x = pitch(cut(name, edge(name) - 0.0008, ms, 20, 0.3), ratio)
    return fall(hold_down(x, down), 12, tau)


def heel(at: float, ms: float, top: float, tau: float, ratio: float = 1.0) -> np.ndarray:
    """The weight under a fist: only the low end of a boot that comes down hard. The punches were recorded so close that they have none."""
    x = lib("465299")
    a = int((at - 0.03) * SR)
    low = np.abs(lp(x[a:a + int(0.12 * SR)], 170, 4))
    start = a / SR + int(np.argmax(low > 0.25 * low.max())) / SR - 0.002
    return norm(fall(hold_down(pitch(hp(lp(cut("465299", start, ms, 40, 2), top, 4), 38), ratio), 8, 25), 30, tau))


def light(name: str, at: float, ratio: float) -> Callable[[], np.ndarray]:
    def make() -> np.ndarray:
        x = mix(200, (peak_eq(lp(fist(name, 200, ratio, 18, 45), 7000), 420, 7.0, 0.7), 0.9, 0), (heel(at, 170, 170, 34), 0.60, 0))
        return hold_down(x, 5, 20)
    return make


def heavy(name: str, second: str, at: float, ratio: float) -> Callable[[], np.ndarray]:
    """Two punches 7 ms apart, the second one deeper in: the fist lands and the shoulder follows. More weight, longer, darker."""
    def make() -> np.ndarray:
        x = mix(330, (peak_eq(lp(fist(name, 300, ratio, 20, 70), 4800), 420, 9.0, 0.7), 0.80, 0),
                (peak_eq(lp(fist(second, 300, ratio, 18, 75), 2600), 340, 8.0, 0.7), 0.50, 7), (heel(at, 320, 125, 80, ratio), 0.90, 0))
        return hold_down(shelf(x, 90, 4.0, high=False), 7, 30)
    return make


def concrete(name: str, ratio: float, second: float) -> Callable[[], np.ndarray]:
    """Knuckles on concrete: a hit on it (the recording has two), with a dry punch on top. Hardly any low end, a wall does not give in."""
    def make() -> np.ndarray:
        stone = fall(hold_down(pitch(cut("321477", second, 70, 25, 0.4), ratio), 6), 6, 16)
        return hp(mix(130, (stone, 0.9, 0), (lp(fist(name, 120, ratio, 14, 20), 6500), 0.55, 0.5)), 120)
    return make


def arm(name: str, ratio: float, ends: float = LANDS) -> np.ndarray:
    """The arm on its way: what the microphone heard in the 105 ms before that punch landed. It ends as the fist does."""
    end = edge(name) - 0.0055
    start = max(0.0, end - 0.105)
    x = pitch(cut(name, start, (end - start) * 1000, 5, 25), ratio)
    x = x * np.linspace(0.3, 1, len(x))  # an arm is fastest at its end
    out = np.zeros(int(SR * 0.145))
    n = min(len(x), int(ends * SR))
    out[int(ends * SR) - n:int(ends * SR)] = x[-n:]
    return norm(out)


def swing(*arms: tuple[str, float, float], low: float = 0) -> Callable[[], np.ndarray]:
    def make() -> np.ndarray:
        x = sum(gain * hold_down(arm(name, ratio), 5) for name, ratio, gain in arms)
        return lp(hp(shelf(x, 300, low, high=False), 70), 5000)
    return make


# ---------------------------------------------------------------- fingers
def knuckles(*at: float, ratio: float = 1.0, high: float = 6000, ms: float = 22) -> Callable[[], np.ndarray]:
    """Single cracks of the recording, as far apart as he did them."""
    def make() -> np.ndarray:
        out = np.zeros(int(SR * ((at[-1] - at[0]) + 0.05)))
        for i, t in enumerate(at):
            one = fall(hold_down(pitch(cut("217656", t - 0.0015, ms, 10, 0.5), ratio), 5), 4, 7)
            add(out, one, (0.75, 1.0, 0.85)[i % 3], (t - at[0]) * 1000)
        return lp(hp(out, 250), high)
    return make


def bump(name: str, ratio: float) -> Callable[[], np.ndarray]:
    """Fist on fist: the driest of the punches, small."""
    def make() -> np.ndarray:
        return lp(hp(fall(fist(name, 90, ratio, 14, 14), 5, 14), 150), 2800)
    return make


# ---------------------------------------------------------------- voices
class Voice(NamedTuple):
    source: str
    at: float  # seconds in the recording
    ms: float
    ratio: float


# Short, hard efforts of a fight only: nothing over 200 ms, no long vowel, and of her nothing in which a clear voice sinks.
# Left out for that in 218908: 2.11, 3.22, 4.89, 8.57, 12.31 and 14.66. Do not take them in without listening.
VOICES: dict[str, dict[str, list[Voice]]] = {
    "male": {
        "light": [Voice("511023", 28.648, 130, 0.97), Voice("511023", 11.517, 135, 0.95), Voice("511023", 7.243, 130, 0.96)],
        "heavy": [Voice("511023", 13.753, 190, 0.95), Voice("511023", 18.287, 190, 0.95), Voice("511023", 16.668, 180, 0.96)],
        "breath": [Voice("511023", 32.803, 170, 0.97), Voice("511023", 33.682, 160, 0.96)],
    },
    "female": {
        "light": [Voice("218908", 5.990, 150, 1.0), Voice("218908", 12.996, 145, 1.0), Voice("218908", 13.713, 140, 1.0)],
        "heavy": [Voice("218908", 4.236, 135, 0.98), Voice("218908", 7.901, 165, 0.98), Voice("218908", 1.296, 160, 0.98)],
        "breath": [Voice("218908", 13.713, 160, 1.0), Voice("218908", 12.996, 120, 0.94)],
    },
}


def voice(body: str, kind: str, take: int) -> Callable[[], np.ndarray]:
    def make() -> np.ndarray:
        source, at, ms, ratio = VOICES[body][kind][take]
        x = pitch(cut(source, at, ms, ms * 0.45, 2), ratio)
        x = hp(x, 110 if body == "male" else 150, 4)
        if kind == "breath":  # only air: what there is of a tone in it goes
            return lp(hp(x, 700), 5500)
        if body == "male":  # he stood a little away from the microphone: his breath and consonants come up
            x = shelf(x, 900, 6.0)
        return lp(hold_down(x, 4, 15), 8000)
    return make


# ---------------------------------------------------------------- the knife
def air(ratio: float, ends: float = LANDS) -> np.ndarray:
    """A small knife through the air. The blade in the recording rings at 10 kHz after it: that note goes."""
    x = lib("389690")[int(0.425 * SR):int(0.585 * SR)]
    for hz, q in ((10080, 6), (10250, 8), (7520, 12), (5800, 12)):
        x = notch(x, hz, q)
    x = pitch(norm(fade_out(fade_in(x, 30), 22)), ratio)
    out = np.zeros(int(SR * 0.145))
    peak = int(np.argmax(level_of(x, 8)))
    shift = int((ends - 0.014) * SR) - peak
    a = max(0, shift)
    n = min(len(out) - a, len(x) - (a - shift))
    out[a:a + n] = x[a - shift:a - shift + n]
    return norm(out)


def edge_air(ratio: float, name: str, body: float) -> Callable[[], np.ndarray]:
    """The blade, and the arm that carries it."""
    def make() -> np.ndarray:
        x = norm(shelf(lp(air(ratio), 5000), 3000, -14.0))
        return fade_out(hp(x + body * hold_down(arm(name, 1.0), 5), 90), 14)
    return make


def metal(at: float, ms: float, tau: float, low: float, high: float = 9000, ratio: float = 1.0) -> np.ndarray:
    """A small piece of metal that knocks on something, once, without what follows."""
    return norm(lp(hp(fall(hold_down(pitch(cut("556648", at - 0.0008, ms, ms * 0.4, 0.3), ratio), 4), 2, tau), low), high))


def palm(name: str, ms: float, tau: float, high: float = 1800) -> np.ndarray:
    """A hand in a glove shuts: the dull part of a punch, small."""
    return norm(lp(hp(fall(fist(name, ms, 1.0, 15, tau), 4, tau), 110), high))


def slice_(name: str, ratio: float, at: float) -> Callable[[], np.ndarray]:
    """An edge that goes through something: the blade's air stops on it, and a small dull hit under it."""
    def make() -> np.ndarray:
        blade = lib("389690")[int(0.530 * SR):int(0.590 * SR)]
        for hz, q in ((10080, 6), (10250, 8)):
            blade = notch(blade, hz, q)
        blade = norm(shelf(lp(fade_out(fade_in(blade, 1), 30), 7500), 3500, -10.0))
        x = mix(170, (lp(fist(name, 160, ratio, 18, 28), 6000), 0.80, 0), (pitch(blade, ratio), 0.35, 1), (heel(at, 110, 170, 22), 0.40, 0))
        return hold_down(peak_eq(x, 420, 6.0, 0.7), 4, 15)
    return make


def sink(name: str, ratio: float, at: float, tip: float) -> Callable[[], np.ndarray]:
    """A stab: the tip goes in, and the fist lands behind it."""
    def make() -> np.ndarray:
        x = mix(230, (metal(tip, 30, 6, 900, 5000), 0.35, 0), (peak_eq(lp(fist(name, 200, ratio, 19, 48), 4500), 380, 7.0, 0.7), 0.75, 1),
                (heel(at, 220, 130, 50, ratio), 0.85, 4))
        return hold_down(x, 6, 25)
    return make


def scratch(tip: float, second: float, ratio: float) -> Callable[[], np.ndarray]:
    """Steel on concrete."""
    def make() -> np.ndarray:
        stone = fall(hold_down(pitch(cut("321477", second, 60, 25, 0.4), ratio), 6), 5, 13)
        return hp(mix(130, (metal(tip, 70, 14, 700, 9000), 0.75, 0), (stone, 0.8, 0.6)), 150)
    return make


def ticks(at: float, ratio: float) -> Callable[[], np.ndarray]:
    """The ring on the finger: it starts at once, for it is heard in the frame of the beat."""
    def make() -> np.ndarray:
        return mix(80, (metal(at, 45, 8, 600, 4200, ratio), 1.0, 0), (palm("s2467", 40, 8, 1400), 0.22, 1))
    return make


def catches(at: float, hand: str) -> Callable[[], np.ndarray]:
    def make() -> np.ndarray:
        return mix(100, (metal(at, 60, 10, 450, 5000), 0.75, 0), (palm(hand, 80, 14), 0.75, 0.6))
    return make


def claps(first: float, second: float, hand: str) -> Callable[[], np.ndarray]:
    """The boards fall shut on the grip one after the other, and the fist round them."""
    def make() -> np.ndarray:
        return mix(135, (metal(first, 60, 9, 380, 6500), 0.65, 0), (metal(second, 80, 13, 300, 6500), 1.0, 9),
                   (palm(hand, 110, 20, 1500), 0.8, 9.5))
    return make


def pocket() -> np.ndarray:
    """One turn round the finger, and into the cloth: the sleeve of an arm, played small."""
    cloth = lp(hp(hold_down(arm("s2468", 1.0), 6), 250), 3000)
    return mix(180, (metal(7.5907, 40, 7, 900, 6000), 0.55, 6), (cloth, 0.55, 20), (palm("s2464", 60, 12, 1200), 0.5, 139))


# ---------------------------------------------------------------- the list
# Path: (how it is made, loudness over 100 ms in LUFS, ms of the fade at its end)
SOUNDS: dict[str, tuple[Callable[[], np.ndarray], float, float]] = {
    "swing-1": (swing(("s2465", 1.0, 1.0)), -29.5, 14),
    "swing-2": (swing(("s2468", 1.0, 1.0)), -29.5, 14),
    "swing-3": (swing(("s2466", 1.0, 1.0)), -29.5, 14),
    "heavySwing-1": (swing(("s2465", 0.94, 0.8), ("s2459", 0.94, 0.6), low=5), -27.5, 14),
    "heavySwing-2": (swing(("s2468", 0.94, 0.8), ("s2461", 0.94, 0.6), low=5), -27.5, 14),
    "body-1": (light("s2468", 19.33, 1.0), -21.5, 50),
    "body-2": (light("s2464", 5.06, 0.97), -21.5, 50),
    "body-3": (light("s2466", 40.14, 1.0), -21.5, 50),
    "heavy-1": (heavy("s2460", "s2465", 43.91, 0.94), -18.5, 80),
    "heavy-2": (heavy("s2468", "s2463", 15.10, 0.94), -18.5, 80),
    "heavy-3": (heavy("s2466", "s2464", 11.04, 0.94), -18.5, 80),
    "wall-1": (concrete("s2467", 1.0, 0.0165), -24.5, 40),
    "wall-2": (concrete("s2464", 0.95, 0.0165), -24.5, 40),
    "wall-3": (concrete("s2462", 1.03, 0.0165), -24.5, 40),
    "fists/crack-1": (knuckles(0.0605, 0.1207, 0.1790), -31.5, 15),
    "fists/crack-2": (knuckles(0.2458, 0.3120, high=3500), -31.5, 15),
    "fists/crack-3": (knuckles(0.3120, 0.3785, 0.4357), -31.5, 15),
    "fists/squeeze-1": (knuckles(0.1790), -35.0, 10),
    "fists/squeeze-2": (knuckles(0.3785, 0.4357), -35.0, 10),
    "fists/knock-1": (bump("s2467", 1.0), -31.0, 20),
    "fists/knock-2": (bump("s2465", 1.0), -31.0, 20),
    "fists/neck-1": (knuckles(0.0605, 0.1207, ratio=0.94, high=3500), -36.0, 15),
    "fists/neck-2": (knuckles(0.4357, ratio=0.94, high=3500), -36.0, 15),
    **{f"voice/{body}/{kind}-{i + 1}": (voice(body, kind, i), {"light": -31.0, "heavy": -26.5, "breath": -37.0}[kind], 30)
       for body, kinds in VOICES.items() for kind, takes in kinds.items() for i in range(len(takes))},
    "fantail/slash-1": (edge_air(1.0, "s2465", 0.9), -29.0, 14),
    "fantail/slash-2": (edge_air(0.95, "s2468", 0.9), -29.0, 14),
    "fantail/slash-3": (edge_air(1.04, "s2466", 0.9), -29.0, 14),
    "fantail/stab-1": (edge_air(0.94, "s2465", 1.8), -28.5, 14),
    "fantail/stab-2": (edge_air(0.97, "s2468", 1.8), -28.5, 14),
    "fantail/cut-1": (slice_("s2459", 1.0, 19.33), -22.5, 45),
    "fantail/cut-2": (slice_("s2462", 0.97, 15.10), -22.5, 45),
    "fantail/cut-3": (slice_("s2467", 1.0, 40.14), -22.5, 45),
    "fantail/pierce-1": (sink("s2465", 0.96, 43.91, 4.2330), -20.0, 60),
    "fantail/pierce-2": (sink("s2464", 0.96, 40.14, 7.5907), -20.0, 60),
    "fantail/wall-1": (scratch(0.3239, 0.0165, 1.0), -24.5, 40),
    "fantail/wall-2": (scratch(4.2330, 0.0165, 0.96), -24.5, 40),
    "fantail/wall-3": (scratch(7.5907, 0.0165, 1.04), -24.5, 40),
    "fantail/tick-1": (ticks(4.2330, 1.0), -33.0, 15),
    "fantail/tick-2": (ticks(7.5907, 1.0), -33.0, 15),
    "fantail/tick-3": (ticks(0.3239, 0.95), -33.0, 15),
    "fantail/tick-4": (ticks(4.2330, 0.95), -33.0, 15),
    "fantail/catch-1": (catches(5.5953, "s2467"), -29.5, 25),
    "fantail/catch-2": (catches(11.7723, "s2464"), -29.5, 25),
    "fantail/catch-3": (catches(8.9595, "s2465"), -29.5, 25),
    "fantail/clap-1": (claps(5.5953, 14.2501, "s2464"), -26.5, 40),
    "fantail/clap-2": (claps(11.9670, 11.7164, "s2466"), -26.5, 40),
    "fantail/away": (pocket, -33.0, 30),
}


# File: (how its sounds begin in SOUNDS, seconds of a slot). Order and slots as in `PUNCHES` and `VOICE` of the game.
PACKS: dict[str, tuple[tuple[str, ...], float]] = {
    "punches": (("swing-", "heavySwing-", "body-", "heavy-", "wall-"), 0.36),
    "voice/male": (("voice/male/",), 0.22),
    "voice/female": (("voice/female/",), 0.22),
}


def finish(x: np.ndarray, target: float, tail_ms: float) -> np.ndarray:
    """To its loudness, no peak above PEAK: what stands higher is held down, not cut off."""
    x = fade_out(hp(x, 32), tail_ms)
    x[:10] *= np.linspace(0, 1, 10)
    down = 0.0
    y = x
    for _ in range(14):
        y = hold_down(x, down) if down > 0 else norm(x)
        y = y * 10 ** ((target - loudness(y, 0.1)) / 20)
        over = db(np.max(np.abs(y))) - db(PEAK)
        if over <= 0.02:
            break
        down += max(0.3, float(over))
    return np.append(y[:-48], y[-48:] * np.linspace(1, 0, 48))


def check(name: str, x: np.ndarray, target: float) -> None:
    peak = db(np.max(np.abs(x)))
    assert abs(loudness(x, 0.1) - target) < 0.3, f"{name}: loudness {loudness(x, 0.1):.1f}"
    assert peak <= -2.9, f"{name}: peak {peak:.1f}"
    assert np.max(np.abs(x[:3])) < 0.02 and np.max(np.abs(x[-10:])) < 0.001, f"{name}: a click at an end"
    level = level_of(x)
    loud = int(np.argmax(level)) / SR
    if "swing" in name.lower() or "slash" in name or "stab" in name:
        assert 0.08 < loud < LANDS + 0.002, f"{name}: loudest at {loud * 1000:.0f} ms"
    elif not any(part in name for part in ("voice", "away", "crack", "squeeze", "neck")):
        assert loud < 0.025, f"{name}: loudest at {loud * 1000:.0f} ms"


def main() -> None:
    global lib
    parser = argparse.ArgumentParser()
    parser.add_argument("sources")
    parser.add_argument("out_dir")
    parser.add_argument("--apart", action="store_true", help="every sound as a file of its own")
    parser.add_argument("--ffmpeg", default="ffmpeg")
    args = parser.parse_args()
    lib = Library(args.sources, args.ffmpeg)
    grain = np.random.default_rng(1)
    files: dict[str, np.ndarray] = {}
    for name, (build, target, tail) in SOUNDS.items():
        x = finish(build(), target, tail)
        check(name, x, target)
        pack = None if args.apart else next((file for file, (starts, _) in PACKS.items() if name.startswith(starts)), None)
        if pack:
            slot = int(round(PACKS[pack][1] * SR))
            assert len(x) < slot - 48, f"{name} is longer than its slot"
            files[pack] = np.concatenate([files.get(pack, np.zeros(0)), x, np.zeros(slot - len(x))])
        else:
            files[name] = x
        print(f"{name:24} {len(x) / SR * 1000:3.0f} ms  peak {db(np.max(np.abs(x))):6.1f} dB  loudness over 100 ms {loudness(x, 0.1):6.1f}")
    total = 0
    for name, x in files.items():
        path = os.path.join(args.out_dir, *f"{name}.flac".split("/"))
        os.makedirs(os.path.dirname(path), exist_ok=True)
        # Dither of the last bit, so that the quiet end of a sound does not turn to grit.
        sf.write(path, x + (grain.random(len(x)) - grain.random(len(x))) / 32768 * (x != 0), SR, format="FLAC", subtype="PCM_16")
        total += os.path.getsize(path)
    print(f"{len(files)} files, {total / 1000:.0f} kB")


if __name__ == "__main__":
    main()
