"""The Viper in Strake: the planks climb all the way from the low rear to a raked stem behind the muzzle; the short lower one is a hatch that drops in a reload."""

from make_review_guns import boolean, lathe, prism, rect, slant

from gun_collections.shapes import backlight, channel, liner, normal_gun, plank, rivet, skin, smooth
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (28, -86),
    "stretches": [
        {"name": "stock", "u": (-250, -12), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (2, 149), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 22.0},
        {"name": "fore-end", "u": (166, 262), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "muzzle", "u": (264, 299), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
    "part_mag": 0.05,
}
FREE = [
    {"name": "charging knob", "u": (91.7, 148.3), "v": (5.2, 17.8), "x": (16.9, 33)},
    {"name": "ejection port", "u": (90.5, 141.5), "v": (-1.0, 16.5), "x": (-40, -16.9)},
]


def at(points):
    """A smooth line through (u, value) points."""
    def value(u):
        if u <= points[0][0]:
            return points[0][1]
        for (a, va), (b, vb) in zip(points, points[1:]):
            if u <= b:
                t = (u - a) / (b - a)
                return va + (vb - va) * t
        return points[-1][1]
    return value


def build():
    nose = lambda v: 262 - (v - 6) * 14 / 22 if v > 6 else 262 - (6 - v) * 8 / 28          # the slope of the front, as on the normal gun

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag":
            if role == "mag_base" and x1 - x0 > 20:
                return None                                                    # its floor: a plate of its own
            if x1 - x0 < 2:
                return None                                                    # its ribs: shingles take their place
            if v1 - v0 > 150:                                                  # its body: bone, with a trough on each side for them
                trough = prism([(121, -72), (141.6, -72), (143.6, -181), (123, -181)], 7.4, 20, "core", c0=0)
                return boolean(piece.set_mat("mag"), [trough, trough.mirror_x()])
            return piece
        if part != "body":
            return piece
        if role == "upper":                                                    # the receiver: narrower, the plates give it its width. The stem in front stays as wide as it was.
            low = lambda off: [(nose(v) - off, v) for v in (-30, -10, 6, 17, 26.2)]
            for poly, mat in (([(3, -30), *low(9.5)[:3], (3, 6)], "core"), ([(3, 6), *low(9.5)[2:], (3, 26.2)], "gunmetal")):
                side = prism(poly, 16.4, 40, mat)
                piece = boolean(piece, [side, side.mirror_x()])
            # In front the old walls go altogether: behind the planks lies a core, further in, so that the line and its glow have room.
            side = prism([(156, -21.0), (nose(-21) - 9.5, -21.0), *low(9.5)[1:]] + [(156, 26.2)], 13.6, 40, "core")
            return boolean(piece, [side, side.mirror_x()])
        if role == "stock":
            return piece.set_mat("grip")
        well = role == "grip_tex" and u0 > 100
        muzzle = role == "barrel" and u1 > 299
        rods = role == "small" and u0 < -200 and u1 < 0
        return None if well or muzzle or rods or role == "butt" else piece

    g = normal_gun("viper", change)
    B, L = "body", "skin_light"
    two = pair(g)

    # -- the run of the planks. The lit line climbs under the slot of the knob, then steeply up to the stem.
    X = at([(0, 21.6), (138, 21.6), (164, 19.0), (262, 19.0)])
    U = [4, 24, 44, 60, 74, 100, 149, 156, 164, 172, 188, 206, 224, 247]
    left = at([(4, -8.5), (24, -5.0), (44, -0.6), (60, 1.0), (74, 1.4), (149, 1.4), (160, 4.0), (172, 8.0), (188, 13.2), (206, 16.6), (224, 18.4), (247, 19.6)])
    # On the right it runs lower, below the port.
    right = at([(4, -9.5), (24, -7.0), (44, -5.2), (60, -5.2), (74, -5.4), (143, -5.4), (149, -4.6), (160, 0.4), (172, 5.8), (188, 12.2), (206, 16.4), (224, 18.4), (247, 19.6)])
    f1 = {1: at([(4, -4.4), (24, 0.2), (44, 7.4), (60, 14.6), (74, 19.2), (149, 19.2), (206, 20.8), (247, 23.4)]),
          -1: at([(4, -5.4), (24, -2.0), (44, 4.4), (60, 12.6), (74, 19.2), (149, 19.2), (206, 20.8), (247, 23.4)])}
    foot = {1: at([(4, -18.4), (24, -16.0), (44, -12.4), (60, -10.0), (74, -8.8), (149, -8.6), (160, -7.4), (172, -4.6), (188, 0.4), (206, 4.6), (224, 7.2), (247, 8.8)])}
    foot[-1] = lambda u: foot[1](u) - 2.6 * smooth((u - 24) / 36) * smooth((172 - u) / 24)
    for side, top in ((1, left), (-1, right)):
        put = lambda part, s: g.add(part, s if side == 1 else s.mirror_x())
        deep = lambda u: 21.6 - 0.5 * (side == -1) if u < 150 else X(u)
        p1 = [(u, min(X(u), 20.8), 27.2, min(X(u), 20.8) - 1.6, f1[side](u)) for u in U]
        p2 = [(u, X(u), top(u), X(u) - 2.4, foot[side](u)) for u in U]
        put(B, plank(p1, rake=(0.1, 0.5), ends=("plank_low", "plank_edge")))          # dark at the rear: it stands beside the iron sight
        put(B, liner([(u, x - 0.6, b + 2.4, x - 1.0, b - 1.6) for u, _, _, x, b in p1], t=1.6, out=0, back=1.2, rake=(0.1, 0.5)))
        put(B, plank(p2, rake=(0.1, -0.2), ends=("plank_low", "plank_edge")))
        put(L, channel([(u, X(u) - 2.6, top(u) + 0.6) for u in U[:-1]] + [(246, X(246) - 2.6, top(246) + 0.6)]))
        for u in (11, 23):
            put(B, rivet(deep(u) - 2.0, u, foot[side](u) + 3.0))
        for u in (36, 47, 58):                                                 # up the wide end of the top plate
            put(B, rivet(19.6, u, f1[side](u) + 3.4))
    two(B, prism([(154, -21.6), (nose(-21) - 8.5, -21.6), (nose(6) - 8.5, 6), (nose(26) - 8.5, 26.6), (154, 26.6)], 13.0, 14.6, "core"))
    for u in (168, 190, 212, 234):
        two(B, prism(slant(rect(u, u + 3.2, -20.5, 24.5), 0.3, 0), 14.0, 16.2, "liner", c0=0, c1=0.5))
    for u in (84, 100, 116, 132):                                              # the frames behind the hatch
        two(B, prism(rect(u, u + 3, -15.4, -8.4), 15.5, 18.2, "liner", c0=0, c1=0.5))
    under = lambda u, by: foot[1](u) - by
    # The hatch: a short plate over the magazine that drops as the magazine goes.
    H = [64, 90, 120, 148]
    for side in "lr":
        hatch = [(u, 21.4, foot["rl".index(side) * 2 - 1](u) - 2.4, 18.6, at([(64, -16.8), (90, -20.6), (148, -22.4)])(u)) for u in H]
        node = f"skin_plate_3{side}"
        for s in (plank(hatch, rake=(-1.1, 0.2)), liner(hatch, rake=(-1.1, 0.2), out=1.2), rivet(18.9, 132, -18.9), rivet(18.9, 142, -19.2)):
            g.add(node, s if side == "l" else s.mirror_x())
        g.pivot(node, 0, 66, -12)
    s = backlight([(72, 17.2, -13.6), (147, 17.2, -14.4)], low=4.6, high=4.4)
    g.add("skin_light_in", s, s.mirror_x())
    # In front of it two more climb to the stem.
    F = [153, 164, 172, 188, 206, 224, 247]
    f3 = [(u, X(u), under(u, 2.6), X(u) - 2.4, at([(153, -21.4), (172, -17.6), (188, -11.6), (206, -7.0), (247, -3.4)])(u)) for u in F]
    f4 = [(u, X(u) - 0.2, at([(176, -21.0), (188, -14.4), (206, -9.8), (247, -6.2)])(u), 16.8, -21.6) for u in (178, 188, 206, 224, 250)]
    for st, rake in ((f3, (0.2, -0.25)), (f4, (-0.5, -0.3))):
        two(B, plank(st, rake=rake))
        two(B, liner(st, rake=rake, out=1.2))

    # -- the well: three steep shingles, inside the old panel's outline.
    for i in range(3):
        a = -25.0 - 12.4 * i
        two(B, plank([(115, 16.2, a - 6.4, 15.0, a - 18.6), (148, 16.2, a, 15.0, a - 12.6)], t=2.6, lip=0.9, rake=(-0.06, 0.02)))

    # -- magazine: bone with five steep shingles, and a plate for a floor.
    for i in range(5):
        a = -75.0 - 21.4 * i
        lean = lambda v: (-72 - v) * 2.0 / 109
        top, low = [(122.4 + lean(a), a - 4.6), (140.4 + lean(a), a)], [(140.4 + lean(a - 18), a - 18.4), (122.4 + lean(a - 18), a - 21.0)]
        ring = lambda x, xl: [(x, *top[0]), (x, *top[1]), (xl, *low[0]), (xl, *low[1])]
        s = skin([ring(6.6, 6.6), ring(9.0, 7.7), [(9.8, top[0][0], top[0][1] - 1.0), (9.8, top[1][0], top[1][1] - 1.0), (8.0, low[0][0], low[0][1] + 0.4), (8.0, low[1][0], low[1][1] + 0.4)]],
                 ["plank_edge", "liner", "liner", "liner"], "core", "plank")
        g.add("part_mag", s, s.mirror_x())
    g.add("part_mag", prism([(115.5, -186), (150, -183), (150.5, -190), (116.5, -194)], -11, 11, "plank", c=1.6),
          prism([(116.6, -184.6), (149, -181.8), (149, -184), (116.6, -187)], -10.2, 10.2, "plank_edge", c=0.5))

    # -- stock: two slim planks from the receiver to the butt, a core rod behind each; three shingles at the butt's sides.
    two(B, lathe("u", 11.8, 13, [(-242, 2.3), (-4, 2.3)], 8, "small"))
    two(B, plank([(-238.6, 15.7, 16.2, 14.4, 9.8), (-6, 15.7, 16.2, 14.4, 9.8)], t=2.4, lip=1.0, foot=0.5, rake=(0, 0)))
    g.add(B, prism([(-238, 25), (-248, 23), (-250, 17), (-250, -50), (-245, -57), (-238, -55)], -14.4, 14.4, "butt", c=3))
    for i in range(3):
        a = 17.0 - 23.0 * i
        two(B, plank([(-248.6, 16.0, a - 3, 14.8, a - 23), (-238.4, 16.0, a, 14.8, a - 20)], t=2.2, lip=0.9))

    # -- muzzle: the old brake's length and bore, cut by three grooves that lean as the planks do.
    prof = [(150, 8), (265, 8), (266, 10.4), (268, 12.2), (296.5, 12.2), (300, 10.0), (300, 4.8), (278, 4.8), (278, 0)]
    mz = lathe("u", 0, 0, prof, 20, "gunmetal", mats=["barrel", "liner", "plank_edge", "gunmetal", "plank_edge", "cavity", "cavity", "cavity"])
    for u in (272.5, 281, 289.5):
        cut = [prism(slant(rect(u, u + 3.6, -14, 14), 0.42, 0), 9.4 if k else -20, 20 if k else -9.4, "core") for k in (0, 1)]
        mz = boolean(mz, cut)
    g.add(B, mz)
    return g
