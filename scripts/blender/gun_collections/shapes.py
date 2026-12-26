"""What every gun of a collection is made from: the normal gun without the pieces that get a new shape, and long plates.

Authoring space as in make_review_guns.py: millimetres, x sideways (+x is the gun's left side), u forward, v up.
"""

import make_review_guns as rg
from make_review_guns import MI, ROLES, Gun, P, Solid, boolean, rect  # noqa: F401

NEW_ROLES = ["plank", "plank_low", "plank_edge", "gunmetal", "liner", "core", "deck", "light", "glow", "plank_dull"]
for role in NEW_ROLES:
    if role not in MI:
        ROLES.append(role)
        MI[role] = len(ROLES) - 1
ROLE_OF = {i: r for r, i in MI.items()}


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def ease(u, u0, u1, a, b):
    """From a at u0 to b at u1, softly."""
    return a + (b - a) * smooth((u - u0) / (u1 - u0))


def bounds(solid):
    """The role most of a piece is made of, and its box in millimetres: (x0, x1, u0, u1, v0, v1)."""
    area = {}
    for f in solid.bm.faces:
        area[f.material_index] = area.get(f.material_index, 0) + f.calc_area()
    points = [v.co for v in solid.bm.verts]
    xs = [p.x * 1000 for p in points]
    us = [-p.y * 1000 + rg.ORIGIN[0] for p in points]
    vs = [p.z * 1000 + rg.ORIGIN[1] for p in points]
    return ROLE_OF[max(area, key=area.get)], (min(xs), max(xs), min(us), max(us), min(vs), max(vs))


def normal_gun(gun, change):
    """The normal gun, piece by piece: `change(part, role, box, solid)` gives the piece to keep, another one, or None."""
    plain = Gun.add

    def add(self, part, *solids):
        kept = []
        for s in solids:
            for piece in (s if isinstance(s, (list, tuple)) else [s]):
                piece = change(part, *bounds(piece), piece)
                if piece is not None:
                    kept.append(piece)
        plain(self, part, *kept)

    Gun.add = add
    try:
        return rg.BUILDERS[gun](dict(rg.style_defs("a")[1], variant=dict((g, v) for g, v, _ in rg.FINAL).get(gun) or "a"))
    finally:
        Gun.add = plain


def skin(rings, mats, cap0="core", cap1=None):
    """Skins rings of (x, u, v); mats has one role per side of the ring, None for a side nobody sees."""
    s = Solid()
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(n):
            j = (i + 1) % n
            if mats[i]:
                s.face([P(*a[i]), P(*a[j]), P(*b[j]), P(*b[i])], mats[i])
    s.cap([P(*q) for q in rings[0]], cap0)
    s.cap([P(*q) for q in rings[-1]], cap1 or cap0)
    return s.finish()


def raked(stations, section, rake):
    """Rings along u. rake: how far the rear and the front end lean, in mm of u for each mm down from the top edge."""
    rings, last = [], len(stations) - 1
    for i, st in enumerate(stations):
        k = rake[0] if i == 0 else rake[1] if i == last else 0.0
        points = section(*st[1:])
        top = max(v for _, v in points)
        rings.append([(x, st[0] + k * (top - v), v) for x, v in points])
    return rings


def plank(stations, t=2.8, lip=1.1, low=0.36, rake=(0.0, 0.0), mat="plank", edge="plank_edge", foot=0.7, ends=("plank_edge", "plank_edge"), back=True):
    """One long plate on the left side. stations: (u, x of the top edge, v of it, x of the foot, v of it).
    The top edge stands proud and is machined bright. The face goes straight down, then turns in under a hard crease to the
    foot (`low`: the share of the height below the crease), so every plate has a light and a dark half. back: whether it has
    a back, which only a plate that opens needs."""
    def section(xt, vt, xb, vb):
        return [(xt - t, vt), (xt - lip, vt), (xt, vt - lip), (xt - 0.1, vt * low + vb * (1 - low)), (xb, vb + foot), (xb - foot, vb), (xb - t, vb)]
    return skin(raked(stations, section, rake), [edge, edge, mat, mat + "_low", "liner", "liner", "core" if back else None], *ends)


def liner(stations, t=1.6, out=1.5, back=2.4, rake=(0.0, 0.0), grow=(0.0, 0.0)):
    """The dark layer under a plank: it looks out `out` mm above the bright edge, so the edge has a step.
    grow: how much further it reaches at the rear and the front. Without it, it ends 0.2 mm inside the plank: two ends in one plane flicker."""
    st = [list(q) for q in stations]
    st[0][0] -= grow[0] or -0.2
    st[-1][0] += grow[1] or -0.2

    def section(xt, vt, xb, vb):
        a, b = xt - back, xb - back
        return [(a - t, vt + out), (a - 0.5, vt + out), (a, vt + out - 0.5), (b, vb + 1.0), (b - t, vb + 1.0)]
    return skin(raked(st, section, rake), ["liner"] * 4 + [None], "liner", "liner")


def beam(stations, lip=1.1, low=0.36, foot=0.8, rake=(0.0, 0.0), mat="plank", edge="plank_edge", top=None, ends=("plank_edge", "plank_edge")):
    """The same plate through the whole width of a gun, for a stock. stations: (u, half width at the top, v, half width at the foot, v)."""
    def section(w, vt, wb, vb):
        half = [(w - lip, vt), (w, vt - lip), (w - 0.1, vt * low + vb * (1 - low)), (wb, vb + foot), (wb - foot, vb)]
        return half + [(-x, v) for x, v in reversed(half)]
    side = [edge, mat, mat if mat == "liner" else mat + "_low", "liner"]
    return skin(raked(stations, section, rake), [*side, "liner", *reversed(side), top or mat], *ends)


def channel(stations, line=1.5, wall=1.6):
    """The lit line and the soft light on the wall behind it. stations: (u, x, v of the line's foot). Only what is seen: no closed body."""
    s = Solid()
    rings = [[(x - 0.8, u, v), (x, u, v), (x, u, v + line), (x - 1.3, u, v + line), (x - 1.3, u, v + line + wall)] for u, x, v in stations]
    for a, b in zip(rings, rings[1:]):
        for i, mat in enumerate(("light", "light", "light", "glow")):
            s.face([P(*a[i]), P(*a[i + 1]), P(*b[i + 1]), P(*b[i])], mat)
    return s.finish()


def backlight(stations, low=9.0, high=8.0, line=1.6):
    """A lit wall behind plates that open: bright in the middle, fading up and down. stations: (u, x, v of its middle)."""
    s = Solid()
    rings = [[(x - 0.3, u, v - low), (x, u, v - line / 2), (x, u, v + line / 2), (x - 0.3, u, v + high)] for u, x, v in stations]
    for a, b in zip(rings, rings[1:]):
        for i, mat in enumerate(("glow", "light", "glow")):
            s.face([P(*a[i]), P(*a[i + 1]), P(*b[i + 1]), P(*b[i])], mat)
    return s.finish()


def rivet(x, u, v, r=1.5, h=0.8, mat="plank_edge", segs=6):
    """A low cone on the left side, its foot 0.6 mm inside the plate."""
    return rg.lathe("x", u, v, [(x - 0.6, r), (x + h * 0.4, r), (x + h, 0)], segs, mat, caps=False)
