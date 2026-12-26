"""The Breach in Strake: one piece from butt to barrel. Three broad planks fan out of the stock, run over the receiver without a joint, and two slim ones go on along the barrel."""

from math import cos, radians, sin

from make_review_guns import boolean, lathe, prism, rect

from gun_collections.shapes import channel, liner, normal_gun, plank, rivet, skin, smooth
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (-40, -75),
    "stretches": [
        {"name": "stock", "u": (-276, -10), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (4, 196), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 18.0},
        {"name": "barrel", "u": (276, 670), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "muzzle", "u": (672, 699), "out": 1.0, "up": 0.05, "down": 1.0},
    ],
    "part_mag": 0.05,
}
FREE = [
    {"name": "safety, in front of it", "u": (12.4, 13.7), "v": (-9, -7), "x": (15.6, 30)},
    {"name": "ejection port", "u": (95.5, 160.5), "v": (-0.4, 20.6), "x": (-40, -14.7)},
    {"name": "loading port", "u": (87, 165), "v": (-60, -29), "x": (-11, 11)},
    {"name": "way of the pump", "u": (206, 430), "v": (-40, 2.0), "x": (14.6, 30)},
]

AXIS = 10.0                       # of the barrel
SKIN = 12.5                       # its radius, as before
STEP = 40.0                       # one shell. The five of them lie on the barrel, and once more on the receiver.
FROM = {"skin_light": 216.0, "skin_light_2": 2.0}


def at(*points):
    """A line through (u, value) points."""
    def value(u):
        if u <= points[0][0]:
            return points[0][1]
        for (a, va), (b, vb) in zip(points, points[1:]):
            if u <= b:
                return va + (vb - va) * (u - a) / (b - a)
        return points[-1][1]
    return value


def shell(u0, u1, top, foot, rake, r=SKIN, deep=1.7, n=4):
    """A plank bent round the barrel, on the left. top, foot: degrees over the horizontal at each of the stations; rake: mm forward for each degree down."""
    rings = []
    stations = [u0, *(u for u, _ in top[1:-1]), u1]
    for i, u in enumerate(stations):
        a, b = top[i][1], foot[i][1]
        lip = a - 5.0
        angles = [a, a, lip, *(lip + (b - lip) * k / n for k in range(1, n + 1)), b]
        radii = [r - deep, r - 0.5, r, *([r] * n), r - deep]
        k = rake if i == len(stations) - 1 else 0.0
        rings.append([(q * cos(radians(t)), u + k * (a - t), AXIS + q * sin(radians(t))) for q, t in zip(radii, angles)])
    return skin(rings, ["plank_edge", "plank_edge", *["plank"] * (n // 2), *["plank_low"] * (n - n // 2), "liner", None], "plank_edge", "plank_edge")


def build():
    # The edges of the three planks, from the butt to the front of the receiver.
    T1 = at((-258, -5), (-250, -4.2), (-130, 3.0), (-70, 6.2), (-10, 13.8), (6, 20.2), (204, 20.2))
    F1 = at((-258, -23.5), (-250, -22), (-130, -6.6), (-70, -1.4), (-10, 5.4), (6, 8.2), (204, 9.0))
    T2 = at((-258, -26.8), (-250, -25.2), (-130, -9.6), (-70, -4.4), (-10, 2.2), (6, 4.8), (204, 5.6))
    F2 = at((-258, -56), (-250, -53.6), (-130, -22.4), (-70, -13.6), (-10, -8.6), (6, -8.2), (204, -8.0))
    T3 = at((-258, -59), (-250, -56.4), (-130, -24.8), (-70, -16.0), (-10, -11.0), (6, -10.6), (204, -10.4))
    F3 = at((-258, -99), (-250, -97.4), (-236, -94), (-130, -41), (-92, -26.4), (-60, -26.4), (-10, -19.8), (52, -19.6), (74, -25.4), (204, -25.4))
    X = lambda u: 13.0 + 4.6 * smooth((u + 5) / 22)
    # On the right the line and the planks under it make room for the port.
    dip = lambda u: smooth((u - 34) / 50)
    down = {1: lambda u, v, k: v, -1: lambda u, v, k: v + (k - v) * dip(u)}

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_pump":
            return piece.set_mat("grip") if role == "handstop" else piece
        if part != "body":
            return piece
        if role == "upper":                                                    # the receiver: a core, the planks give it its width
            side = prism(rect(-20, 210, -26.6, 21.4), 14.5, 40, "core")
            wrist = prism([(u, T1(u) + 1.0) for u in (40, 6, -10, -20)] + [(-20, -20.4), (40, -20.4)], 10.6, 40, "core")      # there the planks draw in to the stock
            return boolean(piece, [side, side.mirror_x(), wrist, wrist.mirror_x()])
        if role == "stock":                                                    # bone, with a bed for the planks
            U = (-257, -250, -236, -130, -92, -70, -60, -10, 0)
            bed = prism([(u, T1(u) + 1.0) for u in reversed(U)] + [(u, F3(u)) for u in U], 10.4, 40, "core")
            return boolean(piece.set_mat("grip"), [bed, bed.mirror_x()])
        pins = role == "small" and x1 > 15 and u1 - u0 < 8
        barrel = role == "barrel" and u1 > 690
        return None if pins or barrel or role == "accent" else piece

    g = normal_gun("breach", change)
    B = "body"
    for name, u in FROM.items():
        g.pivot(name, 0, u, 0)
    two = pair(g)

    # -- the three planks, one piece each from the butt to the receiver's front, where they end in steps.
    U = [-250, -236, -190, -130, -92, -60, -36, -10, -2, 6, 17, 30, 52, 74, 110, 166]
    safety = lathe("x", 8, -8, [(10, 0), (10, 6.0), (30, 6.0), (30, 0)], 14, "liner")
    for side in (1, -1):
        d = down[side]
        put = lambda part, s: g.add(part, s if side == 1 else s.mirror_x())
        t2 = lambda u: d(u, T2(u), -5.6)
        f2 = lambda u: d(u, F2(u), -14.0)
        t3 = lambda u: d(u, T3(u), -16.4)
        f1 = lambda u: F1(u) if side == 1 else F1(u) + (t2(u) - T2(u)) * 0.9
        ends = lambda front: dict(rake=(0.05, front), ends=("plank_low", "plank_edge"))
        one = [(u, X(u), T1(u), X(u) - 2.0, f1(u)) for u in U]
        if side == 1:
            one = one[:-1] + [(186, X(186), T1(186), X(186) - 2.0, f1(186))]
            put(B, plank(one, **ends(0.6)))
            put(B, liner(one, rake=(0, 0.6), out=0.9))
        else:
            rear = [q for q in one if q[0] < 74] + [(78, X(78), T1(78), X(78) - 2.0, f1(78))]
            put(B, plank(rear, **ends(0.5)))
            put(B, liner(rear, rake=(0, 0.5), out=0.9, grow=(0, 1.4)))
            nose = [(170, X(170), T1(170), X(170) - 2.0, -1.8), (186, X(186), T1(186), X(186) - 2.0, -1.8)]
            put(B, plank(nose, rake=(0.0, 0.6)))
        for top, foot, front in ((t2, f2, 194), (t3, F3, 199)):
            st = [(u, X(u), top(u), X(u) - 2.2, foot(u)) for u in U] + [(front, X(front), top(front), X(front) - 2.2, foot(front))]
            p, l = plank(st, **ends(0.3)), liner(st, rake=(0, 0.3), out=1.1)
            if side == 1:
                p = boolean(p, [safety])
            put(B, p)
            put(B, l)
        put("skin_light_2", channel([(u, X(u) - 1.7, t2(u) + 0.7) for u in (2, 6, 17, 30, 52, 74, 110, 200)]))
        for u, v in ((-242, -14), (-242, -38), (-242, -76)):
            put(B, rivet(12.6, u, v, r=1.8))
        for u in (180, 190):
            put(B, rivet(X(u) - 0.5, u, (t2(u) + f2(u)) / 2 + 1.0 if u > 185 else (t3(u) + F3(u)) / 2 + 1.0, r=1.8))

    # -- the barrel: slimmer, with two bent planks a side and the line of the shells between them. They end in steps too.
    g.add(B, lathe("u", 0, AXIS, [(200, 14.5), (212, 14.5), (214, 13.0), (214, 11.0), (674, 11.0), (676, 13.3), (681, 13.3), (682, 12.0), (685, 12.0), (686, 13.3), (691, 13.3), (692, 12.0),
                                  (695, 12.0), (696, 13.3), (699, 13.3), (700, 12.4), (700, 9.6), (670, 9.6), (670, 0)], 20, "barrel",
                   mats=["gunmetal", "plank_edge", "core", "barrel", "plank_edge", "gunmetal", "core", "core", "plank_edge", "gunmetal", "core", "core", "plank_edge", "gunmetal", "plank_edge"] + ["cavity"] * 3))
    end = FROM["skin_light"] + 5 * STEP
    two(B, shell(216, 632, [(216, 80), (end, 80), (end + 14, 80), (632, 80)], [(216, 44), (end, 44), (end + 14, 30), (632, 30)], 0.5))
    two(B, shell(216, 650, [(216, 21), (end, 21), (end + 14, 24), (650, 24)], [(216, -33), (end, -33), (end + 14, -33), (650, -33)], 0.4))
    two("skin_light", channel([(216, 10.4, 15.0), (end, 10.4, 15.0)]))
    g.add(B, prism(rect(214, 674, 19, 22.2), -2.4, 2.4, "liner", c=0.5))        # under the feet of the rib
    # -- the pump: bone, with a dark strip at the bottom of each groove. Its outline stays.
    for k in range(8):
        two("part_pump", prism(rect(291 + 16 * k, 297 + 16 * k, -25, -7, c=1.2), 17.0, 17.9, "core", c0=0, c1=0.3))
    # -- the tube: two bright hoops in front of the pump.
    for u in (446, 540):
        g.add(B, lathe("u", 0, -14, [(u, 11.2), (u, 12.6), (u + 5, 12.6), (u + 5, 11.2)], 16, "plank", mats=["plank_edge", "plank", "plank_edge", "liner"], caps=False))
    return g
