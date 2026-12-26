"""The Wren in Strake: the slide carries the plates and the lit line."""

from make_review_guns import boolean, lathe, loft, prism, rect

from gun_collections.shapes import channel, liner, normal_gun, plank, skin, smooth
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (-30, -62),
    "stretches": [
        {"name": "frame front", "u": (66, 126), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
        {"name": "grip and slide", "u": (-70, 60), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 14.6},
    ],
    "part_bolt": 1.15,
    "part_mag": 0.85,
    # The front of the bright collar lies in the end of the barrel and flickers a little, seen from in front only. 135 to 135.2 mends it with the next bake.
    "same_place": 55,
}


def build():
    """The slide carries the plates and the line, so all of it runs back with a shot. The holds and the levers stay as they are."""
    PB, B = "part_bolt", "body"
    rise = lambda u: 1.9 * smooth((u - 30) / 90)

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == PB and role == "accent" or part == PB and role == "small" and u1 < -50:
            return None
        if part == PB and u1 - u0 > 180:                                       # the slide: narrow between its foot and its roof, the plates give it its width
            for a, b, mat in ((1.2, 15.6, "core"), (15.6, 22.2, "gunmetal")):
                side = prism(rect(-60, 122, a, b), 10.9, 30, mat)
                piece = boolean(piece, [side, side.mirror_x()])
            windows = [loft([(u, rect(-4.3, 4.3, 17.2, 40)), (u + 10, rect(-4.3, 4.3, 17.2, 40))], "core") for u in (68, 84, 100)]
            return boolean(piece, windows)                                     # the bright barrel lies in three windows of the roof
        if part == B and role == "frame" and u1 - u0 > 180:                    # its dust cover: a step in for one plate
            side = prism([(64, -1.0), (140, -1.0), (140, -30), (69.5, -30)], 11.2, 30, "core")
            return boolean(piece, [side, side.mirror_x()])
        return piece

    g = normal_gun("wren", change)
    ports = [prism(rect(20, 60, 8.0, 30), -30, 7, "core"), prism(rect(-6, 24, 11, 18), -30, -11, "core")]
    both_sides = pair(g, ports)

    # -- slide: a roof plate, a long one under the line and a low one. Forward they sweep up to the muzzle.
    U = [-8, 24, 58, 90, 110]
    roof = [(u, 9.6, 23.8, 12.9, 17.6 + rise(u)) for u in [-51, *U]] + [(127, 9.0, 23.6, 11.9, 20.2)]
    long = [(u, 14.5, 15.0 + rise(u), 13.2, 6.0 + rise(u)) for u in U] + [(121, 14.0, 17.3, 12.8, 9.0)]
    foot = [(u, 14.5, 5.0 + rise(u) * 0.8, 13.6, 0.5) for u in [-51, *U]]
    both_sides(PB, plank(roof, t=1.7, lip=0.8, foot=0.4, rake=(0, -0.7)), True)
    both_sides(PB, plank(long, t=2.2, lip=0.8, foot=0.5, rake=(-0.35, -0.7)), True)
    g.add(PB, liner(long, t=1.0, out=0.9, back=2.2, rake=(-0.35, -0.7)), liner([(61, 14.5, 15.0 + rise(61), 13.2, 6.0 + rise(61)), *long[3:]], t=1.0, out=0.9, back=2.2, rake=(0, -0.7)).mirror_x())
    both_sides(PB, plank(foot, t=2.4, lip=0.8, foot=0.5, rake=(0, -0.7)))
    # Where the slide is gripped: five short plates lie over each other like scales, each a step for the fingers.
    for i in range(5):
        a = -50.4 + 8.0 * i
        lean = lambda v: 0.35 * (v - 6.0)
        ring = lambda u, x: [(10.4, u + lean(15.0), 15.0), (x - 0.5, u + lean(15.0), 15.0), (x, u + lean(14.4), 14.4), (x, u + lean(6.6), 6.6), (x - 0.6, u + lean(6.0), 6.0), (10.4, u + lean(6.0), 6.0)]
        both_sides(PB, skin([ring(a, 14.5), ring(a + 0.7, 14.5), ring(a + 6.9, 12.9)], ["liner", "plank_edge", "plank", "plank_low", "liner", None], "plank_edge", "liner"))
    g.add(PB, prism(rect(-53.2, -51, 2, 19, c=2), -8.6, 8.6, "liner", c=0.5))
    line = [(u, 12.3, 15.5 + rise(u)) for u in U] + [(118, 11.9, 17.4)]
    ahead = [(61, 12.3, 15.5 + rise(61)), *line[3:]]                              # on the right it begins in front of the port
    g.add("skin_light_slide", channel(line, line=1.3, wall=1.2), channel(ahead, line=1.3, wall=1.2).mirror_x())
    g.child("skin_light_slide", PB, 0, -52, 0)

    # -- frame: one plate under the slide, and a bright collar round the end of the barrel.
    both_sides(B, plank([(69, 13.8, -1.6, 12.8, -9.4), (108, 13.8, -1.6, 12.8, -8.6), (127, 13.2, -1.6, 12.4, -6.4)], t=2.8, lip=0.8, foot=0.5, rake=(-0.6, -0.7)))
    both_sides(B, liner([(69, 13.8, -9.2, 12.6, -15.4), (112, 13.6, -8.4, 12.6, -15.0)], t=1.2, out=0, back=1.4, rake=(-0.4, -0.4)))
    g.add(B, lathe("u", 0, 13, [(128, 6.9), (128.6, 7.2), (134.6, 7.2), (135, 6.8), (135, 4.5), (133, 4.5)], 20, "plank_edge"))
    # The floor of the magazine wears the same plate.
    both_sides("part_mag", plank([(-69.5, 14.2, -105.0, 13.4, -110.4), (-20.5, 14.2, -105.0, 13.4, -110.4)], t=1.6, lip=0.8, foot=0.4, rake=(0.15, -0.3)))
    return g
