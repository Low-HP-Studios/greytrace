"""The Anvil in Strake: the thick bow of a ship. Three heavy plates a side end one behind the other under the muzzle, like the
horn of an anvil; the cylinder is its magazine, so it is bone; six lights lie in a ring behind it, one for each round."""

import math

import make_review_guns as rg
from make_review_guns import MI, P, Solid, boolean, lathe, loft, prism, rect

from gun_collections.shapes import backlight, liner, normal_gun, plank, skin
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (-36, -78),
    "stretches": [
        {"name": "frame", "u": (-46, 57), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 10.7},
        {"name": "barrel shroud", "u": (58, 172), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 12.7},
    ],
}
# Where the cylinder swings out, and the end of its rod, with 3 mm round them. The screw and the block of the crane are the normal gun's.
FREE = [
    {"name": "cylinder swinging out", "u": (-0.8, 44.5), "v": (-25, 30.5), "x": (9.2, 60)},
    {"name": "cylinder, below", "u": (-0.8, 27), "v": (-46, -25), "x": (9.2, 60)},
    {"name": "rod of the cylinder", "u": (57.2, 61.6), "v": (-30, 8), "x": (9.2, 60)},
]

MUZZLE, TOP = 172, 27.5


def _shroud():
    """The block round the barrel; its underside rises to the muzzle."""
    def section(half, low, inset=0.0):
        side = [(4 - inset, TOP - inset), (half - inset, 22.2 - inset), (half - inset, low + 6), (half - 3.4, low + inset)]
        return side + [(-x, v) for x, v in reversed(side)]
    return loft([(58, section(8.8, -21.5, 1.2)), (59.2, section(8.8, -21.8)), (116, section(8.8, -21.2)), (146, section(8.8, -16.0)),
                 (170.6, section(8.8, -10.4)), (MUZZLE, section(8.8, -10.4, 1.4))], "gunmetal")


def _bone_cylinder(solid):
    """The outside of the cylinder in bone, its flutes in petrol; chambers and notches stay dark."""
    for f in solid.bm.faces:
        if f.material_index != MI["slide"]:
            continue
        c, n = f.calc_center_median(), f.normal
        x, v = c.x * 1000, c.z * 1000 + rg.ORIGIN[1]
        outward = (n.x * x + n.z * v) / max(1.0, math.hypot(x, v))
        end = abs(n.y) > 0.9 and math.hypot(x, v) < 21
        f.material_index = MI["gunmetal"] if end else MI["mag"] if outward > 0.98 else MI["plank_edge"] if outward > 0.6 and abs(n.y) > 0.5 else MI["plank"]
    return solid


def _ring(r0, r1, u, mat, a, b, lights=3, air=0.13, segs=2):
    """Lights on a flat ring that look back at the player: as many on each side of the frame, from `a` to `b` of a turn from the
    top, with `air` of its length free at each end of a light. As `light` in the look: from, to and gap."""
    s = Solid()
    at = lambda r, t: P(r * math.sin(2 * math.pi * t), u, r * math.cos(2 * math.pi * t))
    for start in (a, 1 - b):
        for k in range(lights):
            turns = [start + (b - a) * (k + air + (1 - 2 * air) * i / segs) / lights for i in range(segs + 1)]
            for t0, t1 in zip(turns, turns[1:]):
                s.face([at(r0, t0), at(r1, t0), at(r1, t1), at(r0, t1)], mat)
    return s.finish()


def build():
    B = "body"

    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_cylinder":
            return _bone_cylinder(piece)
        if part != B:
            return piece
        if u0 > 56 and u1 > 150 and role != "sight":                                                # the old shroud
            return None
        if role == "upper" and abs(u0 + 10) < 0.3 and u1 < 0:                   # the shield behind the cylinder: a groove for the ring of lights
            return lathe("u", 0, 0, [(-10, 10), (-7.2, 15.2), (-4.7, 15.4), (-4.7, 19.0), (-5.0, 19.5), (-0.9, 20.6)], 20, "gunmetal", mats=["gunmetal", "core", "core", "plank_edge", "gunmetal"])
        if role == "upper" and u0 < -35 and u1 > 50:                            # the frame: a bed in its top strap
            return boolean(piece, [prism(rect(-9, 55, 29.6, 34), -5.6, 5.6, "core")])
        if role in ("small", "accent") and u1 - u0 < 7 and v1 - v0 < 7:          # screws and the round badges: the plates need their triangles
            return None
        return piece

    g = normal_gun("anvil", change)
    both_sides = pair(g)

    # -- barrel: the block, its bore and three vents behind the front sight.
    vents = [prism([(u, 20), (u + 5.5, 20), (u + 9, 34), (u + 3.5, 34)], -2.6, 2.6, "cavity") for u in (112, 122, 132)]
    mouth = lathe("u", 0, 0, [(MUZZLE - 2.4, 0), (MUZZLE - 2.4, 5.6), (MUZZLE + 0.4, 8.0), (MUZZLE + 0.4, 0)], 12, "plank_edge")
    g.add(B, boolean(_shroud(), [lathe("u", 0, 0, [(MUZZLE - 16, 5.6), (MUZZLE + 3, 5.6)], 12, "cavity"), mouth, *vents]))
    # Three plates, the lowest farthest out and shortest: their front ends stand in steps, as the bow of a ship runs in.
    top = [(62, 11.6, 21.4, 10.6, 8.0), (168, 10.8, 21.4, 9.6, 13.0)]
    both_sides(B, plank(top, t=3.0, lip=1.3, rake=(0.0, -0.75)))
    mid = [(62, 12.2, 9.0, 10.6, -5.0), (110, 12.2, 11.2, 10.6, -3.2), (155, 11.4, 13.3, 9.6, 1.0)]
    both_sides(B, plank(mid, t=3.4, lip=1.3, rake=(0.0, -0.75)))
    both_sides(B, liner(mid, t=2.0, out=1.1, back=2.9, rake=(0.0, -0.75)))
    low = [(62, 12.6, -4.0, 9.6, -19.6), (100, 12.6, -2.6, 9.6, -19.0), (137, 11.9, 0.2, 9.0, -14.0)]
    for side in "lr":
        node = f"skin_plate_1{side}"
        plate = plank(low, t=2.8, lip=1.3, rake=(0.0, -0.75))
        behind = backlight([(70, 9.1, -6.4), (102, 9.1, -5.6), (133, 9.1, -3.2)], low=5.0, high=4.5, line=2.2)
        for name, s in ((node, plate), ("skin_light_in", behind)):
            g.add(name, s if side == "l" else s.mirror_x())
        g.pivot(node, 0, 64, -5)

    # -- the ring of lights, on the barrel's own line: only where the frame does not hide it from the hip.
    g.add("skin_light", _ring(16.0, 18.5, -4.85, "light", 0.12, 0.336))
    g.pivot("skin_light", 0, -4.85, 0)

    # -- frame: two short plates a side behind the shield.
    both_sides(B, plank([(-32.0, 10.3, 2.6, 9.4, -7.6), (-10.5, 10.3, 2.6, 9.4, -7.6)], t=2.2, lip=1.0, rake=(-0.25, 0.0)))
    both_sides(B, plank([(-30.5, 10.6, -8.6, 9.2, -19.0), (-10.5, 10.6, -8.6, 9.2, -19.0)], t=2.4, lip=1.0, rake=(0.25, 0.6)))
    # Its back, which the player sees all the time: two plates over each other, each with a bright upper edge.
    for (ua, va), (ub, vb) in (((-34.1, 3.6), (-36.4, -5.6)), ((-36.6, -6.4), (-38.8, -15.4))):
        n = math.hypot(ub - ua, vb - va)
        ou, ov = (vb - va) / n, -(ub - ua) / n                                  # away from the frame
        du, dv = (ub - ua) / n, (vb - va) / n
        spot = lambda d, o: (ua + du * d + ou * o, va + dv * d + ov * o)
        g.add(B, prism([spot(1.2, -1.5), spot(1.2, 1.7), spot(n, 0.7), spot(n, -1.5)], -7.6, 7.6, "plank"))
        g.add(B, prism([spot(0, -1.5), spot(0, 1.7), spot(1.3, 2.0), spot(1.3, -1.5)], -7.8, 7.8, "plank_edge"))
    # Over and under the window of the cylinder: a thin inlaid plate, flush, because the cylinder swings out between them.
    for top, u0, u1 in ((28.5, -15.5, 55.2), (-25.4, 1.0, 43.6)):
        inlay = [(8.5, top), (9.12, top - 0.1), (9.12, top - 1.0), (9.12, top - 3.1), (8.5, top - 3.2)]
        both_sides(B, skin([[(x, u, v) for x, v in inlay] for u in (u0, u1)], ["plank_edge", "plank_edge", "plank", "liner", None], "plank_edge"))
    # Its top strap: two plates let in flush.
    for a, b in ((-8.4, 22.6), (23.4, 54.4)):
        g.add(B, prism([(a + 1.4, 29.4), (a + 1.4, 30.9), (b, 30.6), (b, 29.4)], -5.0, 5.0, "plank"))
        g.add(B, prism(rect(a, a + 1.4, 29.4, 31.0), -5.0, 5.0, "plank_edge"))
    return g
