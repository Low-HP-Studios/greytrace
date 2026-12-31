"""Make the sounds of Fantail, the Strake karambit: blade, cut, wall, ring, grip and fan.

As in make_rigger_sounds.py, whose blade, cut, tip and wall these are (other takes of them): worked out
here, no recordings and no samples, so the files are project-owned.

tick     The ring on the finger as the knife goes round: small, held steel, and the breath of the
         blade and its open boards that ends in it. One for each beat of a trick, so it is short, and
         no take is higher in a way that a row of them would seem to climb.
catch    The ring or the grip comes to rest against fingers in a glove. Lighter than the clap.
clap     The grip is back in the fist and the boards fall shut on it: two dry knocks, one just
         after the other. It ends every row, so it is the loudest of the three.
away     One turn round the finger and the cloth of a pocket.

Writes (48 kHz, mono, 16-bit FLAC) into <out_dir>:
    slash-1..3  stab-1..2  cut-1..3  pierce-1..2  wall-1..3  tick-1..4  catch-1..3  clap-1..2  away

Usage (venv with numpy, scipy, soundfile):
    python -I scripts/audio/make_fantail_sounds.py public/assets/audio/melee/fantail
"""
from __future__ import annotations

import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import make_rigger_sounds as steel  # noqa: E402
from make_kill_sounds import Take  # noqa: E402

# How far into its file a tick is (seconds): the breath goes before it.
TICK_AT = 0.014


def tick(take: Take, step: int) -> None:
    steel.turn(take, TICK_AT + 0.004, 0.022, 0.13)
    # Four takes, up and down and not one after the other.
    hz = (1040, 965, 1075, 1000)[step - 1]
    steel.tick(take, TICK_AT, hz, 0.42, 0.0058)
    # The ring settles on the finger, and the glove under it.
    steel.tick(take, TICK_AT + take.near(0.0105, 0.12), hz * 0.79, 0.15, 0.0042)
    take.noise(TICK_AT + 0.001, 420, 1700, 0.16, 0.0055, 0.0010)
    take.room(0.035, 0.016, 2200)


def catch(take: Take, step: int) -> None:
    take.noise(0.0, 1000, 4400, 0.46, 0.0016, 0.0004)
    take.noise(0.0006, 340, 1500, 0.52, take.near(0.0065, 0.1), 0.0010)
    take.sweep(0.0008, take.near(228, 0.05), take.near(136, 0.05), 0.009, 0.30, 0.011, 0.002)
    steel.tick(take, 0.0010, (880, 940, 905)[step - 1], 0.30, 0.0052)
    take.saturate(1.15)
    take.room(0.04, 0.018, 2200)


def boards(take: Take, at: float, hz: float, level: float) -> None:
    """A thick board falls flat on the grip: a hard edge, a hollow answer, nothing that rings on."""
    take.noise(at, 1300, 6200, 0.70 * level, 0.0011, 0.0002)
    steel.tick(take, at, take.near(hz, 0.03), 0.50 * level, 0.0050)
    take.shell(at + 0.0002, take.near(hz * 0.55, 0.04), 0.30 * level, 0.0060)
    take.noise(at + 0.0004, 380, 1700, 0.46 * level, 0.0060, 0.0008)


def clap(take: Take, step: int) -> None:
    boards(take, 0.0, 905, 0.72)
    boards(take, take.near(0.0085, 0.08), 760, 1.0)
    # The fist shut round it all.
    take.noise(0.0075, 300, 1300, 0.52, 0.0085, 0.0014)
    take.sweep(0.0080, take.near(205, 0.04), take.near(112, 0.04), 0.010, 0.52, 0.017, 0.002)
    take.noise(take.near(0.031, 0.1), 260, 1200, 0.14, 0.009, 0.004)
    take.saturate(1.35)
    take.room(0.05, 0.021, 2200)


def away(take: Take, step: int) -> None:
    steel.turn(take, 0.040, 0.026, 0.10)
    steel.tick(take, 0.046, 985, 0.30, 0.0055)
    take.noise(0.092, 240, 1100, 0.34, 0.012, 0.005)
    take.sweep(0.092, 190, 108, 0.010, 0.30, 0.015, 0.003)
    take.room(0.045, 0.019, 1900)


# name: (how it is made, seconds of each file, loudness over 100 ms in LUFS, fade at the end)
steel.SOUNDS = {
    **{name: steel.SOUNDS[name] for name in ("slash", "stab", "cut", "pierce", "wall")},
    "tick": (tick, (0.090,) * 4, -31.0, 0.030),
    "catch": (catch, (0.100,) * 3, -29.5, 0.035),
    "clap": (clap, (0.130,) * 2, -26.5, 0.045),
    "away": (away, (0.170,), -33.0, 0.045),
}
# Other takes than those of the Rigger.
steel.SEED = 8900

if __name__ == "__main__":
    steel.main()
