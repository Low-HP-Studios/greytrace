"""Bake a multi-material character piece into one material with one texture set.

Run inside Blender 4.x after prep_base.py and before skin_groups.py / make_lod1.py.
Made for Character Creator bodies (NoEdge, SWAT Soldier), whose skin is spread over
10+ materials and 4096 px maps that glTF can't use as they are.

  1. deletes faces whose material matches --drop (cornea, eyelash cards, tear line:
     see-through layers that look wrong on an opaque game material)
  2. gives each source material a rectangle in a new atlas UV map. Rectangles are
     sized by the material's surface area (even texel density), with the head and
     eyes boosted (--head-boost) because faces are what players look at
  3. bakes base colour, tangent-space normal, roughness and ambient occlusion from the
     original shaders with Cycles (GPU when available)
     Character Creator "refractive" eyeballs are baked from their colour map directly:
     that shader paints the sclera black on the eyeball and expects the (dropped)
     cornea shell to draw it, which gave black eyes in the game
  4. replaces every material with one Principled BSDF "<object>_mat" using
     <object>_basecolor.jpg, <object>_normal.png and <object>_orm.jpg
     (R occlusion, G roughness, B metal), saved in a "textures" folder next to the
     .blend and packed into it

Then run skin_groups.py (it makes the six skin_* copies of this one material) and
make_lod1.py --replace.

  Terminal:
    blender gt_m_body.blend --background --python scripts/blender/bake_atlas.py -- --object gt_m_body --save
    Options (after the bare `--`):
      --object NAME     mesh to bake (default: the active object)
      --size PX         atlas size (default 2048: the body limit)
      --drop REGEX      material names whose faces are deleted
                        (default "Cornea|Eyelash|Tearline|Occlusion")
      --head-boost F    extra scale for materials matching Head|Eye (default 2.0)
      --samples N       Cycles samples for the AO bake (default 32)
      --tint "REGEX=R,G,B"  multiply the baked colour of matching sources, e.g.
                        "Skin|Nails=0.80,0.62,0.52" for packs whose colour maps are blank
      --cpu             bake on the CPU even when a GPU is available
      --save            save the .blend afterwards (background mode only)
"""

import math
import os
import re
import sys

import bmesh
import bpy
import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gt_blender as gt  # noqa: E402

TAG = "bake_atlas"
PAD = 6  # pixels between atlas rectangles (the bake margin fills them)


def parse_args():
    argv = gt.script_args()
    opts = {"object": None, "size": 2048, "drop": "Cornea|Eyelash|Tearline|Occlusion",
            "head_boost": 2.0, "samples": 32, "cpu": False, "save": False, "tint": None}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg == "--tint":
            rx, _, rgb = argv[i + 1].rpartition("=")
            opts["tint"] = (re.compile(rx), tuple(float(c) for c in rgb.split(",")))
            i += 1
        elif arg in ("--object", "--drop"):
            opts[arg[2:]] = argv[i + 1]; i += 1
        elif arg == "--size":
            opts["size"] = int(argv[i + 1]); i += 1
        elif arg == "--head-boost":
            opts["head_boost"] = float(argv[i + 1]); i += 1
        elif arg == "--samples":
            opts["samples"] = int(argv[i + 1]); i += 1
        elif arg in ("--cpu", "--save"):
            opts[arg[2:]] = True
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    return opts


def source_key(mat_name):
    """skin_torso__Std_Skin_Body -> Std_Skin_Body (region copies share a texture space)."""
    return mat_name.split("__", 1)[1] if "__" in mat_name else mat_name


def drop_faces(obj, pattern):
    if not pattern:
        return 0
    rx = re.compile(pattern)
    bad = {i for i, s in enumerate(obj.material_slots) if s.material and rx.search(s.material.name)}
    if not bad:
        return 0
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    faces = [f for f in bm.faces if f.material_index in bad]
    bmesh.ops.delete(bm, geom=faces, context="FACES")
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context="VERTS")
    bm.to_mesh(obj.data)
    bm.free()
    return len(faces)


def group_faces(obj):
    """{source key: {"faces": [poly indices], "area": m^2, "bbox": (u0, v0, u1, v1)}}."""
    me = obj.data
    uv = me.uv_layers.active.data
    groups = {}
    for p in me.polygons:
        slot = obj.material_slots[p.material_index] if p.material_index < len(obj.material_slots) else None
        key = source_key(slot.material.name) if slot and slot.material else "none"
        g = groups.setdefault(key, {"faces": [], "area": 0.0, "bbox": [math.inf, math.inf, -math.inf, -math.inf],
                                    "mat": slot.material if slot else None})
        g["faces"].append(p.index)
        g["area"] += p.area
        for li in p.loop_indices:
            u, v = uv[li].uv
            b = g["bbox"]
            b[0], b[1], b[2], b[3] = min(b[0], u), min(b[1], v), max(b[2], u), max(b[3], v)
    for g in groups.values():
        b = g["bbox"]
        g["bbox"] = (b[0], b[1], max(b[2], b[0] + 1e-4), max(b[3], b[1] + 1e-4))
    return groups


def shelf_pack(sizes, pad):
    """Pack (w, h) rectangles into the unit square, tallest first. Returns positions or None."""
    order = sorted(range(len(sizes)), key=lambda i: -sizes[i][1])
    pos = [None] * len(sizes)
    x = y = shelf_h = 0.0
    for i in order:
        w, h = sizes[i]
        if w > 1.0:
            return None
        if x + w > 1.0 + 1e-9:
            x, y = 0.0, y + shelf_h + pad
            shelf_h = 0.0
        if y + h > 1.0 + 1e-9:
            return None
        pos[i] = (x, y)
        x += w + pad
        shelf_h = max(shelf_h, h)
    return pos


def layout(groups, size, head_boost):
    """Atlas rectangle (x, y, w, h) in 0..1 for every group, as large as will fit."""
    keys = list(groups)
    base = []
    for k in keys:
        g = groups[k]
        u0, v0, u1, v1 = g["bbox"]
        bw, bh = u1 - u0, v1 - v0
        boost = head_boost if re.search(r"Head|Eye", k) else 1.0
        # Rectangle area proportional to surface area -> even texel density.
        s = math.sqrt(max(g["area"], 1e-8) / (bw * bh)) * boost
        base.append((bw * s, bh * s))
    pad = PAD / size
    lo, hi = 0.0, 100.0
    best = None
    for _ in range(40):
        k = (lo + hi) / 2
        sizes = [(w * k, h * k) for w, h in base]
        pos = shelf_pack(sizes, pad)
        if pos:
            lo, best = k, (sizes, pos)
        else:
            hi = k
    sizes, pos = best
    return {key: (pos[i][0], pos[i][1], sizes[i][0], sizes[i][1]) for i, key in enumerate(keys)}


def make_atlas_uv(obj, groups, rects):
    me = obj.data
    src = me.uv_layers.active
    src_name = src.name
    atlas = me.uv_layers.new(name="atlas")
    src = me.uv_layers[src_name]  # re-fetch: adding a layer invalidates references
    for key, g in groups.items():
        u0, v0, u1, v1 = g["bbox"]
        x, y, w, h = rects[key]
        for fi in g["faces"]:
            for li in me.polygons[fi].loop_indices:
                u, v = src.data[li].uv
                atlas.data[li].uv = (x + (u - u0) / (u1 - u0) * w, y + (v - v0) / (v1 - v0) * h)
    # Bake writes through the active UV map; shaders still read the render-active one.
    me.uv_layers.active = atlas
    src.active_render = True
    return src_name


def setup_cycles(samples, cpu):
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.bake.margin = PAD
    scene.cycles.device = "CPU"
    if cpu:
        return "CPU"
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for kind in ("OPTIX", "CUDA", "HIP", "ONEAPI"):
        try:
            prefs.compute_device_type = kind
        except TypeError:
            continue
        prefs.get_devices()
        gpus = [d for d in prefs.devices if d.type == kind]
        if gpus:
            for d in prefs.devices:
                d.use = d.type == kind
            scene.cycles.device = "GPU"
            return f"{kind} ({gpus[0].name})"
    return "CPU"


def new_image(name, size, non_color):
    img = bpy.data.images.get(name)
    if img:
        bpy.data.images.remove(img)
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
    return img


def bake(obj, image, bake_type, **kw):
    """Bake one pass into image through every material of obj."""
    added = []
    for slot in obj.material_slots:
        mat = slot.material
        if not mat:
            continue
        mat.use_nodes = True
        node = mat.node_tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        mat.node_tree.nodes.active = node
        added.append((mat, node))
    with bpy.context.temp_override(object=obj, active_object=obj, selected_objects=[obj],
                                   selected_editable_objects=[obj]):
        bpy.ops.object.bake(type=bake_type, use_clear=True, margin=PAD, **kw)
    for mat, node in added:
        mat.node_tree.nodes.remove(node)


def flatten_refractive_eyes(obj):
    """Make Character Creator refractive eyeballs bake as plain textured spheres.

    The CC "rl_eye_refractive_shader" draws only the iris on the eyeball and leaves the
    rest black: the white of the eye comes from the see-through cornea shell around it,
    which --drop removes. Baked as it is, the eye ends up black with a grey iris. The
    eyeball's own colour map (sclera, veins, iris, pupil) is complete, so wire it
    straight into the BSDF, with the red sclera pulled towards white outside the iris.
    Returns the names of the materials changed.
    """
    done = []
    for slot in obj.material_slots:
        mat = slot.material
        if not mat or not mat.use_nodes or mat.name in done:
            continue
        nt = mat.node_tree
        group = next((n for n in nt.nodes if n.type == "GROUP" and n.node_tree
                      and re.search(r"eye_refractive", n.node_tree.name)), None)
        bsdf = next((n for n in nt.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not group or not bsdf:
            continue
        sock = group.inputs.get("Cornea Diffuse Map")
        tex = sock.links[0].from_node if sock and sock.links else None
        if not tex or tex.type != "TEX_IMAGE" or not tex.image:
            gt.log(TAG, f"warning: {mat.name} uses the refractive eye shader but has no colour map; left as is")
            continue
        iris_r = group.inputs["Iris Radius"].default_value if "Iris Radius" in group.inputs else 0.156
        # Mask: 0 inside the iris, 1 on the sclera (distance from the UV centre).
        uv = nt.nodes.new("ShaderNodeUVMap")
        dist = nt.nodes.new("ShaderNodeVectorMath"); dist.operation = "DISTANCE"
        dist.inputs[1].default_value = (0.5, 0.5, 0.0)
        ramp = nt.nodes.new("ShaderNodeMapRange")
        ramp.inputs["From Min"].default_value = iris_r
        ramp.inputs["From Max"].default_value = iris_r + 0.04
        white = nt.nodes.new("ShaderNodeHueSaturation")
        white.inputs["Saturation"].default_value = 0.45
        white.inputs["Value"].default_value = 1.15
        mix = nt.nodes.new("ShaderNodeMix"); mix.data_type = "RGBA"
        nt.links.new(uv.outputs["UV"], dist.inputs[0])
        nt.links.new(dist.outputs["Value"], ramp.inputs["Value"])
        nt.links.new(tex.outputs["Color"], white.inputs["Color"])
        nt.links.new(ramp.outputs["Result"], mix.inputs["Factor"])
        nt.links.new(tex.outputs["Color"], mix.inputs["A"])
        nt.links.new(white.outputs["Color"], mix.inputs["B"])
        nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
        done.append(mat.name)
    return done


def tint_rects(image, rects, rx, rgb):
    """Multiply the baked colour of every atlas rectangle whose source matches rx by rgb.

    For packs that ship blank colour maps (the NoEdge character): the shader still
    bakes shading detail in grey, and this turns it into a skin tone.
    """
    size = image.size[0]
    px = np.empty(size * size * 4, dtype=np.float32)
    image.pixels.foreach_get(px)
    px = px.reshape(size, size, 4)
    pad = PAD
    tinted = []
    for key, (x, y, w, h) in rects.items():
        if rx.search(key):
            x0, y0 = max(0, int(x * size) - pad), max(0, int(y * size) - pad)
            x1, y1 = min(size, int((x + w) * size) + pad), min(size, int((y + h) * size) + pad)
            px[y0:y1, x0:x1, :3] *= np.array(rgb, dtype=np.float32)
            tinted.append(key)
    image.pixels.foreach_set(px.ravel())
    image.update()
    gt.log(TAG, f"Tinted {', '.join(tinted) or 'nothing'} by {rgb}")


def gltf_output_group():
    """Node group the glTF exporter reads ambient occlusion from."""
    ng = bpy.data.node_groups.get("glTF Material Output")
    if ng:
        return ng
    ng = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    ng.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")
    ng.nodes.new("NodeGroupInput")
    return ng


def build_material(name, base, normal, orm):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    t_base = nt.nodes.new("ShaderNodeTexImage"); t_base.image = base
    t_norm = nt.nodes.new("ShaderNodeTexImage"); t_norm.image = normal
    t_orm = nt.nodes.new("ShaderNodeTexImage"); t_orm.image = orm
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(t_base.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_norm.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(t_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])
    gltf = nt.nodes.new("ShaderNodeGroup")
    gltf.node_tree = gltf_output_group()
    nt.links.new(sep.outputs["Red"], gltf.inputs["Occlusion"])
    for i, n in enumerate((t_base, t_norm, t_orm)):
        n.location = (-700, 300 - i * 300)
    return mat


def save_image(img, folder, jpeg=False):
    """Save next to the .blend and pack. Colour/ORM as JPEG q90 (small GLB), normals as PNG."""
    os.makedirs(folder, exist_ok=True)
    ext, fmt = ("jpg", "JPEG") if jpeg else ("png", "PNG")
    path = os.path.join(folder, f"{img.name}.{ext}")
    img.filepath_raw = path
    img.file_format = fmt
    try:
        img.save(quality=90)
    except TypeError:  # older Blender: no quality argument
        img.save()
    # Reload so the packed bytes are the compressed file (the glTF exporter keeps JPEGs as JPEG).
    img.source = "FILE"
    img.filepath = path
    img.reload()
    img.pack()
    return path


def main():
    opts = parse_args()
    gt.ensure_object_mode()
    obj = bpy.data.objects.get(opts["object"]) if opts["object"] else bpy.context.view_layer.objects.active
    if not obj or obj.type != "MESH":
        raise SystemExit(f"[{TAG}] Pass --object NAME or select the mesh.")
    if not obj.data.uv_layers:
        raise SystemExit(f"[{TAG}] {obj.name} has no UV map.")
    arm = gt.armature_of(obj)
    if arm:
        arm.data.pose_position = "REST"

    dropped = drop_faces(obj, opts["drop"])
    eyes = flatten_refractive_eyes(obj)
    if eyes:
        gt.log(TAG, f"Refractive eye shader on {', '.join(eyes)}: baking the eyeball colour map directly")
    groups = group_faces(obj)
    rects = layout(groups, opts["size"], opts["head_boost"])
    gt.log(TAG, f"{obj.name}: dropped {dropped} faces; {len(groups)} texture sources -> one {opts['size']}px atlas")
    for key in sorted(rects, key=lambda k: -rects[k][2] * rects[k][3]):
        x, y, w, h = rects[key]
        gt.log(TAG, f"  {key:28s} {round(w * opts['size'])}x{round(h * opts['size'])} px")
    src_uv = make_atlas_uv(obj, groups, rects)

    device = setup_cycles(opts["samples"], opts["cpu"])
    gt.log(TAG, f"Baking on {device}")
    size = opts["size"]
    base = new_image(f"{obj.name}_basecolor", size, False)
    normal = new_image(f"{obj.name}_normal", size, True)
    rough = new_image(f"{obj.name}_rough_tmp", size, True)
    ao = new_image(f"{obj.name}_ao_tmp", size, True)
    bpy.context.scene.cycles.samples = 1
    bake(obj, base, "DIFFUSE", pass_filter={"COLOR"})
    if opts["tint"]:
        tint_rects(base, rects, *opts["tint"])
    bake(obj, normal, "NORMAL", normal_space="TANGENT")
    bake(obj, rough, "ROUGHNESS")
    bpy.context.scene.cycles.samples = opts["samples"]
    bake(obj, ao, "AO")

    # ORM: R occlusion, G roughness, B metal (skin and cloth: 0).
    orm = new_image(f"{obj.name}_orm", size, True)
    n = size * size * 4
    r_px = np.empty(n, dtype=np.float32)
    a_px = np.empty(n, dtype=np.float32)
    rough.pixels.foreach_get(r_px)
    ao.pixels.foreach_get(a_px)
    px = np.zeros(n, dtype=np.float32)
    px[0::4] = a_px[0::4]
    px[1::4] = r_px[0::4]
    px[3::4] = 1.0
    orm.pixels.foreach_set(px)
    orm.update()
    bpy.data.images.remove(rough)
    bpy.data.images.remove(ao)

    folder = bpy.path.abspath("//textures") if bpy.data.filepath else os.path.join(os.getcwd(), "textures")
    for img, jpeg in ((base, True), (normal, False), (orm, True)):
        gt.log(TAG, f"Saved {save_image(img, folder, jpeg)}")

    # One material, one UV map.
    mat = build_material(f"{obj.name}_mat", base, normal, orm)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    obj.data.polygons.foreach_set("material_index", [0] * len(obj.data.polygons))
    obj.data.uv_layers.remove(obj.data.uv_layers[src_uv])
    obj.data.uv_layers["atlas"].name = "UVMap"
    obj.data.uv_layers["UVMap"].active_render = True
    if arm:
        arm.data.pose_position = "POSE"
    bpy.context.scene.render.engine = "BLENDER_EEVEE_NEXT"
    gt.log(TAG, f"{obj.name} now uses one material ({mat.name}). Next: skin_groups.py, make_lod1.py --replace.")

    if opts["save"] and bpy.app.background:
        for orphan in [m for m in bpy.data.materials if m.users == 0]:
            bpy.data.materials.remove(orphan)
        # The source maps are baked in now; packs often fake-user them, so purge misses them.
        keep = {base.name, normal.name, orm.name}
        for img in [i for i in bpy.data.images if i.name not in keep]:
            bpy.data.images.remove(img)
        bpy.ops.outliner.orphans_purge(do_recursive=True)
        bpy.ops.wm.save_mainfile(compress=True)
        gt.log(TAG, f"Saved {bpy.data.filepath}")


if __name__ == "__main__":
    main()
