"""Make what the player's own feet and clothes sound like, and the two buttons of the menu. All recordings.

Boots walking on concrete for a minute (left and right by turns) give the steps, the push of a jump and
the landing; once in it a sole is dragged over the floor for a tenth of a second, and that, laid over
itself at slightly different pitches, is the slide. A kick off a wall is a boot that comes down hard, its sole
as it scrapes off, and a sleeve. A throw off a ledge is both boots, and then the air of a swung stick
that rushes past him. A crouch is a rustle of cloth, a button the click of an empty trigger. Nothing is made by code: only cuts, filters, levels and small changes of pitch.

Sources (all CC0, not in the repo), <sound-sources>/freesound:
    465299 SoftDistortionFX, concrete footsteps      719963 Kinoton, grab leather, soft
    181906 CapsLok, short swooshes 2 (a stick)
and from the reload sounds in the repo (make_reload_sounds.py):
    magPouch_1, magPouch_2 (435404 moosegravy, 536231 Rudmer_Rotteveel, 555153 nomerodin1),
    the empty triggers of a pistol (589848 NoonerBear) and a bolt gun (249161 MHockett)

Writes, 48 kHz, mono, at the level they are played at, into public/assets/audio:
    footsteps/hall/concrete_1..4.ogg   steps, 1 and 3 the left foot, 2 and 4 the right one
    footsteps/hall/rubber_1..4.ogg     the same boots, other steps, as on a thick mat
    footsteps/moves.flac               slots of MOVE_SLOT, in the order of MOVES
    ui/hover.flac, ui/press.flac
Order and slots are repeated in src/game/audio/surface-steps.ts (tests/real-sounds.test.mjs).

Usage (Python with numpy, scipy, soundfile):
    python scripts/audio/make_move_sounds.py <sound-sources> [--out <dir>]
"""
from __future__ import annotations

import argparse
import os
import sys

import numpy as np
import soundfile as sf

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
from make_hit_sounds import level, report  # noqa: E402
from recordings import ASSETS, Recordings, write_flac, write_sheet  # noqa: E402
from sound_tools import SR, add, decay, fade_in, fade_out, fit, hp, loudness, lp, norm, peak_eq, pitch, shelf  # noqa: E402

BOOTS = "465299"
MOVE_SLOT = 0.75
MOVES = (("run", 4), ("jump", 2), ("land", 2), ("slide", 2), ("crouch", 2), ("kick", 3), ("throw", 2))
# Loudest 160 ms, before the volume of the footsteps. The steps before these stood near -36.
LOUD = {"concrete": -29.0, "rubber": -31.0, "run": -27.5, "jump": -31.0, "land": -25.5, "slide": -27.5, "crouch": -33.0,
        "kick": -19.5, "throw": -19.0}

# Where a heel comes down in the recording (s). Left, right, left, right.
STEPS = (3.792, 12.836, 8.812, 37.616)
MATS = (22.724, 5.900, 27.836, 29.976)
RUNS = (42.252, 10.124, 38.036, 39.304)
DRAG = 11.574, 0.098  # the dragged sole, and for how long


def boot(R, at, ms, ratio=1.0):
    """The microphone hung high: the grit of the floor is brought back up."""
    x = pitch(R.cut(BOOTS, at, ms, low=65), ratio)
    return norm(lp(peak_eq(shelf(x, 1300, 8.0), 2600, 3.0, 0.8), 9500))


def step(R, at):
    return fade_out(decay(boot(R, at, 300), 130, 60), 90)


def mat(R, at):
    x = shelf(lp(boot(R, at, 280, 0.96), 900), 260, 3.0, high=False)
    return fade_out(decay(fade_in(x, 3), 120, 45), 90)


def run(R, at):
    """Faster and harder: the whole boot at once, and gone sooner."""
    x = shelf(boot(R, at, 230, 0.98), 220, 3.0, high=False)
    return fade_out(decay(x, 85, 32), 70)


def jump(R, k):
    """The ball of the foot pushes off."""
    at, ms = ((13.168, 190), (36.368, 170))[k]
    return fade_out(decay(boot(R, at, ms), 90, 35), 60)


def land(R, k):
    """Both boots, one a moment after the other."""
    first, second, late = ((42.252, 9.212, 17), (58.744, 51.116, 11))[k]
    mix = np.zeros(int(SR * 0.36))
    add(mix, boot(R, first, 330, 0.95))
    add(mix, boot(R, second, 300, 0.97), 0.8, late)
    return fade_out(decay(shelf(mix, 200, 5.0, high=False), 130, 60), 110)


def slide(R, k):
    """The dragged sole again and again, each time a little higher or lower, half over the one before: it stays even."""
    at, seconds = DRAG
    drag = R.cut(BOOTS, at, seconds * 1000, low=180, fade=1, find=False)
    order = np.random.default_rng(31 + k)
    n = int(SR * 0.68)
    mix = np.zeros(n)
    start = 0.0
    while start < 640:
        x = pitch(drag, order.uniform(0.94, 1.06))
        if order.random() < 0.5:
            x = x[::-1]
        x = x * np.sin(np.linspace(0, np.pi, len(x)))
        add(mix, x, order.uniform(0.85, 1.0), start)
        start += len(x) / SR * 500
    t = np.arange(n) / SR
    # It starts fast and bright, and slows down.
    share = np.clip(t / 0.45, 0, 1)
    mix = lp(mix, 7000) * (1 - share) + lp(mix, 1900) * share * 1.3
    mix *= np.clip(t / 0.03, 0, 1) * np.interp(t, (0, 0.2, 0.5, 0.68), (1, 0.8, 0.32, 0))
    out = norm(shelf(peak_eq(mix, 700, 3.0, 0.7), 4000, -3.0))
    add(out, boot(R, (42.252, 9.212)[k], 150), 0.55)
    return fade_out(hp(out, 80), 120)


def leather(R, at, ms):
    """A sleeve that pulls tight."""
    return lp(R.cut("719963", at, ms, 0, low=250, fade=ms * 0.5, find=False), 3200)


def kick(R, k):
    """The boot hits the wall flat, and a moment later the sole scrapes off it."""
    at, ratio, sleeve = ((9.212, 0.94, 3.33), (5.052, 0.97, 9.35), (24.432, 0.92, 0.37))[k]
    mix = np.zeros(int(SR * 0.34))
    add(mix, shelf(decay(boot(R, at, 230, ratio), 40, 34), 190, 6.0, high=False))
    scrape = pitch(R.cut(BOOTS, DRAG[0], DRAG[1] * 1000, low=260, fade=45, find=False), (1.0, 0.94, 1.05)[k])
    add(mix, fade_in(lp(scrape, 5500), 12), 0.28, 22)
    add(mix, leather(R, sleeve, 190), 0.30, 12)
    return fade_out(mix, 110)


def rush(R, at, ratio, high):
    """The air of one swing of a stick, slowed down, without its rumble. All swings equally loud."""
    x = lp(fade_in(pitch(R.cut("181906", at - 0.08, 280, 0, low=150, fade=140, find=False), ratio), 60), high)
    return x * 10 ** ((-20 - loudness(x, 0.1)) / 20)


def throw(R, k):
    """Both boots push off for all they are worth, and he flies: the air comes, and is long in going."""
    first, second, air, more, sleeve = ((42.252, 9.212, 1.94, 10.76, 3.33), (58.744, 5.052, 10.76, 1.94, 9.35))[k]
    mix = np.zeros(int(SR * 0.6))
    add(mix, shelf(decay(boot(R, first, 260, 0.90), 50, 42), 170, 7.0, high=False))
    add(mix, boot(R, second, 180, 0.95), 0.55, 9)
    add(mix, leather(R, sleeve, 220), 0.35, 20)
    add(mix, rush(R, air, 0.74, 4800), 1.0, 0)
    add(mix, rush(R, more, 0.55, 2400), 0.75, 50)
    return fade_out(mix, 220)


def own(name):
    """A reload sound of ours."""
    return norm(sf.read(os.path.join(ASSETS, "weapons", "reload", *name.split("/")))[0])


def crouch(_, k):
    x = own(f"common/magPouch_{k + 1}.wav")
    # From just before the cloth is heard: it is quiet for 12 ms before that, and a crouch would come late.
    x = x[max(0, int(np.argmax(np.abs(x) > 0.1)) - 48):]
    return fade_out(fade_in(lp(x, 4500), 2), 120)


def button(name, start, ms, high):
    x = own(name)
    k = int(np.argmax(np.abs(x) > 0.4)) + int(SR * start / 1000)
    x = fit(x[max(0, k - 24):], int(SR * ms / 1000)).copy()
    x[:16] *= np.linspace(0, 1, 16)
    return fade_out(hp(lp(x, high), 300), ms * 0.6)


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("sources")
    ap.add_argument("--out", default=ASSETS)
    args = ap.parse_args()
    R = Recordings(os.path.join(args.sources, "freesound"))
    path = lambda *parts: os.path.join(args.out, *parts)

    faults = []
    for name, make, places in (("concrete", step, STEPS), ("rubber", mat, MATS)):
        takes = [level(make(R, at), LOUD[name], 0.16, -9.0) for at in places]
        faults += report(name, takes)
        os.makedirs(path("footsteps", "hall"), exist_ok=True)
        for k, x in enumerate(takes, 1):
            sf.write(path("footsteps", "hall", f"{name}_{k}.ogg"), x, SR, format="OGG", subtype="VORBIS")

    sheet = []
    makers = {"run": lambda R, k: run(R, RUNS[k]), "jump": jump, "land": land, "slide": slide, "crouch": crouch, "kick": kick, "throw": throw}
    for name, count in MOVES:
        takes = [level(makers[name](R, k), LOUD[name], 0.16, -3.5 if name in ("kick", "throw") else -9.0) for k in range(count)]
        faults += [fault for fault in report(name, takes) if not (name in ("crouch", "slide", "land") and "late" in fault)]
        sheet += takes
    write_sheet(path("footsteps", "moves.flac"), sheet, MOVE_SLOT)

    for name, x, loud in (("hover", button("pistol/dryfire.wav", 0, 30, 6000), -30.0), ("press", button("boltAction/dryfire.wav", 0, 46, 6500), -27.7)):
        x = level(x, loud, 0.16, -3.0)
        faults += report(name, [x])
        write_flac(path("ui", f"{name}.flac"), x)
    if faults:
        raise SystemExit("[moves] over a limit: " + "; ".join(faults))


if __name__ == "__main__":
    main()
