"""Workflow step 1 for MPFB2 bases: generate a spec-ready base body in one go.

Needs Blender 4.2+ with the MPFB extension enabled (Preferences > Get Extensions > MPFB).
No MakeHuman asset packs are needed: it uses the bare base mesh.

What it does, in order:
  1. creates an MPFB human (gender, muscle, weight macros) with the Game engine skeleton
  2. bakes the shape keys and deletes the helper geometry (eyes, teeth, tights ...)
  3. decimates the body to the LOD0 budget (default 14,000 triangles)
  4. renames the bones to Mixamo names            (rename_bones.py)
  5. scales to spec height, feet on origin, applies transforms  (prep_base.py)
  6. splits the six skin_* material groups        (skin_groups.py)
  7. builds gt_<sex>_body_LOD1                    (make_lod1.py)
  8. saves the .blend, ready for export_glb.py

Terminal only (it clears the open scene):
    blender --background --python scripts/blender/make_mpfb_base.py -- --sex f --out D:/greytrace-assets/blender/bodies/gt_f_body.blend
    Options (after the bare `--`):
      --sex m|f         required
      --out FILE.blend  where to save (default: ./gt_<sex>_body.blend)
      --muscle 0..1     MPFB muscle macro (default 0.6)
      --weight 0..1     MPFB weight macro (default 0.5)
      --tris N          LOD0 triangle target (default 14000)
      --no-lod1         skip the LOD1 copy

The bare base has no eyes, eyebrows or hair (those are separate pieces) and a plain
skin material. Paint or assign the real skin texture before the final export.
"""

import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gt_blender as gt  # noqa: E402
import make_lod1  # noqa: E402
import prep_base  # noqa: E402
import rename_bones  # noqa: E402
import skin_groups  # noqa: E402

TAG = "make_mpfb_base"


def mpfb_services():
    for pkg in ("bl_ext.blender_org.mpfb", "bl_ext.user_default.mpfb", "mpfb"):
        try:
            hs = __import__(f"{pkg}.services.humanservice", fromlist=["HumanService"])
            ts = __import__(f"{pkg}.services.targetservice", fromlist=["TargetService"])
            return hs.HumanService, ts.TargetService
        except ImportError:
            continue
    raise SystemExit(
        f"[{TAG}] MPFB isn't installed or enabled. Install it from Preferences > Get Extensions, "
        "or: blender --command extension install -s -e mpfb"
    )


def parse_args():
    argv = gt.script_args()
    opts = {"sex": None, "out": None, "muscle": 0.6, "weight": 0.5, "tris": 14000, "lod1": True}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg in ("--sex", "--out", "--muscle", "--weight", "--tris"):
            opts[arg[2:]] = argv[i + 1]; i += 1
        elif arg == "--no-lod1":
            opts["lod1"] = False
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    if opts["sex"] not in ("m", "f"):
        raise SystemExit(f"[{TAG}] Pass --sex m or --sex f.")
    opts["muscle"], opts["weight"], opts["tris"] = float(opts["muscle"]), float(opts["weight"]), int(opts["tris"])
    opts["out"] = os.path.abspath(opts["out"] or f"gt_{opts['sex']}_body.blend")
    return opts


def strip_helpers(body, rig):
    gt.bake_shape_keys(body)
    for mod in list(body.modifiers):
        if mod.type == "MASK":
            gt.apply_modifier(body, mod.name)
    deform = {b.name for b in rig.data.bones if b.use_deform}
    for g in list(body.vertex_groups):
        if g.name not in deform:
            body.vertex_groups.remove(g)


def build(opts):
    HumanService, TargetService = mpfb_services()
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)

    macro = TargetService.get_default_macro_info_dict()
    macro.update({"gender": 1.0 if opts["sex"] == "m" else 0.0, "muscle": opts["muscle"], "weight": opts["weight"]})
    body = HumanService.create_human(macro_detail_dict=macro)
    rig = HumanService.add_builtin_rig(body, "game_engine")
    gt.log(TAG, f"MPFB human: {len(body.data.vertices)} verts, rig {len(rig.data.bones)} bones")

    strip_helpers(body, rig)
    tris = gt.decimate_to(body, opts["tris"])
    gt.log(TAG, f"Body decimated to {tris} triangles")

    body.name = body.data.name = f"gt_{opts['sex']}_body"
    rig.name = rig.data.name = "gt_rig"

    missing = rename_bones.rename_armature(rig)
    if missing:
        raise SystemExit(f"[{TAG}] Rename left required bones missing: {missing}")
    prep_base.prepare(rig, gt.BODY_HEIGHT_M[opts["sex"]])
    skin_groups.assign(body)
    if opts["lod1"]:
        make_lod1.make_lod1(body)

    os.makedirs(os.path.dirname(opts["out"]), exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=opts["out"])
    gt.log(TAG, f"Saved {opts['out']}")
    gt.log(TAG, f"Next: blender \"{opts['out']}\" --background --python scripts/blender/export_glb.py -- "
                f"--objects {body.name},{body.name}_LOD1 --fix-weights")


def main():
    build(parse_args())


if __name__ == "__main__":
    main()
