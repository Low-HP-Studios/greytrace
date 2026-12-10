"""Generate the art-direction review guns: Forge (rifle), Wren (pistol) and a red dot.

Run inside Blender 4.5. Everything is procedural: the script models each piece
with bmesh (profiles, lofts, lathes, boolean cuts), gives every piece a procedural
Cycles material (edge wear, grain, roughness variation, grip texture), bakes it all
into one texture set (base colour, tangent normal, ORM), splits the moving parts
into their own objects, runs the export_weapon_glb.py check and renders EEVEE stills.

  blender --background --python scripts/blender/make_review_guns.py -- --gun forge --style a
  Options (after the bare `--`):
    --gun LIST      forge, wren, reddot or all (comma separated; default all)
    --style LIST    a, b, c or all (default all)
    --out DIR       GLB folder (default review/assets/models); files land in DIR/<style>/
    --renders DIR   stills folder (default review/assets/renders)
    --blend DIR     working .blend and textures (default D:/claude/greytrace-assets/blender/review)
    --size PX       texture size for the guns (default 2048; the red dot always uses 1024)
    --samples N     Cycles samples for the bakes (default 48)
    --fast          512 px textures, 6 samples: a quick look at shapes
    --no-render     skip the stills
    --cpu           bake on the CPU

Authoring space: millimetres, x = sideways (+x is the gun's left side, the one the
player sees), u = forward along the barrel, v = up. P() turns that into Blender
metres with the barrel along -Y and the origin on the grip.
"""

import json
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.geometry import tessellate_polygon

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import bake_atlas as ba  # noqa: E402
import export_weapon_glb as ew  # noqa: E402
import gt_blender as gt  # noqa: E402

TAG = "review_guns"
REPO = os.path.dirname(os.path.dirname(HERE))
MM = 0.001
SHARP_DEG = 32.0
ORIGIN = [0.0, 0.0]  # authoring (u, v) of the grip point; set per gun

ROLES = [
    "upper", "lower", "handguard", "rail", "rail_hg", "barrel", "muzzle", "steel", "small",
    "knob", "stock", "cheek", "butt", "grip", "grip_tex", "mag", "mag_base", "trigger",
    "accent", "cavity", "handstop", "slide", "frame", "dot", "body", "mount", "rubber", "sight",
]
MI = {r: i for i, r in enumerate(ROLES)}


# ---------------------------------------------------------------- styles

def srgb(hexstr):
    h = hexstr.lstrip("#")
    out = []
    for i in (0, 2, 4):
        c = int(h[i:i + 2], 16) / 255.0
        out.append(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4)
    return tuple(out)


def lerp3(a, b, t):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def metal(col, rough=0.45, wear="#a2a4a8", wear_amt=0.75, grain=0.012, metallic=0.9, bevel=1.0, **kw):
    return dict(color=srgb(col), rough=rough, metal=metallic, wear=srgb(wear), wear_amt=wear_amt,
                wear_rough=-0.12, wear_metal=1.0, grain=grain, bevel=bevel, **kw)


def poly(col, rough=0.62, wear_amt=0.5, grain=0.09, bevel=1.6, **kw):
    c = srgb(col)
    return dict(color=c, rough=rough, metal=0.0, wear=lerp3(c, (0.8, 0.8, 0.8), 0.28), wear_amt=wear_amt,
                wear_rough=0.1, wear_metal=0.0, grain=grain, bevel=bevel, **kw)


def with_(d, **kw):
    out = dict(d)
    out.update(kw)
    return out


def style_defs(style):
    """role -> material definition, plus shape options, for one style."""
    cavity = poly("#0b0b0c", rough=0.9, wear_amt=0.0, grain=0.0)
    steel = metal("#8f8d89", rough=0.33, wear="#c8c8c8", wear_amt=0.3, metallic=1.0)
    rubber = poly("#161616", rough=0.85, wear_amt=0.15, grain=0.07, bevel=2.2)
    if style == "a":
        m1 = metal("#474b52", rough=0.42)                  # graphite anodised
        m2 = metal("#1d1e21", rough=0.5, wear="#8e9094")   # black oxide
        p1 = poly("#b79f78", rough=0.6)                    # sand
        p2 = poly("#1c1c1e", rough=0.58)
        acc = poly("#e2661a", rough=0.5, wear_amt=0.15, grain=0.01)
        roles = dict(upper=m1, lower=m1, handguard=m1, rail=m1, rail_hg=m1, slide=m1,
                     stock=p1, cheek=p1, grip=p1, mag=p1, handstop=p1, frame=p1,
                     mag_base=p2, trigger=m2, body=m1, mount=m2)
        opts = dict(hg="stadium", serr="straight", strip=False, name="Graphite & Sand",
                    description="Graphite anodised metal with sand polymer furniture and small signal-orange marks.")
    elif style == "b":
        m1 = metal("#232427", rough=0.52, wear="#85878a", wear_amt=0.8, grain=0.02)   # parkerised black
        m2 = metal("#18191b", rough=0.55, wear="#85878a")
        p1 = poly("#4c5338", rough=0.66, grain=0.1)        # olive drab
        p2 = poly("#1a1b1a", rough=0.6)
        acc = poly("#d3c063", rough=0.55, wear_amt=0.15, grain=0.01)
        roles = dict(upper=m1, lower=p1, handguard=p1, rail=m1, rail_hg=m1, slide=m1,
                     stock=p1, cheek=p2, grip=p1, mag=m2, handstop=p2, frame=p1,
                     mag_base=p2, trigger=m2, body=m1, mount=m2)
        opts = dict(hg="holes", serr="wide", strip=False, name="Olive Polymer",
                    description="Olive-drab polymer body on black parkerised metal: plain, chunky and utilitarian.")
    else:
        m1 = metal("#1b1c1e", rough=0.56, wear="#7d7f83", wear_amt=0.6)   # matte black
        m2 = metal("#151617", rough=0.5, wear="#7d7f83")
        fde_m = metal("#8f7350", rough=0.55, wear="#b9b3a8", wear_amt=0.7, metallic=0.75, grain=0.02)
        fde_p = poly("#94774f", rough=0.62)
        p2 = poly("#19191a", rough=0.6)
        acc = poly("#1fc4dc", rough=0.4, wear_amt=0.1, grain=0.0)
        roles = dict(upper=m1, lower=m1, handguard=fde_m, rail=m1, rail_hg=m1, slide=m1,
                     stock=p2, cheek=fde_p, grip=p2, mag=fde_p, handstop=p2, frame=p2,
                     mag_base=fde_p, trigger=m2, body=m1, mount=fde_m)
        opts = dict(hg="slant", serr="slant", strip=True, name="Two-tone Tactical",
                    description="Matte black with coyote panels and one thin cyan line.")
    roles.update(barrel=m2, muzzle=m2, steel=steel, small=m2, cavity=cavity, accent=acc, butt=with_(rubber, pattern="ribs_v", pitch=6.0, depth=0.5),
                 rubber=rubber, dot=poly("#e9e6dc", rough=0.5, wear_amt=0.0, grain=0.0))
    # Sights and the optic's lens frame: matte, barely worn, so they stay thin dark outlines.
    roles["sight"] = dict(color=srgb("#141516"), rough=0.7, metal=0.3, wear=srgb("#5a5c60"), wear_amt=0.12,
                          wear_rough=-0.05, wear_metal=0.6, grain=0.02, bevel=0.4)
    roles["knob"] = with_(m2, pattern="ribs_u", pitch=2.2, depth=0.3)
    if style == "b":
        roles["rubber"] = with_(p1, bevel=2.2)          # olive buttons tie the optic to the furniture
    grip_src = roles["mag_base"] if style == "c" else roles["grip"]
    roles["grip_tex"] = with_(grip_src, pattern="stipple", pitch=1.7, depth=0.45, wear_amt=0.25)
    return roles, opts


# ---------------------------------------------------------------- geometry helpers

def P(x, u, v):
    return Vector((x * MM, -(u - ORIGIN[0]) * MM, (v - ORIGIN[1]) * MM))


def poly_area(p):
    return 0.5 * sum(p[i - 1][0] * p[i][1] - p[i][0] * p[i - 1][1] for i in range(len(p)))


def _unit(a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]
    length = math.hypot(dx, dy) or 1.0
    return dx / length, dy / length


def inset(p, d):
    """Offset a polygon inwards by d (mitred corners)."""
    if d == 0:
        return list(p)
    ccw = poly_area(p) > 0
    n = len(p)
    out = []
    for i in range(n):
        e1 = _unit(p[i - 1], p[i])
        e2 = _unit(p[i], p[(i + 1) % n])
        n1 = (-e1[1], e1[0]) if ccw else (e1[1], -e1[0])
        n2 = (-e2[1], e2[0]) if ccw else (e2[1], -e2[0])
        k = max(1.0 + n1[0] * n2[0] + n1[1] * n2[1], 0.4)
        out.append((p[i][0] + (n1[0] + n2[0]) / k * d, p[i][1] + (n1[1] + n2[1]) / k * d))
    return out


def rect(a0, a1, b0, b1, c=0.0):
    if c <= 0:
        return [(a0, b0), (a1, b0), (a1, b1), (a0, b1)]
    return [(a0 + c, b0), (a1 - c, b0), (a1, b0 + c), (a1, b1 - c), (a1 - c, b1), (a0 + c, b1), (a0, b1 - c), (a0, b0 + c)]


def stadium(uc, vc, length, height):
    """Slot outline with chamfered (octagonal) ends."""
    h = height / 2
    a = length / 2
    k = h * 0.6
    return [(uc - a + k, vc - h), (uc + a - k, vc - h), (uc + a, vc - h + k), (uc + a, vc + h - k),
            (uc + a - k, vc + h), (uc - a + k, vc + h), (uc - a, vc + h - k), (uc - a, vc - h + k)]


def ngon(uc, vc, r, n=8):
    return [(uc + r * math.cos(2 * math.pi * (i + 0.5) / n), vc + r * math.sin(2 * math.pi * (i + 0.5) / n)) for i in range(n)]


def slant(p, k, vc):
    return [(u + (v - vc) * k, v) for u, v in p]


def shift(p, du=0.0, dv=0.0):
    return [(u + du, v + dv) for u, v in p]


def strip(path, t):
    """Polygon for a band of thickness t following a path."""
    left, right = [], []
    n = len(path)
    for i, p in enumerate(path):
        d1 = _unit(path[i - 1], p) if i > 0 else _unit(p, path[i + 1])
        d2 = _unit(p, path[i + 1]) if i < n - 1 else d1
        n1, n2 = (-d1[1], d1[0]), (-d2[1], d2[0])
        k = max(1.0 + n1[0] * n2[0] + n1[1] * n2[1], 0.4)
        ox, oy = (n1[0] + n2[0]) / k * t / 2, (n1[1] + n2[1]) / k * t / 2
        left.append((p[0] + ox, p[1] + oy))
        right.append((p[0] - ox, p[1] - oy))
    return left + right[::-1]


class Solid:
    def __init__(self):
        self.bm = bmesh.new()

    def face(self, pts, mat):
        if len(pts) < 3:
            return
        f = self.bm.faces.new([self.bm.verts.new(p) for p in pts])
        f.material_index = MI[mat]

    def cap(self, pts, mat):
        for tri in tessellate_polygon([pts]):
            self.face([pts[i] for i in tri], mat)

    def finish(self):
        bmesh.ops.remove_doubles(self.bm, verts=self.bm.verts, dist=1e-6)
        bmesh.ops.dissolve_degenerate(self.bm, edges=self.bm.edges, dist=1e-7)
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        return self

    def merge(self, other):
        me = bpy.data.meshes.new("tmp")
        other.bm.to_mesh(me)
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        return self

    def copy(self):
        return Solid().merge(self)

    def transform(self, m):
        bmesh.ops.transform(self.bm, matrix=m, verts=self.bm.verts)
        return self

    def mirror_x(self):
        out = self.copy()
        for v in out.bm.verts:
            v.co.x = -v.co.x
        bmesh.ops.reverse_faces(out.bm, faces=out.bm.faces)
        return out

    def rot_u(self, deg, vc):
        """Rotate about the barrel direction through (x=0, v=vc); positive lifts the +x side."""
        c = Vector((0, 0, (vc - ORIGIN[1]) * MM))
        return self.transform(Matrix.Translation(c) @ Matrix.Rotation(math.radians(-deg), 4, "Y") @ Matrix.Translation(-c))

    def set_mat(self, mat):
        for f in self.bm.faces:
            f.material_index = MI[mat]
        return self

    def tris(self):
        return sum(len(f.verts) - 2 for f in self.bm.faces)


def both(solid):
    return [solid, solid.mirror_x()]


def _steps(c, rnd):
    if c <= 0:
        return [(0.0, 0.0)]
    if rnd:
        return [(0.0, c), (0.134 * c, 0.5 * c), (0.5 * c, 0.134 * c), (c, 0.0)]
    return [(0.0, c), (c, 0.0)]


def prism(poly, x0, x1, mat, c=0.0, c0=None, c1=None, rnd=False):
    """Extrude a (u, v) outline from x0 to x1. c chamfers the outline edge at either end
    (c0/c1 per end); rnd turns the chamfer into a three-step round."""
    c0 = c if c0 is None else c0
    c1 = c if c1 is None else c1
    rings = [(x0 + dx, inset(poly, ins)) for dx, ins in _steps(c0, rnd)]
    rings += [(x1 - dx, inset(poly, ins)) for dx, ins in reversed(_steps(c1, rnd))]
    s = Solid()
    n = len(poly)
    for (xa, pa), (xb, pb) in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            s.face([P(xa, *pa[i]), P(xa, *pa[j]), P(xb, *pb[j]), P(xb, *pb[i])], mat)
    s.cap([P(rings[0][0], *q) for q in rings[0][1]], mat)
    s.cap([P(rings[-1][0], *q) for q in rings[-1][1]], mat)
    return s.finish()


def loft(sections, mat):
    """Skin (x, v) outlines placed at stations along u: [(u, outline), ...]."""
    s = Solid()
    n = len(sections[0][1])
    for (ua, pa), (ub, pb) in zip(sections, sections[1:]):
        for i in range(n):
            j = (i + 1) % n
            s.face([P(pa[i][0], ua, pa[i][1]), P(pa[j][0], ua, pa[j][1]), P(pb[j][0], ub, pb[j][1]), P(pb[i][0], ub, pb[i][1])], mat)
    for u, sec in (sections[0], sections[-1]):
        s.cap([P(x, u, v) for x, v in sec], mat)
    return s.finish()


def loft_c(sec, u0, u1, c, mat):
    if c <= 0:
        return loft([(u0, sec), (u1, sec)], mat)
    return loft([(u0, inset(sec, c)), (u0 + c, sec), (u1 - c, sec), (u1, inset(sec, c))], mat)


def lathe(axis, c1, c2, prof, segs, mat, mats=None, phase=0.5, caps=True):
    """Revolve (t, r) points about an axis. axis 'u': centre (x, v); 'x': centre (u, v); 'v': centre (x, u)."""
    def pt(t, r, k):
        ang = 2 * math.pi * (k + phase) / segs
        a, b = r * math.cos(ang), r * math.sin(ang)
        if axis == "u":
            return P(c1 + a, t, c2 + b)
        if axis == "x":
            return P(t, c1 + a, c2 + b)
        return P(c1 + a, c2 + b, t)

    s = Solid()
    for i in range(len(prof) - 1):
        (ta, ra), (tb, rb) = prof[i], prof[i + 1]
        m = mats[i] if mats else mat
        for k in range(segs):
            if ra <= 0 and rb <= 0:
                continue
            if ra <= 0:
                s.face([pt(ta, 0, 0), pt(tb, rb, k + 1), pt(tb, rb, k)], m)
            elif rb <= 0:
                s.face([pt(ta, ra, k), pt(ta, ra, k + 1), pt(tb, 0, 0)], m)
            else:
                s.face([pt(ta, ra, k), pt(ta, ra, k + 1), pt(tb, rb, k + 1), pt(tb, rb, k)], m)
    for idx in (0, -1):
        t, r = prof[idx]
        if r > 0 and caps:
            s.face([pt(t, r, k) for k in range(segs)], mats[idx] if mats else mat)
    return s.finish()


def _tmp_object(solid, name):
    me = bpy.data.meshes.new(name)
    solid.bm.to_mesh(me)
    for _ in ROLES:
        me.materials.append(None)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    return obj


def boolean(target, cutters, op="DIFFERENCE"):
    cut = Solid()
    for c in cutters:
        cut.merge(c)
    ot, oc = _tmp_object(target, "bool_t"), _tmp_object(cut, "bool_c")
    mod = ot.modifiers.new("b", "BOOLEAN")
    mod.operation = op
    mod.object = oc
    mod.solver = "EXACT"
    mod.use_self = True
    try:
        mod.material_mode = "INDEX"
    except (AttributeError, TypeError):
        pass
    bpy.context.view_layer.update()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ot.evaluated_get(dg))
    res = Solid()
    res.bm.from_mesh(me)
    for o in (ot, oc):
        data = o.data
        bpy.data.objects.remove(o)
        bpy.data.meshes.remove(data)
    bpy.data.meshes.remove(me)
    if not res.bm.faces:
        raise SystemExit(f"[{TAG}] a boolean cut returned nothing")
    bmesh.ops.triangulate(res.bm, faces=[f for f in res.bm.faces if len(f.verts) > 4])
    return res


def rail(u0, u1, v0, mat, pitch=10.0, slot=5.2):
    """Accessory rail: dovetail section with cross slots."""
    sec = [(7.8, 0), (10.6, 2.6), (10.6, 3.6), (8.4, 5.8), (-8.4, 5.8), (-10.6, 3.6), (-10.6, 2.6), (-7.8, 0)]
    base = loft_c([(x, v + v0 - 0.5) for x, v in [(a, b * 6.3 / 5.8) for a, b in sec]], u0, u1, 0.8, mat)
    cuts = []
    u = u0 + 5.0
    while u + slot < u1 - 3.5:
        cuts.append(prism(rect(u, u + slot, v0 + 3.0, v0 + 9), -12, 12, mat))
        u += pitch
    return boolean(base, cuts)


def pin(u, v, hw, r, mat="small", segs=12):
    """Cross pin showing on both sides, with a small chamfer."""
    k = min(0.5, r * 0.3)
    return lathe("x", u, v, [(-hw, 0), (-hw, r - k), (-hw + k, r), (hw - k, r), (hw, r - k), (hw, 0)], segs, mat)


def screw(x, u, v, r, mat="small", h=1.2, segs=12):
    """Socket-head screw on the +x side: head with a dark hex recess."""
    head = lathe("x", u, v, [(x - 1, r), (x + h - 0.3, r), (x + h, r - 0.3), (x + h, 0)], segs, mat)
    recess = lathe("x", u, v, [(x + h - 0.9, r * 0.5), (x + h + 1, r * 0.5)], 6, "cavity")
    return boolean(head, [recess])


class Gun:
    def __init__(self, name, kind, origin):
        ORIGIN[0], ORIGIN[1] = origin
        self.name = name
        self.kind = kind
        self.parts = {}
        self.sockets = {}
        self.pivots = {}
        self.lens = None

    def add(self, part, *solids):
        dst = self.parts.setdefault(part, Solid())
        for s in solids:
            for item in (s if isinstance(s, (list, tuple)) else [s]):
                dst.merge(item)

    def socket(self, name, x, u, v):
        self.sockets[name] = P(x, u, v)

    def pivot(self, part, x, u, v):
        self.pivots[part] = P(x, u, v)


# ---------------------------------------------------------------- Forge (rifle)

def build_forge(o):
    g = Gun("gt_wpn_forge", "rifle", (18, -92))
    B = "body"

    # Upper receiver: one billet slab, pockets and ports cut in.
    up = prism([(0, -20), (0, 15), (13, 30), (230, 30), (230, -20)], -20, 20, "upper", c=3)
    pocket = prism([(24, -12), (84, -12), (92, -4), (92, 8), (30, 8), (24, 2)], 18.8, 26, "upper")
    up = boolean(up, [
        prism(rect(96, 166, -5, 15, c=2.5), -26, -7, "cavity"),            # ejection port (right)
        prism(rect(118, 216, 9.5, 15.5, c=2), 17, 26, "cavity"),           # charging slot (left)
        *both(pocket),
        prism(rect(176, 222, -12, 2, c=3), -26, -18.8, "upper"),           # small pocket right front
    ])
    g.add(B, up)
    g.add(B, both(prism(rect(100, 226, -1.5, 5.5, c=1.5), 19.5, 21.6, "upper", c0=0, c1=1.2))[0])   # left rib under the slot
    g.add(B, prism([(72, -7), (94, -7), (94, 13), (84, 13)], -25.5, -19.5, "upper", c0=1.5, c1=0))   # brass deflector
    g.add(B, rail(15, 228, 30, "rail"))
    g.add(B, prism(rect(-13, 1, -22, 19, c=3), -17, 17, "small", c=2))     # stock hinge block
    g.add(B, pin(204, -7, 20.7, 4.0), pin(14, -29, 16.7, 3.6))
    if o["strip"]:
        g.add(B, both(prism(rect(22, 190, -16.4, -14.8), 19.6, 20.4, "accent")))

    # Bolt carrier seen through the port.
    g.add("part_bolt", lathe("u", 0, 4, [(64, 10.5), (120, 10.5), (122, 9.2), (150, 9.2), (152, 10.5), (178, 10.5)], 16, "steel"))
    g.pivot("part_bolt", 0, 64, 4)

    # Charging handle (left), selector, bolt catch, mag release.
    g.add(B, prism(rect(195, 213, 9.8, 15.2, c=1.5), 17.5, 21, "small", c0=0, c1=1))
    g.add(B, lathe("x", 204, 12.5, [(19, 3.2), (21, 3.2), (21.5, 5.6), (34, 5.6), (35.5, 4.2), (35.5, 0)], 12, "knob"))
    sel = lathe("x", 38, -31, [(15, 5.6), (18.4, 5.6), (19.2, 4.8), (19.2, 0)], 12, "small")
    g.add(B, sel, sel.mirror_x())
    g.add(B, prism([(33, -34.6), (58, -33), (59.5, -31), (58, -29), (33, -27.4)], 18.6, 21.2, "small", c0=0, c1=1))
    g.add(B, prism(rect(63.5, 66.5, -32.2, -29.8), 15.5, 16.5, "accent"), prism(rect(36.8, 39.2, -44, -41), 15.5, 16.5, "dot"))
    g.add(B, prism([(104, -41), (113, -41), (115.5, -31), (115.5, -22.5), (104, -22.5)], 15.5, 19.6, "small", c0=0, c1=1.2))
    g.add(B, lathe("x", 92, -36, [(15, 4.6), (19.2, 4.6), (19.9, 3.9), (19.9, 0)], 12, "knob").mirror_x())
    g.add(B, pin(66, -30, 16.7, 2.4), pin(80, -41, 16.7, 2.4))

    # Lower receiver with magazine well.
    low = prism([(4, -18), (180, -18), (180, -74), (183, -80), (102, -80), (100, -74), (100, -52), (96, -46), (8, -46), (2, -40)],
                -16, 16, "lower", c=2.5)
    low = boolean(low, [prism(rect(106, 174, -95, -26), -11.5, 11.5, "cavity")])
    g.add(B, low)
    plate = prism([(120, -27), (177.5, -27), (177.5, -73), (179.5, -77.5), (120, -77.5)], 15.5, 18.3, "lower", c0=0, c1=1.3)
    plate = boolean(plate, [prism(rect(128, 170, -60, -55, c=1.5), 17.4, 20, "lower"),
                            prism(rect(128, 170, -70, -65, c=1.5), 17.4, 20, "lower")])
    g.add(B, both(plate))
    g.add(B, prism(strip([(98, -54), (96, -68), (89, -76), (60, -76), (50, -72), (44, -70)], 5), -7, 7, "lower", c=1.5, rnd=True))
    for u, v in ((16, 8), (16, -8), (222, 22)):
        sc = screw(20, u, v, 2.6)
        g.add(B, sc, sc.mirror_x())

    # Trigger.
    g.add("part_trigger", prism(strip([(77, -44), (73, -55), (73.5, -64), (78, -70)], 5), -3.6, 3.6, "trigger", c=1.2))
    g.pivot("part_trigger", 0, 76, -42)

    # Pistol grip with stippled side panels.
    g.add(B, prism([(4, -44), (50, -44), (50, -52), (46, -62), (28, -134), (25, -140), (-15, -140), (-18, -135),
                    (-4, -82), (1, -58), (-5, -50), (-2, -44)], -13, 13, "grip", c=5, rnd=True))
    g.add(B, both(prism([(37.5, -68), (24, -128), (-10, -128), (4, -68)], 12.5, 14.1, "grip_tex", c0=0, c1=0.9)))
    g.add(B, prism(strip([(-0.8, -66), (-4.2, -84), (-16.1, -129)], 1.6), -8, 8, "grip_tex", c=1))
    g.add(B, prism(strip([(44.2, -67), (28.9, -128)], 1.6), -8, 8, "grip_tex", c=1))
    g.add(B, prism(rect(-9, 19, -141.5, -138.5, c=1), -8.5, 8.5, "small", c=1))

    # Magazine.
    mag = prism([(108, -28), (172, -28), (172, -80), (176, -150), (185, -204), (121, -211), (112, -150), (108, -80)],
                -10.5, 10.5, "mag", c=1.5)
    g.add("part_mag", mag)
    for path in ([(127, -88), (130, -150), (137.5, -200)], [(154, -88), (158, -150), (167, -197)]):
        g.add("part_mag", both(prism(strip(path, 11), 10.2, 11.7, "mag", c0=0, c1=0.9)))
    g.add("part_mag", prism(strip([(112.6, -96), (115.6, -150), (122, -197)], 2.4), -10.8, 10.8, "cavity"))
    g.add("part_mag", prism([(118, -206.5), (187, -199.5), (188.5, -209), (119.5, -217)], -12.5, 12.5, "mag_base", c=2, rnd=True))
    g.pivot("part_mag", 0, 140, -78)

    # Stock: skeleton body, cheek riser, rubber butt pad.
    stock = prism([(-12, 18), (-232, 18), (-240, 10), (-240, -90), (-232, -98), (-215, -98), (-80, -22), (-12, -22)],
                  -15, 15, "stock", c=4, rnd=True)
    cup = lathe("x", -45, -2, [(11.5, 5.5), (22, 5.5)], 12, "cavity")
    pk1 = prism(rect(-196, -182, 7, 12.5, c=1.5), 13.8, 20, "stock")
    pk2 = prism(strip([(-190, -74.5), (-108, -28.3)], 7), 13.8, 20, "stock")
    stock = boolean(stock, [
        prism([(-88, 4), (-198, 4), (-204, -2), (-204, -64), (-197, -68), (-96, -11), (-88, -4)], -20, 20, "stock"),
        cup, cup.mirror_x(), pk1, pk1.mirror_x(), pk2, pk2.mirror_x(),
        prism(rect(-227, -220, -80, -52, c=2), -20, 20, "stock"),
    ])
    g.add(B, stock)
    g.add(B, prism([(-28, 15), (-28, 24), (-35, 30), (-166, 30), (-174, 24), (-174, 15)], -16.5, 16.5, "cheek", c=5, rnd=True))
    g.add(B, pin(-58, 22.5, 17.3, 2.6), pin(-144, 22.5, 17.3, 2.6))
    g.add(B, prism([(-239, 20), (-250, 20), (-254, 15), (-254, -91), (-250, -98), (-239, -98)], -15.5, 15.5, "butt", c=4, rnd=True))

    # Handguard: hollow octagon with slots.
    sec = [(9, 30), (21, 18), (21, -12), (11, -24), (-11, -24), (-21, -12), (-21, 18), (-9, 30)]
    hg = loft_c(sec, 232, 560, 2, "handguard")
    cuts = [loft([(226, inset(sec, 3.4)), (566, inset(sec, 3.4))], "cavity")]

    def slots(shape_fn, centres, deg, vc, sides=True):
        for uc in centres:
            s = prism(shape_fn(uc, vc), 11, 30, "handguard").rot_u(deg, vc)
            cuts.append(s)
            if sides:
                cuts.append(s.mirror_x())

    if o["hg"] == "stadium":
        row = [262 + 46 * i for i in range(7)]
        slots(lambda uc, vc: stadium(uc, vc, 36, 8), row, 0, 3)
        slots(lambda uc, vc: stadium(uc, vc, 30, 6), [r + 23 for r in row[:-1]], 45, 9.15)
        slots(lambda uc, vc: stadium(uc, vc, 36, 8), [r for r in row if not 310 < r < 380], -90, -3, sides=False)
    elif o["hg"] == "holes":
        row = [258 + 28 * i for i in range(11)]
        slots(lambda uc, vc: stadium(uc, vc, 17, 10), row, 0, 3)
        slots(lambda uc, vc: ngon(uc, vc, 3.6), [r + 14 for r in row[:-1]], 45, 9.15)
        slots(lambda uc, vc: ngon(uc, vc, 3.6), [r + 14 for r in row[:-1]], -45, -3.15)
        slots(lambda uc, vc: stadium(uc, vc, 17, 10), [r for r in row if not 310 < r < 380], -90, -3, sides=False)
    else:
        row = [264 + 40 * i for i in range(8)]
        slots(lambda uc, vc: slant(stadium(uc, vc, 28, 9), 0.7, vc), row, 0, 3)
        slots(lambda uc, vc: slant(stadium(uc, vc, 24, 6), 0.7, vc), [r + 20 for r in row[:-1]], 45, 9.15)
        slots(lambda uc, vc: stadium(uc, vc, 28, 8), [r for r in row if not 310 < r < 380], -90, -3, sides=False)
        cuts.append(prism([(536, -40), (575, -40), (575, 2)], -30, 30, "handguard"))    # raked front end
    g.add(B, boolean(hg, cuts))
    g.add(B, rail(236, 557, 30, "rail_hg"))
    collar = [(x * 1.06, 3 + (v - 3) * 1.045) for x, v in sec]
    g.add(B, loft_c(collar, 227, 237.5, 1.2, "small"))
    g.add(B, prism([(318, -23), (372, -23), (366, -34), (353, -40), (346, -40), (337, -31)], -9, 9, "handstop", c=3, rnd=True))

    # Barrel, gas system, muzzle brake.
    g.add(B, lathe("u", 0, 0, [(226, 10), (432, 10), (434, 8.8), (572, 8.8)], 20, "barrel"))
    g.add(B, loft_c([(12, -12), (12, 9), (7, 21), (-7, 21), (-12, 9), (-12, -12)], 410, 436, 1.5, "small"))
    g.add(B, lathe("u", 0, 17, [(234, 3.6), (412, 3.6)], 10, "steel"))
    prof = [(564, 9.6), (566, 11.6), (578, 11.6), (581, 13.5), (642, 13.5), (648, 11), (650, 11), (650, 5), (604, 5), (604, 0)]
    brake = lathe("u", 0, 0, prof, 20, "muzzle", mats=["muzzle"] * 6 + ["cavity"] * 3 + ["muzzle"])
    ports = []
    for du in (0, 16, 32):
        p = prism(rect(589 + du, 599 + du, -5.5, 5.5, c=1.5), 8, 17, "cavity")
        ports += [p, p.mirror_x()]
    ports.append(prism(rect(593, 599, -2.5, 2.5, c=1), 8, 17, "cavity").rot_u(90, 0))
    ports.append(prism(rect(609, 615, -2.5, 2.5, c=1), 8, 17, "cavity").rot_u(90, 0))
    g.add(B, boolean(brake, ports))

    # Backup sights: slim and upright. Each is its own part, hinged at the rail, so the game can
    # fold it flat (rotate about X at its origin) or hide it when an optic is mounted.
    R, F = "part_sight_rear", "part_sight_front"
    g.add(B, prism(rect(23, 32, 35.6, 38.8, c=0.6), -5, 5, "sight", c=0.6))
    g.add(R, prism(rect(26.6, 28, 38.4, 41.4), -1.6, 1.6, "sight", c=0.3))
    g.add(R, lathe("u", 0, 47, [(26.7, 5.2), (26.7, 6.0), (27.9, 6.0), (27.9, 5.2), (26.7, 5.2)], 32, "sight", caps=False))
    g.pivot(R, 0, 27.3, 38.8)
    g.add(B, prism(rect(532, 543, 35.6, 38.8, c=0.6), -6.6, 6.6, "sight", c=0.6))
    g.add(F, prism(rect(536.4, 538.2, 38.6, 47), -0.8, 0.8, "sight"))
    g.add(F, both(prism([(533, 38.6), (542, 38.6), (540.5, 48.5), (538.5, 50), (536, 50), (534, 48.5)], 5.6, 6.5, "sight", c=0.25)))
    g.pivot(F, 0, 537.3, 38.8)
    g.socket("sight_iron", 0, -50, 47)

    g.socket("socket_optic", 0, 96, 36.3)
    g.socket("socket_muzzle", 0, 650, 0)
    g.socket("socket_mag", 0, 140, -78)
    g.socket("socket_hand_l", 0, 296, -25)
    g.socket("socket_eject", -20, 131, 5)
    return g


# ---------------------------------------------------------------- Wren (pistol)

def build_wren(o):
    g = Gun("gt_wpn_wren", "pistol", (-30, -62))
    B = "body"

    # Frame with magazine well, accessory rail cuts.
    frame = prism([(-50, 0), (130, 0), (130, -11), (126.5, -16.5), (66, -16.5), (62, -13), (15, -13), (11, -17), (10, -20),
                   (2, -42), (-7.5, -70), (-19, -100), (-21, -104), (-67, -104), (-70, -100), (-60, -70), (-53, -45),
                   (-49, -28), (-49.5, -21), (-54, -13.5), (-60, -10), (-63, -8), (-63, -2), (-60, 0)], -13, 13, "frame", c=3, rnd=True)
    groove = prism(rect(68, 135, -11.5, -8.8), 11.4, 20, "frame")
    cuts = [prism([(0, -22), (-36, -22), (-62.5, -112), (-26.5, -112)], -10.6, 10.6, "cavity"), groove, groove.mirror_x()]
    for u in (78, 94, 110):
        cuts.append(prism(rect(u, u + 5, -22, -14.0), -20, 20, "frame"))
    g.add(B, boolean(frame, cuts))
    g.add(B, prism(strip([(60, -14), (61.5, -36), (57, -44.5), (50, -47), (20, -47), (10, -44), (3, -39)], 6), -7.5, 7.5, "frame", c=2, rnd=True))
    g.add(B, both(prism([(-6, -40), (-21, -94), (-62, -94), (-52, -54), (-47, -34), (-18, -34)], 12.4, 14.2, "grip_tex", c0=0, c1=1.0)))
    g.add(B, both(prism(rect(22, 54, -9.5, -3.5, c=1.5), 12.6, 13.6, "grip_tex", c0=0, c1=0.5)))
    g.add(B, prism(strip([(0.8, -47), (-8.3, -70), (-17.8, -96)], 1.5), -7.5, 7.5, "grip_tex", c=1))
    g.add(B, prism(strip([(-53.2, -45), (-59.9, -70), (-68.2, -96)], 1.5), -7.5, 7.5, "grip_tex", c=1))

    # Controls (left side unless noted).
    g.add(B, prism([(-22, -3.2), (24, -3.2), (26, -5), (24, -7), (-14, -7), (-22, -9)], 12.8, 14.6, "small", c0=0, c1=0.8))
    g.add(B, prism(rect(-24, -9, -9.5, -2.6, c=1.2), 13, 16.6, "knob", c0=0, c1=1))
    g.add(B, lathe("x", 60, -6.5, [(12, 3.6), (14.8, 3.6), (15.4, 3), (15.4, 0)], 12, "small"))
    g.add(B, prism(rect(58, 70, -8.6, -4.6, c=1), 13, 15, "small", c0=0, c1=0.8))
    g.add(B, lathe("x", -4, -30, [(11, 4.6), (15.6, 4.6), (16.3, 3.8), (16.3, 0)], 12, "knob"))
    g.add(B, pin(46, -8.5, 13.5, 1.8), pin(-40, -15, 13.5, 2.0))

    # Barrel, chamber block and guide rod stay with the frame.
    g.add(B, lathe("u", 0, 13, [(20, 6.9), (134, 6.9), (135, 6.2), (135, 4.5), (112, 4.5), (112, 0)], 16, "barrel",
                   mats=["barrel", "barrel", "barrel", "cavity", "cavity"]))
    g.add(B, prism(rect(21, 59, 5, 19.3, c=1), -8.6, 8.6, "steel", c=0.8))
    g.add(B, lathe("u", 0, 4.6, [(100, 3.2), (132.6, 3.2), (132.6, 1.6), (130.5, 1.6), (130.5, 0)], 12, "steel"))

    # Trigger and magazine.
    g.add("part_trigger", prism(strip([(38, -13), (35, -25), (36, -35), (40, -41)], 4.6), -3.4, 3.4, "trigger", c=1))
    g.add("part_trigger", prism(strip([(39.6, -22), (37.6, -30), (38.6, -37.5)], 1.8), -1.1, 1.1, "accent" if o["strip"] else "small"))
    g.pivot("part_trigger", 0, 38, -10)
    g.add("part_mag", prism([(-1, -24), (-35, -24), (-60, -104), (-26, -104)], -9.8, 9.8, "mag", c=1))
    g.add("part_mag", prism([(-15, -104.3), (-15, -108), (-19, -111.5), (-68, -111.5), (-71.5, -108), (-71.5, -104.3)], -13.4, 13.4, "mag_base", c=2.5, rnd=True))
    g.pivot("part_mag", 0, -43, -104)

    # Slide (part_bolt): section with chamfered top, ports and serrations cut in.
    sec = [(13.5, 0.3), (13.5, 5.2), (12.8, 6), (12.8, 14), (10.5, 21), (7.5, 24), (-7.5, 24), (-10.5, 21), (-12.8, 14), (-12.8, 6), (-13.5, 5.2), (-13.5, 0.3)]
    nose = [(x * 0.9, v) for x, v in sec]
    slide = loft([(-52, inset(sec, 1.5)), (-50.5, sec), (124, sec), (131.5, nose), (133, inset(nose, 1.5))], "slide")
    cuts = [
        loft([(22, [(-15, 9.5), (-15, 27), (6.5, 27), (6.5, 19.2), (-8.5, 19.2), (-8.5, 9.5)]),
              (58, [(-15, 9.5), (-15, 27), (6.5, 27), (6.5, 19.2), (-8.5, 19.2), (-8.5, 9.5)])], "cavity"),
        lathe("u", 0, 13, [(118, 7.5), (136, 7.5)], 16, "cavity"),
        lathe("u", 0, 4.6, [(126, 3.9), (136, 3.9)], 12, "cavity"),
    ]

    def serr(us, width, k=0.0):
        for u in us:
            s = prism(slant(rect(u, u + width, 7, 20), k, 10), 12.05, 16, "slide")
            cuts.extend([s, s.mirror_x()])

    if o["serr"] == "straight":
        serr([-46 + 4.4 * i for i in range(8)], 2.2)
        serr([98 + 4.4 * i for i in range(5)], 2.2)
    elif o["serr"] == "wide":
        serr([-46 + 7.5 * i for i in range(5)], 4.2)
    else:
        serr([-45 + 5.2 * i for i in range(7)], 2.6, k=-0.35)
        serr([92 + 5.2 * i for i in range(5)], 2.6, k=-0.35)
        cuts.append(prism(rect(70, 86, 17, 30, c=0), -4.2, 4.2, "cavity"))
        cuts.append(prism(rect(92, 108, 17, 30, c=0), -4.2, 4.2, "cavity"))
    slide = boolean(slide, cuts)
    g.add("part_bolt", slide)
    PB = "part_bolt"
    rs = [(-8, 23.6), (-8, 28.6), (-3.7, 28.6), (-3.7, 25.8), (3.7, 25.8), (3.7, 28.6), (8, 28.6), (8, 23.6)]
    g.add(PB, loft([(-47.5, rs), (-45.5, rs)], "sight"))                                     # thin rear blade, wide U
    g.add(PB, prism(rect(-47.5, -41, 23.6, 25.0), -8, 8, "sight", c=0.4))
    g.add(PB, prism([(123, 23.6), (128.5, 23.6), (126.5, 28.6), (123, 28.6)], -1.2, 1.2, "sight"))   # slim front post
    g.add(PB, lathe("u", 0, 27.5, [(122.6, 0), (122.6, 0.85), (123.3, 0.85)], 12, "accent"))
    g.add(PB, prism(rect(-34, 4, 23.5, 25, c=2), -8, 8, "small", c=0.6))                    # optic cover plate
    for u in (-28, -2):
        g.add(PB, lathe("v", 0, u, [(24.4, 2.3), (25.5, 2.3), (25.5, 1.1), (24.9, 1.1), (24.9, 0)], 8, "steel"))
    g.add(PB, prism(rect(-4, 22, 12.5, 16.5, c=1), -13.7, -12.5, "small", c0=0.5, c1=0))       # extractor (right)
    g.add(PB, prism(rect(-53.2, -51, 2, 19, c=2), -9, 9, "small", c=0.5))                   # rear cover plate
    if o["strip"]:
        g.add(PB, both(prism(rect(-8, 90, 2.0, 3.2), 13.2, 13.85, "accent")))
    g.pivot(PB, 0, -52, 0)

    g.socket("sight_iron", 0, -167, 28.6)
    g.socket("socket_optic", 0, -15, 25)
    g.socket("socket_muzzle", 0, 135, 13)
    g.socket("socket_mag", 0, -43, -104)
    g.socket("socket_hand_l", 0, -4, -64)
    g.socket("socket_eject", -13, 40, 17)
    return g


# ---------------------------------------------------------------- red dot

def build_reddot(o):
    """Open reflex sight: low mount, thin hoop around a large lens, nothing above the window."""
    g = Gun("gt_opt_reddot", "optic", (0, 0))
    B = "body"
    # Low mount plate, narrower than the window, with a clamp bar and screw on the left.
    g.add(B, prism([(-15, 0), (18.5, 0), (18.5, 4), (17, 5.5), (-11, 5.5), (-15, 2.5)], -10.5, 10.5, "mount", c=1.0))
    g.add(B, prism(rect(-10, 11, 0.3, 4.4, c=1.2), 10, 13.2, "mount", c0=0, c1=0.9))
    g.add(B, prism(rect(12.6, 18.5, 0, 5.6, c=1.0), -15.6, 15.6, "mount", c=1.0))             # foot under the hoop
    g.add(B, lathe("x", 0, 2.4, [(12.6, 2.1), (14.3, 2.1), (14.7, 1.7), (14.7, 0)], 6, "steel"))
    # Emitter deck sloping away from the eye, a small emitter and one flush button.
    g.add(B, prism([(-11, 5), (14.5, 5), (14.5, 7.2), (-4, 7.2), (-11, 5.6)], -9.5, 9.5, "sight", c=0.6))
    g.add(B, prism(rect(-5, -0.5, 6.6, 8.2, c=0.5), -2.2, 2.2, "cavity", c=0.4))
    g.add(B, prism(rect(3, 8, 5.6, 6.8, c=0.4), 9.2, 10.0, "rubber", c0=0, c1=0.3))
    # Lens hoop: 2.2 mm frame, 3 mm deep, around a 26.8 x 21.7 mm window.
    outer = [(15.6, 5), (15.6, 25), (11.5, 31.3), (-11.5, 31.3), (-15.6, 25), (-15.6, 5)]
    inner = [(13.4, 7.4), (13.4, 24.2), (10.4, 29.1), (-10.4, 29.1), (-13.4, 24.2), (-13.4, 7.4)]
    g.add(B, boolean(loft_c(outer, 14.2, 17.2, 0.5, "sight"), [loft([(10, inner), (20, inner)], "sight")]))
    if o["strip"]:
        g.add(B, prism(rect(-9, 12, 3.4, 4.2), -11.0, -10.3, "accent"))

    cv = 18.25                                        # optical axis: middle of the window
    g.lens = (inset(inner, -0.3), 15.7, cv)
    g.sockets["sight_eye"] = P(0, -80, cv)
    return g


BUILDERS = {"forge": build_forge, "wren": build_wren, "reddot": build_reddot}


# ---------------------------------------------------------------- source materials

class Nodes:
    """Tiny helper to wire shader maths without a page of boilerplate per node."""

    def __init__(self, nt):
        self.nt = nt

    def new(self, kind, **props):
        n = self.nt.nodes.new(kind)
        for k, v in props.items():
            setattr(n, k, v)
        return n

    def set(self, sock, val):
        if hasattr(val, "links"):
            self.nt.links.new(val, sock)
        else:
            sock.default_value = val

    def math(self, op, a, b=None, clamp=False):
        n = self.new("ShaderNodeMath", operation=op, use_clamp=clamp)
        self.set(n.inputs[0], a)
        if b is not None:
            self.set(n.inputs[1], b)
        return n.outputs[0]

    def mix(self, fac, a, b):
        n = self.new("ShaderNodeMix", data_type="RGBA")
        self.set(n.inputs[0], fac)
        self.set(n.inputs[6], a)
        self.set(n.inputs[7], b)
        return n.outputs[2]

    def smooth(self, val, lo, hi):
        n = self.new("ShaderNodeMapRange", interpolation_type="SMOOTHSTEP")
        self.set(n.inputs["Value"], val)
        n.inputs["From Min"].default_value = lo
        n.inputs["From Max"].default_value = hi
        return n.outputs["Result"]

    def noise(self, vec, scale, detail=3.0, rough=0.55):
        n = self.new("ShaderNodeTexNoise")
        self.nt.links.new(vec, n.inputs["Vector"])
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        n.inputs["Roughness"].default_value = rough
        return n.outputs[0]


PASSES = {}  # material name -> (output node, bsdf, emission colour, emission orm)


def make_src_material(name, d):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    N = Nodes(nt)
    out = N.new("ShaderNodeOutputMaterial")
    bsdf = N.new("ShaderNodeBsdfPrincipled")
    co = N.new("ShaderNodeTexCoord").outputs["Object"]
    geo = N.new("ShaderNodeNewGeometry").outputs["Normal"]

    n_large = N.noise(co, 22.0, 4.0)
    n_med = N.noise(co, 260.0, 3.0)
    n_fine = N.noise(co, 800.0, 2.0)
    stretch = N.new("ShaderNodeMapping")
    nt.links.new(co, stretch.inputs["Vector"])
    stretch.inputs["Scale"].default_value = (1.0, 0.04, 1.0)
    n_scr = N.noise(stretch.outputs["Vector"], 900.0, 2.0)

    bev = N.new("ShaderNodeBevel", samples=8)
    bev.inputs["Radius"].default_value = d["bevel"] * MM
    wide = N.new("ShaderNodeBevel", samples=8)
    wide.inputs["Radius"].default_value = 2.6 * MM
    ao = N.new("ShaderNodeAmbientOcclusion", samples=12)
    ao.inputs["Distance"].default_value = 0.022
    ao_tight = N.new("ShaderNodeAmbientOcclusion", samples=8)
    ao_tight.inputs["Distance"].default_value = 0.004

    dot = N.new("ShaderNodeVectorMath", operation="DOT_PRODUCT")
    nt.links.new(wide.outputs["Normal"], dot.inputs[0])
    nt.links.new(geo, dot.inputs[1])
    edge = N.math("SUBTRACT", 1.0, dot.outputs["Value"])
    edge = N.math("MULTIPLY", N.smooth(edge, 0.006, 0.09), N.smooth(ao_tight.outputs["AO"], 0.75, 0.98))   # convex only
    chips = N.math("MULTIPLY", edge, N.math("ADD", N.math("MULTIPLY", n_med, 1.5), 0.15))
    wear = N.smooth(chips, 0.42, 0.78)
    scuff = N.math("MULTIPLY", N.smooth(n_scr, 0.66, 0.78), N.smooth(n_large, 0.45, 0.7))
    wear = N.math("MULTIPLY", N.math("MAXIMUM", wear, N.math("MULTIPLY", scuff, 0.22)), d["wear_amt"], clamp=True)

    # Pattern height (1 = raised).
    pat = None
    kind = d.get("pattern")
    if kind:
        sep = N.new("ShaderNodeSeparateXYZ")
        nt.links.new(co, sep.inputs[0])
        pitch = d["pitch"] * MM
        if kind == "stipple":
            vor = N.new("ShaderNodeTexVoronoi", feature="F1")
            nt.links.new(co, vor.inputs["Vector"])
            vor.inputs["Scale"].default_value = 1.0 / pitch
            pat = N.math("SUBTRACT", 1.0, N.math("MULTIPLY", vor.outputs["Distance"], 1.9, clamp=True))
        else:
            axis = {"ribs_u": "Y", "ribs_v": "Z", "ribs_x": "X"}[kind]
            s = N.math("SINE", N.math("MULTIPLY", sep.outputs[axis], 2 * math.pi / pitch))
            pat = N.math("ADD", N.math("MULTIPLY", s, 2.2), 0.5, clamp=True)

    # Colour.
    n_blotch = N.noise(co, 95.0, 3.0)
    value = N.math("ADD", N.math("MULTIPLY", N.smooth(n_large, 0.3, 0.7), 0.2), 0.9)
    value = N.math("MULTIPLY", value, N.math("ADD", N.math("MULTIPLY", N.smooth(n_blotch, 0.3, 0.7), 0.12), 0.94))
    value = N.math("MULTIPLY", value, N.math("ADD", N.math("MULTIPLY", n_fine, 0.12), 0.94))
    col = N.new("ShaderNodeMix", data_type="RGBA", blend_type="MULTIPLY")
    col.inputs[0].default_value = 1.0
    col.inputs[6].default_value = (*d["color"], 1.0)
    comb = N.new("ShaderNodeCombineColor")
    for i in range(3):
        nt.links.new(value, comb.inputs[i])
    nt.links.new(comb.outputs[0], col.inputs[7])
    colour = N.mix(wear, col.outputs[2], (*d["wear"], 1.0))
    cavity = N.math("SUBTRACT", 1.0, N.smooth(ao.outputs["AO"], 0.35, 0.95))
    dirt = lerp3(d["color"], (0.02, 0.018, 0.015), 0.75)
    colour = N.mix(N.math("MULTIPLY", cavity, 0.6), colour, (*dirt, 1.0))
    if pat is not None:
        colour = N.mix(N.math("MULTIPLY", N.math("SUBTRACT", 1.0, pat), 0.3), colour, (*dirt, 1.0))

    # Roughness and metal.
    rough = N.math("ADD", d["rough"], N.math("MULTIPLY", N.math("SUBTRACT", n_large, 0.5), 0.2))
    rough = N.math("ADD", rough, N.math("MULTIPLY", N.math("SUBTRACT", n_med, 0.5), 0.1))
    rough = N.math("ADD", rough, N.math("MULTIPLY", wear, d["wear_rough"]))
    rough = N.math("ADD", rough, N.math("MULTIPLY", cavity, 0.12))
    rough = N.math("MAXIMUM", N.math("MINIMUM", rough, 1.0), 0.08)
    met = N.math("ADD", d["metal"], N.math("MULTIPLY", wear, d["wear_metal"] - d["metal"]), clamp=True)

    # Normal: rounded edges plus grain and pattern.
    height = N.math("MULTIPLY", n_fine, d["grain"])
    if pat is not None:
        height = N.math("ADD", height, N.math("MULTIPLY", pat, d["depth"]))
    height = N.math("SUBTRACT", height, N.math("MULTIPLY", wear, 0.01))
    bump = N.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 1.0
    bump.inputs["Distance"].default_value = MM
    nt.links.new(height, bump.inputs["Height"])
    nt.links.new(bev.outputs["Normal"], bump.inputs["Normal"])

    nt.links.new(colour, bsdf.inputs["Base Color"])
    nt.links.new(rough, bsdf.inputs["Roughness"])
    nt.links.new(met, bsdf.inputs["Metallic"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    em_col = N.new("ShaderNodeEmission")
    nt.links.new(colour, em_col.inputs["Color"])
    orm = N.new("ShaderNodeCombineColor")
    occl = N.math("ADD", N.math("MULTIPLY", N.smooth(ao.outputs["AO"], 0.15, 1.0), 0.72), 0.28)
    nt.links.new(occl, orm.inputs[0])
    nt.links.new(rough, orm.inputs[1])
    nt.links.new(met, orm.inputs[2])
    em_orm = N.new("ShaderNodeEmission")
    nt.links.new(orm.outputs[0], em_orm.inputs["Color"])
    PASSES[mat.name] = (nt, out, bsdf, em_col, em_orm)
    return mat


def wire_pass(kind):
    for nt, out, bsdf, em_col, em_orm in PASSES.values():
        src = {"normal": bsdf.outputs["BSDF"], "col": em_col.outputs[0], "orm": em_orm.outputs[0]}[kind]
        nt.links.new(src, out.inputs["Surface"])


def save_image(img, folder, fmt, quality=92):
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{img.name}.{'jpg' if fmt == 'JPEG' else 'png'}")
    img.filepath_raw = path
    img.file_format = fmt
    try:
        img.save(quality=quality)
    except TypeError:
        img.save()
    img.source = "FILE"
    img.filepath = path
    img.reload()
    img.pack()
    return path


# ---------------------------------------------------------------- assemble, bake, export

def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    PASSES.clear()
    scene = bpy.context.scene
    scene.unit_settings.scale_length = 1.0
    return scene


def assemble(g, src_mats):
    """One joined, triangulated, unwrapped mesh for baking; faces carry their part index."""
    part_names = list(g.parts)
    bm = bmesh.new()
    layer = bm.faces.layers.int.new("gt_part")
    for idx, name in enumerate(part_names):
        me = bpy.data.meshes.new("tmp")
        g.parts[name].bm.to_mesh(me)
        before = len(bm.faces)
        bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        bm.faces.ensure_lookup_table()
        for f in bm.faces[before:]:
            f[layer] = idx
    bmesh.ops.triangulate(bm, faces=bm.faces)
    limit = math.radians(SHARP_DEG)
    for f in bm.faces:
        f.smooth = True
    for e in bm.edges:
        e.smooth = len(e.link_faces) == 2 and e.calc_face_angle(math.pi) < limit
    me = bpy.data.meshes.new("bake")
    bm.to_mesh(me)
    bm.free()
    for m in src_mats:
        me.materials.append(m)
    obj = bpy.data.objects.new("bake", me)
    bpy.context.scene.collection.objects.link(obj)
    bpy.context.view_layer.objects.active = obj
    obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
    bpy.ops.uv.smart_project(angle_limit=math.radians(SHARP_DEG + 4), island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action="SELECT")
    try:
        bpy.ops.uv.pack_islands(rotate=True, margin_method="FRACTION", margin=0.0035, shape_method="CONCAVE")
    except TypeError:
        bpy.ops.uv.pack_islands(rotate=True, margin=0.0035)
    bpy.ops.object.mode_set(mode="OBJECT")
    return obj, part_names


def bake_textures(obj, name, size, samples, cpu, folder):
    device = ba.setup_cycles(samples, cpu)
    gt.log(TAG, f"Baking {name} at {size}px, {samples} samples on {device}")
    scene = bpy.context.scene
    scene.cycles.samples = samples
    base = ba.new_image(f"{name}_basecolor", size, False)
    normal = ba.new_image(f"{name}_normal", size, True)
    orm = ba.new_image(f"{name}_orm", size, True)
    wire_pass("col")
    ba.bake(obj, base, "EMIT")
    wire_pass("orm")
    ba.bake(obj, orm, "EMIT")
    wire_pass("normal")
    ba.bake(obj, normal, "NORMAL", normal_space="TANGENT")
    save_image(base, folder, "JPEG", 92)
    save_image(orm, folder, "JPEG", 90)
    save_image(normal, folder, "JPEG", 95)
    mat = ba.build_material(f"{name}_mat", base, normal, orm)
    obj.data.materials.clear()
    obj.data.materials.append(mat)
    obj.data.polygons.foreach_set("material_index", [0] * len(obj.data.polygons))
    for m in [m for m in bpy.data.materials if m.users == 0]:
        bpy.data.materials.remove(m)
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    return mat


def split_parts(baked, part_names, g, root):
    objs = []
    for idx, name in enumerate(part_names):
        bm = bmesh.new()
        bm.from_mesh(baked.data)
        layer = bm.faces.layers.int["gt_part"]
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != idx], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.faces.layers.int.remove(bm.faces.layers.int["gt_part"])
        pivot = g.pivots.get(name, Vector((0, 0, 0)))
        bmesh.ops.translate(bm, verts=bm.verts, vec=-pivot)
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        me.materials.append(baked.data.materials[0])
        obj = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = root
        obj.location = pivot
        objs.append(obj)
    data = baked.data
    bpy.data.objects.remove(baked)
    bpy.data.meshes.remove(data)
    return objs


def make_lens(g, root, name):
    """Nearly clear glass with a small sharp emissive dot, as the optic's second material.

    The dot textures cover only the middle DOT_SPAN mm of the lens (clamped outside), so a
    128 px image still gives the dot a crisp edge.
    """
    outline, u, cv = g.lens
    span = 8.0
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    f = bm.faces.new([bm.verts.new(P(x, u, v)) for x, v in outline])
    for loop, (x, v) in zip(f.loops, outline):
        loop[uv].uv = (0.5 + x / span, 0.5 + (v - cv) / span)
    bmesh.ops.triangulate(bm, faces=bm.faces)
    me = bpy.data.meshes.new("lens")
    bm.to_mesh(me)
    bm.free()

    size = 128
    yy, xx = np.mgrid[0:size, 0:size]
    r = np.hypot(xx - size / 2 + 0.5, yy - size / 2 + 0.5)
    dot = np.clip((0.36 / span * size - r) / 1.2 + 0.5, 0, 1)            # 0.36 mm radius, ~1 px soft edge
    glass_alpha, tint = 0.08, (0.04, 0.09, 0.14)
    base = np.zeros((size, size, 4), dtype=np.float32)
    for i in range(3):
        base[..., i] = tint[i] * (1 - dot) + (1.0, 0.05, 0.03)[i] * dot
    base[..., 3] = glass_alpha + (1 - glass_alpha) * dot
    emit = np.zeros((size, size, 4), dtype=np.float32)
    emit[..., 0], emit[..., 1], emit[..., 2], emit[..., 3] = dot, dot * 0.07, dot * 0.04, 1.0
    img_base = bpy.data.images.new(f"{name}_lens", size, size, alpha=True)
    img_base.pixels.foreach_set(base.ravel())
    img_base.pack()
    img_emit = bpy.data.images.new(f"{name}_reticle", size, size, alpha=False)
    img_emit.pixels.foreach_set(emit.ravel())
    img_emit.pack()

    mat = bpy.data.materials.new(f"{name}_lens")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Roughness"].default_value = 0.04
    bsdf.inputs["Metallic"].default_value = 0.0
    t_base = nt.nodes.new("ShaderNodeTexImage")
    t_base.image = img_base
    t_base.extension = "EXTEND"
    t_emit = nt.nodes.new("ShaderNodeTexImage")
    t_emit.image = img_emit
    t_emit.extension = "EXTEND"
    nt.links.new(t_base.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(t_base.outputs["Alpha"], bsdf.inputs["Alpha"])
    nt.links.new(t_emit.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 5.0
    mat.use_backface_culling = False
    try:
        mat.surface_render_method = "BLENDED"
    except AttributeError:
        mat.blend_method = "BLEND"
    me.materials.append(mat)
    obj = bpy.data.objects.new("lens", me)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = root
    return obj


# ---------------------------------------------------------------- stills

def look_at(obj, target):
    obj.rotation_euler = (Vector(target) - obj.location).to_track_quat("-Z", "Y").to_euler()


def setup_studio():
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_EEVEE_NEXT"
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except TypeError:
        pass
    ee = scene.eevee
    for attr, val in (("taa_render_samples", 64), ("use_raytracing", True), ("use_shadows", True)):
        if hasattr(ee, attr):
            setattr(ee, attr, val)
    world = bpy.data.worlds.new("studio")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    # Soft studio dome for reflections: bright above, darker floor, a warm and a cool side.
    tc = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(tc.outputs["Generated"], sep.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.30
    ramp.color_ramp.elements[0].color = (0.03, 0.03, 0.035, 1)
    ramp.color_ramp.elements[1].position = 0.85
    ramp.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1)
    mid = ramp.color_ramp.elements.new(0.52)
    mid.color = (0.25, 0.27, 0.3, 1)
    remap = nt.nodes.new("ShaderNodeMath")
    remap.operation = "MULTIPLY_ADD"
    nt.links.new(sep.outputs["Z"], remap.inputs[0])
    remap.inputs[1].default_value = 0.5
    remap.inputs[2].default_value = 0.5
    nt.links.new(remap.outputs[0], ramp.inputs[0])
    bands = nt.nodes.new("ShaderNodeTexWave")
    bands.inputs["Scale"].default_value = 1.6
    bands.inputs["Distortion"].default_value = 1.5
    nt.links.new(tc.outputs["Generated"], bands.inputs["Vector"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs[0].default_value = 0.55
    nt.links.new(ramp.outputs[0], mul.inputs[6])
    nt.links.new(bands.outputs[0], mul.inputs[7])
    env = nt.nodes.new("ShaderNodeBackground")
    env.inputs["Strength"].default_value = 0.5
    nt.links.new(mul.outputs[2], env.inputs["Color"])
    flat = nt.nodes.new("ShaderNodeBackground")
    flat.inputs["Color"].default_value = (0.105, 0.115, 0.13, 1)
    lp = nt.nodes.new("ShaderNodeLightPath")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(lp.outputs["Is Camera Ray"], mix.inputs[0])
    nt.links.new(env.outputs[0], mix.inputs[1])
    nt.links.new(flat.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    scene.collection.objects.link(cam)
    scene.camera = cam
    lights = []
    for nm in ("key", "fill", "rim"):
        data = bpy.data.lights.new(nm, "AREA")
        ob = bpy.data.objects.new(nm, data)
        scene.collection.objects.link(ob)
        lights.append(ob)
    return cam, lights


def place_lights(lights, cam, centre, size):
    """Key up and to the camera's left, soft fill from its right, rim from behind the gun."""
    rot = cam.rotation_euler.to_matrix()
    right, up, back = rot @ Vector((1, 0, 0)), rot @ Vector((0, 1, 0)), rot @ Vector((0, 0, 1))
    spec = (
        (back * 1.6 - right * 1.2 + up * 1.5, 26.0, 1.4, (1.0, 0.96, 0.9)),
        (back * 1.5 + right * 1.6 + up * 0.2, 7.0, 2.0, (0.85, 0.92, 1.0)),
        (-back * 1.4 + right * 0.6 + up * 1.4, 22.0, 1.2, (0.9, 0.95, 1.0)),
    )
    for ob, (off, power, sz, col) in zip(lights, spec):
        ob.location = centre + off * size
        look_at(ob, centre)
        ob.data.energy = power * size ** 2 * 6
        ob.data.size = sz * size
        ob.data.color = col


def render_stills(g, meshes, tag, folder):
    os.makedirs(folder, exist_ok=True)
    scene = bpy.context.scene
    cam, lights = setup_studio()
    bpy.context.view_layer.update()
    lo, hi = gt.world_bounds(meshes)
    centre = (lo + hi) / 2
    dims = hi - lo
    size = max(dims.y, dims.z * 1.85)
    views = []
    # side: the left side (the one the player sees), muzzle to the left of the picture
    views.append(("side", "ORTHO", centre + Vector((2.0, 0, 0)), centre, size * 1.12))
    # three-quarter: from the front right, above
    views.append(("34", "PERSP", centre + Vector((-0.62, -0.78, 0.36)).normalized() * size * (1.45 if g.kind == "rifle" else 2.1), centre, 50))
    if g.kind == "rifle":
        eye = Vector((0.10, 0.26, 0.20))
        views.append(("fp", "PERSP", eye, eye + Vector((0.0, -1.0, -0.03)), 24))
    elif g.kind == "pistol":
        eye = Vector((0.085, 0.20, 0.13))
        views.append(("fp", "PERSP", eye, eye + Vector((0.0, -1.0, -0.03)), 24))
    else:
        eye = g.sockets["sight_eye"]
        views.append(("fp", "PERSP", eye, eye + Vector((0, -1, 0)), 40))
    if "sight_iron" in g.sockets:
        eye = g.sockets["sight_iron"]
        views.append(("sight", "PERSP", eye, eye + Vector((0, -1, 0)), 40))
    paths = []
    for name, kind, loc, target, param in views:
        cam.location = loc
        look_at(cam, target)
        cam.data.type = kind
        cam.data.clip_start = 0.01
        if kind == "ORTHO":
            cam.data.ortho_scale = param
        else:
            cam.data.lens = param
        bpy.context.view_layer.update()
        place_lights(lights, cam, centre, size)
        scene.render.filepath = os.path.join(folder, f"{tag}_{name}.png")
        bpy.ops.render.render(write_still=True)
        paths.append(scene.render.filepath)
    for ob in [cam, *lights]:
        bpy.data.objects.remove(ob)
    return paths


# ---------------------------------------------------------------- main

def build_one(gun, style, opts):
    reset_scene()
    roles, sopts = style_defs(style)
    src_mats = [make_src_material(f"src_{r}", roles.get(r, roles["small"])) for r in ROLES]
    g = BUILDERS[gun](sopts)
    name = g.name
    tris_by_part = {p: s.tris() for p, s in g.parts.items()}
    baked, part_names = assemble(g, src_mats)
    size = opts["size"] if g.kind != "optic" else min(opts["size"], 1024)
    folder = os.path.join(opts["blend"], "textures", style)
    bake_textures(baked, name, size, opts["samples"], opts["cpu"], folder)

    root = bpy.data.objects.new(name, None)
    root.empty_display_size = 0.05
    bpy.context.scene.collection.objects.link(root)
    meshes = split_parts(baked, part_names, g, root)
    if g.lens:
        meshes.append(make_lens(g, root, name))
    for sname, pos in g.sockets.items():
        e = bpy.data.objects.new(sname, None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 0.02
        e.location = pos
        e.parent = root
        bpy.context.scene.collection.objects.link(e)
    bpy.context.view_layer.update()

    os.makedirs(opts["blend"], exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(opts["blend"], f"{style}_{name}.blend"), compress=True)
    out_dir = os.path.join(opts["out"], style)
    ok = ew.process(root, {"out": out_dir, "force": False, "roots": None})
    gt.log(TAG, f"{style}/{name}: parts {tris_by_part}; export check {'passed' if ok else 'FAILED'}")
    if opts["render"]:
        for p in render_stills(g, meshes, f"{style}_{gun}", opts["renders"]):
            gt.log(TAG, f"Rendered {p}")
    return ok


def parse_args():
    argv = gt.script_args()
    opts = {"gun": "all", "style": "all", "out": os.path.join(REPO, "review", "assets", "models"),
            "renders": None, "blend": "D:/claude/greytrace-assets/blender/review", "size": 2048, "samples": 48,
            "render": True, "cpu": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg in ("--gun", "--style", "--out", "--renders", "--blend"):
            opts[arg[2:]] = argv[i + 1]
            i += 1
        elif arg in ("--size", "--samples"):
            opts[arg[2:]] = int(argv[i + 1])
            i += 1
        elif arg == "--fast":
            opts["size"], opts["samples"] = 512, 6
        elif arg == "--no-render":
            opts["render"] = False
        elif arg == "--cpu":
            opts["cpu"] = True
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    opts["gun"] = list(BUILDERS) if opts["gun"] == "all" else opts["gun"].split(",")
    opts["style"] = ["a", "b", "c"] if opts["style"] == "all" else opts["style"].split(",")
    if not opts["renders"]:
        opts["renders"] = os.path.join(os.path.dirname(os.path.abspath(opts["out"])), "renders")
    return opts


def main():
    opts = parse_args()
    os.makedirs(opts["out"], exist_ok=True)
    styles = []
    for s in ("a", "b", "c"):
        _, so = style_defs(s)
        styles.append({"id": s, "name": so["name"], "description": so["description"]})
    with open(os.path.join(opts["out"], "styles.json"), "w", encoding="utf-8") as f:
        json.dump(styles, f, indent=2)
    failed = []
    for style in opts["style"]:
        for gun in opts["gun"]:
            if gun not in BUILDERS:
                raise SystemExit(f"[{TAG}] Unknown gun {gun!r}; expected one of {', '.join(BUILDERS)}.")
            if not build_one(gun, style, opts):
                failed.append(f"{style}/{gun}")
    if failed:
        gt.log(TAG, f"Export check failed for: {', '.join(failed)}")
        sys.exit(1)
    gt.log(TAG, "Done.")


if __name__ == "__main__":
    main()
