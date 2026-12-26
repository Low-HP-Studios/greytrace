"""Give a finished, dressed body slimmer arms: even from the shoulder to the wrist.

The bodies come with the arms of a bodybuilder. This step takes the shoulder cap, biceps, triceps and
the thick of the forearm in. It opens the body that build_fab_body.py made, never saves over it, and
writes `<name>_slim.blend` next to it: that file is the body of the game from here on.

  blender --background --factory-startup --python scripts/blender/slim_arms.py
  blender --background --factory-startup --python scripts/blender/slim_arms.py -- --body m --out D:/tmp/slim

Options: --body m,f   --blends DIR   --out DIR (default: the game's own folder).

How: rays go out from the bones of the arm, all round and every centimetre, and measure the skin. Where
they say more than `ARMS` allows, the points of the mesh there move in toward the bone. Cloth moves as
far as the skin under it, so the sleeve keeps its room. Nothing else changes: bones, weights, pictures,
the number and order of the points, and everything from the glove's cuff to the fingertips.

After it, run what is made from the body (README, "Slim arms").
"""

import argparse
import math
import os
import sys

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export_glb  # noqa: E402
import gt_blender as gt  # noqa: E402
from add_base_clothes import PRESETS, SLEEVE_FLARE, ramp  # noqa: E402
from export_body_lods import DEFAULT_TRIS  # noqa: E402
from make_lod1 import make_lod1  # noqa: E402

TAG = "slim_arms"
BLENDS = "D:/claude/greytrace-assets/blender/bodies"
GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets/models/character/base")
# The file of the body as built, its mesh, and its name in the game.
BODIES = {"m": ("gt_m_body", "gt_m_body", "gt_m_body_noedge"), "f": ("gt_f_body_swat", "gt_f_body", "gt_f_body_swat")}

# How far the skin may be from the bone, in centimetres: toward the front, the back, the outside (up in
# the rest pose) and the inside. The first number is the place: 0 shoulder, 1 elbow, 2 wrist.
ARMS = {
    "m": [
        (0.30, 4.2, 4.9, 4.0, 4.6),
        (0.50, 4.1, 4.6, 3.8, 4.4),
        (0.70, 3.9, 4.3, 3.6, 4.2),
        (0.90, 3.7, 4.1, 3.5, 4.0),
        (1.00, 3.4, 4.2, 3.6, 4.0),
        (1.15, 3.1, 4.2, 3.7, 4.3),
        (1.30, 3.3, 4.1, 3.6, 4.2),
        (1.45, 3.1, 3.8, 3.5, 4.0),
        (1.60, 2.8, 3.5, 3.1, 3.6),
        (1.75, 2.7, 3.2, 2.7, 3.0),
    ],
    "f": [
        (0.30, 3.3, 4.6, 3.1, 4.5),
        (0.50, 3.3, 4.4, 2.8, 4.5),
        (0.70, 3.5, 3.9, 2.6, 4.2),
        (0.90, 3.6, 3.3, 2.8, 3.7),
        (1.00, 3.4, 3.1, 3.4, 3.8),
        (1.15, 2.7, 3.3, 3.6, 3.9),
        (1.30, 2.8, 3.4, 3.4, 3.6),
        (1.45, 2.6, 3.4, 3.0, 3.2),
        (1.60, 2.3, 3.2, 2.6, 2.8),
        (1.75, 2.2, 2.8, 2.3, 2.5),
    ],
}
# From here on nothing moves: the hand and the cuff of the glove stay as they are.
HAND_FROM = (1.62, 1.86)
# What is left of the muscles' own relief on the even arm.
RELIEF = 0.35
# Metres before the shoulder joint over which the change runs out into the trunk: over the shoulder, and on
# its front and back. On the inside it is over at the armpit.
INTO_TRUNK, INTO_CHEST = 0.115, 0.045
# Metres the shoulder's cap goes in on top of that, right over the joint.
CAP = {"m": 0.015, "f": 0.012}
# Share of its room the sleeve of the T-shirt gives up: over a slim arm the old one stands off like a bell.
SNUG = 0.3
STEP, TURNS = 0.01, 36
SOFTEN = 5


def ease(x):
    x = np.clip(x, 0, 1)
    return x * x * (3 - 2 * x)


class Arm:
    """The line of the bones from the shoulder to the wrist, and four directions round it."""

    def __init__(self, arm, side):
        at = [np.array(arm.data.bones[side + n].head_local) for n in ("Arm", "ForeArm", "Hand")]
        self.at, self.upper = at, np.linalg.norm(at[1] - at[0])
        self.length = self.upper + np.linalg.norm(at[2] - at[1])
        # Both bones lie on one line within half a degree, so one frame does for the whole arm.
        self.along = (at[2] - at[0]) / np.linalg.norm(at[2] - at[0])
        front = np.array([0.0, -1.0, 0.0])
        self.front = front - self.along * front.dot(self.along)
        self.front /= np.linalg.norm(self.front)
        self.up = np.cross(self.front, self.along) * (1 if side == "Left" else -1)

    def place(self, u):
        """0 shoulder, 1 elbow, 2 wrist for metres from the shoulder."""
        u = np.asarray(u, float)
        return np.where(u < self.upper, u / self.upper, 1 + (u - self.upper) / (self.length - self.upper))

    def centre(self, u):
        t = self.place(u)[..., None]
        a, b, c = self.at
        return np.where(t < 1, a + (b - a) * t, b + (c - b) * (t - 1))

    def split(self, p):
        """Metres from the shoulder, turn round the bone (0 front, 90 degrees up), distance to it."""
        u = (p - self.at[0]) @ self.along
        off = p - self.centre(u)
        x, y = off @ self.front, off @ self.up
        return u, np.arctan2(y, x), np.hypot(x, y)


def measure(mesh, weights, line, p, sleeve_t):
    """The distance of the skin from the bone, by metres from the shoulder and turn. Cloth is taken off."""
    mesh.calc_loop_triangles()
    points = [v.co for v in mesh.vertices]
    faces = [tuple(t.vertices) for t in mesh.loop_triangles if min(weights[i] for i in t.vertices) > 0.35]
    tree = BVHTree.FromPolygons(points, faces)
    us = np.arange(0.25 * line.upper, line.length + 0.02, STEP)
    hem = sleeve_t * line.upper
    table = np.full((len(us), TURNS), np.nan)
    for i, u in enumerate(us):
        if abs(u - hem) < 0.012:
            continue  # the hem's own strip of cloth
        cloth = p["top"] + (p["sleeve_hem"] - p["top"]) * ramp(1 + (u - hem) / SLEEVE_FLARE) if u < hem else 0.0
        c = Vector(line.centre(np.array(u)))
        for j in range(TURNS):
            a = 2 * math.pi * j / TURNS
            d = Vector(line.front * math.cos(a) + line.up * math.sin(a))
            hit = tree.ray_cast(c, d, 0.16)[3]
            if hit is not None:
                table[i, j] = hit - cloth
    for j in range(TURNS):  # rays that found nothing take their neighbours along the arm
        good = ~np.isnan(table[:, j])
        table[:, j] = np.interp(us, us[good], table[good, j])
    soft = table.copy()
    for _ in range(2):
        soft[1:-1] = (soft[:-2] + 2 * soft[1:-1] + soft[2:]) / 4
    return us, soft


def wanted(us, table, line, rows):
    """How far the skin goes in, for every entry of the table."""
    rows = np.array(rows)
    t = line.place(us)
    front, back, up, down = (np.interp(t, rows[:, 0], rows[:, k]) / 100 for k in (1, 2, 3, 4))
    a = 2 * math.pi * np.arange(TURNS) / TURNS
    x = np.abs(np.cos(a)) / np.where(np.cos(a) >= 0, front[:, None], back[:, None])
    y = np.abs(np.sin(a)) / np.where(np.sin(a) >= 0, up[:, None], down[:, None])
    even = 1 / np.hypot(x, y)
    own = table * (even.mean(1) / table.mean(1))[:, None]
    move = table - (even + RELIEF * (own - even))
    hand = ease((HAND_FROM[1] - t) / (HAND_FROM[1] - HAND_FROM[0]))
    return np.clip(move, -0.002, None) * hand[:, None]


def look_up(us, table, u, turn):
    i = np.clip((u - us[0]) / STEP, 0, len(us) - 1.001)
    j = (turn % (2 * math.pi)) / (2 * math.pi) * TURNS
    a, b = i.astype(int), j.astype(int) % TURNS
    v, w, c = i - a, j - np.floor(j), (b + 1) % TURNS
    return (table[a, b] * (1 - v) + table[a + 1, b] * v) * (1 - w) + (table[a, c] * (1 - v) + table[a + 1, c] * v) * w


def shift(obj, rig, side, sex):
    """Metres each point of the mesh moves for one arm."""
    mesh, p = obj.data, PRESETS[sex]
    names = {g.index: g.name for g in obj.vertex_groups}
    on_arm = np.array([sum(g.weight for g in v.groups if names[g.group].startswith((side + "Arm", side + "ForeArm", side + "Hand")))
                       for v in mesh.vertices])
    on_shoulder = np.array([sum(g.weight for g in v.groups if names[g.group].startswith(side)
                                and "Leg" not in names[g.group] and "Foot" not in names[g.group] and "Toe" not in names[g.group])
                            for v in mesh.vertices])
    line = Arm(rig, side)
    us, table = measure(mesh, on_arm, line, p, p["sleeve_t"])
    move = wanted(us, table, line, ARMS[sex])
    points = np.array([v.co[:] for v in mesh.vertices])
    u, turn, far = line.split(points)
    amount = look_up(us, move, np.clip(u, us[0], None), turn)
    # Before the first ring the arm grows out of the trunk: only its cap goes on, and softly.
    over, flank = np.clip(np.sin(turn), 0, 1) ** 2, np.cos(turn) ** 2
    under = np.clip(-np.sin(turn), 0, 1) ** 2
    begin = us[0]
    fade = (over * ease((u + INTO_TRUNK) / (INTO_TRUNK + 0.03))
            + flank * ease((u + INTO_CHEST) / (begin + INTO_CHEST)) * ease(on_arm / 0.6)
            + under * ease((u - 0.6 * begin) / (0.4 * begin)) * ease(on_arm / 0.6))
    amount *= np.where(u < begin, fade, ease(on_arm / 0.5))
    amount += CAP[sex] * over * ease((u + INTO_TRUNK) / INTO_TRUNK) * ease((1.6 * begin - u) / (1.3 * begin))
    cloth = np.zeros(len(points), bool)
    top = [m.name for m in mesh.materials].index("cloth_base_top")
    for f in mesh.polygons:
        if f.material_index == top:
            cloth[list(f.vertices)] = True
    amount += SNUG * p["sleeve_hem"] * cloth * ease(u / begin) * ease(on_arm / 0.8)
    amount *= (on_shoulder > 0.02) & (u < line.length)
    toward = points - line.centre(np.clip(u, 0, line.length))
    # Before the joint the way in goes straight to the bone's line drawn on, not to the joint.
    toward = np.where((u < 0)[:, None], points - (line.at[0] + u[:, None] * line.along), toward)
    vectors = -toward / np.maximum(far, 1e-6)[:, None] * amount[:, None]
    # Even it out between neighbours, most at the shoulder.
    edges = np.array([e.vertices[:] for e in mesh.edges])
    count = np.bincount(edges.ravel(), minlength=len(points))[:, None]
    soft = (0.1 + 0.4 * ease(1 - u / (1.6 * begin)))[:, None]
    for _ in range(SOFTEN):
        total = np.zeros_like(vectors)
        np.add.at(total, edges[:, 0], vectors[edges[:, 1]])
        np.add.at(total, edges[:, 1], vectors[edges[:, 0]])
        vectors += (total / np.maximum(count, 1) - vectors) * soft
    vectors[u > line.upper + (HAND_FROM[1] - 1) * (line.length - line.upper)] = 0
    gt.log(TAG, f"{obj.name} {side}: up to {np.linalg.norm(vectors, axis=1).max() * 100:.1f} cm, "
                f"{(np.linalg.norm(vectors, axis=1) > 1e-4).sum()} points")
    return vectors


def slim(body, blends, out):
    file, name, game = BODIES[body]
    bpy.ops.wm.open_mainfile(filepath=f"{blends}/{file}.blend", load_ui=False)
    obj = bpy.data.objects[name]
    rig = gt.armature_of(obj)
    vectors = shift(obj, rig, "Left", body) + shift(obj, rig, "Right", body)
    for v, d in zip(obj.data.vertices, vectors):
        v.co += Vector(d)
    obj.data.update()
    make_lod1(obj, replace=True)
    bpy.ops.wm.save_as_mainfile(filepath=f"{blends}/{file}_slim.blend", check_existing=False, copy=False)

    os.makedirs(out, exist_ok=True)
    report = export_glb.Report()
    for level, tris in enumerate([None, *DEFAULT_TRIS.split(",")]):
        mesh = obj if tris is None else make_lod1(obj, int(tris), replace=True)
        export_glb.check_weights(mesh, rig, True, report)
        if report.errors:
            raise SystemExit(f"[{TAG}] {mesh.name} is not usable.")
        path = os.path.join(out, game + (f"_lod{level}" if level else "") + ".glb")
        export_glb.export([mesh], rig, path, textures=tris is None)
        gt.log(TAG, f"{path}: {gt.triangle_count(mesh)} triangles, {os.path.getsize(path) / 1024:.0f} KB")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--body", default=",".join(BODIES))
    parser.add_argument("--blends", default=BLENDS)
    parser.add_argument("--out", default=GAME)
    a = parser.parse_args(gt.script_args())
    for body in a.body.split(","):
        slim(body, a.blends, os.path.abspath(a.out))


if __name__ == "__main__":
    main()
