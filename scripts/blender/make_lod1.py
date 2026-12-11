"""Workflow step 8: make the lighter LOD1 copy of a body or clothing piece.

Run inside Blender 4.x, after skinning and texturing. It duplicates the mesh as
<name>_LOD1 (same armature, weights, UVs and materials) and collapse-decimates it to
the LOD1 budget: 30% of the piece's LOD0 budget (body 4,500, top 1,800, ...).
Check the silhouette afterwards; fix anything that broke by hand.

  From the Text Editor: select the piece's main mesh (e.g. gt_m_body), Run Script.
  From a terminal:
    blender body.blend --background --python scripts/blender/make_lod1.py -- --object gt_m_body --save
    Options: --object NAME, --tris N (custom target), --replace (rebuild an existing _LOD1), --save
"""

import os
import re
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_blender as gt  # noqa: E402

TAG = "make_lod1"
SLOT_RE = re.compile(r"^gt_[mfu]_(body|hair|headwear|face|top|vest|gloves|bottom|footwear)")


def lod1_budget(name):
    m = SLOT_RE.match(name)
    if not m:
        raise SystemExit(f"[{TAG}] {name!r} isn't named like gt_m_body or gt_u_top_combat01.")
    return int(gt.TRI_BUDGET_LOD0[m.group(1)] * gt.LOD1_RATIO)


def make_lod1(obj, target=None, replace=False):
    gt.ensure_object_mode()
    lod_name = f"{obj.name}_LOD1"
    existing = bpy.data.objects.get(lod_name)
    if existing:
        if not replace:
            raise SystemExit(f"[{TAG}] {lod_name} exists. Pass --replace to rebuild it.")
        bpy.data.objects.remove(existing, do_unlink=True)
    # 5% headroom so the export check never fails on a near miss.
    target = target or int(lod1_budget(obj.name) * 0.95)

    lod = obj.copy()
    lod.data = obj.data.copy()
    lod.name = lod_name
    lod.data.name = lod_name
    for coll in obj.users_collection:
        coll.objects.link(lod)
    # Modifiers other than the armature (mask, mirror ...) are baked so decimation sees real geometry.
    for mod in list(lod.modifiers):
        if mod.type != "ARMATURE":
            gt.apply_modifier(lod, mod.name)
    if lod.data.shape_keys:
        gt.bake_shape_keys(lod)
    before = gt.triangle_count(lod, evaluated=False)
    after = gt.decimate_to(lod, target)
    lod.hide_set(True)  # keeps the viewport readable; export_glb unhides what it exports
    gt.log(TAG, f"{lod_name}: {before} -> {after} triangles (target {target})")
    return lod


def main():
    argv = gt.script_args()
    name = argv[argv.index("--object") + 1] if "--object" in argv else None
    tris = int(argv[argv.index("--tris") + 1]) if "--tris" in argv else None
    obj = bpy.data.objects.get(name) if name else bpy.context.view_layer.objects.active
    if not obj or obj.type != "MESH":
        raise SystemExit(f"[{TAG}] Select the main mesh or pass --object NAME.")
    make_lod1(obj, tris, "--replace" in argv)
    if "--save" in argv and bpy.app.background:
        bpy.ops.wm.save_mainfile()


if __name__ == "__main__":
    main()
