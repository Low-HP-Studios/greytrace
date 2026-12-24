"""Check a Greytrace gun or optic against the specs and export it as GLB.

Run inside Blender 4.x. Specs: the "Greytrace — Gun Model Phase" doc.

Layout: one root object per file, named exactly like the file without ".glb",
with everything else parented under it:
  gt_wpn_kestrel        first-person gun (meshes, part_* objects, socket_* empties)
  gt_wpn_kestrel_tp     third-person gun (simpler meshes, sockets only)
  gt_opt_dot            optic (meshes plus a sight_eye empty)
The root can be an Empty or the main mesh. Its origin sits on the grip, the
barrel points along -Y, Z is up.

  From the Text Editor: select the root(s), press Run Script. Files land in an
  "exports" folder next to the .blend.

  From a terminal:
    blender guns.blend --background --python scripts/blender/export_weapon_glb.py -- \
        --roots gt_wpn_kestrel,gt_wpn_kestrel_tp
    Options (after the bare `--`):
      --roots A,B   roots to export (default: the selected objects that are roots)
      --out DIR     output folder (default: <blend folder>/exports)
      --force       export even when checks fail (the report keeps the errors)

Every export writes <name>.report.json beside the GLB with triangle counts,
textures, sockets and any errors or warnings.
"""

import json
import os
import re
import sys

import bpy
from mathutils import Vector

# Mirrors src/game/weapons/catalog.ts: gun id -> class.
GUN_CLASS = {
    "wren": "sidearm", "hornet": "sidearm", "anvil": "sidearm", "lancer": "sidearm",
    "viper": "smg", "hush": "smg", "breach": "shotgun",
    "arc": "rifle", "forge": "rifle", "tally": "rifle",
    "pike": "sniper", "kestrel": "sniper", "grinder": "heavy",
}
OPTICS = {"dot", "holo", "2x", "3x", "8x"}

NAME_RE = re.compile(r"^gt_(?:wpn_(?P<gun>[a-z]+)(?P<tp>_tp)?|opt_(?P<optic>[a-z0-9]+))$")

TRI_BUDGET_FP = {
    "sidearm": 8000, "smg": 10000, "shotgun": 10000,
    "rifle": 12000, "sniper": 15000, "heavy": 15000,
}
TP_RATIO = 0.3
TRI_BUDGET_OPTIC = {"dot": 1500, "holo": 1500, "2x": 3000, "3x": 3000, "8x": 3000}

MAX_TEXTURE_PX = {"fp": 2048, "tp": 1024, "optic": 1024}
MAX_FILE_MB = {"fp": 4, "tp": 1, "optic": 1.5}
MAX_MATERIALS = 2  # one per gun, plus a lens if it needs its own

# Rough overall length (m) per class, to catch unit or scale mistakes.
LENGTH_RANGE_M = {
    "sidearm": (0.15, 0.45), "smg": (0.4, 0.85), "shotgun": (0.7, 1.2),
    "rifle": (0.7, 1.15), "sniper": (0.95, 1.45), "heavy": (0.85, 1.35),
}

# On a part that only a reload shows, such as a speedloader: its tiny scale is meant (make_review_guns.py, HIDDEN_SCALE).
HIDDEN_PROPERTY = "gt_hidden"

SOCKETS_FP = ["socket_optic", "socket_muzzle", "socket_mag", "socket_hand_l", "socket_eject"]
SOCKETS_TP = ["socket_muzzle", "socket_hand_l", "socket_optic"]
SOCKETS_OPTIC = ["sight_eye"]


def required_parts(gun):
    parts = {"part_trigger", "part_mag", "part_bolt"}
    if gun == "anvil":
        parts -= {"part_mag", "part_bolt"}
        parts.add("part_cylinder")
    if gun == "breach":
        parts.discard("part_bolt")
        parts.add("part_pump")
    return sorted(parts)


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
    opts = {"roots": None, "out": None, "force": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--roots":
            opts["roots"] = [s for s in argv[i + 1].split(",") if s]
            i += 1
        elif arg == "--out":
            opts["out"] = argv[i + 1]
            i += 1
        elif arg == "--force":
            opts["force"] = True
        else:
            raise SystemExit(f"[export_weapon] Unknown option {arg!r}")
        i += 1
    return opts


def collect_roots(opts):
    if opts["roots"]:
        roots = []
        for name in opts["roots"]:
            obj = bpy.data.objects.get(name)
            if not obj:
                raise SystemExit(f"[export_weapon] No object named {name!r}")
            roots.append(obj)
        return roots
    roots = [o for o in bpy.context.selected_objects if NAME_RE.match(o.name)]
    if not roots:
        raise SystemExit(
            "[export_weapon] Select a root named like gt_wpn_kestrel, gt_wpn_kestrel_tp "
            "or gt_opt_dot (or pass --roots)."
        )
    return roots


def descendants(root):
    out = []
    stack = list(root.children)
    while stack:
        obj = stack.pop()
        out.append(obj)
        stack.extend(obj.children)
    return out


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


def base_name(name):
    """Socket and part names may carry Blender's .001 suffix; compare without it."""
    return re.sub(r"\.\d{3}$", "", name)


def check_root(root, report):
    if root.parent:
        report.error(f"{root.name}: the root must not have a parent.")
    if root.location.length > 1e-4:
        report.error(f"{root.name}: root is at {tuple(round(v, 3) for v in root.location)}; put it at the origin.")
    if any(abs(r) > 1e-4 for r in root.rotation_euler):
        report.error(f"{root.name}: root rotation is not applied (Ctrl+A).")
    if any(abs(s - 1.0) > 1e-4 for s in root.scale):
        report.error(f"{root.name}: root scale is not 1 (Ctrl+A).")


def check_meshes(meshes, report):
    for obj in meshes:
        if any(abs(s - 1.0) > 1e-4 for s in obj.scale) and not obj.get(HIDDEN_PROPERTY):
            report.error(f"{obj.name}: scale is {tuple(round(s, 4) for s in obj.scale)}; apply scale (Ctrl+A).")
        if not obj.data.uv_layers:
            report.error(f"{obj.name}: no UV map.")
        if any(m.type == "ARMATURE" for m in obj.modifiers):
            report.warn(f"{obj.name}: has an Armature modifier; guns are not skinned, remove it.")


def gltf_kwargs(filepath):
    wanted = {
        "filepath": filepath,
        "export_format": "GLB",
        "use_selection": True,
        "export_apply": True,
        "export_yup": True,
        "export_texcoords": True,
        "export_normals": True,
        "export_tangents": False,
        "export_materials": "EXPORT",
        "export_image_format": "AUTO",
        "export_skins": False,
        "export_animations": False,
        "export_cameras": False,
        "export_lights": False,
        "export_extras": False,
        "export_draco_mesh_compression_enable": False,
    }
    known = set(bpy.ops.export_scene.gltf.get_rna_type().properties.keys())
    return {k: v for k, v in wanted.items() if k in known}


def export(objs, filepath):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objs:
        obj.hide_set(False)
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    bpy.ops.export_scene.gltf(**gltf_kwargs(filepath))


def process(root, opts):
    name = root.name
    m = NAME_RE.match(name)
    report = Report()
    if not m:
        raise SystemExit(f"[export_weapon] {name!r} is not named gt_wpn_<gun>[_tp] or gt_opt_<type>.")

    gun, optic = m.group("gun"), m.group("optic")
    if gun:
        if gun not in GUN_CLASS:
            raise SystemExit(f"[export_weapon] Unknown gun {gun!r}; expected one of {', '.join(sorted(GUN_CLASS))}.")
        variant = "tp" if m.group("tp") else "fp"
        gun_class = GUN_CLASS[gun]
    else:
        if optic not in OPTICS:
            raise SystemExit(f"[export_weapon] Unknown optic {optic!r}; expected one of {', '.join(sorted(OPTICS))}.")
        variant = "optic"
        gun_class = None

    objs = [root, *descendants(root)]
    meshes = [o for o in objs if o.type == "MESH"]
    names = {base_name(o.name) for o in objs}
    print(f"[export_weapon] {name}  ({variant}, {len(meshes)} meshes, {len(objs) - len(meshes)} other objects)")

    if abs(bpy.context.scene.unit_settings.scale_length - 1.0) > 1e-6:
        report.warn("Scene unit scale is not 1.0; 1 Blender unit must equal 1 m.")
    if not meshes:
        report.error("No meshes under the root.")
    check_root(root, report)
    check_meshes(meshes, report)

    # Sockets and moving parts.
    sockets = {"fp": SOCKETS_FP, "tp": SOCKETS_TP, "optic": SOCKETS_OPTIC}[variant]
    missing_sockets = [s for s in sockets if s not in names]
    if missing_sockets:
        report.error(f"Missing empties: {', '.join(missing_sockets)}.")
    for obj in objs:
        n = base_name(obj.name)
        if (n.startswith("socket_") or n.startswith("sight_")) and n != "sight_glass" and obj.type != "EMPTY":
            report.warn(f"{obj.name}: sockets should be Empties, not {obj.type.lower()} objects.")
    if variant == "fp":
        missing_parts = [p for p in required_parts(gun) if p not in names]
        if missing_parts:
            report.error(f"Missing moving parts (separate objects): {', '.join(missing_parts)}.")
    report.info["sockets"] = sorted(n for n in names if n.startswith(("socket_", "sight_")))
    report.info["parts"] = sorted(n for n in names if n.startswith("part_"))

    # Orientation and size.
    if meshes:
        lo, hi = world_bounds(meshes)
        length = hi.y - lo.y
        report.info["length_m"] = round(length, 3)
        muzzle = next((o for o in objs if base_name(o.name) == "socket_muzzle"), None)
        if muzzle and muzzle.matrix_world.translation.y > 0:
            report.error("socket_muzzle is on +Y; the barrel must point along -Y.")
        if gun_class:
            low, high = LENGTH_RANGE_M[gun_class]
            if not low <= length <= high:
                report.warn(
                    f"Gun is {length:.2f} m long along Y; a {gun_class} is usually {low}-{high} m. "
                    "Check the scale and that the barrel runs along Y."
                )

    # Triangle budget.
    if variant == "optic":
        budget = TRI_BUDGET_OPTIC[optic]
    elif variant == "tp":
        budget = int(TRI_BUDGET_FP[gun_class] * TP_RATIO)
    else:
        budget = TRI_BUDGET_FP[gun_class]
    tris = triangle_count(meshes) if meshes else 0
    report.info["tris"] = tris
    report.info["tri_budget"] = budget
    if tris > budget:
        report.error(f"{tris} triangles; the budget is {budget}.")

    # Materials and textures.
    materials, images = materials_and_images(meshes)
    report.info["materials"] = sorted(materials)
    most = 3 if variant == "optic" else MAX_MATERIALS
    if len(materials) > most:
        report.warn(f"{len(materials)} materials; keep it to 1 (an optic: one more for the glass and one for a front lens).")
    max_px = MAX_TEXTURE_PX[variant]
    report.info["textures"] = {}
    for img in images.values():
        w, h = img.size
        report.info["textures"][img.name] = [w, h]
        if max(w, h) > max_px:
            report.error(f"Texture {img.name} is {w}x{h}; the limit here is {max_px}px.")
    if not images:
        report.warn("No image textures found; it will export with flat material colours.")

    # Export.
    out_dir = opts["out"] or bpy.path.abspath("//exports")
    if not out_dir or out_dir.startswith("//"):
        raise SystemExit("[export_weapon] Save the .blend first, or pass --out DIR.")
    os.makedirs(out_dir, exist_ok=True)
    base = os.path.join(out_dir, name)

    if report.errors and not opts["force"]:
        print(f"[export_weapon] {len(report.errors)} error(s); {name} not exported. Fix them or pass --force.")
    else:
        export(objs, base + ".glb")
        size_mb = os.path.getsize(base + ".glb") / (1024 * 1024)
        report.info["file_mb"] = round(size_mb, 2)
        if size_mb > MAX_FILE_MB[variant]:
            report.warn(f"{name}.glb is {size_mb:.1f} MB; the limit is {MAX_FILE_MB[variant]} MB.")
        print(f"[export_weapon] Exported {name}.glb to {out_dir}")

    with open(base + ".report.json", "w", encoding="utf-8") as f:
        json.dump(
            {"name": name, "variant": variant, "class": gun_class, "errors": report.errors,
             "warnings": report.warnings, **report.info},
            f, indent=2,
        )
    print(f"[export_weapon] {name}: {tris} / {budget} triangles. Report: {base}.report.json")
    return not report.errors


def main():
    opts = parse_args()
    if bpy.context.object and bpy.context.object.mode != "OBJECT":
        bpy.ops.object.mode_set(mode="OBJECT")
    roots = collect_roots(opts)
    ok = all([process(root, opts) for root in roots])
    if not ok and bpy.app.background and not opts["force"]:
        sys.exit(1)


if __name__ == "__main__":
    main()
