"""Makes the grip poses: how the two hands of each body hold each gun.

A person describes a hold in grips/specs.py; this closes the hand's own skin, at the size it has
in the game, on the gun's own surface once, here, and writes the result as fixed rotations. The
game only plays them back, so the fingers never move by themselves.

    blender --background --python scripts/blender/make_grips.py -- [--gun wren,forge] [--body m,f]
        [--views DIR] [--no-write] [--check] [--stale] [--keep] [--jobs N] [--cache DIR]

A hold with a fault (Grip.faults) is refused: nothing is written for that gun and the exit code is 1.
--check solves again and compares with the committed poses; --stale only lists the guns whose model
or description changed since. --keep is for a rebuild that left the held parts alone: it lays the
committed poses on the new models and keeps them if they still fit, because solving again may end in
another hold that is just as good. --look strake tests them on the models of a collection, which
have no holds of their own (only with --keep, nothing is written). --views renders each hold from six sides: always look at them.

Output: src/game/weapons/grips/<body>.json, and grips/made.json (what each was made from).
"""

import argparse
import hashlib
import json
import os
import pickle
import subprocess
import sys
import tempfile
import time
from concurrent.futures import ThreadPoolExecutor

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

from grips.glb import Glb, matrix_quat, quat_matrix  # noqa: E402
from grips.hand import FINGERS, Hand  # noqa: E402
from grips.solid import Solid  # noqa: E402
from grips.solve import MAX_INSIDE_MM, MAX_OFF_MM, MAX_TRIGGER_MM, Grip  # noqa: E402
from grips import specs  # noqa: E402
from gt_blender import script_args  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ASSETS = os.path.join(ROOT, "public", "assets")
POSES = os.path.join(ROOT, "src", "game", "weapons", "grips")
MADE = os.path.join(HERE, "grips", "made.json")
BODIES = {"m": ("m-noedge", "gt_m_body_noedge"), "f": ("f-swat", "gt_f_body_swat")}
# CharacterModel.ts CHARACTER_TARGET_HEIGHT: the game scales every body to this height (metres); the guns it does not.
GAME_HEIGHT = 1.65
# --check: how far a pose may be from the committed one.
SAME_MM, SAME_DEGREES = 1.0, 3.0


LOOK = [None]  # --look: the collection whose models are held instead of the normal ones


def gun_file(gun):
    if LOOK[0]:
        return os.path.join(ASSETS, "weapons", LOOK[0], f"gt_wpn_{gun}_{LOOK[0]}.glb")
    return os.path.join(ASSETS, "weapons", f"gt_wpn_{gun}.glb")


def body_file(body):
    return os.path.join(ASSETS, "models", "character", "base", f"{BODIES[body][1]}.glb")


def digest(*things):
    h = hashlib.sha1()
    for thing in things:
        h.update(thing if isinstance(thing, bytes) else repr(thing).encode())
    return h.hexdigest()[:12]


def read(path):
    with open(path, "rb") as f:
        return f.read()


def source(name):
    return read(os.path.join(HERE, "grips", name)).replace(b"\r", b"")


def made_from(gun, body):
    """Everything a hold depends on."""
    return digest(read(gun_file(gun)), read(body_file(body)), specs.for_body(gun, body), *map(source, ("solve.py", "hand.py", "solid.py")))


def solid_of(gun, triangles, low, high, cache):
    """The gun's distance field; the cache knows it by everything it is made from."""
    # On one grid for all, so a small change of the box does not move the points it is measured at.
    low, high = (np.round(np.array(v) / Solid.STEP) * Solid.STEP for v in (low, high))
    path = cache and os.path.join(cache, f"{gun}-{digest(triangles.tobytes(), low, high, source('solid.py'))}.pickle")
    if path and os.path.exists(path):
        with open(path, "rb") as f:
            return pickle.load(f)
    value = Solid(triangles, low, high)
    if path:
        os.makedirs(cache, exist_ok=True)
        with open(path, "wb") as f:
            pickle.dump(value, f)
    return value


def trigger_blade(parts):
    """The middle of the trigger's front, where its curve is deepest: that is where a finger lies."""
    t = parts["part_trigger"]
    low, high = t[:, :, 1].min(), t[:, :, 1].max()
    best = None
    for y in np.linspace(low + 0.3 * (high - low), high - 0.3 * (high - low), 15):
        ahead = -1
        for i in range(3):
            a, b = t[:, i], t[:, (i + 1) % 3]
            cut = (a[:, 1] > y) != (b[:, 1] > y)
            if cut.any():
                s = (y - a[cut, 1]) / (b[cut, 1] - a[cut, 1])
                ahead = max(ahead, (a[cut, 2] + s * (b[cut, 2] - a[cut, 2])).max())
        if best is None or ahead < best[2]:
            best = np.array([0, y, ahead])
    return best


def solve(gun, body, hands, scale, cache):
    """Both hands on one gun: {"right": Grip, "left": Grip}."""
    spec = specs.for_body(gun, body)
    parts, _ = Glb(gun_file(gun)).parts()
    everything = np.concatenate([*parts.values(), *(specs.prism(*f) for f in spec.get("fill", ()))])
    out = {}
    for side in ("right", "left"):
        if side not in spec:
            continue
        low, high = spec.get(f"box_{side}", spec["box"])
        solids = [solid_of(gun, everything, low, high, cache)]
        if side == "left" and spec.get("over_right"):
            right = out["right"]
            solids.append(Solid(hands["right"].skin(right.bones(right.x))[hands["right"].faces], low, high))
        grip = out[side] = Grip(hands[side], spec[side], solids, scale, trigger_blade(parts) if side == "right" else None)
        grip.solve()
    return out


def keep(gun, body, entry, cache):
    """What is wrong with a committed hold on the gun as it is now; empty if it still fits."""
    hands, _ = hands_of(body)
    spec = specs.for_body(gun, body)
    parts, _ = Glb(gun_file(gun)).parts()
    everything = np.concatenate([*parts.values(), *(specs.prism(*f) for f in spec.get("fill", ()))])
    out = []

    def posed(hand, side, trigger=None):
        fingers = np.reshape(entry[side]["fingers"], (-1, 4)).copy()
        if trigger is not None:
            at = FINGERS.index("Index") * 3
            fingers[at:at + 3] = np.reshape(trigger, (3, 4))
        wrist = np.eye(4)
        wrist[:3, :3], wrist[:3, 3] = quat_matrix(entry[side]["turn"]) * hand.size, entry[side]["wrist"]
        return hand.skin(hand.chain(wrist, dict(zip(hand.bones[1:], map(quat_matrix, fingers)))))

    for side in ("right", "left"):
        hand = hands[side]
        box = spec.get(f"box_{side}", spec["box"])
        skin = posed(hand, side)
        far = solid_of(gun, everything, *box, cache).at(skin) * 1000
        if side == "left" and spec.get("over_right"):
            far = np.minimum(far, Solid(posed(hands["right"], "right")[hands["right"].faces], *box).at(skin) * 1000)
        deepest = -np.sort(far[hand.skin_only])[2]
        off = {name: np.sort(far[hand.pads[name]])[:5].mean() for name, weight in spec[side]["touch"].items() if weight >= 0.8}
        worst = max(off, key=off.get)
        print(f"[grips] {body} {gun} {side}: {deepest:.1f} mm inside, {worst} {off[worst]:.1f} mm off")
        out += [f"{side} hand: {deepest:.1f} mm inside"] if deepest > MAX_INSIDE_MM else []
        out += [f"{side} hand: {worst} {off[worst]:.1f} mm off"] if off[worst] > MAX_OFF_MM else []
    pad = posed(hands["right"], "right", entry["trigger"])[hands["right"].pads["Index3"]].mean(0)
    x, y, z = (pad - trigger_blade(parts)) * 1000
    miss = np.linalg.norm([x, max(0, y - 3) + min(0, y + 9), z])
    out += [f"trigger pad {miss:.1f} mm off"] if miss > MAX_TRIGGER_MM else []
    return out


def record(hand, grip, pulled=False):
    return {"wrist": short(grip.bones(grip.x)[0][:3, 3]), "turn": short(matrix_quat(grip.rotation(grip.x))),
            "fingers": quats(hand, grip.angles(grip.x, pulled))}


def quats(hand, angles):
    turns = hand.locals(angles)
    return [v for bone in hand.bones[1:] for v in short(matrix_quat(turns[bone]))]


def short(numbers):
    return [round(float(n), 4) for n in numbers]


def hands_of(body):
    glb = Glb(body_file(body))
    height = np.ptp(np.concatenate([glb.accessor(p["attributes"]["POSITION"])[:, 1] for m in glb.json["meshes"] for p in m["primitives"]]))
    size = GAME_HEIGHT / height
    return {"right": Hand(glb, "Right", size), "left": Hand(glb, "Left", size)}, size


def make(gun, body, views, cache):
    """One gun on one body: its record, and what is wrong with it."""
    t = time.time()
    hands, size = hands_of(body)
    held = solve(gun, body, hands, size * np.linalg.norm(hands["right"].joint_rest("Middle", 3)) / 0.1642, cache)
    entry, faults = {}, []
    for side, grip in held.items():
        entry[side] = record(hands[side], grip)
        faults += [f"{side} hand: {f}" for f in grip.faults()]
        print(f"[grips] {body} {gun} {side}", json.dumps(grip.report()))
    at = FINGERS.index("Index") * 3 * 4
    entry["trigger"] = record(hands["right"], held["right"], True)["fingers"][at:at + 12]
    if views:
        from grips.views import render
        render(views, f"{gun}-{body}", gun_file(gun), hands, held)
    print(f"[grips] {body} {gun} {time.time() - t:.0f} s:", "; ".join(faults) or "no fault")
    return entry, faults


def apart(a, b):
    """The largest differences between two records of a gun: millimetres at a wrist, degrees at a joint."""
    mm = max(np.linalg.norm(np.subtract(a[s]["wrist"], b[s]["wrist"])) * 1000 for s in ("right", "left"))
    degrees = 0
    for x, y in [(a["trigger"], b["trigger"])] + [(a[s][k], b[s][k]) for s in ("right", "left") for k in ("turn", "fingers")]:
        for i in range(0, len(x), 4):
            turned = np.trace(quat_matrix(x[i:i + 4]).T @ quat_matrix(y[i:i + 4]))
            degrees = max(degrees, np.degrees(np.arccos(np.clip((turned - 1) / 2, -1, 1))))
    return mm, degrees


def in_parts(work, a):
    """Every gun and body in a Blender of its own, `a.jobs` at a time."""
    import bpy

    def one(item):
        gun, body = item
        with tempfile.TemporaryDirectory() as folder:
            part = os.path.join(folder, "part.json")
            args = ["--gun", gun, "--body", body, "--part", part]
            args += ["--views", a.views] if a.views else []
            args += ["--cache", a.cache] if a.cache else []
            done = subprocess.run([bpy.app.binary_path, "--background", "--python", os.path.abspath(__file__), "--", *args],
                                  capture_output=True, text=True, env={**os.environ, "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1"},
                                  creationflags=getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0))
            print("\n".join(line for line in done.stdout.splitlines() if line.startswith("[grips]")), flush=True)
            if not os.path.exists(part):
                print(done.stdout[-2000:], done.stderr[-2000:])
                raise SystemExit(f"{gun} on {body} did not finish")
            with open(part) as f:
                return json.load(f)
    with ThreadPoolExecutor(a.jobs) as pool:
        return dict(zip(work, pool.map(one, work)))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--gun", default=",".join(specs.GRIPS))
    p.add_argument("--body", default="m,f")
    p.add_argument("--views")
    p.add_argument("--cache")
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--no-write", action="store_true")
    p.add_argument("--check", action="store_true")
    p.add_argument("--stale", action="store_true")
    p.add_argument("--keep", action="store_true")
    p.add_argument("--look")
    p.add_argument("--part", help="internal: solve one gun on one body into this file")
    a = p.parse_args(script_args())
    if a.look and not a.keep:
        raise SystemExit("--look only tests the committed holds: add --keep")
    LOOK[0], a.no_write = a.look, a.no_write or bool(a.look)
    work = [(gun, body) for gun in filter(None, a.gun.split(",")) for body in a.body.split(",")]
    if a.part:
        with open(a.part, "w") as f:
            json.dump(make(*work[0], a.views, a.cache), f)
        return
    made = json.loads(read(MADE)) if os.path.exists(MADE) else {}
    if a.stale:
        old = [f"{gun}-{body}" for gun, body in work if made.get(f"{gun}-{body}") != made_from(gun, body)]
        print("[grips] to make again:", ", ".join(old) or "none")
        sys.exit(1 if old else 0)

    if a.keep:
        bad = 0
        for gun, body in work:
            wrong = keep(gun, body, json.loads(read(os.path.join(POSES, f"{BODIES[body][0]}.json")))[gun], a.cache)
            bad += bool(wrong)
            if not wrong and not a.no_write:
                made[f"{gun}-{body}"] = made_from(gun, body)
            print(f"[grips] {'MAKE AGAIN' if wrong else 'kept'}: {gun} on {body}", "; ".join(wrong))
        if not a.no_write:
            write(MADE, made)
        sys.exit(1 if bad else 0)

    results = in_parts(work, a)
    bad = 0
    for body in a.body.split(","):
        path = os.path.join(POSES, f"{BODIES[body][0]}.json")
        data = json.loads(read(path)) if os.path.exists(path) else {}
        left = hands_of(body)[0]["left"]
        data["shapes"] = {
            shape: quats(left, [v for f in FINGERS for v in bend[f]]) for shape, bend in specs.SHAPES.items()
        }
        for (gun, on), (entry, faults) in results.items():
            if on != body:
                continue
            if faults:
                bad += 1
                print(f"[grips] REFUSED {gun} on {body}:", "; ".join(faults))
            elif a.check:
                mm, degrees = apart(entry, data[gun])
                same = mm <= SAME_MM and degrees <= SAME_DEGREES
                bad += not same
                print(f"[grips] {'same' if same else 'DIFFERENT'}: {gun} on {body}, {mm:.2f} mm, {degrees:.1f} degrees")
            else:
                data[gun] = entry
                made[f"{gun}-{body}"] = made_from(gun, body)
        if not (a.no_write or a.check):
            write(path, data)
    if not (a.no_write or a.check):
        write(MADE, made)
    sys.exit(1 if bad else 0)


def write(path, data):
    with open(path, "w", newline="\n") as f:
        f.write("{\n" + ",\n".join(f'"{g}": {json.dumps(v, separators=(",", ":"))}' for g, v in sorted(data.items())) + "\n}\n")


main()
