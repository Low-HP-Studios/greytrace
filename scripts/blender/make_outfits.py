"""Makes the player's outfits: clothes and hat for both bodies, and one normal picture per outfit.

    blender --background --factory-startup --python scripts/blender/make_outfits.py --
        [--body m,f] [--outfit watch,marshal] [--out DIR] [--bodies DIR] [--check]

Writes gt_<m|f>_outfit_<name>.glb and <name>.webp to public/assets/models/character/outfits/, or to
--out. --check builds again and compares with the files that are there. What the outfits are is in
outfits/specs.py, how a cloth is wrapped round a body in outfits/wrap.py. See README.md, "Outfits".
"""

import argparse
import json
import math
import os
import struct
import sys
import tempfile
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

from export_glb import gltf_kwargs  # noqa: E402
from gt_blender import log, script_args  # noqa: E402
from outfits.specs import BODIES, OUTFITS, SLEEVE_END, TRUNK_CREASES, ZONE, ZONES  # noqa: E402
from outfits.wrap import LEAST_PAD, TURN, Body, Cloth, Mesh, Rings, ease, outline, strongest, tree_of  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", ".."))
OUT = os.path.join(ROOT, "public", "assets", "models", "character", "outfits")
BLENDS = "D:/claude/greytrace-assets/blender/bodies"

X = np.array([1.0, 0.0, 0.0])
AHEAD = np.array([0.0, -1.0, 0.0])
UP = np.array([0.0, 0.0, 1.0])
SIDES = (("Left", 1), ("Right", -1))

# ---- the normal picture ----

PICTURE = 1024
QUALITY = 85
# One picture for both bodies, so places are fractions of a part, not metres. Rows count from below.
BOXES = {
    "trunk": (0.0, 0.0, 1.0, 0.44),
    "sleeve": (0.0, 0.455, 0.48, 0.60),
    "leg": (0.0, 0.615, 0.48, 0.995),
    "boot": (0.5, 0.455, 0.995, 0.72),
    "hat": (0.5, 0.735, 0.995, 0.865),
    "quilt": (0.5, 0.88, 0.74, 0.995),
    "pocket": (0.755, 0.88, 0.995, 0.995),
}
PLAIN = (0.49, 0.45)


class Picture:
    def __init__(self):
        self.normals = np.dstack([np.zeros((PICTURE, PICTURE))] * 2 + [np.ones((PICTURE, PICTURE))])

    def paint(self, part, height, round_, along):
        """height(metres along, turns round) in metres, for a part `round_` by `along` metres."""
        left, low, right, high = (int(round(v * PICTURE)) for v in BOXES[part])
        rows, cols = high - low, right - left
        s = (np.arange(rows) + 0.5) / rows
        p = (np.arange(cols) + 0.5) / cols
        turns, metres = np.meshgrid(p, s * along)
        h = height(metres, turns)
        # Up in the picture is v = 0 in a GLB, and the game's material takes the picture as it is
        # (flipY off, normalScale 1, 1), so the second slope is not turned round.
        slope = np.dstack([-np.gradient(h, axis=1) * cols / round_, np.gradient(h, axis=0) * rows / along, np.ones_like(h)])
        self.normals[low:high, left:right] = slope / np.linalg.norm(slope, axis=2, keepdims=True)

    def save(self, path):
        image = bpy.data.images.new("normals", PICTURE, PICTURE, alpha=False, is_data=True)
        pixels = np.ones((PICTURE, PICTURE, 4), np.float32)
        pixels[..., :3] = self.normals * 0.5 + 0.5
        image.pixels.foreach_set(pixels.ravel())
        image.file_format = "WEBP"
        image.filepath_raw = path
        image.save(quality=QUALITY)
        bpy.data.images.remove(image)


def in_box(part, turns, along):
    """uv of turns (0..1) and the part of the way along (0..1)."""
    left, low, right, high = BOXES[part]
    return left + (right - left) * turns, low + (high - low) * along


def uv_rows(part, phis, along, length):
    """uv for a closed grid; `along` in metres, one number per row or one per point."""
    turns = np.append(phis, 1.0)
    along = np.asarray(along, float)
    if along.ndim == 1:
        along = np.repeat(along[:, None], len(phis), 1)
    along = np.concatenate([along, along[:, :1]], 1)
    u, v = in_box(part, np.broadcast_to(turns, along.shape), along / length)
    return np.stack([u, v], -1)


def quilt(a, b):
    return in_box("quilt", a, b)


def pocket(a, b):
    return in_box("pocket", a, b)


def groove(distance, width):
    return -np.exp(-((distance / width) ** 2))


def sewn_seam(distance, along, dashes=1300):
    """A seam with a line of stitches beside it."""
    return 0.0010 * groove(distance, 0.0018) + 0.0005 * groove(np.abs(distance) - 0.006, 0.0010) * (
        np.sin(along * dashes) > -0.2
    )


def paint_pads(picture):
    """What every patch shares: a stitched rim, and channels across a padded one."""
    width, height = 0.20, 0.10

    def rim(s, p):
        a, b = np.minimum(p, 1 - p) * width, np.minimum(s, height - s)
        inside = np.minimum(a, b)
        return 0.0010 * groove(inside - 0.0085, 0.0018)

    picture.paint("pocket", lambda s, p: rim(s, p) + 0.0008 * np.sin(p * 9 + s * 60) * np.sin(p * 23), width, height)
    picture.paint(
        "quilt",
        lambda s, p: rim(s, p)
        + 0.0024 * np.abs(np.sin(s / height * np.pi * 4)) ** 0.7 * ease(np.minimum(p, 1 - p) * width, 0.008, 0.016),
        width,
        height,
    )


# ---- one outfit on one body ----


class Outfit:
    """`clothes` and `hat` grow part by part; each part adds the weights of its own points."""

    def __init__(self, name, body, picture):
        self.name, self.body, self.picture = name, body, picture
        self.spec = OUTFITS[name]
        self.clothes, self.hat = Mesh(PLAIN), Mesh(PLAIN)
        self.weights = []
        self.trunk = None
        self.top()
        self.seat()
        for side, sign in SIDES:
            self.leg(side, sign)
            self.boot(side, sign)
        paint_pads(picture)
        if self.spec["hat"] == "knitted cap":
            self.knitted_cap()
        else:
            self.cap()
            self.ear_defenders()

    # -- top --

    def top(self):
        o, body, mesh = self.spec["top"], self.body, self.clothes
        joints = body.joints
        neck = joints["Neck"][2]
        arms = body.share("LeftArm", "LeftFore", "LeftHand", "RightArm", "RightFore", "RightHand")
        head = body.share("Head")
        over_shoulder = (arms < 0.82) & (body.points[:, 2] > joints["LeftArm"][2] + 0.012)
        skin = body.faces_where((head < 0.5) & ((arms < 0.5) | over_shoulder))
        low, high = joints["Hips"][2] + o["hem"] - 0.02, neck - 0.006
        hem = low + o["rib"]
        heights = np.concatenate([np.linspace(low, neck - 0.13, 34)[:-1], np.linspace(neck - 0.13, high, 24)])

        # Behind, the seat of the body pushes the cloth out when it bends: less cloth there.
        behind = np.exp(-((np.minimum(TURN, 2 * np.pi - TURN) - np.pi) / 1.1) ** 2)
        rings = Rings()
        for z in heights:
            # Rings tilt towards the collar.
            tilt = 0.42 * float(ease(z, neck - 0.15, high))
            normal = np.array([0, -tilt, 1.0]) / math.hypot(tilt, 1)
            ahead = np.cross(X, normal)
            ahead = ahead if ahead[1] < 0 else -ahead
            origin = np.array([0, joints["Neck"][1] - 0.005 if z > neck - 0.15 else 0.03, z])
            cut = body.cut(skin, origin, normal)
            flat = np.stack([cut @ X, (cut - origin) @ ahead], 1)
            flat = np.vstack([flat, flat * [-1, 1]])
            middle = np.array([0, (flat[:, 1].max() + flat[:, 1].min()) / 2])
            ribbed = float(1 - ease(z, hem - 0.006, hem + 0.012))
            blouse = math.exp(-(((z - hem - 0.05) / 0.055) ** 2)) * (
                o["blouse"] * (1 - behind) + o["blouse_back"] * behind
            )
            pad = 0.012 * ribbed + (1 - ribbed) * (o["pad"] - 0.002 * float(ease(z, neck - 0.16, neck - 0.09)) + blouse)
            rings.add(origin + ahead * middle[1], X, ahead, outline(flat - middle, 0) + pad)
        self.hang(rings, *np.searchsorted(heights, (hem + 0.03, neck - 0.19)), o["drape"])
        tube = rings.tube(smooth=1.0)
        # Cloth goes over the chest in one curve, without a crease at the fullest place.
        rough, ends = tube.grid.copy(), [np.interp(z, heights, tube.rings) for z in (hem + 0.03, neck - 0.10)]
        tube.smooth(3.0)
        calm = ease(tube.rings, ends[0], ends[0] + 5) * (1 - ease(tube.rings, ends[1] - 6, ends[1]))
        tube.grid = rough + (tube.grid - rough) * calm[:, None, None]
        tube.refresh()
        self.close_shoulders(tube)
        girth, length = 1.02, tube.length

        def ring(z):
            return float(np.interp(z, heights, tube.rings))

        start = float(tube.metres(ring(hem)))
        rng = np.random.default_rng(7)
        creases = []
        gather = o["gather"]
        for k in range(gather["count"]):
            turn = (k + rng.uniform(-0.3, 0.3)) / gather["count"]
            angle = math.pi / 2 + rng.uniform(-0.3, 0.3)
            height = rng.uniform(*gather["height"])
            creases.append((start + rng.uniform(0.02, 0.06), turn, angle, rng.uniform(0.010, 0.016), rng.uniform(0.035, 0.075), height))
        for sign in (1, -1):
            for part, turn, angle, width, long, height in TRUNK_CREASES:
                angle = angle * sign + rng.uniform(-0.1, 0.1)
                height *= o["creases"] * rng.uniform(0.8, 1.15)
                creases.append((start + part * length / 0.62, (turn * sign) % 1, angle, width, long, height))
        cloth = Cloth(tube, creases, girth, lambda s: ease(s, start + 0.004, start + 0.02) * (1 - ease(s, length - 0.06, length - 0.02)))

        cols = 40
        phis = np.arange(cols) / cols
        body_part = hem + np.array([0.028, 0.055, 0.085, 0.12, 0.16, 0.20, 0.235, 0.265, 0.295, 0.325, 0.35]) * (neck - 0.17 - hem) / 0.37
        edge = o.get("yoke", 0.125)
        shoulder = neck - np.array([0.170, edge, 0.09, 0.063, 0.043, 0.028, 0.016, 0.006])
        z_rows = np.concatenate([[low, (low + hem) / 2, hem - 0.003, hem + 0.009], body_part, shoulder])
        rows = np.array([ring(z) for z in z_rows])
        along = tube.metres(rows)
        count = len(rows)

        def zone(i, j):
            turn = (j + 0.5) / cols
            turn = min(turn, 1 - turn)
            z = (z_rows[i] + z_rows[min(i + 1, count - 1)]) / 2
            if i < 2:
                return ZONE["rib"]
            if "patch_edge" in o and z > neck - o["patch_edge"] and 0.10 < turn < 0.40:
                return ZONE["panel"]
            if "yoke" in o and (z > neck - o["yoke"] or 0.225 < turn < 0.275):
                return ZONE["panel"]
            return ZONE["main"]

        cloth.lay(mesh, rows, cols, zone, uv_rows("trunk", phis, along, length))
        # Under the cloth's own rows, or it comes through where the hem bends over a thigh.
        cloth.band(mesh, ((0, 0), (0, -0.010), (rows[1], -0.011), (rows[2], -0.013)), phis, ZONE["inside"], back=True)
        # The trunk's own faces: its points are the first of the mesh.
        self.trunk = np.array([
            face
            for i in range(count - 1)
            for a, b in ((i * cols + j, i * cols + (j + 1) % cols) for j in range(cols))
            for face in ((a, b, b + cols), (a, b + cols, a + cols))
        ])
        self.collar(tube, o["collar"])

        if o.get("zip"):
            for turns, offs, colour in (
                ((-0.0235, -0.0235, -0.0215, 0, 0.0215, 0.0235, 0.0235), (-0.004, 0.001, 0.0034, 0.0036, 0.0034, 0.001, -0.004), "trim"),
                ((-0.0014, -0.0014, 0.0014, 0.0014), (0.003, 0.0056, 0.0056, 0.003), "accent"),
            ):
                row, col = np.meshgrid(rows[1:], np.array(turns), indexing="ij")
                cloth.sew(mesh, row, col, np.array(offs), ZONE[colour])
        if o.get("pockets"):
            for sign in (1, -1):
                middle = sign * 0.14
                cloth.patch(mesh, (ring(hem + 0.030), ring(hem + 0.125)), (middle - 0.040, middle + 0.040), 0.007, ZONE["trim"], 2, 3, picture=pocket)
                cloth.patch(mesh, (ring(hem + 0.104), ring(hem + 0.134)), (middle - 0.044, middle + 0.044), 0.011, ZONE["panel"], 1, 3, corner=0.009, picture=pocket)
        if o.get("butt_pad"):
            cloth.patch(mesh, (ring(neck - 0.172), ring(neck - 0.062)), (-0.155, -0.098), 0.005, ZONE["trim"], 3, 2, corner=0.018, picture=quilt)
        if o.get("back_plate"):
            self.back_plate(cloth, ring, hem, neck)
        self.weights.append(mesh.weights(body, drop=("Head", "ForeArm", "Hand")))

        fine = cloth.fine_folds(along, phis)
        hem_end = along[2]
        yoke_at = along[list(z_rows).index(neck - o["yoke"])] if "yoke" in o else None

        def height(s, p):
            ribbed = 1 - ease(s, hem_end - 0.004, hem_end)
            h = fine(s, p) + ribbed * 0.0012 * np.abs(np.sin(p * 2 * np.pi * 95)) ** 0.7
            turn = np.abs(((p + 0.5) % 1) - 0.5)
            if yoke_at is not None:
                for line in (s - yoke_at, (turn - 0.225) * girth, (turn - 0.275) * girth):
                    h = h + (1 - ribbed) * sewn_seam(line, s + p * girth)
            if o.get("knit"):
                h = h + (1 - ribbed) * 0.0004 * np.abs(np.sin(p * 2 * np.pi * 85)) * (1 + 0.25 * np.sin(s * 900))
            return h

        self.picture.paint("trunk", height, girth, length)
        for side, sign in SIDES:
            self.sleeve(side, sign, neck - o["patch_edge"] if "patch_edge" in o else None)

    @staticmethod
    def hang(rings, first, last, share):
        """Cloth hangs straight between two rings; where the body goes in, it follows only part of the way."""
        radii = np.array(rings.radii)
        for i in range(first, last):
            k = (i - first) / (last - first)
            straight = radii[first] * (1 - k) + radii[last] * k
            rings.radii[i] = radii[i] + np.maximum(straight - radii[i], 0) * share

    def sew_on(self, ring):
        """Lays a ring just inside the trunk, and one deeper in. They get the weights of the very place they lie
        on, so the seam cannot open however the arm is held."""
        trunk = np.array(self.clothes.points[: self.trunk.max() + 1])
        weights, tree = self.weights[0], tree_of(trunk, self.trunk)
        places, deeper, sewn = [], [], []
        for point in ring:
            hit, normal, index, _ = tree.find_nearest(Vector(point))
            hit, normal, corners = np.array(hit), np.array(normal), self.trunk[index]
            shares = np.linalg.lstsq(np.vstack([trunk[corners].T, np.ones(3)]), np.append(hit, 1), rcond=None)[0]
            outwards = normal @ (hit - np.array([0, 0.03, hit[2]])) > 0
            inwards = -normal if outwards else normal
            places.append(hit + inwards * 0.003)
            deeper.append(hit + inwards * 0.016)
            sewn.append(np.maximum(shares, 0) @ weights[corners])
        return np.array(places), np.array(deeper), np.array(sewn)

    def close_shoulders(self, tube):
        """The trunk ends where the sleeve starts, and lies no higher than the sleeve there. Otherwise its edge
        stands off over the shoulder like a small wing, most of all with the arm up."""
        for side, _ in SIDES:
            shoulder, down = self.arm(side)[:2]
            out = self.arm_frame(side)[0]
            from_joint = tube.grid - shoulder
            along = from_joint @ down
            over = ease(from_joint @ out, -0.02, 0.03)  # not the flank under the arm
            soft = 0.012
            ends = along - soft * np.log1p(np.exp((along - 0.008) / soft))
            tube.grid += down * ((ends - along) * over)[..., None]
            under = 0.008 * ease(along, -0.08, -0.01) + 0.010 * ease(along, -0.025, 0.008)
            tube.grid -= out * (over * under)[..., None]
        tube.refresh()

    def arm(self, side):
        """Shoulder, direction and length of the upper arm."""
        shoulder, elbow = self.body.joints[side + "Arm"], self.body.joints[side + "ForeArm"]
        length = float(np.linalg.norm(elbow - shoulder))
        return shoulder, (elbow - shoulder) / length, length

    def arm_frame(self, side):
        """Across the arm: away from the body, and ahead."""
        _, down, _ = self.arm(side)
        ahead = AHEAD - down * (AHEAD @ down)
        ahead /= np.linalg.norm(ahead)
        out = np.cross(ahead, down)
        return (-out if out[2] < 0 else out), ahead

    def collar(self, trunk, kind):
        body, mesh = self.body, self.clothes
        skin = body.faces_where(body.share("Head") < 0.9)
        base, ahead = trunk.centres[-1], trunk.fronts[-1]
        normal = np.cross(ahead, X)
        normal = normal if normal[2] > 0 else -normal
        roll = kind == "roll"
        rings = Rings()
        for h in np.linspace(-0.012, 0.046 if roll else 0.034, 8):
            origin = base + normal * h
            cut = body.cut(skin, origin, normal)
            flat = np.stack([cut @ X, (cut - origin) @ ahead], 1)
            flat = flat[np.hypot(flat[:, 0], flat[:, 1]) < 0.13]
            middle = np.array([0, (flat[:, 1].max() + flat[:, 1].min()) / 2])
            rings.add(origin + ahead * middle[1], X, ahead, outline(flat - middle, 0.010 + 0.10 * max(h, 0)))
        cloth = Cloth(rings.tube(smooth=0.8))
        cols = 28
        # The last ring goes in to the neck, or one looks past it into the empty top.
        if roll:
            profile = ((0, 0.004), (1.2, 0.010), (1.6, 0.0145), (2.6, 0.0165), (4.5, 0.0155), (6.2, 0.0125), (6.9, 0.007), (7, 0.001), (6.6, -0.0025), (1.5, -0.004), (0.3, -0.016))
        else:
            profile = ((0, 0.006), (2.5, 0.0015), (5, 0), (6.6, 0), (7, -0.0025), (6.4, -0.005), (1.5, -0.006), (0.3, -0.016))
        outside = ZONE["rib" if roll else "trim"]
        cloth.band(mesh, profile, np.arange(cols) / cols, lambda i, j: ZONE["inside"] if i >= len(profile) - 3 else outside)

    def back_plate(self, cloth, ring, hem, neck):
        """Three soft pads, held by two straps that run round into the side seams, and a bright bar above."""
        mesh, tube = self.clothes, cloth.tube
        edges = np.linspace(hem + 0.052, neck - 0.148, 4)
        for k in range(3):
            u = ring(edges[k] + 0.0075), ring(edges[k + 1] - 0.0075)
            low, high = (0.120 / tube.girth(at) for at in u)
            cloth.patch(
                mesh, u, (0.5 - high, 0.5 + high), 0.0065, ZONE["tone"], 2, 5,
                corner=0.018, dome=0.0035, taper=low / high, picture=pocket,
            )
        # The straps end in the seam of the side strip.
        phis = np.concatenate([[0.272], np.linspace(0.276, 0.724, 13), [0.728]])
        for z in edges[1:-1]:
            u = ring(z)
            half = float(tube.ring_at(tube.metres(u) + 0.0075)) - u
            rows, cols = np.meshgrid((u - half, u - half * 0.8, u + half * 0.8, u + half), phis, indexing="ij")
            off = np.repeat([[-0.003], [0.0055], [0.0055], [-0.003]], len(phis), 1)
            off[:, [0, -1]] = -0.004
            cloth.sew(mesh, rows, cols, off, ZONE["trim"])
        cloth.patch(mesh, (ring(neck - 0.121), ring(neck - 0.092)), (0.5 - 0.105, 0.5 + 0.105), 0.0045, ZONE["accent"], 1, 6, corner=0.010)

    def sleeve(self, side, sign, patch_edge):
        """patch_edge: height at which the shoulder patch of the trunk ends."""
        o, body, mesh = self.spec["sleeve"], self.body, self.clothes
        tight, cuff = o["tight"], o["cuff"]
        shoulder, down, upper = self.arm(side)
        out, ahead = self.arm_frame(side)
        skin = body.faces_where(body.share(side + "Arm", side + "Fore", side + "Hand") > 0.45)
        end = upper - SLEEVE_END[self.name]

        steps = np.linspace(-0.038, end, 36)
        first = 0.034  # nearer to the shoulder the arm cannot be told from the trunk
        rings = Rings()
        for x in steps:
            origin = shoulder + down * max(x, first)
            cut = body.cut(skin, origin, down)
            cut = cut[np.linalg.norm(cut - origin, axis=1) < 0.13]
            flat = np.stack([(cut - origin) @ out, (cut - origin) @ ahead], 1)
            middle = (flat.max(0) + flat.min(0)) / 2
            left = end - x
            if tight:
                pad = 0.006 + 0.002 * float(ease(x, 0, 0.10))
            else:
                pad = 0.006 + 0.006 * float(ease(x, 0, 0.10)) + 0.005 * math.exp(-(((left - 0.058) / 0.028) ** 2))
                pad -= 0.008 * float(1 - ease(left, 0.020, 0.040))
            pad = max(pad, LEAST_PAD) + 0.004 * float(1 - ease(x, 0.04, 0.09))  # over the trunk's edge
            rings.add(origin + out * middle[0] + ahead * middle[1], out, ahead, outline(flat - middle, pad))
        whole = int(np.searchsorted(steps, first))
        for i in range(whole):  # a round cap over the shoulder
            back = steps[whole] - steps[i]
            rings.centres[i] = rings.centres[whole] - down * back
            rings.radii[i] = rings.radii[whole] * math.sqrt(max(1 - (back / 0.075) ** 2, 0.04))
        tube = rings.tube(smooth=1.0)
        girth, length = 0.38, tube.length

        rng = np.random.default_rng(3)
        creases = []
        for _ in range(4 if tight else 9):
            creases.append((rng.uniform(0.06, upper - 0.06), rng.uniform(0, 1), rng.uniform(-0.7, 0.7), rng.uniform(0.010, 0.013), rng.uniform(0.05, 0.08), rng.uniform(0.002, 0.0045)))
        if not tight:
            for back in (0.050, 0.068, 0.088, 0.108):
                for turn in (0.05, 0.40, 0.72):
                    creases.append((length - back, turn + rng.uniform(-0.1, 0.1), rng.uniform(-0.3, 0.3), 0.010, 0.07, 0.0052))
        cloth = Cloth(tube, creases, girth, lambda s: ease(s, 0.02, 0.05) * (1 - ease(s, length - cuff - 0.008, length - cuff)))

        cols = 18
        phis = np.arange(cols) / cols
        lines = np.concatenate([[0.022, 0.036, 0.060], np.linspace(0.09, end - cuff - 0.012, 6), [end - cuff - 0.002, end - cuff + 0.004, end - cuff / 2, end]])
        x_rows = np.repeat(lines[:, None], cols, 1)
        patch_rows = 3
        if patch_edge is not None:
            # The patch ends where the one on the trunk ends once the arm hangs. The arm turns on its way down,
            # so the side that is up here faces ahead then: a shorter patch on that side makes it end level.
            hang = math.radians(-14)
            turned = tube.at(np.full(cols, float(whole)), phis) - tube.centres[whole]
            level = (shoulder[2] - patch_edge) / math.cos(hang) + turned @ out * math.tan(hang)
            for i in range(1, patch_rows + 1):
                x_rows[i] = lines[0] + (level - lines[0]) * i / patch_rows
            last = len(lines) - 5  # the rows below share what is left
            for i in range(patch_rows + 1, last + 1):
                k = (i - patch_rows) / (last - patch_rows)
                x_rows[i] = level * (1 - k) + lines[last] * k
        rows = np.interp(x_rows, steps, tube.rings)
        along = tube.metres(rows)
        points = cloth.at(rows, np.broadcast_to(phis, rows.shape))
        points[0], deeper, sewn = self.sew_on(points[0])
        near = body.weights_at(points[1], drop=("Head", "ForeArm", "Hand"))
        count = len(lines)

        def zone(i, j):
            if i >= count - 3:
                return ZONE["rib"]
            return ZONE["panel" if tight or (patch_edge is not None and i < patch_rows) else "main"]

        base = len(mesh.points)
        mesh.grid(points, zone, uv_rows("sleeve", phis, along, length), closed=True, flip=tube.inside_out)
        # A strip tucked into the trunk: the sleeve's edge is straight from point to point, the trunk is not.
        tuck = len(mesh.points) - base
        mesh.grid(np.array([deeper, points[0]]), ZONE["panel"], closed=True, flip=tube.inside_out)
        cloth.band(mesh, ((rows[-1, 0], 0), (rows[-1, 0], -0.002), (rows[-2, 0], -0.004)), phis, ZONE["inside"])
        if tight:
            piping = np.interp(end - cuff + np.array([-0.004, -0.003, 0.001, 0.002]), steps, tube.rings)
            cloth.band(mesh, list(zip(piping, (-0.001, 0.0025, 0.0025, -0.001))), phis, ZONE["accent"])
        weights = mesh.weights(body, base, only=("Shoulder", side + "Arm", side + "ForeArm", "Spine2"))
        weights[:cols] = sewn
        weights[tuck : tuck + 2 * cols] = np.vstack([sewn, sewn])
        weights[cols : 2 * cols] = 0.5 * near + 0.5 * weights[cols : 2 * cols]
        self.weights.append(weights)
        if sign > 0:
            fine = cloth.fine_folds(along.mean(1), phis)

            def height(s, p):
                ribs = ease(s, length - cuff, length - cuff + 0.004) * 0.0011 * np.abs(np.sin(p * 2 * np.pi * 34)) ** 0.7
                return fine(s, p) + ribs + (0 if tight else 0.0004 * np.abs(np.sin(p * 2 * np.pi * 32)))

            self.picture.paint("sleeve", height, girth, length)

    # -- legs --

    def seat(self):
        """The body's own shorts, a little further out: the one place a tube cannot do."""
        body, mesh, skin = self.body, self.clothes, self.body.obj.data
        shorts = [slot.material.name for slot in body.obj.material_slots].index("cloth_base_bottom")
        low = body.joints["LeftUpLeg"][2] - 0.115 * body.scale - 0.035
        faces = [f for f in skin.polygons if f.material_index == shorts and any(skin.vertices[v].co.z > low for v in f.vertices)]
        used = sorted({v for face in faces for v in face.vertices})
        place = {v: i for i, v in enumerate(used)}
        base = mesh.add_points([skin.vertices[v].co + skin.vertices[v].normal * 0.0045 for v in used])
        for face in faces:
            mesh.face([base + place[v] for v in face.vertices], ZONE["panel"])
        self.weights.append(body.weights[used])

    def leg(self, side, sign):
        o, body, mesh = self.spec["legs"], self.body, self.clothes
        scale, tucked, turn_up = body.scale, o.get("tucked"), o.get("turn_up", 0.0)
        skin = body.faces_where(body.share(side + "UpLeg", side + "Leg", side + "Foot") > 0.5)
        hip, knee, ankle = (body.joints[side + bone] for bone in ("UpLeg", "Leg", "Foot"))
        end = o["end"] * scale
        boot_top = self.spec["boots"]["top"] * scale
        heights = np.linspace(hip[2] - 0.115 * scale, end, 48)
        rings, close = Rings(), []
        for z in heights:
            axis = hip + (knee - hip) * np.clip((hip[2] - z) / (hip[2] - knee[2]), 0, 1)
            origin = np.array([axis[0], axis[1], z])
            # Not lower than the ankle: a cut through the foot would make a bell.
            cut = body.cut(skin, np.array([axis[0], axis[1], max(z, ankle[2] + 0.055)]), -UP)
            flat = np.stack([(cut[:, 0] - origin[0]) * sign, origin[1] - cut[:, 1]], 1)
            middle = (flat.max(0) + flat.min(0)) / 2
            below_hip, below_knee = hip[2] - z, knee[2] - z
            pad = 0.005 + (o["wide"] - 0.005) * float(ease(below_hip, 0.13, 0.30))
            pad += 0.012 * float(ease(below_knee, 0.02, 0.14)) if tucked else 0.016 * float(ease(below_knee, 0.02, 0.30))
            radius = outline(flat - middle, max(pad, LEAST_PAD))
            # Cloth falls straight below the knee, it does not follow the calf.
            radius = radius + (np.maximum(radius.mean(), 0.066) - radius) * o["straight"] * float(ease(below_knee, 0.05, 0.25))
            close.append(outline(flat - middle, LEAST_PAD))
            rings.add(origin + X * sign * middle[0] + AHEAD * middle[1], X * sign, AHEAD, radius)
        # Nor does it go in at the knee as far as the leg does.
        self.hang(rings, *np.searchsorted(-heights, -(knee[2] + np.array([0.13, -0.13]))), 0.5)
        if tucked:  # drawn in to go into the boot
            for i, into in enumerate(1 - ease(heights, boot_top + 0.002, boot_top + 0.038)):
                rings.radii[i] = rings.radii[i] * (1 - into) + close[i] * into
        tube = rings.tube(smooth=1.0 if tucked else 1.2)
        girth, length = 0.47, tube.length

        def ring(z):
            return float(np.interp(-z, -heights, tube.rings))

        rng = np.random.default_rng(5)
        creases = []
        at_knee = float(tube.metres(ring(knee[2])))
        for d, height in ((-0.075, 0.004), (-0.045, 0.006), (-0.015, 0.007), (0.015, 0.007), (0.045, 0.006), (0.08, 0.004)):
            creases.append((at_knee + d, 0.5 + rng.uniform(-0.06, 0.06), rng.uniform(-0.3, 0.3), 0.012, 0.09, height))
            creases.append((at_knee + d * 1.3, rng.uniform(-0.06, 0.06), rng.uniform(-0.4, 0.4), 0.012, 0.05, height * 0.5))
        lowest = float(tube.metres(ring(boot_top + 0.028))) if tucked else length - 0.075
        for d in range(4):
            for turn in (0.1, 0.43, 0.76):
                creases.append((lowest - d * 0.024, turn + rng.uniform(-0.12, 0.12), rng.uniform(-0.35, 0.35), 0.011, 0.075, (0.0055 if tucked else 0.004) - d * 0.0007))
        for _ in range(8):
            creases.append((rng.uniform(0.04, at_knee - 0.1), rng.uniform(0, 1), math.pi / 2 + rng.uniform(-0.7, 0.7), 0.013, 0.10, 0.004))
        smooth_end = float(tube.metres(ring(boot_top + 0.012))) if tucked else length - max(turn_up, 0.03)
        cloth = Cloth(tube, creases, girth, lambda s: ease(s, 0.02, 0.07) * (1 - ease(s, smooth_end - 0.015, smooth_end)))

        cols = 20
        phis = np.arange(cols) / cols
        thigh = np.linspace(heights[0] - 0.03, knee[2] + 0.10, 6)
        round_knee = knee[2] + np.array([0.07, 0.045, 0.02, -0.005, -0.03, -0.055, -0.085])
        if tucked:
            shin = np.concatenate([np.linspace(knee[2] - 0.12, boot_top + 0.055, 5), boot_top + np.array([0.036, 0.020, 0.004, -0.015])])
        else:
            shin = np.concatenate([np.linspace(knee[2] - 0.12, end + max(turn_up, 0.03) + 0.012, 7), [end + 0.012, end]])
        z_rows = np.concatenate([[heights[0]], thigh, round_knee, shin])
        rows = np.array([ring(z) for z in z_rows])
        along = tube.metres(rows)
        base = len(mesh.points)
        cloth.lay(mesh, rows, cols, ZONE["panel"], uv_rows("leg", phis, along, length))
        last = tube.count - 1
        if turn_up:
            top = end + turn_up
            profile = ((top - 0.002, -0.001), (top, 0.0070), (top - 0.008, 0.0085), (end + 0.006, 0.0060), (end, 0.0035), (end, 0.001), (end + 0.004, -0.004))
            cloth.band(mesh, [(ring(z), off) for z, off in profile], phis, ZONE["tone"])
        if not tucked:  # the inside of a tucked leg is in the boot
            cloth.band(mesh, ((last, 0), (last, -0.004), (last - 5, -0.006)), phis, ZONE["inside"])
        if o.get("knees"):
            cloth.patch(mesh, (ring(knee[2] + 0.078), ring(knee[2] - 0.090)), (-0.125, 0.125), 0.006, ZONE["trim"], 4, 4, corner=0.030, dome=0.003, picture=quilt)
        if o.get("pocket") and side == "Left":
            cloth.patch(mesh, (ring(knee[2] + 0.268), ring(knee[2] + 0.115)), (0.17, 0.35), 0.011, ZONE["panel"], 2, 3, corner=0.016, picture=pocket)
            cloth.patch(mesh, (ring(knee[2] + 0.285), ring(knee[2] + 0.240)), (0.16, 0.36), 0.016, ZONE["trim"], 1, 3, corner=0.012, picture=pocket)
        self.weights.append(mesh.weights(body, base, only=("Hips", side + "UpLeg", side + "Leg")))
        if sign > 0:
            fine = cloth.fine_folds(along, phis)
            self.picture.paint("leg", lambda s, p: fine(s, p) + 0.0009 * groove((((p + 0.25) % 1) - 0.5) * girth, 0.0016), girth, length)

    # -- boots --

    def boot(self, side, sign):
        o, body, mesh = self.spec["boots"], self.body, self.clothes
        skin = body.faces_where((body.share(side + "Foot", side + "Toe", side + "Leg") > 0.5) & (body.points[:, 2] < 0.36))
        foot = body.points[np.unique(skin)]
        ankle, ball = body.joints[side + "Foot"], body.joints[side + "ToeBase"]
        toe, heel = foot[:, 1].min(), foot[foot[:, 2] < 0.05][:, 1].max()
        size = heel - toe
        top = o["top"] * body.scale
        # The rings turn round this point over the instep, from level in the shaft to upright in the foot.
        pivot = np.array([ankle[0], ankle[1] - 0.115, ankle[2] + 0.085])
        rings = Rings()

        def add(origin, normal, front, pad, half=False):
            cut = body.cut(skin, origin, normal)
            cut = cut[(cut - origin) @ front < 0] if half else cut
            flat = np.stack([(cut - origin) @ X * sign, (cut - origin) @ front], 1)
            middle = (flat.max(0) + flat.min(0)) / 2
            rings.add(origin + X * sign * middle[0] + front * middle[1], X * sign, front, outline(flat - middle, pad))

        for z in np.linspace(max(top, pivot[2] + 0.012), pivot[2], 10)[:-1]:
            add(np.array([ankle[0], ankle[1], z]), -UP, AHEAD, 0.009 + 0.003 * float(ease(z, top - 0.05, top)))
        for turn in np.linspace(0, math.pi / 2, 13):
            normal, front = np.array([0, -math.sin(turn), -math.cos(turn)]), np.array([0, -math.cos(turn), math.sin(turn)])
            add(pivot, normal, front, 0.0085, half=True)
        for y in np.linspace(pivot[1], toe + 0.016, 10)[1:]:
            add(np.array([ankle[0], y, 0.03]), AHEAD, UP, 0.0085)
        centre, radius = rings.centres[-1], rings.radii[-1]
        for k in (0.35, 0.62, 0.82, 0.95, 1.0):  # the round toe
            rings.add(centre + np.array([0, -0.036 * k, -0.004 * k]), X * sign, UP, radius * (0.10 + 0.90 * math.sqrt(max(1 - k * k, 0))))
        tube = rings.tube()
        # A toe box over the toes, a flat floor, and the tip turned up.
        grid, sole = tube.grid, 0.026
        toes = ease(-grid[..., 1], -(ball[1] + 0.05), -(ball[1] - 0.02))
        grid[..., 2] = np.where(grid[..., 2] > 0.03, grid[..., 2] + 0.020 * toes * ease(grid[..., 2], 0.024, 0.045), grid[..., 2])
        tube.smooth(1.1)
        spring = 0.011 * ease(0.22 - (tube.grid[..., 1] - toe) / size, 0, 0.26)
        tube.grid[..., 2] = np.maximum(tube.grid[..., 2], sole - 0.006 + 0.6 * spring)
        tube.refresh()
        girth, length, instep = 0.29, tube.length, tube.along[14]
        creases = [
            (instep + d, turn, lean, width, long, height)
            for d, ahead, angle, width, long, height in ((-0.045, 0.24, 0.25, 0.010, 0.05, 0.003), (-0.015, 0.22, 0.30, 0.010, 0.055, 0.0034), (0.016, 0.20, 0.35, 0.009, 0.045, 0.0028))
            for turn, lean in ((ahead, angle), (1 - ahead, -angle))
        ]
        cloth = Cloth(tube, creases, girth)

        cols = 22
        phis = np.arange(cols) / cols
        rows = np.array([0, 3, 6, 9, 11, 13, 15, 17, 19, 21, 23, 25, 27, 29, 31, 33, 34, 35.0])
        along = tube.metres(rows)
        laced = o["laces"]

        def zone(i, j):
            u = (rows[i] + rows[min(i + 1, len(rows) - 1)]) / 2
            turn = (j + 0.5) / cols
            turn = min(turn, 1 - turn)
            tongue = laced and turn < 0.075 and 2 < u < 28
            elastic = not laced and 0.17 < turn < 0.30 and u < 14
            return ZONE["panel" if tongue or elastic else "trim"]

        base = len(mesh.points)
        cloth.lay(mesh, rows, cols, zone, uv_rows("boot", phis, along, length))
        if laced:  # a padded collar, wide enough for the trouser leg that goes into it
            cloth.band(mesh, ((3, -0.007), (0, -0.004), (0, 0.0030), (0.7, 0.0055), (1.9, 0.0045), (2.4, -0.001)), phis, ZONE["trim"])
            self.laces(cloth, sign)
        else:
            cloth.band(mesh, ((3, -0.007), (0, -0.004), (0, 0)), phis, ZONE["inside"])
        self.sole(tube, sign, toe, size, sole)
        self.weights.append(mesh.weights(body, base, only=(side + "Leg", side + "Foot", side + "Toe")))
        if sign > 0:
            fine = cloth.fine_folds(along, phis)

            def height(s, p):
                front = np.minimum(p, 1 - p)
                h = fine(s, p) + 0.0007 * groove(s - along[1], 0.0016)
                if laced:
                    h = h + 0.0008 * groove((front - 0.075) * girth, 0.0014)
                    # A cap over the toes and a cup round the heel.
                    h = h + 0.0010 * groove(s - tube.metres(27.5), 0.0016) * (front < 0.40)
                    return h + 0.0009 * groove((front - 0.36) * girth, 0.0016) * (np.abs(s - tube.metres(17)) < 0.05)
                return h + 0.0012 * np.abs(np.sin(s * 900)) * (np.abs(front - 0.235) < 0.06) * (s < instep)

            self.picture.paint("boot", height, girth, length)

    def laces(self, cloth, sign):
        holes = np.linspace(4.2, 24.0, 6)
        step = holes[1] - holes[0]
        turns = np.linspace(-0.085, 0.085, 4)
        across = turns / 0.17 + 0.5
        for k, hole in enumerate(holes):
            last = k == len(holes) - 1
            for rise in (np.zeros(4),) if last else (across * step, (1 - across) * step):
                points, hold = cloth.on_sheet(hole + rise, turns, 0.0026)
                normals = points - cloth.on_sheet(hole + rise, turns)[0]
                normals /= np.linalg.norm(normals, axis=1, keepdims=True)
                self.clothes.strap(points[::sign], normals[::sign], 0.0070, 0.0028, ZONE["accent"], tuple(part[::sign] for part in hold))

    def sole(self, tube, sign, toe, size, thick):
        """A flat sole round the outline of the boot, inside the height of the foot."""
        mesh = self.clothes
        floor = tube.grid.reshape(-1, 3)
        floor = floor[floor[:, 2] < 0.045]
        middle = (floor[:, :2].min(0) + floor[:, :2].max(0)) / 2
        radius = outline(np.stack([(floor[:, 0] - middle[0]) * sign, middle[1] - floor[:, 1]], 1), 0.0035, 1.0)
        line = np.stack([middle[0] + sign * radius * np.sin(TURN), middle[1] - radius * np.cos(TURN)], 1)
        closed = np.vstack([line, line[:1]])
        way = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(closed, axis=0), axis=1))])
        at = np.linspace(0, way[-1], 29)[:-1]
        line = np.stack([np.interp(at, way, closed[:, 0]), np.interp(at, way, closed[:, 1])], 1)
        back = (line[:, 1] - toe) / size  # 0 at the toe, 1 at the heel
        inner = (line[:, 0] - middle[0]) * sign < 0
        line[:, 0] += sign * np.where(inner, 1, -0.45) * 0.0085 * np.exp(-(((back - 0.55) / 0.16) ** 2))  # the waist
        edge = np.roll(line, -1, 0) - np.roll(line, 1, 0)
        out = np.stack([-edge[:, 1], edge[:, 0]], 1) * sign
        out /= np.linalg.norm(out, axis=1, keepdims=True)
        out = -out if ((line - middle) * out).sum(1).mean() < 0 else out
        arch = 0.0075 * ease(back, 0.36, 0.46) * (1 - ease(back, 0.665, 0.685))
        spring = 0.011 * ease(0.22 - back, 0, 0.26)

        def ring(wider, z, arched=0.0, sprung=1.0):
            return np.column_stack([line + out * wider, z + arched * arch + sprung * spring])

        rows = np.stack([ring(-0.004, 0.0008, 1), ring(0, 0.004, 0.9), ring(0.0012, 0.012, 0.3, 0.9), ring(0, thick, 0, 0.6), ring(-0.010, thick + 0.002, 0, 0.5)])
        mesh.grid(rows, lambda i, j: ZONE["trim" if i == 0 else "sole"], closed=True, flip=sign < 0)
        mesh.fan(rows[0], np.array([[middle[0], middle[1], 0.003]]), ZONE["trim"], flip=sign > 0)

    # -- hats: they follow the head bone alone --

    def skull(self, depths, pad):
        """Rings round the skull, `depths` under its highest point; pad(depth) metres of cloth."""
        body = self.body
        skin = body.faces_where(body.share("Head") > 0.6)
        crown = float(body.points[:, 2].max())
        up = np.array([0, 0.14, 1.0]) / math.hypot(0.14, 1)
        ahead = np.array([0, -1.0, 0.14]) / math.hypot(0.14, 1)
        rings = Rings()
        for depth in depths:
            cut_at = min(depth, -0.006)
            origin = np.array([0, body.joints["Head"][1], crown + cut_at])
            cut = body.cut(skin, origin, up)
            flat = np.stack([cut @ X, (cut - origin) @ ahead], 1)
            flat = np.vstack([flat, flat * [-1, 1]])
            middle = np.array([0, (flat[:, 1].max() + flat[:, 1].min()) / 2])
            rings.add(origin + ahead * middle[1] + up * (depth - cut_at), X, ahead, outline(flat - middle, pad(depth), 5))
        return Cloth(rings.tube()), crown

    def crown_cap(self, grid, tip, zone):
        """Closes a hat over its last ring."""
        between = grid[-1] * 0.5 + tip * 0.5 + [0, 0, 0.0045]
        self.hat.grid(np.stack([grid[-1], between]), zone, closed=True)
        self.hat.fan(between, tip[None], zone)

    def knitted_cap(self):
        depths = (-0.092, -0.080, -0.064, -0.048, -0.034, -0.022, -0.012, -0.004)
        cloth, crown = self.skull(depths, lambda d: 0.007 + 0.007 * float(ease(d, -0.08, -0.02)))
        tube, cols = cloth.tube, 26
        phis = np.arange(cols) / cols
        row, col = np.meshgrid(tube.rings.astype(float), phis, indexing="ij")
        grid = cloth.at(row, col)
        self.hat.grid(grid, ZONE["rib"], uv_rows("hat", phis, tube.along, tube.length), closed=True)
        self.crown_cap(grid, np.array([tube.centres[-1][0], tube.centres[-1][1], crown + 0.018]), ZONE["rib"])
        edge = ((0, -0.004), (0, 0.004), (0.3, 0.0085), (1.6, 0.010), (2.35, 0.0085), (2.5, 0.004), (2.45, -0.001))
        cloth.band(self.hat, edge, phis, ZONE["rib"])
        length = tube.length
        self.picture.paint("hat", lambda s, p: 0.0016 * np.abs(np.sin(p * 2 * np.pi * 34)) ** 0.7 * (s < length * 0.97), 0.60, length)

    def cap(self):
        """Six panels with a button, a peak, and behind an opening with a strap."""
        mesh = self.hat
        depths = (-0.090, -0.080, -0.064, -0.048, -0.032, -0.018, -0.007)
        cloth, crown = self.skull(depths, lambda d: 0.007 + 0.003 * float(ease(d, -0.09, -0.03)))
        tube, length = cloth.tube, cloth.tube.length
        half, rise = 0.058, 0.040  # of the opening: turns to each side, metres
        behind = 0.5 + half * np.array([-1.0, -0.94, -0.80, -0.55, -0.28, 0, 0.28, 0.55, 0.80, 0.94, 1.0])
        sides = np.linspace(0, 0.5 - half, 11)[:-1]
        phis = np.concatenate([sides, behind, 1 - sides[:0:-1]])
        cols = len(phis)
        opening = rise * np.sqrt(np.maximum(1 - ((phis - 0.5) / half) ** 2, 0))
        steps = np.concatenate([[0, 0.005], tube.along[2:]])
        along = opening[None] + steps[:, None] * (1 - opening[None] / length)
        rows = tube.ring_at(along)
        turns = np.broadcast_to(phis, rows.shape)
        # The two front panels stand up a little before they turn over; each panel bulges between its seams.
        ahead = np.exp(-((((phis + 0.5) % 1 - 0.5) / 0.13) ** 2))
        off = 0.005 * ahead[None] * np.exp(-(((steps[:, None] / length) - 0.62) / 0.25) ** 2)
        off = off + 0.0016 * np.abs(np.sin(phis * 6 * np.pi))[None] * ease(steps[:, None], 0, 0.02)
        grid = cloth.at(rows, turns, off)

        def zone(i, j):
            return ZONE["trim" if i == 0 and abs((phis[j] + phis[(j + 1) % cols]) / 2 - 0.5) < half else "main"]

        mesh.grid(grid, zone, uv_rows("hat", phis, along, length), closed=True)
        inner = cloth.at(rows[0], phis, -0.0055)
        mesh.grid(np.stack([grid[0], inner]), ZONE["inside"], closed=True, flip=True)
        tip = np.array([tube.centres[-1][0], tube.centres[-1][1], crown + 0.0085])
        self.crown_cap(grid, tip, ZONE["main"])
        button = np.arange(10) / 10 * 2 * np.pi
        rings = np.stack([tip + np.stack([np.sin(button) * r, -np.cos(button) * r, np.full(10, h)], 1) for r, h in ((0.0085, -0.002), (0.0080, 0.0022), (0.0045, 0.0040))])
        mesh.grid(rings, ZONE["trim"], closed=True)
        mesh.fan(rings[-1], (tip + [0, 0, 0.0045])[None], ZONE["trim"])

        strap = np.linspace(0.5 - half * 1.18, 0.5 + half * 1.18, 9)
        low, high = tube.ring_at(0.0015), tube.ring_at(0.0165)
        cloth.band(mesh, ((low, -0.002), (low, 0.0030), (high, 0.0030), (high, -0.002), (low, -0.002)), strap, ZONE["trim"], closed=False)
        buckle = np.linspace(0.5 + half * 0.30, 0.5 + half * 0.52, 2)
        low, high = tube.ring_at(0.0002), tube.ring_at(0.0178)
        cloth.band(mesh, ((low, 0.001), (low, 0.0048), (high, 0.0048), (high, 0.001)), buckle, ZONE["accent"], closed=False)
        self.peak(cloth)

        def height(s, p):
            seam = (((p * 6 + 0.5) % 1) - 0.5) / 6 * 0.60
            taper = 1 - 0.75 * ease(s, length * 0.35, length)  # the panels run together at the button
            line = seam * taper
            h = 0.0016 * groove(line, 0.0022) + 0.0005 * groove(np.abs(line) - 0.0075, 0.0011)
            h = h + 0.0007 * groove(s - 0.012, 0.0012) + 0.0004 * groove(s - 0.006, 0.0012)
            eyelet = np.hypot((((p * 6) % 1) - 0.5) / 6 * 0.60 * taper, s - length * 0.62)
            return h + 0.0008 * np.exp(-(((eyelet - 0.0040) / 0.0014) ** 2)) - 0.0016 * np.exp(-((eyelet / 0.0022) ** 2))

        self.picture.paint("hat", height, 0.60, length)

    def peak(self, cloth):
        """Short, and bent over the forehead like one that has been worn."""
        turns = np.linspace(-0.155, 0.155, 11)
        root = cloth.at(np.full(11, 0.3), turns % 1, -0.001)
        side = turns / 0.155
        reach = np.maximum(1 - (turns / 0.163) ** 2, 0) ** 0.42
        tip = root + np.outer(reach, [0, -0.064, -0.012]) - np.outer(side**2, [0, 0, 0.006])
        middle = root * 0.5 + tip * 0.5 + np.outer(reach, [0, 0, 0.006])
        upper = np.stack([root, middle, tip])
        self.hat.grid(upper, ZONE["trim"], flip=True)
        self.hat.grid(np.stack([tip, tip - [0, 0, 0.0035], middle - [0, 0, 0.0035], root - [0, 0, 0.0035]]), ZONE["inside"], flip=True)

    def ear_defenders(self):
        body, mesh = self.body, self.hat
        head = body.points[body.share("Head") > 0.9]
        crown = float(body.points[:, 2].max())
        q = np.arange(16) / 16 * 2 * np.pi
        ends = []
        for sign in (1, -1):
            ear = head[np.argmax(head[:, 0] * sign)]  # the ears stand out furthest
            centre = ear + np.array([-0.012 * sign, -0.002, -0.004])
            profile = ((-0.004, 0.80), (0.004, 1.0), (0.018, 1.0), (0.026, 0.86), (0.029, 0.55))
            rings = np.stack([centre + np.stack([np.full(16, sign * x), np.sin(q) * 0.034 * r, np.cos(q) * 0.043 * r], 1) for x, r in profile])
            mesh.grid(rings, lambda i, j: ZONE["trim" if i < 1 else "main"], closed=True, flip=sign > 0)
            mesh.fan(rings[-1], (centre + [sign * 0.031, 0, 0])[None], ZONE["accent"], flip=sign > 0)
            ends.append(centre + np.array([sign * 0.016, 0, 0.040]))
        turn = np.linspace(0, math.pi, 17)
        middle = (ends[0] + ends[1]) / 2
        wide, high = abs(ends[0][0] - ends[1][0]) / 2, crown + 0.017 - middle[2]
        points = np.stack([
            middle[0] + wide * np.sign(np.cos(turn)) * np.abs(np.cos(turn)) ** 0.72,
            middle[1] + 0.010 * np.sin(turn),
            middle[2] + high * np.sin(turn) ** 0.80,
        ], 1)
        normals = points - middle - [0, 0, high * 0.2]
        normals /= np.linalg.norm(normals, axis=1, keepdims=True)
        mesh.strap(points, normals, 0.017, 0.005, ZONE["trim"])
        mesh.strap(points[::-1] - normals[::-1] * 0.001, -normals[::-1], 0.017, 0.001, ZONE["trim"])

    # -- out --

    def objects(self):
        material = bpy.data.materials.new("outfit")
        material.use_nodes = True
        nodes = material.node_tree
        colour = nodes.nodes.new("ShaderNodeVertexColor")
        colour.layer_name = "Color"
        nodes.links.new(colour.outputs[0], nodes.nodes["Principled BSDF"].inputs["Base Color"])
        head = np.zeros((len(self.hat.points), len(self.body.bones)))
        head[:, self.body.bones.index("Head")] = 1
        return [
            self.build("clothes", self.clothes, np.vstack(self.weights), material),
            self.build("hat", self.hat, head, material),
        ]

    def build(self, name, piece, weights, material):
        body = self.body
        mesh = bpy.data.meshes.new(name)
        mesh.from_pydata(piece.points, [], piece.faces)
        mesh.update()
        uv = mesh.uv_layers.new(name="UVMap")
        uv.data.foreach_set("uv", np.array([c for corners in piece.uv for c in corners], np.float32).ravel())
        colour = mesh.color_attributes.new("Color", "FLOAT_COLOR", "CORNER")
        zones = np.concatenate([[zone] * len(face) for zone, face in zip(piece.zones, piece.faces)])
        rgba = np.zeros((len(zones), 4), np.float32)
        rgba[:, 0], rgba[:, 3] = zones / 8, 1
        colour.data.foreach_set("color", rgba.ravel())
        mesh.materials.append(material)
        obj = bpy.data.objects.new(name, mesh)
        body.obj.users_collection[0].objects.link(obj)
        weights = strongest(weights)
        for index, bone in enumerate(body.bones):
            points = np.nonzero(weights[:, index] > 1e-4)[0]
            if len(points):
                group = obj.vertex_groups.new(name=bone)
                for point in points:
                    group.add([int(point)], float(weights[point, index]), "REPLACE")
        obj.parent = body.rig
        obj.modifiers.new("Armature", "ARMATURE").object = body.rig
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(62), keep_sharp_edges=True)
        mesh.calc_loop_triangles()
        off = np.array([body.tree.find_nearest(v.co)[3] for v in mesh.vertices]) * 1000
        log("outfit", f"{name}: {len(mesh.loop_triangles)} triangles; off the body mean {off.mean():.0f} mm, most {off.max():.0f}")
        return obj


def pack_zones(path):
    """Blender writes the zone as three floats a point; one byte is enough."""
    with open(path, "rb") as file:
        data = file.read()
    size = struct.unpack_from("<I", data, 12)[0]
    head, body = json.loads(data[20 : 20 + size]), data[28 + size :]
    colours = {p["attributes"]["COLOR_0"] for mesh in head["meshes"] for p in mesh["primitives"]}
    parts = [body[v.get("byteOffset", 0) :][: v["byteLength"]] for v in head["bufferViews"]]
    for index in colours:
        accessor = head["accessors"][index]
        view = head["bufferViews"][accessor["bufferView"]]
        kind, wide = {5126: (np.float32, 1), 5123: (np.uint16, 65535)}[accessor["componentType"]]
        values = np.frombuffer(parts[accessor["bufferView"]], kind).reshape(accessor["count"], -1)[:, 0] / wide
        packed = np.zeros((accessor["count"], 4), np.uint8)
        packed[:, 0], packed[:, 3] = np.round(np.round(values * 8) * 255 / 8), 255
        parts[accessor["bufferView"]] = packed.tobytes()
        accessor.update(componentType=5121, type="VEC4", normalized=True)
        view.pop("byteStride", None)
    out = b""
    for view, part in zip(head["bufferViews"], parts):
        view["byteOffset"], view["byteLength"] = len(out), len(part)
        out += part + b"\0" * (-len(part) % 4)
    head["buffers"][0]["byteLength"] = len(out)
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as file:
        file.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(out)))
        file.write(struct.pack("<II", len(text), 0x4E4F534A) + text)
        file.write(struct.pack("<II", len(out), 0x004E4942) + out)


def export(outfit, path):
    made = outfit.objects()
    rig = outfit.body.rig
    bpy.ops.object.select_all(action="DESELECT")
    for obj in (*made, rig):
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = rig
    bpy.ops.export_scene.gltf(**gltf_kwargs(path), export_vertex_color="ACTIVE")
    pack_zones(path)


def make(bodies, outfits, out, blends):
    os.makedirs(out, exist_ok=True)
    written = []
    for body in bodies:
        blend, name = BODIES[body]
        for outfit in outfits:
            start = time.time()
            # Opened again for each: what one outfit adds must not change the names in the next file.
            bpy.ops.wm.open_mainfile(filepath=os.path.join(blends, blend), load_ui=False)
            obj = bpy.data.objects[name]
            rig = next(m.object for m in obj.modifiers if m.type == "ARMATURE")
            picture = Picture()
            path = os.path.join(out, f"gt_{body}_outfit_{outfit}.glb")
            export(Outfit(outfit, Body(obj, rig), picture), path)
            written.append(path)
            if body == "m":  # one picture for both: with its own the female looks no different
                written.append(os.path.join(out, f"{outfit}.webp"))
                picture.save(written[-1])
            log("outfit", f"{os.path.basename(path)}: {os.path.getsize(path) / 1024:.0f} KB, {time.time() - start:.1f} s")
    return written


def check(bodies, outfits, blends):
    """True if the files in the repository are what these scripts make."""
    same = True
    with tempfile.TemporaryDirectory() as out:
        for path in make(bodies, outfits, out, blends):
            there = os.path.join(OUT, os.path.basename(path))
            equal = os.path.exists(there) and open(there, "rb").read() == open(path, "rb").read()
            log("outfit", f"{'same' if equal else 'DIFFERENT'}: {os.path.basename(path)}")
            same &= equal
    return same


def main():
    parser = argparse.ArgumentParser(prog="make_outfits.py")
    parser.add_argument("--body", default=",".join(BODIES))
    parser.add_argument("--outfit", default=",".join(OUTFITS))
    parser.add_argument("--out", default=OUT)
    parser.add_argument("--bodies", default=BLENDS)
    parser.add_argument("--check", action="store_true")
    options = parser.parse_args(script_args())
    bodies, outfits = options.body.split(","), options.outfit.split(",")
    if options.check:
        return 0 if check(bodies, outfits, options.bodies) else 1
    make(bodies, outfits, os.path.abspath(options.out), options.bodies)
    return 0


if __name__ == "__main__":
    assert len(ZONES) == 8
    try:
        code = main()
    except Exception:
        import traceback

        traceback.print_exc()
        code = 1
    sys.stdout.flush()
    os._exit(code)
