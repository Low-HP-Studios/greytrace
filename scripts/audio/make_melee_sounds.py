"""Cut the sounds of hands from recordings: punches, voices, fingers and the knife Fantail. No tone and no noise is made here.

Everything is a piece of a real recording: cut, filtered, laid over another one, its peaks held down by a
limiter that bends the level and not the wave, changed in pitch (by at most 6% for a fist, 25% for a knife). What each file is made of
stands at its recipe below, with the second in the recording at which it begins.

Sources (all CC0, not in the repo; page of a number: https://freesound.org/s/<number>/):
    s2459 to s2468  Punch #4 to #13, Joseph Sardin, https://bigsoundbank.com/sound-s2459.html and on
    217656  Knuckles cracking, reitanna              465299  Concrete footsteps, softdistortionfx
    511023  Male fight grunts, ale-batec             218908  Female grunts breaths, martian
    321477  Concrete hit, dslrguide                  262516  Metal sheet hit, stereo-surgeon
  and for the knife:
    181906  Short swooshes 2 (a stick), CapsLok      855283  Swooshes, metal bar, Oldome
    637470  Slicing with a knife, kyles              385966  Large swede stab, minituffy
    737535  A dagger out of its sheath, Nalgotico    244772  Pocket knife, SyntaxSeed
    854142  Carabiner, small handling, Oldome        719963  Grab leather, soft, Kinoton
    s0013   Cloth, Joseph Sardin, https://bigsoundbank.com/cloth-s0013.html
    s0332   Serpette scraped on a stone 1, DavidGreck, https://bigsoundbank.com/serpette-scraped-on-a-stone-1-s0332.html

Writes (48 kHz, mono, 16-bit FLAC) into <out_dir>, usually public/assets/audio/melee. What stands together in PACKS goes
into one file, each take at a slot of its own (`src/game/audio/takes.ts`); --apart writes them one by one, to listen to.
  punches.flac:
    swing-1..3  heavySwing-1..2   the arm in the air: loudest just before LANDS, when the fist lands
    body-1..3   heavy-1..3        a fist on somebody, light and heavy
    wall-1..3                     a fist on concrete
  voice/male.flac, voice/female.flac:
    light-1..3  heavy-1..3  breath-1..2
    fists/      crack-1..3  squeeze-1..2  knock-1..2  neck-1..2   what he does with them for himself
  fantail/strikes.flac:
    slash-1..4  heavy-1..3  stab-1..3   the blade in the air, landing at KNIFE_LANDS; what follows is for a miss
    cut-1..4    rip-1..2    pierce-1..3 into somebody: across, hooked in and pulled out, deep in and through
    wall-1..4   wallMetal-1..2          on concrete and on steel
  fantail/hand.flac:
    draw-1..2   drawShort-1..2  seat-1..2  away-1..2   out of the sheath, the grip into the palm, and back
    tick-1..7   turn-1..6       catch-1..4  clap-1..3   the ring on the finger, slow and fast, the grip caught, the boards shut

Loudness goes by 100 ms, because most of these are over by then. The game plays them at level 1 into the
bus of the hits, a voice with a level of its own. It stops when a limit is broken (see check()).

Usage (Python with numpy, scipy, soundfile; ffmpeg reads what is FLAC), then scripts/phone/make-phone-set.py:
    python -I scripts/audio/make_melee_sounds.py <sound-sources> <out_dir> [--apart] [--ffmpeg <path>]
    <sound-sources>  the folder with bigsoundbank/ and freesound/
"""
from __future__ import annotations

import argparse
import glob
import os
import subprocess
import sys
from fractions import Fraction
from typing import Callable, NamedTuple

import numpy as np
import soundfile as sf
from scipy.ndimage import gaussian_filter1d, maximum_filter1d, uniform_filter1d
from scipy.signal import resample_poly

sys.dont_write_bytecode = True
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from sound_tools import SR, add, db, fade_in, fade_out, hp, loudness, lp, norm, peak_eq, pitch, shelf  # noqa: E402

PEAK = 10 ** (-3 / 20)
# Seconds into the swing of a fist at which it lands (`SWING_LANDS_MS` in src/game/audio/melee-sounds.ts).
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
                x = x[:, 0] if rate == SR else resample_poly(x[:, 0], *Fraction(SR, rate).as_integer_ratio())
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
# Seconds into a swing of the knife at which it lands (`KNIFE_LANDS_S` in src/game/audio/knife-sounds.ts).
KNIFE_LANDS = {"slash": 0.180, "stab": 0.160, "heavy": 0.220}


def touch(name: str, near: float, ms: float, fade: float = 8, high: float = 9000, low: float = 200) -> np.ndarray:
    """A click, a grab or a knock from the moment it touches: the loudest one within 12 ms of `near` (seconds in the recording)."""
    x = hp(lib(name)[int((near - 0.1) * SR) if near > 0.1 else 0:int((near + ms / 1000 + 0.05) * SR)], low, 4)
    at = int(min(near, 0.1) * SR)
    around = slice(max(0, at - int(0.012 * SR)), at + int(0.012 * SR))
    size = np.abs(x[around])
    start = max(0, around.start + int(np.argmax(size > 0.25 * size.max())) - int(0.0007 * SR))
    return norm(lp(fade_out(fade_in(x[start:start + int(SR * ms / 1000)], 0.4), fade), high))


def gust(name: str, at: float, ratio: float, lands: float, low: float, ms: float) -> np.ndarray:
    """A real swing, laid so that it is loudest 10 ms before the blade lands: `at` is where it is loud in the recording."""
    first = max(0.0, at - 0.20)
    x = hp(cut(name, first, 420, 120, 60), low, 4)
    x = pitch(x, ratio)
    loud = int(np.argmax(level_of(x[:int((at - first + 0.09) / ratio * SR)], 14)))
    out = np.zeros(int(SR * ms / 1000))
    shift = int((lands - 0.010) * SR) - loud
    a, b = max(0, shift), min(len(out), shift + len(x))
    out[a:b] = x[a - shift:b - shift]
    return norm(out)


def sleeve(at: float, ms: float = 160) -> np.ndarray:
    """What the arm in its sleeve does before the blade is heard, and until then: leather that rubs."""
    return norm(lp(hp(cut("719963", at, ms, ms * 0.55, ms * 0.3), 250), 2800))


def behind(name: str, ratio: float, lands: float, ms: float) -> np.ndarray:
    """The weight of a swing: the arm of a real punch, low and wide. It ends with the blow; what follows for a miss is the stick alone."""
    x = arm(name, ratio)
    return norm(fade_out(lp(hp(np.concatenate([np.zeros(int((lands - LANDS) * SR)), x]), 75), 1100)[:int((lands - 0.004) * SR)], 22))[:int(SR * ms / 1000)]


def slash(at: float, ratio: float, name: str, weigh: float, cloth: float) -> Callable[[], np.ndarray]:
    """A stick swung by hand for the edge, without its rumble, and an arm behind it."""
    def make() -> np.ndarray:
        lands = KNIFE_LANDS["slash"]
        x = shelf(peak_eq(gust("181906", at, ratio, lands, 170, 268), 2800, 2.0, 0.8), 6500, -7.0)
        return mix(268, (norm(x), 1.0, 0), (behind(name, 1.0, lands, 268), weigh, 0), (sleeve(cloth), 0.20, 0))
    return make


def big_slash(at: float, ratio: float, bar: float, name: str, weigh: float, cloth: float) -> Callable[[], np.ndarray]:
    """The widest swings of the stick, slowed down. A metal bar only from 260 Hz up: under that it hums one note that climbs with its speed."""
    def make() -> np.ndarray:
        lands = KNIFE_LANDS["heavy"]
        body = peak_eq(peak_eq(gust("181906", at, ratio, lands, 85, 332), 220, 4.0, 0.6), 2600, 5.0, 0.7)
        return mix(332, (hold_down(shelf(body, 6500, -8.0), 3, 30), 1.0, 0), (gust("855283", bar, 0.88, lands, 260, 332), 0.30, 0),
                   (behind(name, 0.88, lands, 332), weigh, 0), (sleeve(cloth, 200), 0.20, 0))
    return make


def rip_air(at: float, ratio: float, name: str, weigh: float, cloth: float) -> Callable[[], np.ndarray]:
    """Short and straight: a quick stick, and more of the arm than in a slash."""
    def make() -> np.ndarray:
        lands = KNIFE_LANDS["stab"]
        x = shelf(gust("181906", at, ratio, lands, 170, 222), 6000, -8.0)
        return mix(222, (norm(x), 1.0, 0), (behind(name, 0.94, lands, 222), weigh, 0), (sleeve(cloth, 140), 0.20, 0))
    return make


def tear(at: float, ms: float, ratio: float, hold: float, tau: float, high: float = 7500) -> np.ndarray:
    """Cloth that is torn: dry, and what makes it a blade and not a fist."""
    x = pitch(hp(cut("s0013", at, ms, min(40, ms * 0.5), 0.6), 180), ratio)
    return norm(lp(fall(hold_down(shelf(x, 5000, -5.0), 5), hold, tau), high))


def weight(name: str, at: float, ratio: float, top: float, tau: float, ms: float = 170) -> np.ndarray:
    """What is under the edge: the body of a punch without its smack, and the heel of a boot."""
    return norm(mix(ms, (norm(peak_eq(lp(fist(name, ms, ratio, 19, tau), top, 3), 450, 6.0, 0.8)), 0.8, 0), (heel(at, ms, 170, tau * 0.7), 0.6, 0)))


def cut_body(torn: float, sliced: float, name: str, at: float, ratio: float, sharp: float = 1.0) -> Callable[[], np.ndarray]:
    """The edge meets it, tears through, and the arm stands behind it. Over within 0.15 s: on a kill another sound starts with it."""
    def make() -> np.ndarray:
        x = mix(140, (tear(torn, 110, ratio, 34, 26), sharp, 0), (touch("637470", sliced, 26, 10, 8000, 500), 0.45, 0),
                (weight(name, at, ratio, 900, 28), 0.70, 1))
        return hold_down(x, 5, 18)
    return make


def go_through(torn: float, ms: float, name: str, at: float, ratio: float, root: float) -> Callable[[], np.ndarray]:
    """Goes in (a knife into a hard root), and 32 ms later tears through."""
    def make() -> np.ndarray:
        into = fall(hold_down(pitch(touch("385966", 0.2400, 150, 60, 6000, 45), root), 6), 18, 30)
        x = mix(ms + 22, (norm(into), 0.85, 0), (weight(name, at, ratio * 0.95, 750, 48, 230), 0.85, 2),
                (fade_in(tear(torn, ms, ratio, 40, 45, 6500), 14), 0.80, 32))
        return hold_down(x, 6, 25)
    return make


def rip(torn: float, sliced: float, name: str, at: float, ratio: float) -> Callable[[], np.ndarray]:
    """Hooks in and is pulled out: a longer tear, less behind it."""
    def make() -> np.ndarray:
        x = mix(172, (touch("637470", sliced, 26, 10, 7000, 500), 0.45, 0), (fade_in(tear(torn, 165, ratio, 60, 34, 5500), 5), 0.95, 5),
                (weight(name, at, ratio, 800, 34, 200), 0.75, 1))
        return hold_down(x, 5, 20)
    return make


class Scrape(NamedTuple):
    at: float  # seconds in the recording
    ms: float
    back: bool = False  # the stroke the other way
    late: float = 0


def scrape(ratio: float, *strokes: Scrape) -> np.ndarray:
    """The hooked blade of a gardener, drawn over a stone."""
    out = np.zeros(int(SR * 0.21))
    for at, ms, back, late in strokes:
        x = pitch(hp(cut("s0332", at, ms, 40, 0.6), 250), ratio)
        add(out, fade_out(norm(x[::-1]), 40) if back else norm(x), 1.0, late)
    return norm(lp(fall(hold_down(shelf(out, 5000, -8.0), 6), 70, 45), 6500))


def on_stone(ratio: float, tip: float, *strokes: Scrape) -> Callable[[], np.ndarray]:
    """The point clinks on it, the wall gives nothing, and the blade scrapes along."""
    def make() -> np.ndarray:
        wall = fall(hold_down(pitch(cut("321477", 0.0165, 60, 25, 0.4), ratio), 6), 6, 12)
        clink = fall(touch("244772", tip, 45, 15, 8000, 700), 2, 9)
        return mix(158, (scrape(ratio, *strokes), 0.70, 1), (hp(wall, 140), 0.80, 0), (clink, 0.50, 0))
    return make


def on_metal(ratio: float, tip: float, *strokes: Scrape) -> Callable[[], np.ndarray]:
    """The same on a sheet of steel, cut off before it rings."""
    def make() -> np.ndarray:
        sheet = fall(hold_down(pitch(touch("262516", 0.004, 130, 50, 7000, 160), ratio), 7), 10, 22)
        clink = fall(touch("244772", tip, 45, 15, 9000, 700), 2, 10)
        return mix(150, (scrape(ratio * 1.05, *strokes), 0.50, 1), (norm(sheet), 0.80, 0), (clink, 0.60, 0))
    return make


# ---------------------------------------------------------------- the knife in his hand
def grab(at: float, ms: float, tau: float, high: float = 4500) -> np.ndarray:
    """A glove shuts on leather."""
    return norm(peak_eq(fall(hold_down(touch("719963", at, ms, ms * 0.5, high, 110), 7, 12), 8, tau), 320, 4.0, 0.8))


def palm(name: str, ms: float, tau: float, high: float = 1800) -> np.ndarray:
    """The dull part of a punch, small: the weight of the knife in the hand."""
    return norm(lp(hp(fall(fist(name, ms, 1.0, 15, tau), 4, tau), 110), high))


def click(at: float, tau: float, high: float = 7000, low: float = 500, ratio: float = 1.0) -> np.ndarray:
    """A pocket knife that locks, without the ring after it."""
    return norm(fall(hold_down(pitch(touch("244772", at, 60, 20, high, low), ratio), 3), 2.5, tau))


def link(at: float, tau: float, high: float = 7500, ratio: float = 1.0) -> np.ndarray:
    """Steel that touches steel once: a carabiner in a hand."""
    return norm(fall(hold_down(pitch(touch("854142", at, 45, 15, high, 700), ratio), 4), 2, tau))


def slide(at: float, ms: float, rise: float, high: float = 5500, ratio: float = 1.0) -> np.ndarray:
    """A dagger along its sheath, without the shine at the top that would hiss, and without the whine at 1 kHz that is in the whole recording."""
    x = peak_eq(hp(cut("737535", at, ms, 14, ms * rise), 450, 4), 1020, -16.0, 4)
    return norm(lp(hold_down(shelf(peak_eq(pitch(x, ratio), 1800, 6.0, 0.7), 4500, -9.0), 5, 15), high))


def draw(at: float, ms: float, ratio: float, lock: float, hand: float) -> Callable[[], np.ndarray]:
    """The hand takes it, it slides out, and the end of the sheath lets go of it with a click."""
    def make() -> np.ndarray:
        pull = slide(at, ms, 0.4, 5500, ratio)
        end = 12 + len(pull) / SR * 1000 - 6
        return mix(end + 62, (sleeve(hand - 0.145, 185), 0.55, 0), (pull, 0.62, 12), (click(lock, 9, 5000), 0.62, end), (grab(hand, 70, 16, 2500), 0.60, end))
    return make


def short_draw(at: float, ms: float, lock: float, hand: float) -> Callable[[], np.ndarray]:
    """One pull, and 0.2 s after the start the grip is in the fist, as the picture has it."""
    def make() -> np.ndarray:
        pull = slide(at, ms, 0.6)
        return mix(280, (sleeve(hand + 0.08, 130), 0.25, 0), (pull, 0.65, 190 - len(pull) / SR * 1000), (click(lock, 9), 0.55, 193), (grab(hand, 120, 26), 0.95, 195))
    return make


def seat(hand: float, lock: float, name: str) -> Callable[[], np.ndarray]:
    """The end of a long draw: the grip slaps into the palm. The firmest of them."""
    def make() -> np.ndarray:
        return mix(130, (grab(hand, 150, 32, 5000), 0.95, 0), (palm(name, 80, 16, 900), 0.45, 0), (click(lock, 10, 6500, 400), 0.50, 1.5))
    return make


def put_away(at: float, ms: float, lock: float, hand: float) -> Callable[[], np.ndarray]:
    """The slide the other way round, dull, and what it stops at."""
    def make() -> np.ndarray:
        into = fade_out(fade_in(slide(at, ms, 0.2, 2600)[::-1], 25), 40)
        return mix(ms + 55, (sleeve(hand - 0.17, 100), 0.35, 0), (into, 0.60, 10), (click(lock, 7, 2600, 250), 0.60, ms - 14), (grab(hand, 100, 20, 1800), 0.90, ms - 14))
    return make


def ring(at: float, under: float, ratio: float, tau: float, name: str) -> np.ndarray:
    """The ring on the finger. A carabiner alone is a needle, all of it over 4 kHz: a pocket knife slowed down is the steel, and the glove under it gives it a size."""
    return mix(48, (link(at, tau, 3000), 0.40, 0), (click(under, tau, 3200, 300, ratio), 0.95, 0), (palm(name, 40, tau * 0.7, 1400), 0.40, 0))


def tick(at: float, under: float, ratio: float, name: str) -> Callable[[], np.ndarray]:
    return lambda: ring(at, under, ratio, 11, name)


def turn(at: float, under: float, ratio: float, name: str, wind: float) -> Callable[[], np.ndarray]:
    """One of many turns, so fast that they nearly touch: a smaller tick, and the air the claw takes along."""
    def make() -> np.ndarray:
        air = fade_out(fade_in(hp(cut("181906", wind - 0.035, 105, 45, 35), 350, 4), 25), 45)
        return mix(88, (ring(at, under, ratio, 6, name), 1.0, 0), (lp(norm(air), 3000), 0.17, 4))
    return make


def catch(hand: float, lock: float, late: float) -> Callable[[], np.ndarray]:
    """The glove shuts on the grip. The leather is the louder one, or it is a switch."""
    def make() -> np.ndarray:
        return mix(95, (grab(hand, 115, 20), 1.0, 0), (click(lock, 6), 0.42, late))
    return make


def clap(*boards: tuple[float, float], hand: float) -> Callable[[], np.ndarray]:
    """The four boards fall shut one on the other, (the click, when in ms)."""
    def make() -> np.ndarray:
        shut = [(click(at, 6, 3800, 350, 0.9 - 0.03 * i), (0.55, 0.65, 0.8, 1.0)[i], ms) for i, (at, ms) in enumerate(boards)]
        return mix(82, *shut, (grab(hand, 80, 12, 2500), 0.45, boards[-1][1]))
    return make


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
    "fantail/slash-1": (slash(1.955, 0.97, "s2465", 0.5, 3.47), -27.5, 45),
    "fantail/slash-2": (slash(9.285, 0.95, "s2459", 0.9, 0.47), -27.5, 45),
    "fantail/slash-3": (slash(16.865, 1.0, "s2466", 0.45, 9.43), -27.5, 45),
    "fantail/slash-4": (slash(10.785, 0.93, "s2468", 0.75, 3.57), -27.5, 45),
    "fantail/heavy-1": (big_slash(12.155, 0.82, 1.345, "s2459", 0.8, 3.43), -25.0, 50),
    "fantail/heavy-2": (big_slash(13.615, 0.85, 4.220, "s2465", 0.45, 0.49), -25.0, 50),
    "fantail/heavy-3": (big_slash(15.135, 0.80, 3.700, "s2466", 0.45, 9.45), -25.0, 50),
    "fantail/stab-1": (rip_air(0.250, 0.92, "s2466", 0.9, 3.49), -27.0, 35),
    "fantail/stab-2": (rip_air(3.630, 0.95, "s2468", 0.7, 0.55), -27.0, 35),
    "fantail/stab-3": (rip_air(19.190, 0.90, "s2459", 0.9, 6.47), -27.0, 35),
    "fantail/cut-1": (cut_body(0.127, 1.239, "s2459", 19.33, 1.0), -22.0, 45),
    "fantail/cut-2": (cut_body(0.474, 2.835, "s2462", 15.10, 0.97, 1.9), -22.0, 45),
    "fantail/cut-3": (cut_body(0.829, 4.235, "s2467", 40.14, 1.0), -22.0, 45),
    "fantail/cut-4": (cut_body(1.838, 2.035, "s2464", 5.06, 0.98), -22.0, 45),
    "fantail/rip-1": (rip(2.196, 4.470, "s2465", 40.14, 1.0), -21.5, 50),
    "fantail/rip-2": (rip(3.560, 1.239, "s2466", 5.06, 0.96), -21.5, 50),
    "fantail/pierce-1": (go_through(7.800, 220, "s2465", 43.91, 0.96, 1.0), -19.5, 70),
    "fantail/pierce-2": (go_through(3.950, 235, "s2464", 15.10, 0.94, 0.94), -19.5, 70),
    "fantail/pierce-3": (go_through(8.200, 210, "s2460", 11.04, 0.98, 1.05), -19.5, 70),
    "fantail/wall-1": (on_stone(1.0, 10.796, Scrape(0.2270, 180)), -24.0, 40),
    "fantail/wall-2": (on_stone(0.97, 25.302, Scrape(0.0630, 88), Scrape(0.3900, 80, late=62)), -24.0, 40),
    "fantail/wall-3": (on_stone(1.03, 32.582, Scrape(0.3050, 170)), -24.0, 40),
    "fantail/wall-4": (on_stone(0.94, 46.303, Scrape(0.2500, 150, back=True)), -24.0, 40),
    "fantail/wallMetal-1": (on_metal(1.0, 22.850, Scrape(0.2270, 150)), -24.0, 45),
    "fantail/wallMetal-2": (on_metal(0.95, 10.796, Scrape(0.0630, 88), Scrape(0.4000, 70, late=60)), -24.0, 45),
    "fantail/draw-1": (draw(12.995, 165, 0.94, 11.853, 0.410), -28.0, 40),
    "fantail/draw-2": (draw(15.245, 128, 0.86, 26.239, 3.385), -28.0, 40),
    "fantail/drawShort-1": (short_draw(10.225, 142, 18.821, 6.385), -28.0, 40),
    "fantail/drawShort-2": (short_draw(22.110, 132, 6.235, 9.385), -28.0, 40),
    "fantail/seat-1": (seat(3.385, 10.796, "s2464"), -26.0, 40),
    "fantail/seat-2": (seat(0.410, 32.582, "s2467"), -26.0, 40),
    "fantail/away-1": (put_away(15.255, 120, 25.302, 6.385), -32.0, 40),
    "fantail/away-2": (put_away(13.010, 130, 46.303, 9.385), -32.0, 40),
    "fantail/tick-1": (tick(24.137, 10.796, 0.85, "s2467"), -32.5, 15),
    "fantail/tick-2": (tick(25.794, 46.303, 0.85, "s2464"), -32.5, 15),
    "fantail/tick-3": (tick(39.366, 22.850, 0.80, "s2465"), -32.5, 15),
    "fantail/tick-4": (tick(27.385, 33.661, 0.75, "s2468"), -32.5, 15),
    "fantail/tick-5": (tick(20.914, 6.235, 0.80, "s2461"), -32.5, 15),
    "fantail/tick-6": (tick(4.235, 26.239, 0.85, "s2466"), -32.5, 15),
    "fantail/tick-7": (tick(34.536, 18.821, 0.80, "s2460"), -32.5, 15),
    "fantail/turn-1": (turn(14.209, 10.796, 0.90, "s2466", 1.955), -35.0, 30),
    "fantail/turn-2": (turn(28.917, 22.850, 0.85, "s2467", 3.630), -35.0, 30),
    "fantail/turn-3": (turn(36.800, 11.853, 0.85, "s2462", 5.085), -35.0, 30),
    "fantail/turn-4": (turn(24.920, 33.661, 0.80, "s2464", 6.515), -35.0, 30),
    "fantail/turn-5": (turn(17.297, 6.235, 0.85, "s2465", 7.980), -35.0, 30),
    "fantail/turn-6": (turn(36.235, 26.239, 0.90, "s2459", 9.285), -35.0, 30),
    "fantail/catch-1": (catch(0.410, 18.821, 2), -28.5, 30),
    "fantail/catch-2": (catch(3.385, 33.661, 5), -28.5, 30),
    "fantail/catch-3": (catch(6.385, 11.853, 3), -28.5, 30),
    "fantail/catch-4": (catch(9.385, 25.302, 4), -28.5, 30),
    "fantail/clap-1": (clap((18.821, 0), (33.661, 7), (6.235, 13), (10.796, 18), hand=6.385), -27.0, 25),
    "fantail/clap-2": (clap((26.239, 0), (22.850, 5), (11.853, 12), (32.582, 19), hand=0.410), -27.0, 25),
    "fantail/clap-3": (clap((6.235, 0), (11.853, 8), (22.850, 14), (25.302, 22), hand=9.385), -27.0, 25),
}


# File: (how its sounds begin in SOUNDS, seconds of a slot). Order and slots as in `PUNCHES`, `VOICE` and `KNIFE_FILES` of the game.
PACKS: dict[str, tuple[tuple[str, ...], float]] = {
    "punches": (("swing-", "heavySwing-", "body-", "heavy-", "wall-"), 0.36),
    "voice/male": (("voice/male/",), 0.22),
    "voice/female": (("voice/female/",), 0.22),
    "fantail/strikes": (tuple(f"fantail/{sound}-" for sound in ("slash", "heavy", "stab", "cut", "rip", "pierce", "wall", "wallMetal")), 0.36),
    "fantail/hand": (tuple(f"fantail/{sound}-" for sound in ("draw", "drawShort", "seat", "away", "tick", "turn", "catch", "clap")), 0.32),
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
    knife = name.startswith("fantail/")
    lands = next((at for swung, at in KNIFE_LANDS.items() if knife and name[8:].startswith(f"{swung}-")), LANDS if "swing" in name.lower() else None)
    if lands:
        assert lands - 0.04 < loud < lands + 0.002, f"{name}: loudest at {loud * 1000:.0f} ms"
    elif not any(part in name for part in ("voice", "away", "draw", "crack", "squeeze", "neck")):
        assert loud < 0.025, f"{name}: loudest at {loud * 1000:.0f} ms"


def alike(a: np.ndarray, b: np.ndarray) -> float:
    """0-1, over 300 Hz and at the best shift: 1 is the same recording, also at another level."""
    n = len(a) + len(b)
    x, y = np.fft.rfft(hp(a, 300, 4), n), np.fft.rfft(hp(b, 300, 4), n)
    return float(np.max(np.abs(np.fft.irfft(x * np.conj(y), n))) / np.sqrt(np.mean(np.abs(x) ** 2) * np.mean(np.abs(y) ** 2)))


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
    knife: dict[str, np.ndarray] = {}
    for name, (build, target, tail) in SOUNDS.items():
        x = finish(build(), target, tail)
        check(name, x, target)
        if name.startswith("fantail/"):
            # He hears them again and again: no take is another one a little higher.
            for other, y in knife.items():
                assert other.split("-")[0] != name.split("-")[0] or alike(x, y) < 0.5, f"{name} is {other} again"
            knife[name] = x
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
