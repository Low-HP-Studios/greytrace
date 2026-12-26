"""Does a gun of a collection still fit everything that belongs to the normal gun?

  blender --background --factory-startup --python scripts/blender/check_collection.py -- --collection strake --gun forge [--no-holds]

It compares the GLB with the normal one: no node may be missing, no socket or part may have moved, nothing may stand out
further than the plan allows, no plate may rise over the rail while it opens, and no two faces that are seen may lie in one
place, because they flicker. Then it lays the approved holds of both bodies on it (make_grips.py --keep). If something is
wrong, change the plate, never the hold or the limit.
"""

import argparse
import os
import re
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import bpy  # noqa: E402
import numpy as np  # noqa: E402

from grips.glb import Glb  # noqa: E402
from gun_collections import gun_file, guns_of  # noqa: E402

REPO = os.path.dirname(os.path.dirname(HERE))
WEAPONS = os.path.join(REPO, "public", "assets", "weapons")
SAME_MM = 0.01
PORT_MM = 0.05
# A part that a gun does not name may not be larger than the normal one by more than this.
PART_MM = 0.05
# Two faces this close lie in one place. It is a fault where they are seen and one is lighter, duller or more of a metal than the
# other by this much (of 1). A gun may have this much of it, in mm2, not counted what the normal gun has within OLD_SPOT_MM.
SAME_PLACE_MM = 0.05
OLD_SPOT_MM = 3
APART = 0.1
SAME_PLACE_MM2 = 12
# LIMITS of a gun (in gun_collections/<collection>_<gun>.py): what may stand out over the normal gun, in mm of the GLB (x to the left,
# y up, z forward). `origin` is the grip in the space the gun is written in, `stretches` go along the barrel. out: at each side (plates:
# how far from the middle a side may stand in any case); up, down: over and under the normal outline of that stretch. `part_...`: how
# much larger the box of a moving part may be.
# `same_place`: more mm2 than SAME_PLACE_MM2, for a gun where they have been looked at and do no harm.
# FREE: boxes no plate may reach into, u, v and x in mm: the way of a knob with 1.5 mm of air, a port, a cylinder that swings out.


def file_of(gun, collection=None):
    return os.path.join(WEAPONS, collection, f"gt_wpn_{gun}_{collection}.glb") if collection else os.path.join(WEAPONS, f"gt_wpn_{gun}.glb")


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


def overlap(p, q):
    """The part of the flat triangle p that lies inside q: its area and middle."""
    for i in range(3):
        a, e, kept = q[i], q[(i + 1) % 3] - q[i], []
        side = [e[0] * (c[1] - a[1]) - e[1] * (c[0] - a[0]) for c in p]
        for j, c in enumerate(p):
            k = (j + 1) % len(p)
            if side[j] >= 0:
                kept.append(c)
            if (side[j] >= 0) != (side[k] >= 0):
                kept.append(c + (p[k] - c) * side[j] / (side[j] - side[k]))
        p = kept
        if len(p) < 3:
            return 0.0, None
    x, y = np.array(p).T
    return abs((x * np.roll(y, -1) - y * np.roll(x, -1)).sum()) / 2, np.mean(p, axis=0)


class Paint:
    """What a place on a gun looks like: colour, roughness and metal, 0 to 1."""

    def __init__(self, path):
        glb = Glb(path)
        self.uv, self.material = glb.faces()
        self.pictures = []
        for m in glb.json["materials"]:
            pbr = m.get("pbrMetallicRoughness", {})
            self.pictures.append([self.load(glb, pbr[k]["index"]) for k in ("baseColorTexture", "metallicRoughnessTexture") if k in pbr] or None)

    def load(self, glb, texture):
        image = glb.json["images"][glb.json["textures"][texture]["source"]]
        view = glb.json["bufferViews"][image["bufferView"]]
        start = view.get("byteOffset", 0)
        folder = tempfile.mkdtemp()
        path = os.path.join(folder, "picture")
        with open(path, "wb") as f:
            f.write(glb.bin[start:start + view["byteLength"]])
        loaded = bpy.data.images.load(path)
        loaded.colorspace_settings.name = "Non-Color"
        w, h = loaded.size
        pixels = np.empty(w * h * 4, np.float32)
        loaded.pixels.foreach_get(pixels)
        bpy.data.images.remove(loaded)
        os.remove(path)
        os.rmdir(folder)
        return pixels.reshape(h, w, 4)[::-1, :, :3]

    def at(self, face, shares):
        """shares: how near to each of its three corners. The lit line has no picture: it is like nothing else."""
        pictures = self.pictures[self.material[face]]
        if pictures is None:
            return np.full(6, 9.0)
        u, v = shares @ self.uv[face]
        out = []
        for p in pictures:
            h, w = p.shape[:2]
            y, x = int(np.clip(v * h, 1, h - 2)), int(np.clip(u * w, 1, w - 2))
            out.append(p[y - 1:y + 2, x - 1:x + 2].mean((0, 1)))
        return np.concatenate(out)


def corners(point, t):
    """The place of a point in a triangle, as shares of its corners."""
    a, b, c = t[1] - t[0], t[2] - t[0], point - t[0]
    aa, ab, bb, ca, cb = a @ a, a @ b, b @ b, c @ a, c @ b
    v, w = np.array([bb * ca - ab * cb, aa * cb - ab * ca]) / (aa * bb - ab * ab)
    return np.array([1 - v - w, v, w])


def seen(point, normal, triangles):
    """Whether a look at this point from outside gets there past the rest of the gun."""
    a, e1, e2 = triangles[:, 0], triangles[:, 1] - triangles[:, 0], triangles[:, 2] - triangles[:, 0]
    golden = np.arange(48) * 2.399963
    z = 1 - (np.arange(48) + 0.5) / 24
    ways = np.stack([np.sqrt(1 - z * z) * np.cos(golden), np.sqrt(1 - z * z) * np.sin(golden), z], axis=1)
    s = point + normal * 0.2 - a
    q = np.cross(s, e1)
    for way in ways[ways @ normal > 0.2]:
        h = np.cross(way, e2)
        with np.errstate(divide="ignore", invalid="ignore"):
            f = 1 / (e1 * h).sum(1)
            u, v, t = f * (s * h).sum(1), f * (q @ way), f * (e2 * q).sum(1)
            hidden = ((u >= 0) & (v >= 0) & (u + v <= 1) & (t > 0)).any()
        if not hidden:
            return True
    return False


def same_place(parts, paint):
    """Faces that look the same way from the same place, where they are seen and do not look alike: (mm2, the two parts, place), the largest first."""
    everything = np.concatenate(list(parts.values()))
    names = np.repeat(list(parts), [len(t) for t in parts.values()])
    normals = np.cross(everything[:, 1] - everything[:, 0], everything[:, 2] - everything[:, 0])
    size = np.linalg.norm(normals, axis=1)
    big = size > 0.6
    t, n, names, number = everything[big], normals[big] / size[big][:, None], names[big], np.flatnonzero(big)
    low, high, middle, found = t.min(1), t.max(1), t.mean(1), []
    for i in range(len(t) - 1):
        r = slice(i + 1, None)
        near = (n[r] @ n[i] > 0.9998) & (abs((middle[r] - middle[i]) @ n[i]) < SAME_PLACE_MM) & (low[r] <= high[i]).all(1) & (high[r] >= low[i]).all(1)
        for j in np.flatnonzero(near) + i + 1:
            u = (t[i, 1] - t[i, 0]) / np.linalg.norm(t[i, 1] - t[i, 0])
            w = np.cross(n[i], u)
            flat = lambda q: np.stack([(q - t[i, 0]) @ u, (q - t[i, 0]) @ w], axis=1)
            area, at = overlap(list(flat(t[i])), flat(t[j]))
            if area > 0.3:
                place = t[i, 0] + at[0] * u + at[1] * w
                looks = [paint.at(number[k], corners(place, t[k])) for k in (i, j)]
                if abs(looks[0] - looks[1]).max() > APART and seen(place, n[i], everything):
                    found.append((area, f"{names[i]} and {names[j]}" if names[i] != names[j] else str(names[i]), place))
    return sorted(found, key=lambda f: -f[0])


def swung(collection, gun, parts, places):
    """The highest point of every plate on its way open, as its look in the game moves it (gun-look.ts)."""
    path = os.path.join(REPO, "src", "game", "weapons", "collections", f"{gun}-{collection}.ts")
    if not os.path.exists(path):
        print(f"[check] {gun}: no {gun}-{collection}.ts yet, so nothing is known of how its plates open")
        return
    with open(path, encoding="utf-8") as f:
        text = f.read()
    for plate in re.findall(r'\{[^{}]*node: "skin_[^{}]*(?:\{[^{}]*\}[^{}]*)?\}', text):
        number = lambda key: float((re.search(rf"\b{key}: (-?[\d.]+)", plate) or [0, 0])[1])
        node = re.search(r'node: "(\w+)"', plate)[1]
        for side, name in ((1, node + "l"), (-1, node + "r")):
            if name not in parts:
                continue
            points = parts[name].reshape(-1, 3) - places[name]
            for share in np.linspace(0, 1, 13):
                a, b = np.radians(number("turnDeg")) * share, np.radians(number("swingDeg")) * share * side
                x, y, z = points.T
                x, y = x * np.cos(b) - y * np.sin(b), x * np.sin(b) + y * np.cos(b)
                y, z = y * np.cos(a) - z * np.sin(a), y * np.sin(a) + z * np.cos(a)
                moved = np.stack([x, y, z], axis=1) + places[name] + np.array([number("out") * side, number("up"), number("forward")]) * 1000 * share
                yield name, share, moved


def check(collection, gun):
    faults = []
    old, old_places = loaded(file_of(gun))
    new, new_places = loaded(file_of(gun, collection))
    gone = [k for k in old_places if k not in new_places]
    faults += [f"missing: {', '.join(gone)}"] if gone else []
    apart = {k: np.linalg.norm(old_places[k] - new_places[k]) for k in old_places if k in new_places}
    worst = max(apart, key=apart.get)
    print(f"[check] {gun}: {len(apart)} nodes, the farthest from its old place is {worst}, {apart[worst]:.4f} mm")
    faults += [f"{k} moved {d:.3f} mm" for k, d in apart.items() if d > SAME_MM]

    own = gun_file(collection, gun)
    rules = own.LIMITS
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
    for name in [k for k in old if k.startswith("part_") and k in new]:
        grow = max((new[name].reshape(-1, 3).max(0) - old[name].reshape(-1, 3).max(0)).max(), (old[name].reshape(-1, 3).min(0) - new[name].reshape(-1, 3).min(0)).max())
        if name in rules or grow > PART_MM:
            print(f"[check] {gun} {name}: {grow:+.2f} mm over its old box")
        faults += [f"{name} {grow:.2f} mm over its box"] if grow > rules.get(name, PART_MM) else []
    added = np.concatenate([t for k, t in new.items() if k.startswith("skin_")] + [new["body"]])
    for box in getattr(own, "FREE", []):
        lo = np.array([box["x"][0], box["v"][0], box["u"][0]]) + move
        hi = np.array([box["x"][1], box["v"][1], box["u"][1]]) + move
        near = added[(added.min(1) <= hi).all(1) & (added.max(1) >= lo).all(1)]
        inside = sampled(near) if len(near) else np.zeros((0, 3))
        inside = inside[((inside > lo) & (inside < hi)).all(1)]
        print(f"[check] {gun} {box['name']}: {len(inside)} points in the way")
        if len(inside):
            faults.append(f"{box['name']} not free: {(inside - move).min(0).round(1)} to {(inside - move).max(0).round(1)}")
    # A plate that opens: over the old outline of the stretch it is in, it would stand in the sight picture.
    plain = np.concatenate([t for k, t in old.items() if not k.startswith(("part_mag", "part_charge", "part_sight"))])
    over = {}
    for name, share, moved in swung(collection, gun, new, new_places):
        top = cut(plain, 2, moved[:, 2].min(), moved[:, 2].max())
        if len(top):
            over[name] = max(over.get(name, (-1e9, 0)), (moved[:, 1].max() - top[:, 1].max(), share))
    for name, (value, share) in over.items():
        print(f"[check] {gun} {name}: {value:+.2f} mm over the gun at its highest, {share:.0%} open")
        if value > PORT_MM:
            faults.append(f"{name} rises {value:.2f} mm over the gun when it is {share:.0%} open")
    was, now = same_place(old, Paint(file_of(gun))), same_place(new, Paint(file_of(gun, collection)))
    now = [f for f in now if all(np.linalg.norm(f[2] - g[2]) > OLD_SPOT_MM for g in was)]
    print(f"[check] {gun}: {sum(f[0] for f in now):.1f} mm2 of new faces that are seen lie in one place")
    if sum(f[0] for f in now) > rules.get("same_place", SAME_PLACE_MM2):
        faults.append("two faces in one place, they flicker: " + "; ".join(f"{area:.0f} mm2 of {name} at {(place - move).round(1)} (x, v, u)" for area, name, place in now[:6]))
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
    p.add_argument("--gun", help="default: every gun that has a file in gun_collections/")
    p.add_argument("--no-holds", action="store_true")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    guns = a.gun.split(",") if a.gun else guns_of(a.collection)
    faults = [f"{gun}: {f}" for gun in guns for f in check(a.collection, gun)]
    faults += [] if a.no_holds else holds(a.collection, guns)
    print("[check]", "WRONG:\n  " + "\n  ".join(faults) if faults else "all right")
    sys.exit(1 if faults else 0)


main()
