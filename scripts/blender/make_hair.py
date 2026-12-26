"""Makes the player's hair: one GLB for each body and style, with the room it takes under each hat.

    blender --background --factory-startup --python scripts/blender/make_hair.py --
        [--body m,f] [--style crop,bob] [--out DIR] [--bodies DIR] [--check]

Writes gt_<m|f>_hair_<style>.glb to public/assets/models/character/hair/, or to --out. --check builds
again and compares with the files that are there. The styles are in hair/styles.py, the head they grow
on in hair/head.py, the hats in hair/press.py. It reads the hats' files, so run it again when a head or
any hat changes. See README.md, "Hair".
"""

import argparse
import json
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import numpy as np  # noqa: E402

from gt_blender import log, script_args  # noqa: E402
from hair.head import BODIES, LINE, TURNS, Head, ease, height_of, turn_of, unit  # noqa: E402
from hair.press import HATS, Hat  # noqa: E402
from hair.styles import STYLES  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
CHARACTER = os.path.join(ROOT, "public", "assets", "models", "character")
OUT = os.path.join(CHARACTER, "hair")
OUTFITS = os.path.join(CHARACTER, "outfits")
BLENDS = "D:/claude/greytrace-assets/blender/bodies"

ACROSS = np.array([-1.0, 0.0, 1.0])  # three points across a lock
BAND = 1.0  # the layer that says: not hair
MOST_TRIANGLES, MOST_POINTS = 12000, 11000


class Shape:
    """Points of a hair mesh and what is known at each."""

    def __init__(self):
        self.point, self.normal, self.flow, self.uv, self.lock, self.faces = [], [], [], [], [], []
        self.count = 0

    def add(self, point, normal, flow, uv, lock, faces):
        self.point.append(point)
        self.normal.append(normal)
        self.flow.append(flow)
        self.uv.append(uv)
        self.lock.append(lock)
        self.faces.append(np.asarray(faces) + self.count)
        self.count += len(point)

    def done(self):
        for name in ("point", "normal", "flow", "uv", "lock", "faces"):
            setattr(self, name, np.concatenate(getattr(self, name)))
        return self


def ribbon_faces(steps):
    """Triangles of one lock: `steps` rows of three points."""
    faces = []
    for row in range(steps - 1):
        for column in range(2):
            a = row * 3 + column
            faces += [(a, a + 1, a + 3), (a + 1, a + 4, a + 3)]
    return np.array(faces)


def build(head, locks, rng):
    """The locks as ribbons, rounded across."""
    shape = Shape()
    for path, face, width, layer, arch, soft in locks.groups:
        count, steps, _ = path.shape
        way = unit(np.gradient(path, axis=1))
        side = unit(np.cross(way, face))
        x = ACROSS[None, None, :, None]
        w = width[..., None, None]
        point = path[:, :, None] + side[:, :, None] * x * w / 2 - face[:, :, None] * arch * x * x * w
        own = face[:, :, None] + side[:, :, None] * x * arch * 3.2
        round_ = unit(path - head.middle)[:, :, None]
        normal = unit(own * (1 - soft) + round_ * soft)
        flow = np.broadcast_to(way[:, :, None], point.shape)
        random = rng.random(count)
        s = np.linspace(0, 1, steps)
        long = np.linalg.norm(np.diff(path, axis=1), axis=2).sum(1)
        across = ACROSS[None, None] * width[..., None] / 2 / 0.02 + random[:, None, None] * 7
        along = np.broadcast_to((s[None] * long[:, None] / 0.1)[..., None], across.shape)
        lock = np.stack([
            np.broadcast_to((layer * 0.5)[:, None, None], across.shape),
            np.broadcast_to(random[:, None, None], across.shape),
            np.broadcast_to(s[None, :, None], across.shape),
            np.broadcast_to(ACROSS[None, None] / 2 + 0.5, across.shape),
        ], -1)
        faces = (ribbon_faces(steps)[None] + np.arange(count)[:, None, None] * steps * 3).reshape(-1, 3)
        shape.add(point.reshape(-1, 3), normal.reshape(-1, 3), flow.reshape(-1, 3), np.stack([across, along], -1).reshape(-1, 2), lock.reshape(-1, 4), faces)
    if locks.band:
        band(shape, *locks.band, head.scale)
    shape.done()
    if not locks.over_ears:
        free_ears(head, shape.point)
    a, b, c = (shape.point[shape.faces[:, i]] for i in range(3))
    shape.faces = shape.faces[np.linalg.norm(np.cross(b - a, c - a), axis=1) > 1e-9]
    return shape


def band(shape, middle, axis, scale, radius=0.0185, thick=0.0042, around=18, sides=6):
    """The tie round a knot: a ring."""
    u = unit(np.cross(axis, [1, 0, 0]))
    v = np.cross(axis, u)
    q, w = (a.ravel() for a in np.meshgrid(np.arange(around) / around * 2 * np.pi, np.arange(sides) / sides * 2 * np.pi, indexing="ij"))
    out = np.outer(np.cos(q), u) + np.outer(np.sin(q), v)
    normal = out * np.cos(w)[:, None] + axis * np.sin(w)[:, None]
    faces = []
    for i in range(around):
        for j in range(sides):
            a, b = i * sides + j, (i + 1) % around * sides + j
            c, d = (i + 1) % around * sides + (j + 1) % sides, i * sides + (j + 1) % sides
            faces += [(a, b, c), (a, c, d)]
    count = len(normal)
    shape.add(middle + out * radius * scale + normal * thick, normal, np.cross(axis, out), np.zeros((count, 2)), np.tile([BAND, 0.5, 0.5, 0.5], (count, 1)), faces)


def free_ears(head, points):
    """Nothing goes through an ear: over its opening hair lies under the skin."""
    away = points - head.middle
    far = np.linalg.norm(away, axis=1)
    d = away / far[:, None]
    turn, height = turn_of(d), height_of(d)
    ear = ease(turn, 79, 84) * ease(turn, 113, 106) * ease(height, 9, 4) * ease(height, -34, -28)
    points[:] = head.middle + d * np.minimum(far, far * (1 - ear) + (head.radius(d) - 0.006) * ear)[:, None]


def to_game(v):
    """Blender's axes to the game's."""
    return np.stack([v[:, 0], v[:, 2], -v[:, 1]], 1)


def signed_bytes(v):
    return np.hstack([np.round(np.clip(v, -1, 1) * 127), np.zeros((len(v), 1))]).astype(np.int8)


def glb(shape, under, extras):
    """The file, written by hand: Blender's own exporter does not keep bytes as they are."""
    lock = np.round(np.clip(shape.lock, 0, 1) * 255).astype(np.uint8)
    point = to_game(shape.point).astype(np.float32)
    # Name, values, glTF type, whole numbers that stand for 0 to 1, bytes between two entries.
    attributes = [
        ("POSITION", point, "VEC3", False, None),
        ("NORMAL", signed_bytes(to_game(shape.normal)), "VEC3", True, 4),
        ("TEXCOORD_0", shape.uv.astype(np.float32), "VEC2", False, None),
        ("COLOR_0", lock, "VEC4", True, None),
        ("_FLOW", signed_bytes(to_game(shape.flow)), "VEC4", True, None),
        ("_UNDER", under, "VEC4", False, None),
    ]
    kinds = {np.dtype(np.int8): 5120, np.dtype(np.uint8): 5121, np.dtype(np.uint16): 5123, np.dtype(np.float32): 5126}
    blob, views, accessors, names = b"", [], [], {}
    for name, values, kind, normalized, stride in attributes:
        view = {"buffer": 0, "byteOffset": len(blob), "byteLength": values.nbytes, "target": 34962}
        if stride:
            view["byteStride"] = stride
        accessor = {"bufferView": len(views), "componentType": kinds[values.dtype], "count": len(values), "type": kind}
        if normalized:
            accessor["normalized"] = True
        if name == "POSITION":
            accessor["min"], accessor["max"] = values.min(0).tolist(), values.max(0).tolist()
        names[name] = len(accessors)
        views.append(view)
        accessors.append(accessor)
        blob += values.tobytes()
    index = shape.faces.astype(np.uint16)
    accessors.append({"bufferView": len(views), "componentType": 5123, "count": index.size, "type": "SCALAR"})
    views.append({"buffer": 0, "byteOffset": len(blob), "byteLength": index.nbytes, "target": 34963})
    blob += index.tobytes()
    blob += b"\0" * (-len(blob) % 4)
    document = {
        "asset": {"version": "2.0", "generator": "Greytrace make_hair.py"},
        "extensionsUsed": ["KHR_mesh_quantization"],
        "extensionsRequired": ["KHR_mesh_quantization"],
        "scene": 0,
        "scenes": [{"nodes": [0]}],
        "nodes": [{"name": "hair", "mesh": 0, "extras": extras}],
        "meshes": [{"name": "hair", "primitives": [{"attributes": names, "indices": len(accessors) - 1}]}],
        "accessors": accessors,
        "bufferViews": views,
        "buffers": [{"byteLength": len(blob)}],
    }
    text = json.dumps(document, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    return struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(blob)) + struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(blob), b"BIN\0") + blob


def make(bodies, styles, blends):
    """File name and content of each."""
    for body in bodies:
        head = Head(body, blends)
        hats = [Hat(head, OUTFITS, name) for name in HATS]
        extras = {
            "middle": [round(float(v), 5) for v in to_game(head.middle[None])[0]],
            "turns": TURNS, "line": LINE[body], "hats": list(HATS),
        }
        for style in styles:
            locks = STYLES[style](head, np.random.default_rng(7))
            shape = build(head, locks, np.random.default_rng(3))
            pressed, outside = zip(*(hat.press(shape.point, locks.over_ears) for hat in hats))
            content = glb(shape, np.stack(pressed, 1), extras)
            log("HAIR", f"{body} {style}: {len(shape.faces)} triangles, {len(shape.point)} points, {len(content) // 1024} KB, outside a hat: {outside}")
            assert len(shape.faces) <= MOST_TRIANGLES and len(shape.point) <= MOST_POINTS, "too many"
            assert not any(outside), "hair comes through a hat"
            yield f"gt_{body}_hair_{style}.glb", content


def main():
    parser = argparse.ArgumentParser(prog="make_hair.py")
    parser.add_argument("--body", default=",".join(BODIES))
    parser.add_argument("--style", default=",".join(STYLES))
    parser.add_argument("--out", default=OUT)
    parser.add_argument("--bodies", default=BLENDS)
    parser.add_argument("--check", action="store_true")
    options = parser.parse_args(script_args())
    other = []
    os.makedirs(options.out, exist_ok=True)
    for name, content in make(options.body.split(","), options.style.split(","), options.bodies):
        path = os.path.join(options.out, name)
        if not options.check:
            with open(path, "wb") as file:
                file.write(content)
        elif not os.path.exists(path) or open(path, "rb").read() != content:
            other.append(name)
    if options.check:
        log("HAIR", f"different: {', '.join(other)}" if other else "the same files again")
    return 1 if other else 0


if __name__ == "__main__":
    try:
        code = main()
    except Exception:
        import traceback

        traceback.print_exc()
        code = 1
    sys.stdout.flush()
    os._exit(code)
