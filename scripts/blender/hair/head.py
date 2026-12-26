"""A head to grow hair on: the skull without its ears as a table of distances, and the hairline.

Everything is measured from `middle`, a point inside the head: a direction from it is a turn (degrees,
0 straight ahead) and a height (degrees). Blender axes: x to the body's left, -y ahead, z up.
"""

import math

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# Blender file and mesh of each body.
BODIES = {"m": ("gt_m_body_slim.blend", "gt_m_body"), "f": ("gt_f_body_swat_slim.blend", "gt_f_body")}
# Her head is that much smaller.
SCALE = {"m": 1.0, "f": 0.94}

# Height of the hairline at each turn, to either side: over the forehead, down the temple to the
# sideburn, over the ear, and down behind it to the neck. src/game/suits/hair-catalog.ts has the same.
TURNS = [0, 25, 42, 55, 64, 70, 77, 84, 100, 110, 122, 140, 180]
LINE = {
    "m": [34, 35, 35.5, 32, 5, -12, -6, 4, 6, 0, -20, -36, -42],
    "f": [44, 43.5, 39, 27, 4, -10, -5, 4, 6, 0, -20, -37, -44],
}

STEP = 3  # degrees between two entries of the table
LOWEST = -75


def ease(x, start, end):
    """0 at `start`, 1 at `end`, soft at both; `start` may be the larger one."""
    t = np.clip((np.asarray(x, float) - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def toward(turn, height):
    """The direction at a turn and a height, both in radians."""
    return np.stack([np.sin(turn) * np.cos(height), -np.cos(turn) * np.cos(height), np.sin(height) * np.ones_like(turn)], -1)


def height_of(d):
    return np.degrees(np.arcsin(np.clip(d[..., 2], -1, 1)))


def turn_of(d):
    """0 ahead to 180 behind, the same on both sides."""
    return np.degrees(np.abs(np.arctan2(d[..., 0], -d[..., 1])))


def directions():
    """The directions of the table, (heights, turns, 3)."""
    turns = np.radians(np.arange(0, 360, STEP))
    return np.stack([toward(turns, math.radians(h)) for h in range(LOWEST, 91, STEP)])


def look_up(table, d):
    """A table of this module at directions `d`, linear between its entries."""
    turn = np.degrees(np.arctan2(d[..., 0], -d[..., 1])) % 360 / STEP
    height = np.clip((height_of(d) - LOWEST) / STEP, 0, table.shape[0] - 1.001)
    i, j = height.astype(int), turn.astype(int) % table.shape[1]
    v, u, k = height - i, turn - np.floor(turn), (j + 1) % table.shape[1]
    return table[i, j] * (1 - u) * (1 - v) + table[i, k] * u * (1 - v) + table[i + 1, j] * (1 - u) * v + table[i + 1, k] * u * v


class Head:
    def __init__(self, body, blends):
        file, name = BODIES[body]
        bpy.ops.wm.open_mainfile(filepath=f"{blends}/{file}", load_ui=False)
        mesh = bpy.data.objects[name].data
        mesh.calc_loop_triangles()
        points = np.array([v.co[:] for v in mesh.vertices])
        skin = [m.name for m in mesh.materials].index("skin_head")
        faces = [tuple(t.vertices) for t in mesh.loop_triangles if t.material_index == skin]
        tree = BVHTree.FromPolygons([Vector(p) for p in points], faces)
        self.body = body
        self.scale = SCALE[body]
        top = points[:, 2].max()
        band = points[(abs(points[:, 2] - (top - 0.075 * self.scale)) < 0.012) & (abs(points[:, 0]) < 0.03)]
        self.middle = np.array([0, (band[:, 1].min() + band[:, 1].max()) / 2 + 0.004, top - 0.105 * self.scale])
        self.skull = self._measure(tree)

    def _measure(self, tree):
        d = directions()
        table = np.full(d.shape[:2], np.nan)
        for i, j in np.ndindex(table.shape):
            hit = tree.ray_cast(Vector(self.middle + d[i, j] * 0.4), Vector(-d[i, j]))[0]
            if hit:
                table[i, j] = (np.array(hit) - self.middle) @ d[i, j]
        table = np.where(np.isnan(table), np.nanmedian(table), table)

        # With its ears on, for hair that lies over them.
        self.whole = table

        # The ears off: what stands out of its surroundings on the way round.
        def window(values, pick, reach):
            return pick(np.stack([np.roll(values, k, 1) for k in range(-reach, reach + 1)]), 0)

        heights, turns = height_of(d), turn_of(d)
        ear = (heights > -35) & (heights < 20) & (abs(turns - 95) < 35)
        table = np.where(ear, np.minimum(table, window(window(table, np.min, 7), np.max, 7)), table)
        for _ in range(3):
            above, below = np.vstack([table[1:], table[-1:]]), np.vstack([table[:1], table[:-1]])
            table = (table + np.roll(table, 1, 1) + np.roll(table, -1, 1) + above + below) / 5
        return table

    def radius(self, d):
        """Metres from `middle` to the skin."""
        return look_up(self.skull, d)

    def line(self, turn):
        """Height of the hairline (degrees) at a turn (degrees, 0 to 180)."""
        return np.interp(turn, TURNS, LINE[self.body])

    def above_line(self, d):
        """Degrees over the hairline."""
        return height_of(d) - self.line(turn_of(d))
