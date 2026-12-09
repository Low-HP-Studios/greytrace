"""Workflow step 2: clean up an imported base body so it meets the specs.

Run inside Blender 4.x on a base body from Fab (NoEdge, SWAT Soldier) or MPFB2.
It works on one armature and every mesh skinned to it:

  - converts centimetre rigs to metres (anything taller than 10 units)
  - optionally rotates it (--rotate-z) so it faces -Y
  - scales it to the spec height (male 1.80 m, female 1.68 m)
  - puts the feet on the origin, centred on X/Y
  - applies all transforms (scale 1, rotation 0) and sets the scene to 1 unit = 1 m
  - recalculates normals to point outwards
  - reports rest-pose arm angle and facing, so you know if it needs more work

  From the Text Editor: select the armature, open this file, Run Script.

  From a terminal:
    blender noedge.blend --background --python scripts/blender/prep_base.py -- --sex m --save
    Options (after the bare `--`):
      --armature NAME   armature to prepare (default: active, else the only one)
      --sex m|f         target height from the specs (1.80 / 1.68 m)
      --height-m H      explicit target height instead of --sex
      --rotate-z DEG    rotate around Z first, e.g. 180 when it faces +Y
      --keep-normals    skip the normal recalculation
      --save            save the .blend afterwards (background mode only)

Run rename_bones.py next.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_blender as gt  # noqa: E402

TAG = "prep_base"


def parse_args():
    argv = gt.script_args()
    opts = {"armature": None, "height": None, "rotate_z": 0.0, "keep_normals": False, "save": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--armature":
            opts["armature"] = argv[i + 1]; i += 1
        elif arg == "--sex":
            opts["height"] = gt.BODY_HEIGHT_M[argv[i + 1]]; i += 1
        elif arg == "--height-m":
            opts["height"] = float(argv[i + 1]); i += 1
        elif arg == "--rotate-z":
            opts["rotate_z"] = float(argv[i + 1]); i += 1
        elif arg == "--keep-normals":
            opts["keep_normals"] = True
        elif arg == "--save":
            opts["save"] = True
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    return opts


def find_armature(name):
    if name:
        obj = bpy.data.objects.get(name)
        if not obj or obj.type != "ARMATURE":
            raise SystemExit(f"[{TAG}] No armature named {name!r}")
        return obj
    active = bpy.context.view_layer.objects.active
    if active and active.type == "ARMATURE":
        return active
    if active and active.type == "MESH" and gt.armature_of(active):
        return gt.armature_of(active)
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if len(arms) == 1:
        return arms[0]
    raise SystemExit(f"[{TAG}] Found {len(arms)} armatures. Select one or pass --armature NAME.")


def facing(arm):
    """+1 if the toes point -Y (correct), -1 if +Y, None if the foot bones aren't found."""
    for foot, toe in (("LeftFoot", "LeftToeBase"), ("foot_l", "ball_l"), ("Ankle_L", "Toes_L")):
        f, t = arm.data.bones.get(foot), arm.data.bones.get(toe)
        if f and t:
            dy = (arm.matrix_world @ t.head_local).y - (arm.matrix_world @ f.head_local).y
            return 1 if dy < 0 else -1
    return None


def prepare(arm, height=None, rotate_z=0.0, keep_normals=False):
    gt.ensure_object_mode()
    meshes = gt.skinned_meshes(arm)
    if not meshes:
        raise SystemExit(f"[{TAG}] No meshes are skinned to {arm.name}.")
    objs = [arm, *meshes]
    bpy.context.scene.unit_settings.system = "METRIC"
    bpy.context.scene.unit_settings.scale_length = 1.0

    lo, hi = gt.world_bounds(meshes)
    h = hi.z - lo.z
    gt.log(TAG, f"{arm.name}: {len(meshes)} meshes, height {h:.3f} units")
    if h > 10:
        gt.log(TAG, "Taller than 10 units: treating it as centimetres, scaling by 0.01.")
        gt.transform_rig(arm, gt.scale_matrix(0.01))
    if rotate_z:
        gt.transform_rig(arm, Matrix.Rotation(math.radians(rotate_z), 4, "Z"))

    if height:
        lo, hi = gt.world_bounds(meshes)
        factor = height / (hi.z - lo.z)
        gt.transform_rig(arm, gt.scale_matrix(factor))
        gt.log(TAG, f"Scaled by {factor:.4f} to {height:.2f} m.")

    lo, hi = gt.world_bounds(meshes)
    centre = (lo + hi) / 2
    gt.transform_rig(arm, Matrix.Translation((-centre.x, -centre.y, -lo.z)))
    gt.apply_transforms(objs)

    if not keep_normals:
        for m in meshes:
            bm = bmesh.new()
            bm.from_mesh(m.data)
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            bm.to_mesh(m.data)
            bm.free()

    lo, hi = gt.world_bounds(meshes)
    report = {"height_m": round(hi.z - lo.z, 3), "arm_angle_deg": gt.arm_angle_deg(arm), "facing": facing(arm)}
    gt.log(TAG, f"Height {report['height_m']} m, feet at z={lo.z:.3f}")
    angle = report["arm_angle_deg"]
    if angle is None:
        gt.log(TAG, "warning: no upper-arm bone found to check the rest pose.")
    elif not 35 <= angle <= 55:
        gt.log(TAG, f"warning: arms rest {angle:.0f} deg below horizontal; the spec is an A-pose near 45.")
    else:
        gt.log(TAG, f"Rest pose OK: arms {angle:.0f} deg down (A-pose).")
    if report["facing"] == -1:
        gt.log(TAG, "warning: the character faces +Y. Run again with --rotate-z 180.")
    elif report["facing"] is None:
        gt.log(TAG, "warning: couldn't find foot bones to check facing; check the Front view by eye.")
    for m in meshes:
        if not m.data.uv_layers:
            gt.log(TAG, f"warning: {m.name} has no UV map.")
    return report


def main():
    opts = parse_args()
    arm = find_armature(opts["armature"])
    prepare(arm, opts["height"], opts["rotate_z"], opts["keep_normals"])
    if opts["save"] and bpy.app.background:
        bpy.ops.wm.save_mainfile()
        gt.log(TAG, f"Saved {bpy.data.filepath}")


if __name__ == "__main__":
    main()
