"""The Grinder in Strake: a barge. Broad plates over a tall flank, round the shroud a hull of three plates on open frames with the
barrel lying in it. The two on its shoulders open with the top cover."""

import math

from make_review_guns import band, boolean, lathe, loft, prism, rect, slant

from gun_collections.lapped import folded, lapped, lapped_beam
from gun_collections.shapes import P, Solid, channel, normal_gun, rivet, skin
from gun_collections.strake import pair

# See check_collection.py. Belt and knob stand further out than any plate, so FREE is what keeps the plates off them.
LIMITS = {
    "origin": (28, -94),
    "stretches": [
        {"name": "stock", "u": (-272, -24), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver, rear", "u": (-18, 50), "out": 3.0, "up": 0.05, "down": 0.05},
        {"name": "receiver, front", "u": (214, 260), "out": 3.0, "up": 3.0, "down": 0.05},
        {"name": "shroud", "u": (274, 555), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "barrel", "u": (612, 676), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "muzzle", "u": (680, 740), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
}
FREE = [
    {"name": "belt, side", "u": (99, 165), "v": (-48, 12.4), "x": (30, 60)},
    {"name": "belt, over the edge", "u": (99, 165), "v": (12.5, 18), "x": (27.2, 60)},
    {"name": "belt, in the tray", "u": (99, 165), "v": (25.4, 36.9), "x": (3, 60)},
    {"name": "charging knob", "u": (149, 209), "v": (-4.5, 10.5), "x": (-60, -24.2)},
    {"name": "ejection port", "u": (108, 172), "v": (-23, -5), "x": (-60, -24.2)},
]

# Two bright rings on the barrel, each in a groove of its own: the barrel is as thick as they are.
RINGS = (622, 632)


def build():
    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag" and v0 > -115 and x0 > 38:                         # the hub of the drum
            return piece.set_mat("core")
        if part == "part_mag" and role == "mag":                                  # a bed in its right side for a second ring of blades
            return boolean(piece, [lathe("x", 140, -98, [(-19, 24.0), (-15.7, 24.0), (-15.7, 45.0), (-19, 45.0), (-19, 24.0)], 40, "core", caps=False)])
        if part == "part_cover" and role == "knob" and abs(x0) > 20:              # its ribs: the plates lie there
            return None
        if part != "body":
            return piece
        if role in ("handguard", "muzzle", "stock") or role == "grip_tex" and u0 < -100:
            return None
        if role == "small" and v1 - v0 < 6.5 and u1 - u0 < 6.5 and x1 > 24:       # pins under the plates
            return None
        if role == "barrel":
            return boolean(piece.set_mat("gunmetal"), [band(0, u - 1, u + 6.6, 15.2, 25, 20, "core") for u in RINGS])
        return piece

    g = normal_gun("grinder", change)
    B, L, C = "body", "skin_light", "part_cover"
    two = pair(g)
    EDGE = ["plank_edge", "plank", "plank", "liner", "plank_low", "liner"]

    # -- receiver, left and right: a row under the top edge, one in the middle, one along the belly.
    def row(u0, u1, xt, vt, xb, vb, rake):
        return lapped([(u0, xt, vt, xb, vb), (u1, xt, vt, xb, vb)], t=2.6, lip=1.4, step=1.0, rake=rake)

    g.add(B, row(-18, 88, 26.6, 38.4, 25.0, 15.6, (0, 0.32)))
    g.add(B, row(-18, 204, 26.6, 38.4, 25.0, 15.6, (0, 0.32)).mirror_x())
    over = [(7.5, 42.2), (9, 42.2), (23.4, 42.2), (26.8, 38.8), (26.7, 24.0), (25.8, 23.7), (25.2, 15.6)]
    MATS = ["plank_edge", "plank", "plank_edge", "plank", "liner", "plank_low"]
    left = folded([(214, over), (261, over)], MATS, t=2.4, rake=(0.32, 0))
    # On the right it is the same one; on the left the tray for the belt ends the row at 174.
    two(B, left)
    g.add(B, row(176, 212.5, 26.6, 38.4, 25.0, 15.6, (-0.1, 0.32)))
    for a, b in ((-18, 58), (214.5, 261)):                                       # between them, on the right, the way of the charging knob
        two(B, row(a, b, 26.8, 11.4, 25.2, -6.6, (0, 0)))
    g.add(B, row(59.2, 213.3, 26.8, 11.4, 25.2, -6.6, (0, 0)))
    belly = [(-18, 26.6, -23.4, 25.0, -39.4), (30, 26.6, -23.4, 25.0, -42.0), (46, 26.6, -23.4, 25.0, -43.4), (246, 26.6, -23.4, 25.0, -43.4), (262, 26.6, -23.4, 25.0, -34.6)]
    deep = belly[2][1:]
    two(B, lapped(belly[:3] + [(92, *deep)], t=2.6, lip=1.4, step=1.0, rake=(0, -0.3)))
    two(B, lapped([(190, *deep)] + belly[3:], t=2.6, lip=1.4, step=1.0, rake=(-0.3, 0)))
    for side in "lr":                                                            # in the middle one that gives way to the box
        s = lapped([(93.4, *deep), (188.6, *deep)], t=2.6, lip=1.4, step=1.0, rake=(-0.3, -0.3))
        g.add(f"skin_plate_3{side}", s if side == "l" else s.mirror_x())
        g.pivot(f"skin_plate_3{side}", 24.4 if side == "l" else -24.4, 141, -23.6)
    for u, v in ((-8, 30), (6, 30), (-8, -33), (6, -33), (240, 30), (252, 30)):
        two(B, rivet(25.9 if v > 0 else 25.5, u, v, r=2.0, h=1.0))

    # -- the light: under the top row and the shoulder of the shroud, past the bulkhead without a break.
    s = channel([(-6, 26.3, 12.0), (261, 26.3, 12.0), (274, 28.9, 11.2), (566, 28.9, 11.2)], line=1.9)
    g.add(L, s, s.mirror_x())

    # -- the cover: one plate a side, bent over its edge. It is a piece of the cover and goes up with it.
    lid = [(12.2, 57.4), (13.6, 57.4), (21.4, 57.4), (24.4, 54.2), (24.3, 47.0), (23.6, 46.8), (23.4, 41.4)]
    two(C, folded([(27, lid), (198, lid)], MATS, t=1.8, rake=(0.2, -0.3)))
    for u in (40, 184):
        two(C, lathe("v", 17.4, u, [(56.8, 2.0), (57.9, 1.8), (57.9, 0)], 6, "plank_edge", caps=False))

    # -- shroud: frames first. Everything stays inside the old octagon, whose corners are (12, 30) and (30, 12).
    octagon = lambda d: [(12 - d * 0.4, 30 - d), (30 - d, 12 - d * 0.4), (30 - d, -12 + d * 0.4), (12 - d * 0.4, -30 + d), (-12 + d * 0.4, -30 + d), (-30 + d, -12 + d * 0.4), (-30 + d, 12 - d * 0.4), (-12 + d * 0.4, 30 - d)]
    bore = lathe("u", 0, 0, [(250, 19.4), (640, 19.4)], 20, "inside")
    ring = lambda a, b, d, mat: boolean(loft([(a, octagon(d + 0.8)), (a + 0.8, octagon(d)), (b - 0.8, octagon(d)), (b, octagon(d + 0.8))], mat), [bore])
    g.add(B, ring(270, 280, 0.0, "gunmetal"), ring(568, 610, 0.0, "gunmetal"))
    for u in range(312, 560, 40):
        g.add(B, ring(u, u + 6, 2.8, "gunmetal"))
    ridge = [(4.4, 24.5), (4.4, 27.6), (3.2, 28.8), (-3.2, 28.8), (-4.4, 27.6), (-4.4, 24.5)]                 # a ridge over the frames: from the hip it is the light in the gap
    g.add(B, skin([[(x, u, v) for x, v in ridge] for u in (279, 569)], ["plank_edge", "plank_edge", "gunmetal", "plank_edge", "plank_edge", "liner"], "gunmetal"))
    walls = [(22.6, 18.0), (26.4, 13.6), (26.4, -11.0), (11.8, -26.0)]            # the dark wall behind the lower plates
    two(B, folded([(278, walls), (570, walls)], ["liner"] * 3, t=1.2, back="inside"))
    # Shoulder: a fixed piece at each end, and a long one in the middle that opens. Two courses with a bright edge between
    # them: from the hip this is most of the gun, and as one face it looked plainer than all the others. The edges lie flat, or they fade into the plate (SHARP_DEG).
    top = [(11.6, 28.7), (13.2, 28.6), (17.1, 24.7), (16.9, 23.3), (18.6, 23.2), (22.4, 19.4), (21.6, 18.9), (27.6, 13.4)]
    two_rows = ["plank_edge", "plank", "liner", "plank_edge", "plank", "liner", "plank_low"]
    low = ["plank_edge", "plank", "liner", "plank_low"]
    two(B, folded([(281, top), (326, top)], two_rows, rake=(0, -0.5), back="core"))
    two(B, folded([(518, top), (567, top)], two_rows, rake=(-0.5, 0), back="core"))
    for side in "lr":
        s = folded([(327.6, top), (516.4, top)], two_rows, rake=(-0.5, -0.5), back="core")
        g.add(f"skin_plate_2{side}", s if side == "l" else s.mirror_x())
        g.pivot(f"skin_plate_2{side}", 11.8 if side == "l" else -11.8, 422, 28.6)
    # Behind it a wall that is lit once it is open.
    wall = [(13.4, 25.0), (24.6, 13.8)]
    two(B, folded([(320, wall), (524, wall)], ["liner"], t=1.0, back="inside"))
    s = Solid()
    at = lambda k, off=0.25: (wall[0][0] + (wall[1][0] - wall[0][0]) * k + off, wall[0][1] + (wall[1][1] - wall[0][1]) * k + off)
    for a, b, mat in ((0.08, 0.42, "glow"), (0.42, 0.58, "light"), (0.58, 0.96, "glow")):
        (x0, v0), (x1, v1) = at(a), at(b)
        s.face([P(x0, 332, v0), P(x1, 332, v1), P(x1, 512, v1), P(x0, 512, v0)], mat)
    s.finish()
    g.add("skin_light_in", s, s.mirror_x())
    # Flank, with slanted gills near its front, and the belly.
    gills = [prism(slant(rect(u, u + 9, -8.6, 5.0, c=2.4), 0.5, -2), 20, 40, "liner") for u in (470, 492, 514, 536)]
    flank = lapped([(281, 29.95, 9.8, 28.2, -11.6), (567, 29.95, 9.8, 28.2, -11.6)], t=2.6, lip=1.4, step=0.9, back=False)
    two(B, boolean(flank, gills))
    under = [(28.6, -13.0), (27.4, -14.4), (20.4, -21.4), (19.7, -21.0), (13.4, -27.9)]
    two(B, folded([(281, under), (556, under)], low, t=1.6))
    g.add(B, prism([(281, -30), (558, -30), (552, -26.6), (281, -26.6)], -11.6, 11.6, "grip", c=1.4))      # the keel the hand lies on

    # -- barrel and muzzle: three bells in each other. Same length, same bore.
    for u in RINGS:
        g.add(B, lathe("u", 0, 0, [(u, 15.0), (u + 0.6, 16.2), (u + 5, 16.2), (u + 5.6, 15.0)], 20, "plank_edge"))
    prof = [(679, 14.0), (680.2, 16.6), (682.2, 16.6), (683, 15.6), (683, 12.0), (690, 12.0), (690.6, 13.4), (705, 15.6), (706, 14.6), (706, 13.8), (708, 13.8), (708.6, 15.4), (722, 17.6), (723, 16.6), (723, 15.8), (725, 15.8), (725.6, 17.6),
            (737, 20.2), (740, 19.4), (740, 9.5), (704, 6.5), (704, 0)]
    mats = ["plank_edge", "plank_edge", "plank_edge", "core", "core", "plank_edge", "plank", "plank_edge", "core", "core", "plank_edge", "plank", "plank_edge", "core", "core", "plank_edge", "plank", "plank_edge", "plank_edge", "cavity", "cavity"]
    g.add(B, lathe("u", 0, 0, prof, 24, "plank", mats=mats))

    # -- stock: two heavy beams on a dark core with frames, inside the old outline: it lies against the ribs.
    s1 = [(-21, 13.6, 33.4, 12.4, 7.0), (-110, 13.6, 32.2, 12.4, 4.6), (-242, 13.6, 29.4, 12.4, -5.0)]
    s2 = [(-21, 13.4, -10.4, 12.2, -39.2), (-90, 13.4, -12.4, 12.2, -39.4), (-150, 13.4, -20.0, 12.2, -57.0), (-242, 13.4, -36.0, 12.2, -87.0)]
    two_beams = [lapped_beam(q, lip=1.4, step=1.0, rake=(0, 0)) for q in (s1, s2)]
    g.add(B, *two_beams)
    g.add(B, prism([(-66, 32.0), (-74, 33.7), (-216, 31.0), (-226, 28.0), (-216, 27), (-74, 30)], -8.4, 8.4, "cheek", c=1.2))
    g.add(B, prism([(-21, 20), (-244, 16), (-244, -60), (-150, -36), (-21, -26)], -9.2, 9.2, "core"))
    for u, a, b in ((-60, 8, -14), (-104, 7, -18), (-148, 4, -24), (-192, 1, -31)):
        g.add(B, prism([(u, a), (u + 9, a), (u + 5, b), (u - 4, b)], -11.4, 11.4, "liner", c=0.8))
    g.add(B, prism([(-240, 27), (-258, 23), (-259, -84), (-240, -84)], -12.6, 12.6, "gunmetal", c=1.0))
    for u, v in ((-34, 25), (-50, 25), (-34, -21), (-50, -21)):
        two(B, rivet(13.0 if v > 0 else 12.8, u, v, r=2.0, h=0.8))

    # -- the drum: five blades between two bright rings, over a dark disc. Every colour is a piece of its own: a line between two
    # colours inside one curved face is drawn by the texture and comes out frayed.
    turned = lambda prof, mats: lathe("x", 140, -98, prof, 40, "plank", mats=mats, caps=False)
    g.add("part_mag", turned([(40.5, 18.4), (40.5, 46.0)], ["core"]),
          turned([(39.6, 18.6), (41.6, 18.6), (42.0, 19.0), (42.0, 20.4), (40.4, 20.4)], ["plank_edge"] * 3 + ["core"]),
          turned([(40.4, 44.0), (41.4, 44.0), (41.4, 45.4), (40.6, 46.6), (39.6, 46.6)], ["core"] + ["plank_edge"] * 3))
    face = turned([(39.6, 21.2), (42.0, 21.2), (42.0, 43.2), (39.6, 43.2)], ["liner", "plank", "liner"])
    back = turned([(-15.4, 25.6), (-17.0, 25.6), (-17.8, 26.6), (-17.8, 42.4), (-17.0, 43.4), (-15.4, 43.4)], ["plank_edge", "plank_edge", "plank", "plank_edge", "plank_edge"])
    blades, others = [], []
    for k in range(5):
        a = 2 * math.pi * k / 5 + 0.5
        spot = lambda r, da: (140 + r * math.cos(a + da), -98 + r * math.sin(a + da))
        blades.append(prism([spot(15, 0.0), spot(15, 0.12), spot(50, 0.62), spot(50, 0.56)], 40.1, 46, "core"))
        others.append(prism([spot(22, 0.0), spot(22, 0.09), spot(50, 0.62), spot(50, 0.56)], -22, -15.6, "core"))
    g.add("part_mag", boolean(face, blades), boolean(back, others))
    return g
