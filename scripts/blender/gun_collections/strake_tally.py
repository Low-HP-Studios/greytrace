"""The Tally in Strake: a long, straight gun, so its plates are long and straight too. Round the fore-end they lie as staves
and rise a little toward the muzzle; on the receiver three of them open one after the other, like a hand of cards. The lit
line is cut into eight marks, one for every round."""

import math

from make_review_guns import MI, boolean, lathe, loft, prism, rect, strip, tube

from gun_collections.shapes import backlight, channel, ease, liner, normal_gun, plank, rivet, skin
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (34, -90),
    "stretches": [
        {"name": "stock", "u": (-278, -8), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (0, 208), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 19.5},
        {"name": "fore-end", "u": (218, 478), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "barrel", "u": (482, 592), "out": 1.0, "up": 1.0, "down": 1.0},
        {"name": "muzzle", "u": (598, 670), "out": 0.5, "up": 0.5, "down": 0.5},
    ],
    "part_mag": 0.05,
}
FREE = [
    {"name": "charging knob", "u": (105.7, 188.3), "v": (5.2, 17.8), "x": (16.2, 30)},
    {"name": "ejection port", "u": (114.5, 169.5), "v": (1.5, 13.5), "x": (-40, -13.5)},
]

CV = 6.0                                                                         # the barrel's height
W = 13.0                                                                         # half the width of the receiver behind the plates
R = 20.25                                                                        # the old fore-end: the left hand lies on it


def around(r, deg):
    a = math.radians(deg)
    return r * math.cos(a), CV + r * math.sin(a)


def stave(us, top, foot, t=2.6, step=1.5, rake=(0.0, 0.0), mat="plank", inner=None, edge=1.2):
    """A long plate that lies round the barrel, on the left side. top, foot: its edges, degrees over the side, by u. Its upper
    edge is the bright one and lies on the old outline, its foot `step` mm deeper, where the next stave starts."""
    rings = []
    for i, u in enumerate(us):
        a, b = top(u), foot(u)
        lip = math.degrees(edge / R)
        at = [(R - t, a), (R - 1.1, a), (R, a - lip), (R - 0.02, a - lip - 0.30 * (a - b)), (R - 0.12, b + 0.34 * (a - b)), (R - step, b + 1.2), (R - step - 0.5, b), (R - step - t, b)]
        k = rake[0] if i == 0 else rake[1] if i == len(us) - 1 else 0.0
        rings.append([(x, u + k * (a - deg) * R * math.pi / 180, v) for (x, v), deg in ((around(r, d), d) for r, d in at)])
    return skin(rings, ["plank_edge", "plank_edge", mat, mat, mat + "_low" if mat == "plank" else mat, "liner", "liner", inner], "plank_edge", "plank_edge")


def strut(stations, lip=1.1, rake=0.3, crease=3.6, turn_in=2.2):
    """A plate through the whole width of the stock, as `beam` makes it, but its dark half is as high all along (`crease`, mm)
    and turns in further, so that the line between them stays sharp on a plate that bends. stations: (u, half width, v of the top, v of the foot)."""
    rings = []
    for i, (u, w, top, foot) in enumerate(stations):
        k = rake if i == 0 else 0.0
        half = [(w - lip, top), (w, top - lip), (w, foot + min(crease, 0.45 * (top - foot))), (w - turn_in, foot + 0.5), (w - turn_in - 0.6, foot)]
        rings.append([(x, u + k * (top - v), v) for x, v in half + [(-x, v) for x, v in reversed(half)]])
    side = ["plank_edge", "plank", "plank_low", "liner"]
    return skin(rings, [*side, "liner", *reversed(side), "plank"], "plank_edge", "plank_edge")


def build():
    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag":
            return None if role == "mag" and x1 - x0 < 2 and v1 - v0 > 40 else piece   # its ribs: the marks take their place
        if part != "body":
            return piece
        if role == "upper" and u1 - u0 > 200:                                  # the receiver: narrower where the plates open
            side = prism(rect(-10, 216, -20, -1.2), W, 40, "core")
            return boolean(piece, [side, side.mirror_x()])
        if role == "lower" and u1 - u0 > 200:                                  # dark behind the fan, bright round the selector
            for f in piece.bm.faces:
                f.material_index = MI["gunmetal"]
            side = prism([(66, -5), (212, -5), (212, -70), (120, -70), (116, -34)], W - 0.4, 40, "core")
            return boolean(piece, [side, side.mirror_x()])
        fore_end = u0 > 208 and u1 < 480 and v1 - v0 > 35 and role != "barrel"
        stock = u1 < -5 and role != "butt"
        screw = role == "small" and u0 > 190 and u1 < 210
        return None if fore_end or stock or screw or role == "muzzle" else piece

    g = normal_gun("tally", change)
    B, L = "body", "skin_light"
    two = pair(g)

    # -- the sheer: a plate on each upper corner of the receiver, beside the rail. The player looks down on it from the hip.
    sheer = lambda u, k=0.0: (u, [(10.9, 25.0), (10.9, 27.3 - k), (12.3, 27.3 - k), (17.3 - k, 22.0), (18.3 - k, 21.0), (17.6 - k, 19.9), (15.4, 19.9)])
    rings = [[(x, u, v) for x, v in q] for u, q in (sheer(-4), sheer(60), sheer(140), sheer(205), sheer(210.5, 0.9))]
    # Its rim beside the rail and its rear end are dull, and its slope does not shine: they stand under the eye of somebody who aims.
    two(B, skin(rings, ["liner", "liner", "plank_dull", "plank_edge", "plank_low", "liner", "core"], "liner", "plank_edge"))

    # -- a short plate behind the charging handle and the port, then three that open: each starts further forward than the one above it.
    ends = (0.42, 0.0)
    still = [(-3, 18.6, 16.4, 16.7, 1.4), (60, 18.6, 16.4, 16.7, 1.4), (92, 18.6, 16.4, 16.7, 1.4)]
    two(B, plank(still, rake=(0.0, 0.42)))
    two(B, rivet(17.0, 8, 4.6), rivet(17.0, 18, 4.6))
    fan = (
        (2, [(-1, 19.2, -1.4, 16.8, -13.6), (60, 19.2, -1.4, 16.8, -13.6), (140, 19.2, -1.4, 16.8, -13.6), (207, 19.2, -1.4, 16.8, -13.6)], 0.0, (10, -8), (8, 18)),
        (3, [(62, 18.8, -16.2, 16.3, -31.6), (110, 18.8, -16.2, 16.3, -31.6), (207, 18.8, -16.2, 16.3, -31.6)], 0.0, (72, -24), (78, 88)),
        (4, [(118, 18.3, -34.2, 15.7, -57.2), (150, 18.3, -34.2, 15.7, -57.2), (202, 18.3, -34.2, 15.7, -57.2)], -0.44, (72, -30), (136, 146)),
    )
    for k, st, front, pin, rivets in fan:
        for side in "lr":
            node = f"skin_plate_{k}{side}"
            rake = (ends[0], front)
            for s in (plank(st, rake=rake, lip=1.4), liner(st, rake=rake, out=1.3), *(rivet(st[0][3] + 0.25, u, st[0][4] + 3.0) for u in rivets)):
                g.add(node, s if side == "l" else s.mirror_x())
            g.pivot(node, 0, *pin)
    # The frames of the hull behind them.
    for u, v0 in ((84, -30), (112, -30), (140, -55), (168, -55), (193, -50)):
        two(B, prism(rect(u, u + 3.4, v0, -3.0), W - 0.8, 15.2, "liner", c0=0, c1=0.6))
    # The way of the handle and the port each have a frame.
    way = boolean(prism(rect(97, 199, 3.0, 17.8, c=3), 15.4, 17.0, "gunmetal", c0=0, c1=0.7), [prism(rect(100, 190.5, 5.0, 17.9, c=2), 0, 40, "core")])
    g.add(B, way)
    frame = boolean(prism(rect(108, 176, -1.0, 17.6, c=3), 15.4, 17.4, "gunmetal", c0=0, c1=0.9), [prism(rect(112, 172, 0.4, 15, c=2.5), 0, 40, "inside")])
    g.add(B, frame.mirror_x())

    # -- fore-end: staves round a dark tube. They rise toward the muzzle and end one after the other.
    turn = lambda u: ease(u, 262, 470, 0.0, 13.0)
    US = [222, 262, 300, 340, 380, 420]
    two(B, stave([*US, 450, 472], lambda u: 76.0 - ease(u, 440, 474, 0, 3), lambda u: 42.0 + turn(u), rake=(0, -0.35)))
    two(B, stave([*US, 455], lambda u: 31.0 + turn(u), lambda u: -1.0 + turn(u), rake=(0, -0.55)))
    two(B, stave([*US, 436], lambda u: -5.0 + turn(u), lambda u: -36.0 + turn(u), rake=(0, -0.55)))
    # The palm lies on bone, with a rough field; in front of it two short staves.
    palm = lambda u, r, a: (u, [around(r, d) for d in (a, -52, -68, -84, -96, -112, -128, -180 - a)])
    g.add(B, loft([palm(222, R - 1.4, -42), palm(224, R - 0.3, -42), palm(262, R - 0.3, -41), palm(330, R - 0.3, -36), palm(372, R - 0.3, -32.5), palm(384, R - 2.0, -31)], "grip"))
    two(B, stave([390, 417], lambda u: -40.0 + turn(u), lambda u: -72.0 + turn(u), rake=(0, -0.55)))
    for a, b in ((-56, -80), (-100, -124)):
        q = [around(R - 1.2, a), around(R - 0.05, a), around(R - 0.05, (a + b) / 2), around(R - 0.05, b), around(R - 1.2, b)]
        g.add(B, loft([(240, q), (358, q)], "grip_tex"))
    # The tube inside and the frames round it, seen between the staves.
    g.add(B, lathe("u", 0, CV, [(213, 15.2), (424, 15.2), (464, 12.6)], 20, "core", caps=False))
    for u in (232, 270, 308, 346, 384):
        g.add(B, tube(CV, [(u, 18.4), (u + 3.4, 18.4)], [(u, 14), (u + 3.4, 14)], 20, "liner"))
    deck = [around(R - 0.5, d) for d in (75, 90, 105)]
    g.add(B, loft([(u, [(6, 21), *deck, (-6, 21)]) for u in (222, 472)], "deck"))
    for u in range(236, 440, 26):
        g.add(B, loft([(a, [(5.0, 24), (5.0, 26.0), (0, 26.45), (-5.0, 26.0), (-5.0, 24)]) for a in (u, u + 4)], "gunmetal"))
    # The ring that joins it to the receiver, and the one that holds the last tips.
    for prof in ([(208, 18.2), (212.4, 20.0), (219, 20.0), (220.6, 18.6), (220.6, 15)], [(464, 15), (464, 18.4), (470, 18.4), (476.6, 14.2), (478, 13.2), (478, 11)]):
        g.add(B, lathe("u", 0, CV, prof, 24, "gunmetal", caps=False))

    # -- the lit line: under the sheer from the stock to the front of the fore-end.
    line = [(-2, 17.0, 18.0), (100, 17.0, 18.0), (190, 17.0, 18.0), (207, 16.6, 18.0)]
    s = channel(line)
    g.add(L, s, s.mirror_x())
    line = [(u, *around(R - 1.7, 34.4 + turn(u))) for u in (*US, 440)]
    s = channel(line)
    g.add(L, s, s.mirror_x())
    s = backlight([(70, W + 0.4, -14.6), (206, W + 0.4, -14.6)], low=6.0, high=10.0)
    t = backlight([(122, W + 0.4, -33.0), (202, W + 0.4, -33.0)], low=16.0, high=10.0)
    g.add("skin_light_in", s, s.mirror_x(), t, t.mirror_x())

    # -- barrel: four slim rings, as one keeps count.
    prof, mats = [(496, 11.0)], []
    for a in (498, 506, 514, 522):
        prof += [(a, 11.0), (a + 0.4, 12.3), (a + 3.6, 12.9), (a + 4.2, 12.3), (a + 4.2, 11.0)]
        mats += ["core", "plank", "plank", "plank_edge", "plank_edge"]
    g.add(B, lathe("u", 0, CV, prof, 18, "plank", mats=mats[:len(prof) - 1] + ["core"], caps=False))
    # -- muzzle: six staves with long ports between them, held by a ring at both ends. Same length and bore.
    prof = [(595, 11), (596, 12.4), (604, 14.4), (607, 14.4), (607, 10.6), (660, 10.6), (660, 14.0), (668.6, 14.8), (670, 13.4), (670, 5), (620, 5), (620, 0)]
    g.add(B, lathe("u", 0, CV, prof, 24, "gunmetal", mats=["gunmetal"] * 3 + ["core"] * 2 + ["core", "gunmetal", "plank_edge", "plank_edge"] + ["cavity"] * 3))
    for i in range(6):
        rings = []
        for u, lean in ((605, 0), (624, 5), (643, 10), (662, 15)):
            c = 30 + 60 * i + lean
            rings.append([(x, u, v) for x, v in (around(r, c + d) for r, d in ((10, 19), (14.2, 19), (14.7, 15), (14.7, 0), (14.2, -17), (10, -18)))])
        g.add(B, skin(rings, ["plank_edge", "plank_edge", "gunmetal", "gunmetal", "liner", None], "gunmetal", "gunmetal"))

    # -- stock: one long plate on the tube; two leave it and fan out to the butt, with air between them.
    g.add(B, lathe("u", 0, 8, [(-262, 10.4), (-6, 10.4)], 16, "core"))
    g.add(B, lathe("u", 0, 8, [(-24, 12), (-22, 14.6), (-19, 15.6), (-9, 16.2), (-7, 15), (-7, 11)], 20, "gunmetal", caps=False))
    g.add(B, strut([(-20, 12.6, 17.6, 7.6), (-120, 12.8, 17.6, 4.6), (-251, 12.8, 14.6, -3.6)]))
    g.add(B, strut([(-20, 12.0, 5.6, -4.4), (-90, 12.2, 4.0, -7.6), (-125, 12.4, 1.4, -12.2), (-160, 12.4, -4.0, -20.4), (-200, 12.4, -13.4, -33.4), (-251, 12.4, -29.0, -52.0)]))
    g.add(B, strut([(-112, 11.6, -13.4, -17.0), (-150, 11.9, -21.4, -31.6), (-200, 12.0, -36.4, -57.0), (-251, 12.0, -55.6, -90.0)]))
    g.add(B, prism(strip([(-70, 0), (-130, -12), (-190, -32), (-252, -56)], 9), -7.4, 7.4, "liner", c=1.0))
    g.add(B, prism([(-250, 26), (-264.5, 28), (-264.5, -93), (-250, -91)], -11.6, 11.6, "gunmetal", c=1.6))
    for u, v in ((-34, -0.8), (-46, -1.0)):
        two(B, rivet(12.1, u, v + 3.4))
    # The cheek lies on a soft pad between two plates.
    g.add(B, prism([(-78, 14), (-86, 34.4), (-92, 37.9), (-200, 37.9), (-207, 34.4), (-211, 14)], -10.4, 10.4, "cheek", c=2.2, rnd=True))
    side = [(-82, 12.9, 33.6, 14.6, 20.4), (-120, 12.9, 33.8, 14.8, 20.0), (-206, 12.9, 33.8, 14.8, 18.0)]
    two(B, plank(side, t=3.4, rake=(0.45, 0.25)))

    # -- magazine: four strokes and one across them, on each side.
    lean = lambda u, v: u + 0.045 * (-64 - v)
    strokes = []
    for i in range(4):
        u = 144.6 + 9.6 * i
        rings = [[(9.0, lean(u + 6.4, v), v), (9.5, lean(u + 6.4, v), v), (10.4, lean(u + 5.4, v), v), (10.3, lean(u + 0.4, v), v), (9.0, lean(u, v), v)] for v in (-104.0, -64.0)]
        strokes.append(skin(rings, ["plank_edge", "plank_edge", "plank", "liner", None], "plank_edge", "plank_low"))
    a, b = (141.5, -97.0), (187.5, -71.0)
    d = math.hypot(b[0] - a[0], b[1] - a[1])
    n = (-(b[1] - a[1]) / d * 2.3, (b[0] - a[0]) / d * 2.3)
    rings = [[(9.0, u + n[0] * o, v + n[1] * o) for o in (1,)] + [(10.6, u + n[0] * o, v + n[1] * o) for o in (0.8, -0.8)] + [(9.0, u - n[0], v - n[1])] for u, v in (a, b)]
    strokes.append(skin(rings, ["plank_edge", "plank_edge", "plank_edge", None], "plank_edge", "plank_edge"))
    g.add("part_mag", *(p for s in strokes for p in (s, s.mirror_x())))
    return g
