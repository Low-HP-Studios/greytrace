"""The Lancer in Strake: all of it goes by threes, as its burst does. Three short plates a side, each with a light of its own."""

from make_review_guns import boolean, lathe, prism, rect

from gun_collections.shapes import backlight, channel, liner, normal_gun, plank, skin
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (-30, -62),
    "stretches": [
        {"name": "receiver", "u": (-76, 154), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 16.5},
        {"name": "muzzle", "u": (159, 173), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
}
FREE = [
    {"name": "charging knob", "u": (10, 64), "v": (16.1, 27.3), "x": (15.5, 28)},
    {"name": "charging slot", "u": (8, 66), "v": (18.2, 25.4), "x": (13.6, 28)},
    {"name": "ejection port", "u": (18, 58), "v": (10.0, 23.0), "x": (-30, -13.6)},
]

# One plate and one light for each shot of a burst; the look cuts the line at the same places.
START, STEP = -62, 70


def _vents():
    """Three vents over the front plate, where the normal gun has its three ports."""
    return [prism([(u, 18.4), (u + 7, 18.4), (u + 11.5, 23.2), (u + 4.5, 23.2)], 12.6, 30, "core") for u in (94, 108, 122)]


def _top(u, k, low):
    """Height of plate k's upper edge; the line lies on it and the bay in the receiver follows it."""
    return (5.0 + 3.4 * (u - START - STEP * k) / STEP) if low else (8.4 + 6.4 * (u - START - STEP * k) / STEP)


def _bay(k, low):
    a, b = START + STEP * k, START + STEP * (k + 1)
    ends = (a - (3 if k == 0 else 0.01), b + (2.5 if k == 2 else 0.01))
    return prism([(ends[0], 1.0), (ends[0], _top(a, k, low) + 3.3), (ends[1], _top(b, k, low) + 3.3), (ends[1], 1.0)], 11.2, 30, "core")


def build():
    B, M = "body", "part_mag"

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == B and role == "upper" and u1 - u0 > 200:                    # the receiver: three stepped bays a side for the plates and the lines
            cuts = [_bay(k, False) for k in range(3)] + [_bay(k, k == 1).mirror_x() for k in range(3)]
            cuts += _vents() + [vent.mirror_x() for vent in _vents()]
            shelf = prism([(-71, 25.5), (160, 25.5), (160, 31), (-71, 31)], 11.4, 30, "core")
            return boolean(piece, cuts + [shelf, shelf.mirror_x()])
        if part == B and role == "frame" and u1 - u0 > 180:                    # its front: a step in for the keel plate
            side = prism([(70, 0.4), (147, 0.4), (147, -11.4), (77, -11.4)], 10.6, 30, "core")
            return boolean(piece, [side, side.mirror_x()])
        if part == B and (role == "grip_tex" and u0 > 60 or role == "small" and u1 < -60 or role == "barrel" and u1 > 170):
            return None
        if part == M and role == "barrel" and u1 - u0 > 50:                    # a trough for three shingles
            trough = prism([(-37.5, -58), (-15.5, -58), (-35.0, -120.5), (-57.0, -120.5)], 7.9, 20, "core", c0=0)
            return boolean(piece.set_mat("mag"), [trough, trough.mirror_x()])
        return piece

    g = normal_gun("lancer", change)
    both_sides = pair(g)

    # -- receiver: a long plate along the rail, with the bright edge the player looks down on.
    roof = [(u, 13.0, 29.9, 15.2, 25.7) for u in (-69, 0, 80, 146)]
    both_sides(B, plank(roof, t=2.0, lip=0.9, foot=0.5, rake=(0.1, 1.1)))
    # A flush cover over the old ports.
    cover = prism([(77, 4), (77, 21), (80.5, 24.6), (147, 24.6), (150, 21), (150, 4)], 11.8, 14.0, "gunmetal", c0=0, c1=0.5)
    both_sides(B, boolean(cover, _vents() + [_bay(k, False) for k in (1, 2)]))
    # Three plates, each with its rear edge standing over the front of the one behind it, and each climbing toward the muzzle.
    # On the right the one in the middle stays under the port.
    for k in range(3):
        a = START + STEP * k
        for side in "lr":
            low = side == "r" and k == 1
            foot = 1.2 if low else 3.0
            top = lambda u: _top(u, k, low)
            end = a + STEP + (2 if k < 2 else 1)
            us = (a + 1, a + 24, a + 48, end)
            wide = lambda u: 16.4 - 2.2 * (u - a) / STEP
            st = [(u, wide(u), top(u), wide(u) - 1.4, 2.0 + foot * (u - a) / STEP) for u in us]
            node = f"skin_plate_{k + 1}{side}"
            piece = plank(st, t=2.6, lip=1.0, low=0.4, foot=0.6, rake=(-0.55, -0.5))
            under = liner(st, t=1.0, out=0.9, back=2.6, rake=(-0.55, -0.5))
            line = [(u, wide(u) - 1.1, top(u) + 0.35) for u in (a + 5, a + 24, a + 48, a + STEP - 3)]
            glow = channel(line, line=1.5, wall=1.0)
            inner = backlight([(a + 10, 11.5, top(a + 10) - 2.6), (a + STEP - 2, 11.5, top(a + STEP) - 3.4)], low=3.4, high=2.2, line=1.8)
            for name, s in ((node, piece), (node, under), ("skin_light", glow), ("skin_light_in", inner)):
                g.add(name, s if side == "l" else s.mirror_x())
            g.pivot(node, 0, a + 2, 6)

    # -- rear: three plates over each other, seen all the time from the hip.
    g.add(B, prism(rect(-72.0, -69, 3.6, 26.4, c=2), -11.0, 11.0, "liner", c=0.6))
    slat = lambda u, half, low, high: [(-half, u, high), (half, u, high), (half - 0.8, u, low), (-half + 0.8, u, low)]
    for i in range(3):
        a, half = 5.0 + 7.0 * i, 8.4 + 0.5 * i
        g.add(B, skin([slat(-71.8, half, a, a + 5.9), slat(-73.4 - 0.2 * (i == 0), half - 0.2, a + 0.2, a + 5.7)], ["plank_edge", "plank_low", "plank_low", "plank_low"], "liner", "plank"))
        g.add(B, skin([slat(-73.2, half - 0.1, a + 4.8, a + 5.9), slat(-73.9, half - 0.3, a + 5.0, a + 5.7)], ["plank_edge"] * 4, "liner", "plank_edge"))

    # -- frame: a keel plate under the receiver, drawn up to the muzzle.
    both_sides(B, plank([(75, 13.5, -0.4, 12.4, -10.6), (145.5, 12.9, -0.4, 12.0, -6.6)], t=2.8, lip=0.9, foot=0.5, rake=(0.6, -0.7)))
    # -- muzzle: two rings that overlap. Same length and bore.
    prof = [(156, 7.4), (159, 7.4), (159.6, 8.2), (164.4, 8.7), (165.2, 8.0), (165.2, 6.9), (166.4, 6.9), (167, 7.6), (170.6, 8.2), (172, 7.2), (172, 4.6), (156, 4.6), (156, 0)]
    mats = ["liner", "core", "gunmetal", "plank_edge", "core", "core", "core", "gunmetal", "plank_edge", "plank_edge", "cavity", "cavity"]
    g.add(B, lathe("u", 0, 14, prof, 20, "gunmetal", mats=mats))

    # -- magazine: three shingles in its trough, one plate on its floor.
    back = lambda v: -57.0 + (v + 120.5) * 0.3125
    for i in range(3):
        a, b = -61.0 - 20.0 * i, -61.0 - 20.0 * i - 18.0
        row = lambda xs, drop=0.0: [(xs[0], back(a - drop) + 1.4, a - drop), (xs[0], back(a - drop) + 20.4, a - drop + 3), (xs[1], back((a + b) / 2) + 20.4, (a + b) / 2 + 3),
                                    (xs[2], back(b) + 20.4, b + 3), (xs[2], back(b) + 1.4, b), (xs[1], back((a + b) / 2) + 1.4, (a + b) / 2)]
        both_sides(M, skin([row((7.4, 7.4, 7.4)), row((9.0, 9.1, 8.4)), row((9.7, 9.3, 8.5), 1.0)], ["plank_edge", "liner", "liner", "liner", "liner", "liner"], "core", "plank"))
    return g
