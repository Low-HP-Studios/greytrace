"""Makes the grip poses: how the two hands of each body hold each gun.

A person describes a hold in grips/specs.py; this closes the hand's own skin on the gun's own
surface once, here, and writes the result as fixed rotations. The game only plays them back,
so the fingers never move by themselves.

    blender --background --python scripts/blender/make_grips.py -- [--gun wren,forge] [--body m,f]
        [--views DIR] [--no-write]

Output: src/game/weapons/grips/<body>.json. --views renders each hold from six sides.
"""

import argparse
import json
import os
import pickle
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

from grips.glb import Glb, matrix_quat  # noqa: E402
from grips.hand import FINGERS, Hand, NAMES  # noqa: E402
from grips.solid import Solid  # noqa: E402
from grips.solve import Grip  # noqa: E402
from grips import specs  # noqa: E402
from gt_blender import script_args  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
ASSETS = os.path.join(ROOT, "public", "assets")
BODIES = {"m": ("m-noedge", "gt_m_body_noedge"), "f": ("f-swat", "gt_f_body_swat")}


def cached(path, make):
    if path and os.path.exists(path):
        with open(path, "rb") as f:
            return pickle.load(f)
    value = make()
    if path:
        with open(path, "wb") as f:
            pickle.dump(value, f)
    return value


def solve(gun, spec, hands, scale, cache):
    """Both hands on one gun: {"right": Grip, "left": Grip, "trigger": angles}."""
    parts, _ = Glb(os.path.join(ASSETS, "weapons", f"gt_wpn_{gun}.glb")).parts()
    everything = np.concatenate([*parts.values(), *(specs.prism(*f) for f in spec.get("fill", ()))])
    out = {}
    for side in ("right", "left"):
        if side not in spec:
            continue
        low, high = spec.get(f"box_{side}", spec["box"])
        solid = cached(cache and os.path.join(cache, f"{gun}-{side}.pickle"), lambda: Solid(everything, low, high))
        solids = [solid]
        if side == "left" and spec.get("over_right", False):
            solids.append(out["right_solid"])
        grip = Grip(hands[side], spec[side], solids, scale)
        grip.solve()
        out[side] = grip
        if side == "right":
            if spec.get("over_right", False):
                bones = grip.bones(grip.x)
                out["right_solid"] = Solid(hands[side].skin(bones)[hands[side].faces], low, high)
            out["trigger"] = trigger(grip, spec["trigger"])
    return out


def trigger(grip, ask):
    """The index finger on the trigger, the rest of the hand as it is."""
    x = grip.x.copy()
    index = [6 + NAMES.index(f"Index.{j}") for j in ("spread", "knuckle", "middle", "tip")]
    spec = grip.spec
    grip.spec = {**spec, "touch": {}, "at": ask["at"], "tips_free": ("Index",)}
    like = grip.like
    grip.like = like.copy()
    grip.like[[i - 6 for i in index]] = ask["bend"]
    x[index] = ask["bend"]
    for _ in range(40):
        r = grip.residuals(x)
        j = np.stack([(grip.residuals(x + 0.5 * e) - grip.residuals(x - 0.5 * e)) for e in np.eye(len(x))[index]], 1)
        a = j.T @ j
        move = np.clip(np.linalg.solve(a + 0.02 * np.diag(np.diag(a) + 1e-3), -j.T @ r), -8, 8)
        x[index] += 0.7 * move
        if np.abs(move).max() < 0.02:
            break
    grip.spec, grip.like = spec, like
    return x


def record(hand, grip, x):
    wrist = grip.bones(x)[0]
    return {"wrist": short(wrist[:3, 3]), "turn": short(matrix_quat(wrist[:3, :3])), "fingers": quats(hand, x[6:])}


def quats(hand, angles):
    turns = hand.locals(angles)
    return [v for bone in hand.bones[1:] for v in short(matrix_quat(turns[bone]))]


def short(numbers):
    return [round(float(n), 4) for n in numbers]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--gun", default=",".join(specs.GRIPS))
    p.add_argument("--body", default="m,f")
    p.add_argument("--views")
    p.add_argument("--cache")
    p.add_argument("--no-write", action="store_true")
    a = p.parse_args(script_args())
    for body in a.body.split(","):
        name, model = BODIES[body]
        glb = Glb(os.path.join(ASSETS, "models", "character", "base", f"{model}.glb"))
        hands = {"right": Hand(glb, "Right"), "left": Hand(glb, "Left")}
        size = np.linalg.norm(hands["right"].joint_rest("Middle", 3)) / 0.1642
        path = os.path.join(ROOT, "src", "game", "weapons", "grips", f"{name}.json")
        data = json.load(open(path)) if os.path.exists(path) else {}
        left = hands["left"]
        data["shapes"] = {
            shape: quats(left, [v for f in FINGERS for v in bend[f]]) for shape, bend in specs.SHAPES.items()
        }
        for gun in filter(None, a.gun.split(",")):
            t = time.time()
            spec = specs.for_body(gun, body) if hasattr(specs, "for_body") else specs.GRIPS[gun]
            held = solve(gun, spec, hands, size, a.cache)
            entry = data[gun] = {}
            for side in ("right", "left"):
                if side in held:
                    entry[side] = record(hands[side], held[side], held[side].x)
                    print(f"[grips] {name} {gun} {side}", json.dumps(held[side].report()))
            full = record(hands["right"], held["right"], held["trigger"])["fingers"]
            at = FINGERS.index("Index") * 3 * 4
            entry["trigger"] = full[at:at + 12]
            tip = held["right"].point(held["right"].bones(held["trigger"]), "Index3")
            print(f"[grips] trigger pad at {np.round(tip * 1000, 1).tolist()}, {time.time() - t:.0f} s")
            if a.views:
                from grips.views import render
                render(a.views, f"{gun}-{body}", os.path.join(ASSETS, "weapons", f"gt_wpn_{gun}.glb"), hands, held)
        if not a.no_write:
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "w", newline="\n") as f:
                f.write("{\n" + ",\n".join(f'"{g}": {json.dumps(v, separators=(",", ":"))}' for g, v in sorted(data.items())) + "\n}\n")


main()
