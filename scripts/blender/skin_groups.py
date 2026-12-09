"""Split a base body into the six skin material groups the game hides under clothing.

Run inside Blender 4.x, after rename_bones.py (it reads the Mixamo bone names).
Each face goes to the region whose bones weigh most on it:

  skin_head   Head, Neck (and any face bones)
  skin_torso  Spine, Spine1, Spine2, shoulders
  skin_arms   upper arms, forearms
  skin_hands  hands and fingers
  skin_legs   Hips, upper legs, lower legs (shorts and pants cover the pelvis)
  skin_feet   feet and toes

With one source material, all six are copies of it and share its textures (the GLB
stores each image once). With several (Character Creator bodies), each face keeps its
source as "<region>__<source>", e.g. skin_torso__Std_Skin_Body. A body with no
material gets a plain skin-coloured one. Faces you want in a different group can be reassigned by hand
afterwards in Edit Mode (Material panel, Assign).

  From the Text Editor: select the body mesh, Run Script.
  From a terminal:
    blender body.blend --background --python scripts/blender/skin_groups.py -- --object gt_m_body --save
"""

import os
import re
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_blender as gt  # noqa: E402

TAG = "skin_groups"
REGIONS = ["skin_head", "skin_torso", "skin_arms", "skin_hands", "skin_legs", "skin_feet"]
RULES = [
    (r"Hand", "skin_hands"),
    (r"(ForeArm|Arm)$", "skin_arms"),
    (r"(Foot|ToeBase|Toe)", "skin_feet"),
    (r"(UpLeg|Leg)$|^Hips$", "skin_legs"),
    (r"^(Head|Neck)|Eye|Jaw|Brow|Lip|Cheek|Tongue", "skin_head"),
    (r"Spine|Shoulder|Chest|Clavicle", "skin_torso"),
]


def region_of(bone_name):
    name = re.sub(r"^mixamorig[:_]", "", bone_name)
    for pattern, region in RULES:
        if re.search(pattern, name):
            return region
    return None


def assign(obj):
    arm = gt.armature_of(obj)
    if not arm:
        raise SystemExit(f"[{TAG}] {obj.name} is not skinned to an armature.")
    group_region = {}
    for g in obj.vertex_groups:
        bone = arm.data.bones.get(g.name)
        if bone and bone.use_deform:
            r = region_of(g.name)
            if r:
                group_region[g.index] = REGIONS.index(r)
    if not group_region:
        raise SystemExit(f"[{TAG}] No vertex groups map to body regions. Run rename_bones.py first.")

    # Per-vertex weight per region.
    vert_regions = []
    for v in obj.data.vertices:
        w = [0.0] * len(REGIONS)
        for g in v.groups:
            ri = group_region.get(g.group)
            if ri is not None:
                w[ri] += g.weight
        vert_regions.append(w)

    # Region per face.
    fallback = REGIONS.index("skin_torso")
    face_region = []
    for poly in obj.data.polygons:
        total = [0.0] * len(REGIONS)
        for vi in poly.vertices:
            for ri, w in enumerate(vert_regions[vi]):
                total[ri] += w
        best = max(range(len(REGIONS)), key=lambda i: total[i])
        face_region.append(best if total[best] > 0 else fallback)

    # Materials. One (or no) source material: six copies named skin_head ... (they share
    # its textures). Several textured source materials (Character Creator bodies keep
    # head, body, arm, leg, nails and eyes apart): every (region, source) pair present
    # gets "<region>__<source>", so each face keeps its own texture. The game matches
    # on the "skin_<region>" prefix either way.
    sources = [s.material for s in obj.material_slots]
    distinct = {m.name for m in sources if m}
    single = len(distinct) <= 1
    base = next((m for m in sources if m), None)
    slot_of = {}
    new_mats = []
    counts = [0] * len(REGIONS)
    face_slot = []
    for poly, ri in zip(obj.data.polygons, face_region):
        src = sources[poly.material_index] if poly.material_index < len(sources) else None
        key = (ri, None if single else (src.name if src else None))
        if key not in slot_of:
            name = REGIONS[ri] if single or src is None else f"{REGIONS[ri]}__{src.name}"
            mat = bpy.data.materials.get(name)
            if mat is None:
                template = base if single else src
                if template:
                    mat = template.copy()
                    mat.name = name
                else:
                    mat = bpy.data.materials.new(name)
                    mat.use_nodes = True
                    bsdf = mat.node_tree.nodes.get("Principled BSDF")
                    if bsdf:
                        bsdf.inputs["Base Color"].default_value = (0.72, 0.53, 0.42, 1.0)
                        bsdf.inputs["Roughness"].default_value = 0.6
            slot_of[key] = len(new_mats)
            new_mats.append(mat)
        face_slot.append(slot_of[key])
        counts[ri] += 1
    # materials.clear() resets every face to slot 0, so assign indices only afterwards.
    obj.data.materials.clear()
    for mat in new_mats:
        obj.data.materials.append(mat)
    obj.data.polygons.foreach_set("material_index", face_slot)
    obj.data.update()
    if not single:
        gt.log(TAG, f"{len(distinct)} source materials -> {len(new_mats)} region materials")
    for r, c in zip(REGIONS, counts):
        gt.log(TAG, f"{r:11s} {c} faces")
    empty = [r for r, c in zip(REGIONS, counts) if c == 0]
    if empty:
        gt.log(TAG, f"warning: no faces in {', '.join(empty)}")
    return dict(zip(REGIONS, counts))


def main():
    argv = gt.script_args()
    name = argv[argv.index("--object") + 1] if "--object" in argv else None
    obj = bpy.data.objects.get(name) if name else bpy.context.view_layer.objects.active
    if not obj or obj.type != "MESH":
        raise SystemExit(f"[{TAG}] Select the body mesh or pass --object NAME.")
    gt.ensure_object_mode()
    assign(obj)
    if "--save" in argv and bpy.app.background:
        bpy.ops.wm.save_mainfile()


if __name__ == "__main__":
    main()
