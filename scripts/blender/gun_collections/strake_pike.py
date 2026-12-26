"""The Pike in Strake: a lance. Two long plates a side stand off the round receiver and run out along the barrel, over a keel of bone."""

from make_review_guns import boolean, lathe, loft, prism, rect, slant

from gun_collections.lapped import lapped, lapped_beam
from gun_collections.shapes import backlight, channel, ease, liner, normal_gun, plank, rivet
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (33, -88),
    "stretches": [
        {"name": "stock", "u": (-341, -12), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (-8, 208), "out": 3.0, "up": 0.05, "down": 0.05},
        {"name": "fore-end", "u": (214, 391), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "barrel", "u": (394, 598), "out": 3.0, "up": 0.05, "down": 0.05},
        {"name": "muzzle", "u": (601, 651), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
}
FREE = [
    {"name": "bolt handle", "u": (-80, 15.6), "v": (-5.8, 5.8), "x": (-60, -16)},
    {"name": "ejection port", "u": (104, 170), "v": (-4, 3), "x": (-40, -16.2)},
]


def build():
    held = {}

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag" and role == "mag" and v0 < -73:                  # a bed in each side for one plate
            bed = prism([(136, -50), (182.5, -47.5), (183, -64.5), (137, -68)], 8.9, 20, "core")
            return boolean(piece, [bed, bed.mirror_x()])
        if part != "body":
            return piece
        if role == "stock":
            held["stock"] = piece
            return None
        if role == "barrel":
            return piece.set_mat("gunmetal")                                   # from the hip most of what is seen between the plates
        if role in ("cheek", "muzzle") or role == "grip_tex" and u0 > 200:
            return None
        return piece

    g = normal_gun("pike", change)
    B, L = "body", "skin_light"
    # The way of the bolt's handle, and the port, on the right.
    port = [prism(rect(-90, 17.5, -7, 40), -40, 0, "core"), prism(rect(102.5, 171.5, -6, 40), -40, 0, "core")]
    two = pair(g, port)

    # -- the old one-piece stock: its lower half is the keel, bone from the grip to the tip; its upper half a narrow dark core.
    old = held["stock"]
    keel = boolean(old, [prism(rect(-9, 400, -140, -19.5), -30, 30, "grip")], op="INTERSECT").set_mat("grip")
    g.add(B, keel)
    g.add(B, boolean(old, [prism(rect(-9, 390, -20, 20), -13.4, 13.4, "core")], op="INTERSECT").set_mat("core"))

    # -- the two plates. The upper one is a wall beside the round receiver, the lower one carries the line. Both run out along the barrel.
    U = [-4, 60, 130, 200]
    out = lambda u, a, b: ease(u, 200, 500, a, b)
    x1 = lambda u: ease(u, 190, 214, 18.4, 16.4) if u < 300 else ease(u, 300, 500, 16.4, 13.4)
    x2 = lambda u: ease(u, 0, 36, 17.6, 18.8) if u < 150 else ease(u, 190, 214, 18.8, 16.8) if u < 300 else ease(u, 300, 460, 16.8, 13.8)
    top1 = lambda u: ease(u, 190, 214, 14.6, 13.6) if u < 230 else ease(u, 230, 400, 13.6, 11.2)
    foot1 = lambda u: ease(u, 210, 520, 3.6, 5.2)
    top2 = lambda u: ease(u, 230, 470, -5.0, 3.4)
    foot2 = lambda u: ease(u, 230, 440, -20.4, -5.0)
    one = lambda us: [(u, x1(u), top1(u), x1(u) - 1.8, foot1(u)) for u in us]
    low = lambda us: [(u, x2(u), top2(u), x2(u) - 2.0, foot2(u)) for u in us]
    F = [214, 250, 300, 350, 394, 440]
    tip = -1.1
    # Upper: a fixed piece in front and behind; in the middle the left one opens in a reload, the right one is the lid of the port.
    two(B, lapped(one([-5, 26]), rake=(0.3, 0)), True)
    two(B, lapped(one([172.5, 200, *F, 500, 548]), rake=(0, tip)))
    wing = one([27.2, 100, 171.3])
    pins = [rivet(18.2, u, 6.0) for u in (36, 162)]
    g.add("skin_plate_2l", lapped(wing), *pins)
    g.pivot("skin_plate_2l", 17.2, 100, 14.4)
    two_r = lapped(one([27.2, 101.3])).mirror_x()
    g.add(B, two_r)
    g.add("skin_plate_1r", lapped(one([102.5, 171.3])).mirror_x(), *[rivet(18.2, u, 6.0).mirror_x() for u in (110, 163)])
    g.pivot("skin_plate_1r", -17.2, 137, 14.4)
    # Lower.
    main = lapped(low([-7, *U[1:], *F, 484]), rake=(0.3, tip))
    two(B, main, True)
    two(B, liner(low([-5, *U[1:], *F, 484]), rake=(0.3, tip), out=0.9, back=2.2, grow=(0, 5)), True)
    for u in (190, 203):
        two(B, rivet(x2(u) - 1.6, u, foot2(u) + 3.0))
    line = [(u, max(x2(u) - 1.2, 17.3) if u < 207 else x2(u) - 1.2, top2(u) + 0.4) for u in (14, *U[1:], 206, *F, 484)]      # its glow stays outside the round receiver
    s = channel(line)
    g.add(L, s, boolean(s.mirror_x(), port))
    s = backlight([(29, 16.3, 5.0), (170, 16.3, 5.0)], low=4.5, high=6.5)      # behind the left one: seen only when it is open
    g.add("skin_light_in", s)

    # -- the frames of the hull along the barrel, and a deck between barrel and keel.
    for u in (212, 252, 292, 332, 372, 412, 452):
        w, t, b = x1(u) - 1.6, top1(u) - 1.6, top2(u)                              # behind the line they step back, or they would cut it
        f = [(w - 3, t), (w, t - 3), (w, b + 4.6), (x2(u) - 4.6, b + 2.6), (x2(u) - 4.6, b - 3), (x2(u) - 7, foot2(u) + 2)]
        g.add(B, loft([(u, f + [(-x, v) for x, v in reversed(f)]), (u + 3.4, f + [(-x, v) for x, v in reversed(f)])], "liner"))
    g.add(B, loft([(388, [(12, -5), (12, -13), (-12, -13), (-12, -5)]), (470, [(10, 0), (10, -5), (-10, -5), (-10, 0)])], "core"))

    # -- stock: the plates part toward the butt, one long gap between them.
    trough = [lathe("u", 0, 0, [(-96, 11.2), (0, 11.2)], 18, "inside"), prism(rect(-96, 2, 0, 30), -11.2, 11.2, "inside"), prism(rect(-58, 17, -5.5, 30, c=2), -30, -6, "inside")]
    s1 = [(-8, 15.9, -4.6, 15.4, -15.6), (-40, 15.9, 1.4, 15.0, -14.6), (-92, 15.9, 9.6, 14.8, -12.8), (-121, 15.8, 19.6, 14.6, -12.4), (-190, 15.6, 21.4, 14.4, -14.0), (-329, 15.2, 21.4, 14.2, -20.0)]
    s2 = [(-14, 15.6, -17.4, 14.8, -36.0), (-34, 15.6, -17.4, 14.6, -40.4), (-160, 15.4, -28.0, 14.4, -63.6), (-296, 15.2, -47.0, 14.2, -108.0), (-329, 15.2, -51.0, 14.2, -109.6)]
    g.add(B, boolean(lapped_beam(s1, rake=(0, 0)), trough))
    slots = [prism(slant(rect(u, u + 9, -92, -62, c=2.4), 0.35, -77), -30, 30, "liner") for u in (-310, -292, -274)]
    g.add(B, boolean(lapped_beam(s2, rake=(0, 0)), slots))
    g.add(B, prism([(-122, 19), (-128, 23.9), (-300, 23.9), (-312, 20.4), (-300, 18), (-128, 17)], -13.4, 13.4, "cheek", c=1.6, rnd=True))
    spine = [(-6, -10), (-6, -30), (-60, -34), (-128, -46), (-140, -24), (-128, -4), (-60, -8)]
    g.add(B, prism(spine, -10.5, 10.5, "core", c=0.6))
    for a in (-208, -262):                                                       # struts across the gap
        g.add(B, prism([(a, -8), (a + 7, -8), (a + 1, -60), (a - 6, -60)], -6.4, 6.4, "liner", c=0.8))
    g.add(B, prism([(-314, 18), (-331, 18), (-331, -108), (-322, -106), (-314, -60)], -13.6, 13.6, "liner", c=1.0))
    for u, v in ((-24, -10.4), (-38, -8.6), (-26, -30.6), (-40, -32.6)):
        two(B, rivet(15.3 if v > -20 else 15.0, u, v, r=1.7), True)

    # -- the well: a cheek on each side that gives way to the magazine, and one plate on the magazine itself.
    for side in "lr":
        s = plank([(127, 16.9, -24.0, 15.6, -43.6), (187, 16.9, -21.6, 15.6, -43.6)], t=2.0, rake=(-0.12, 0.12))
        g.add(f"skin_plate_3{side}", s if side == "l" else s.mirror_x())
        g.pivot(f"skin_plate_3{side}", 15.6 if side == "l" else -15.6, 157, -23)
    s = plank([(137.2, 10.35, -51.4, 9.6, -66.4), (181.8, 10.35, -49.2, 9.6, -64.0)], t=1.4, lip=0.8, foot=0.4, rake=(-0.03, -0.03))
    two("part_mag", s)

    # -- muzzle: one long shell with three slanted gills a side between two bright rings. Same length and bore.
    prof = [(596, 11.0), (597, 12.2), (601.4, 12.2), (602, 11.6), (605, 11.6), (605.6, 14.6), (607, 15.2), (640, 15.8), (642, 14.6), (642, 12.8), (644.6, 12.8), (644.6, 14.4), (648.6, 14.4), (650, 13.0), (650, 5), (620, 5), (620, 0)]
    mats = ["plank_edge"] * 3 + ["core", "core", "plank_edge", "gunmetal", "plank_edge", "core", "core", "plank_edge", "plank_edge", "plank_edge", "plank_edge", "cavity", "cavity", "cavity"]
    shell = lathe("u", 0, 0, prof, 24, "gunmetal", mats=mats)
    gills = [prism(slant(rect(u, u + 5.4, -9, 9, c=1.4), 0.35, 0), 6.5, 30, "core") for u in (612, 621, 630)]
    gills += [s.mirror_x() for s in gills] + [prism(slant(rect(u, u + 5.4, -6, 6, c=1.4), 0.0, 0), 6.5, 30, "core").rot_u(90, 0) for u in (612, 621, 630)]
    g.add(B, boolean(shell, gills))
    for u in (560, 580):
        g.add(B, lathe("u", 0, 0, [(u, 11.4), (u + 0.6, 12.4), (u + 4, 12.4), (u + 4.6, 11.4)], 18, "plank_edge"))
    return g
