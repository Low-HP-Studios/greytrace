"""Shared helpers for the Greytrace Blender scripts. Not run on its own.

The other scripts add this folder to sys.path, so keep the scripts together.
"""

import math
import sys

import bpy
from mathutils import Matrix, Vector

BODY_HEIGHT_M = {"m": 1.80, "f": 1.68}
TRI_BUDGET_LOD0 = {
    "body": 15000, "hair": 4000, "headwear": 4000, "face": 1500, "top": 6000,
    "vest": 5000, "gloves": 1500, "bottom": 4000, "footwear": 2000,
}
LOD1_RATIO = 0.3


def script_args():
    """Arguments after the bare `--` on the Blender command line."""
    return sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []


def log(tag, msg):
    print(f"[{tag}] {msg}")


def ensure_object_mode():
    obj = bpy.context.view_layer.objects.active
    if obj and obj.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")


def armature_of(mesh):
    for mod in mesh.modifiers:
        if mod.type == "ARMATURE" and mod.object:
            return mod.object
    return mesh.parent if mesh.parent and mesh.parent.type == "ARMATURE" else None


def skinned_meshes(arm):
    """Meshes skinned to arm that are actually in the scene (joins can leave orphans behind)."""
    in_scene = bpy.context.view_layer.objects
    return [o for o in bpy.data.objects
            if o.type == "MESH" and o.name in in_scene and armature_of(o) is arm]


def apply_modifier(obj, mod_name):
    """Apply one modifier to obj's base mesh, whatever its place in the stack."""
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
        bpy.ops.object.modifier_move_to_index(modifier=mod_name, index=0)
        bpy.ops.object.modifier_apply(modifier=mod_name)


def bake_shape_keys(obj):
    """Freeze the current shape-key mix into the mesh and drop the keys."""
    if not obj.data.shape_keys:
        return False
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj]):
        bpy.ops.object.shape_key_remove(all=True, apply_mix=True)
    return True


def triangle_count(obj, evaluated=True):
    if evaluated:
        depsgraph = bpy.context.evaluated_depsgraph_get()
        ev = obj.evaluated_get(depsgraph)
        mesh = ev.to_mesh()
        mesh.calc_loop_triangles()
        n = len(mesh.loop_triangles)
        ev.to_mesh_clear()
        return n
    obj.data.calc_loop_triangles()
    return len(obj.data.loop_triangles)


def decimate_to(obj, target_tris, symmetric=True):
    """Collapse-decimate obj's base mesh to about target_tris. Weights and UVs follow."""
    current = triangle_count(obj, evaluated=False)
    if current <= target_tris:
        return current
    mod = obj.modifiers.new("gt_decimate", "DECIMATE")
    mod.decimate_type = "COLLAPSE"
    mod.ratio = target_tris / current
    mod.use_symmetry = symmetric
    mod.symmetry_axis = "X"
    mod.use_collapse_triangulate = False
    apply_modifier(obj, mod.name)
    # Collapse lands near, not on, the ratio; trim once more if it overshot.
    after = triangle_count(obj, evaluated=False)
    if after > target_tris:
        mod = obj.modifiers.new("gt_decimate", "DECIMATE")
        mod.ratio = target_tris / after * 0.98
        mod.use_symmetry = symmetric
        apply_modifier(obj, mod.name)
        after = triangle_count(obj, evaluated=False)
    return after


def apply_transforms(objs):
    """Apply location/rotation/scale on objs (armature and its meshes together)."""
    ensure_object_mode()
    bpy.ops.object.select_all(action="DESELECT")
    for o in objs:
        o.hide_set(False)
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)


def world_bounds(objs):
    lo = Vector((math.inf,) * 3)
    hi = Vector((-math.inf,) * 3)
    for obj in objs:
        if obj.type != "MESH":
            continue
        mw = obj.matrix_world
        for v in obj.data.vertices:
            p = mw @ v.co
            lo = Vector(map(min, lo, p))
            hi = Vector(map(max, hi, p))
    return lo, hi


def transform_rig(arm, matrix):
    """Move/scale/rotate the armature and every mesh skinned to it by a world matrix."""
    roots = [arm] + [m for m in skinned_meshes(arm) if m.parent is not arm]
    for obj in roots:
        obj.matrix_world = matrix @ obj.matrix_world
    bpy.context.view_layer.update()


def arm_angle_deg(arm, side="Left"):
    """Degrees the upper arm points below horizontal in the rest pose (A-pose ~45)."""
    for name in (f"{side}Arm", "upperarm_l" if side == "Left" else "upperarm_r"):
        bone = arm.data.bones.get(name)
        if bone:
            d = (arm.matrix_world.to_3x3() @ (bone.tail_local - bone.head_local)).normalized()
            return math.degrees(math.asin(max(-1.0, min(1.0, -d.z))))
    return None


def scale_matrix(factor):
    return Matrix.Scale(factor, 4)
