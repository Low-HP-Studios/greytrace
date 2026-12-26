"""Room under a hat: how far each point of the hair goes toward the middle of the head while the hat is on."""

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

from hair.head import directions, ease, height_of, look_up, turn_of

# The hats, by the files of their outfits, in the order of the four bytes at each point.
HATS = ("watch", "marshal", "marram", "squall")
# These hang down over the neck: under them hair goes into the skin below the ears.
HANG_DOWN = ("marram", "squall")
STEP = 0.00025  # metres for one step of a byte
LINING = 0.0035  # between the hat and the hair under it
LEAST = 0.0005  # what is nearer to the hat than this counts as outside


class Hat:
    def __init__(self, head, outfits, name):
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=f"{outfits}/gt_{head.body}_outfit_{name}.glb")
        new = set(bpy.data.objects) - before
        hat = next(o for o in new if o.type == "MESH" and o.name.startswith("hat"))
        hat.data.calc_loop_triangles()
        matrix = np.array(hat.matrix_world)
        points = np.array([v.co[:] for v in hat.data.vertices]) @ matrix[:3, :3].T + matrix[:3, 3]
        self.name = name
        self.head = head
        self.tree = BVHTree.FromPolygons([Vector(p) for p in points], [tuple(t.vertices) for t in hat.data.loop_triangles])
        for o in new:
            bpy.data.objects.remove(o)
        # The room in every direction. Next to the hat's edge there is a little more with each degree, so no step shows.
        d = directions()
        flat = d.reshape(-1, 3)
        far = self.reach(flat)
        covered = np.isfinite(far)
        apart = np.arccos(np.clip(flat @ flat[covered].T, -1, 1))
        self.room = ((far[covered][None] + 0.055 * np.maximum(apart - 0.05, 0)).min(1) - LINING).reshape(d.shape[:2])

    def reach(self, d):
        """Metres from the middle of the head to the hat; infinite where there is none."""
        middle = Vector(self.head.middle)
        hits = [self.tree.ray_cast(middle, Vector(v)) for v in d]
        return np.array([hit[3] if hit[0] else np.inf for hit in hits])

    def press(self, points, over_ears=False):
        """Steps of `STEP` toward the middle for each point, and how many are still outside after them. `over_ears`: hair that hides the ears goes on doing so."""
        head = self.head
        away = points - head.middle
        far = np.linalg.norm(away, axis=1)
        d = away / far[:, None]
        skin = head.radius(d)
        to = np.minimum(far, np.maximum(look_up(self.room, d), skin + 0.0004))
        if self.name in HANG_DOWN:
            behind = ease(turn_of(d), 92, 106) if over_ears else turn_of(d) > 75
            low = ease(height_of(d), -4, -16) * behind
            to = np.minimum(to, to * (1 - low) + (skin - 0.004) * low)
        if over_ears:
            # The table is coarse for the edge of an ear, so its neighbors count too.
            near = [np.roll(head.whole, (i, j), (0, 1)) for i in (-1, 0, 1) for j in (-1, 0, 1)]
            ear = look_up(np.max(near, axis=0), d)
            on_ear = (ear > skin + 0.003) & (abs(height_of(d) + 12) < 28) & (abs(turn_of(d) - 90) < 22)
            to = np.where(on_ear, np.maximum(to, np.minimum(far, ear + 0.003)), to)
        # The table is coarse. Where the hat itself is nearer, a millimetre inside of it.
        hat = self.reach(d)
        to = np.where(to > hat - 2 * LEAST, np.minimum(to, hat - 0.001), to)
        steps = np.clip(np.ceil((far - to) / STEP - 1e-6), 0, 255).astype(np.uint8)
        return steps, int((far - steps * STEP > hat - LEAST).sum())
