"""Give a base body its always-on base clothes: a fitted T-shirt and knee-length shorts.

Run inside Blender 4.x after skin_groups.py and before make_lod1.py. The clothes are
made from the body's own surface, inside the body mesh, so they follow every
animation exactly and no skin can poke through:

  1. cuts clean hem lines into the body: a crew neck, both sleeves (across the upper
     arm), both legs (above the knee) and the shirt hem at the hips
  2. turns the skin inside those lines into cloth: the faces move to the materials
     `cloth_base_top` / `cloth_base_bottom` (the skin under them is gone, which also
     saves triangles), anatomy is smoothed away, and the surface is pushed out along
     its normals by a few millimetres, more towards the hems so they hang loose
  3. closes every hem with a strip of faces back to the skin (or to the shorts under
     the shirt), so the mesh stays watertight
  4. deletes loose pieces that sit completely under the clothes (underwear meshes)

Weights are the body's own (new hem vertices interpolate them), the rig is untouched.
The two cloth materials are flat colours with a small tiling knit normal map
(`gt_cloth_base_normal`, 128 px, KHR_texture_transform). A dressed base body uses
three texture sources: skin atlas, top, bottom.

  Terminal:
    blender gt_m_body.blend --background --python scripts/blender/add_base_clothes.py -- --object gt_m_body --sex m --save
    Options (after the bare `--`):
      --object NAME   body mesh (default: the active object)
      --sex m|f       which preset in PRESETS to use (default: from the name gt_<sex>_body)
      --save          save the .blend afterwards (background mode only)

Change the cut positions, looseness and colours in PRESETS below. Running it twice on
the same mesh is refused: rebuild the body first (build_fab_body.py does).
"""

import math
import os
import re
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_blender as gt  # noqa: E402

TAG = "add_base_clothes"
SKIN, TOP, BOTTOM = 0, 1, 2
MAT_NAME = {TOP: "cloth_base_top", BOTTOM: "cloth_base_bottom"}

# Lengths in metres, colours linear RGB. *_t are fractions along the bone
# (shoulder -> elbow, hip -> knee). Offsets: how far the cloth sits off the skin.
PRESETS = {
    "m": {
        "top_color": (0.040, 0.043, 0.050), "bottom_color": (0.012, 0.013, 0.017),
        "neck_drop": 0.012,     # collar plane below the Neck joint
        "neck_slope": 0.42,     # collar rises this much per metre towards the back
        "sleeve_t": 0.52, "leg_t": 0.88,
        "hem_below_hips": 0.050,  # shirt hem below the Hips joint
        "top": 0.007, "collar": 0.004, "sleeve_hem": 0.013, "top_hem": 0.015,
        "bottom": 0.007, "waist": 0.004, "leg_hem": 0.017,
        "smooth": 4, "seat_smooth": 18, "chest_smooth": 0,
    },
    "f": {
        "top_color": (0.040, 0.043, 0.050), "bottom_color": (0.012, 0.013, 0.017),
        "neck_drop": 0.002, "neck_slope": 0.28,
        "sleeve_t": 0.50, "leg_t": 0.88,
        "hem_below_hips": 0.045,
        "top": 0.006, "collar": 0.004, "sleeve_hem": 0.011, "top_hem": 0.013,
        "bottom": 0.006, "waist": 0.004, "leg_hem": 0.013,
        "smooth": 5, "seat_smooth": 12, "chest_smooth": 14,
    },
}
SLEEVE_FLARE = 0.10   # the sleeve widens over this distance before its hem
LEG_FLARE = 0.30
TOP_HEM_FLARE = 0.12
COLLAR_RANGE = 0.035
WAIST_RANGE = 0.07
SEAT_HALF_WIDTH = 0.09  # the strip around the midline that gets the extra smoothing
WEAVE_PX = 128
WEAVE_REPEAT = 90.0   # knit tiles across the atlas UV square

ARM_RE = {s: re.compile(rf"^{s}(Arm|ForeArm|Hand)") for s in ("Left", "Right")}
LEG_RE = {s: re.compile(rf"^{s}(UpLeg|Leg|Foot|ToeBase)") for s in ("Left", "Right")}


def parse_args():
    argv = gt.script_args()
    opts = {"object": None, "sex": None, "save": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg in ("--object", "--sex"):
            opts[arg[2:]] = argv[i + 1]; i += 1
        elif arg == "--save":
            opts["save"] = True
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    return opts


class Cuts:
    """The hem planes, from the rig's rest pose (armature space == mesh space after prep_base)."""

    def __init__(self, arm, p):
        b = arm.data.bones
        head = lambda n: b[n].head_local.copy()  # noqa: E731
        self.neck_co = head("Neck") + Vector((0.0, 0.0, -p["neck_drop"]))
        self.neck_no = Vector((0.0, -p["neck_slope"], 1.0)).normalized()  # the body faces -Y
        self.waist_z = head("Hips").z - p["hem_below_hips"]
        self.sleeve, self.leg = {}, {}
        for s in ("Left", "Right"):
            a, e = head(f"{s}Arm"), head(f"{s}ForeArm")
            self.sleeve[s] = (a.lerp(e, p["sleeve_t"]), (e - a).normalized())
            h, k = head(f"{s}UpLeg"), head(f"{s}Leg")
            self.leg[s] = (h.lerp(k, p["leg_t"]), (k - h).normalized())


class Weights:
    """Summed arm-chain and leg-chain weights per side, read from the bmesh deform layer."""

    def __init__(self, obj, bm):
        self.layer = bm.verts.layers.deform.verify()
        self.arm = {s: {g.index for g in obj.vertex_groups if rx.search(g.name)} for s, rx in ARM_RE.items()}
        self.leg = {s: {g.index for g in obj.vertex_groups if rx.search(g.name)} for s, rx in LEG_RE.items()}

    def _sum(self, v, groups):
        return sum(w for g, w in v[self.layer].items() if g in groups)

    def arm_w(self, v, side):
        return self._sum(v, self.arm[side])

    def leg_w(self, v, side):
        return self._sum(v, self.leg[side])

    def any_arm(self, v):
        return self.arm_w(v, "Left") + self.arm_w(v, "Right")


def components(bm):
    """Connected face sets, largest first."""
    seen, comps = set(), []
    for f in bm.faces:
        if f in seen:
            continue
        stack, comp = [f], []
        seen.add(f)
        while stack:
            x = stack.pop()
            comp.append(x)
            for e in x.edges:
                for y in e.link_faces:
                    if y not in seen:
                        seen.add(y)
                        stack.append(y)
        comps.append(comp)
    comps.sort(key=len, reverse=True)
    return comps


def bisect(bm, faces, co, no):
    if not faces:
        return
    geom = set(faces)
    for f in faces:
        geom.update(f.edges)
        geom.update(f.verts)
    bmesh.ops.bisect_plane(bm, geom=list(geom), dist=1e-4, plane_co=co, plane_no=no,
                           clear_inner=False, clear_outer=False)


def cut_hems(bm, cuts, wts):
    """Bisect the main body along every hem plane, each only where it belongs."""
    def main():
        return components(bm)[0]

    near = lambda f, co, r: (f.calc_center_median() - co).length < r  # noqa: E731
    bisect(bm, [f for f in main() if near(f, cuts.neck_co, 0.25)], cuts.neck_co, cuts.neck_no)
    for s in ("Left", "Right"):
        co, no = cuts.sleeve[s]
        bisect(bm, [f for f in main() if near(f, co, 0.16) and all(wts.arm_w(v, s) > 0.5 for v in f.verts)], co, no)
        co, no = cuts.leg[s]
        bisect(bm, [f for f in main() if near(f, co, 0.22) and all(wts.leg_w(v, s) > 0.5 for v in f.verts)], co, no)
    wz = Vector((0.0, 0.0, cuts.waist_z))
    bisect(bm, [f for f in main() if abs(f.calc_center_median().z - cuts.waist_z) < 0.1
                and all(wts.any_arm(v) < 0.5 for v in f.verts)], wz, Vector((0.0, 0.0, 1.0)))


def classify(face, cuts, wts):
    c = face.calc_center_median()
    n = len(face.verts)
    if (c - cuts.neck_co).dot(cuts.neck_no) > 0:
        return SKIN
    for s in ("Left", "Right"):
        if sum(wts.arm_w(v, s) for v in face.verts) / n > 0.5:
            co, no = cuts.sleeve[s]
            return TOP if (c - co).dot(no) < 0 else SKIN
    for s in ("Left", "Right"):
        if sum(wts.leg_w(v, s) for v in face.verts) / n > 0.5:
            co, no = cuts.leg[s]
            if (c - co).dot(no) > 0:
                return SKIN
    return TOP if c.z > cuts.waist_z else BOTTOM


def rebuild_face(bm, face, mapping):
    verts = [mapping.get(v, v) for v in face.verts]
    new = bm.faces.new(verts, face)
    for lo, ln in zip(face.loops, new.loops):
        ln.copy_from(lo)
    bm.faces.remove(face)
    return new


def split_hems(bm, label, normals):
    """Detach each cloth region along its border and bridge the gap with a hem strip.

    Returns (hem verts, strip faces). TOP is processed first, so where shirt and shorts meet
    the shirt gets the new vertices and the shorts keep the originals.
    """
    uv = bm.loops.layers.uv.active
    hem_verts = set()
    strips = set()
    for lab in (TOP, BOTTOM):
        faces = [f for f in bm.faces if f[label] == lab]
        border = []  # (v1, v2, uv1, uv2) in the cloth face's winding
        for f in faces:
            for loop in f.loops:
                others = [o for o in loop.edge.link_faces if o is not f]
                if any(o[label] != lab and o not in strips for o in others):
                    nxt = loop.link_loop_next
                    border.append((loop.vert, nxt.vert, loop[uv].uv.copy(), nxt[uv].uv.copy()))
        if not border:
            continue
        dup = {}
        for v1, v2, _, _ in border:
            for v in (v1, v2):
                if v not in dup:
                    d = bm.verts.new(v.co, v)
                    normals[d] = normals[v]
                    dup[v] = d
        for f in faces:
            if any(v in dup for v in f.verts):
                rebuild_face(bm, f, dup)
        for v1, v2, uv1, uv2 in border:
            quad = bm.faces.new((dup[v2], dup[v1], v1, v2))
            quad[label] = lab
            quad.smooth = True
            # A thin UV sliver next to the cloth edge (degenerate UVs upset normal mapping).
            for loop, co in zip(quad.loops, (uv2, uv1, uv1 + Vector((0.002, 0.002)), uv2 + Vector((0.002, 0.002)))):
                loop[uv].uv = co
            strips.add(quad)
        hem_verts.update(dup.keys())
        hem_verts.update(dup.values())
    # Faces were rebuilt: drop the edges and vertices nothing uses any more.
    bmesh.ops.delete(bm, geom=[e for e in bm.edges if not e.link_faces], context="EDGES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    return {v for v in hem_verts if v.is_valid}, strips


def ramp(x):
    """0..1 smoothstep, clamped."""
    x = max(0.0, min(1.0, x))
    return x * x * (3 - 2 * x)


def offset_amount(v, lab, cuts, wts, p):
    """How far this cloth vertex sits off the skin."""
    co = v.co
    if lab == TOP:
        amount = p["top"]
        # Loose shirt hem over the shorts.
        amount = max(amount, p["top"] + (p["top_hem"] - p["top"]) * ramp(1 - (co.z - cuts.waist_z) / TOP_HEM_FLARE)
                     * (1 - min(1.0, wts.any_arm(v))))
        for s in ("Left", "Right"):
            w = wts.arm_w(v, s)
            if w > 0:
                pc, no = cuts.sleeve[s]
                d = (co - pc).dot(no)  # <= 0 inside the sleeve
                amount = max(amount, p["top"] + (p["sleeve_hem"] - p["top"]) * ramp(1 + d / SLEEVE_FLARE) * min(1.0, w))
        d = -(co - cuts.neck_co).dot(cuts.neck_no)
        k = ramp(1 - d / COLLAR_RANGE)
        return amount * (1 - k) + p["collar"] * k
    amount = p["bottom"]
    for s in ("Left", "Right"):
        w = wts.leg_w(v, s)
        if w > 0:
            pc, no = cuts.leg[s]
            d = (co - pc).dot(no)
            amount = max(amount, p["bottom"] + (p["leg_hem"] - p["bottom"]) * ramp(1 + d / LEG_FLARE) * min(1.0, w))
    k = ramp(1 - (cuts.waist_z - co.z) / WAIST_RANGE)  # flat waistband under the shirt hem
    return amount * (1 - k) + p["waist"] * k


def offset_dir(v, n, lab, cuts, wts):
    """The push direction: the surface normal, turned to lie in the hem's plane near a hem.

    Without this a hem follows every bump of the skin it was cut from and comes out wavy.
    """
    co = v.co
    planes = []  # (plane normal, how close to that hem 0..1)
    if lab == TOP:
        planes.append((Vector((0, 0, 1)), ramp(1 - (co.z - cuts.waist_z) / TOP_HEM_FLARE) * (1 - min(1.0, wts.any_arm(v)))))
        planes.append((cuts.neck_no, ramp(1 + (co - cuts.neck_co).dot(cuts.neck_no) / COLLAR_RANGE)))
        for s in ("Left", "Right"):
            pc, no = cuts.sleeve[s]
            planes.append((no, ramp(1 + (co - pc).dot(no) / SLEEVE_FLARE) * min(1.0, wts.arm_w(v, s))))
    else:
        planes.append((Vector((0, 0, 1)), ramp(1 - (cuts.waist_z - co.z) / WAIST_RANGE)))
        for s in ("Left", "Right"):
            pc, no = cuts.leg[s]
            planes.append((no, ramp(1 + (co - pc).dot(no) / (LEG_FLARE * 0.5)) * min(1.0, wts.leg_w(v, s))))
    d = n.copy()
    for no, k in planes:
        if k > 0:
            d -= no * d.dot(no) * k
    return d.normalized() if d.length > 1e-6 else n


def weave_normal_image(folder):
    """A small tiling knit normal map, made from numbers (no source asset)."""
    name = "gt_cloth_base_normal"
    img = bpy.data.images.get(name)
    if img:
        bpy.data.images.remove(img)
    n = WEAVE_PX
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    f = 2 * math.pi * 8 / n
    height = np.sin(x * f) * np.cos(y * f) * 0.5 + np.sin((x + y) * f * 2) * 0.12
    gx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 1.6
    gy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 1.6
    nz = np.ones_like(height)
    length = np.sqrt(gx * gx + gy * gy + nz * nz)
    px = np.ones((n, n, 4), dtype=np.float32)
    px[..., 0] = -gx / length * 0.5 + 0.5
    px[..., 1] = -gy / length * 0.5 + 0.5
    px[..., 2] = nz / length * 0.5 + 0.5
    img = bpy.data.images.new(name, n, n, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    img.pixels.foreach_set(px.ravel())
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{name}.png")
    img.filepath_raw = path
    img.file_format = "PNG"
    img.save()
    img.source = "FILE"
    img.filepath = path
    img.reload()
    img.pack()
    return img


def cloth_material(name, color, weave):
    old = bpy.data.materials.get(name)
    if old:
        bpy.data.materials.remove(old)
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.88
    bsdf.inputs["Metallic"].default_value = 0.0
    uv = nt.nodes.new("ShaderNodeUVMap")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (WEAVE_REPEAT, WEAVE_REPEAT, 1.0)
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = weave
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.inputs["Strength"].default_value = 0.6
    nt.links.new(uv.outputs["UV"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def add_clothes(obj, sex):
    p = PRESETS[sex]
    arm = gt.armature_of(obj)
    if not arm:
        raise SystemExit(f"[{TAG}] {obj.name} is not skinned to an armature.")
    if any(s.material and s.material.name in MAT_NAME.values() for s in obj.material_slots):
        raise SystemExit(f"[{TAG}] {obj.name} already has base clothes. Rebuild the body first.")
    cuts = Cuts(arm, p)
    tris_before = gt.triangle_count(obj, evaluated=False)

    bm = bmesh.new()
    bm.from_mesh(obj.data)
    wts = Weights(obj, bm)
    cut_hems(bm, cuts, wts)

    label = bm.faces.layers.int.new("gt_cloth")
    comps = components(bm)
    for f in comps[0]:
        f[label] = classify(f, cuts, wts)
    # Loose pieces entirely under the clothes (underwear) go; eyes and the like stay skin.
    removed = 0
    for comp in comps[1:]:
        if all(classify(f, cuts, wts) != SKIN for f in comp):
            removed += len(comp)
            bmesh.ops.delete(bm, geom=comp, context="FACES")
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")

    bm.normal_update()
    normals = {v: v.normal.copy() for v in bm.verts}
    hem_verts, strip_faces = split_hems(bm, label, normals)
    strips = len(strip_faces)

    # Hem strips also touch the vertices they close onto (skin, or the shorts under the
    # shirt), so a vertex takes its label from the ordinary faces around it.
    cloth_verts = {}
    for f in bm.faces:
        if f[label] != SKIN and f not in strip_faces:
            for v in f.verts:
                cloth_verts[v] = f[label]

    # Fabric does not show anatomy: relax the cloth, hems pinned.
    inner = [v for v in cloth_verts if v not in hem_verts]
    for _ in range(p["smooth"]):
        bmesh.ops.smooth_vert(bm, verts=inner, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    # Shorts hang straight between the legs: iron out the crotch and the seat crease.
    seat = [v for v in inner if abs(v.co.x) < SEAT_HALF_WIDTH and wts.any_arm(v) < 0.5
            and (cloth_verts[v] == BOTTOM or v.co.z < cuts.waist_z + TOP_HEM_FLARE)]
    for _ in range(p["seat_smooth"]):
        bmesh.ops.smooth_vert(bm, verts=seat, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    if p["chest_smooth"]:
        b = arm.data.bones
        z0, z1, y_mid = b["Spine1"].head_local.z, b["Neck"].head_local.z, b["Spine2"].head_local.y
        chest = [v for v in inner if cloth_verts[v] == TOP and z0 < v.co.z < z1 and v.co.y < y_mid
                 and wts.any_arm(v) < 0.5]
        for _ in range(p["chest_smooth"]):
            bmesh.ops.smooth_vert(bm, verts=chest, factor=0.5, use_axis_x=True, use_axis_y=True, use_axis_z=True)
    offsets = {v: offset_dir(v, normals[v], lab, cuts, wts) * offset_amount(v, lab, cuts, wts, p)
               for v, lab in cloth_verts.items()}
    for v, lab in cloth_verts.items():
        v.co += offsets[v]

    # Materials.
    folder = bpy.path.abspath("//textures") if bpy.data.filepath else os.path.join(os.getcwd(), "textures")
    weave = weave_normal_image(folder)
    slot = {}
    for lab, color in ((TOP, p["top_color"]), (BOTTOM, p["bottom_color"])):
        slot[lab] = len(obj.data.materials)
        obj.data.materials.append(cloth_material(MAT_NAME[lab], color, weave))
    counts = {TOP: 0, BOTTOM: 0}
    for f in bm.faces:
        if f[label] != SKIN:
            f.material_index = slot[f[label]]
            counts[f[label]] += 1
    bm.faces.layers.int.remove(label)
    bm.normal_update()
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()

    # Skin regions that are now fully covered have no faces left: drop their empty slots.
    used = {poly.material_index for poly in obj.data.polygons}
    for i in reversed(range(len(obj.material_slots))):
        if i not in used:
            gt.log(TAG, f"{obj.material_slots[i].material.name}: fully covered, slot removed")
            obj.data.materials.pop(index=i)
    tris = gt.triangle_count(obj, evaluated=False)
    gt.log(TAG, f"{obj.name}: top {counts[TOP]} faces, bottom {counts[BOTTOM]} faces, {strips} hem faces, "
                f"{removed} covered loose faces removed; triangles {tris_before} -> {tris}")
    return tris


def main():
    opts = parse_args()
    gt.ensure_object_mode()
    obj = bpy.data.objects.get(opts["object"]) if opts["object"] else bpy.context.view_layer.objects.active
    if not obj or obj.type != "MESH":
        raise SystemExit(f"[{TAG}] Pass --object NAME or select the body mesh.")
    sex = opts["sex"]
    if not sex:
        m = re.match(r"^gt_([mf])_body", obj.name)
        sex = m.group(1) if m else None
    if sex not in PRESETS:
        raise SystemExit(f"[{TAG}] Pass --sex m or --sex f.")
    add_clothes(obj, sex)
    if opts["save"] and bpy.app.background:
        bpy.ops.wm.save_mainfile(compress=True)
        gt.log(TAG, f"Saved {bpy.data.filepath}")


if __name__ == "__main__":
    main()
