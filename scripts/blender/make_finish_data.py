"""Make the per-gun data the weapon finishes need (src/game/weapons/finishes/).

A finish is drawn by a shader over the gun's own baked textures, so it needs to know two
things the baked GLB no longer says:

  * which part of the gun a vertex belongs to (receiver, grip, barrel, rail, ...), and
  * how far each texel is from the nearest outer edge, for crisp edge wear and for lines
    that follow the outline of a panel.

Both come from the generator that made the guns (make_review_guns.py). The gun is built
again (shape and UVs only, nothing is baked), every vertex of the shipped GLB is matched to
it by position and UV, and the edge distance is rasterised into the gun's UV layout. The
GLBs are not changed. A gun whose shape no longer matches is reported and left out.

  blender --background --factory-startup --python scripts/blender/make_finish_data.py -- [--gun arc,wren]

Writes to public/assets/weapons/finishes/:
  gt_fin_<model>.webp edge distance, 0..EDGE_RANGE_MM mm over the grey range
  zones.json          per GLB: "meshes", run-length zones over the vertices of each mesh
                      [zone, count, ...]; "receiver", the rear and front end of a gun's
                      receiver along the barrel in mm (its stock may share the zone)

zones.json is rewritten for the guns that were built; others keep their entry.
"""

import json
import math
import os
import struct
import sys

import bmesh
import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gt_blender as gt  # noqa: E402
import make_review_guns as mg  # noqa: E402

TAG = "finish_data"
WEAPONS = os.path.join(mg.REPO, "public", "assets", "weapons")
OUT = os.path.join(WEAPONS, "finishes")
SIZE = 1024
EDGE_RANGE_MM = 8.0
DILATE_PX = 8
WEBP_QUALITY = 86

# Keep in step with FINISH_ZONES in src/game/weapons/finishes/zones.ts.
ZONES = ["factory", "shell", "guard", "rail", "barrel", "furniture", "grip", "mag", "action", "accent", "optic"]
ROLE_ZONE = {
    "upper": "shell", "lower": "shell", "slide": "shell", "body": "optic",
    "handguard": "guard",
    "rail": "rail", "rail_hg": "rail", "mount": "rail",
    "barrel": "barrel", "muzzle": "barrel",
    "stock": "furniture", "cheek": "furniture", "handstop": "furniture", "frame": "furniture",
    "grip": "grip", "grip_tex": "grip",
    "mag": "mag", "mag_base": "mag",
    "steel": "action", "small": "action", "knob": "action", "trigger": "action",
    "accent": "accent",
    "butt": "factory", "cavity": "factory", "dot": "factory", "rubber": "factory", "sight": "factory",
}
# Roles name a material; on these moving parts another zone fits better.
PART_ZONE = {
    "part_mag": {"barrel": "mag", "action": "mag"},
    "part_cylinder": {"shell": "action", "barrel": "action"},
}
# An accent on the centre line and this high is a front sight's dot or bead (mm):
# it keeps the factory colour, since a finish must never change the sights.
SIGHT_DOT_HALF_WIDTH, SIGHT_DOT_HEIGHT = 3.1, 20.0
# Posts that carry a sight are part of the sight picture and keep the factory colour too.
# Boxes in the generator's own (x, u, v) mm: half width, rear, front, bottom, top.
SIGHT_TOWERS = {
    "gt_wpn_grinder": [(6.0, -16.0, 11.0, 39.0, 62.6), (4.5, 586.0, 600.0, 28.0, 62.6)],
}
RECEIVER_ROLES = [mg.ROLES.index("upper"), mg.ROLES.index("slide")]


def zone_of(role, part):
    zone = ROLE_ZONE[mg.ROLES[role]]
    return PART_ZONE.get(part, {}).get(zone, zone)


def in_sight_tower(name, corner):
    """Whether a face corner (Blender metres, gun space) belongs to a post under a sight."""
    x = abs(corner.x) / mg.MM
    u = mg.ORIGIN[0] - corner.y / mg.MM
    v = mg.ORIGIN[1] + corner.z / mg.MM
    e = 0.01
    return any(x < half + e and rear - e < u < front + e and bottom - e < v < top + e
               for half, rear, front, bottom, top in SIGHT_TOWERS.get(name, ()))


def receiver_span(obj):
    """Rear and front end of the receiver along the barrel (mm, gun space), or None for an optic."""
    me = obj.data
    role = me.attributes["gt_role"].data
    along = [-me.vertices[i].co.y / mg.MM for p in me.polygons if role[p.index].value in RECEIVER_ROLES for i in p.vertices]
    return [round(min(along), 1), round(max(along), 1)] if along else None


def read_glb(path):
    with open(path, "rb") as f:
        data = f.read()
    n = struct.unpack("<I", data[12:16])[0]
    doc = json.loads(data[20:20 + n])
    o = 20 + n
    m = struct.unpack("<I", data[o:o + 4])[0]
    return doc, data[o + 8:o + 8 + m]


def accessor(doc, blob, index):
    a = doc["accessors"][index]
    v = doc["bufferViews"][a["bufferView"]]
    kind = {5126: "<f4", 5123: "<u2", 5125: "<u4", 5121: "u1"}[a["componentType"]]
    width = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}[a["type"]]
    offset = v.get("byteOffset", 0) + a.get("byteOffset", 0)
    return np.frombuffer(blob, kind, a["count"] * width, offset).reshape(-1, width)


def outer_edges(bm):
    """Per connected piece: its convex sharp edges as (a, b) arrays, and each face's piece."""
    piece = {}
    edges = []
    for start in bm.faces:
        if start.index in piece:
            continue
        pid = len(edges)
        found = {}
        stack = [start]
        piece[start.index] = pid
        while stack:
            f = stack.pop()
            for e in f.edges:
                if e.index not in found:
                    sharp = len(e.link_faces) == 2 and e.calc_face_angle(0.0) > math.radians(mg.SHARP_DEG)
                    found[e.index] = (e.verts[0].co[:], e.verts[1].co[:]) if sharp and e.is_convex else None
                for other in e.link_faces:
                    if other.index not in piece:
                        piece[other.index] = pid
                        stack.append(other)
        segs = [s for s in found.values() if s]
        edges.append(np.array(segs, dtype=np.float64) if segs else np.zeros((0, 2, 3)))
    return piece, edges


def segment_distance(points, segs):
    """Distance from each point to the nearest segment, in blocks to bound the memory."""
    best = np.full(len(points), np.inf)
    a, b = segs[:, 0], segs[:, 1]
    ab = b - a
    len2 = np.maximum((ab * ab).sum(1), 1e-18)
    block = max(1, 4_000_000 // max(1, len(segs)))
    for i in range(0, len(points), block):
        ap = points[i:i + block, None, :] - a[None]
        t = np.clip((ap * ab[None]).sum(2) / len2[None], 0.0, 1.0)
        d = ap - t[..., None] * ab[None]
        best[i:i + block] = np.sqrt((d * d).sum(2).min(1))
    return best


def edge_map(obj):
    """Rasterise the distance to the nearest outer edge (metres) into UV space, row 0 = v 0."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    bm.faces.ensure_lookup_table()
    piece, edges = outer_edges(bm)
    uv_layer = bm.loops.layers.uv.active
    pts = [[] for _ in edges]
    where = [[] for _ in edges]
    for f in bm.faces:
        uv = np.array([l[uv_layer].uv[:] for l in f.loops]) * SIZE - 0.5
        co = np.array([l.vert.co[:] for l in f.loops])
        lo = np.maximum(np.floor(uv.min(0)).astype(int) - 1, 0)
        hi = np.minimum(np.ceil(uv.max(0)).astype(int) + 1, SIZE - 1)
        xs, ys = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        p = np.stack([xs.ravel(), ys.ravel()], 1).astype(np.float64)
        d1, d2, dp = uv[1] - uv[0], uv[2] - uv[0], p - uv[0]
        det = d1[0] * d2[1] - d1[1] * d2[0]
        if abs(det) < 1e-9:
            continue
        s = (dp[:, 0] * d2[1] - dp[:, 1] * d2[0]) / det
        t = (d1[0] * dp[:, 1] - d1[1] * dp[:, 0]) / det
        # Half a texel of slack so thin triangles still fill their texels.
        slack = 0.75 / max(1e-6, math.sqrt(abs(det)))
        ok = (s >= -slack) & (t >= -slack) & (s + t <= 1 + slack)
        if not ok.any():
            continue
        s, t = np.clip(s[ok], 0, 1), np.clip(t[ok], 0, 1)
        pid = piece[f.index]
        pts[pid].append(co[0] + s[:, None] * (co[1] - co[0]) + t[:, None] * (co[2] - co[0]))
        where[pid].append(p[ok].astype(int))
    bm.free()
    out = np.full((SIZE, SIZE), np.nan)
    for pid, segs in enumerate(edges):
        if not pts[pid]:
            continue
        q = np.concatenate(pts[pid])
        w = np.concatenate(where[pid])
        d = segment_distance(q, segs) if len(segs) else np.full(len(q), 1.0)
        cur = out[w[:, 1], w[:, 0]]
        out[w[:, 1], w[:, 0]] = np.fmin(cur, d)
    for _ in range(DILATE_PX):
        hole = np.isnan(out)
        acc, cnt = np.zeros_like(out), np.zeros_like(out)
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0), (1, 1), (1, -1), (-1, 1), (-1, -1)):
            r = np.roll(out, (dy, dx), (0, 1))
            good = ~np.isnan(r)
            acc[good] += r[good]
            cnt[good] += 1
        fill = hole & (cnt > 0)
        out[fill] = acc[fill] / cnt[fill]
    return np.nan_to_num(out, nan=EDGE_RANGE_MM * mg.MM)


def save_grey(values, path):
    """values: SIZE x SIZE in 0..1, row 0 at the bottom (Blender's own row order)."""
    img = bpy.data.images.new("gt_fin", SIZE, SIZE, alpha=False, float_buffer=False)
    img.colorspace_settings.name = "Non-Color"
    px = np.ones((SIZE, SIZE, 4), dtype=np.float32)
    px[..., :3] = values[..., None]
    img.pixels.foreach_set(px.ravel())
    img.filepath_raw = path
    img.file_format = "WEBP"
    img.save(quality=WEBP_QUALITY)
    bpy.data.images.remove(img)


def match_zones(name, meshes):
    """Zone per vertex of the shipped GLB, run-length coded; None if the shapes differ."""
    path = os.path.join(WEAPONS, f"{name}.glb")
    doc, blob = read_glb(path)
    built = {o.name: o for o in meshes}
    result, worst, mixed, dots, towers = {}, 0.0, 0, 0, 0
    for node in doc["nodes"]:
        if "mesh" not in node:
            continue
        prims = doc["meshes"][node["mesh"]]["primitives"]
        obj = built.get(node["name"])
        if obj is None or len(prims) != 1:
            continue  # lens and reticle meshes have no finish
        attrs = prims[0]["attributes"]
        pos = accessor(doc, blob, attrs["POSITION"]).astype(np.float64)
        uv = accessor(doc, blob, attrs["TEXCOORD_0"]).astype(np.float64)
        me = obj.data
        role = me.attributes["gt_role"].data
        layer = me.uv_layers.active.data
        rows, roles, tower = [], [], []
        for poly in me.polygons:
            on_tower = all(in_sight_tower(name, me.vertices[i].co + obj.location) for i in poly.vertices)
            for li in poly.loop_indices:
                c, t = me.vertices[me.loops[li].vertex_index].co, layer[li].uv
                rows.append((c.x, c.z, -c.y, t.x, 1.0 - t.y))
                roles.append(role[poly.index].value)
                tower.append(on_tower)
        rows, roles = np.array(rows), np.array(roles)
        want = np.concatenate([pos, uv], 1)
        zones = np.zeros(len(want), dtype=int)
        for i in range(0, len(want), 256):
            d = np.abs(want[i:i + 256, None, :] - rows[None]).max(2)
            near = d.argmin(1)
            gap = d[np.arange(len(near)), near]
            worst = max(worst, float(gap.max()))
            zones[i:i + 256] = [ZONES.index(zone_of(roles[k], node["name"])) for k in near]
            for row, k in enumerate(near):
                if tower[k]:
                    zones[i + row] = 0
                    towers += 1
                x, y = want[i + row, :2] / mg.MM
                if zones[i + row] == ZONES.index("accent") and abs(x) < SIGHT_DOT_HALF_WIDTH and y > SIGHT_DOT_HEIGHT:
                    zones[i + row] = 0
                    dots += 1
                touching = {zone_of(r, node["name"]) for r in roles[d[row] < 1e-5]}
                mixed += len(touching) > 1
        runs = []
        for z in zones:
            if runs and runs[-2] == z:
                runs[-1] += 1
            else:
                runs += [int(z), 1]
        result[node["name"]] = runs
    gt.log(TAG, f"{name}: match error {worst:.2e}, {mixed} vertices shared by two zones, {dots} in sight dots, {towers} on sight towers")
    return result if worst < 1e-4 else None


def build(gun, variant):
    mg.reset_scene()
    _, sopts = mg.style_defs("a")
    g = mg.BUILDERS[gun](dict(sopts, variant=variant or "v1"))
    mats = [bpy.data.materials.new(f"r_{r}") for r in mg.ROLES]
    obj, part_names = mg.assemble(g, mats)
    me = obj.data
    role = me.attributes.new("gt_role", "INT", "FACE")
    role.data.foreach_set("value", [p.material_index for p in me.polygons])
    distance = edge_map(obj)
    receiver = receiver_span(obj)
    root = bpy.data.objects.new(g.name, None)
    bpy.context.scene.collection.objects.link(root)
    meshes = mg.split_parts(obj, part_names, g, root)
    zones = match_zones(g.name, meshes)
    if zones is None:
        gt.log(TAG, f"{g.name}: the shipped GLB does not match the generator, skipped")
        return g.name, None
    save_grey(np.clip(distance / (EDGE_RANGE_MM * mg.MM), 0, 1), os.path.join(OUT, f"{g.name.replace('gt_', 'gt_fin_')}.webp"))
    return g.name, {"meshes": zones, **({"receiver": receiver} if receiver else {})}


def main():
    argv = gt.script_args()
    only = argv[argv.index("--gun") + 1].split(",") if "--gun" in argv else None
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, "zones.json")
    data = {}
    if os.path.exists(path):
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    failed = []
    for gun, variant, _ in mg.FINAL:
        if only and gun not in only:
            continue
        name, zones = build(gun, variant)
        if zones is None:
            failed.append(name)
        else:
            data[name] = zones
    with open(path, "w", encoding="utf-8", newline="\n") as f:
        json.dump(dict(sorted(data.items())), f, separators=(",", ":"))
        f.write("\n")
    if failed:
        gt.log(TAG, f"No finish data for: {', '.join(failed)}")
        sys.exit(1)
    gt.log(TAG, "Done.")


if __name__ == "__main__":
    main()
