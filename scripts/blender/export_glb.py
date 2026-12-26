"""Check a Greytrace character piece against the specs and export it as GLB.

Run inside Blender 4.x, after rename_bones.py.

Naming: name the main mesh object exactly like the file, without ".glb":
  gt_m_body, gt_f_body, gt_u_headwear_helmet01, gt_f_hair_bun01, ...
A lighter LOD1 copy goes in objects whose names end in "_LOD1"
(e.g. gt_m_body_LOD1); they export to <name>_lod1.glb with material names but no
textures: the game reuses the LOD0 file's materials by name.

  From the Text Editor: select the piece's mesh objects (the armature is found
  through their Armature modifier), press Run Script. Files land in an
  "exports" folder next to the .blend.

  From a terminal:
    blender character.blend --background --python scripts/blender/export_glb.py -- \
        --objects gt_m_body,gt_m_body_LOD1 --fix-weights
    Options (after the bare `--`):
      --objects A,B     objects to export (default: the current selection)
      --out DIR         output folder (default: <blend folder>/exports)
      --fix-weights     keep the 4 strongest bone weights per vertex and normalize
      --force           export even when checks fail (the report keeps the errors)

Every run writes <name>.report.json beside the GLB: triangle counts, textures,
warnings. Paste the LOD0 triangle count into the tracker's "Tris LOD0" column.
"""

import json
import os
import re
import sys

import bpy
from mathutils import Vector

REQUIRED_BONES = [
    "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
    "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
    "RightShoulder", "RightArm", "RightForeArm", "RightHand",
    "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
    "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
]

NAME_RE = re.compile(
    r"^gt_(?P<sex>[mfu])_(?:(?P<body>body)"
    r"|(?P<slot>hair|headwear|face|top|vest|gloves|bottom|footwear)_[a-z]+\d{2})$"
)

# LOD0 triangle budgets. Body 15k + every slot filled stays under the 40k dressed limit.
TRI_BUDGET_LOD0 = {
    "body": 15000, "hair": 4000, "headwear": 4000, "face": 1500, "top": 6000,
    "vest": 5000, "gloves": 1500, "bottom": 4000, "footwear": 2000,
}
LOD1_RATIO = 0.3  # LOD1 at most 30% of the LOD0 budget (40k -> 12k dressed)
MAX_TEXTURE_PX = {"body": 2048, "default": 1024}
MAX_FILE_MB = {"body": 8, "default": 3}
MAX_MATERIALS = 4
BODY_HEIGHT_M = {"m": 1.80, "f": 1.68}
HEIGHT_TOLERANCE = 0.04  # +-4%
MAX_INFLUENCES = 4


class Report:
    def __init__(self):
        self.errors = []
        self.warnings = []
        self.info = {}

    def error(self, msg):
        self.errors.append(msg)
        print(f"  ERROR   {msg}")

    def warn(self, msg):
        self.warnings.append(msg)
        print(f"  warning {msg}")


def parse_args():
    argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    opts = {"objects": None, "out": None, "fix_weights": False, "force": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--objects":
            opts["objects"] = [s for s in argv[i + 1].split(",") if s]
            i += 1
        elif arg == "--out":
            opts["out"] = argv[i + 1]
            i += 1
        elif arg == "--fix-weights":
            opts["fix_weights"] = True
        elif arg == "--force":
            opts["force"] = True
        else:
            raise SystemExit(f"[export_glb] Unknown option {arg!r}")
        i += 1
    return opts


def collect_meshes(opts):
    if opts["objects"]:
        objs = []
        for name in opts["objects"]:
            obj = bpy.data.objects.get(name)
            if not obj:
                raise SystemExit(f"[export_glb] No object named {name!r}")
            objs.append(obj)
    else:
        objs = list(bpy.context.selected_objects)
    meshes = [o for o in objs if o.type == "MESH"]
    if not meshes:
        raise SystemExit("[export_glb] Select the piece's mesh objects (or pass --objects).")
    return meshes


def armature_of(mesh):
    for mod in mesh.modifiers:
        if mod.type == "ARMATURE" and mod.object:
            return mod.object
    return None


def is_lod1(obj):
    return obj.name.lower().endswith("_lod1")


def piece_name(meshes):
    for obj in meshes:
        if not is_lod1(obj) and NAME_RE.match(obj.name):
            return obj.name
    names = ", ".join(o.name for o in meshes)
    raise SystemExit(
        f"[export_glb] No selected mesh is named like gt_m_body or gt_u_top_combat01 "
        f"(selected: {names}). Rename the main mesh to the file name."
    )


def triangle_count(objs):
    depsgraph = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in objs:
        evaluated = obj.evaluated_get(depsgraph)
        mesh = evaluated.to_mesh()
        mesh.calc_loop_triangles()
        total += len(mesh.loop_triangles)
        evaluated.to_mesh_clear()
    return total


def materials_and_images(objs):
    materials = {}
    for obj in objs:
        for slot in obj.material_slots:
            if slot.material:
                materials[slot.material.name] = slot.material
    images = {}
    for mat in materials.values():
        if mat.use_nodes and mat.node_tree:
            for node in mat.node_tree.nodes:
                if node.type == "TEX_IMAGE" and node.image:
                    images[node.image.name] = node.image
    return materials, images


def world_bounds(objs):
    lo = Vector((float("inf"),) * 3)
    hi = Vector((float("-inf"),) * 3)
    for obj in objs:
        for corner in obj.bound_box:
            p = obj.matrix_world @ Vector(corner)
            lo = Vector(map(min, lo, p))
            hi = Vector(map(max, hi, p))
    return lo, hi


def check_transform(obj, report):
    if any(abs(s - 1.0) > 1e-4 for s in obj.scale):
        report.error(f"{obj.name}: scale is {tuple(round(s, 4) for s in obj.scale)}; apply scale (Ctrl+A).")
    if any(abs(r) > 1e-4 for r in obj.rotation_euler):
        report.error(f"{obj.name}: rotation not applied; apply rotation (Ctrl+A).")


def check_weights(mesh_obj, arm, fix, report):
    deform = {b.name for b in arm.data.bones if b.use_deform}
    groups = {g.index: g for g in mesh_obj.vertex_groups if g.name in deform}
    if not groups:
        report.error(f"{mesh_obj.name}: no vertex groups match the armature's deform bones.")
        return
    over, empty, fixed = 0, 0, 0
    for v in mesh_obj.data.vertices:
        influences = sorted(
            ((g.weight, g.group) for g in v.groups if g.group in groups and g.weight > 0.0),
            reverse=True,
        )
        if not influences:
            empty += 1
            continue
        if len(influences) > MAX_INFLUENCES:
            over += 1
        if fix:
            keep = influences[:MAX_INFLUENCES]
            total = sum(w for w, _ in keep)
            needs_normalize = abs(total - 1.0) > 1e-3
            if len(influences) > MAX_INFLUENCES or needs_normalize:
                for _, gi in influences[MAX_INFLUENCES:]:
                    groups[gi].remove([v.index])
                for w, gi in keep:
                    groups[gi].add([v.index], w / total, "REPLACE")
                fixed += 1
    if empty:
        report.error(f"{mesh_obj.name}: {empty} vertices have no bone weights (they won't move).")
    if over and not fix:
        report.error(
            f"{mesh_obj.name}: {over} vertices use more than {MAX_INFLUENCES} bones; run with --fix-weights."
        )
    if fixed:
        print(f"  fixed   {mesh_obj.name}: limited/normalized weights on {fixed} vertices")


def gltf_kwargs(filepath, textures=True):
    wanted = {
        "filepath": filepath,
        "export_format": "GLB",
        "use_selection": True,
        "export_apply": True,
        "export_yup": True,
        "export_texcoords": True,
        "export_normals": True,
        "export_tangents": False,
        "export_vertex_color": "ACTIVE",
        "export_materials": "EXPORT",
        "export_image_format": "AUTO",
        "export_skins": True,
        "export_influence_nb": MAX_INFLUENCES,
        "export_all_influences": False,
        "export_rest_position_armature": True,
        "export_animations": False,
        "export_cameras": False,
        "export_lights": False,
        "export_extras": False,
        "export_draco_mesh_compression_enable": False,
    }
    # Exporter options move between Blender versions; pass only the ones this one knows.
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    return {k: v for k, v in wanted.items() if k in known}


def flat_color(mat):
    """The material's base colour when it is a plain value, else a neutral skin tone."""
    if mat.use_nodes and mat.node_tree:
        for node in mat.node_tree.nodes:
            if node.type == "BSDF_PRINCIPLED" and not node.inputs["Base Color"].links:
                return tuple(node.inputs["Base Color"].default_value)
    return (0.72, 0.53, 0.42, 1.0)


def swap_in_name_only_materials(objs):
    """Replace objs' materials by texture-less ones with the same names. Returns an undo list.

    LOD1 files carry material names only: the game reuses LOD0's textured materials by
    name, so the textures are downloaded once. (The exporter's own PLACEHOLDER mode
    drops the names too.)
    """
    stubs = {}
    undo = []
    for obj in objs:
        for slot in obj.material_slots:
            mat = slot.material
            if not mat:
                continue
            if mat not in stubs:
                name = mat.name
                mat.name = name + "__full"
                stub = bpy.data.materials.new(name)
                stub.use_nodes = True
                bsdf = stub.node_tree.nodes.get("Principled BSDF")
                bsdf.inputs["Base Color"].default_value = flat_color(mat)
                bsdf.inputs["Roughness"].default_value = 0.7
                stubs[mat] = (stub, name)
            undo.append((slot, mat))
            slot.material = stubs[mat][0]
    return undo, stubs


def export(objs, arm, filepath, textures=True):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in [*objs, arm]:
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = arm
    undo, stubs = ([], {}) if textures else swap_in_name_only_materials(objs)
    try:
        bpy.ops.export_scene.gltf(**gltf_kwargs(filepath, textures))
    finally:
        for slot, mat in undo:
            slot.material = mat
        for mat, (stub, name) in stubs.items():
            bpy.data.materials.remove(stub)
            mat.name = name


def main():
    opts = parse_args()
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")

    meshes = collect_meshes(opts)
    name = piece_name(meshes)
    m = NAME_RE.match(name)
    kind = "body" if m.group("body") else m.group("slot")
    sex = m.group("sex")
    lod0 = [o for o in meshes if not is_lod1(o)]
    lod1 = [o for o in meshes if is_lod1(o)]
    report = Report()
    print(f"[export_glb] {name}  ({kind}, LOD0 {len(lod0)} objects, LOD1 {len(lod1)} objects)")

    # Armature: every mesh must be skinned to the same one.
    arms = {armature_of(o) for o in meshes}
    if None in arms:
        report.error("Some meshes have no Armature modifier; skin them to the character rig.")
        arms.discard(None)
    if len(arms) != 1:
        raise SystemExit(f"[export_glb] Expected one armature, found {len(arms)}. Nothing exported.")
    arm = arms.pop()
    missing = [b for b in REQUIRED_BONES if b not in arm.data.bones]
    if missing:
        report.error(f"Armature {arm.name} is missing bones: {', '.join(missing)}. Run rename_bones.py.")

    if abs(bpy.context.scene.unit_settings.scale_length - 1.0) > 1e-6:
        report.warn("Scene unit scale is not 1.0; 1 Blender unit must equal 1 m.")
    for obj in [arm, *meshes]:
        check_transform(obj, report)
    for obj in meshes:
        if not obj.data.uv_layers:
            report.error(f"{obj.name}: no UV map.")
        check_weights(obj, arm, opts["fix_weights"], report)

    # Triangle budgets.
    budget = TRI_BUDGET_LOD0[kind]
    tris0 = triangle_count(lod0)
    report.info["tris_lod0"] = tris0
    if tris0 > budget:
        report.error(f"LOD0 has {tris0} triangles; the {kind} budget is {budget}.")
    if lod1:
        tris1 = triangle_count(lod1)
        report.info["tris_lod1"] = tris1
        if tris1 > budget * LOD1_RATIO:
            report.error(f"LOD1 has {tris1} triangles; the budget is {int(budget * LOD1_RATIO)}.")
    else:
        report.warn("No *_LOD1 object; distant targets will use LOD0.")

    # Materials and textures.
    materials, images = materials_and_images(meshes)
    report.info["materials"] = sorted(materials)
    # skin_<region> copies share their source's textures: count sources, not copies.
    # "skin_torso__Std_Skin_Body" -> "Std_Skin_Body"; plain "skin_torso" -> "skin".
    distinct = {n.split("__", 1)[1] if n.startswith("skin_") and "__" in n
                else ("skin" if n.startswith("skin_") else n) for n in materials}
    if len(distinct) > MAX_MATERIALS:
        report.warn(f"{len(distinct)} materials; keep a dressed character at {MAX_MATERIALS} or fewer.")
    max_px = MAX_TEXTURE_PX.get(kind, MAX_TEXTURE_PX["default"])
    report.info["textures"] = {}
    for img in images.values():
        w, h = img.size
        report.info["textures"][img.name] = [w, h]
        if max(w, h) > max_px:
            report.error(f"Texture {img.name} is {w}x{h}; the {kind} limit is {max_px}px.")
    if not images:
        report.warn("No image textures found; the piece will export with flat material colours.")

    # Body proportions.
    lo, hi = world_bounds(lod0)
    if kind == "body":
        height = hi.z - lo.z
        target = BODY_HEIGHT_M[sex] if sex in BODY_HEIGHT_M else None
        report.info["height_m"] = round(height, 3)
        if target and abs(height - target) > target * HEIGHT_TOLERANCE:
            report.warn(f"Body is {height:.2f} m tall; the spec is {target:.2f} m.")
        if abs(lo.z) > 0.02:
            report.warn(f"Feet are at z={lo.z:.3f} m; move them to the origin (z=0).")

    # Export.
    out_dir = opts["out"] or bpy.path.abspath("//exports")
    if not out_dir or out_dir.startswith("//"):
        raise SystemExit("[export_glb] Save the .blend first, or pass --out DIR.")
    os.makedirs(out_dir, exist_ok=True)
    base = os.path.join(out_dir, name)

    if report.errors and not opts["force"]:
        print(f"[export_glb] {len(report.errors)} error(s); nothing exported. Fix them or pass --force.")
    else:
        export(lod0, arm, base + ".glb")
        if lod1:
            export(lod1, arm, base + "_lod1.glb", textures=False)
        max_mb = MAX_FILE_MB.get(kind, MAX_FILE_MB["default"])
        for path in [base + ".glb", base + "_lod1.glb"] if lod1 else [base + ".glb"]:
            size_mb = os.path.getsize(path) / (1024 * 1024)
            report.info.setdefault("files_mb", {})[os.path.basename(path)] = round(size_mb, 2)
            if size_mb > max_mb:
                report.warn(f"{os.path.basename(path)} is {size_mb:.1f} MB; the {kind} limit is {max_mb} MB.")
        print(f"[export_glb] Exported to {out_dir}")

    with open(base + ".report.json", "w", encoding="utf-8") as f:
        json.dump(
            {"name": name, "kind": kind, "sex": sex, "errors": report.errors,
             "warnings": report.warnings, **report.info},
            f, indent=2,
        )
    print(f"[export_glb] LOD0 triangles: {tris0}  (paste into the tracker)")
    print(f"[export_glb] Report: {base}.report.json")

    if report.errors and bpy.app.background and not opts["force"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
