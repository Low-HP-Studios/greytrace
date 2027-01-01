"""Makes the holds of a knife (knives/): how the right hand of each body has it. Fixed poses, like those of make_grips.py.

  blender --background --factory-startup --python scripts/blender/make_knife_grips.py -- [--knife fantail] [--body m,f] [--views DIR] [--no-write]

  reverse     blade down, the index finger in the ring: how it is carried
  axleReverse the index finger alone in the ring, the other fingers open: the knife turns about its own +X through `socket_ring`.
              From here the reverse grip closes on it
  point       the index finger straight up out of an easy fist, and the knife turns about its own +X on it, over the other fingers
  roll        the knife across the backs of the open fingers

  left        for the hand that takes the knife over for a moment: all four fingers round the grip beside the ring, which is still on
              the other hand's finger then, the blade past the thumb. It is solved with the right hand and written in a mirror; its turn
              is that of the palm: along the fingers, to the thumb, out of it.
A hold with a fault (Held.faults) is refused and the exit code is 1. --views draws each from six sides: look at them.
Output: src/game/weapons/melee-looks/<knife>-holds.json, with what it was made from (`made`, checked by tests/melee-looks.test.mjs).
After a change to the knife, a hand or a body's height run it again.
"""

import argparse
import hashlib
import importlib
import json
import os
import sys
import time
import types

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import numpy as np  # noqa: E402

from grips import knife as kg  # noqa: E402
from grips.glb import Glb, matrix_quat  # noqa: E402
from grips.hand import Hand  # noqa: E402

ROOT = os.path.abspath(os.path.join(HERE, "..", ".."))
ASSETS = os.path.join(ROOT, "public", "assets")
BODIES = {"m": ("m-noedge", "gt_m_body_noedge"), "f": ("f-swat", "gt_f_body_swat")}
COLLAR = 0.0297                # the front end of the grip along the knife, as in <knife>.ts (metres)
GAME_HEIGHT = 1.65             # CHARACTER_TARGET_HEIGHT


def read(path):
    with open(path, "rb") as f:
        return f.read()


def short(numbers):
    return [round(float(n), 5) for n in numbers]


def turned(triangles, pin, degrees):
    """A board of a fan about its pin: from shut to that far open."""
    c, s = np.cos(np.radians(-degrees)), np.sin(np.radians(-degrees))
    return (triangles - pin) @ np.array([[1, 0, 0], [0, c, -s], [0, s, c]]).T + pin


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--knife", default="fantail")
    p.add_argument("--body", default="m,f")
    p.add_argument("--only", default="")
    p.add_argument("--views")
    p.add_argument("--no-write", action="store_true")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    knife = importlib.import_module(f"knives.{a.knife}")
    ring = knife.RING
    path = os.path.join(ASSETS, "weapons", "melee", f"gt_melee_{a.knife}.glb")
    parts, places = Glb(path).parts()
    fan = getattr(knife, "FAN", {})
    if fan:                                                         # the light between the boards is no body, only what one sees of it
        parts = {name: t for name, t in parts.items() if not name.startswith("skin_light")}
    triangles = np.concatenate(list(parts.values()))
    # What every hold is looked at with: the knife with its boards shut, half open, at rest and wide, all at once.
    anywhere = np.concatenate([triangles, *(turned(parts[name], places[name], angle) for name, (rest, wide) in fan.items() for angle in (rest / 2, rest, (rest + wide) / 2, wide))])
    solid = kg.Fine(anywhere, (-0.035, -0.075, -0.105), (0.035, 0.055, 0.180))
    made, out, bad = [read(path)], {}, 0
    for body in a.body.split(","):
        name, file = BODIES[body]
        glb_path = os.path.join(ASSETS, "models", "character", "base", f"{file}.glb")
        made.append(read(glb_path))
        glb = Glb(glb_path)
        height = np.ptp(np.concatenate([glb.accessor(q["attributes"]["POSITION"])[:, 1] for m in glb.json["meshes"] for q in m["primitives"]]))
        hand = Hand(glb, "Right", GAME_HEIGHT / height)
        scale = hand.size * np.linalg.norm(hand.joint_rest("Middle", 3)) / kg.MALE_REACH
        inside = lambda held: -np.sort(solid.at(hand.skin(held.bones())))[2] * 1000
        makers = {
            "reverse": lambda: kg.closed(hand, scale, triangles, ring),
            "axleReverse": lambda: kg.axle(hand, scale, triangles, solid, ring),
            "point": lambda: kg.axle(hand, scale, triangles, solid, ring, kg.POINT, 0.9),
            "roll": lambda: kg.roll(hand, scale, triangles, solid),
            "left": lambda: kg.taken(hand, scale, anywhere, ring, COLLAR),
        }
        out[name] = {}
        for kind, make in makers.items():
            if a.only and kind not in a.only.split(","):
                continue
            t = time.time()
            held = make()
            bad += len(held.faults)
            turns = hand.locals(held.bend)
            out[name][kind] = {"wrist": short(held.wrist), "turn": short(matrix_quat(held.turn)),
                               "fingers": [v for bone in hand.bones[1:] for v in short(matrix_quat(turns[bone]))]}
            if kind == "left":
                other = Hand(glb, "Left", GAME_HEIGHT / height)
                wrist, turn = kg.mirrored(held)
                joints = other.locals(held.bend)
                out[name]["left"] = {"wrist": short(wrist), "turn": short(matrix_quat(turn)), "fingers": [v for bone in other.bones[1:] for v in short(matrix_quat(joints[bone]))]}
            deep = inside(held)
            if fan and deep > kg.MAX_DEEP_MM:
                bad += 1
                held.faults.append(f"{deep:.1f} mm in the metal with the boards open")
            print(f"[knife grips] {body} {kind}: {held.said}; {deep:.1f} mm in the metal; {'; '.join(held.faults) or 'no fault'} ({time.time() - t:.0f} s)", flush=True)
            if a.views:
                from grips.views import render
                x = types.SimpleNamespace(x=None, blade=None, bones=lambda _x, h=held: h.bones(), point=lambda b, n: hand.joint(b, n))
                render(a.views, f"{a.knife}-{body}-{kind}", path, {"right": hand}, {"right": x}, size=420)
    if a.no_write or a.only or len(out) < len(BODIES):
        return bad
    if not bad:
        to = os.path.join(ROOT, "src", "game", "weapons", "melee-looks", f"{a.knife}-holds.json")
        os.makedirs(os.path.dirname(to), exist_ok=True)
        lines = [f'"made": "{hashlib.sha1(b"".join(made)).hexdigest()[:12]}"']
        lines += [f'"{body}": {{\n' + ",\n".join(f'"{k}": {json.dumps(v, separators=(",", ":"))}' for k, v in holds.items()) + "\n}" for body, holds in out.items()]
        with open(to, "w", newline="\n") as f:
            f.write("{\n" + ",\n".join(lines) + "\n}\n")
    return bad


if __name__ == "__main__":
    sys.exit(1 if main() else 0)
