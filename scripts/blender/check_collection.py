"""Does a gun of a collection still fit everything that belongs to the normal gun?

  blender --background --factory-startup --python scripts/blender/check_collection.py -- --collection strake --gun forge [--no-holds]

It compares the GLB with the normal one: no node may be missing, no socket or part may have moved, and nothing may stand out
further than the plan allows. Then it lays the approved holds of both bodies on it (make_grips.py --keep). If something is
wrong, change the plate, never the hold or the limit.
"""

import argparse
import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from grips.glb import Glb  # noqa: E402

WEAPONS = os.path.join(os.path.dirname(os.path.dirname(HERE)), "public", "assets", "weapons")
SAME_MM = 0.01
PORT_MM = 0.05
# What may stand out over the normal gun, in mm of the GLB (x to the left, y up, z forward), by a stretch along the barrel.
# out: at each side (plates: how far from the middle a side may stand in any case); up, down: over and under the normal outline of that stretch. A part that is not named keeps its box.
LIMITS = {
    "forge": {"origin": (18, -92), "stretches": [
        {"name": "stock", "u": (-260, -8), "out": 2.1, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (4, 222), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 23.0},
        {"name": "fore-end", "u": (244, 556), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "muzzle", "u": (568, 648), "out": 1.0, "up": 1.0, "down": 1.0},
    ], "part_mag": 0.3},
    "wren": {"origin": (-30, -62), "stretches": [
        {"name": "frame front", "u": (66, 126), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
        {"name": "grip and slide", "u": (-70, 60), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
    ], "part_bolt": 1.15, "part_mag": 0.85},
}
# The knob of a charging handle runs through this box: u, v and x in mm, with 1.5 mm of air round it.
FREE = {"forge": [{"name": "charging knob", "u": (112, 212), "v": (5.4, 19.6), "x": (21.4, 37)},
                  {"name": "ejection port", "u": (97, 165), "v": (-4.5, 14.5), "x": (-40, -21)}]}


def loaded(path):
    parts, places = Glb(path).parts()
    return {k: v * 1000 for k, v in parts.items()}, {k: v * 1000 for k, v in places.items()}


def cut(triangles, axis, low, high):
    """Points of the surface between two planes: corners inside, and where edges cross the planes."""
    a, b = triangles.reshape(-1, 3), np.roll(triangles, -1, axis=1).reshape(-1, 3)
    points = [a[(a[:, axis] >= low) & (a[:, axis] <= high)]]
    for plane in (low, high):
        d = b[:, axis] - a[:, axis]
        with np.errstate(divide="ignore", invalid="ignore"):
            t = (plane - a[:, axis]) / d
        hit = np.isfinite(t) & (t > 0) & (t < 1)
        points.append(a[hit] + (b[hit] - a[hit]) * t[hit, None])
    return np.concatenate(points)


def sampled(triangles, step=1.0):
    """Points all over the triangles, at most about `step` mm apart."""
    out = []
    for t in triangles:
        n = max(1, int(np.ceil(max(np.linalg.norm(t[1] - t[0]), np.linalg.norm(t[2] - t[0]), np.linalg.norm(t[2] - t[1])) / step)))
        i, j = np.meshgrid(np.arange(n + 1), np.arange(n + 1))
        keep = i + j <= n
        i, j = i[keep] / n, j[keep] / n
        out.append(t[0] + i[:, None] * (t[1] - t[0]) + j[:, None] * (t[2] - t[0]))
    return np.concatenate(out)


def check(collection, gun):
    faults = []
    old, old_places = loaded(os.path.join(WEAPONS, f"gt_wpn_{gun}.glb"))
    new, new_places = loaded(os.path.join(WEAPONS, collection, f"gt_wpn_{gun}_{collection}.glb"))
    gone = [k for k in old_places if k not in new_places]
    faults += [f"missing: {', '.join(gone)}"] if gone else []
    apart = {k: np.linalg.norm(old_places[k] - new_places[k]) for k in old_places if k in new_places}
    worst = max(apart, key=apart.get)
    print(f"[check] {gun}: {len(apart)} nodes, the farthest from its old place is {worst}, {apart[worst]:.4f} mm")
    faults += [f"{k} moved {d:.3f} mm" for k, d in apart.items() if d > SAME_MM]

    rules = LIMITS[gun]
    move = np.array([0, -rules["origin"][1], -rules["origin"][0]])               # the GLB's zero is the grip
    fixed = lambda parts: np.concatenate([t for k, t in parts.items() if not k.startswith(("part_mag", "part_charge"))])
    a, b = fixed(old), fixed(new)
    for s in rules["stretches"]:
        low, high = (u + move[2] for u in s["u"])
        p, q = cut(a, 2, low, high), cut(b, 2, low, high)
        out = max((side * q[:, 0]).max() - max((side * p[:, 0]).max(), s.get("plates", 0)) for side in (-1, 1))
        up, down = q[:, 1].max() - p[:, 1].max(), p[:, 1].min() - q[:, 1].min()
        print(f"[check] {gun} {s['name']}: {out:+.2f} mm at the sides, {up:+.2f} above, {down:+.2f} below")
        for name, value in (("out", out), ("up", up), ("down", down)):
            if value > s[name] + PORT_MM:
                faults.append(f"{s['name']} {value:.2f} mm {name}, {s[name]} allowed")
    for name in [k for k in rules if k.startswith("part_")]:
        grow = max((new[name].reshape(-1, 3).max(0) - old[name].reshape(-1, 3).max(0)).max(), (old[name].reshape(-1, 3).min(0) - new[name].reshape(-1, 3).min(0)).max())
        print(f"[check] {gun} {name}: {grow:+.2f} mm over its old box")
        faults += [f"{name} {grow:.2f} mm over its box"] if grow > rules[name] else []
    added = np.concatenate([t for k, t in new.items() if k.startswith("skin_")] + [new["body"]])
    for box in FREE.get(gun, []):
        lo = np.array([box["x"][0], box["v"][0], box["u"][0]]) + move
        hi = np.array([box["x"][1], box["v"][1], box["u"][1]]) + move
        near = added[(added.min(1) <= hi).all(1) & (added.max(1) >= lo).all(1)]
        inside = sampled(near) if len(near) else np.zeros((0, 3))
        inside = inside[((inside > lo) & (inside < hi)).all(1)]
        print(f"[check] {gun} {box['name']}: {len(inside)} points in the way")
        if len(inside):
            faults.append(f"{box['name']} not free: {(inside - move).min(0).round(1)} to {(inside - move).max(0).round(1)}")
    return faults


def holds(collection, guns):
    done = subprocess.run([bpy.app.binary_path, "--background", "--factory-startup", "--python", os.path.join(HERE, "make_grips.py"), "--",
                           "--keep", "--look", collection, "--gun", ",".join(guns)], capture_output=True, text=True)
    lines = [line for line in done.stdout.splitlines() if line.startswith("[grips]")]
    print("\n".join(lines) or done.stdout[-2000:] + done.stderr[-2000:])
    kept = sum("kept:" in line for line in lines)
    return [] if done.returncode == 0 and kept == 2 * len(guns) else [f"holds: {kept} of {2 * len(guns)} kept"]


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--collection", default="strake")
    p.add_argument("--gun", default=",".join(LIMITS))
    p.add_argument("--no-holds", action="store_true")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    guns = a.gun.split(",")
    faults = [f"{gun}: {f}" for gun in guns for f in check(a.collection, gun)]
    faults += [] if a.no_holds else holds(a.collection, guns)
    print("[check]", "WRONG:\n  " + "\n  ".join(faults) if faults else "all right")
    sys.exit(1 if faults else 0)


main()
