"""The Hornet in Strake: the lit line climbs across the slide like a sting, and three gills on the compensator beat with it."""

from make_review_guns import MI, boolean, prism, rect

from gun_collections.shapes import backlight, channel, ease, liner, normal_gun, plank, skin
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (-28, -62),
    "stretches": [
        {"name": "compensator", "u": (122, 162), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
        {"name": "frame front", "u": (62, 120), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
        {"name": "grip and slide", "u": (-70, 60), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
    ],
    "part_bolt": 1.15,
}

# The line: low along the frame, then steeply up to the muzzle. It passes under the port, so it is whole on both sides.
climb = lambda u: ease(u, -10, 60, 5.2, 7.4) + ease(u, 52, 116, 0.0, 9.6)


def wing(u, long, x0, x1, low, high, rake, back=10.4):
    """A short plate thrown back: its rear edge stands proud and bright, its front goes under the next one."""
    lean = lambda v: rake * (v - low)
    ring = lambda a, x: [(back, a + lean(high), high), (x - 0.7, a + lean(high), high), (x, a + lean(high - 0.8), high - 0.8),
                         (x, a + lean(low + 0.7), low + 0.7), (x - 0.7, a + lean(low), low), (back, a + lean(low), low)]
    return skin([ring(u, x0 - 0.8), ring(u + 0.8, x0), ring(u + long, x1)], ["plank_edge", "plank_edge", "plank", "plank_low", "liner", None], "plank_edge", "liner")


def build():
    PB, B, M = "part_bolt", "body", "part_mag"

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == PB and role == "small" and u1 < -50:
            return None
        if part == PB and u1 - u0 > 160:                                       # the slide: narrow between its foot and its roof, the plates give it its width
            for a, b, mat in ((1.2, 13.0, "core"), (13.0, 22.2, "gunmetal")):
                side = prism(rect(-60, 122, a, b), 10.9, 30, mat)
                piece = boolean(piece, [side, side.mirror_x()])
            return piece
        if part == B and role == "muzzle":                                     # the compensator: a bed for its gills and for the low plate that runs on
            bed = prism([(124.5, 1.4), (156, 1.4), (156, 8), (152, 20.4), (124.5, 20.4)], 11.0, 30, "core")
            for face in piece.bm.faces:
                face.material_index = MI["gunmetal"] if face.material_index == MI["muzzle"] else face.material_index
            return boolean(piece, [bed, bed.mirror_x()])
        if part == B and role == "frame" and u1 - u0 > 180:                    # its dust cover: a step in for one plate
            side = prism([(66, -1.0), (138, -1.0), (138, -10.6), (71, -10.6)], 11.0, 30, "core")
            return boolean(piece, [side, side.mirror_x()])
        if part == B and role == "handstop":                                   # two grips, both of bone
            return piece.set_mat("grip")
        if part == M and role == "barrel" and u1 - u0 > 50:                    # the long magazine: a trough on each side for its shingles
            trough = prism([(-46.4, -107), (-19, -107), (-27.4, -164.5), (-54.8, -164.5)], 8.2, 20, "core", c0=0)
            return boolean(piece.set_mat("mag"), [trough, trough.mirror_x()])
        if part == M and role == "barrel" and v0 < -150:
            return None                                                        # its ribs
        return piece

    g = normal_gun("hornet", change)
    ports = [prism(rect(20, 60, 9.0, 30), -30, 7, "core"), prism(rect(-6, 24, 11, 18), -30, -11, "core")]
    both_sides = pair(g, ports)

    # -- slide. Over the line a roof plate and a blade that runs out to a point; under it a plate that grows into the bow.
    U = [-9, 20, 45, 60, 76, 92, 106]
    roof = [(u, 9.6, 23.8, 12.9, 18.0) for u in (-51, -9, 45, 92)] + [(106, 9.6, 23.8, 12.7, 19.0), (117, 9.2, 23.7, 12.0, 20.6)]
    blade = [(u, 14.0, 17.2, 12.6, min(climb(u) + 2.6, 15.6)) for u in (-9, 20, 45, 60, 76)] + [(90, 13.2, 17.4, 12.4, 15.7)]
    low = [(u, 14.5, climb(u), 13.6, 0.6) for u in U[:4]] + [(u, 14.5, climb(u), 13.4, climb(u) - 6.4) for u in U[4:]] + [(116, 14.2, climb(116), 13.0, 9.6)]
    bow = [(66, 14.5, climb(66) - 7.0, 13.4, 0.6), (76, 14.5, climb(76) - 5.4, 13.4, 0.6), (92, 14.5, climb(92) - 6.0, 13.4, 0.6),
           (106, 14.5, climb(106) - 6.6, 13.4, 0.6), (117, 14.2, climb(116) - 7.0, 13.2, 0.8)]
    fore = (0.6, -0.5)
    both_sides(PB, plank(roof, t=1.7, lip=0.8, foot=0.4, rake=(0, -0.5)), True)
    g.add(PB, plank(blade, t=2.2, lip=0.8, foot=0.4, rake=(0.9, 0)))
    # On the right the port and the extractor stand in its way: its point in front of them, a narrow strip under them.
    ahead = [(62, 14.0, 17.2, 12.6, climb(62) + 2.6), *blade[4:]]
    strip = [(-9, 14.4, 10.6, 13.6, climb(-9) + 2.2), (18.5, 14.4, 10.6, 13.6, climb(18) + 2.2)]
    g.add(PB, *(plank(st, t=2.2, lip=0.8, foot=0.4, rake=lean).mirror_x() for st, lean in ((ahead, (-0.5, 0)), (strip, (0.9, -0.5)))))
    both_sides(PB, plank(low, t=2.2, lip=0.8, foot=0.5, rake=fore), True)
    both_sides(PB, plank(bow, t=2.2, lip=0.8, foot=0.4, rake=(1.2, -0.5)))
    both_sides(PB, liner([(-9, 14.5, 4.0, 13, 0.8), (116, 14.5, 4.0, 13, 0.8)], t=0.8, out=0, back=2.7))
    both_sides(PB, prism([(-51, 1.2), (-50.2, 1.2), (-41.0, 16.4), (-51, 16.4)], 10.4, 13.0, "gunmetal", c0=0, c1=0.5))
    # Where the slide is gripped: three wide plates, thrown back like wings laid over each other.
    for i in range(3):
        a = -49.5 + 13.4 * i
        both_sides(PB, wing(a, 12.4 if i < 2 else 9.4, 14.5, 12.9, 1.0, 16.4, 0.62))
    # Its rear is what the player sees all the time: two plates over each other, the lower one with a bright edge.
    g.add(PB, prism(rect(-52.6, -51, 1.8, 20.4, c=2), -9.4, 9.4, "liner", c=0.4))
    face = lambda u, half, low, high, cut: [(-half, u, high), (half, u, high), (half - cut, u, low), (-half + cut, u, low)]
    g.add(PB, skin([face(-52.4, 8.6, 11.8, 19.2, 0.6), face(-53.0, 8.4, 12.0, 19.0, 0.6)], ["gunmetal"] * 4, "liner", "gunmetal"))
    g.add(PB, skin([face(-52.4, 8.0, 2.8, 11.0, 2.0), face(-53.8, 7.8, 3.0, 10.8, 2.0)], ["plank_edge", "plank_low", "plank_low", "plank_low"], "liner", "plank"))
    g.add(PB, skin([face(-53.7, 7.9, 9.9, 11.0, 0.3), face(-53.9, 7.8, 10.0, 10.9, 0.3)], ["plank_edge"] * 4, "liner", "plank_edge"))
    line = [(u, 13.4 - 0.5 * (u > 100), climb(u) + 0.3) for u in (-6, 20, 45, 60, 68, 76, 84, 92, 100, 106, 113)]
    s = channel(line, line=1.4, wall=0.9)
    g.add("skin_light_slide", s, s.mirror_x())
    g.child("skin_light_slide", PB, 0, -52, 0)

    # -- frame: one plate under the slide that sweeps up to the muzzle.
    both_sides(B, plank([(70, 13.9, -1.8, 12.8, -9.8), (112, 13.9, -1.8, 12.8, -9.2), (137, 13.2, -1.8, 12.4, -7.0)], t=2.8, lip=0.8, foot=0.5, rake=(0.6, -0.7)))
    # -- compensator: the low plate runs on, over it three gills on one hinge. They lift with every stroke of the slide.
    both_sides(B, plank([(126, 14.2, 7.4, 13.2, 1.8), (155, 13.6, 8.4, 12.8, 3.4)], t=2.4, lip=0.8, foot=0.4, rake=(0.5, -0.7)))
    for side in "lr":
        node = f"skin_plate_1{side}"
        for i in range(3):
            s = wing(127.0 + 9.0 * i, 8.6, 14.2, 12.4, 9.4, 19.6, 0.5, back=11.6)
            g.add(node, s if side == "l" else s.mirror_x())
        g.pivot(node, 12.4 if side == "l" else -12.4, 124, 19.4)
    s = backlight([(126, 11.3, 13.6), (152, 11.3, 14.6)], low=4.2, high=5.0)
    g.add("skin_light_in", s, s.mirror_x())
    # -- magazine: shingles in the trough, three of them where it stands out of the grip.
    back = lambda v: -54.8 + (v + 164.5) * 0.146
    for i in range(3):
        a, b = -109.0 - 18.4 * i, -109.0 - 18.4 * i - 16.6
        ring = lambda x, v, up: [(x, back(v) + 1.4, v), (x, back(v) + 25.4, v + up)]
        top, lip, mid, foot = (lambda x: ring(x, a, 4)), (lambda x: ring(x, a - 1.0, 4)), (lambda x: ring(x, (a + b) / 2, 4)), (lambda x: ring(x, b, 4))
        row = lambda xs: [top(xs[0])[0], top(xs[0])[1], mid(xs[1])[1], foot(xs[2])[1], foot(xs[2])[0], mid(xs[1])[0]]
        lipped = [lip(10.7)[0], lip(10.7)[1], mid(10.2)[1], foot(9.2)[1], foot(9.2)[0], mid(10.2)[0]]
        both_sides(M, skin([row((7.6, 7.6, 7.6)), row((9.9, 10.1, 9.1)), lipped], ["plank_edge", "liner", "liner", "liner", "liner", "liner"], "core", "plank"))
    return g
