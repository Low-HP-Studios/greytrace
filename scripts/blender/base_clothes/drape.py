"""Lets a net of cloth hang on a body: Blender's cloth simulation, from the cut to where it comes to rest."""

import bpy
import numpy as np
from mathutils import Vector

from outfits.wrap import tree_of

from .sheet import Mender


def new_mesh(name, points, faces):
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata([tuple(p) for p in points], [], [tuple(int(i) for i in f) for f in faces])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def push_out(points, tree, least, hold=None):
    """Nothing lies inside the body, or nearer to it than `least`: a number, or one per point (0: leave it)."""
    out = points.copy()
    least = np.broadcast_to(least, len(points))
    for i, point in enumerate(points):
        if least[i] <= 0 or (hold is not None and hold[i]):
            continue
        hit, normal, _, distance = tree.find_nearest(Vector(point))
        if hit is None:
            continue
        side = (Vector(point) - hit).dot(normal)
        if side < 0 or distance < least[i]:
            out[i] = np.array(hit + normal * float(least[i]))
    return out


def drape(points, faces, solid, pinned, spec, log):
    """points and faces of the fine net; solid: (points, triangles) it falls on; pinned: 0 to 1 for each point."""
    scene, frames = bpy.context.scene, spec["frames"]
    tree = tree_of(*solid)
    mender = Mender(len(points), faces)
    free = (1 - pinned)[:, None]
    for _ in range(spec["ready"]):
        points = mender.soften(points, 3, 0.5, free)
        points = push_out(points, tree, spec["gap"], pinned > 0.99)
    under = new_mesh("solid", *solid)
    under.modifiers.new("Collision", "COLLISION")
    under.collision.thickness_outer = 0.003
    under.collision.cloth_friction = spec["friction"]
    under.collision.damping = 0.6
    cloth = new_mesh("cloth", points, faces)
    group = cloth.vertex_groups.new(name="pin")
    for i in np.nonzero(pinned > 0)[0]:
        group.add([int(i)], float(pinned[i]), "REPLACE")
    modifier = cloth.modifiers.new("Cloth", "CLOTH")
    s, c = modifier.settings, modifier.collision_settings
    s.quality = 6
    s.mass = spec["mass"]
    s.air_damping = 3.0
    s.tension_stiffness = s.compression_stiffness = spec["stiff"]
    s.shear_stiffness = spec["shear"]
    s.bending_stiffness = spec["bend"]
    s.tension_damping = s.compression_damping = s.shear_damping = 12
    s.bending_damping = 0.6
    s.shrink_min = s.shrink_max = -spec["full"]
    s.vertex_group_mass = "pin"
    s.pin_stiffness = 1
    c.collision_quality = 3
    c.distance_min = 0.0025
    c.use_self_collision = spec["self"]
    c.self_distance_min = 0.0025
    c.self_friction = 3
    modifier.point_cache.frame_start, modifier.point_cache.frame_end = 1, frames + 1
    scene.frame_start, scene.frame_end = 1, frames + 1
    before = None
    for frame in range(1, frames + 2):
        scene.frame_set(frame)
        if frame % 10 == 0 or frame > frames:
            shape = cloth.evaluated_get(bpy.context.evaluated_depsgraph_get()).to_mesh()
            now = np.array([v.co[:] for v in shape.vertices])
            if before is not None:
                log(f"  frame {frame}: still moving {np.linalg.norm(now - before, axis=1).mean() * 1000:.1f} mm")
            before = now
    for obj in (cloth, under):
        mesh = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        bpy.data.meshes.remove(mesh)
    # Where a fold was pressed against the body it may lie a hair inside: that never shows, but it would in a pose.
    return push_out(before, tree, 0.002, pinned > 0.99)
