"""Generate the guns and optics from code, for the review page and (--final) for the game.

Run inside Blender 4.5. Everything is procedural: the script models each piece
with bmesh (profiles, lofts, lathes, boolean cuts), gives every piece a procedural
Cycles material (edge wear, grain, roughness variation, grip texture), bakes it all
into one texture set (base colour, tangent normal, ORM), splits the moving parts
into their own objects, runs the export_weapon_glb.py check and renders EEVEE stills.

  blender --background --python scripts/blender/make_review_guns.py -- --gun forge --style a
  Options (after the bare `--`):
    --gun LIST      forge, wren or all (comma separated; default all)
    --style LIST    a, b, c or all (default all)
    --out DIR       GLB folder (default review/assets/models); files land in DIR/<style>/
    --renders DIR   stills folder (default review/assets/renders)
    --blend DIR     working .blend and textures (default D:/claude/greytrace-assets/blender/review)
    --size PX       texture size for the guns (default 2048; an optic never uses more than 1024)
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
    "eyepiece", "edge", "inside", "brass", "bullet",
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
    # Iron sights: matte, barely worn, so they stay thin dark outlines.
    roles["sight"] = dict(color=srgb("#141516"), rough=0.7, metal=0.3, wear=srgb("#5a5c60"), wear_amt=0.12,
                          wear_rough=-0.05, wear_metal=0.6, grain=0.02, bevel=0.4)
    roles["mount"] = with_(roles["mount"], wear_amt=0.3)
    # The optic at the eye: dark but clearly lighter than what is behind it, with bright bevels that draw its shape.
    roles["eyepiece"] = dict(color=srgb("#2b2e33"), rough=0.55, metal=0.2, wear=srgb("#5d6168"), wear_amt=0.35,
                             wear_rough=-0.08, wear_metal=0.4, grain=0.015, bevel=0.3)
    roles["edge"] = dict(color=srgb("#7c838c"), rough=0.4, metal=0.35, wear=srgb("#9aa1aa"), wear_amt=0.2,
                         wear_rough=-0.05, wear_metal=0.4, grain=0.0, bevel=0.1)
    # What a reload shows: the inside of ports and wells (dark metal, not a black hole), and the ammunition.
    roles["inside"] = metal("#1f2226", rough=0.6, wear="#3f4247", wear_amt=0.2, metallic=0.5, bevel=0.6)
    roles["brass"] = metal("#a5854f", rough=0.34, wear="#d0b888", wear_amt=0.35, metallic=1.0, bevel=0.3)
    roles["bullet"] = metal("#8a4a2b", rough=0.4, wear="#b9795a", wear_amt=0.25, metallic=1.0, bevel=0.3)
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


def prism(poly, x0, x1, mat, c=0.0, c0=None, c1=None, rnd=False, ease=None):
    """Extrude a (u, v) outline from x0 to x1. c chamfers the outline edge at either end
    (c0/c1 per end); rnd turns the chamfer into a three-step round. ease: {corner: share}, how much
    of the chamfer a corner gets; where the outline is narrow the chamfers of its two sides would cross."""

    def ring(ins):
        out = inset(poly, ins)
        for i, share in (ease or {}).items():
            out[i] = inset(poly, ins * share)[i]
        return out

    c0 = c if c0 is None else c0
    c1 = c if c1 is None else c1
    rings = [(x0 + dx, ring(ins)) for dx, ins in _steps(c0, rnd)]
    rings += [(x1 - dx, ring(ins)) for dx, ins in reversed(_steps(c1, rnd))]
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
        self.hinges = {}          # empty name -> (position, [child parts]): a pivot node the parts hang from
        self.parents = {}         # part -> the part (or hinge) it moves with
        self.copies = {}          # part name -> (part whose mesh it shows, position)
        self.hidden = set()       # parts only a reload shows: exported at HIDDEN_SCALE
        self.glass = None         # optics: (outline in (x, v), u, whether one sees through it), the glass at the eye
        self.lenses = []          # scopes: [(radius, u, axis height)], the lens at the front
        self.fp_eye = None        # authoring (x, u, v) of the first-person still's camera

    def add(self, part, *solids):
        dst = self.parts.setdefault(part, Solid())
        for s in solids:
            for item in (s if isinstance(s, (list, tuple)) else [s]):
                dst.merge(item)

    def socket(self, name, x, u, v):
        self.sockets[name] = P(x, u, v)

    def pivot(self, part, x, u, v):
        self.pivots[part] = P(x, u, v)

    def hinge(self, name, x, u, v, *children):
        """An empty at (x, u, v) that the given parts are parented to, so the game can swing them on it."""
        self.hinges[name] = (P(x, u, v), list(children))
        for child in children:
            self.parents[child] = name

    def child(self, part, parent, x, u, v, hidden=False):
        """`part` has its origin at (x, u, v) and moves with `parent`."""
        self.pivot(part, x, u, v)
        self.parents[part] = parent
        if hidden:
            self.hidden.add(part)

    def copy(self, part, source, parent, x, u, v, hidden=False):
        """Another node with the mesh of `source`: the same triangles and texture, its origin at (x, u, v)."""
        self.copies[part] = (source, P(x, u, v))
        self.child(part, parent, x, u, v, hidden)


# The scale of a part that is not there until a reload brings it: every viewer hides it without knowing about it,
# and the game shows it by setting the scale to 1 (it hides a magazine the same way, gun-parts.ts).
HIDDEN_SCALE = 1e-4


# ---------------------------------------------------------------- what a reload shows

def cartridge(x, u, v, length, r, rifle=True, segs=12):
    """A round along the barrel with its base at u; a rifle round has a shoulder, a pistol round a blunt nose."""
    neck, waist = (r * 0.6, 0.66) if rifle else (r * 0.97, 0.7)
    prof = [(0, 0), (0, r * 0.42), (0, r), (1.6, r), (2.4, r * 0.84), (3.4, r), (length * waist, r * 0.96)]
    mats = ["bullet"] + ["brass"] * 5
    if rifle:
        prof += [(length * 0.73, neck), (length * 0.8, neck)]
        mats += ["brass", "brass"]
        nose = [(length * 0.8, neck * 0.94), (length * 0.9, neck * 0.7), (length * 0.97, neck * 0.32), (length, 0)]
    else:
        nose = [(length * waist, neck * 0.92), (length * 0.86, neck * 0.82), (length * 0.96, neck * 0.5), (length, 0)]
    prof += nose
    mats += ["brass"] + ["bullet"] * (len(nose) - 1)
    return lathe("u", x, v, [(u + t, q) for t, q in prof], segs, "brass", mats=mats)


def mag_feed(g, body, u0, u1, top, hw, r, length, mat, rifle=True, lean=0.0):
    """The open top of a magazine `body`: hollow, a follower, two feed lips, and the next two rounds as `part_mag_rounds`,
    a child of `part_mag` that the game hides when the magazine is empty. u0, u1: rear and front of the top edge;
    `lean`: how far the magazine runs forward for each mm up."""
    def box(a, b, lo, hi):
        return [(a + lean * lo, top + lo), (b + lean * lo, top + lo), (b + lean * hi, top + hi), (a + lean * hi, top + hi)]

    g.add("part_mag", boolean(body, [prism(box(u0 + 1.6, u1 - 1.8, -15, 5), -hw + 1.3, hw - 1.3, "inside")]))
    g.add("part_mag", prism(box(u0 + 2.2, u1 - 2.4, -13.5, -11), -hw + 1.8, hw - 1.8, "mag_base", c=0.6))
    grip_at = (u0 + 1.0, u0 + (u1 - u0) * 0.62)
    lip = [(hw - 0.2, top - 3.5), (hw - 0.2, top - 0.6), (hw - 1.4, top + 0.6), (r * 0.62, top + r * 0.55), (r * 0.62, top + r * 0.55 - 1.0),
           (hw - 1.9, top - 0.9), (hw - 1.9, top - 3.5)]
    for side in (lip, mirrored(lip)):
        g.add("part_mag", loft_c(side, *grip_at, 0.3, mat))
    first, second = (1.6, -2.4) if rifle else (0.0, 0.0)
    R = "part_mag_rounds"
    g.add(R, cartridge(first, u0 + 2.4, top - r * 0.62, length, r, rifle, 10))
    g.add(R, cartridge(second, u0 + 2.4 - lean * r * 1.7, top - r * 2.3, length, r, rifle, 10))
    g.child(R, "part_mag", 0, u0 + 2.4, top)


def chamber(g, cv, u, r, bore):
    """The rear end of the barrel, seen through an open port: a steel ring round a dark bore."""
    g.add("body", lathe("u", 0, cv, [(u + 9, 0), (u + 7, 0), (u + 7, bore), (u + 0.7, bore), (u, bore + 0.7), (u, r), (u + 9, r)], 20, "steel",
                        mats=["inside", "inside", "inside", "steel", "steel", "steel"]))


def bolt_body(cv, u0, u1, r, segs=18):
    """A bolt with a waist and a finished face at the front: recessed, with a firing pin hole and an extractor on the right."""
    a = u0 + (u1 - u0) * 0.5
    b = max(a + 8, u1 - 26)
    prof = [(u0, 0), (u0, r - 0.6), (u0 + 0.6, r), (a, r), (a + 1.6, r - 1.3), (b, r - 1.3), (b + 1.6, r), (u1 - 7, r), (u1 - 6.4, r - 0.8),
            (u1 - 5.4, r - 0.8), (u1 - 4.8, r), (u1 - 0.6, r), (u1, r - 0.6), (u1, r * 0.66), (u1 - 1.4, r * 0.62), (u1 - 1.4, 1.1), (u1 - 3, 1.1), (u1 - 3, 0)]
    mats = ["steel"] * 14 + ["steel", "inside", "inside"]
    claw = prism(rect(u1 - 13, u1 + 0.3, cv - 1.9, cv + 1.9, c=0.6), -r - 0.5, -r * 0.62, "small", c0=0.4, c1=0)
    return [lathe("u", 0, cv, prof, segs, "steel", mats=mats), claw]


def raceway(cv, r, u0, u1):
    """Cutter: the round channel a bolt runs in."""
    return lathe("u", 0, cv, [(u0, r + 0.5), (u1, r + 0.5)], 18, "inside")


# ---------------------------------------------------------------- iron sights

# Pistols are drawn through a wider view (adsGunFov 38 instead of the 30 their sights were drawn for):
# this much larger, they look the same (tan 19 / tan 15 degrees).
PISTOL_SIGHTS = 1.285


def arc(r, a0, a1, n, cy=0.0):
    """Points on a circle of radius r about (0, cy), from a0 to a1 degrees."""
    return [(r * math.cos(math.radians(a0 + (a1 - a0) * i / n)), cy + r * math.sin(math.radians(a0 + (a1 - a0) * i / n)))
            for i in range(n + 1)]


def mirrored(outline):
    return [(-x, y) for x, y in reversed(outline)]


class IronSight:
    """The iron sight of one gun, drawn in mm: x sideways, z along the barrel from the grip (as in the GLB) and y up
    from the hit line. The hit line is `line` (authoring v); the bullet goes there. Every edge that faces the eye is
    chamfered, so it catches the light. The bright mark is not modelled: the game draws it at `sight_mark`
    (src/game/weapons/iron-sights.ts), over the dark post that ends just below the line."""

    def __init__(self, g, line, h, rear="part_sight_rear", front="part_sight_front", scale=1.0):
        self.g, self.line, self.h, self.k = g, line, h, scale
        self.parts = {"rear": rear, "front": front}
        self.on = rear

    def at(self, which):
        self.on = self.parts[which]
        return self

    def on_slide(self):
        """Both sights ride on a pistol's slide. Parts of their own all the same: an optic takes their place."""
        for part in self.parts.values():
            self.g.child(part, "part_bolt", 0, ORIGIN[0], self.line - self.h * self.k)
        return self

    def eye(self, z):
        """What the eye's distance is measured from: the rear sight, or the bead of a gun without one."""
        self.g.socket("sight_eye_iron", 0, z + ORIGIN[0], self.line)

    def mark(self, z):
        """The plane the bright mark is drawn in: just in front of the post, seen from the eye."""
        self.g.socket("sight_mark", 0, z + ORIGIN[0], self.line)

    def _place(self, outline):
        return [(x * self.k, self.line + y * self.k) for x, y in outline]

    def sec(self, outline, z0, z1, c=0.25, both_sides=False):
        """An (x, y) outline pushed along the barrel."""
        for o in (outline, mirrored(outline)) if both_sides else (outline,):
            self.g.add(self.on, loft_c(self._place(o), z0 + ORIGIN[0], z1 + ORIGIN[0], c, "sight"))

    def box(self, x0, x1, y0, y1, z0, z1, c=0.25):
        self.sec([(x0, y0), (x1, y0), (x1, y1), (x0, y1)], z0, z1, c)

    def ribbon(self, outer, inner, z0, z1, closed=True, c=0.2):
        """A band between two runs of points: hoops, arcs, frames. Its thickness may change along the way."""
        s = Solid()
        u0, u1 = z0 + ORIGIN[0], z1 + ORIGIN[0]
        outer, inner = self._place(outer), self._place(inner)
        rings = []
        for a, b in zip(outer, inner):
            f = min(0.3, c / max(math.hypot(a[0] - b[0], a[1] - b[1]), 1e-6))
            mix = lambda p, q: (p[0] + (q[0] - p[0]) * f, p[1] + (q[1] - p[1]) * f)
            run = [(u0 + c, a), (u1 - c, a), (u1, mix(a, b)), (u1, mix(b, a)), (u1 - c, b), (u0 + c, b), (u0, mix(b, a)), (u0, mix(a, b))]
            rings.append([P(x, u, v) for u, (x, v) in run])
        n = len(rings)
        for i in range(n if closed else n - 1):
            a, b = rings[i], rings[(i + 1) % n]
            for j in range(8):
                k = (j + 1) % 8
                s.face([a[j], a[k], b[k], b[j]], "sight")
        if not closed:
            s.cap(rings[0], "sight")
            s.cap(rings[-1], "sight")
        self.g.add(self.on, s.finish())

    def hoop(self, r0, r1, z, t=2.0, n=56, c=0.15):
        self.ribbon(arc(r1, 0, 360, n)[:-1], arc(r0, 0, 360, n)[:-1], z - t / 2, z + t / 2, c=c)

    def foot(self, hw, z, length=8.0, top=2.0):
        """A stepped clamp on the rail: a mount from the hip, low and narrow in the sight picture."""
        self.box(-hw, hw, -self.h - 1.6, -self.h + top * 0.6, z - length / 2, z + length / 2, c=0.4)
        self.box(-hw * 0.62, hw * 0.62, -self.h, -self.h + top, z - length * 0.36, z + length * 0.36, c=0.3)

    def riser(self, hw, z, drop, length=15.0):
        """Under a foot that stands higher than the fore-end: a narrow tower, so the view past it stays open."""
        low = [(-hw - 1.2, -self.h - drop - 0.6), (hw + 1.2, -self.h - drop - 0.6), (hw, -self.h), (-hw, -self.h)]
        self.sec(low, z - length / 2, z + length / 2, c=0.6)

    def buttress(self, outline, z, t, length, c=0.2):
        """An upright outline that runs out in a wedge along the barrel: a solid piece from the hip, never a stick."""
        foot = min(y for _, y in outline)
        low = [(x, foot + (y - foot) * 0.12) for x, y in outline]
        u = z + ORIGIN[0]
        rows = [(u - t / 2, inset(self._place(outline), c)), (u - t / 2 + c, self._place(outline)), (u + t / 2, self._place(outline)),
                (u + t / 2 + length, self._place(low))]
        self.g.add(self.on, loft(rows, "sight"))

    def stem(self, y1, w0, w1, z, length=9.0):
        """From the foot up to y1, half as wide as w0 at the foot and w1 at the top."""
        b = -self.h + 1
        self.buttress([(-w0, b), (w0, b), (w1, y1), (-w1, y1)], z, 2.0, length)

    def post(self, z, base, neck, top, shoulder, up=1.2, t=2.0, length=8.0):
        """The dark front post: `base` half wide at the rail, `neck` from `shoulder` up to `top`."""
        b = -self.h + up
        self.buttress([(-base, b), (base, b), (neck, shoulder), (neck, top), (-neck, top), (-neck, shoulder)], z, t, length, c=0.12)


def cup_sights(g, slide_top):
    """Wren, the Cup: a round cup cut into a solid block, and a square post."""
    s = IronSight(g, slide_top + 11.5 * PISTOL_SIGHTS, 11.5, scale=PISTOL_SIGHTS).on_slide()
    cup = [(x * 5.9, -0.4 + y * 7.9) for x, y in arc(1, 0, -180, 28)]
    s.sec([(-8, -11.9), (8, -11.9), (8, -1.2), (7.2, -0.4), *cup, (-7.2, -0.4), (-8, -1.2)], -19, -14.5, c=0.3)
    s.at("front").post(155, 1.0, 0.45, -0.6, -2.2, up=-0.3, t=3)
    s.eye(-17.5)
    s.mark(153.2)


def feeler_sights(g, slide_top):
    """Hornet, the Feelers: two slim feelers that lean outward, and a post under a short flat bar."""
    s = IronSight(g, slide_top + 11 * PISTOL_SIGHTS, 11, scale=PISTOL_SIGHTS).on_slide()
    s.box(-5.8, 5.8, -11.4, -10, -21, -13.5, c=0.4)
    s.sec([(4.1, -10.6), (5.4, -10.6), (9.7, 5.6), (8.9, 5.6)], -18.8, -16.2, c=0.2, both_sides=True)
    s.at("front").buttress([(-0.75, -11.4), (0.75, -11.4), (0.6, -1), (-0.6, -1)], 138, 3, 7, c=0.15)
    s.eye(-17.5)
    s.mark(136.2)


def round_top(low, edge, top, r, n=6):
    """The upper end of a post right of the middle, from its inner edge (the line low -> edge) over a round top of radius r
    whose highest point is at `top`. Also returns the middle of the round, for the outer edge."""
    dx, dy = edge[0] - low[0], edge[1] - low[1]
    length = math.hypot(dx, dy)
    nx, ny = dy / length, -dx / length                                          # from the edge into the post
    cy = top - r
    t = (cy - ny * r - low[1]) / dy
    cx = low[0] + dx * t + nx * r
    start = math.degrees(math.atan2(-ny, -nx))
    return [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a))) for a in (start - (start + 17) * i / n for i in range(n + 1))]


def fang_sights(g, rail_top, u):
    """Anvil, the Fangs: two short slim posts with round tops and a wide V between them, and a tall slim blade."""
    s = IronSight(g, rail_top + 11 * PISTOL_SIGHTS, 11, scale=PISTOL_SIGHTS)
    # Clockwise from the inner edge over the top to the outer one. The posts reach to 1.3 mm under the hit line, beside the
    # lower half of the bright mark: higher and thicker ones (3.4 and a round of 1.3) stood too much in the picture.
    tip = round_top((0.5, -9.4), (8.2, 3.4), -1.3, 0.78)
    s.sec([(-3.9, -11.4), (3.9, -11.4), *reversed(tip), (0.5, -9.4), (-0.5, -9.4), *((-x, y) for x, y in tip)], 15.2, 19.2, c=0.3)
    s.at("front").post(u - ORIGIN[0], 0.95, 0.45, -0.5, -4.2, up=-0.3, t=9, length=5)
    s.eye(17)
    s.mark(u - ORIGIN[0] - 5)


def rounded_frame(w, y0, y1, r, n=6):
    """A frame's outline from the middle of its foot round and back: half as wide as w, with corners of radius r."""
    out = []
    for cx, cy, a0 in ((w - r, y0 + r, -90), (w - r, y1 - r, 0), (-w + r, y1 - r, 90), (-w + r, y0 + r, 180)):
        out += [(cx + r * math.cos(math.radians(a0 + 90 * i / n)), cy + r * math.sin(math.radians(a0 + 90 * i / n))) for i in range(n + 1)]
    return out


def window_sights(g, rail_top, u):
    """Lancer, the Window: one thin wide frame with round corners, and one dot that seems to float in it, on a needle."""
    s = IronSight(g, rail_top + 14 * PISTOL_SIGHTS, 14, scale=PISTOL_SIGHTS)
    s.at("rear").foot(6.5, -22)
    # The window folds down on its foot: its own part, hinged where it stands on it.
    s.on = "part_sight_rear_leaf"
    g.child(s.on, "part_sight_rear", 0, -22 + ORIGIN[0], s.line - 12.4 * s.k)
    s.ribbon(rounded_frame(10.3, -8.6, 8, 5.2), rounded_frame(9.6, -7.9, 7.3, 4.5), -24, -20, c=0.18)
    s.sec([(-5, -13.2), (5, -13.2), (6.4, -8.3), (-6.4, -8.3)], -23.6, -20.4, c=0.3)
    s.eye(-22)
    z = u - ORIGIN[0]
    s.at("front").foot(1.8, z, 10, top=1.2)
    s.buttress([(-0.8, -13), (0.8, -13), (0.24, -7), (0.2, -2), (-0.2, -2), (-0.24, -7)], z, 1.6, 6, c=0.06)
    # Behind the bright dot the game draws, so that it is a dot from the side as well.
    ball = [(-1.2, 0), (-1.2, 1.3), (-0.3, 1.6), (0.8, 1.2), (1.5, 0)]
    g.add(s.on, lathe("u", 0, s.line - 2.4, [(u + du, r) for du, r in ball], 12, "sight"))
    s.mark(z - 1.8)


def crescent_sights(g, rail_top):
    """Viper, the Crescent: a crescent moon open to the sky, and a post for the bead between its horns."""
    s = IronSight(g, rail_top + 15, 15)
    s.at("rear").foot(5.4, -8)
    s.stem(-7.3, 2.6, 1.2, -8)
    s.ribbon(arc(8, 25, -205, 56), arc(7.35, 18.5, -198.5, 56, 0.95), -9, -7, closed=False)
    s.eye(-8)
    s.at("front").foot(2, 200, 12)
    s.post(200, 1.0, 0.4, -1, -3)
    s.mark(198.2)


def halo_sights(g, rail_top):
    """Hush, the Halo: a small ring floats inside a thin hoop, with a needle for the bead in its centre."""
    s = IronSight(g, rail_top + 16, 16)
    s.at("rear").foot(5, -10)
    s.stem(-6.1, 2, 0.75, -10)
    s.hoop(6, 6.5, -10)
    s.eye(-10)
    s.at("front").foot(1.6, 128, 12)
    s.stem(-5.1, 1.2, 0.45, 128)
    s.hoop(4.92, 5.4, 128, 1.6, n=48)
    s.box(-0.32, 0.32, -5.1, -0.7, 127.5, 128.5, c=0.1)
    s.mark(126.2)


def bead_sight(g, rib_top, u):
    """Breach, the Bead on a rib: one round bead at the end of the raised rib, and no rear sight."""
    z = u - ORIGIN[0]
    s = IronSight(g, rib_top + 13, 13).at("front")
    s.box(-1.8, 1.8, -13.4, -10.5, z - 7, z + 7, c=0.4)
    s.buttress([(-1.5, -11), (1.5, -11), (0.8, -3.2), (-0.8, -3.2)], z, 3, 6, c=0.3)
    # Behind the bright face, so that it is a bead from the side as well.
    ball = [(-1.7, 0), (-1.7, 1.7), (-0.4, 2.05), (1, 1.6), (2, 0)]
    g.add(s.on, lathe("u", 0, s.line - 3.1, [(u + du, r) for du, r in ball], 16, "sight"))
    s.eye(z)
    s.mark(z - 3)


def tent_sights(g, rail_top):
    """Arc, the Tent: two thin bars meet above the target, with one tapering needle inside."""
    s = IronSight(g, rail_top + 17, 17)
    s.at("rear").ribbon([(-10.7, -17.4), (10.7, -17.4), (10.7, -17), (0.75, 9.4), (-0.75, 9.4), (-10.7, -17)],
                        [(-9.7, -16.2), (9.7, -16.2), (9.66, -16.1), (0.3, 8.8), (-0.3, 8.8), (-9.66, -16.1)], -101, -99)
    s.box(-10.7, 10.7, -17.4, -16.2, -103, -95, c=0.3)
    s.sec([(8.4, -17.4), (11, -17.4), (11, -15.4), (9.6, -14)], -103, -95, c=0.3, both_sides=True)
    s.eye(-100)
    s.at("front").foot(1.8, 90, 12)
    s.post(90, 1.05, 0.42, -0.3, -2.9)
    s.mark(88.2)


def diamond_sights(g, rail_top, drop):
    """Forge, the Diamond: a thin square frame standing on its corner, and an arrow-head post on a tower."""
    s = IronSight(g, rail_top + 22, 22)
    s.at("rear").foot(5, 12)
    s.stem(-7.5, 2.4, 0.8, 12)
    s.ribbon([(0, -8), (8, 0), (0, 8), (-8, 0)], [(0, -7.2), (7.2, 0), (0, 7.2), (-7.2, 0)], 11, 13)
    s.eye(12)
    s.at("front").riser(3.0, 510, drop)
    s.foot(3.4, 510, 11)
    s.post(510, 1.2, 0.8, -3.4, -6)
    s.mark(508.2)


def hoop_sights(g, rail_top, drop):
    """Tally, the Split hoop: two arcs left and right with nothing above or below, and a fine post on a tower."""
    s = IronSight(g, rail_top + 20, 20)
    s.at("rear").foot(5.8, -16)
    for a0, a1 in ((-52, 52), (128, 232)):
        s.ribbon(arc(7.2, a0, a1, 24), arc(6.6, a0, a1, 24), -17, -15, closed=False)
    s.sec([(3.95, -5.2), (4.5, -5.7), (5.6, -19), (4.1, -19)], -17, -15, c=0.15, both_sides=True)
    s.sec([(4.4, -19.5), (5.8, -19.5), (5.4, -15), (4.5, -15)], -19, -11, c=0.25, both_sides=True)
    s.eye(-16)
    s.at("front").riser(3.0, 424, drop)
    s.foot(3.4, 424, 11)
    s.post(424, 1.1, 0.72, -1, -4.6)
    s.mark(422.2)


def ladder_sights(g, rail_top):
    """Pike, the Ladder: two tall rails with a low rung, and a post for the tall triangle."""
    s = IronSight(g, rail_top + 20, 20)
    s.at("rear").foot(6.6, -20)
    s.sec([(5.2, -19), (6.3, -19), (5.95, 5.2), (5.2, 5.2)], -21, -19, c=0.2, both_sides=True)
    s.sec([(5.2, -19), (6.5, -19), (6.2, -12.5), (5.2, -12.5)], -23, -14, c=0.25, both_sides=True)
    s.box(-5.3, 5.3, -6.6, -6, -20.8, -19.2, c=0.15)
    s.eye(-20)
    s.at("front").foot(1.8, 158, 12)
    s.post(158, 1.1, 0.5, -1.9, -3.4)
    s.mark(156.2)


def horizon_sights(g, rail_top, drop):
    """Kestrel, the Horizon: one thin level bar, broken in the middle, and a post for the dot in the gap, on a tower."""
    s = IronSight(g, rail_top + 23, 23)
    s.at("rear").foot(6, -22)
    s.sec([(2.4, -0.28), (9.0, -0.28), (5.7, -22), (6.9, -22), (9.6, 0.28), (2.4, 0.28)], -23, -21, c=0.15, both_sides=True)
    s.sec([(5.5, -22.5), (7, -22.5), (7.6, -15), (6.7, -15)], -25, -16, c=0.25, both_sides=True)
    s.eye(-22)
    s.at("front").riser(2.8, 500, drop)
    s.foot(3.2, 500, 11)
    s.post(500, 1.05, 0.7, -1.6, -5)
    s.mark(498.2)


def arch_sights(g, rail_top, u):
    """Grinder, the Arch: a heavy square arch, and a broad shoulder that narrows to a small tip. On its two towers."""
    s = IronSight(g, rail_top + 18, 18)
    s.at("rear").box(-9.8, 9.8, -20.5, -16.4, -34.5, -25.5, c=0.5)
    s.sec([(-9.4, -17), (-8.4, -17), (-8.4, 5.2), (-6.4, 7.2), (6.4, 7.2), (8.4, 5.2), (8.4, -17), (9.4, -17), (9.4, 5.7), (6.9, 8.2),
           (-6.9, 8.2), (-9.4, 5.7)], -31, -29, c=0.25)
    s.sec([(8.4, -17), (9.8, -17), (9.4, -9), (8.4, -9)], -34, -24, c=0.3, both_sides=True)
    s.eye(-30)
    z = u - ORIGIN[0]
    s.at("front").foot(3.4, z, 11)
    s.buttress([(-2.9, -17), (2.9, -17), (2.5, -9), (0.85, -5), (0.85, -1), (-0.85, -1), (-0.85, -5), (-2.5, -9)], z, 2, 7, c=0.2)
    s.mark(z - 1.8)


# ---------------------------------------------------------------- Forge (rifle)

def build_forge(o):
    g = Gun("gt_wpn_forge", "rifle", (18, -92))
    B = "body"

    # Upper receiver: one billet slab, pockets and ports cut in.
    up = prism([(0, -20), (0, 15), (13, 30), (230, 30), (230, -20)], -20, 20, "upper", c=3)
    pocket = prism([(24, -12), (84, -12), (92, -4), (92, 8), (30, 8), (24, 2)], 18.8, 26, "upper")
    up = boolean(up, [
        prism(rect(96, 166, -5, 15, c=2.5), -26, 0, "inside"),            # ejection port (right)
        raceway(4, 10.5, 20, 177),
        prism(rect(110, 170, -30, 2), -7.5, 7.5, "inside"),                # to the magazine
        prism(rect(118, 216, 9.5, 15.5, c=2), 8, 26, "inside"),            # charging slot (left)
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
    g.add("part_bolt", bolt_body(4, 64, 167.5, 10.5))
    chamber(g, 4, 168, 11, 6.4)
    g.add("part_round", cartridge(0, 166.4, 4, 57, 5.8))
    g.child("part_round", "part_bolt", 0, 166.4, 4, hidden=True)
    g.pivot("part_bolt", 0, 64, 4)

    # Charging handle (left), selector, bolt catch, mag release.
    CH = "part_charge"
    g.add(CH, prism(rect(191, 213, 9.8, 15.2, c=1.5), 12, 21, "small", c0=0, c1=1))
    g.add(CH, prism(rect(150, 194, 10.4, 14.6, c=0.8), 11.5, 16, "steel", c=0.5))
    g.pivot(CH, 28, 204, 12.5)
    g.add(CH, lathe("x", 204, 12.5, [(19, 3.2), (21, 3.2), (21.5, 5.6), (34, 5.6), (35.5, 4.2), (35.5, 0)], 12, "knob"))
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
    low = boolean(low, [prism(rect(106, 174, -95, -10), -11.5, 11.5, "inside")])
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
    g.add("part_trigger", prism(strip([(73, -44), (69, -55), (69.5, -64), (74, -70)], 5), -3.6, 3.6, "trigger", c=1.2))
    g.pivot("part_trigger", 0, 72, -42)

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
    mag_feed(g, mag, 108, 172, -28, 10.5, 5.8, 57, "mag")
    # The catch behind the magazine: pushed forward to rock it out.
    g.add("part_mag_catch", prism(strip([(103.5, -78), (102, -86), (98, -94)], 3.4), -5.5, 5.5, "small", c=0.9))
    g.pivot("part_mag_catch", 0, 103.5, -79)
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
        slots(lambda uc, vc: stadium(uc, vc, 36, 8), row[:-1], 90, 3, sides=False)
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

    # The fore-end is lower than the receiver's rail, so it covers less of the target; the front sight has its tower.
    diamond_sights(g, 35.8, drop=5.8)

    g.socket("socket_optic", 0, 96, 36.3)
    g.socket("socket_muzzle", 0, 650, 0)
    g.socket("socket_mag", 0, 140, -78)
    g.socket("socket_hand_l", 0, 296, -25)
    g.socket("socket_eject", -20, 131, 5)
    return g


# ---------------------------------------------------------------- Wren (pistol)

def slide_bridge(g):
    """Wren and Hornet: what carries an optic. A plate over the slide on one leg from the frame, so the optic stands still while
    the slide runs back under it: on the slide it would jump at the eye with every shot. The leg is on the right, behind the
    port, where no hand works. A part of its own, shown only under an optic."""
    M = "part_optic_mount"
    g.add(M, prism(rect(-44, -8, 26.8, 28.0, c=0.35), -12.0, 11.4, "mount", c=0.6))
    # The leg goes down close along the slide, wide at the plate and narrow at its foot.
    leg = loft([(u, [(-17.1, -8.6), (-15.1, -8.6), (-15.1, 16.4), (-10.6, 25.6), (-11.6, 27.6), (-12.6, 27.3), (-17.1, 17.2)]) for u in (-41, -11)], "mount")
    g.add(M, boolean(leg, [prism(shape, -20, -5, "mount") for shape in (
        [(-45, -12), (-33, -12), (-33, 4), (-39, 14), (-41.4, 24), (-45, 24)],
        [(-7, -12), (-7, 24), (-10.6, 24), (-13, 14), (-17, 4), (-17, -12)],
        [(-34, 15.5), (-18, 15.5), (-21, 5.5), (-29.5, 5.5)])]))
    g.add(M, prism(rect(-33, -17, -8.6, -1.6), -15.2, -12.6, "mount"))
    for u in (-29, -21):
        g.add(M, screw(16.6, u, -5, 2.5).mirror_x())
    g.pivot(M, 0, -25, 26)


def pistol_breech(g):
    """Wren and Hornet: the barrel's block with its chamber and the ramp a round climbs, open to the shooter when the slide is back."""
    block = prism(rect(21, 59, 5, 19.3, c=1), -8.6, 8.6, "steel", c=0.8)
    g.add("body", boolean(block, [lathe("u", 0, 13, [(18, 5.6), (21.6, 5.6), (22.4, 5.1), (50, 5.1)], 16, "inside", mats=["steel", "steel", "inside"])]))
    g.add("body", prism([(9, -6), (22, 7.2), (26, 7.2), (26, -6)], -4.6, 4.6, "steel", c=0.4))


def breech_face(g):
    """Wren and Hornet: the front of the slide's rear half, and the round it holds in the chamber."""
    g.add("part_bolt", lathe("u", 0, 13, [(20, 5), (22.5, 5), (22.5, 1), (21.6, 1), (21.6, 0)], 14, "steel", mats=["steel", "steel", "inside", "inside"]))
    g.add("part_bolt", prism(rect(12, 24.6, 11.4, 14.6, c=0.5), -7.4, -4.9, "small", c0=0.4, c1=0))
    g.add("part_round", cartridge(0, 22.6, 13, 28, 4.7, rifle=False))
    g.child("part_round", "part_bolt", 0, 22.6, 13, hidden=True)


def build_wren(o):
    g = Gun("gt_wpn_wren", "pistol", (-30, -62))
    B = "body"

    # Frame with magazine well, accessory rail cuts.
    frame = prism([(-50, 0), (130, 0), (130, -11), (126.5, -16.5), (66, -16.5), (62, -13), (15, -13), (11, -17), (10, -20),
                   (2, -42), (-7.5, -70), (-19, -100), (-21, -104), (-67, -104), (-70, -100), (-60, -70), (-53, -45),
                   (-49, -28), (-49.5, -21), (-54, -13.5), (-60, -10), (-63, -8), (-63, -2), (-60, 0)], -13, 13, "frame", c=3, rnd=True)
    groove = prism(rect(68, 135, -11.5, -8.8), 11.4, 20, "frame")
    cuts = [prism([(0, 4), (-36, 4), (-36, -22), (-62.5, -112), (-26.5, -112), (0, -22)], -10.6, 10.6, "inside"), groove, groove.mirror_x()]
    for u in (78, 94, 110):
        cuts.append(prism(rect(u, u + 5, -22, -14.0), -20, 20, "frame"))
    g.add(B, boolean(frame, cuts))
    g.add(B, prism(strip([(60, -14), (61.5, -36), (57, -44.5), (50, -47), (20, -47), (10, -44), (3, -39)], 6), -7.5, 7.5, "frame", c=2, rnd=True))
    g.add(B, both(prism([(-6, -40), (-21, -94), (-62, -94), (-52, -54), (-47, -34), (-18, -34)], 12.4, 14.2, "grip_tex", c0=0, c1=1.0)))
    g.add(B, both(prism(rect(22, 54, -9.5, -3.5, c=1.5), 12.6, 13.6, "grip_tex", c0=0, c1=0.5)))
    g.add(B, prism(strip([(0.8, -47), (-8.3, -70), (-17.8, -96)], 1.5), -7.5, 7.5, "grip_tex", c=1))
    g.add(B, prism(strip([(-53.2, -45), (-59.9, -70), (-68.2, -96)], 1.5), -7.5, 7.5, "grip_tex", c=1))

    # Controls (left side unless noted).
    SC = "part_slide_catch"
    g.add(SC, prism([(-22, -3.2), (24, -3.2), (26, -5), (24, -7), (-14, -7), (-22, -9)], 12.8, 14.6, "small", c0=0, c1=0.8))
    g.pivot(SC, 13, 22, -5)
    g.add(SC, prism(rect(-24, -9, -9.5, -2.6, c=1.2), 13, 16.6, "knob", c0=0, c1=1))
    g.add(B, lathe("x", 60, -6.5, [(12, 3.6), (14.8, 3.6), (15.4, 3), (15.4, 0)], 12, "small"))
    g.add(B, prism(rect(58, 70, -8.6, -4.6, c=1), 13, 15, "small", c0=0, c1=0.8))
    g.add("part_mag_catch", lathe("x", -4, -30, [(11, 4.6), (15.6, 4.6), (16.3, 3.8), (16.3, 0)], 12, "knob"))
    g.pivot("part_mag_catch", 16, -4, -30)
    g.add(B, pin(46, -8.5, 13.5, 1.8), pin(-40, -15, 13.5, 2.0))

    # Barrel, chamber block and guide rod stay with the frame.
    g.add(B, lathe("u", 0, 13, [(52, 6.9), (134, 6.9), (135, 6.2), (135, 4.5), (112, 4.5), (112, 0)], 16, "barrel",
                   mats=["barrel", "barrel", "barrel", "cavity", "cavity"]))
    pistol_breech(g)
    g.add(B, lathe("u", 0, 4.6, [(100, 3.2), (132.6, 3.2), (132.6, 1.6), (130.5, 1.6), (130.5, 0)], 12, "steel"))

    # Trigger and magazine.
    g.add("part_trigger", prism(strip([(26, -13), (23, -25), (24, -35), (28, -41)], 4.6), -3.4, 3.4, "trigger", c=1))
    g.add("part_trigger", prism(strip([(27.6, -22), (25.6, -30), (26.6, -37.5)], 1.8), -1.1, 1.1, "accent" if o["strip"] else "small"))
    g.pivot("part_trigger", 0, 26, -10)
    mag_feed(g, prism([(-1, -24), (-35, -24), (-60, -104), (-26, -104)], -9.8, 9.8, "mag", c=1), -35, -1, -24, 9.8, 4.7, 28, "mag", rifle=False, lean=0.3125)
    g.add("part_mag", prism([(-15, -104.3), (-15, -108), (-19, -111.5), (-68, -111.5), (-71.5, -108), (-71.5, -104.3)], -13.4, 13.4, "mag_base", c=2.5, rnd=True))
    g.pivot("part_mag", 0, -43, -104)

    # Slide (part_bolt): section with chamfered top, ports and serrations cut in.
    sec = [(13.5, 0.3), (13.5, 5.2), (12.8, 6), (12.8, 14), (10.5, 21), (7.5, 24), (-7.5, 24), (-10.5, 21), (-12.8, 14), (-12.8, 6), (-13.5, 5.2), (-13.5, 0.3)]
    nose = [(x * 0.9, v) for x, v in sec]
    slide = loft([(-52, inset(sec, 1.5)), (-50.5, sec), (124, sec), (131.5, nose), (133, inset(nose, 1.5))], "slide")
    cuts = [
        loft([(22, [(-15, 9.5), (-15, 27), (6.5, 27), (6.5, 19.2), (-8.5, 19.2), (-8.5, 9.5)]),
              (58, [(-15, 9.5), (-15, 27), (6.5, 27), (6.5, 19.2), (-8.5, 19.2), (-8.5, 9.5)])], "inside"),
        prism(rect(21, 61, -2, 19.4), -8.7, 8.7, "inside"),                     # open below: the barrel block stands here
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
    breech_face(g)
    cup_sights(g, 24)
    g.add(PB, prism(rect(-34, 4, 23.5, 25, c=2), -8, 8, "small", c=0.6))                    # optic cover plate
    for u in (-28, -2):
        g.add(PB, lathe("v", 0, u, [(24.4, 2.3), (25.5, 2.3), (25.5, 1.1), (24.9, 1.1), (24.9, 0)], 8, "steel"))
    g.add(PB, prism(rect(-4, 22, 12.5, 16.5, c=1), -13.7, -12.5, "small", c0=0.5, c1=0))       # extractor (right)
    g.add(PB, prism(rect(-53.2, -51, 2, 19, c=2), -9, 9, "small", c=0.5))                   # rear cover plate
    if o["strip"]:
        g.add(PB, both(prism(rect(-8, 90, 2.0, 3.2), 13.2, 13.85, "accent")))
    g.pivot(PB, 0, -52, 0)
    slide_bridge(g)

    g.socket("socket_optic", 0, -43, 28)
    g.socket("socket_muzzle", 0, 135, 13)
    g.socket("socket_mag", 0, -43, -104)
    g.socket("socket_hand_l", 0, -4, -64)
    g.socket("socket_eject", -13, 40, 17)
    return g


# ---------------------------------------------------------------- round 2: shared bits

VARIANTS = {
    "anvil": [
        ("v1", "Vent rib", "6-inch heavy barrel with a full underlug and a vented top rib; fluted cylinder."),
        ("v2", "Slab shroud", "4.5-inch slab-sided shroud with top ports and side cuts; short flutes, compact round butt."),
        ("v3", "Long round", "6.5-inch tapered round barrel with a half lug and a solid rib; unfluted cylinder, long grip."),
    ],
    "viper": [
        ("v1", "Wire stock", "Raked slotted shroud, short compensator, hand stop, extended twin-rod stock, 30-round stick."),
        ("v2", "Can and folder", "Longer drilled shroud with a fat muzzle can, stub foregrip, folding polymer stock, long stick."),
        ("v3", "Kurz", "Shortest shroud and barrel, angled fore-end, wire stock pushed in short, 20-round stick."),
    ],
    "kestrel": [
        ("v1", "Chassis", "Long slotted chassis fore-end, fluted heavy barrel, box brake, skeleton stock, folded bipod."),
        ("v2", "Tube guard", "Octagonal free-float tube with a full top rail, shorter barrel with a long suppressor."),
        ("v3", "Field stock", "One-piece sand stock with a classic butt, plain long barrel and a round brake."),
    ],
}


def tube(cv, outer, inner, segs, mat, inner_mat="cavity"):
    """Hollow body of revolution about the optical axis (x=0, v=cv): outer and inner (u, r) runs."""
    prof = list(outer) + list(reversed(inner)) + [outer[0]]
    mats = [mat] * (len(outer) - 1) + [mat] + [inner_mat] * (len(inner) - 1) + [mat]
    return lathe("u", 0, cv, prof, segs, mat, mats=mats, caps=False)


def band(cv, u0, u1, r0, r1, segs, mat):
    return lathe("u", 0, cv, [(u0, r0), (u0, r1), (u1, r1), (u1, r0), (u0, r0)], segs, mat, caps=False)


# ---------------------------------------------------------------- Anvil (revolver)

def build_anvil(o):
    var = o.get("variant", "v1")
    L = {"v1": 232, "v2": 172, "v3": 246}[var]                 # muzzle
    gb = {"v1": -118, "v2": -104, "v3": -124}[var]             # grip bottom
    g = Gun("gt_wpn_anvil", "pistol", (-36, -78))
    g.fp_eye = (72, -205, 66)
    B = "body"

    # The yoke carries the cylinder out on the crane's pin: a flat arm in front of the cylinder, in a pocket open to the left.
    yoke = [(-6.6, 0), (-4.7, 4.7), (0, 6.6), (9, 6.6), (9, -12), (10.4, -16), (10.4, -23), (7, -25.4), (2.5, -23.5), (0, -16), (-4.7, -4.7)]
    yoke_room = [(-7.2, 0), (-5.1, 5.1), (0, 7.2), (14, 7.2), (14, -26), (2, -26), (-0.8, -16), (-5.1, -5.1)]
    frame = prism([(-20, 31), (58, 31), (58, -22), (52, -31), (4, -31), (-2, -38), (-12, -42), (-34, -42), (-40, -20),
                   (-34, 4), (-26, 18), (-24, 29)], -9, 9, "upper", c=2.2)
    frame = boolean(frame, [prism(rect(-0.6, 44.8, -24.5, 24.5, c=2), -20, 20, "upper"),
                            prism(rect(-34, -19, 13, 40), -2.8, 2.8, "cavity"),
                            loft([(44, yoke_room), (50, yoke_room)], "inside"),
                            prism(rect(49, 59.5, -3, 3), 0, 14, "inside")])                 # the ejector rod swings out here
    g.add(B, frame)
    g.add(B, lathe("u", 0, 0, [(-10, 10), (-5, 19.5), (-0.9, 20.6)], 24, "upper"))          # recoil shield
    g.add(B, boolean(prism(rect(44.9, 57, -30, -13, c=2), -10.5, 10.5, "upper", c=2),        # crane block
                     [loft([(44, yoke_room), (50, yoke_room)], "inside")]))
    g.add(B, prism(strip([(47, -30), (45, -50), (37, -60), (10, -62), (1, -56), (-4, -46)], 4.5), -6, 6, "upper", c=1.5, rnd=True))
    g.add(B, prism(rect(-17, -5, 5, 14, c=2.5), 8.5, 11.4, "knob", c0=0, c1=1))             # cylinder latch
    for u, v in ((30, -27.5), (-6, -22), (-30, -4)):
        g.add(B, screw(9, u, v, 1.9))

    g.add(B, lathe("u", 0, 0, [(-1.2, 0), (-1.2, 4.4), (-0.7, 4.4), (-0.7, 1.3), (-1.1, 1.3), (-1.1, 0)], 14, "steel", mats=["steel"] * 3 + ["inside"] * 2))
    g.add(B, lathe("u", 0, 0, [(52, 0), (50.4, 0), (50.4, 5.4), (49.9, 5.8), (49.9, 8), (52, 8)], 16, "steel", mats=["inside", "inside"] + ["steel"] * 3))
    # Cylinder: six chambers right through, a hole for the ejector's rod.
    cyl = lathe("u", 0, 0, [(0.4, 20.5), (1.6, 22), (42.6, 22), (44, 20.5)], 24, "slide")
    cuts = [lathe("u", 0, 0, [(-2, 2.7), (46, 2.7)], 10, "inside")]
    fl0 = {"v1": 13, "v2": 22, "v3": None}[var]
    for k in range(6):
        ang = 60 * k + 30
        if fl0 is not None:
            cuts.append(lathe("u", 0, 25.8, [(fl0, 0), (fl0 + 8, 7.6), (50, 7.6)], 10, "slide").rot_u(ang, 0))
        cuts.append(lathe("u", 0, 13.6, [(-2, 5.9), (46, 5.9)], 14, "inside").rot_u(ang + 30, 0))
        cuts.append(prism(rect(4.5, 10, -1.6, 1.6, c=0.5), 20.9, 24, "cavity").rot_u(ang, 0))
    if fl0 is None:
        cuts.append(lathe("u", 0, 0, [(28, 21.3), (28, 24), (29.6, 24), (29.6, 21.3), (28, 21.3)], 24, "cavity", caps=False))
        cuts.append(lathe("u", 0, 0, [(33, 21.3), (33, 24), (34.6, 24), (34.6, 21.3), (33, 21.3)], 24, "cavity", caps=False))
    g.add("part_cylinder", boolean(cyl, cuts))
    g.pivot("part_cylinder", 0, 22, 0)
    # Crane: the cylinder swings out to the left on a rod along the barrel, low in the crane block
    # (in front of and below the cylinder, a little to the left so the swung cylinder clears the frame).
    g.hinge("part_crane", 6, 51, -20, "part_cylinder")
    g.add("part_yoke", loft_c(yoke, 44.6, 49.6, 0.5, "upper"))
    g.child("part_yoke", "part_crane", 6, 51, -20)
    # The ejector: a star between the cases and its rod, whose end stands out in front of the yoke.
    CY = "part_cylinder"
    star = lathe("u", 0, 0, [(-0.4, 0), (-0.4, 10.6), (0.7, 10.6), (0.7, 0)], 24, "steel")
    EJ = "part_ejector"
    g.add(EJ, boolean(star, [lathe("u", 0, 13.6, [(-3, 6.7), (3, 6.7)], 16, "steel").rot_u(60 * k, 0) for k in range(6)]))
    g.add(EJ, lathe("u", 0, 0, [(0.2, 2.3), (51, 2.3), (51.4, 2.8), (58, 2.8), (58.6, 2.2), (58.6, 0)], 10, "steel"))
    g.child(EJ, CY, 0, 0.4, 0)
    # Six rounds in the cylinder, six empty cases that can take their place, and the loader with six more: shown by the reload.
    base, rim, long = -0.75, 6.5, 41
    ring = [(13.6 * math.sin(math.radians(60 * k)), 13.6 * math.cos(math.radians(60 * k))) for k in range(6)]

    def shell(x, v):
        """A fired case: open and dark inside."""
        q = 5.6
        prof = [(0, 0), (0, 2.3), (0, rim), (1.5, rim), (1.5, q), (27, q), (27, q - 0.6), (10, q - 0.7), (10, 0)]
        return lathe("u", x, v, [(base + t, r) for t, r in prof], 12, "brass", mats=["bullet"] + ["brass"] * 5 + ["inside"] * 2)

    def live(x, v, whole=True):
        """whole: with the middle of its base, which the plate of the loader hides."""
        q = 5.6
        prof = [(0, 0), (0, 2.3), (0, rim), (1.5, rim), (1.5, q), (29, q), (29, q - 0.4), (36, q - 0.8),
                (long - 1.5, q - 2.4), (long, q - 3.4), (long, 0)]
        first = 0 if whole else 1
        return lathe("u", x, v, [(base + t, r) for t, r in prof[first:]], 12, "brass", mats=(["bullet"] + ["brass"] * 5 + ["bullet"] * 4)[first:], caps=whole)

    g.add("part_round_1", live(*ring[0]))
    g.child("part_round_1", CY, ring[0][0], base, ring[0][1])
    g.add("part_case_1", shell(*ring[0]))
    g.child("part_case_1", CY, ring[0][0], base, ring[0][1], hidden=True)
    for k in range(1, 6):
        g.copy(f"part_round_{k + 1}", "part_round_1", CY, ring[k][0], base, ring[k][1])
        g.copy(f"part_case_{k + 1}", "part_case_1", CY, ring[k][0], base, ring[k][1], hidden=True)
    L6 = "part_loader"
    plate = lathe("u", 0, 0, [(-9, 0), (-9, 17), (-8, 18.6), (-2.6, 18.6), (-1.4, 17.4), (-1.4, 0)], 24, "mag_base")
    # Bites between the rounds, for the fingers.
    g.add(L6, boolean(plate, [lathe("u", 0, 23.5, [(-12, 8), (2, 8)], 12, "mag_base").rot_u(60 * k + 30, 0) for k in range(6)]))
    g.add(L6, lathe("u", 0, 0, [(-10.4, 0), (-10.4, 9.6), (-8.8, 9.6)], 18, "accent"))
    g.add(L6, lathe("u", 0, 0, [(-31, 0), (-31, 7.6), (-30, 8.8), (-24, 8.8), (-22.5, 6.6), (-10, 6.6)], 16, "knob"))
    g.child(L6, CY, 0, base, 0, hidden=True)
    for x, v in ring:
        g.add("part_loader_rounds", live(x, v, whole=False))
    g.child("part_loader_rounds", L6, 0, base, 0)

    # Barrel.
    def bore(mat):
        return lathe("u", 0, 0, [(L - 16, 5.6), (L + 3, 5.6)], 16, mat)

    vt = 27.5
    if var == "v1":
        brl = lathe("u", 0, 0, [(56, 9.6), (L - 1, 9.6), (L, 8.6)], 20, "slide")
        g.add(B, boolean(brl, [bore("cavity")]))
        g.add(B, loft_c([(7.4, -3), (7.4, -18), (4.8, -21.5), (-4.8, -21.5), (-7.4, -18), (-7.4, -3)], 58, L - 2, 1.6, "slide"))
        rib = prism([(58, 6), (L - 1, 6), (L - 1, 22), (L - 8, vt), (58, vt)], -3, 3, "slide", c=0.8)
        vents = [prism(stadium(u, 17.5, 20, 7.5), -8, 8, "slide") for u in range(76, L - 26, 27)]
        g.add(B, boolean(rib, vents))
    elif var == "v2":
        sec = [(4, vt), (9, 22), (9.6, -17), (6, -22), (-6, -22), (-9.6, -17), (-9, 22), (-4, vt)]
        sh = loft_c(sec, 58, L, 1.5, "slide")
        pk = prism(stadium((58 + L) / 2 - 2, 1, L - 58 - 34, 10), 8.6, 20, "slide")
        cuts = [bore("cavity"), pk, pk.mirror_x()]
        for k in range(3):
            cuts.append(prism(rect(L - 48 + k * 9, L - 43 + k * 9, 16, 40, c=1), -2.2, 2.2, "cavity"))
        g.add(B, boolean(sh, cuts))
    else:
        vt = 24.4
        brl = lathe("u", 0, 0, [(56, 10.5), (64, 10.5), (70, 9.2), (L - 1, 8.3), (L, 7.4)], 20, "slide")
        g.add(B, boolean(brl, [bore("cavity")]))
        g.add(B, loft_c([(6.5, -3), (6.5, -17), (4.2, -20), (-4.2, -20), (-6.5, -17), (-6.5, -3)], 58, 128, 1.6, "slide"))
        g.add(B, lathe("u", 0, -14.5, [(120, 2.6), (150, 2.6), (152, 3.8), (160, 3.8), (160, 0)], 10, "steel"))
        g.add(B, prism([(58, 6), (L - 1, 6), (L - 1, vt), (58, 27.5)], -2.6, 2.6, "slide", c=0.8))

    fang_sights(g, 27.5, L - 12)
    # The plate for an optic on the top strap: shown only under one.
    M = "part_optic_mount"
    g.add(M, prism(rect(-17, 21, 30.6, 33.4), -9.6, 9.6, "mount", c=0.6))
    for side in (-1, 1):
        g.add(M, prism(rect(-10, 14, 26.4, 32), *sorted((side * 8.6, side * 10.4)), "mount", c0=0.5 if side < 0 else 0, c1=0 if side < 0 else 0.5))
    g.pivot(M, 0, 2, 31)

    # Hammer and trigger.
    H = "part_hammer"
    g.add(H, prism([(-21, 10), (-20.5, 24), (-24, 27.5), (-37, 29.5), (-39.5, 27), (-31, 23), (-31, 10)], -2.4, 2.4, "steel", c=0.6))
    g.add(H, prism([(-30, 28.2), (-40.5, 30.6), (-42, 27.2), (-32.5, 24.2)], -4.6, 4.6, "knob", c=0.6))
    g.pivot(H, 0, -26, 12)
    g.add("part_trigger", prism(strip([(15, -32), (12, -43), (13, -51), (17, -56)], 4.6), -3.2, 3.2, "trigger", c=1))
    g.pivot("part_trigger", 0, 15, -30)

    # Grip.
    grip = [(-8, -37), (-1, -46), (-5, -62), (-11, gb + 12), (-13, gb + 3), (-19, gb - 3), (-58, gb - 6), (-66, gb + 2),
            (-63, gb + 22), (-53, -66), (-45, -40), (-41, -16), (-34, -10), (-26, -30), (-16, -37)]
    g.add(B, prism(grip, -14.5, 14.5, "grip", c=6, rnd=True, ease={11: 0.5, 12: 0.5}))     # the tip behind the frame is narrow
    g.add(B, both(prism([(-13, -58), (-21, gb + 13), (-52, gb + 13), (-45, -66), (-38, -50), (-18, -50)], 13.6, 15.5, "grip_tex", c0=0, c1=1)))
    med = lathe("x", -31, -41, [(14, 3), (15.2, 3), (15.2, 0)], 12, "accent")
    g.add(B, med, med.mirror_x())

    g.socket("socket_optic", 0, -15, 33.4)
    g.socket("socket_muzzle", 0, L, 0)
    g.socket("socket_mag", 0, 22, 0)
    g.socket("socket_hand_l", 0, -30, gb + 20)
    g.socket("socket_eject", -22, 22, 0)
    return g


# ---------------------------------------------------------------- Viper (SMG)

def build_viper(o):
    var = o.get("variant", "v1")
    HG = {"v1": 262, "v2": 300, "v3": 244}[var]                # shroud front
    BL = {"v1": 300, "v2": 322, "v3": 270}[var]                # muzzle
    MB = {"v1": -185, "v2": -205, "v3": -150}[var]             # magazine bottom
    g = Gun("gt_wpn_viper", "rifle", (28, -86))
    g.fp_eye = (100, -200, 112)
    B = "body"

    up = prism([(0, -16), (0, 18), (9, 28), (HG - 14, 28), (HG, 6), (HG - 8, -22), (150, -22), (146, -16)], -19, 19, "upper", c=3)
    pocket = prism([(14, -10), (60, -10), (66, -4), (66, 4), (20, 4), (14, -2)], 17.8, 26, "upper")
    cuts = [prism(rect(92, 140, 0, 15, c=2), -26, 0, "inside"),                       # ejection port (right)
            prism(rect(90, 150, 8.8, 14.2, c=2), 8, 26, "inside"),                     # charging slot (left)
            raceway(7, 10, 20, 150), prism(rect(118, 144, -30, 4), -7.5, 7.5, "inside"),
            prism(rect(153, HG + 14, -17.5, 22.5), -15.5, 15.5, "cavity"),             # hollow shroud
            pocket, pocket.mirror_x()]

    def side(poly):
        s = prism(poly, 10, 30, "upper")
        cuts.extend([s, s.mirror_x()])

    if var == "v1":
        for uc in (176, 204, 232):
            side(slant(stadium(uc, 2, 20, 16), 0.55, 2))
    elif var == "v2":
        for uc in range(168, HG - 22, 15):
            side(ngon(uc, 9, 4.4))
            side(ngon(uc + 7.5, -4, 4.4))
    else:
        for uc in (178, 212):
            side(stadium(uc, 2, 24, 15))
    g.add(B, boolean(up, cuts))
    g.add(B, rail(13, HG - 16, 28, "rail"))
    g.add(B, prism(rect(-10, 1, -15, 19, c=3), -16, 16, "small", c=2))                 # end cap
    g.add(B, pin(8, -8, 19.7, 3.0), pin(160, -12, 19.7, 3.2))
    crescent_sights(g, 33.8)

    # Bolt with its charging knob.
    g.add("part_bolt", bolt_body(7, 70, 140.5, 10))
    chamber(g, 7, 141, 10.4, 5.3)
    g.add("part_round", cartridge(0, 139.4, 7, 24.5, 4.7, rifle=False))
    g.child("part_round", "part_bolt", 0, 139.4, 7, hidden=True)
    g.add("part_bolt", prism(rect(108, 147, 9.4, 13.6, c=0.8), 7, 15.5, "steel", c=0.5))
    g.add("part_bolt", lathe("x", 142, 11.5, [(15, 3), (20, 3), (20.5, 5), (30, 5), (31.5, 3.8), (31.5, 0)], 12, "knob"))
    g.pivot("part_bolt", 0, 70, 7)

    # Barrel and muzzle.
    if var == "v1":
        prof = [(150, 8), (BL - 34, 8), (BL - 32, 11.5), (BL - 3, 11.5), (BL, 9.5), (BL, 4.8), (BL - 22, 4.8), (BL - 22, 0)]
        mz = lathe("u", 0, 0, prof, 20, "muzzle", mats=["barrel", "muzzle", "muzzle", "muzzle", "cavity", "cavity", "cavity"])
        slots = [prism(rect(BL - 26 + k * 9, BL - 21 + k * 9, -2.2, 2.2, c=0.8), 6, 16, "cavity").rot_u(90, 0) for k in range(2)]
        slots += [prism(rect(BL - 26 + k * 9, BL - 21 + k * 9, -2.2, 2.2, c=0.8), 6, 16, "cavity").rot_u(a, 0) for k in range(2) for a in (30, 150)]
        g.add(B, boolean(mz, slots))
    elif var == "v2":
        g.add(B, lathe("u", 0, 0, [(150, 8), (HG, 8)], 16, "barrel"))
        prof = [(HG - 10, 13), (HG - 8, 16), (BL - 3, 16), (BL, 14), (BL, 5), (BL - 26, 5), (BL - 26, 0)]
        can = lathe("u", 0, 0, prof, 24, "muzzle", mats=["muzzle"] * 4 + ["cavity"] * 2)
        rings = [band(0, u, u + 1.6, 15.2, 18, 24, "cavity") for u in (HG + 2, BL - 12)]
        g.add(B, boolean(can, rings))
    else:
        prof = [(150, 8), (BL - 14, 8), (BL - 12, 9.6), (BL - 1, 9.6), (BL, 8.8), (BL, 4.8), (BL - 20, 4.8), (BL - 20, 0)]
        g.add(B, lathe("u", 0, 0, prof, 20, "barrel", mats=["barrel", "muzzle", "muzzle", "muzzle", "cavity", "cavity", "cavity"]))

    # Lower: one sand polymer piece (trigger housing, magazine well, grip).
    low = prism([(10, -14), (150, -14), (152, -62), (149, -68), (112, -68), (110, -50), (104, -44), (62, -44), (57, -50), (54, -62),
                 (42, -120), (39, -125), (4, -125), (1, -119), (13, -58), (8, -40)], -14.5, 14.5, "stock", c=4, rnd=True)
    low = boolean(low, [prism(rect(115, 147, -90, -10), -9.8, 9.8, "inside")])
    g.add(B, low)
    g.add(B, prism(strip([(111, -54), (108, -68), (100, -74), (68, -74), (58, -68), (53, -66)], 4.6), -6, 6, "stock", c=1.5, rnd=True))
    g.add(B, both(prism([(47, -66), (38, -114), (8, -114), (17, -66)], 13.6, 15.5, "grip_tex", c0=0, c1=1)))
    g.add(B, both(prism(rect(116, 146, -60, -24, c=3), 13.9, 15.3, "grip_tex", c0=0, c1=0.7)))
    sel = lathe("x", 40, -29, [(13.5, 5), (16.6, 5), (17.3, 4.3), (17.3, 0)], 12, "small")
    g.add(B, sel, sel.mirror_x())
    g.add(B, prism([(36, -32), (56, -31), (57.5, -29), (56, -27), (36, -26)], 16.8, 19.2, "small", c0=0, c1=0.9))
    g.add(B, prism(rect(61, 63.6, -30.2, -27.8), 14, 15, "accent"), prism(rect(38.8, 41.2, -40, -37.4), 14, 15, "dot"))
    g.add("part_mag_catch", prism(rect(104.5, 109.5, -66, -52, c=1.5), -5, 5, "small", c=1))
    g.pivot("part_mag_catch", 0, 107, -53)           # magazine release paddle
    g.add(B, pin(22, -26, 15, 3.0), pin(96, -30, 15, 2.4))
    g.add("part_trigger", prism(strip([(84, -42), (80.5, -52), (81, -60), (85, -65.5)], 4.8), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 84, -40)

    # Straight stick magazine.
    M = "part_mag"
    mag_feed(g, prism([(117, -18), (145, -18), (147, MB), (119, MB - 3)], -9, 9, "barrel", c=1.2), 117, 145, -18, 9, 4.7, 24.5, "barrel", rifle=False)
    for u in (124.5, 137.5):
        g.add(M, both(prism(strip([(u, -74), (u + 1.4, MB + 8)], 5), 8.7, 9.9, "barrel", c0=0, c1=0.7)))
    g.add(M, prism([(115.5, MB - 1), (150, MB + 2), (150.5, MB - 5), (116.5, MB - 9)], -11, 11, "mag_base", c=2, rnd=True))
    g.pivot(M, 0, 131, -66)

    # Stock.
    if var == "v2":
        st = prism([(-10, 18), (-200, 14), (-214, 8), (-218, -58), (-206, -62), (-196, -34), (-60, -6), (-10, -10)], -7, 7, "stock", c=3, rnd=True)
        g.add(B, boolean(st, [prism([(-66, 8), (-188, 6), (-192, -22), (-66, 1)], -12, 12, "stock")]))
        g.add(B, prism([(-216, 13), (-225, 11), (-229, -58), (-218, -63.5)], -10, 10, "butt", c=3, rnd=True))
        g.add(B, pin(-14, 4, 9, 3.4))
        rear = -229
    else:
        rear = -250 if var == "v1" else -132
        for x in (-12.5, 12.5):
            g.add(B, lathe("u", x, 13, [(rear + 12, 3.2), (-4, 3.2)], 10, "small"))
        g.add(B, prism([(rear + 12, 25), (rear + 2, 23), (rear, 17), (rear, -50), (rear + 5, -57), (rear + 12, -55)], -16, 16, "butt", c=4, rnd=True))
        g.add(B, both(prism(rect(-9, 30, 8.5, 17.5, c=2), 18.6, 21.4, "small", c0=0, c1=1.2)))    # rod guides on the receiver

    # Fore-end furniture.
    if var == "v1":
        g.add(B, prism([(170, -21), (206, -21), (202, -32), (190, -37), (184, -37), (177, -30)], -8, 8, "handstop", c=3, rnd=True))
    elif var == "v2":
        g.add(B, prism([(198, -21), (226, -21), (224, -68), (220, -74), (200, -74), (197, -68)], -10, 10, "handstop", c=4, rnd=True))
        g.add(B, both(prism(rect(202, 220, -66, -30, c=3), 9.4, 10.9, "grip_tex", c0=0, c1=0.7)))
    else:
        g.add(B, prism([(158, -21), (230, -21), (225, -30), (170, -43), (158, -39)], -9, 9, "handstop", c=3, rnd=True))

    g.socket("socket_optic", 0, 80, 33.9)
    g.socket("socket_muzzle", 0, BL, 0)
    g.socket("socket_mag", 0, 131, -66)
    g.socket("socket_hand_l", 0, 190, -24)
    g.socket("socket_eject", -19, 116, 7)
    return g


# ---------------------------------------------------------------- Kestrel (bolt-action sniper)

def build_kestrel(o):
    var = o.get("variant", "v1")
    ML = {"v1": 850, "v2": 830, "v3": 870}[var]                # muzzle
    FE = {"v1": 500, "v2": 330, "v3": 480}[var]                # chassis fore-end front
    body_mat = "stock" if var == "v3" else "lower"
    g = Gun("gt_wpn_kestrel", "rifle", (34, -90))
    g.fp_eye = (95, -270, 92)
    B = "body"

    # Action: octagonal receiver with the port on the right, long top rail.
    act = [(8, 18), (17, 9), (17, -9), (8, -18), (-8, -18), (-17, -9), (-17, 9), (-8, 18)]
    action = loft_c(act, 0, 216, 1.5, "upper")
    action = boolean(action, [prism(rect(96, 172, -3, 13, c=2.5), -30, 0, "inside"),
                              raceway(0, 9.5, -5, 181), prism(rect(132, 182, -30, 0), -7.5, 7.5, "inside")])
    g.add(B, action)
    g.add(B, rail(4, 214, 18, "rail"))
    g.add(B, lathe("u", 0, 0, [(210, 17), (212, 18.6), (226, 18.6), (228, 17)], 20, "small"))      # barrel nut

    # Bolt: body, shroud, and a handle angled down on the right.
    PB = "part_bolt"
    g.add(PB, bolt_body(0, -12, 172, 9.5))
    chamber(g, 0, 172.5, 10, 6.2)
    g.add("part_round", cartridge(0, 170.9, 0, 49, 5.7))
    g.child("part_round", PB, 0, 170.9, 0, hidden=True)
    g.add(PB, lathe("u", 0, 0, [(-34, 0), (-34, 7), (-31, 9.6), (-13, 10.6), (-11, 9.5)], 16, "small"))
    g.add(PB, lathe("u", 0, 0, [(-35.2, 0), (-35.2, 2.6), (-33.5, 2.6)], 10, "accent"))
    g.add(PB, lathe("x", -6, 0, [(-8, 4.6), (-42, 3.6)], 10, "steel").rot_u(38, 0))
    g.add(PB, lathe("x", -6, 0, [(-40, 3.6), (-43, 8.6), (-52, 9.6), (-58, 7), (-60, 0)], 12, "knob").rot_u(38, 0))
    g.pivot(PB, 0, 0, 0)

    # Chassis / stock body.
    low = prism([(-8, -8), (214, -8), (220, -15), (FE, -15), (FE, -30), (FE - 8, -37), (192, -37), (192, -58), (188, -63),
                 (124, -63), (122, -44), (20, -44), (-8, -30)], -16, 16, body_mat, c=2.5, rnd=(var == "v3"))
    cuts = [prism(rect(128, 186, -80, -4), -11.6, 11.6, "inside"), raceway(0, 9.9, -10, 181),
            lathe("u", 0, 0, [(217, 19.6), (FE + 6, 19.6)], 16, body_mat)]
    if var == "v1":
        cuts += [prism(stadium(u, -26, 34, 8), -30, 30, body_mat) for u in range(252, FE - 28, 46)]
    g.add(B, boolean(low, cuts))
    if var == "v3":
        g.add(B, both(prism(rect(250, FE - 26, -33, -19, c=4), 15.2, 16.9, "grip_tex", c0=0, c1=0.8)))
    g.add(B, pin(40, -22, 16.7, 3.0), pin(204, -24, 16.7, 3.0))
    g.add(B, prism(rect(60, 78, -14, -9, c=1.5), -19.5, -15.5, "small", c0=1, c1=0))             # bolt release (right)
    g.add(B, prism(rect(-6, 8, -4, 3, c=1.5), 15.5, 19, "knob", c0=0, c1=1))                     # safety (left)
    g.add(B, prism(rect(12, 15, -3.2, -0.8), 16, 16.9, "accent"))

    # Fore-end extras.
    if var == "v2":
        sec = [(8, 18), (19, 7), (19, -9), (8, -20), (-8, -20), (-19, -9), (-19, 7), (-8, 18)]
        hg = loft_c(sec, 230, 560, 2, "handguard")
        hcuts = [loft([(224, inset(sec, 3.2)), (566, inset(sec, 3.2))], "cavity")]
        for uc in range(262, 540, 44):
            s = prism(stadium(uc, -1, 32, 7), 10, 30, "handguard")
            hcuts += [s, s.mirror_x()]
            d = prism(stadium(uc + 22, -1, 26, 5.5), 10, 30, "handguard").rot_u(45, -1)
            hcuts += [d, d.mirror_x()]
            hcuts.append(prism(stadium(uc, -1, 32, 7), 10, 30, "handguard").rot_u(-90, -1))
            if uc < 510:
                hcuts.append(prism(stadium(uc, -1, 32, 7), 10, 30, "handguard").rot_u(90, -1))
        g.add(B, boolean(hg, hcuts))
    if var == "v1":
        g.add(B, prism(rect(FE - 42, FE - 14, -47, -36, c=2), -14, 14, "small", c=1.5))
        for x in (-11, 11):
            g.add(B, lathe("u", x, -47, [(FE - 196, 5), (FE - 112, 5), (FE - 110, 4), (FE - 22, 4)], 10, "small"))
            g.add(B, lathe("u", x, -47, [(FE - 210, 5), (FE - 207, 6.6), (FE - 196, 6.6), (FE - 194, 5)], 10, "butt"))

    # Barrel and muzzle device.
    r0, r1 = (16.5, 12.5) if var != "v3" else (14.5, 11)
    bend = ML - {"v1": 58, "v2": 196, "v3": 66}[var]
    brl = lathe("u", 0, 0, [(214, 15.5), (244, 15.5), (250, r0), (bend + 4, r1)], 24, "barrel")
    if var != "v3":
        fl = [lathe("u", 0, r0 + 1.6, [(282, 0), (296, 3.4), (bend - 60, 3.4), (bend - 46, 0)], 8, "barrel").rot_u(60 * k + 30, 0) for k in range(6)]
        brl = boolean(brl, fl)
    g.add(B, brl)
    if var == "v1":
        sec = [(15, 9), (15, -9), (9, -14.5), (-9, -14.5), (-15, -9), (-15, 9), (-9, 14.5), (9, 14.5)]
        bk = loft_c(sec, bend, ML, 1.5, "muzzle")
        bcuts = [lathe("u", 0, 0, [(ML - 40, 5.4), (ML + 4, 5.4)], 16, "cavity")]
        bcuts += [prism(rect(bend + 12 + k * 15, bend + 21 + k * 15, -6.5, 6.5, c=2), -20, 20, "cavity") for k in range(3)]
        g.add(B, boolean(bk, bcuts))
    elif var == "v2":
        prof = [(bend, 12.5), (bend + 3, 21), (ML - 4, 21), (ML, 18.5), (ML, 5.4), (ML - 30, 5.4), (ML - 30, 0)]
        can = lathe("u", 0, 0, prof, 24, "muzzle", mats=["muzzle"] * 4 + ["cavity"] * 2)
        g.add(B, boolean(can, [band(0, u, u + 1.8, 20.2, 24, 24, "cavity") for u in (bend + 16, bend + 22, ML - 22)]))
    else:
        prof = [(bend, 11), (bend + 2, 15), (ML - 5, 15), (ML, 12.5), (ML, 5.2), (ML - 36, 5.2), (ML - 36, 0)]
        bk = lathe("u", 0, 0, prof, 20, "muzzle", mats=["muzzle"] * 4 + ["cavity"] * 2)
        ports = []
        for k in range(3):
            p = prism(rect(bend + 12 + k * 15, bend + 21 + k * 15, -5.5, 5.5, c=1.5), 8, 17, "cavity")
            ports += [p, p.mirror_x()]
        g.add(B, boolean(bk, ports))

    # Grip, trigger, magazine.
    g.add(B, prism([(22, -42), (60, -42), (60, -52), (55, -64), (47, -130), (43, -136), (8, -136), (4, -130), (14, -80), (18, -56)],
                   -13, 13, "grip", c=5, rnd=True))
    g.add(B, both(prism([(48, -68), (41, -124), (12, -124), (20, -68)], 12.4, 14.1, "grip_tex", c0=0, c1=0.9)))
    g.add(B, prism(strip([(121, -48), (119, -62), (112, -68), (74, -68), (64, -62), (57, -60)], 4.6), -6.5, 6.5, body_mat, c=1.5, rnd=True))
    g.add("part_trigger", prism(strip([(90, -42), (87, -52), (87.5, -58), (91, -63.5)], 4.6), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 90, -40)
    M = "part_mag"
    mag_feed(g, prism([(130, -22), (184, -22), (186, -100), (134, -105)], -11, 11, "mag", c=1.5), 130, 184, -22, 11, 5.7, 49, "mag")
    g.add(M, both(prism(strip([(147, -66), (149, -96)], 26), 10.7, 12, "mag", c0=0, c1=0.8)))
    g.add(M, prism([(131.5, -102.5), (188, -97.5), (189, -105), (133, -111)], -12.6, 12.6, "mag_base", c=2, rnd=True))
    g.pivot(M, 0, 157, -63)
    g.pivot("part_mag_catch", 0, 123, -63)
    g.add("part_mag_catch", prism(rect(120, 126, -76, -62, c=1.5), -6, 6, "small", c=1))                       # magazine release

    # Stock.
    if var == "v3":
        g.add(B, prism([(-6, 6), (-60, 10), (-300, 14), (-316, 10), (-320, -100), (-310, -106), (-288, -104), (-150, -52),
                        (-60, -36), (-6, -32)], -16, 16, "stock", c=6, rnd=True))
        g.add(B, prism([(-110, 12), (-110, 24), (-118, 30), (-236, 30), (-244, 24), (-244, 12)], -13, 13, "cheek", c=5, rnd=True))
        g.add(B, prism([(-318, 14), (-328, 12), (-332, 6), (-332, -98), (-327, -106), (-318, -106)], -14.5, 14.5, "butt", c=4, rnd=True))
    else:
        # The bolt comes back over the stock: a cradle under and on the left of it, open above and on the handle's side.
        g.add(B, prism(rect(-22, -6, -32, -12, c=3), -15, 15, "small", c=2))
        cradle = [(-9, -17), (-12, -14.5), (-12, -11.3), (4.4, -11.3), (8.8, -8), (11.6, -3), (11.6, 9), (12.6, 11), (15, 9), (15, -13), (11, -17)]
        g.add(B, loft_c(cradle, -122, -6, 0.8, "lower"))
        spine = [(7, 16), (11, 11), (11, -4), (7, -9), (-7, -9), (-11, -4), (-11, 11), (-7, 16)]
        g.add(B, loft_c(spine, -302, -116, 1.5, "lower"))
        g.add(B, prism(strip([(-300, -84), (-70, -22), (-14, -22)], 16), -7, 7, "lower", c=2.5))
        g.add(B, prism(rect(-318, -296, -100, 24, c=4), -11, 11, "lower", c=3))
        g.add(B, prism([(-318, 26), (-328, 24), (-332, 18), (-332, -96), (-328, -102), (-318, -102)], -13, 13, "butt", c=4, rnd=True))
        ch = (-78, -222) if var == "v1" else (-96, -250)
        g.add(B, prism([(ch[0] + 8, 12), (ch[0] + 8, 26), (ch[0], 33), (ch[1] + 8, 33), (ch[1], 26), (ch[1], 12)], -13, 13, "cheek", c=5, rnd=True))
        g.add(B, pin(ch[0] - 18, 20, 13.8, 2.4), pin(ch[1] + 26, 20, 13.8, 2.4))
        if var == "v2":
            g.add(B, prism([(-298, -100), (-256, -100), (-246, -90), (-296, -76)], -6, 6, "lower", c=2))   # bag rider

    # The tube is lower than the receiver's rail, so it covers less of the target; the front sight has its tower.
    horizon_sights(g, 23.8, drop=6.8 if var == "v2" else 11)
    g.socket("socket_optic", 0, 110, 23.9)
    g.socket("socket_muzzle", 0, ML, 0)
    g.socket("socket_mag", 0, 157, -63)
    g.socket("socket_hand_l", 0, 300, -38)
    g.socket("socket_eject", -17, 134, 5)
    return g


BUILDERS = {"forge": build_forge, "wren": build_wren, "anvil": build_anvil, "viper": build_viper, "kestrel": build_kestrel}
ROUND2 = ["anvil", "viper", "kestrel"]


# ---------------------------------------------------------------- round 3

VARIANTS.update({
    "hornet": [
        ("v1", "Comp", "Windowed slide, three-port compensator and a long 18-round stick magazine."),
        ("v2", "Foregrip", "Longer compensator, fixed stub foregrip under the dust cover, longest magazine."),
        ("v3", "Brace", "Short compensator and a slim twin-rod brace behind the frame."),
    ],
    "lancer": [
        ("v1", "Shroud", "Fixed boxy upper running to the muzzle with three slanted vents, full top rail."),
        ("v2", "Long nose", "Shorter upper with an exposed barrel and a small brake, hand stop under the frame."),
        ("v3", "Brick", "Shortest: flush crowned muzzle, panelled upper, longer magazine."),
    ],
    "hush": [
        ("v1", "Smooth can", "Long smooth suppressor with a sand fore-end wrap and a fixed skeleton stock."),
        ("v2", "Drilled shroud", "Perforated suppressor shroud, twin-rod wire stock."),
        ("v3", "Stepped can", "Shorter, fatter stepped suppressor and a solid polymer stock."),
    ],
    "breach": [
        ("v1", "Field", "Long barrel, classic sand stock with a semi-pistol wrist, bead sight."),
        ("v2", "Skeleton", "Mid barrel, pistol grip and skeleton stock, ghost-ring sights."),
        ("v3", "Short", "Short barrel with a heat shield and stand-off muzzle, full-length tube, stub stock, ghost ring."),
    ],
})

SLIDE_SEC = [(13.5, 0.3), (13.5, 5), (12.8, 6), (12.8, 19), (9.5, 24), (-9.5, 24), (-12.8, 19), (-12.8, 6), (-13.5, 5), (-13.5, 0.3)]


def build_hornet(o):
    var = o.get("variant", "v1")
    MB = {"v1": -158, "v2": -168, "v3": -150}[var]
    CL = {"v1": 150, "v2": 160, "v3": 146}[var]
    g = Gun("gt_wpn_hornet", "pistol", (-28, -62))
    g.fp_eye = (72, -205, 66)
    B, PB = "body", "part_bolt"

    frame = prism([(-50, 0), (142, 0), (142, -13), (138, -18), (66, -18), (62, -13), (15, -13), (11, -17), (10, -20),
                   (4, -42), (-3, -70), (-10, -100), (-12, -104), (-58, -104), (-61, -100), (-55, -70), (-51, -45),
                   (-49, -28), (-49.5, -21), (-54, -13.5), (-62, -10), (-66, -8), (-66, -2), (-62, 0)], -13, 13, "frame", c=3, rnd=True)
    groove = prism(rect(70, 146, -12.5, -9.5), 11.4, 20, "frame")
    cuts = [prism([(0, 4), (-36, 4), (-36, -22), (-50, -112), (-14, -112), (0, -22)], -10.6, 10.6, "inside"), groove, groove.mirror_x()]
    for u in (80, 96, 112, 128):
        cuts.append(prism(rect(u, u + 5, -24, -15.5), -20, 20, "frame"))
    g.add(B, boolean(frame, cuts))
    g.add(B, prism(strip([(60, -18), (60, -46), (56, -50), (18, -50), (10, -46), (5, -40)], 5), -7.5, 7.5, "frame", c=1.5, rnd=True))
    g.add(B, both(prism([(-2, -40), (-12, -94), (-54, -94), (-49, -54), (-46, -34), (-14, -34)], 12.4, 14.2, "grip_tex", c0=0, c1=1.0)))
    g.add(B, both(prism(rect(22, 54, -9.5, -3.5, c=1.5), 12.6, 13.6, "grip_tex", c0=0, c1=0.5)))
    # Controls: slide stop, selector, magazine release.
    SC = "part_slide_catch"
    g.add(SC, prism([(-22, -3.2), (24, -3.2), (26, -5), (24, -7), (-14, -7), (-22, -9)], 12.8, 14.6, "small", c0=0, c1=0.8))
    g.pivot(SC, 13, 22, -5)
    g.add(B, lathe("x", -36, -8, [(12, 4.4), (15.2, 4.4), (15.9, 3.7), (15.9, 0)], 12, "knob"))
    g.add(B, prism([(-37, -9), (-22, -11.5), (-22, -8), (-36, -5.5)], 15.2, 17.2, "knob", c0=0, c1=0.7))
    g.add(B, prism(rect(-45.5, -43.5, -3.6, -1.6), 12.6, 13.3, "accent"), prism(rect(-45.5, -43.5, -14, -12), 12.6, 13.3, "dot"))
    g.pivot("part_mag_catch", 16, 0, -30)
    g.add("part_mag_catch", lathe("x", 0, -30, [(11, 4.6), (15.6, 4.6), (16.3, 3.8), (16.3, 0)], 12, "knob"))
    g.add(B, pin(46, -8.5, 13.5, 1.8), pin(-40, -18, 13.5, 2.0))

    g.add(B, lathe("u", 0, 13, [(52, 6.9), (CL - 4, 6.9)], 16, "barrel"))
    pistol_breech(g)
    comp = loft_c(SLIDE_SEC, 121, CL, 1.2, "muzzle")
    n = {"v1": 3, "v2": 4, "v3": 2}[var]
    ccuts = [lathe("u", 0, 13, [(CL - 12, 5), (CL + 3, 5)], 16, "cavity")]
    for k in range(n):
        ccuts.append(prism(rect(126 + k * 8, 131 + k * 8, 16, 30, c=1), -5, 5, "cavity"))
    side = prism(rect(126, 126 + n * 8 - 3, 9, 14, c=1.5), 12, 20, "cavity")
    ccuts += [side, side.mirror_x()]
    g.add(B, boolean(comp, ccuts))

    g.add("part_trigger", prism(strip([(28, -13), (25, -25), (26, -35), (30, -41)], 4.6), -3.4, 3.4, "trigger", c=1))
    g.pivot("part_trigger", 0, 28, -10)
    k = 0.146
    d = -24 - MB
    fx, bx = -1 - k * d, -35 - k * d
    M = "part_mag"
    mag_feed(g, prism([(-1, -24), (-35, -24), (bx, MB), (fx, MB)], -9.8, 9.8, "barrel", c=1), -35, -1, -24, 9.8, 4.7, 28, "barrel", rifle=False, lean=k)
    g.add(M, both(prism(strip([(-33, -108), (bx + 16, MB + 6)], 5), 9.5, 10.7, "barrel", c0=0, c1=0.7)))
    g.add(M, prism([(fx + 4, MB + 2), (fx + 4, MB - 3), (fx, MB - 6.5), (bx - 3, MB - 6.5), (bx - 6.5, MB - 3), (bx - 6.5, MB + 2)],
                   -12, 12, "mag_base", c=2.5, rnd=True))
    g.pivot(M, 0, -30, -104)

    slide = loft([(-52, inset(SLIDE_SEC, 1.5)), (-50.5, SLIDE_SEC), (116.5, SLIDE_SEC), (118, inset(SLIDE_SEC, 1.2))], "slide")
    port = [(-15, 9.5), (-15, 27), (6.5, 27), (6.5, 19.2), (-8.5, 19.2), (-8.5, 9.5)]
    cuts = [loft([(22, port), (58, port)], "inside"), prism(rect(21, 61, -2, 19.4), -8.7, 8.7, "inside"), lathe("u", 0, 13, [(104, 7.5), (122, 7.5)], 16, "cavity"),
            prism(rect(66, 84, 17, 30), -4.2, 4.2, "cavity"), prism(rect(89, 104, 17, 30), -4.2, 4.2, "cavity")]
    for i in range(7):
        s = prism(slant(rect(-45 + 5.2 * i, -42.4 + 5.2 * i, 7, 18), -0.35, 10), 12.05, 16, "slide")
        cuts += [s, s.mirror_x()]
    g.add(PB, boolean(slide, cuts))
    breech_face(g)
    feeler_sights(g, 24)
    g.add(PB, prism(rect(-34, 4, 23.5, 25, c=2), -8, 8, "small", c=0.6))
    g.add(PB, prism(rect(-4, 22, 12.5, 16.5, c=1), -13.7, -12.5, "small", c0=0.5, c1=0))
    g.add(PB, prism(rect(-53.2, -51, 2, 19, c=2), -9, 9, "small", c=0.5))
    g.pivot(PB, 0, -52, 0)

    if var == "v2":
        g.add(B, prism([(94, -17), (124, -17), (121, -64), (117, -70), (99, -70), (95, -64)], -9, 9, "handstop", c=4, rnd=True))
        g.add(B, both(prism(rect(100, 117, -60, -28, c=3), 8.4, 9.9, "grip_tex", c0=0, c1=0.7)))
    if var == "v3":
        g.add(B, prism(rect(-76, -62, -11, 1, c=2), -10, 10, "small", c=1.5))
        for x in (-6.5, 6.5):
            g.add(B, lathe("u", x, -5, [(-206, 2.8), (-70, 2.8)], 10, "small"))
        g.add(B, prism([(-204, 10), (-212, 8), (-214, 3), (-214, -58), (-210, -64), (-204, -62)], -11, 11, "butt", c=3, rnd=True))

    slide_bridge(g)
    g.socket("socket_optic", 0, -43, 28)
    g.socket("socket_muzzle", 0, CL, 13)
    g.socket("socket_mag", 0, -30, -104)
    g.socket("socket_hand_l", 0, 108 if var == "v2" else -4, -45 if var == "v2" else -64)
    g.socket("socket_eject", -13, 40, 17)
    return g


def build_lancer(o):
    var = o.get("variant", "v1")
    UF = {"v1": 158, "v2": 132, "v3": 140}[var]
    BL = {"v1": 172, "v2": 206, "v3": 143}[var]
    MB = {"v1": -124, "v2": -124, "v3": -138}[var]
    g = Gun("gt_wpn_lancer", "pistol", (-30, -62))
    g.fp_eye = (72, -205, 78)
    B = "body"

    up = prism([(-70, 2), (-70, 24), (-64, 30), (UF - 10, 30), (UF, 22), (UF, 6), (UF - 6, 2)], -13.5, 13.5, "upper", c=2.5)
    cuts = [prism(rect(18, 58, 10, 23, c=2), -26, 0, "inside"), prism(rect(8, 66, 19.4, 24, c=1.5), 4.5, 26, "inside"),
            raceway(15, 8.5, -56, 68), prism(rect(-33, -3, -10, 12), -7, 7, "inside")]
    pk = prism(rect(-62, -8, 7, 21, c=3), 12.7, 26, "upper")
    cuts += [pk, pk.mirror_x()]
    if var == "v1":
        for uc in (90, 110, 130):
            s = prism(slant(stadium(uc, 13, 14, 11), 0.5, 13), 12.3, 26, "cavity")
            cuts += [s, s.mirror_x()]
    elif var == "v2":
        s = prism(stadium(98, 11, 40, 6), 12.3, 26, "cavity")
        cuts += [s, s.mirror_x()]
    else:
        s = prism([(78, 6), (126, 6), (132, 12), (126, 20), (78, 20)], 12.7, 26, "upper")
        cuts += [s, s.mirror_x()]
    g.add(B, boolean(up, cuts))
    g.add(B, rail(-62, UF - 14, 30, "rail"))
    window_sights(g, 35.8, UF - 26)
    g.add(B, prism(rect(-74, -69, 4, 26, c=2), -11, 11, "small", c=1.5))

    PB = "part_bolt"
    g.add(PB, bolt_body(15, 0, 58.5, 8.5))
    chamber(g, 15, 59, 9, 5.2)
    g.add("part_round", cartridge(0, 57.4, 15, 28, 4.7, rifle=False))
    g.child("part_round", PB, 0, 57.4, 15, hidden=True)
    g.add(PB, prism(rect(30, 63, 19.9, 23.4, c=0.8), 4, 11.6, "steel", c=0.5))
    g.add(PB, lathe("x", 58, 21.7, [(11, 2.2), (17, 2.2), (17.5, 4.2), (25, 4.2), (26, 3.2), (26, 0)], 12, "knob"))
    g.pivot(PB, 0, 6, 15)

    if var == "v1":
        g.add(B, lathe("u", 0, 14, [(UF - 2, 8), (BL - 1, 8), (BL, 7), (BL, 4.6), (BL - 16, 4.6), (BL - 16, 0)], 16, "barrel",
                       mats=["barrel", "barrel", "cavity", "cavity", "cavity"]))
    elif var == "v2":
        g.add(B, lathe("u", 0, 14, [(UF - 2, 6.6), (BL - 20, 6.6)], 16, "barrel"))
        bk = lathe("u", 0, 14, [(BL - 24, 7), (BL - 22, 9.6), (BL - 1, 9.6), (BL, 8.6), (BL, 4.6), (BL - 18, 4.6), (BL - 18, 0)], 16, "muzzle",
                   mats=["muzzle"] * 4 + ["cavity"] * 2)
        ports = []
        for k in range(2):
            p = prism(rect(BL - 18 + k * 8, BL - 13 + k * 8, 11.8, 16.2, c=0.8), 5, 14, "cavity")
            ports += [p, p.mirror_x()]
        g.add(B, boolean(bk, ports))
    else:
        g.add(B, lathe("u", 0, 14, [(UF - 2, 9.4), (BL - 1, 9.4), (BL, 8.4), (BL, 4.6), (BL - 14, 4.6), (BL - 14, 0)], 16, "muzzle",
                       mats=["muzzle", "muzzle", "cavity", "cavity", "cavity"]))

    LF = UF - 8
    low = prism([(-60, 4), (LF, 4), (LF, -10), (LF - 9, -18), (66, -18), (62, -13), (15, -13), (11, -17), (10, -20),
                 (2, -42), (-7.5, -70), (-19, -100), (-21, -104), (-67, -104), (-70, -100), (-60, -70), (-53, -45),
                 (-50, -28), (-52, -18), (-60, -12), (-66, -6)], -12.5, 12.5, "frame", c=3, rnd=True)
    g.add(B, boolean(low, [prism([(0, 8), (-36, 8), (-36, -22), (-62.5, -112), (-26.5, -112), (0, -22)], -10.2, 10.2, "inside")]))
    g.add(B, prism(strip([(60, -14), (61.5, -36), (57, -44.5), (50, -47), (20, -47), (10, -44), (3, -39)], 6), -7.5, 7.5, "frame", c=2, rnd=True))
    g.add(B, both(prism([(-6, -40), (-21, -94), (-62, -94), (-52, -54), (-47, -34), (-18, -34)], 11.9, 13.7, "grip_tex", c0=0, c1=1.0)))
    g.add(B, both(prism(rect(72, LF - 12, -13, -2, c=2), 12.0, 13.2, "grip_tex", c0=0, c1=0.6)))
    g.add(B, lathe("x", -30, -8, [(11.5, 4.4), (14.7, 4.4), (15.4, 3.7), (15.4, 0)], 12, "knob"))
    g.add(B, prism([(-31, -9), (-15, -11.5), (-15, -8), (-30, -5.5)], 14.7, 16.7, "knob", c0=0, c1=0.7))
    for k in range(3):
        g.add(B, prism(rect(-12 + k * 4, -10 + k * 4, -4.6, -2.6), 12.1, 12.9, "accent" if k == 0 else "dot"))
    g.pivot("part_mag_catch", 15.5, -4, -30)
    g.add("part_mag_catch", lathe("x", -4, -30, [(10.5, 4.6), (15.1, 4.6), (15.8, 3.8), (15.8, 0)], 12, "knob"))
    g.add(B, pin(46, -6, 13, 1.8), pin(-44, -12, 13, 2.0))
    if var == "v2":
        g.add(B, prism([(80, -17), (112, -17), (108, -30), (96, -34), (88, -30)], -8, 8, "handstop", c=3, rnd=True))

    g.add("part_trigger", prism(strip([(26, -13), (23, -25), (24, -35), (28, -41)], 4.6), -3.4, 3.4, "trigger", c=1))
    g.pivot("part_trigger", 0, 26, -10)
    M = "part_mag"
    d = (-104 - MB) * 0.3125
    mag_feed(g, prism([(-1, -24), (-35, -24), (-60 - d, MB), (-26 - d, MB)], -9.4, 9.4, "barrel", c=1), -35, -1, -24, 9.4, 4.7, 28, "barrel", rifle=False, lean=0.3125)
    g.add(M, prism([(-22 - d, MB + 2), (-22 - d, MB - 3), (-26 - d, MB - 6.5), (-63 - d, MB - 6.5), (-66.5 - d, MB - 3), (-66.5 - d, MB + 2)],
                   -12, 12, "mag_base", c=2.5, rnd=True))
    g.pivot(M, 0, -43, -104)

    g.socket("socket_optic", 0, 10, 35.9)
    g.socket("socket_muzzle", 0, BL, 14)
    g.socket("socket_mag", 0, -43, -104)
    g.socket("socket_hand_l", 0, 96 if var == "v2" else -4, -26 if var == "v2" else -64)
    g.socket("socket_eject", -13.5, 38, 16)
    return g


def build_hush(o):
    var = o.get("variant", "v1")
    BL = {"v1": 410, "v2": 400, "v3": 350}[var]
    MB = -172
    g = Gun("gt_wpn_hush", "rifle", (28, -86))
    g.fp_eye = (100, -200, 112)
    B = "body"

    sec = [(8, 27), (19, 16), (19, -8), (12, -16), (-12, -16), (-19, -8), (-19, 16), (-8, 27)]
    up = loft_c(sec, 0, 172, 2, "upper")
    pocket = prism([(14, -8), (60, -8), (66, -2), (66, 6), (20, 6), (14, 0)], 17.8, 26, "upper")
    g.add(B, boolean(up, [prism(rect(92, 140, -2, 13, c=2), -26, 0, "inside"), prism(rect(90, 150, 7, 12.4, c=2), 8, 26, "inside"),
                          prism(rect(90, 104, 9, 20, c=2), 11, 26, "inside"),               # the notch that holds the handle back
                          raceway(5, 10, 20, 150), prism(rect(118, 144, -30, 4), -7.5, 7.5, "inside"),
                          pocket, pocket.mirror_x()]))
    g.add(B, rail(8, 168, 27, "rail"))
    g.add(B, prism(rect(-10, 1, -13, 22, c=3), -15, 15, "small", c=2))
    g.add(B, pin(8, -8, 19.7, 3.0), pin(160, -10, 19.7, 3.2))
    halo_sights(g, 32.8)

    g.add("part_bolt", bolt_body(5, 70, 140.5, 10))
    chamber(g, 5, 141, 10.4, 5.3)
    g.add("part_round", cartridge(0, 139.4, 5, 24.5, 4.7, rifle=False))
    g.child("part_round", "part_bolt", 0, 139.4, 5, hidden=True)
    g.add("part_bolt", prism(rect(134, 147, 7.6, 11.8, c=0.8), 7, 15.5, "steel", c=0.5))
    g.add("part_bolt", lathe("x", 142, 9.7, [(15, 3), (20, 3), (20.5, 5), (30, 5), (31.5, 3.8), (31.5, 0)], 12, "knob"))
    g.pivot("part_bolt", 0, 70, 5)

    cv = 4
    if var == "v3":
        prof = [(166, 15), (170, 23), (286, 23), (290, 19.5), (BL - 4, 19.5), (BL, 17), (BL, 5), (BL - 26, 5), (BL - 26, 0)]
        can = lathe("u", 0, cv, prof, 24, "muzzle", mats=["muzzle"] * 6 + ["cavity"] * 2)
        rings = [band(cv, u, u + 1.8, 22.2, 26, 24, "cavity") for u in (182, 190, 198)]
    else:
        R = 20 if var == "v1" else 19.5
        prof = [(166, 15), (170, R), (BL - 4, R), (BL, R - 2.5), (BL, 5), (BL - 26, 5), (BL - 26, 0)]
        can = lathe("u", 0, cv, prof, 24, "muzzle", mats=["muzzle"] * 4 + ["cavity"] * 2)
        rings = [band(cv, u, u + 1.8, R - 0.8, R + 3, 24, "cavity") for u in (BL - 14, BL - 22, BL - 30)]
        if var == "v2":
            for uc in range(190, BL - 60, 15):
                for ang, off in ((0, 0), (52, 7.5), (-52, 7.5)):
                    h = prism(ngon(uc + off, cv, 3.3), 12, 30, "cavity").rot_u(ang, cv)
                    rings += [h, h.mirror_x()]
    g.add(B, boolean(can, rings))
    if var == "v1":
        g.add(B, prism([(172, -8), (292, -8), (285, -25), (178, -25)], -17, 17, "handstop", c=4, rnd=True))
        g.add(B, both(prism(rect(186, 276, -21, -13, c=2), 16.4, 17.9, "grip_tex", c0=0, c1=0.7)))
    elif var == "v3":
        g.add(B, prism([(176, -17), (212, -17), (208, -29), (196, -34), (190, -34), (183, -27)], -8, 8, "handstop", c=3, rnd=True))
    else:
        g.add(B, prism([(172, -14), (240, -14), (232, -27), (178, -27)], -10, 10, "handstop", c=3, rnd=True))

    low = prism([(10, -14), (156, -14), (150, -58), (146, -64), (114, -64), (110, -50), (104, -44), (62, -44), (57, -50), (54, -62),
                 (42, -120), (39, -125), (4, -125), (1, -119), (13, -58), (8, -40)], -14.5, 14.5, "stock", c=4, rnd=True)
    g.add(B, boolean(low, [prism(rect(114, 150, -90, -10), -9.8, 9.8, "inside")]))
    g.add(B, prism(strip([(111, -54), (108, -68), (100, -74), (68, -74), (58, -68), (53, -66)], 4.6), -6, 6, "stock", c=1.5, rnd=True))
    g.add(B, both(prism([(47, -66), (38, -114), (8, -114), (17, -66)], 13.6, 15.5, "grip_tex", c0=0, c1=1)))
    sel = lathe("x", 40, -29, [(13.5, 5), (16.6, 5), (17.3, 4.3), (17.3, 0)], 12, "small")
    g.add(B, sel, sel.mirror_x())
    g.add(B, prism([(36, -32), (56, -31), (57.5, -29), (56, -27), (36, -26)], 16.8, 19.2, "small", c0=0, c1=0.9))
    g.add(B, prism(rect(61, 63.6, -30.2, -27.8), 14, 15, "accent"), prism(rect(38.8, 41.2, -40, -37.4), 14, 15, "dot"))
    g.add("part_mag_catch", prism(rect(104.5, 109.5, -62, -50, c=1.5), -5, 5, "small", c=1))
    g.pivot("part_mag_catch", 0, 107, -51)
    g.add(B, pin(22, -26, 15, 3.0), pin(96, -30, 15, 2.4))
    g.add("part_trigger", prism(strip([(84, -42), (80.5, -52), (81, -60), (85, -65.5)], 4.8), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 84, -40)

    M = "part_mag"
    mag_feed(g, prism([(117, -18), (145, -18), (153, MB), (125, MB - 3)], -9, 9, "barrel", c=1.2), 117, 145, -18, 9, 4.7, 24.5, "barrel", rifle=False, lean=-0.05)
    g.add(M, both(prism(strip([(134, -70), (140, MB + 8)], 12), 8.7, 9.9, "barrel", c0=0, c1=0.7)))
    g.add(M, prism([(121.5, MB - 1), (156, MB + 2), (156.5, MB - 5), (122.5, MB - 9)], -11, 11, "mag_base", c=2, rnd=True))
    g.pivot(M, 0, 132, -64)

    if var == "v1":
        st = prism([(-10, 18), (-200, 14), (-214, 8), (-218, -58), (-206, -62), (-196, -34), (-60, -8), (-10, -12)], -7, 7, "stock", c=3, rnd=True)
        g.add(B, boolean(st, [prism([(-66, 8), (-188, 6), (-192, -22), (-66, -1)], -12, 12, "stock")]))
        g.add(B, prism([(-216, 13), (-225, 11), (-229, -58), (-218, -63.5)], -10, 10, "butt", c=3, rnd=True))
    elif var == "v2":
        for x in (-12.5, 12.5):
            g.add(B, lathe("u", x, 11, [(-226, 3.2), (-4, 3.2)], 10, "small"))
        g.add(B, prism([(-226, 23), (-236, 21), (-238, 15), (-238, -52), (-233, -59), (-226, -57)], -16, 16, "butt", c=4, rnd=True))
        g.add(B, both(prism(rect(-9, 30, 6.5, 15.5, c=2), 18.6, 21.4, "small", c0=0, c1=1.2)))
    else:
        g.add(B, prism([(-10, 18), (-190, 15), (-204, 9), (-208, -60), (-196, -64), (-150, -30), (-60, -12), (-10, -12)], -9, 9, "stock", c=4, rnd=True))
        g.add(B, both(prism([(-150, 6), (-190, 6), (-193, -40), (-150, -18)], 8.2, 9.8, "grip_tex", c0=0, c1=0.8)))
        g.add(B, prism([(-206, 14), (-215, 12), (-219, -60), (-208, -65.5)], -10.5, 10.5, "butt", c=3, rnd=True))

    g.socket("socket_optic", 0, 80, 32.9)
    g.socket("socket_muzzle", 0, BL, cv)
    g.socket("socket_mag", 0, 132, -64)
    g.socket("socket_hand_l", 0, 230 if var == "v1" else 200, -26)
    g.socket("socket_eject", -19, 116, 5)
    return g


def build_breach(o):
    var = o.get("variant", "v1")
    BL = {"v1": 700, "v2": 620, "v3": 560}[var]
    TL = {"v1": 600, "v2": 540, "v3": 548}[var]
    PC = {"v1": 350, "v2": 330, "v3": 320}[var]
    pistol = var != "v1"
    g = Gun("gt_wpn_breach", "rifle", (-45, -75) if pistol else (-40, -75))
    g.fp_eye = (100, -300, 118)
    B = "body"

    rc = prism([(-8, -24), (-8, 16), (0, 24), (196, 24), (204, 16), (204, -28), (72, -28), (52, -22), (0, -22)], -15, 15, "upper", c=3)
    g.add(B, boolean(rc, [prism(rect(95, 161, -0.6, 20.8, c=2.5), -30, 0, "inside"), raceway(10, 10.1, 20, 201),
                      prism(rect(86, 166, -44, -3.4, c=2), -11.5, 11.5, "inside"), lathe("u", 0, -14, [(160, 11), (201, 11)], 18, "inside")]))
    g.add(B, rail(16, 188, 24, "rail"))
    g.add(B, pin(30, -6, 15.4, 2.6), pin(176, -12, 15.4, 2.6))
    g.add(B, lathe("x", 8, -8, [(14, 4.2), (17.4, 4.2), (18, 3.6), (18, 0)], 12, "knob"))
    g.add(B, prism(rect(1.5, 3.5, -1.6, 0.4), 15, 15.8, "accent"))
    # v1: guard and trigger sit further back, within reach of a hand on the stock's grip.
    near = 0 if pistol else -18
    g.add(B, prism(rect(76 + near, 86 + near, -34 - near / 6, -27 - near / 3, c=1.5), -4, 4, "small", c=1))   # slide release

    g.add(B, lathe("u", 0, 10, [(200, 14.5), (214, 14.5), (218, 12.5), (BL - 1, 12.5), (BL, 11.5), (BL, 9.6), (BL - 30, 9.6), (BL - 30, 0)], 20, "barrel",
                   mats=["barrel"] * 4 + ["cavity"] * 3))
    g.add(B, lathe("u", 0, -14, [(200, 11.5), (TL - 12, 11.5), (TL - 12, 13), (TL - 1.5, 13), (TL, 11.8), (TL, 0)], 16, "barrel",
                   mats=["barrel", "small", "small", "small", "small"]))
    clamp = [(9, 24.5), (14.5, 16), (14.5, -19), (9, -28), (-9, -28), (-14.5, -19), (-14.5, 16), (-9, 24.5)]
    g.add(B, loft_c(clamp, TL - 40, TL - 28, 1.5, "small"))

    # Pump: fore-end on the magazine tube with its two action bars.
    PP = "part_pump"
    psec = [(11, 2), (19, -6), (19, -22), (11, -32), (-11, -32), (-19, -22), (-19, -6), (-11, 2)]
    pump = loft_c(psec, PC - 80, PC + 80, 3, "handstop")
    grooves = []
    for k in range(8):
        s = prism(rect(PC - 60 + k * 16, PC - 52 + k * 16, -26, -6, c=1.5), 17.6, 30, "handstop")
        grooves += [s, s.mirror_x()]
    g.add(PP, boolean(pump, grooves))
    g.add(PP, both(prism(rect(198, PC - 74, -9, -3), 12.6, 14.4, "steel")))
    g.pivot(PP, 0, PC, 10)
    # The bolt behind the port goes back with the pump; the shell it holds shows only while the port is open.
    g.add(PP, bolt_body(10, 84, 160.5, 9.9))
    g.add("body", band(10, 161.2, 165, 10.35, 12.4, 18, "steel"), prism(rect(90, 160, -4.4, -3.2, c=0.5), -9, 9, "steel"))
    g.copy("part_round", "part_mag", PP, 0, 188, 10, hidden=True)

    # One shell in the loading port stands in for the magazine (the tube is fixed).
    M = "part_mag"
    g.add(M, lathe("u", 0, -14, [(100, 0), (100, 3.1), (100, 10.7), (101.8, 10.7), (101.8, 10.1), (111, 10.1), (111.4, 9.9),
                                 (155.6, 9.9), (157.6, 9.2), (158, 8.4), (157.4, 7), (155.4, 6.2), (155.4, 0)], 20, "accent",
                   mats=["bullet"] + ["brass"] * 5 + ["accent"] * 6))
    # Two pressed rings round the hull.
    g.add(M, band(-14, 116, 117, 9.6, 10.15, 20, "accent"), band(-14, 150, 151, 9.6, 10.15, 20, "accent"))
    g.pivot(M, 0, 129, -14)

    g.add(B, prism(strip(shift([(74, -28 - near / 3), (72, -50), (64, -56), (24, -56), (14, -50), (10, -22 + near / 2)], near, 0), 4.5), -6, 6, "small", c=1.5, rnd=True))
    g.add("part_trigger", prism(strip(shift([(30, -24), (27, -35), (28, -43), (32, -48.5)], near * 8 / 9, 0), 4.6), -3.2, 3.2, "trigger", c=1))
    g.pivot("part_trigger", 0, 30 + near * 8 / 9, -22)

    if not pistol:
        # One piece: the stock runs above the strong hand, and a full grip hangs under it.
        g.add(B, prism([(-6, 18), (-70, 10), (-250, 0), (-262, -6), (-266, -100), (-254, -106), (-236, -102), (-130, -46), (-92, -30),
                        (-62, -32), (-53, -42), (-58, -66), (-70, -112), (-68, -119), (-62, -123), (-36, -123), (-29, -117), (-14, -62),
                        (-8, -40), (-6, -26)], -13, 13, "stock", c=5, rnd=True))
        g.add(B, both(prism([(-17, -62), (-31, -110), (-63, -110), (-52, -62)], 12.3, 14, "grip_tex", c0=0, c1=0.9)))
        g.add(B, prism([(-264, -6), (-273, -8), (-277, -14), (-277, -98), (-273, -106), (-264, -106)], -12.5, 12.5, "butt", c=4, rnd=True))
    else:
        g.add(B, prism(rect(-62, -4, -28, 12, c=3), -13, 13, "upper", c=2.5))
        grip = shift([(22, -42), (60, -42), (60, -52), (55, -64), (47, -130), (43, -136), (8, -136), (4, -130), (14, -80), (18, -56)], -72, 16)
        g.add(B, prism(grip, -13, 13, "grip", c=5, rnd=True))
        g.add(B, both(prism(shift([(48, -68), (41, -124), (12, -124), (20, -68)], -72, 16), 12.4, 14.1, "grip_tex", c0=0, c1=0.9)))
        if var == "v2":
            spine = [(7, 12), (11, 7), (11, -4), (7, -9), (-7, -9), (-11, -4), (-11, 7), (-7, 12)]
            g.add(B, loft_c(spine, -264, -58, 1.5, "lower"))
            g.add(B, prism(strip([(-260, -76), (-90, -18), (-58, -18)], 14), -7, 7, "lower", c=2.5))
            g.add(B, prism(rect(-280, -258, -92, 20, c=4), -11, 11, "lower", c=3))
            g.add(B, prism([(-280, 22), (-290, 20), (-294, 14), (-294, -88), (-290, -94), (-280, -94)], -13, 13, "butt", c=4, rnd=True))
            g.add(B, prism([(-96, 10), (-96, 22), (-104, 28), (-212, 28), (-220, 22), (-220, 10)], -12, 12, "cheek", c=5, rnd=True))
        else:
            g.add(B, prism([(-58, 14), (-200, 10), (-212, 4), (-216, -80), (-204, -86), (-180, -80), (-110, -24), (-58, -24)], -11, 11, "stock", c=4, rnd=True))
            g.add(B, prism([(-214, 8), (-223, 6), (-227, -80), (-216, -86.5)], -12, 12, "butt", c=3, rnd=True))
            sh = [(13.5, 10), (13.5, 19), (8, 24.5), (-8, 24.5), (-13.5, 19), (-13.5, 10), (-15.1, 10), (-15.1, 20), (-9, 26.5), (9, 26.5), (15.1, 20), (15.1, 10)]
            shield = loft([(226, sh), (BL - 46, sh)], "upper")
            slots = []
            for uc in range(250, BL - 60, 30):
                s = prism(stadium(uc, 16, 20, 5), 9, 22, "cavity")
                slots += [s, s.mirror_x()]
            g.add(B, boolean(shield, slots))
            so = lathe("u", 0, 10, [(BL - 30, 12.6), (BL - 28, 16), (BL + 14, 16), (BL + 14, 12.8), (BL - 30, 12.8), (BL - 30, 12.6)], 20, "muzzle", caps=False)
            teeth = [prism(rect(BL + 5, BL + 20, 6.5, 13.5), -22, 22, "muzzle").rot_u(a, 10) for a in (0, 60, 120)]
            g.add(B, boolean(so, teeth))

    # Slim vent rib: lifts the bead clear of the receiver rail in the sight picture.
    g.add(B, prism([(208, 34.6), (214, 37.4), (BL - 6, 37.4), (BL - 4, 34.6)], -3.2, 3.2, "sight", c=0.6))
    for u in range(214, BL - 20, 54):
        g.add(B, prism(rect(u, u + 7, 21.5, 35.2), -1.5, 1.5, "sight"))
    g.add(B, prism(rect(BL - 17, BL - 11, 21.5, 35.2), -1.5, 1.5, "sight"))
    bead_sight(g, 37.4, BL - 17)

    g.socket("socket_optic", 0, 100, 29.9)
    g.socket("socket_muzzle", 0, BL + (14 if var == "v3" else 0), 10)
    g.socket("socket_mag", 0, 129, -30)
    g.socket("socket_hand_l", 0, PC, -32)
    g.socket("socket_eject", -15, 128, 10)
    return g


BUILDERS.update({"hornet": build_hornet, "lancer": build_lancer, "hush": build_hush, "breach": build_breach})
ROUND3 = ["hornet", "lancer", "hush", "breach"]


# ---------------------------------------------------------------- round 4

VARIANTS.update({
    "arc": [
        ("v1", "Wedge", "One-piece sand shell with a graphite nose and a low rail riser; short braked barrel."),
        ("v2", "Split", "Graphite tube receiver over two separate sand pods with an open gap between; long slim barrel, pronged hider."),
        ("v3", "Bridge", "Blocky graphite body with a raised sight bridge and a full hand loop; heavy barrel, box brake."),
    ],
    "tally": [
        ("v1", "Chassis", "Slotted free-float handguard with a full top rail, skeleton stock with a raised cheek rest on posts."),
        ("v2", "Sporter", "One-piece sand stock from butt to fore-end with the action bedded on top; bare tapered barrel."),
        ("v3", "Tube", "Drilled round handguard, inline tube stock with a cheek saddle, heavy barrel with a long brake."),
    ],
    "pike": [
        ("v1", "Thumbhole", "Slim sand thumbhole stock with a long fore-end, thin barrel, small brake."),
        ("v2", "Chassis", "Minimal graphite chassis with a slotted fore-end bar, rod stock and sand grip."),
        ("v3", "Scout", "Compact sand stock with a high straight comb and short fore-end, shorter heavy barrel, radial brake."),
    ],
    "grinder": [
        ("v1", "Carry handle", "Exposed heavy barrel with carry handle and gas tube, sand fore-end, skeleton stock, belt box."),
        ("v2", "Shroud", "Long slotted barrel shroud, bipod down, solid stock, belt drum."),
        ("v3", "Para", "Shorter finned barrel, fore-end with a vertical grip, twin-rod stock, soft belt pouch."),
    ],
})


def brake_ports(u0, n, cv, half, pitch=10.0, width=6.0):
    return [prism(rect(u0 + k * pitch, u0 + k * pitch + width, cv - half, cv + half, c=1), -30, 30, "cavity") for k in range(n)]


def build_arc(o):
    var = o.get("variant", "v1")
    BL = {"v1": 400, "v2": 412, "v3": 396}[var]
    tv = -44 if var == "v2" else -22
    g = Gun("gt_wpn_arc", "rifle", (28, -86))
    g.fp_eye = (100, -350, 120)
    B, M, PB = "body", "part_mag", "part_bolt"

    # Shared: magazine behind the grip, bolt at the rear port, trigger.
    mag_feed(g, prism([(-190, -24), (-134, -24), (-130, -90), (-120, -150), (-172, -160), (-184, -92)], -9.5, 9.5, "mag", c=1.2), -190, -134, -24, 9.5, 4.9, 50, "mag", lean=-0.07)
    g.add(M, both(prism(strip([(-160, -70), (-157, -92), (-147, -146)], 22), 9.2, 10.6, "mag", c0=0, c1=0.8)))
    g.add(M, prism([(-117, -148.5), (-175, -159.6), (-176.5, -167), (-118.5, -156)], -11.5, 11.5, "mag_base", c=2, rnd=True))
    g.pivot(M, 0, -162, -56)
    g.add(PB, bolt_body(2, -196, -118.5, 9.5))
    chamber(g, 2, -118, 10, 5.4)
    g.add("part_round", cartridge(0, -119.6, 2, 50, 4.9))
    g.child("part_round", PB, 0, -119.6, 2, hidden=True)
    g.pivot(PB, 0, -182, 2)
    g.add("part_trigger", prism(strip([(84, tv), (80.5, tv - 12), (81, tv - 20), (85, tv - 26)], 4.8), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 84, tv + 2)
    port = [prism(rect(-182, -118, -6, 12, c=2), -30, 0, "inside"), raceway(2, 9.5, -260, -109), prism(rect(-186, -138, -40, 0), -7.5, 7.5, "inside")]
    well = prism(rect(-194, -130, -92, -14), -10, 10, "inside")
    knob = [(15, 3), (20, 3), (20.5, 5), (30, 5), (31.5, 3.8), (31.5, 0)]
    grip = [(8, -20), (57, -20), (54, -62), (42, -120), (39, -125), (4, -125), (1, -119), (13, -58)]

    if var == "v1":
        shell = prism([(-330, -74), (-330, 22), (-322, 30), (150, 30), (150, -28), (118, -28), (112, -22), (-60, -22), (-118, -40),
                       (-124, -56), (-200, -56), (-210, -74)], -19, 19, "stock", c=4, rnd=True)
        pk = prism(rect(-110, -10, -8, 18, c=4), 18.2, 26, "stock")
        g.add(B, boolean(shell, [*port, well, prism(rect(40, 140, 6, 12, c=2), 17, 26, "cavity"), pk, pk.mirror_x()]))
        g.add(B, prism([(148, 30), (196, 12), (196, -18), (186, -28), (148, -28)], -19, 19, "upper", c=3))
        g.add(B, prism(rect(-212, 152, 28, 36, c=2), -9, 9, "upper", c=1.5))
        g.add(B, rail(-206, 146, 36, "rail"))
        tent_sights(g, 41.8)
        g.add(PB, lathe("x", 132, 9, knob, 12, "knob"))
        g.add(B, prism(grip, -13.5, 13.5, "grip", c=4, rnd=True))
        g.add(B, prism(strip([(111, -24), (108, -44), (100, -50), (68, -50), (58, -44), (53, -42)], 4.6), -6, 6, "stock", c=1.5, rnd=True))
        g.add(B, prism([(-330, 24), (-339, 22), (-342, 16), (-342, -70), (-339, -76), (-330, -76)], -16, 16, "butt", c=4, rnd=True))
        prof = [(190, 9), (BL - 46, 9), (BL - 44, 12), (BL - 2, 12), (BL, 10.5), (BL, 5), (BL - 24, 5), (BL - 24, 0)]
        mz = lathe("u", 0, 0, prof, 20, "muzzle", mats=["barrel", "muzzle", "muzzle", "muzzle", "cavity", "cavity", "cavity"])
        g.add(B, boolean(mz, brake_ports(BL - 36, 3, 0, 3)))
        g.add(B, both(prism(rect(124, 146, -24, -6, c=3), 18.4, 19.8, "grip_tex", c0=0, c1=0.6)))
        opt_v, hand = 41.9, (150, -30)
    elif var == "v2":
        sec = [(9, 30), (19, 20), (19, -14), (12, -22), (-12, -22), (-19, -14), (-19, 20), (-9, 30)]
        up = loft_c(sec, -322, 214, 2, "upper")
        cuts = [*port, prism(rect(60, 160, 6, 12, c=2), 17, 26, "cavity"), lathe("u", 0, 0, [(150, 13), (220, 13)], 16, "cavity")]
        for uc in (134, 172):
            s = prism(stadium(uc, -8, 28, 8), 10, 30, "upper")
            cuts += [s, s.mirror_x()]
        g.add(B, boolean(up, cuts))
        g.add(B, rail(-206, 206, 30, "rail"))
        tent_sights(g, 35.8)
        g.add(PB, lathe("x", 152, 9, knob, 12, "knob"))
        g.add(B, prism([(-4, -18), (124, -18), (120, -40), (112, -46), (62, -46), (57, -50), (54, -62), (42, -120), (39, -125), (4, -125),
                        (1, -119), (13, -58), (2, -40)], -14.5, 14.5, "stock", c=4, rnd=True))
        g.add(B, prism(strip([(111, -46), (108, -64), (100, -70), (68, -70), (58, -64), (53, -62)], 4.6), -6, 6, "stock", c=1.5, rnd=True))
        rear = prism([(-326, -18), (-326, -84), (-318, -90), (-236, -90), (-204, -60), (-122, -60), (-116, -18)], -15, 15, "stock", c=4, rnd=True)
        g.add(B, boolean(rear, [well]))
        g.add(B, both(prism(rect(-300, -124, -6, 18, c=4), 18.4, 20.6, "cheek", c0=0, c1=1.5)))
        g.add(B, prism([(-322, 28), (-333, 26), (-336, 20), (-336, -84), (-333, -90), (-322, -90)], -15, 15, "butt", c=4, rnd=True))
        g.add(B, lathe("u", 0, 0, [(212, 8), (BL - 40, 8)], 16, "barrel"))
        g.add(B, prism(rect(250, 268, -5, 16, c=2), -7, 7, "small", c=2))
        fh = lathe("u", 0, 0, [(BL - 44, 8), (BL - 42, 10.5), (BL, 10.5), (BL, 5.5), (BL - 30, 5.5), (BL - 30, 0)], 18, "muzzle",
                   mats=["muzzle", "muzzle", "cavity", "cavity", "cavity"])
        g.add(B, boolean(fh, [prism(rect(BL - 26, BL + 4, -2.2, 2.2), -20, 20, "cavity").rot_u(a, 0) for a in (0, 60, 120)]))
        opt_v, hand = 35.9, (170, -22)
    else:
        body = prism([(-330, -80), (-330, 14), (-322, 22), (200, 22), (230, 8), (230, -20), (222, -28), (118, -28), (112, -22), (-60, -22),
                      (-80, -60), (-204, -60), (-230, -80)], -18, 18, "upper", c=3)
        g.add(B, boolean(body, [*port, well, prism(rect(130, 215, -2, 4, c=2), 7, 26, "inside")]))
        g.add(PB, lathe("x", 205, 1, knob, 12, "knob"), prism(rect(131, 211, -1.3, 3.3, c=0.8), 8, 14, "steel", c=0.5))
        g.add(B, prism(rect(-86, -66, 20, 46, c=2), -7, 7, "upper", c=1.5), prism(rect(106, 126, 20, 46, c=2), -7, 7, "upper", c=1.5))
        g.add(B, prism(rect(-90, 130, 43, 50, c=2), -9, 9, "upper", c=1.5))
        g.add(B, rail(-86, 126, 50, "rail"))
        tent_sights(g, 55.8)
        g.add(B, prism(grip, -13.5, 13.5, "grip", c=4, rnd=True))
        g.add(B, prism(strip([(42, -119), (96, -112), (114, -92), (117, -30)], 6), -6, 6, "small", c=1.5, rnd=True))
        cheek = prism(rect(-300, -110, -14, 14, c=5), 17.4, 19.6, "cheek", c0=0, c1=1.5)
        g.add(B, cheek, boolean(cheek.mirror_x(), port[:1]))
        g.add(B, both(prism(rect(130, 214, -24, -4, c=3), 17.4, 19.2, "grip_tex", c0=0, c1=0.8)))
        g.add(B, prism([(-330, 24), (-339, 22), (-342, 16), (-342, -76), (-339, -82), (-330, -82)], -15.5, 15.5, "butt", c=4, rnd=True))
        g.add(B, lathe("u", 0, 0, [(228, 11), (BL - 50, 11)], 18, "barrel"))
        sec = [(13, 8), (13, -8), (8, -12.5), (-8, -12.5), (-13, -8), (-13, 8), (-8, 12.5), (8, 12.5)]
        bk = loft_c(sec, BL - 52, BL, 1.5, "muzzle")
        g.add(B, boolean(bk, [lathe("u", 0, 0, [(BL - 36, 5.2), (BL + 4, 5.2)], 14, "cavity")] + brake_ports(BL - 40, 2, 0, 6, pitch=15, width=9)))
        opt_v, hand = 55.9, (170, -30)
    gx = 13.6 if var == "v2" else 12.7
    g.add(B, both(prism([(47, -66), (38, -114), (8, -114), (17, -66)], gx, gx + 1.9, "grip_tex", c0=0, c1=1)))
    g.add(B, lathe("x", 40, -30 if var == "v2" else -8, [(13.5, 4.6), (20.4, 4.6), (21, 4), (21, 0)], 12, "small"))
    g.add("part_mag_catch", prism(rect(-126, -118, -76, -60, c=1.5), -5, 5, "small", c=1))
    g.pivot("part_mag_catch", 0, -122, -61)

    g.socket("socket_optic", 0, 20, opt_v)
    g.socket("socket_muzzle", 0, BL, 0)
    g.socket("socket_mag", 0, -162, -56)
    g.socket("socket_hand_l", 0, hand[0], hand[1])
    g.socket("socket_eject", -19, -150, 4)
    return g


def build_tally(o):
    var = o.get("variant", "v1")
    BL = {"v1": 690, "v2": 700, "v3": 670}[var]
    g = Gun("gt_wpn_tally", "rifle", (34, -90))
    g.fp_eye = (95, -270, 96)
    B, M, PB = "body", "part_mag", "part_bolt"
    cv = 6

    usec = [(8, 27), (16, 19), (16, -8), (11, -14), (-11, -14), (-16, -8), (-16, 19), (-8, 27)]
    up = loft_c(usec, -6, 212, 2, "upper")
    g.add(B, boolean(up, [prism(rect(112, 172, 0, 15, c=2.5), -30, 0, "inside"), prism(rect(100, 190, 9, 14, c=2), 7, 26, "inside"),
                          raceway(cv, 9.4, 20, 182), prism(rect(138, 186, -30, 4), -7.5, 7.5, "inside")]))
    g.add(B, rail(0, 208, 27, "rail"))
    g.add(PB, bolt_body(cv, 92, 172.5, 9.4))
    chamber(g, cv, 173, 9.8, 5.4)
    g.add("part_round", cartridge(0, 171.4, cv, 47, 4.9))
    g.child("part_round", PB, 0, 171.4, cv, hidden=True)
    g.add(PB, prism(rect(130, 187, 9.5, 13.5, c=0.8), 6.5, 13.5, "steel", c=0.5))
    g.add(PB, lathe("x", 182, 11.5, [(13, 3), (17, 3), (17.5, 5), (27, 5), (28.5, 3.8), (28.5, 0)], 12, "knob"))
    g.pivot(PB, 0, 108, cv)
    well = prism(rect(134, 190, -84, -4), -10.2, 10.2, "inside")
    guard = strip([(125, -50), (121, -64), (112, -70), (74, -70), (64, -64), (57, -60)], 4.6)
    g.add("part_trigger", prism(strip([(90, -42), (87, -52), (87.5, -58), (91, -63.5)], 4.6), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 90, -40)
    mag_feed(g, prism([(136, -20), (188, -20), (191, -112), (141, -118)], -9.6, 9.6, "mag", c=1.5), 136, 188, -20, 9.6, 4.9, 47, "mag", lean=-0.04)
    g.add("part_mag_catch", prism(strip([(130.5, -56), (130, -66), (126.5, -74)], 3.2), -5, 5, "small", c=0.8))
    g.pivot("part_mag_catch", 0, 130.5, -57)
    g.add(M, both(prism(strip([(158, -66), (160, -108)], 26), 9.3, 10.6, "mag", c0=0, c1=0.8)))
    g.add(M, prism([(138.5, -115.5), (193, -109.5), (194, -117), (140, -123.5)], -11.5, 11.5, "mag_base", c=2, rnd=True))
    g.pivot(M, 0, 162, -60)

    if var != "v2":
        low = prism([(0, -10), (206, -10), (206, -40), (196, -58), (128, -58), (124, -44), (20, -44), (0, -30)], -13, 13, "lower", c=2.5)
        g.add(B, boolean(low, [well]))
        g.add(B, prism([(22, -42), (60, -42), (60, -52), (55, -64), (47, -130), (43, -136), (8, -136), (4, -130), (14, -80), (18, -56)],
                       -13, 13, "grip", c=5, rnd=True))
        g.add(B, both(prism([(48, -68), (41, -124), (12, -124), (20, -68)], 12.4, 14.1, "grip_tex", c0=0, c1=0.9)))
        g.add(B, prism(guard, -6.5, 6.5, "lower", c=1.5, rnd=True))
        g.add(B, pin(40, -22, 13.7, 3.0), pin(200, -24, 13.7, 3.0))
        g.add(B, prism([(30, -30), (52, -29), (53.5, -27), (52, -25), (30, -24)], 12.6, 15.4, "small", c0=0, c1=0.9))
        g.add(B, prism(rect(56, 58.6, -28.2, -25.8), 12.6, 13.5, "accent"))

    if var == "v1":
        hsec = [(8, 27), (16, 19), (16, -10), (9, -18), (-9, -18), (-16, -10), (-16, 19), (-8, 27)]
        hg = loft_c(hsec, 214, 520, 2, "handguard")
        cuts = [loft([(208, inset(hsec, 3)), (526, inset(hsec, 3))], "cavity")]
        for uc in range(246, 500, 42):
            s = prism(stadium(uc, 5, 30, 7), 10, 30, "handguard")
            d = prism(stadium(uc + 21, -14, 24, 5), 4, 30, "handguard")
            cuts += [s, s.mirror_x(), d, d.mirror_x()]
        g.add(B, boolean(hg, cuts))
        hoop_sights(g, 32.8, drop=5.8)
        g.add(B, lathe("u", 0, cv, [(212, 12), (240, 12), (246, 10), (BL - 56, 9)], 18, "barrel"))
        bk = lathe("u", 0, cv, [(BL - 58, 9), (BL - 56, 12.5), (BL - 2, 12.5), (BL, 11), (BL, 5), (BL - 34, 5), (BL - 34, 0)], 18, "muzzle",
                   mats=["muzzle"] * 4 + ["cavity"] * 2)
        g.add(B, boolean(bk, brake_ports(BL - 46, 3, cv, 4, pitch=13, width=8)))
        g.add(B, prism(rect(-22, -6, -30, 22, c=3), -13, 13, "small", c=2))
        g.add(B, loft_c([(6, 20), (10, 16), (10, 4), (6, 0), (-6, 0), (-10, 4), (-10, 16), (-6, 20)], -290, -20, 1.5, "lower"))
        g.add(B, prism(strip([(-288, -78), (-70, -20), (-14, -20)], 14), -6.5, 6.5, "lower", c=2.5))
        g.add(B, prism(rect(-306, -284, -96, 26, c=4), -11, 11, "lower", c=3))
        g.add(B, prism([(-306, 28), (-316, 26), (-320, 20), (-320, -92), (-316, -98), (-306, -98)], -13, 13, "butt", c=4, rnd=True))
        for u in (-124, -216):
            g.add(B, prism(rect(u, u + 8, 16, 32), -3, 3, "steel", c=0.8))
        g.add(B, prism([(-90, 28), (-90, 38), (-98, 44), (-234, 44), (-242, 38), (-242, 28)], -13, 13, "cheek", c=5, rnd=True))
        g.add(B, lathe("x", -166, 10, [(9, 5), (13, 5), (13.6, 4.4), (13.6, 0)], 12, "knob"))
        hand = (330, -20)
    elif var == "v2":
        st = prism([(-330, -104), (-330, 14), (-322, 22), (-120, 22), (-50, 8), (-8, -8), (450, -8), (450, -24), (438, -34), (206, -38),
                    (196, -58), (128, -58), (124, -46), (64, -46), (58, -60), (50, -124), (46, -130), (10, -130), (6, -124), (14, -64),
                    (-24, -44), (-150, -66), (-290, -110), (-322, -110)], -15, 15, "stock", c=5, rnd=True)
        g.add(B, boolean(st, [well]))
        g.add(B, prism(guard, -6.5, 6.5, "small", c=1.5, rnd=True))
        g.add(B, both(prism([(48, -68), (42, -120), (14, -120), (20, -68)], 14.2, 16, "grip_tex", c0=0, c1=0.9)))
        g.add(B, both(prism(rect(240, 420, -30, -14, c=4), 14.2, 16, "grip_tex", c0=0, c1=0.8)))
        g.add(B, prism([(-330, 18), (-339, 16), (-342, 10), (-342, -100), (-339, -108), (-330, -108)], -14, 14, "butt", c=4, rnd=True))
        for u in (-150, -236):
            g.add(B, prism(rect(u, u + 8, 18, 32), -3, 3, "steel", c=0.8))
        g.add(B, prism([(-116, 28), (-116, 38), (-124, 44), (-250, 44), (-258, 38), (-258, 28)], -12, 12, "cheek", c=5, rnd=True))
        g.add(B, lathe("u", 0, cv, [(212, 13), (236, 13), (244, 11), (BL - 40, 8.5)], 18, "barrel"))
        bk = lathe("u", 0, cv, [(BL - 42, 8.5), (BL - 40, 10.5), (BL - 1, 10.5), (BL, 9.5), (BL, 4.6), (BL - 26, 4.6), (BL - 26, 0)], 18, "muzzle",
                   mats=["muzzle"] * 4 + ["cavity"] * 2)
        g.add(B, boolean(bk, brake_ports(BL - 32, 2, cv, 3.2, pitch=12, width=7)))
        g.add(B, band(cv, 486, 502, 9, 12.5, 18, "small"))
        g.add(B, prism(rect(487, 501, 14, 32.6, c=1.5), -5, 5, "small", c=1))
        hoop_sights(g, 32.8, drop=14)
        hand = (330, -34)
    else:
        holes = []
        for uc in range(240, 460, 26):
            for ang in (0, 60, -60):
                h = prism(stadium(uc + (13 if ang else 0), cv, 16, 6), 10, 30, "cavity").rot_u(ang, cv)
                holes += [h, h.mirror_x()]
            if uc < 440:
                holes.append(prism(stadium(uc, cv, 16, 6), 10, 30, "cavity").rot_u(90, cv))
        g.add(B, boolean(tube(cv, [(212, 18.5), (214, 20.5), (476, 20.5), (478, 18.5)], [(212, 17.5), (478, 17.5)], 20, "handguard"), holes))
        # The tube is lower than the receiver's rail, so it covers less of the target; the front sight has its tower.
        hoop_sights(g, 32.8, drop=6.8)
        g.add(B, lathe("u", 0, cv, [(212, 13), (BL - 70, 11.5)], 18, "barrel"))
        bk = lathe("u", 0, cv, [(BL - 74, 11.5), (BL - 70, 14.5), (BL - 2, 14.5), (BL, 13), (BL, 5), (BL - 50, 5), (BL - 50, 0)], 18, "muzzle",
                   mats=["muzzle"] * 4 + ["cavity"] * 2)
        g.add(B, boolean(bk, brake_ports(BL - 60, 4, cv, 4, pitch=13, width=8)))
        g.add(B, lathe("u", 0, 8, [(-262, 13), (-6, 13)], 16, "small"))
        g.add(B, band(8, -22, -8, 12.5, 16.5, 16, "knob"))
        g.add(B, prism(rect(-264, -250, -92, 28, c=4), -11, 11, "lower", c=3))
        g.add(B, prism([(-252, -4), (-252, -88), (-236, -88), (-186, -4)], -6, 6, "lower", c=2))
        g.add(B, prism([(-264, 30), (-274, 28), (-278, 22), (-278, -88), (-274, -94), (-264, -94)], -13, 13, "butt", c=4, rnd=True))
        g.add(B, loft_c([(9, 38), (15, 32), (15, 2), (-15, 2), (-15, 32), (-9, 38)], -210, -80, 3, "cheek"))
        hand = (330, -18)

    g.socket("socket_optic", 0, 100, 32.9)
    g.socket("socket_muzzle", 0, BL, cv)
    g.socket("socket_mag", 0, 162, -60)
    g.socket("socket_hand_l", 0, hand[0], hand[1])
    g.socket("socket_eject", -16, 140, 8)
    return g


def build_pike(o):
    var = o.get("variant", "v1")
    BL = {"v1": 700, "v2": 680, "v3": 650}[var]
    g = Gun("gt_wpn_pike", "rifle", (33, -88))
    g.fp_eye = (95, -270, 92)
    B, M, PB = "body", "part_mag", "part_bolt"

    rec = lathe("u", 0, 0, [(-6, 14), (-4, 16), (204, 16), (210, 13)], 20, "upper")
    g.add(B, boolean(rec, [prism(rect(104, 170, -4, 12, c=2.5), -30, 0, "inside"), raceway(0, 9.5, -10, 181),
                           prism(rect(-12, 16, -5, 5, c=2), -30, -6, "inside"),              # the handle's way out to the rear
                           prism(rect(26, 94, -3.5, 3.5, c=2), -30, -14.8, "upper"),
                           prism(rect(132, 182, -30, 0), -7.5, 7.5, "inside")]))
    g.add(B, prism(rect(6, 200, 11, 18.4, c=1), -8, 8, "upper", c=1))
    g.add(B, rail(6, 200, 18, "rail"))
    # Straight-pull bolt: the handle sticks straight out to the right and rides in a track.
    g.add(PB, bolt_body(0, -10, 170.5, 9.5))
    chamber(g, 0, 171, 10, 5.4)
    g.add("part_round", cartridge(0, 169.4, 0, 48, 4.9))
    g.child("part_round", PB, 0, 169.4, 0, hidden=True)
    g.add(PB, lathe("u", 0, 0, [(-30, 0), (-30, 7), (-27, 9.8), (-11, 10.4), (-9, 9.5)], 16, "small"))
    g.add(PB, lathe("u", 0, 0, [(-31.2, 0), (-31.2, 2.6), (-29.5, 2.6)], 10, "accent"))
    g.add(PB, lathe("x", 10, 0, [(-8, 4.2), (-40, 3.4)], 10, "steel"))
    g.add(PB, lathe("x", 10, 0, [(-38, 3.4), (-41, 8), (-50, 9), (-56, 6.5), (-58, 0)], 12, "knob"))
    g.pivot(PB, 0, 0, 0)
    well = prism(rect(128, 186, -92, 2), -11, 11, "inside")
    mag_feed(g, prism([(130, -20), (184, -20), (186, -70), (134, -74)], -10.4, 10.4, "mag", c=1.5), 130, 184, -20, 10.4, 4.9, 48, "mag")
    g.add(M, prism([(131.5, -71.5), (188, -67.5), (189, -75), (133, -80)], -12, 12, "mag_base", c=2, rnd=True))
    g.pivot(M, 0, 157, -48)
    g.add("part_trigger", prism(strip([(86, -36), (83, -46), (83.5, -52), (87, -57)], 4.6), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 86, -34)
    guard = strip([(121, -40), (119, -56), (112, -62), (74, -62), (64, -56), (57, -54)], 4.6)
    g.add(B, prism(rect(-6, 8, -2, 5, c=1.5), 12, 17.5, "knob", c0=0, c1=1))
    g.add(B, prism(rect(12, 15, 0.2, 2.6), 14.6, 15.6, "accent"))

    if var == "v1":
        st = prism([(-330, -100), (-330, 6), (-322, 14), (-140, 14), (-60, 4), (-10, -4), (460, -4), (460, -16), (448, -26), (200, -30),
                    (190, -44), (124, -44), (120, -36), (64, -36), (56, -60), (46, -120), (10, -120), (14, -64), (-20, -44),
                    (-150, -66), (-290, -106), (-322, -106)], -16, 16, "stock", c=5, rnd=True)
        g.add(B, boolean(st, [well, prism([(-34, -14), (-104, -6), (-150, -34), (-64, -44)], -30, 30, "stock")]))
        g.add(B, prism(guard, -6, 6, "small", c=1.5, rnd=True))
        g.add(B, both(prism([(50, -62), (44, -112), (14, -112), (18, -66)], 15.2, 17, "grip_tex", c0=0, c1=0.9)))
        g.add(B, both(prism(rect(240, 430, -22, -9, c=3), 15.2, 17, "grip_tex", c0=0, c1=0.8)))
        g.add(B, prism([(-330, 10), (-339, 8), (-342, 2), (-342, -98), (-339, -106), (-330, -106)], -14.5, 14.5, "butt", c=4, rnd=True))
        g.add(B, lathe("u", 0, 0, [(204, 13), (230, 13), (238, 11), (BL - 40, 8)], 18, "barrel"))
        bk = lathe("u", 0, 0, [(BL - 42, 8), (BL - 40, 10.5), (BL - 1, 10.5), (BL, 9.5), (BL, 4.4), (BL - 26, 4.4), (BL - 26, 0)], 18, "muzzle",
                   mats=["muzzle"] * 4 + ["cavity"] * 2)
        g.add(B, boolean(bk, brake_ports(BL - 32, 2, 0, 3.2, pitch=12, width=7)))
    elif var == "v2":
        low = prism([(-8, -6), (214, -6), (220, -14), (430, -14), (430, -24), (424, -28), (192, -30), (190, -44), (124, -44), (120, -36),
                     (20, -36), (-8, -24)], -13, 13, "lower", c=2.5)
        g.add(B, boolean(low, [well] + [prism(stadium(uc, -21, 26, 6), -30, 30, "lower") for uc in range(250, 420, 40)]))
        g.add(B, prism([(22, -36), (60, -36), (60, -46), (55, -58), (47, -124), (43, -130), (8, -130), (4, -124), (14, -74), (18, -50)],
                       -13, 13, "grip", c=5, rnd=True))
        g.add(B, both(prism([(48, -62), (41, -118), (12, -118), (20, -62)], 12.4, 14.1, "grip_tex", c0=0, c1=0.9)))
        g.add(B, prism(guard, -6, 6, "lower", c=1.5, rnd=True))
        g.add(B, prism(rect(-22, -6, -26, 14, c=3), -13, 13, "small", c=2))
        g.add(B, lathe("u", 0, 6, [(-300, 6), (-20, 6)], 12, "small"))
        g.add(B, prism(strip([(-296, -80), (-60, -18), (-14, -18)], 9), -4.5, 4.5, "small", c=2))
        g.add(B, prism(rect(-312, -294, -96, 20, c=4), -10, 10, "lower", c=3))
        g.add(B, prism([(-312, 22), (-322, 20), (-326, 14), (-326, -92), (-322, -98), (-312, -98)], -12.5, 12.5, "butt", c=4, rnd=True))
        g.add(B, loft_c([(8, 24), (13, 19), (13, 4), (-13, 4), (-13, 19), (-8, 24)], -220, -90, 3, "cheek"))
        g.add(B, lathe("u", 0, 0, [(204, 13), (226, 13), (232, 10.5), (BL - 50, 9.5)], 18, "barrel"))
        sec = [(12, 7), (12, -7), (7, -11.5), (-7, -11.5), (-12, -7), (-12, 7), (-7, 11.5), (7, 11.5)]
        bk = loft_c(sec, BL - 52, BL, 1.5, "muzzle")
        g.add(B, boolean(bk, [lathe("u", 0, 0, [(BL - 36, 4.8), (BL + 4, 4.8)], 14, "cavity")] + brake_ports(BL - 42, 3, 0, 5.5, pitch=13, width=8)))
    else:
        st = prism([(-330, -104), (-330, 16), (-322, 24), (-200, 24), (-120, 22), (-90, 10), (-40, 2), (-10, -4), (380, -4), (392, -10),
                    (392, -22), (380, -30), (200, -30), (190, -48), (124, -48), (120, -36), (64, -36), (58, -56), (52, -110),
                    (46, -124), (8, -124), (4, -116), (14, -60), (-30, -40), (-160, -64), (-300, -110), (-322, -110)], -16, 16, "stock", c=5, rnd=True)
        # The bolt comes back over the stock: a trough under it, open to the right for the handle.
        g.add(B, boolean(st, [well, raceway(0, 9.9, -4, 181), lathe("u", 0, 0, [(-96, 11.2), (-4, 11.2)], 18, "inside"), prism(rect(-96, -4, 0, 30), -11.2, 11.2, "inside"),
                              prism(rect(-58, 17, -5.5, 30, c=2), -30, -6, "inside")]))
        g.add(B, prism(guard, -6, 6, "small", c=1.5, rnd=True))
        g.add(B, both(prism([(50, -62), (46, -112), (12, -112), (18, -66)], 15.2, 17, "grip_tex", c0=0, c1=0.9)))
        g.add(B, both(prism(rect(230, 366, -24, -10, c=3), 15.2, 17, "grip_tex", c0=0, c1=0.8)))
        g.add(B, both(prism(rect(-300, -150, -10, 16, c=5), 15.4, 17.4, "cheek", c0=0, c1=1.4)))
        g.add(B, prism([(-330, 20), (-339, 18), (-342, 12), (-342, -102), (-339, -110), (-330, -110)], -14.5, 14.5, "butt", c=4, rnd=True))
        g.add(B, lathe("u", 0, 0, [(204, 14), (224, 14), (230, 13), (BL - 44, 11.5)], 18, "barrel"))
        bk = lathe("u", 0, 0, [(BL - 48, 11.5), (BL - 44, 15), (BL - 2, 15), (BL, 13.5), (BL, 5), (BL - 30, 5), (BL - 30, 0)], 18, "muzzle",
                   mats=["muzzle"] * 4 + ["cavity"] * 2)
        holes = []
        for k in range(3):
            for a in (0, 60, 120):
                holes.append(prism(ngon(BL - 34 + k * 11, 0, 3.2), -30, 30, "cavity").rot_u(a, 0))
        g.add(B, boolean(bk, holes))

    ladder_sights(g, 23.8)
    g.socket("socket_optic", 0, 110, 23.9)
    g.socket("socket_muzzle", 0, BL, 0)
    g.socket("socket_mag", 0, 157, -48)
    g.socket("socket_hand_l", 0, 300, -26)
    g.socket("socket_eject", -16, 136, 4)
    return g


def build_grinder(o):
    var = o.get("variant", "v1")
    BL = {"v1": 730, "v2": 740, "v3": 620}[var]
    g = Gun("gt_wpn_grinder", "rifle", (28, -94))
    g.fp_eye = (110, -280, 128)
    B, M, PB, PC = "body", "part_mag", "part_bolt", "part_cover"

    # v2 is the heavy one: taller, wider receiver and a deeper top cover.
    T, D, W, C = (10, 12, 24, 4) if var == "v2" else (0, 0, 20, 0)
    CT = 43 + T + C                                             # cover top = rail base
    rc = prism([(-20, -30 - D), (-20, 24 + T), (-14, 30 + T), (260, 30 + T), (268, 22 + T), (268, -22 - D), (250, -34 - D),
                (40, -34 - D), (20, -30 - D)], -W, W, "upper", c=3)
    pk = prism(rect(-8, 64, -24 - D, -6, c=4), W - 1, W + 10, "upper")
    FT = 14 + T                                                 # feed tray
    cuts = [prism(rect(110, 170, -22, -6, c=2.5), -W - 10, 0, "inside"), prism(rect(92, 172, 12 + T, 27 + T, c=2), W - 12, W + 10, "inside"),
            prism(rect(60, 212, 0, 6, c=2), -W - 10, -W + 8, "inside"), pk, pk.mirror_x(),
            raceway(-12, 8.5, 40, 182), prism(rect(44, 200, FT, 40 + T, c=2), -W + 7, W - 7, "inside")]     # what the cover hides
    if D:
        pk2 = prism(rect(90, 240, -38, 2, c=4), W - 1, W + 10, "upper")
        cuts += [pk2.mirror_x(), prism(rect(184, 250, 10, 32, c=4), W - 1, W + 10, "upper")]
    g.add(B, boolean(rc, cuts))
    g.add(B, pin(4, 8, W + 0.7, 3.2), pin(240, -20 - D, W + 0.7, 3.2), pin(240, 12 + T, W + 0.7, 3.2))
    g.add(B, prism(rect(92, 172, 8.5 + T, 12 + T, c=1), W - 1, W + 13, "small", c0=0, c1=1))      # feed tray lip (left)
    cover = prism([(20, 29 + T), (20, CT - 5), (28, CT), (196, CT), (204, CT - 7), (204, 29 + T)], -W + 1, W - 1, "small", c=2.5)
    g.add(PC, boolean(cover, [prism(rect(36, 192, 20 + T, CT - 5.5, c=2), -W + 6, W - 6, "inside")]))
    # Under the cover: the feed arm on its pin, two spring pawls that push the belt, and a rib on each side.
    g.add(PC, prism([(52, 34 + T), (184, 34 + T), (184, 37 + T), (120, 38.5 + T), (52, 38.5 + T)], -3.2, 3.2, "steel", c=0.7))
    g.add(PC, lathe("v", 0, 178, [(33 + T, 0), (33 + T, 5), (39 + T, 5), (39 + T, 0)], 12, "small"))
    for x in (-11.5, 7.5):
        g.add(PC, prism([(112, 35.5 + T), (150, 35.5 + T), (150, 40 + T), (112, 40 + T)], x, x + 4, "steel", c=0.7))
        g.add(PC, prism([(116, 32.6 + T), (122, 32.6 + T), (124, 36 + T), (114, 36 + T)], x, x + 4, "small", c=0.6))
        g.add(PC, prism([(140, 32.6 + T), (146, 32.6 + T), (148, 36 + T), (138, 36 + T)], x, x + 4, "small", c=0.6))
    # The tray the belt lies on, with the slot the bolt takes the rounds from, and the cover's hinge.
    tray = prism(rect(88, 176, FT - 2, FT + 1.2, c=0.8), -W + 6.5, W - 6.5, "small", c=0.5)
    g.add(B, boolean(tray, [prism(rect(94, 170, FT - 6, FT + 6, c=2), -4.4, 4.4, "inside")]))
    for u in (62, 186):
        g.add(B, prism(rect(u, u + 6, FT - 1, 28 + T, c=1), -W + 6.5, W - 6.5, "small", c=0.8))
    g.add(B, lathe("x", 207.5, 30 + T, [(-W + 6, 0), (-W + 6, 3), (-W + 6.6, 3.6), (W - 6.6, 3.6), (W - 6, 3), (W - 6, 0)], 12, "small"))
    g.add(PC, rail(30, 192, CT, "rail"))
    g.add(PC, prism(rect(13, 22, 30 + T, 37 + T, c=1.5), -8, 8, "knob", c=1))
    if C:
        g.add(PC, both(prism(rect(40, 184, 34 + T, CT - 4, c=2), W - 1.4, W + 0.6, "knob", c0=0, c1=1)))
    g.pivot(PC, 0, 204, 30 + T)
    g.add(B, prism(rect(-16, 11, 29 + T, CT + 5.6, c=2), -6, 6, "upper", c=1.5))                # rear sight tower
    g.add(PB, prism(rect(196, 207, -3, 9, c=1.5), -W - 11, -W + 1, "knob", c0=1.2, c1=0))
    g.add(PB, prism(rect(140, 207, 0.6, 5.4, c=0.8), -W + 1, -W + 7, "steel", c=0.5))
    g.add(PB, bolt_body(-12, 108, 171.5, 8.5))
    chamber(g, -12, 172, 9, 5)
    g.pivot(PB, 0, 200, 3)

    g.add(B, prism(shift([(8, -28), (57, -28), (54, -70), (42, -128), (39, -133), (4, -133), (1, -127), (13, -66)], 0, -D),
                   -13.5, 13.5, "grip", c=4, rnd=True))
    g.add(B, both(prism(shift([(47, -74), (38, -122), (8, -122), (17, -74)], 0, -D), 12.7, 14.6, "grip_tex", c0=0, c1=1)))
    g.add(B, prism(strip(shift([(111, -34), (108, -62), (100, -70), (68, -70), (58, -64), (53, -62)], 0, -D), 4.6), -6, 6, "small", c=1.5, rnd=True))
    g.add("part_trigger", prism(strip(shift([(84, -34), (80.5, -48), (81, -56), (85, -61.5)], 0, -D), 4.8), -3.4, 3.4, "trigger", c=1.1))
    g.pivot("part_trigger", 0, 84, -32 - D)
    g.add(B, lathe("x", 40, -14, [(W - 1.4, 5), (W + 2, 5), (W + 2.6, 4.4), (W + 2.6, 0)], 12, "small"),
          prism(rect(50, 52.6, -15.2, -12.8), W - 0.4, W + 0.6, "accent"))

    # Short belt from the container up the left side into the feed tray.
    if D:
        belt = [(W + 13 + 1.5 * math.sin(math.pi * i / 7) - 8 * (i / 7) ** 3, -30 - D + i * (47 + T + D) / 7) for i in range(8)]
    else:
        belt = [(33, -30), (34, -17), (33, -4), (30, 8), (25, 17)]
    # The belt hangs on the container, its end in the tray hangs on the belt: an empty gun shows neither.
    BE, TE = "part_belt", "part_belt_end"

    def linked(part, x, v):
        g.add(part, cartridge(x, 106, v, 52, 4.6, segs=8))
        g.add(part, lathe("u", x, v, [(118, 4.4), (118, 5.2), (128, 5.2), (128, 4.4)], 8, "small"))

    for (x, v), (nx, nv) in zip(belt, belt[1:] + [(18.4, FT + 5.8)]):
        linked(BE, x, v)
        g.add(BE, loft([(120, [(x + a, v + b) for a, b in strip([(0, 0), (nx - x, nv - v)], 2)]),
                        (126, [(x + a, v + b) for a, b in strip([(0, 0), (nx - x, nv - v)], 2)])], "small"))
    g.child(BE, M, *(lambda p: (p[0], 140, p[1]))(belt[0]))
    for x in (18.4, 8, -2.4):
        linked(TE, x, FT + 5.8)
    g.add(TE, prism(rect(120, 126, FT + 4.8, FT + 6.8), -2.4, 18.4, "small"))
    g.child(TE, BE, belt[-1][0], 140, belt[-1][1])
    g.pivot(M, 0, 140, -36 - D)
    cr = 3 if D else 0
    g.add(B, lathe("u", 0, 0, [(262, 19 + cr), (264, 21 + cr), (286, 21 + cr), (288, 19 + cr)], 20, "small"))   # barrel collar

    def hider(r):
        g.add(B, lathe("u", 0, 0, [(BL - 62, r), (BL - 60, 11.5), (BL - 44, 11.5), (BL, r + 4), (BL, 9.5), (BL - 36, 6.5), (BL - 36, 0)], 18, "muzzle",
                       mats=["muzzle"] * 4 + ["cavity"] * 2))

    def folded_bipod(u0, u1, v):
        g.add(B, prism(rect(u0 - 12, u0 + 6, v - 8, v + 8, c=2), -17, 17, "small", c=2))
        for x in (-12, 12):
            g.add(B, lathe("u", x, v, [(u0, 4.5), (u1, 4.5)], 10, "small"))
            g.add(B, lathe("u", x, v, [(u1, 4.5), (u1 + 2, 6.5), (u1 + 18, 6.5), (u1 + 20, 4.5)], 10, "butt"))

    if var == "v1":
        g.add(B, lathe("u", 0, 0, [(268, 18.5), (300, 18.5), (306, 16), (BL - 60, 14.5)], 20, "barrel"))
        hider(14.5)
        g.add(B, lathe("u", 0, -24, [(268, 6.5), (520, 6.5)], 12, "small"))
        g.add(B, prism(rect(512, 530, -30, 16, c=3), -9, 9, "small", c=2))
        g.add(B, prism(rect(514, 528, 10, CT + 5.6, c=1.5), -4.5, 4.5, "small", c=1))
        uf = 521
        g.add(B, prism([(272, -14), (440, -14), (436, -42), (278, -42)], -16, 16, "handstop", c=4, rnd=True))
        g.add(B, both(prism(rect(290, 424, -36, -20, c=3), 15.2, 17, "grip_tex", c0=0, c1=0.8)))
        g.add(B, prism(strip([(292, 16), (298, 38), (380, 38), (392, 26)], 7), -4.5, 4.5, "small", c=1.5))
        g.add(B, lathe("u", 0, 38, [(310, 6), (312, 7.5), (370, 7.5), (372, 6)], 12, "handstop"))
        folded_bipod(540, 690, -34)
        st = prism([(-20, 24), (-250, 20), (-266, 12), (-270, -70), (-256, -74), (-244, -40), (-80, -12), (-20, -22)], -9, 9, "stock", c=3, rnd=True)
        g.add(B, boolean(st, [prism([(-80, 12), (-236, 10), (-240, -26), (-80, 2)], -12, 12, "stock")]))
        g.add(B, prism([(-268, 18), (-278, 16), (-282, -70), (-270, -76)], -12, 12, "butt", c=3, rnd=True))
        g.add(M, prism(rect(96, 184, -126, -36, c=5), -12, 34, "mag", c=4, rnd=True))
        g.add(M, prism(rect(94, 186, -44, -33, c=2), -14, 36, "mag_base", c=2))
        for k in range(4):
            g.add(M, prism(rect(108 + k * 20, 114 + k * 20, -118, -52, c=2), 33.4, 35.2, "mag", c0=0, c1=1))
        hand = (350, -42)
    elif var == "v2":
        g.add(B, lathe("u", 0, 0, [(268, 18), (BL - 60, 16)], 20, "barrel"))
        hider(16)
        ssec = [(12, 30), (30, 12), (30, -12), (12, -30), (-12, -30), (-30, -12), (-30, 12), (-12, 30)]
        sh = loft_c(ssec, 270, 610, 2, "handguard")
        cuts = [loft([(264, inset(ssec, 3.5)), (616, inset(ssec, 3.5))], "cavity")]
        for uc in range(300, 590, 40):
            s = prism(stadium(uc, 0, 28, 9), 14, 40, "handguard")
            d1 = prism(stadium(uc + 20, 0, 24, 8), 14, 40, "handguard").rot_u(45, 0)
            d2 = prism(stadium(uc + 20, 0, 24, 8), 14, 40, "handguard").rot_u(-45, 0)
            cuts += [s, s.mirror_x(), d1, d1.mirror_x(), d2, d2.mirror_x()]
        g.add(B, boolean(sh, cuts))
        g.add(B, prism(rect(581, 595, 28, CT + 5.6, c=1.5), -3.2, 3.2, "small", c=1))
        uf = 588
        g.add(B, prism(rect(560, 582, -40, -28, c=2), -15, 15, "small", c=2))
        for a in (22, -22):
            g.add(B, prism(rect(566, 576, -246, -30, c=2), -4.5, 4.5, "small", c=1.5).rot_u(a, -30))
            g.add(B, prism(rect(562, 580, -256, -244, c=3), -7.5, 7.5, "butt", c=2).rot_u(a, -30))
        g.add(B, prism([(-20, 34), (-240, 30), (-256, 22), (-260, -84), (-246, -90), (-200, -76), (-90, -40), (-20, -40)], -13, 13, "stock", c=4, rnd=True))
        g.add(B, both(prism([(-190, 14), (-240, 14), (-244, -68), (-190, -50)], 12.2, 13.9, "grip_tex", c0=0, c1=0.8)))
        g.add(B, prism([(-258, 28), (-268, 26), (-272, -84), (-260, -91)], -15, 15, "butt", c=3, rnd=True))
        g.add(M, lathe("x", 140, -98, [(-18, 0), (-18, 48), (-14, 52), (36, 52), (40, 48), (40, 0)], 28, "mag"))
        g.add(M, lathe("x", 140, -98, [(39, 15), (42.5, 15), (43.5, 13), (43.5, 0)], 16, "mag_base"))
        lid = prism(rect(108, 172, -58, -45, c=2), -16, 38, "mag_base", c=2)
        g.add(M, boolean(lid, [prism(rect(112, 168, -53, -40, c=1), 22, 34.5, "inside")]))      # where the belt comes out
        hand = (420, -32)
        g.fp_eye = (115, -290, 145)
    else:
        g.add(B, lathe("u", 0, 0, [(268, 17), (BL - 60, 15)], 20, "barrel"))
        hider(15)
        for u in range(292, 420, 14):
            g.add(B, band(0, u, u + 5, 15, 21, 20, "barrel"))
        g.add(B, prism([(272, -12), (430, -12), (430, -34), (278, -34)], -17, 17, "handstop", c=4, rnd=True))
        g.add(B, prism([(330, -32), (362, -32), (359, -92), (355, -98), (337, -98), (333, -92)], -10, 10, "grip", c=4, rnd=True))
        g.add(B, both(prism(rect(338, 355, -88, -44, c=3), 9.4, 10.9, "grip_tex", c0=0, c1=0.7)))
        g.add(B, band(0, 438, 456, 15, 19, 20, "small"))
        g.add(B, prism(rect(440, 454, 12, CT + 5.6, c=1.5), -4.5, 4.5, "small", c=1))
        uf = 447
        folded_bipod(466, 580, -26)
        g.add(B, prism(rect(-30, -18, -26, 26, c=4), -18, 18, "small", c=3))
        for x in (-12, 12):
            g.add(B, lathe("u", x, 10, [(-292, 4.5), (-18, 4.5)], 10, "small"))
        g.add(B, prism([(-292, 30), (-302, 28), (-306, 22), (-306, -70), (-302, -76), (-292, -76)], -17, 17, "butt", c=4, rnd=True))
        g.add(M, prism(rect(98, 182, -122, -36, c=14), -14, 32, "stock", c=8, rnd=True))
        g.add(M, prism(rect(96, 184, -44, -33, c=2), -16, 34, "mag_base", c=2))
        g.add(M, prism([(100, -40), (180, -40), (180, -62), (140, -74), (100, -62)], 31.6, 33.6, "mag_base", c0=0, c1=1))
        hand = (346, -66)
    arch_sights(g, CT + 5.8, uf)

    g.socket("socket_optic", 0, 110, CT + 5.9)
    g.socket("socket_muzzle", 0, BL, 0)
    g.socket("socket_mag", 0, 140, -36 - D)
    g.socket("socket_hand_l", 0, hand[0], hand[1])
    g.socket("socket_eject", -W, 140, -14)
    return g


# ---------------------------------------------------------------- optics
# The sights the game ships, drawn for one picture: the look past the eyepiece while aiming, so the finished edge
# faces the shooter. u 0 is the middle of the mount's underside, the optical axis is `cv` above it, `gu` is where the
# glass sits. The game draws the picture, the dot, the ring and the lines on `sight_glass` itself (scene/runtime/sight-glass.ts).

def arch(w, b, t, c, n=10):
    """Window outline with a flat foot and round upper corners, from the axis."""
    pts = [(-w, b), (w, b)]
    pts += [(w - c + c * math.cos(a), t - c + c * math.sin(a)) for a in (math.pi / 2 * i / n for i in range(n + 1))]
    pts += [(-w + c + c * math.cos(a), t - c + c * math.sin(a)) for a in (math.pi / 2 * (1 + i / n) for i in range(n + 1))]
    return pts


def clipped(w, b, t, c):
    """Window outline with cut corners, small ones at the foot."""
    h = c * 0.5
    return [(-w + h, b), (w - h, b), (w, b + h), (w, t - c), (w - c, t), (-w + c, t), (-w, t - c), (-w, b + h)]


def circle_run(r, n=64):
    return [(r * math.cos(2 * math.pi * (k + 0.5) / n), r * math.sin(2 * math.pi * (k + 0.5) / n)) for k in range(n)]


def rounded_run(w, c, n=64):
    """A square of half width w with corner radius c, on the same rays as circle_run."""
    out = []
    for x, y in circle_run(1.0, n):
        ax, ay = abs(x), abs(y)
        k = w - c
        t = w / max(ax, ay)
        if min(ax, ay) * t > k:                                    # the ray leaves through a corner
            d = (ax + ay) * k
            t = d + math.sqrt(max(d * d - 2 * k * k + c * c, 0.0))
        out.append((x * t, y * t))
    return out


def collar(cv, outer, inner, u0, u1, c_out=0.5, c_in=0.25, mat="eyepiece", edge="edge"):
    """A frame between two outlines with the same number of points. The bevels towards the eye are their own bright metal."""
    n = len(outer)
    s = Solid()

    def mix(i, d_out, d_in):
        (xo, vo), (xi, vi) = outer[i], inner[i]
        length = max(math.hypot(xo - xi, vo - vi), 1e-6)
        ex, ev = (xi - xo) / length, (vi - vo) / length
        return (xo + ex * d_out, vo + ev * d_out) if d_in is None else (xi - ex * d_in, vi - ev * d_in)

    runs = [(u1, 0, None), (u0 + c_out, 0, None), (u0, c_out, None), (u0, None, c_in), (u0 + c_in, None, 0), (u1, None, 0)]
    mats = [mat, edge, mat, edge, mat, mat]
    rings = [[P(x, u, cv + v) for x, v in (mix(i, a, b) for i in range(n))] for u, a, b in runs]
    for j, m in enumerate(mats):
        a, b = rings[j], rings[(j + 1) % len(rings)]
        for i in range(n):
            k = (i + 1) % n
            s.face([a[i], a[k], b[k], b[i]], m)
    return s.finish()


def revolve(cv, prof, segs, mat, edges=()):
    """Skin of a (u, r) profile about the optical axis, open where nobody can look; `edges` lists the bright bevels."""
    mats = ["edge" if i in edges else mat for i in range(len(prof))]
    return lathe("u", 0, cv, prof, segs, mat, mats=mats, caps=False)


def rail_foot(g, cv, u, r, half=7.0, post=5.5, stem="mount"):
    """A clamp on the rail with a post up to the tube and a slim band round it."""
    g.add("body", band(cv, u - half + 1, u + half - 1, r - 0.6, r + 1.6, 24, "mount"))
    g.add("body", prism(rect(u - half + 1, u + half - 1, 5.5, cv - r + 0.5), -post, post, stem, c=1))
    g.add("body", prism(rect(u - half, u + half, 0, 6.4, c=1.2), -11, 11, "mount", c=1.2))
    g.add("body", lathe("x", u, 3.2, [(10.5, 2.6), (13, 2.6), (13.5, 2.1), (13.5, 0)], 6, "steel"))


def cap(g, cv, u, r, h, base, where, mat="knob"):
    """Low adjustment cap on the tube: on top or on the right."""
    prof = [(base - 1.5, r), (base + h - 0.7, r), (base + h, r - 0.7), (base + h, 0)]
    if where == "top":
        g.add("body", lathe("v", 0, u, [(cv + t, rr) for t, rr in prof], 16, mat))
    else:
        g.add("body", lathe("x", u, cv, [(-t, rr) for t, rr in prof], 16, mat))


def optic(name, cv, gu, eye, outline, clear):
    g = Gun(name, "optic", (0, 0))
    g.glass = ([(x, cv + v) for x, v in outline], gu, clear)
    g.sockets["sight_eye"] = P(0, gu - eye, cv)
    return g


def build_dot(o):
    """Open sight for one dot: a thin arched frame with nothing above or beside it, on a low body."""
    cv = 19.5
    glass = arch(13.2, -9.6, 9.8, 8.5)
    g = optic("gt_opt_dot", cv, 0.6, 92, glass, True)
    B = "body"
    g.add(B, collar(cv, arch(14.3, -10.8, 10.6, 9.0), glass, 0, 4, 0.3, 0.15))
    # The body under the window: a slope with a cut nose, then the low mount.
    sec_ = [(-14.4, 8.4), (14.4, 8.4), (13.2, 6.2), (10.6, 5.2), (-10.6, 5.2), (-13.2, 6.2)]
    g.add(B, loft_c([(-x, v) for x, v in sec_], 0.4, 24, 0.5, "body"))
    g.add(B, prism([(4, 8), (23.4, 8), (22.4, 9.2), (14, 10.8), (5, 10.8), (4, 10.4)], -9.5, 9.5, "eyepiece", c=0.6))
    g.add(B, prism(rect(6, 12, 10.2, 11.4, c=0.5), -2.4, 2.4, "cavity", c=0.4))
    g.add(B, prism(rect(1.5, 26, 0, 5.6, c=1.0), -10.4, 10.4, "mount", c=1.0))
    g.add(B, prism(rect(6, 20, 0.4, 4.4, c=1.0), 10.2, 12.8, "mount", c0=0, c1=0.8))
    g.add(B, lathe("x", 13, 2.4, [(12.4, 2.1), (14, 2.1), (14.4, 1.7), (14.4, 0)], 6, "steel"))
    for u in (8.2, 14.6):
        g.add(B, prism(rect(u, u + 3.6, 6.0, 7.8, c=0.4), 13.4, 14.6, "rubber", c0=0, c1=0.3))
    return g


def build_holo(o):
    """Holo sight: a wider window with cut corners, wings beside it and a longer body."""
    cv = 21.0
    glass = clipped(14.2, -9.6, 11, 4)
    g = optic("gt_opt_holo", cv, 0.6, 92, glass, True)
    B = "body"
    g.add(B, collar(cv, clipped(15.4, -11.2, 12, 4.6), glass, 0, 2.6, 0.3, 0.15))
    for s in (-1, 1):
        x0, x1 = sorted((s * 14.35, s * 15.4))
        g.add(B, prism([(2.4, cv - 11), (20, cv - 11), (20, cv - 3), (11, cv + 6), (2.4, cv + 6)], x0, x1, "body", c=0.3))
    g.add(B, prism(rect(2.4, 15, cv + 11.15, cv + 12.0, c=0.3), -10.6, 10.6, "body", c=0.3))
    low = [(15.4, 10.6), (15.4, 7.8), (12, 5.6), (-12, 5.6), (-15.4, 7.8), (-15.4, 10.6)]
    g.add(B, loft_c(low, 0.4, 34, 0.6, "body"))
    g.add(B, prism([(16, 10), (33.4, 10), (32, 12.4), (18, 14.6), (16, 14.6)], -11, 11, "eyepiece", c=0.8))
    g.add(B, prism(rect(15.4, 16.4, 11.4, 13.8, c=0.4), -4, 4, "cavity", c=0.3))
    g.add(B, prism(rect(1.5, 33, 0, 6.2, c=1.1), -10.6, 10.6, "mount", c=1.1))
    g.add(B, prism(rect(9, 25, 0.5, 4.8, c=1.1), 10.4, 13, "mount", c0=0, c1=0.8))
    g.add(B, lathe("x", 17, 2.7, [(12.6, 2.4), (14.4, 2.4), (14.9, 1.9), (14.9, 0)], 6, "steel"))
    for u in (22, 27.4):
        g.add(B, prism(rect(u, u + 3.8, 7.6, 9.8, c=0.4), 14.6, 15.9, "rubber", c0=0, c1=0.3))
    return g


def build_2x(o):
    """2x prism sight: a squared rubber eyecup round a round glass, a short boxy housing."""
    cv, z = 26.0, -88.0
    g = optic("gt_opt_2x", cv, z, 68, circle_run(15.5), False)
    B = "body"
    g.add(B, collar(cv, rounded_run(17, 11), circle_run(15.5), z - 1, z + 7, 0.6, 0.3))
    g.add(B, revolve(cv, [(z + 6, 16.4), (z + 13, 16.4), (z + 14, 15.6)], 40, "knob"))
    house = [(x, cv + v) for x, v in rounded_run(16.2, 7, 32)]
    g.add(B, loft([(z + 13, [(x * 0.92, cv + (v - cv) * 0.92) for x, v in house]), (z + 15, house), (z + 56, house),
                   (z + 62, [(x * 1.03, cv + (v - cv) * 1.03) for x, v in house])], "body"))
    front = rounded_run(16.9, 8)
    g.add(B, collar(cv, front, circle_run(14.4), z + 74.5, z + 61, 0.8, 0.4))
    g.add(B, prism([(z + 17, 0), (z + 63, 0), (z + 63, 4.6), (z + 58, 7), (z + 54, 10.6), (z + 24, 10.6), (z + 20, 7), (z + 17, 4.6)], -11, 11, "mount", c=1.2))
    for u in (z + 28, z + 52):
        g.add(B, lathe("x", u, 3.2, [(10.5, 2.6), (13, 2.6), (13.5, 2.1), (13.5, 0)], 6, "steel"))
    cap(g, cv, z + 34, 6.2, 3.4, 16.0, "top")
    cap(g, cv, z + 34, 6.2, 3.4, 16.0, "right")
    g.lenses = [(14.6, z + 66, cv)]
    return g


def build_3x(o):
    """3x: a slim round eyepiece with one fine step, a plain tube and a short bell, on two feet."""
    cv, z = 28.0, -106.0
    g = optic("gt_opt_3x", cv, z, 66, circle_run(17.6), False)
    B = "body"
    g.add(B, collar(cv, circle_run(18.9), circle_run(17.6), z - 1, z + 4, 0.35, 0.3))
    g.add(B, revolve(cv, [(z + 3, 18.4), (z + 3, 19.2), (z + 3.35, 19.55), (z + 8, 19.55), (z + 12, 16.4)], 56, "body", edges=(1,)))
    g.add(B, revolve(cv, [(z + 11, 16.5), (z + 146, 16.5), (z + 152, 20.4), (z + 184, 21), (z + 186, 20.2), (z + 186, 18.4), (z + 180, 18.4)], 36, "body"))
    g.add(B, revolve(cv, [(z + 16, 16.3), (z + 16, 17.9), (z + 23, 17.9), (z + 23, 16.3)], 40, "knob"))
    g.add(B, prism(rect(z + 60, z + 90, cv - 15, cv + 15.6, c=4), -17.4, 17.4, "body", c=4))
    cap(g, cv, z + 75, 8, 4.4, 16.6, "top")
    cap(g, cv, z + 75, 8, 4.4, 17.0, "right")
    for u in (z + 39, z + 109):
        rail_foot(g, cv, u, 16.5)
    g.lenses = [(18.6, z + 181, cv)]
    return g


def build_8x(o):
    """4x to 8x: a ribbed zoom ring with a small lever at the eye, a long tube and a big bell."""
    cv, z = 31.0, -116.0
    g = optic("gt_opt_8x", cv, z, 64, circle_run(19.2), False)
    B, LEVER = "body", "part_lever"
    g.add(B, collar(cv, circle_run(20.8), circle_run(19.2), z - 1, z + 3, 0.4, 0.3))
    # The ring turns with the lever in the hand, so the ribs belong to the lever.
    g.add(LEVER, revolve(cv, [(z + 2.6, 20.2), (z + 2.6, 20.9), (z + 13, 20.9), (z + 13.6, 20.3), (z + 13.6, 19)], 40, "eyepiece"))
    for i in range(20):
        a = math.radians(18 * i + 9)
        ca, sa = math.cos(a), math.sin(a)
        rib = [(r * ca - t * sa, cv + r * sa + t * ca) for r, t in ((20.5, -1.6), (22.0, -1.1), (22.0, 1.1), (20.5, 1.6))]
        g.add(LEVER, loft([(z + 3, rib), (z + 12, rib)], "eyepiece"))
    fin = [(-2.4, 20.4), (2.4, 20.4), (1.7, 28.4), (-1.7, 28.4)]
    g.add(LEVER, loft_c([(x, cv + y) for x, y in fin], z + 2.2, z + 9, 0.5, "eyepiece"))
    g.add(LEVER, prism(rect(z + 1.9, z + 9.2, cv + 27.6, cv + 28.9, c=0.3), -1.5, 1.5, "accent", c=0.2))
    g.pivot(LEVER, 0, z, cv)
    g.add(B, revolve(cv, [(z + 13, 19.6), (z + 18, 19.6), (z + 24, 17.5), (z + 208, 17.5), (z + 222, 26.2), (z + 286, 27), (z + 290, 26),
                          (z + 290, 24.4), (z + 282, 24.4)], 30, "body"))
    g.add(B, loft_c([(x, cv + v) for x, v in rounded_run(18.8, 8, 24)], z + 92, z + 124, 2, "body"))
    for where, r, h in (("top", 9.5, 7), ("right", 9.5, 7)):
        cap(g, cv, z + 108, r, h, 18.4, where)
    for u in (z + 55, z + 155):
        rail_foot(g, cv, u, 17.5)
    g.lenses = [(24.6, z + 283, cv)]
    return g


BUILDERS.update({"dot": build_dot, "holo": build_holo, "2x": build_2x, "3x": build_3x, "8x": build_8x})


# The owner's picks, baked for the game: (gun, variant or None for the round-1 style-a model, source label).
FINAL = [
    ("dot", None, "sights"), ("holo", None, "sights"), ("2x", None, "sights"), ("3x", None, "sights"), ("8x", None, "sights"),
    ("forge", None, "r1/a"), ("wren", None, "r1/a"), ("anvil", "v2", "r2/v2"), ("viper", "v1", "r2/v1"),
    ("kestrel", "v2", "r2/v2"), ("hornet", "v2", "r3/v2"), ("lancer", "v1", "r3/v1"), ("hush", "v1", "r3/v1"),
    ("breach", "v1", "r3/v1"), ("arc", "v3", "r4/v3"), ("tally", "v3", "r4/v3"), ("pike", "v3", "r4/v3"),
    ("grinder", "v2", "r4/v2"),
]
FINAL_RENDERS = {"breach", "grinder"}

BUILDERS.update({"arc": build_arc, "tally": build_tally, "pike": build_pike, "grinder": build_grinder})
ROUND4 = ["arc", "tally", "pike", "grinder"]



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


# Parts that stay where they are during the bake: they never leave the place where the gun shades them.
BAKED_IN_PLACE = {"body", "part_trigger", "part_hammer", "part_sight_rear", "part_sight_front", "part_sight_rear_leaf", "part_lever"}
APART_M = 0.6
AMMO_TEXELS = 2.0


def bake_offsets(g):
    """Where each part stands during the bake. A part that comes out of the gun is baked by itself, so it is not dirty
    and dark where it sat inside, and neither is the well, barrel or cylinder it uncovers."""
    apart = [name for name in g.parts if name not in BAKED_IN_PLACE]
    return {name: Vector((APART_M * (apart.index(name) + 1), 0, 0)) if name in apart else Vector() for name in g.parts}


def assemble(g, src_mats):
    """One joined, triangulated, unwrapped mesh for baking; faces carry their part index."""
    part_names = list(g.parts)
    offsets = bake_offsets(g)
    bm = bmesh.new()
    layer = bm.faces.layers.int.new("gt_part")
    for idx, name in enumerate(part_names):
        me = bpy.data.meshes.new("tmp")
        g.parts[name].bm.to_mesh(me)
        before = len(bm.faces)
        me.transform(Matrix.Translation(offsets[name]))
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
    bpy.ops.object.mode_set(mode="OBJECT")
    # Ammunition is small and looked at from close: twice the texture, or its rims take the colour of their neighbours.
    ids, uvs = me.attributes["gt_part"].data, me.uv_layers.active.data
    for f in me.polygons:
        if part_names[ids[f.index].value].startswith(("part_round", "part_case", "part_mag_rounds", "part_belt", "part_loader_rounds")):
            for i in f.loop_indices:
                uvs[i].uv *= AMMO_TEXELS
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.select_all(action="SELECT")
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
    offsets = bake_offsets(g)
    for idx, name in enumerate(part_names):
        bm = bmesh.new()
        bm.from_mesh(baked.data)
        layer = bm.faces.layers.int["gt_part"]
        bmesh.ops.delete(bm, geom=[f for f in bm.faces if f[layer] != idx], context="FACES")
        bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
        bm.faces.layers.int.remove(bm.faces.layers.int["gt_part"])
        pivot = g.pivots.get(name, Vector((0, 0, 0)))
        bmesh.ops.translate(bm, verts=bm.verts, vec=-pivot - offsets[name])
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
    at = {obj.name: obj for obj in objs}
    for name, (source, place) in g.copies.items():
        obj = bpy.data.objects.new(name, at[source].data)
        bpy.context.scene.collection.objects.link(obj)
        obj.parent = root
        obj.location = place
        at[name] = obj
        objs.append(obj)
    return objs


def hang_parts(g, meshes, root):
    """The hinges, and every part under the one it moves with."""
    at = {obj.name: (obj, obj.location.copy()) for obj in meshes}
    for name, (place, _) in g.hinges.items():
        empty = bpy.data.objects.new(name, None)
        empty.empty_display_type = "ARROWS"
        empty.empty_display_size = 0.02
        empty.location = place
        empty.parent = root
        bpy.context.scene.collection.objects.link(empty)
        at[name] = (empty, place)
    for name, parent in g.parents.items():
        obj, place = at[name]
        obj.parent = at[parent][0]
        obj.location = place - at[parent][1]
    for name in g.hidden:
        obj = at[name][0]
        obj.scale = (HIDDEN_SCALE,) * 3
        obj[ew.HIDDEN_PROPERTY] = True


def _flat_object(name, polys_3d, mat, root):
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("UVMap")
    for pts in polys_3d:
        vs = [bm.verts.new(p) for p in pts]
        for tri in tessellate_polygon([pts]):
            f = bm.faces.new([vs[i] for i in tri])
            for loop in f.loops:
                loop[uv].uv = (0.5, 0.5)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    obj = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = root
    return obj


def make_glass(g, root, name):
    """The glass at the eye as `sight_glass`, whose outline is exactly the opening, and a scope's front lens as `lens`."""
    outline, u, clear = g.glass

    def glass(suffix, alpha):
        mat = bpy.data.materials.new(f"{name}_{suffix}")
        mat.use_nodes = True
        bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
        bsdf.inputs["Base Color"].default_value = (0.012, 0.022, 0.032, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.08
        mat.use_backface_culling = alpha == 1.0
        if alpha < 1.0:
            bsdf.inputs["Alpha"].default_value = alpha
            try:
                mat.surface_render_method = "BLENDED"
            except AttributeError:
                mat.blend_method = "BLEND"
        return mat

    pts = [P(x, u, v) for x, v in outline]
    if (pts[1] - pts[0]).cross(pts[2] - pts[1]).y < 0:            # the eye is on the +Y side
        pts.reverse()
    objs = [_flat_object("sight_glass", [pts], glass("glass", 0.1 if clear else 1.0), root)]
    if g.lenses:
        discs = [[P(-r * math.cos(2 * math.pi * k / 40), at, cv + r * math.sin(2 * math.pi * k / 40)) for k in range(40)]
                 for r, at, cv in g.lenses]
        objs.append(_flat_object("lens", discs, glass("lens", 1.0), root))
    return objs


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


def render_stills(g, meshes, tag, folder, only=None):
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
    if g.fp_eye:
        eye = P(*g.fp_eye)
        views.append(("fp", "PERSP", eye, eye + Vector((0.0, -1.0, -0.03)), 24))
    elif g.kind == "rifle":
        eye = Vector((0.10, 0.26, 0.20))
        views.append(("fp", "PERSP", eye, eye + Vector((0.0, -1.0, -0.03)), 24))
    elif g.kind == "pistol":
        eye = Vector((0.085, 0.20, 0.13))
        views.append(("fp", "PERSP", eye, eye + Vector((0.0, -1.0, -0.03)), 24))
    else:
        eye = g.sockets["sight_eye"]
        views.append(("fp", "PERSP", eye, eye + Vector((0, -1, 0)), 40))
    if "sight_eye_iron" in g.sockets:
        # A guess of the game's distance (iron-sights.ts has the real ones), enough for a still.
        eye = g.sockets["sight_eye_iron"] + Vector((0, 0.32 if g.kind == "pistol" else 0.08, 0))
        views.append(("sight", "PERSP", eye, eye + Vector((0, -1, 0)), 40))
    paths = []
    for name, kind, loc, target, param in views:
        if only and name not in only:
            continue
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

def build_one(gun, style, opts, variant=None, final=False):
    reset_scene()
    roles, sopts = style_defs(style)
    sopts = dict(sopts, variant=variant or "v1")
    src_mats = [make_src_material(f"src_{r}", roles.get(r, roles["small"])) for r in ROLES]
    g = BUILDERS[gun](sopts)
    name = g.name
    r2 = variant is not None
    tag = f"final_{gun}" if final else f"{gun}_{variant}" if r2 else f"{style}_{gun}"
    tris_by_part = {p: s.tris() for p, s in g.parts.items()}
    baked, part_names = assemble(g, src_mats)
    size = opts["size"] if g.kind != "optic" else min(opts["size"], 1024)
    folder = os.path.join(opts["blend"], "textures", tag if (r2 or final) else style)
    bake_textures(baked, name, size, opts["samples"], opts["cpu"], folder)

    root = bpy.data.objects.new(name, None)
    root.empty_display_size = 0.05
    bpy.context.scene.collection.objects.link(root)
    meshes = split_parts(baked, part_names, g, root)
    hang_parts(g, meshes, root)
    if g.glass:
        meshes.extend(make_glass(g, root, name))
    for sname, pos in g.sockets.items():
        e = bpy.data.objects.new(sname, None)
        e.empty_display_type = "ARROWS"
        e.empty_display_size = 0.02
        e.location = pos
        e.parent = root
        bpy.context.scene.collection.objects.link(e)
    bpy.context.view_layer.update()

    os.makedirs(opts["blend"], exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(opts["blend"], f"{tag}_{name}.blend"), compress=True)
    if final:
        out_dir = opts["out"]
    elif r2:
        out_dir = os.path.join(opts["out"], "optics" if g.kind == "optic" else gun, variant)
    else:
        out_dir = os.path.join(opts["out"], style)
    ok = ew.process(root, {"out": out_dir, "force": False, "roots": None})
    gt.log(TAG, f"{tag}/{name}: parts {tris_by_part}; export check {'passed' if ok else 'FAILED'}")
    if final:
        if opts["render"] and gun in FINAL_RENDERS:
            for p in render_stills(g, meshes, gun, opts["renders"], only=("side", "sight")):
                gt.log(TAG, f"Rendered {p}")
        return ok
    if opts["render"]:
        for p in render_stills(g, meshes, tag, opts["renders"]):
            gt.log(TAG, f"Rendered {p}")
    return ok


def parse_args():
    argv = gt.script_args()
    opts = {"gun": None, "style": None, "variant": "all", "round": 1, "out": None,
            "renders": None, "blend": None, "size": None, "samples": 48, "render": True, "cpu": False, "final": False}
    i = 0
    while i < len(argv):
        arg = argv[i]
        if arg in ("--gun", "--style", "--variant", "--out", "--renders", "--blend"):
            opts[arg[2:]] = argv[i + 1]
            i += 1
        elif arg in ("--size", "--samples", "--round"):
            opts[arg[2:]] = int(argv[i + 1])
            i += 1
        elif arg == "--fast":
            opts["size"], opts["samples"] = 512, 6
        elif arg == "--final":
            opts["final"] = True
        elif arg == "--no-render":
            opts["render"] = False
        elif arg == "--cpu":
            opts["cpu"] = True
        else:
            raise SystemExit(f"[{TAG}] Unknown option {arg!r}")
        i += 1
    opts["size"] = opts["size"] or (1024 if opts["final"] else 2048)
    if opts["final"]:
        base = os.path.join(REPO, "review", "assets")
        opts["gun"] = None if opts["gun"] in (None, "all") else opts["gun"].split(",")
        opts["style"], opts["variant"] = ["a"], None
        opts["out"] = opts["out"] or os.path.join(base, "models", "final")
        opts["renders"] = opts["renders"] or os.path.join(base, "renders", "final")
        opts["blend"] = opts["blend"] or "D:/claude/greytrace-assets/blender/review/final"
        return opts
    rn = opts["round"]
    r2 = rn in (2, 3, 4)
    default_guns = {2: ROUND2, 3: ROUND3, 4: ROUND4}.get(rn, ["forge", "wren"])
    opts["gun"] = default_guns if opts["gun"] in (None, "all") else opts["gun"].split(",")
    opts["style"] = (["a"] if r2 else ["a", "b", "c"]) if opts["style"] in (None, "all") else opts["style"].split(",")
    opts["variant"] = None if opts["variant"] == "all" else opts["variant"].split(",")
    base = os.path.join(REPO, "review", "assets")
    opts["out"] = opts["out"] or (os.path.join(base, "models", f"r{rn}") if r2 else os.path.join(base, "models"))
    if not opts["renders"]:
        opts["renders"] = os.path.join(base, "renders", f"r{rn}") if r2 else os.path.join(os.path.dirname(os.path.abspath(opts["out"])), "renders")
    opts["blend"] = opts["blend"] or (f"D:/claude/greytrace-assets/blender/review/r{rn}" if r2 else "D:/claude/greytrace-assets/blender/review")
    return opts


def write_variants(out, rn):
    """variants.json per gun."""
    for gun in {2: ROUND2, 3: ROUND3, 4: ROUND4}[rn]:
        os.makedirs(os.path.join(out, gun), exist_ok=True)
        with open(os.path.join(out, gun, "variants.json"), "w", encoding="utf-8") as f:
            json.dump([{"id": i, "name": n, "description": d} for i, n, d in VARIANTS[gun]], f, indent=2)


def write_manifest(out):
    """manifest.json for the final bake: one entry per GLB present in the folder."""
    entries = []
    for gun, variant, source in FINAL:
        name = f"gt_opt_{gun}" if gun in ew.OPTICS else f"gt_wpn_{gun}"
        glb, rpt = os.path.join(out, f"{name}.glb"), os.path.join(out, f"{name}.report.json")
        if not (os.path.exists(glb) and os.path.exists(rpt)):
            continue
        with open(rpt, encoding="utf-8") as f:
            info = json.load(f)
        entries.append({"file": f"{name}.glb", "source": source, "tris": info["tris"], "bytes": os.path.getsize(glb),
                        "lengthM": info["length_m"]})
    with open(os.path.join(out, "manifest.json"), "w", encoding="utf-8") as f:
        json.dump(entries, f, indent=2)


def main():
    opts = parse_args()
    os.makedirs(opts["out"], exist_ok=True)
    failed = []
    if opts["final"]:
        for gun, variant, source in FINAL:
            if opts["gun"] and gun not in opts["gun"]:
                continue
            if not build_one(gun, "a", opts, variant, final=True):
                failed.append(gun)
        write_manifest(opts["out"])
        if failed:
            gt.log(TAG, f"Export check failed for: {', '.join(failed)}")
            sys.exit(1)
        gt.log(TAG, "Done.")
        return
    for gun in opts["gun"]:
        if gun not in BUILDERS:
            raise SystemExit(f"[{TAG}] Unknown gun {gun!r}; expected one of {', '.join(BUILDERS)}.")
    if opts["round"] in (2, 3, 4):
        write_variants(opts["out"], opts["round"])
        for gun in opts["gun"]:
            for variant in [v for v, _, _ in VARIANTS[gun] if not opts["variant"] or v in opts["variant"]]:
                if not build_one(gun, opts["style"][0], opts, variant):
                    failed.append(f"{gun}/{variant}")
    else:
        styles = []
        for s in ("a", "b", "c"):
            _, so = style_defs(s)
            styles.append({"id": s, "name": so["name"], "description": so["description"]})
        with open(os.path.join(opts["out"], "styles.json"), "w", encoding="utf-8") as f:
            json.dump(styles, f, indent=2)
        for style in opts["style"]:
            for gun in opts["gun"]:
                if not build_one(gun, style, opts):
                    failed.append(f"{style}/{gun}")
    if failed:
        gt.log(TAG, f"Export check failed for: {', '.join(failed)}")
        sys.exit(1)
    gt.log(TAG, "Done.")


if __name__ == "__main__":
    main()
