"""Turn a production rig (Rigify, Character Creator, MPFB ...) into the clean game rig.

Run inside Blender 4.x on an imported base body, before prep_base.py. It:

  1. picks the armature (the one with the most skinned meshes, or --armature)
  2. keeps only deform bones that map to a Mixamo name (rename_bones.py's maps),
     named Hips, Spine, LeftArm ... in a new armature "gt_rig" with the same rest pose
  3. moves the weights of every other deform bone (twist, share, face, toe, breast)
     onto its nearest kept parent, so nothing stops deforming
  4. re-points the meshes at gt_rig and deletes the old armature(s), cameras, lights,
     actions and embedded scripts
  5. optionally deletes meshes (--drop REGEX), bakes shape keys, joins what is left into
     one mesh (--join NAME) and decimates it (--tris N)

  Terminal:
    blender noedge.blend --background --python scripts/blender/clean_rig.py -- \
        --drop "EyeOcclusion|TearLine|Teeth|Tongue" --join gt_m_body --tris 14000 --out gt_m_body.blend
    Options (after the bare `--`):
      --armature NAME    source armature (default: the one most meshes are skinned to)
      --drop REGEX       delete skinned meshes whose name matches
      --keep REGEX       delete skinned meshes whose name does NOT match
      --join NAME        join the remaining meshes into one object called NAME
      --tris N           decimate the joined mesh to about N triangles
      --keep-shape-keys  don't bake shape keys (only without --join/--tris)
      --max-texture PX   downscale the meshes' textures to PX (2048 for bodies) and pack them
      --out FILE.blend   save as (default: save over the open file is never done)

Then run prep_base.py, skin_groups.py, make_lod1.py and export_glb.py.
"""

import os
import re
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_blender as gt  # noqa: E402
import rename_bones as rb  # noqa: E402

TAG = "clean_rig"


def parse_args():
    argv = gt.script_args()
    opts = {"armature": None, "drop": None, "keep": None, "join": None, "tris": None,
            "keep_shape_keys": False, "out": None, "max_texture": None}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--max-texture":
            opts["max_texture"] = int(argv[i + 1]); i += 1
        elif arg in ("--armature", "--drop", "--keep", "--join", "--tris", "--out"):
            opts[arg[2:]] = argv[i + 1]; i += 1
        elif arg == "--keep-shape-keys":
            opts["keep_shape_keys"] = True
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    if opts["tris"]:
        opts["tris"] = int(opts["tris"])
    return opts


def pick_armature(name):
    if name:
        obj = bpy.data.objects.get(name)
        if not obj or obj.type != "ARMATURE":
            raise SystemExit(f"[{TAG}] No armature named {name!r}")
        return obj
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    if not arms:
        raise SystemExit(f"[{TAG}] No armature in the file.")
    return max(arms, key=lambda a: len(gt.skinned_meshes(a)))


def plan_bones(src):
    """Return (kept {old: new}, merge {old_deform: kept_old}) for src's bones."""
    bones = src.data.bones
    flavor = rb.detect_flavor(b.name for b in bones)
    kept = {}
    for b in bones:
        if b.use_deform:
            target = rb.resolve_target(b.name, {}, flavor)
            if target and target not in kept.values():
                kept[b.name] = target
    missing = [n for n in rb.REQUIRED if n not in kept.values()]
    if missing:
        raise SystemExit(f"[{TAG}] {flavor} rig: no deform bone maps to {', '.join(missing)}. "
                         "Add pairs to rename_bones.py's maps.")
    kept_by_key = {rb._key(n): n for n in kept}
    hips = next(n for n, t in kept.items() if t == "Hips")

    def nearest_kept(bone):
        p = bone.parent
        while p:
            if p.name in kept:
                return p.name
            same = kept_by_key.get(rb._key(p.name))  # ORG-spine.006 -> DEF-spine.006
            if same and same != bone.name:
                return same
            p = p.parent
        return None

    parents = {n: nearest_kept(bones[n]) for n in kept}
    merge = {}
    for b in bones:
        if b.use_deform and b.name not in kept:
            merge[b.name] = nearest_kept(b) or hips
    gt.log(TAG, f"{src.name}: {flavor} rig, {len(bones)} bones -> {len(kept)} kept, {len(merge)} deform bones merged")
    return flavor, kept, parents, merge


def merge_weights(mesh, merge, kept):
    """Fold the weights of merged bones into their kept parent, then rename groups."""
    vg = mesh.vertex_groups
    index_of = {g.name: g.index for g in vg}
    src_to_dst = {}
    for old, dst in merge.items():
        if old in index_of:
            if dst not in index_of:
                index_of[dst] = vg.new(name=dst).index
            src_to_dst[index_of[old]] = index_of[dst]
    if src_to_dst:
        for v in mesh.data.vertices:
            add = {}
            for g in v.groups:
                dst = src_to_dst.get(g.group)
                if dst is not None and g.weight > 0:
                    add[dst] = add.get(dst, 0.0) + g.weight
            for dst, w in add.items():
                current = 0.0
                for g in v.groups:
                    if g.group == dst:
                        current = g.weight
                vg[dst].add([v.index], current + w, "REPLACE")
    # Drop every group that isn't a kept bone, then rename kept ones to Mixamo names.
    for g in list(vg):
        if g.name not in kept:
            vg.remove(g)
    for g in vg:
        g.name = kept[g.name]


def build_rig(src, kept, parents):
    data = bpy.data.armatures.new("gt_rig")
    rig = bpy.data.objects.new("gt_rig", data)
    bpy.context.scene.collection.objects.link(rig)
    rig.matrix_world = src.matrix_world.copy()
    bpy.context.view_layer.objects.active = rig
    bpy.ops.object.mode_set(mode="EDIT")
    ebs = {}
    for old, new in kept.items():
        b = src.data.bones[old]
        eb = data.edit_bones.new(new)
        eb.head = b.head_local
        eb.tail = b.tail_local
        eb.matrix = b.matrix_local  # head + orientation (roll); keeps the length
        ebs[old] = eb
    for old, parent in parents.items():
        if parent:
            ebs[old].parent = ebs[parent]
    bpy.ops.object.mode_set(mode="OBJECT")
    return rig


def apply_non_armature_modifiers(obj):
    if obj.data.shape_keys:
        gt.bake_shape_keys(obj)
    for mod in list(obj.modifiers):
        if mod.type != "ARMATURE":
            try:
                gt.apply_modifier(obj, mod.name)
            except RuntimeError as e:
                gt.log(TAG, f"warning: couldn't apply {mod.name} on {obj.name} ({e}); removed it")
                obj.modifiers.remove(mod)


def shrink_textures(meshes, max_px):
    """Downscale every image the meshes' materials use to max_px and pack it into the .blend."""
    images = set()
    for m in meshes:
        for slot in m.material_slots:
            mat = slot.material
            if mat and mat.use_nodes and mat.node_tree:
                images |= {n.image for n in mat.node_tree.nodes if n.type == "TEX_IMAGE" and n.image}
    shrunk = 0
    for img in images:
        w, h = img.size
        if max(w, h) > max_px:
            f = max_px / max(w, h)
            img.scale(max(1, round(w * f)), max(1, round(h * f)))
            img.pack()
            shrunk += 1
    gt.log(TAG, f"Textures: {shrunk} of {len(images)} downscaled to {max_px}px and packed")


def main():
    opts = parse_args()
    gt.ensure_object_mode()
    src = pick_armature(opts["armature"])
    meshes = gt.skinned_meshes(src)
    for m in list(meshes):
        if (opts["drop"] and re.search(opts["drop"], m.name)) or (opts["keep"] and not re.search(opts["keep"], m.name)):
            meshes.remove(m)
            bpy.data.objects.remove(m, do_unlink=True)
    if not meshes:
        raise SystemExit(f"[{TAG}] No meshes left after --drop/--keep.")

    flavor, kept, parents, merge = plan_bones(src)
    rig = build_rig(src, kept, parents)
    for m in meshes:
        world = m.matrix_world.copy()
        merge_weights(m, merge, kept)
        for mod in m.modifiers:
            if mod.type == "ARMATURE":
                mod.object = rig
        m.parent = rig
        m.matrix_world = world
        if not opts["keep_shape_keys"] or opts["join"] or opts["tris"]:
            apply_non_armature_modifiers(m)

    # Everything that isn't the new rig or a kept mesh goes.
    for obj in list(bpy.data.objects):
        if obj is not rig and obj not in meshes:
            bpy.data.objects.remove(obj, do_unlink=True)
    for coll in (bpy.data.actions, bpy.data.texts, bpy.data.cameras, bpy.data.lights):
        for item in list(coll):
            coll.remove(item)
    for arm in list(bpy.data.armatures):
        if arm.users == 0:
            bpy.data.armatures.remove(arm)

    if opts["join"]:
        bpy.ops.object.select_all(action="DESELECT")
        for m in meshes:
            m.select_set(True)
        bpy.context.view_layer.objects.active = meshes[0]
        if len(meshes) > 1:
            bpy.ops.object.join()
        body = bpy.context.view_layer.objects.active
        body.name = body.data.name = opts["join"]
        meshes = [body]
        for obj in list(bpy.data.objects):  # join can leave the merged objects as orphans
            if obj not in (rig, body):
                bpy.data.objects.remove(obj, do_unlink=True)
        if opts["tris"]:
            before = gt.triangle_count(body, evaluated=False)
            after = gt.decimate_to(body, opts["tris"])
            gt.log(TAG, f"{body.name}: {before} -> {after} triangles")

    if opts["max_texture"]:
        shrink_textures(meshes, opts["max_texture"])

    bones = ", ".join(sorted(rig.data.bones.keys()))
    gt.log(TAG, f"gt_rig bones ({len(rig.data.bones)}): {bones}")
    gt.log(TAG, f"Meshes: {', '.join(m.name for m in meshes)}")
    gt.log(TAG, f"Arms rest {gt.arm_angle_deg(rig):.0f} deg below horizontal (spec ~45).")
    if opts["out"]:
        out = os.path.abspath(opts["out"])
        os.makedirs(os.path.dirname(out), exist_ok=True)
        bpy.ops.wm.save_as_mainfile(filepath=out)
        gt.log(TAG, f"Saved {out}")


if __name__ == "__main__":
    main()
