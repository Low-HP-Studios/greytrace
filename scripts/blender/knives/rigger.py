"""RIGGER: a rigger's knife of the collection Strake. Boards lapped like those of a clinker boat step down from the grip
to a cut-off tip, a shackle is the finger ring, and three slanted bars of light count the hits.

Authoring space of the guns, millimetres, the origin in the middle of the grip: x to the knife's left flat, u to the tip,
v up to the spine (the edge looks down, -v). In the game that is +X, +Z and +Y.
Everything slanted lies at one angle, RAKE: the boards' ends, the bars, the slot and the tip.

The owner chose this outline, these boards, steps, bars and colours (30 December 2026): repair, do not redesign.
"""

import math

import gun_collections.shapes  # noqa: F401  adds the collection's roles
from gun_collections import strake
from gun_collections.shapes import rivet
from make_review_guns import Gun, P, Solid, boolean, inset, lathe, loft, prism, rect

LIGHT = strake.LIGHT
RING = {"u": -58.0, "v": -12.0, "hole": 24.0, "outer": 33.6, "thick": 4.8}   # middle, hole and outside (diameters), thickness along x
PIN = (-41.0, -11.2)           # u of the shackle's pin, which stands along v, and the middle of it
HEEL = 59.0                    # where the free edge begins, in front of the collar
HANGS = {"socket_ring": "part_ring"}   # an empty that goes with a part

RAKE = 0.85                    # mm of u for each mm down
TIP, EDGE = 152.0, -15.5       # where the blade ends, and its edge
CUT = 1.45                     # the tip is cut flatter than everything else, or it is the end of a box cutter
SPINE = 5.6                    # the bare blade's spine
FLAT, GRIND, FINE = 2.6, -6.8, -14.0   # half thickness of the blade, where the grind begins, where the fine edge begins
# The boards on the blade, rear one first: where the top edge ends, its height, half the thickness, the height of the foot.
BOARDS = [(60.0, 15.2, 6.7, -5.6), (76.5, 12.0, 5.4, -5.1), (93.0, 8.8, 4.1, -4.6)]


def shell(rings, mats, front=None, caps=("core", "core")):
    """`skin` of shapes.py with its own roles for the last stretch: the bright bevel at a board's end."""
    s, n = Solid(), len(rings[0])
    for k, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(n):
            j = (i + 1) % n
            role = front[i] if front and k == len(rings) - 2 else mats[i]
            if role:
                s.face([P(*a[i]), P(*a[j]), P(*b[j]), P(*b[i])], role)
    for ring, role in ((rings[0], caps[0]), (rings[-1], caps[1])):
        if role:
            s.cap([P(*q) for q in ring], role)
    return s.finish()


def saddle(w, top, foot, grow=0.0, lip=0.9):
    """Half and other half of a board that sits over the spine: bright shoulder, light upper field, a step, a dark lower field."""
    w, top = w + grow, top + grow
    crease = top * 0.40 + foot * 0.60
    half = [(w - lip - 0.5, top), (w, top - lip), (w - 0.05, crease), (w - 0.8, crease - 0.3), (w - 1.1, foot + 0.7), (w - 1.9, foot)]
    return half + [(-x, v) for x, v in reversed(half)]


SIDE = ["plank_edge", "plank", "liner", "plank_low", "plank_edge"]
ROUND = [*SIDE, "liner", *reversed(SIDE), "plank"]


def slanted(u, section, top):
    return [(x, u + RAKE * (top - v), v) for x, v in section]


def board(u0, u1, w, top, foot, collared=False):
    """One board. Its rear end lies under the board behind it or, less slanted, in the collar. The bevel at its front end is grey: a bright one
    beside the bar of light would pass for a second bar in the sun."""
    full, small = saddle(w, top, foot), saddle(w - 0.75, top - 0.6, foot)
    rear = [(x, u0 + RAKE / 2 * (top - v), v) for x, v in full] if collared else slanted(u0, full, top)
    return shell([rear, slanted(u1 - 0.8, full, top), slanted(u1, small, top)], ROUND, ["gunmetal"] * 12, ("core", "liner"))


def band(u, wide, w, top, foot, grow, role, line=None):
    """A flat band round a board, slanted as the boards' ends and straight all the way down, so that a bar of light is one stroke.
    line: the height at which u is measured, so that a band runs along the end of a higher board."""
    w, high = w + grow, top + grow
    half = [(w - 1.4, high), (w, high - 0.9), (w, foot)]
    sec = half + [(-x, v) for x, v in reversed(half)]
    rings = [slanted(u + d, sec, line or top) for d in (0.0, wide)]
    return shell(rings, [role] * 6, None, (role, role))


def blade():
    """A flat bar with a grind on both sides and a fine edge; the spine falls to the tip in one straight cut with a bright bevel."""
    begin, blunt = TIP - CUT * (SPINE - EDGE - 1.4), 1.4                       # the cut begins here; the tip is a blunt front of 1.4 mm
    def x(v):
        if v >= GRIND:
            return FLAT
        if v >= FINE:
            return 0.62 + (FLAT - 0.62) * (v - FINE) / (GRIND - FINE)
        return 0.12 + 0.50 * (v - EDGE) / (FINE - EDGE)
    def half(u, cut):
        top = SPINE - max(0.0, u - begin) / CUT
        c = 1.7 if cut else 0.6
        c = min(c, (top - EDGE) * 0.4)
        b = top - c
        g = GRIND if b > GRIND + 0.05 else b - 0.05
        f = min(FINE, g - 0.05)
        return [(max(0.12, x(b) * (0.35 if cut else 0.8)), top), (x(b), b), (x(g), g), (x(f), f), (0.12, EDGE)]
    low = begin + CUT * (SPINE - GRIND - 1.7)                                  # here the cut's bevel reaches the grind
    stops = [(48, 0), (64, 0), (begin, 0), (begin + 1.2, 1), (begin + 4, 1), (low - 0.1, 1), (low + 0.1, 1), (low + 3, 1), (TIP, 1)]
    rings = [[(x, u, v) for x, v in half(u, c) + [(-x, v) for x, v in reversed(half(u, c))]] for u, c in stops]
    side = ["plank_edge", "liner", "gunmetal", "plank_edge"]
    return shell(rings, [*side, "plank_edge", *reversed(side), "gunmetal"], None, ("core", "plank_edge"))


def slot(grow=0.0):
    """The shackle slot: a long hole through the blade, its ends at the common angle, its sharp corners taken off."""
    low, high, a, b, c = -5.0, 2.4, 104.5, 121.0, 1.3
    lean = lambda v: RAKE * (high - v)
    p = [(a + lean(low) + c, low), (b + lean(low) - 2.2 * c, low), (b + lean(low + c) - 0.4, low + c), (b + lean(high - c), high - c), (b - c, high), (a + 2.2 * c, high), (a + lean(high - c) + 0.4, high - c), (a + lean(low + c), low + c)]
    return inset(p, -grow)


def wire(path, r, role, segs=8):
    """A round bar along a path of (u, v)."""
    rings = []
    for i, (u, v) in enumerate(path):
        (au, av), (bu, bv) = path[max(i - 1, 0)], path[min(i + 1, len(path) - 1)]
        size = math.hypot(bu - au, bv - av)
        nu, nv = -(bv - av) / size, (bu - au) / size
        rings.append([(r * math.cos(t), u + nu * r * math.sin(t), v + nv * r * math.sin(t)) for t in (2 * math.pi * (k + 0.5) / segs for k in range(segs))])
    return shell(rings, [role] * segs, None, (role, role))


def shackle():
    """A bow shackle for a ring: bow, two eyes, the pin with its flat head. The grip's barrel turns on the pin."""
    cu, cv, r, pin = RING["u"], RING["v"], 14.4, PIN[0]
    round_ = [(cu + r * math.cos(math.radians(a)), cv + r * math.sin(math.radians(a))) for a in range(62, 299, 9)]
    out = [wire([(pin, 1.0), (pin - 5.0, 1.0), *round_, (pin - 5.0, -23.4), (pin, -23.4)], 2.4, "gunmetal", 12)]
    for v in (1.0, -23.4):
        out.append(lathe("v", 0, pin, [(v - 2.4, 4.0), (v - 1.8, 4.6), (v + 1.8, 4.6), (v + 2.4, 4.0)], 16, "gunmetal"))
    out.append(lathe("v", 0, pin, [(-26.6, 2.0), (-26.2, 2.5), (-25, 2.5), (3, 2.5), (4.2, 2.5), (4.2, 3.6), (5.0, 3.6)], 12, "plank_edge"))
    tab = prism([(pin - 3.4, 4.6), (pin + 3.4, 4.6), (pin + 3.9, 7.4), (pin + 2.4, 9.6), (pin - 2.4, 9.6), (pin - 3.9, 7.4)], -1.1, 1.1, "plank_edge", c=0.4)
    out.append(boolean(tab, [lathe("x", pin, 7.2, [(-3, 1.2), (3, 1.2)], 10, "core")]))
    return out


def grip(g):
    """Bone sides over a dark core, three small boards let into each flat, a collar in front and the shackle's barrel behind."""
    sec = lambda w, low, high, c=3.2: rect(-w, w, low, high, c)
    keys = [(-36.5, 4.8, -18.6, -1.6, 2.0), (-32, 5.8, -17.0, 4.0, 2.4), (-27, 6.9, -14.6, 8.4, 3.0), (-20, 7.7, -12.6, 10.4, 3.2), (-6, 7.8, -11.7, 11.0, 3.2), (10, 7.8, -11.7, 11.2, 3.2), (28, 7.7, -12.8, 11.5, 3.2), (37, 7.3, -14.4, 11.9, 3.0), (43, 7.0, -15.4, 12.0, 2.8), (50, 6.1, -15.0, 11.0, 2.4)]
    g.add("body", loft([(u, sec(w, low, high, c)) for u, w, low, high, c in keys], "frame"))
    # rubber let into the back and the belly, where palm and fingers lie, and a pin through the rear
    strip = lambda pts, w: loft([(u, rect(-w * k, w * k, v - 1.2, v + 0.45, 0.3)) for u, v, k in pts], "grip_tex")
    g.add("body", strip([(-19, 10.55, 0.6), (-15, 10.7, 1), (10, 11.2, 1), (31, 11.65, 1), (35, 11.8, 0.6)], 3.4))
    g.add("body", strip([(-17, -12.1, 0.6), (-13, -11.65, 1), (10, -11.05, 1), (24, -11.85, 1), (28, -12.3, 0.6)], 3.4))
    g.add("body", lathe("x", -29.5, -5.5, [(-7.2, 0), (-7.2, 1.7), (-6.8, 2.1), (6.8, 2.1), (7.2, 1.7), (7.2, 0)], 14, "plank_edge"))
    g.add("body", lathe("v", 0, PIN[0], [(-20.6, 3.8), (-19.8, 4.6), (-2.6, 4.6), (-1.8, 3.8)], 16, "gunmetal"), prism(rect(-41, -34, -18, -3.6), -3.6, 3.6, "gunmetal", c=0.8))
    # the collar leans half as much as the boards; below it is a stop for the first finger, on top three notches for the thumb
    lean = lambda p: [(u - RAKE / 2 * v, v) for u, v in p]
    collar = prism(lean([(42.5, -17.5), (44.5, -20.5), (49.5, -20.5), (51.5, -18), (52.5, -12), (52.5, 13.6), (50, 16.6), (44, 16.6), (41.5, 13.6), (41.5, -12)]), -7.7, 7.7, "deck", c=1.2)
    notches = [prism(lean(rect(u, u + 1.1, 15.8, 20)), -9, 9, "core") for u in (44.6, 46.9, 49.2)]
    g.add("body", boolean(collar, notches))
    seat = prism(lean([(44.2, -8.5), (49.8, -8.5), (49.8, 10.5), (44.2, 10.5)]), 7.0, 8.0, "liner", c1=0.35)
    g.add("body", seat, seat.mirror_x())
    bed = prism([(-25.6, 8.0), (38.6, 8.0), (46, -9.0), (-17, -9.0)], 6.0, 8.05, "core", c1=0.3)
    g.add("body", bed, bed.mirror_x())
    for i, (a, b) in enumerate(((-24, -4), (-5, 16), (15, 38))):
        x = 10.1 - 0.45 * i
        def ring(u, x, d=0.0):
            t, f = 7.0 - d, -8.0 + d
            c = f + (t - f) * 0.36
            return [(q, u + RAKE * 0.5 * (t - v), v) for q, v in ((6.5, t), (x - 0.7, t), (x, t - 0.7), (x - 0.05, c), (x - 0.45, c - 0.3), (x - 0.5, f + 0.6), (x - 1.0, f), (6.5, f))]
        plate = shell([ring(a, x - 0.55), ring(b - 0.8, x), ring(b, x - 0.7, 0.4)], ["plank_edge", "plank_edge", "plank", "liner", "plank_low", "liner", "liner", None], ["plank_edge"] * 7 + [None], ("liner", "liner"))
        g.add("body", plate, plate.mirror_x())


def colours():
    """The roles of the Strake guns. The teal is theirs too, but duller: a gun shows the sun narrow plates that lean, a knife turns
    whole flat boards into it, and as smooth as on the guns they flash bright turquoise."""
    out = strake.colours()
    for role in ("plank", "plank_low"):
        out[role] = {**out[role], "rough": 0.62}
    return out


def build():
    g = Gun("knife", "pistol", (0.0, 0.0))
    g.add("body", boolean(blade(), [prism(slot(), -9, 9, "liner")]))
    rears = (42.0, 56.0, 72.0)
    for i, ((end, top, w, foot), rear) in enumerate(zip(BOARDS, rears)):
        g.add("body", board(rear, end, w, top, foot, i == 0))
        # in front of its end: a dark groove with the bar of light in it, on the next board or the bare blade
        ntop, nw, nfoot = (BOARDS[i + 1][1], BOARDS[i + 1][2], BOARDS[i + 1][3]) if i < 2 else (SPINE, FLAT + 0.55, -4.0)
        g.add("body", band(end - 0.5, 4.6, nw, ntop, nfoot, 0.12, "liner", top))
        g.add(f"skin_light_{i + 1}", band(end + 0.9, 2.0, nw, ntop, nfoot, 0.4, "light", top))
    rim = prism(slot(0.05), -2.8, 2.8, "light", c=0.2)
    g.add("skin_light_kill", boolean(rim, [prism(slot(-0.95), -9, 9, "light")]))
    grip(g)
    for u, v in ((53.5, 11.0), (62.5, 1.6)):
        r = rivet(6.6, u, v, r=1.2, h=0.5)
        g.add("body", r, r.mirror_x())
    g.add("part_ring", *shackle())
    g.pivot("part_ring", 0, *PIN)
    # Places the game asks for. The ring's middle goes with the shackle, wherever that is turned to.
    g.socket("socket_ring", 0, RING["u"], RING["v"])
    g.socket("socket_edge_heel", 0, HEEL, EDGE)
    g.socket("socket_edge_end", 0, TIP, EDGE)
    g.socket("socket_tip", 0, TIP, EDGE + 0.7)
    return g
