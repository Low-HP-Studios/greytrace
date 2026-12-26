"""The Arc in Strake: one run of plates from the shoulder to the nose. They fan out over the magazine, which sits behind the
grip; there two scales a side open like gills, and in front of the player's eye the long plate drops away from the lit line."""

import math

from make_review_guns import MI, boolean, lathe, loft, prism, rect, slant, strip

from gun_collections.shapes import backlight, channel, ease, liner, normal_gun, rivet, skin
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (28, -86),
    "stretches": [
        {"name": "stock", "u": (-342, -96), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (-90, 118), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 21.0},
        {"name": "fore-end", "u": (124, 226), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "barrel", "u": (234, 340), "out": 1.0, "up": 1.0, "down": 1.0},
        {"name": "muzzle", "u": (344, 396), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
    "part_mag": 0.05,
}
FREE = [
    {"name": "front handle", "u": (133, 212), "v": (-5.6, 7.6), "x": (19.0, 34)},
    {"name": "ejection port", "u": (-179.9, -120.1), "v": (-5.5, 11.5), "x": (-40, -14.5)},
]

W = 14.0                                                                         # half the width of the dark core


def course(stations, lip=1.1, rake=(0.0, 0.0), crease=4.2, t=2.8, foot=0.7):
    """A plate as `plank` makes it, but its dark half is as high all along (`crease`, mm): these plates grow toward the butt."""
    rings = []
    for i, (u, xt, vt, xb, vb) in enumerate(stations):
        k = rake[0] if i == 0 else rake[1] if i == len(stations) - 1 else 0.0
        at = vb + min(crease, 0.42 * (vt - vb))
        rings.append([(a, u + k * (vt - v), v) for a, v in ((xt - t, vt), (xt - lip, vt), (xt, vt - lip), (xt - 0.1, at), (xb, vb + foot), (xb - foot, vb), (xb - t, vb))])
    return skin(rings, ["plank_edge", "plank_edge", "plank", "plank_low", "liner", "liner", "core"], "plank_edge", "plank_edge")


def along(path, width, x0, x1, lean):
    """A plate that runs along a way (u, v) on the magazine's left side; its front edge is the bright one, its rear edge lower by `lean`."""
    rings = []
    for i, (u, v) in enumerate(path):
        a, b = path[max(0, i - 1)], path[min(len(path) - 1, i + 1)]
        d = math.hypot(b[0] - a[0], b[1] - a[1])
        n = ((a[1] - b[1]) / d, (b[0] - a[0]) / d)                               # to the front of the magazine
        n = n if n[0] > 0 else (-n[0], -n[1])
        half = width / 2
        rings.append([(x, u + n[0] * o, v + n[1] * o) for x, o in ((x0, half), (x1 - 1.4, half), (x1, half - 1.5), (x1 - lean, -half + 0.5), (x1 - lean - 0.5, -half), (x0, -half))])
    return skin(rings, ["plank_edge", "plank_edge", "plank", "plank_low", "liner", None], "plank_edge", "plank_edge")


def build():
    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag":
            return None if role == "mag" and x1 - x0 < 2 and v1 - v0 > 60 else piece   # its ribs: two long plates take their place
        if part != "body":
            return piece
        if role == "upper" and u1 - u0 > 400:                                  # the shell: a narrow core, the plates give it its width
            side = prism(rect(-331, 240, -90, 40), W, 40, "core")
            roof = prism(rect(-340, 240, 20.5, 40), -40, 40, "liner")
            nose = prism(rect(213, 240, -40, 40), -40, 40, "core")
            under = prism(rect(121.05, 240, -90, -26.5), -40, 40, "core")       # or it lies in one plane with the palm and flickers
            return boolean(piece, [side, side.mirror_x(), roof, nose, under])
        if role == "upper" and v1 > 40:                                        # the rail's bridge stays dark: it is under the sights
            for f in piece.bm.faces:
                f.material_index = MI["deck"]
            return piece
        if role == "small" and u1 - u0 > 70 and v0 < -100:                     # the hoop round the hand: the same, in brighter metal
            return prism(strip([(42, -119), (96, -112), (114, -92), (117, -30)], 6), -6, 6, "gunmetal", c=1.5, rnd=True)
        panel = role in ("cheek", "grip_tex") and (u0 > 100 or u1 < -100)
        knob = role == "small" and x0 > 13 and 30 < u0 < 45
        return None if panel or knob or role == "muzzle" else piece

    g = normal_gun("arc", change)
    B, L = "body", "skin_light"
    port = [prism(rect(-191.5, -108.5, -10.6, 13.8, c=2.5), -40, -10, "core")]
    two = pair(g, port)

    # -- the sheer: a plate on each upper corner, from the butt to the nose. It looks up, so it is what the player sees from the hip.
    U = [-328, -262, -200, -112, 0, 110, 160]
    low = lambda u: 14.6 - 10.0 * (1 - ease(u, -328, -190, 0, 1)) + ease(u, 90, 212, 0, 2.2)
    def sheer(u):
        b, r = low(u), 21.95
        return [(9.6, u, 19.6), (10.4, u, r), (11.3, u, r), (13.6, u, r), (14.9, u, 21.0), (17.95, u, b + 4.0 - ease(u, -328, -190, 0, 1.4)), (16.4, u, b), (W - 0.6, u, b)]
    rings = [sheer(u) for u in U]
    rings.append([(9.6, 207, 19.0), (10.0, 206, 19.6), (10.8, 205.6, 19.4), (13.0, 205, 19.2), (14.0, 204, 18.8), (16.6, 199, 17.9), (16.2, 197, 16.8), (W - 0.6, 197, 16.8)])
    two(B, skin(rings, ["plank_edge", "plank_edge", "plank", "plank_edge", "plank", "plank_low", "liner", "core"], "plank_edge", "plank_edge"))
    # Between them a dark deck with the frames of the hull across it, and a soft pad where the cheek lies.
    for u in range(-52, 100, 19):
        g.add(B, prism(rect(u, u + 4.2, 20.0, 21.6, c=0.6), -9.9, 9.9, "gunmetal"))
    for u in range(134, 200, 13):
        g.add(B, prism(rect(u, u + 4.2, 20.0, 21.2, c=0.6), -9.9, 9.9, "gunmetal"))
    g.add(B, prism([(-322, 20), (-318, 21.9), (-104, 21.9), (-98, 20)], -9.8, 9.8, "cheek", c=0.6))

    # -- three plates under it. Behind the magazine they fan out to the butt, in front they lie close and run to the nose.
    x = lambda u: ease(u, -92, -45, 19.4, 20.8)
    fan = lambda u, a, b: ease(u, -328, -150, b, a)
    R = [-328, -290, -245, -200, -150, -108]
    M = [-104, -92, -60, 20, 80, 114]
    p2 = lambda u: (u, x(u), fan(u, 6.6, -7.0), x(u) - 2.8, fan(u, -6.6, -25.0))
    p3 = lambda u: (u, x(u), fan(u, -9.4, -30.6), x(u) - 2.8, fan(u, -20.9, -51.0))
    ends = (0.0, 0.5)
    for back in ([p2(u) for u in R], [p2(u) for u in (-328, -290, -245, -193)]):      # on the right the port cuts it short
        piece = [course(back), liner(back)]
        g.add(B, *(piece if len(back) == len(R) else [s.mirror_x() for s in piece]))
    mid = [p2(u) for u in M]
    for side in "lr":
        node = f"skin_plate_2{side}"
        for s in (course(mid, rake=ends, lip=1.6), liner(mid, rake=ends), *(rivet(mid[0][3] + 0.2, u, mid[0][4] + 2.9) for u in (-92, -80))):
            g.add(node, s if side == "l" else s.mirror_x())
        g.pivot(node, 0, -100, 0)
    long = [p3(u) for u in (*R, -92, -60, 20, 80, 111)]
    two(B, course(long, rake=ends, lip=1.5))
    two(B, liner(long, rake=ends))
    two(B, rivet(17.8, 92, -17.8), rivet(17.8, 80, -17.8))
    # The lowest run: fixed in the stock, two scales over the magazine that open.
    foot = [(-328, 19.4, -54.0, 17.2, -66.0), (-290, 19.4, -48.6, 17.2, -62.4), (-245, 19.4, -40.6, 17.2, -54.6), (-207, 19.4, -35.0, 17.2, -46.6)]
    keel = [(-328, 18.8, -68.2, 16.4, -79.2), (-233, 18.8, -55.4, 16.4, -79.2), (-207, 18.8, -48.8, 16.6, -61.8)]
    for st in (foot, keel):
        two(B, course(st))
        two(B, liner(st, out=1.6))
    scales = ((4, [(-203, 19.4, -34.0, 17.2, -45.6), (-150, 19.4, -27.6, 17.2, -42.6), (-64.5, 19.4, -24.6, 17.2, -41.6)]),
              (5, [(-203, 18.8, -47.6, 16.8, -59.4), (-150, 18.8, -44.8, 16.8, -59.4), (-74.0, 18.8, -43.8, 16.8, -59.4)]))
    for k, st in scales:
        for side in "lr":
            node = f"skin_plate_{k}{side}"
            for s in (course(st, rake=(0, -0.52)), liner(st, rake=(0, -0.52), out=1.2, t=1.0, back=1.6)):
                g.add(node, s if side == "l" else s.mirror_x())
            g.pivot(node, 15 if side == "l" else -15, -135, (st[0][2] + st[-1][2]) / 2)
    # The frames between the plates, and behind the gills.
    for u in (-306, -268, -230):
        two(B, prism([(u, 14), (u + 3.6, 14), (u + 3.6, -72), (u, -72)], W - 0.4, 16.8, "liner", c0=0, c1=0.6))
    for u in (-88, -40, 8, 56, 100):
        two(B, prism(rect(u, u + 3.4, -19.6, 13.4), W - 0.4, 16.4, "liner", c0=0, c1=0.6))
    # The port has a frame of its own.
    frame = boolean(prism(rect(-189.5, -110.5, -9.2, 12.9, c=2.5), 11, 18.0, "gunmetal", c0=0, c1=1.2), [prism(rect(-181.7, -118.3, -5.7, 11.7, c=2), 0, 40, "inside")])
    g.add(B, frame.mirror_x())

    # -- the lit line: in the groove under the sheer, from the magazine to the nose.
    level = lambda u: 7.2 + ease(u, 96, 208, 0, 3.2)
    line = [(u, x(u) - 2.7 - ease(u, 108, 132, 0, 1.0), level(u)) for u in (-102, -60, 20, 96)] + [(u, 17.0, level(u)) for u in (132, 160)] + [(204, 16.2, level(204))]
    s = channel(line)
    g.add(L, s, s.mirror_x())
    s = backlight([(-98, W + 0.7, -2.0), (118, W + 0.7, -2.6)], low=4.0, high=11.0)
    t = backlight([(-196, W + 0.5, -43.0), (-88, W + 0.5, -41.0)], low=15.0, high=13.0)
    g.add("skin_light_in", s, s.mirror_x(), t, t.mirror_x())

    # -- fore-end: on the left the front handle runs between two lips, on the right the plate goes on. Two plates where the hand lies.
    g.add(B, prism([(127, 4.6), (212, 4.6), (206, 7.4 + 2.2), (160, 8.4), (127, 7.2)], W - 0.4, 17.6, "gunmetal", c0=0, c1=0.7))
    g.add(B, prism(rect(127, 214, -5.0, -2.6), W - 0.4, 17.6, "gunmetal", c0=0, c1=0.7))
    right = [(127, 19.1, 6.8, 17.0, -5.2), (160, 19.1, 7.8, 17.0, -4.6), (205, 17.6, 10.0, 16.0, 0.0)]
    g.add(B, course(right, rake=(0.5, -0.8)).mirror_x(), liner(right, rake=(0.5, -0.8), out=0.8).mirror_x())
    f1 = [(121, 19.1, -7.0, 17.4, -17.6), (165, 19.1, -7.0, 17.4, -17.2), (219, 18.2, -4.6, 16.4, -13.4)]
    two(B, course(f1, rake=(0.45, -0.8)))
    two(B, liner(f1, rake=(0.45, -0.8), out=1.0))
    # The palm lies in a shell of bone, with a rough field on each side.
    palm = lambda u, w, top: (u, [(w, top), (18.7 - (17.4 - w), -24.4), (15.2, -28.0), (-15.2, -28.0), (-18.7 + (17.4 - w), -24.4), (-w, top)])
    g.add(B, loft([palm(121, 15.8, -17.6), palm(123, 17.4, -17.4), palm(200, 17.4, -17.2), palm(211, 15.4, -16.6)], "grip"))
    two(B, prism([(136, -19.4), (196, -19.4), (190, -23.6), (140, -23.6)], 17.4, 19.0, "grip_tex", c0=0, c1=0.6))
    two(B, rivet(17.7, 133, -14.4), rivet(17.7, 143, -14.4))
    # -- nose: a bright bulkhead that holds the tips, and two sleeves over the root of the barrel.
    sec = lambda w, t, b, c: [(w, t - c), (w, b + c), (w - c, b), (-w + c, b), (-w, b + c), (-w, t - c), (-w + c, t), (w - c, t)]
    g.add(B, loft([(209, sec(15.0, 17.6, -27.0, 4)), (212, sec(15.8, 16.0, -27.0, 4)), (222, sec(15.0, 11.4, -25.0, 4)), (223.4, sec(14.0, 10.4, -23.6, 4))], "gunmetal"))
    g.add(B, loft([(222.8, sec(12.6, 10.2, -20, 4)), (229, sec(11.6, 8.6, -14, 4))], "liner"))
    prof, mats = [(226, 10.4)], []
    for a, n in ((229, 21), (252, 17)):
        prof += [(a, 10.4), (a + 0.4, 11.3), (a + n, 11.8), (a + n + 0.9, 11.2), (a + n + 0.9, 10.4)]
        mats += ["core", "plank", "plank", "plank_edge", "plank_edge"]
    g.add(B, lathe("u", 0, 0, prof, 18, "plank", mats=mats[:len(prof) - 1] + ["core"], caps=False))

    # -- muzzle: the old box in three courses, each standing over the next. Same length and bore.
    octagon = lambda k: [(a * k, b * k) for a, b in ((13, 8), (13, -8), (8, -12.5), (-8, -12.5), (-13, -8), (-13, 8), (-8, 12.5), (8, 12.5))]
    bore = [lathe("u", 0, 0, [(356, 5.2), (400, 5.2)], 14, "cavity")]
    g.add(B, boolean(loft([(345, octagon(0.80)), (394.3, octagon(0.80))], "core"), bore))
    for a in (344.0, 362.0, 380.0):
        slots = [prism(slant(rect(a + 4.2, a + 9.4, -5.4, 5.4, c=1.2), -0.45, 0), 10.6, 20, "core")]
        g.add(B, boolean(loft([(a, octagon(0.86)), (a + 1.0, octagon(0.94)), (a + 13.0, octagon(1.065))], "gunmetal"), [*bore, *slots, slots[0].mirror_x()]))
        g.add(B, boolean(loft([(a + 13.0, octagon(1.065)), (a + 14.0, octagon(0.99)), (a + 14.2, octagon(0.80))], "plank_edge"), bore))
    g.add(B, boolean(loft([(394.2, octagon(0.80)), (394.8, octagon(0.92)), (396, octagon(0.86))], "plank_edge"), bore))

    # -- magazine: two plates run down each side along its bend, the front one over the rear one.
    way = [(-160.5, -66), (-159, -92), (-154.5, -121), (-148.6, -147.5)]
    g.add("part_mag", *(p for s in (along([(u + 6.4, v) for u, v in way], 13.6, 9.0, 10.6, 0.3), along([(u - 7.4, v + 1.4) for u, v in way], 13.6, 9.0, 10.25, 0.35)) for p in (s, s.mirror_x())))
    return g
