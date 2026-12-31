"""FANTAIL: a karambit of the collection Strake. Four lapped boards lie over the back of a claw, each on a pin of its own at its rear end, and
stand open like the tail of a bird: light shows between them. The game turns them (`FAN`): shut, as they stand at rest, and wide in a fast turn.

Authoring space of the guns, millimetres, the origin in the middle of the grip: x to the knife's left flat, u to the tip, v up to the back
(the edge looks down, -v, and is the inside of the curve). In the game that is +X, +Z and +Y.

The boards are built shut. Each is a real one: two cheeks and a roof, hollow, and wide enough for the next one to lie in it, so at every angle
from shut to wide nothing goes through anything (make_knife.py turns them through and looks). The grip has the measures of the Rigger's as far
as the fingers go.

The owner chose it as it looks open, "A Fantail, spinning" (31 December 2026): repair, do not redesign.
"""

import math

import bmesh

import gun_collections.shapes  # noqa: F401  adds the collection's roles
from gun_collections import strake
from make_review_guns import Gun, P, Solid, boolean, lathe, loft, prism, rect, screw

LIGHT = strake.LIGHT
RING = {"u": -58.0, "v": -12.0, "hole": 24.0, "outer": 34.0, "thick": 5.4}   # middle, hole and outside (diameters), thickness along x
HANGS = {"socket_ring": "part_ring"}   # an empty that goes with a part
# How far each board is turned about its pin, degrees, rear one first: at rest and in a fast turn. The same numbers are in fantail.ts.
FAN = {"part_leaf_1": (17, 32), "part_leaf_2": (25, 43), "part_leaf_3": (33, 54), "part_leaf_4": (41, 65)}


def soft(*points):
    """A smooth line through (s, value) that never swings past them."""
    def slope(j):
        if j in (0, len(points) - 1):
            a, b = (points[0], points[1]) if j == 0 else (points[-2], points[-1])
            return (b[1] - a[1]) / (b[0] - a[0])
        (s0, v0), (s1, v1), (s2, v2) = points[j - 1:j + 2]
        left, right = (v1 - v0) / (s1 - s0), (v2 - v1) / (s2 - s1)
        return 0 if left * right <= 0 else 2 * left * right / (left + right)

    def at(s):
        if s <= points[0][0]:
            return points[0][1]
        for i, ((a, x), (b, y)) in enumerate(zip(points, points[1:])):
            if s <= b:
                h, t = b - a, (s - a) / (b - a)
                return x * (2 * t**3 - 3 * t * t + 1) + slope(i) * h * (t**3 - 2 * t * t + t) + y * (3 * t * t - 2 * t**3) + slope(i + 1) * h * (t**3 - t * t)
        return points[-1][1]
    return at


def straight(*points):
    """The same with corners."""
    def at(s):
        for (a, x), (b, y) in zip(points, points[1:]):
            if s <= b:
                return x + (y - x) * max(0.0, (s - a) / (b - a))
        return points[-1][1]
    return at


class Path:
    """The line through the claw. s: mm along it, n: mm from it to the back (+) or the edge (-)."""
    STEP = 0.25

    def __init__(self, start, head, length):
        self.head, self.length, self.points = head, length, [start]
        for i in range(int(length / self.STEP) + 8):
            a = math.radians(head((i + 0.5) * self.STEP))
            u, v = self.points[-1]
            self.points.append((u + self.STEP * math.cos(a), v - self.STEP * math.sin(a)))

    def at(self, s, n=0.0):
        a = math.radians(self.head(s))
        i = max(0, min(int(s / self.STEP), len(self.points) - 2))
        f = s / self.STEP - i
        (u0, v0), (u1, v1) = self.points[i], self.points[i + 1]
        return u0 + (u1 - u0) * f + n * math.sin(a), v0 + (v1 - v0) * f + n * math.cos(a)


LENGTH = 128.0
PATH = Path((22, -0.4), soft((0, 0), (18, 5), (48, 26), (90, 57), (LENGTH, 84)), LENGTH)
# The claw by its line: back, edge, half the thickness, and how much of the height is ground.
BACK = soft((-6, 11), (10, 10.8), (46, 9.6), (86, 7.0), (114, 2.8), (LENGTH, 0.0))
EDGE = soft((-6, -11.6), (8, -11.9), (11, -12.6), (15, -16.4), (32, -15.7), (68, -12.8), (100, -7.0), (118, -2.0), (LENGTH, -0.05))
HALF = soft((-6, 5.2), (9, 3.9), (16, 3.2), (60, 2.6), (92, 1.6), (LENGTH, 0.2))
GRIND = soft((0, 0.02), (11, 0.03), (17, 0.38), (40, 0.42), (90, 0.46), (LENGTH, 0.5))

# The boards, rear one first: s of the pin, length ahead of it, half width.
WALL, SLACK = 0.85, 0.35       # a cheek, and the room between one board and the next inside it
LEAVES = [(10.0, 39.0, 7.8), (30.5, 38.5, 6.6), (50.5, 36.0, 5.4), (69.5, 33.0, 4.2)]
PIN = 3.9                      # the pins lie so far under the back
NOSE = 2.9                     # round behind the pin
ROOF = 0.8
NIB = 6.0                      # the point of the roof


def span(a, b, step):
    n = max(1, round((b - a) / step))
    return [a + (b - a) * i / n for i in range(n + 1)]


def skin(rings, mats, ends):
    """Rings of (x, u, v) with one role for each side of the ring, or for each side of each stretch. None: a side nobody sees."""
    s, n = Solid(), len(rings[0])
    for k, (a, b) in enumerate(zip(rings, rings[1:])):
        for i in range(n):
            j = (i + 1) % n
            role = mats(k, i) if callable(mats) else mats[i]
            if role:
                s.face([P(*a[i]), P(*a[j]), P(*b[j]), P(*b[i])], role)
    for ring, role in zip((rings[0], rings[-1]), ends):
        if role:
            s.cap([P(*q) for q in ring], role)
    s.finish()
    # At a point as fine as the tip Blender may take the inside for the outside.
    if s.bm.calc_volume(signed=True) < 0:
        bmesh.ops.reverse_faces(s.bm, faces=s.bm.faces)
    return s


def blade():
    """The steel: a dark flat, a thin groove, a grey ground face and a bright fine edge inside the curve; towards the tip the back is ground too."""
    stops = [0, 5, 8.5, 10.5, 12.5, 15, 18, *span(18, LENGTH - 6, 5.8)[1:], LENGTH - 3, LENGTH - 0.4]
    rings = []
    for s in stops:
        t, e, w = BACK(s), EDGE(s), HALF(s)
        h = t - e
        false_edge = max(0.0, min(1.0, (s - 100) / 12))
        c = min(0.8, h * 0.12) * (1 - false_edge) + h * 0.30 * false_edge
        f = min(1.5, h * 0.2)
        g = max(e + h * GRIND(s), e + f + 0.35)
        groove = min(0.45, h * 0.05)
        top = max(min(t - c, t - 0.02), g + groove + 0.02)
        r = [(w * (0.75 - 0.6 * false_edge), t), (w, top), (w, g + groove), (w - 0.28 * min(1, w), g), (w * 0.24 + 0.12, e + f), (0.07, e)]
        rings.append([(x, *PATH.at(s, n)) for x, n in r] + [(-x, *PATH.at(s, n)) for x, n in reversed(r)])
    side = ["plank_edge", "liner", "core", "gunmetal", "plank_edge"]
    return skin(rings, [*side, "plank_edge", *reversed(side), "gunmetal"], ("core", "plank_edge"))


def leaf(pin, long, w):
    """One board, shut: round behind its pin, straight along, cut off on a slant in front, where only the roof goes on to a point."""
    fore, end = long * 0.45, long - NIB
    # It rises over the back, so that the next board's roof has room under it, and its point lies on that.
    top = straight((0, NOSE - PIN + 0.1), (2.6, 1.25), (20, 1.9), (end, 4.3), (long, 4.6))
    foot = straight((0, -PIN - NOSE), (6.5, -9.9), (fore, -9.4), (end, 2.05))
    ridge = straight((0, -PIN - 0.3), (fore, -3.4), (end, 2.5))              # where the light face ends and the dark one begins, one clean line
    stops = [-NOSE, -NOSE * 0.86, -NOSE * 0.5, 0, 2.6, 6.5, 12, fore, fore + 4.5, fore + 9, end]
    rings = []
    for d in stops:
        s = pin + d
        if d < 0:
            half = math.sqrt(max(0.0, NOSE**2 - d * d))
            a, b = -PIN + max(half, 0.12), -PIN - max(half, 0.12)
        else:
            a, b = top(d), foot(d)
        h = a - b
        lip, low = min(0.75, h * 0.3), min(0.55, h * 0.2)
        back = BACK(s)
        step = min(0.35, h * 0.08)
        crease = min(max(ridge(d) if d > 0 else -PIN - 0.3, b + low + step + 0.02), a - lip - 0.02)
        r = [(w - WALL, a), (w - min(lip, WALL - 0.12), a), (w, a - lip), (w, crease), (w - step, crease - step), (w - 0.45, b + low), (w - WALL, b)]
        rings.append([(x, *PATH.at(s, back + n)) for x, n in r])
    cheek = skin(rings, ["plank_edge", "plank_edge", "plank", "liner", "plank_low", "plank_edge", "liner"], ("plank_edge", "plank_edge"))
    roof, inside = [], w - WALL + 0.2
    for d in [2.7, 6.5, 12, fore, fore + 4.5, fore + 9, end]:
        s, a = pin + d, top(d) - 0.14
        roof.append([(x, *PATH.at(s, BACK(s) + n)) for x, n in ((-inside, a - ROOF), (inside, a - ROOF), (inside, a), (-inside, a))])
    nib = []
    for t in (0, 0.35, 0.7, 1):
        d, x = end + NIB * t, max(0.2, w * (1 - t**1.5))
        a, thick, lip = top(d), 2.2 - 1.5 * t, min(0.6, x * 0.4)
        half = [(x - lip, a), (x, a - min(lip, thick * 0.6)), (x - 0.3 * lip, a - thick)]
        nib.append([(q, *PATH.at(pin + d, BACK(pin + d) + n)) for q, n in half + [(-q, n) for q, n in reversed(half)]])
    return [cheek, cheek.mirror_x(), skin(roof, ["liner", None, "plank", None], ("plank_edge", "liner")),
            skin(nib, ["plank_edge", "plank_edge", "liner", "plank_edge", "plank_edge", "plank"], ("liner", "plank_edge"))]


def cell(a, b, last):
    """The light under a board: a lit strip along the back and high on both flats, and its shine going out below. a, b: from where to where."""
    s = Solid()
    stops = span(a, b, 4.6)
    rings = []
    for q in stops:
        t, w = BACK(q), HALF(q)
        near_end = max(0.0, (q - (b - 9)) / 9) if last else 0.0
        deep = 1 - 0.85 * near_end
        rings.append([(x, *PATH.at(q + k, t + n)) for x, n, k in ((w * 0.62, 0.14, 0), (w + 0.16, -1.0, 0), (w + 0.2, -1.0 - 2.7 * deep, 0), (w + 0.1, -1.0 - 7.4 * deep, 0))])
    for one, two in zip(rings, rings[1:]):
        for i, role in enumerate(("light", "light", "glow")):
            s.face([P(*one[i]), P(*one[i + 1]), P(*two[i + 1]), P(*two[i])], role)
    s = s.finish()
    crown = Solid()
    for one, two in zip(rings, rings[1:]):
        crown.face([P(*one[0]), P(*two[0]), P(-two[0][0], *two[0][1:]), P(-one[0][0], *one[0][1:])], "light")
    return [s, s.mirror_x(), crown.finish()]


def bar(a, b, top=-10.7, high=1.5):
    """A bar that counts a hit: lit, in a dark bed, slanted at both ends."""
    def flat(grow, out, role):
        stops = span(a - grow, b + grow, 4.6)
        rings = []
        for i, q in enumerate(stops):
            lean = 0.8 if i == 0 else 0.8 if i == len(stops) - 1 else 0
            n1, n0 = top + grow, top - high - grow
            x = HALF(q) + out
            rings.append([(x - 0.7, *PATH.at(q + lean * high, BACK(q) + n0)), (x, *PATH.at(q + lean * high, BACK(q) + n0)), (x, *PATH.at(q, BACK(q) + n1)), (x - 0.7, *PATH.at(q, BACK(q) + n1))])
        return skin(rings, [role, role, role, None], (role, role))
    return flat(0, 0.34, "light"), flat(0.5, 0.16, "core")


def ring(g):
    """A round ring, bevelled on both sides and bright inside, and the tongue that carries it into the grip."""
    c, v, h, o, t = RING["u"], RING["v"], RING["hole"] / 2, RING["outer"] / 2, RING["thick"] / 2
    prof = [(-t, h + 0.9), (-t, o - 1.4), (-t + 1.4, o), (t - 1.4, o), (t, o - 1.4), (t, h + 0.9), (t - 0.9, h), (-t + 0.9, h), (-t, h + 0.9)]
    g.add("part_ring", lathe("x", c, v, prof, 38, "gunmetal", mats=["gunmetal"] * 5 + ["plank_edge", "liner", "plank_edge", "plank_edge"], caps=False))
    hole = lathe("x", c, v, [(-14, o - 1.2), (14, o - 1.2)], 40, "liner")
    tongue = prism([(-46, -20.6), (-33, -18.0), (-29, 3.0), (-34, 4.2), (-46.5, 0.2)], -3.9, 3.9, "gunmetal", c=0.9)
    g.add("body", boolean(tongue, [hole]))
    g.pivot("part_ring", 0, -41.0, -11.2)


GRIP = [(-36.5, 4.8, -18.6, -1.6, 2.0), (-32, 5.8, -17.0, 4.0, 2.4), (-27, 6.9, -14.6, 8.4, 3.0), (-20, 7.7, -12.6, 10.4, 3.2), (-6, 7.8, -11.7, 11.0, 3.2),
        (10, 7.8, -11.7, 11.2, 3.2), (20, 7.5, -12.0, 11.0, 3.0), (26, 6.6, -12.6, 10.4, 2.4)]


def grip(g):
    """Bone over a steel tang whose edge shows along the back, rubber where the fingers lie, a small board along the back of each side. Where
    the palm lies the boards are low and their edges soft, or they show through the glove."""
    g.add("body", loft([(u, rect(-w, w, low, high, c)) for u, w, low, high, c in GRIP], "frame"))
    high = straight(*[(q[0], q[3]) for q in GRIP])
    g.add("body", loft([(u, rect(-1.9 * k, 1.9 * k, high(u) - 1.2, high(u) + 0.45, 0.3)) for u, k in ((-30, 0.7), (-27, 1), (-20, 1), (-6, 1), (10, 1), (20.5, 1))], "gunmetal"))
    pad = prism([(-23, 5.2), (12, 5.2), (8, -7.6), (-20, -8.6)], 6.6, 8.25, "grip_tex", c0=0, c1=0.5)
    bed = prism([(-24.4, 6.1), (13.6, 6.1), (8.8, -8.5), (-21.0, -9.5)], 6.6, 7.95, "core", c0=0, c1=0.25)
    g.add("body", pad, pad.mirror_x(), bed, bed.mirror_x())
    g.add("body", loft([(u, rect(-3.4 * k, 3.4 * k, v - 1.2, v + 0.45, 0.3)) for u, v, k in ((-17, -12.1, 0.6), (-13, -11.65, 1), (8, -11.3, 1), (12, -11.4, 0.6))], "grip_tex"))
    # The board along the back of each side: bright on top, a light and a dark face.
    line, wide = soft((-31, 6.4), (-23, 9.5), (-9, 10.2), (10, 10.4), (21, 11.3)), soft((-37, 5.0), (-26, 7.3), (-15, 8.1), (10, 8.2), (21, 8.8))
    rings = []
    for i, u in enumerate((-29, -28, -22, -12, 10, 15.5, 21.6)):
        a, x = line(u), wide(u) - (0.5 if i == 0 else 0)
        lean = lambda n: u + 0.55 * (a - n) if i else u + 0.55 * (a - n) + 0.4
        rings.append([(q, lean(n), n) for q, n in ((x - 2.4, a), (x - 1.0, a), (x, a - 1.0), (x + 0.05, a - 3.3), (x - 0.35, a - 5.1), (x - 0.8, a - 5.6), (x - 2.4, a - 5.6))])
    plate = skin(rings, ["plank_edge", "plank_edge", "plank", "plank_low", "liner", "liner", None], ("plank_edge", "plank_edge"))
    g.add("body", plate, plate.mirror_x())
    # The pins through the bone, a steel tube at the rear and a screw in front.
    tube = lathe("x", -27.0, -6.4, [(-7.3, 1.2), (-7.3, 1.9), (-6.9, 2.3), (6.9, 2.3), (7.3, 1.9), (7.3, 1.2)], 12, "plank_edge", caps=False)
    g.add("body", tube, lathe("x", -27.0, -6.4, [(-7.0, 0), (-7.0, 1.3), (7.0, 1.3), (7.0, 0)], 8, "core"))
    for one in (screw(7.35, 16.6, -4.6, 1.8, h=0.6),):
        g.add("body", one, one.mirror_x())


def collar(g):
    """Holds the claw in the grip. It leans like the boards' ends, with three notches for the thumb and a stop for the small finger."""
    body = prism([(20.5, 12.2), (22.3, 14.0), (26.0, 14.0), (27.4, 12.4), (32.2, -13.4), (31.0, -16.4), (27.6, -16.4), (25.6, -13.6)], -8.45, 8.45, "deck", c=1.1)
    notches = [prism([(u, 13.2), (u + 0.9, 13.2), (u + 0.8, 16), (u - 0.1, 16)], -10, 10, "core") for u in (22.6, 24.5)]
    g.add("body", boolean(body, notches))
    seat = prism([(23.9, 8.6), (27.0, 8.6), (30.4, -9.4), (27.2, -9.4)], 7.7, 8.7, "liner", c1=0.3)
    g.add("body", seat, seat.mirror_x())
    for u, v in ((25.8, 5.4), (28.4, -6.8)):
        one = screw(8.5, u, v, 1.25, h=0.5, segs=10)
        g.add("body", one, one.mirror_x())


def colours():
    """The roles of the Strake guns, the teal duller, as on the Rigger: a knife turns whole flat boards into the sun, and as smooth as the narrow
    plates of the guns they flash bright turquoise."""
    out = strake.colours()
    for role in ("plank", "plank_low"):
        out[role] = {**out[role], "rough": 0.6}
    return out


def build(pins=True):
    """pins: without them it can be looked at whether a board goes through anything it does not hang on."""
    g = Gun("knife", "pistol", (0.0, 0.0))
    grip(g)
    ring(g)
    g.add("body", blade())
    collar(g)
    ends = [pin for pin, _, _ in LEAVES[1:]] + [LEAVES[-1][0] + 27]
    for i, (pin, long, w) in enumerate(LEAVES):
        name = f"part_leaf_{i + 1}"
        u, v = PATH.at(pin, BACK(pin) - PIN)
        g.add(name, *leaf(pin, long, w))
        g.pivot(name, 0, u, v)
        # Its pin, so flat that the board over it goes past. It stays in the claw.
        head = [(HALF(pin) - 0.4, 1.0), (w - WALL - 0.1, 1.0), (w - WALL - 0.1, 1.75), (w + 0.06, 1.75), (w + 0.2, 1.45), (w + 0.2, 0)]
        rod = lathe("x", u, v, head, 12, "plank_edge", mats=["liner", "liner", "liner", "plank_edge", "plank_edge"], caps=False)
        if pins:
            g.add("body", rod, rod.mirror_x())
        g.add("skin_light_kill", *cell(pin - 2 if i else 8.6, ends[i] - 3.0, i == 3))
        if i < 3:
            lit, bed = bar(pin + 4, pin + 18.5)
            g.add(f"skin_light_{i + 1}", lit, lit.mirror_x())
            g.add("body", bed, bed.mirror_x())
    g.socket("socket_ring", 0, RING["u"], RING["v"])
    g.socket("socket_edge_heel", 0, *PATH.at(16, EDGE(16)))
    g.socket("socket_edge_end", 0, *PATH.at(LENGTH - 3, EDGE(LENGTH - 3)))
    g.socket("socket_tip", 0, *PATH.at(LENGTH, 0))
    return g
