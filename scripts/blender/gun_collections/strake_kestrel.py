"""The Kestrel in Strake: a folded wing. A plate bent over the shoulder of the octagon, two more under it, each ending further back;
the silencer is three sleeves pushed into each other, the stock stays an open frame."""

from make_review_guns import band, boolean, lathe, loft, prism, rect, slant, stadium

from gun_collections.lapped import lapped, lapped_beam
from gun_collections.shapes import backlight, channel, ease, liner, normal_gun, plank, raked, rivet, skin
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (34, -90),
    "stretches": [
        {"name": "stock", "u": (-332, -12), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (-6, 208), "out": 1.0, "up": 0.05, "down": 0.05},
        {"name": "fore-end", "u": (232, 558), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "barrel", "u": (562, 632), "out": 1.0, "up": 0.05, "down": 0.05},
        {"name": "muzzle", "u": (636, 830), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
}
FREE = [
    {"name": "bolt handle", "u": (-80, 4.8), "v": (-43, 8), "x": (-62, -17.2)},
    {"name": "bolt over the stock", "u": (-96, -10), "v": (-10.9, 30), "x": (-30, 4.2)},
]
# The port is not in the list: its lid (skin_plate_1r) lies over it and has slid back over the plate behind it by the time the bolt is back.

# Two bright rings on the barrel, each in a groove of its own: the barrel is as thick as they are.
RINGS = (566, 574)


def shoulder(stations, rake=(0.0, 0.0), back=False, bright=False):
    """A plate that lies over the shoulder of an octagon, on the left: its upper half looks up at whoever holds the gun.
    At the knee the lower half comes out from under it with a bright edge of its own.
    stations: (u, x and v of the top edge, x and v of the knee, x and v of the foot)."""
    def section(xt, vt, xm, vm, xb, vb):
        crease = vm * 0.3 + vb * 0.7
        return [(xt - 2, vt), (xt, vt), (xt + 1.5, vt - 1.5), (xm, vm), (xm - 0.9, vm - 0.45), (xm - 0.05, vm - 1.6), (xm - 0.1, crease), (xm - 0.9, crease - 0.25), (xb, vb + 0.6), (xb - 0.6, vb), (xb - 1.6, vb), (xm - 2.2, vm - 0.9)]
    inner = "core" if back else None
    mats = ["plank_edge", "plank_edge", "plank", "liner", "plank_edge", "plank", "liner", "plank_low", "liner", "liner", inner, inner]
    return skin(raked(stations, section, rake), [m and "plank_edge" for m in mats] if bright else mats, "plank_edge", "plank_edge")


def build():
    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag" and role == "mag" and x1 - x0 < 2:                # the raised panels: two plates lie there
            return None
        if part != "body":
            return piece
        if role in ("handguard", "muzzle", "cheek"):
            return None
        if role == "small" and (u0 > 209 or u1 - u0 < 6.5):                     # the barrel's nut and the pins under the plates
            return None
        if role == "barrel":
            return boolean(piece.set_mat("gunmetal"), [band(0, u - 0.8, u + 5.4, 12.4, 20, 24, "core") for u in RINGS])
        if role == "lower" and u1 > 300:                                         # the nose gives the third plate room, so that it keeps its outline
            return boolean(piece, [prism(rect(208, 340, -34.8, -10), *x, "liner") for x in ((14.2, 30), (-30, -14.2))])
        if role == "lower" and u1 < -5:                                          # the whole stock: made new
            return None
        return piece

    g = normal_gun("kestrel", change)
    B, L = "body", "skin_light"
    port = [prism(rect(95.6, 172.4, -3.05, 40), -40, 0, "core"), prism(rect(56, 82, -16.5, -7.4, c=1.5), -40, 0, "core")]
    two = pair(g, port)

    # -- the three plates of a side. Every one ends further back than the one over it, like the feathers of a wing.
    w = lambda u: ease(u, 208, 236, 19.4, 18.3)                                  # how far the shoulder stands out
    A = lambda us: [(u, ease(u, 208, 236, 10.9, 9.4), ease(u, 208, 236, 17.2, 15.9), w(u), ease(u, 208, 236, 8.8, 6.9), w(u) - 1.7, -3.1) for u in us]
    # In front of the port three pieces, each coming out from under the one behind it.
    under = lambda st, d: [(u, xt - d * 0.6, vt - d * 0.5, xm - d, vm - d * 0.3, xb - d * 0.4, vb) for u, xt, vt, xm, vm, xb, vb in st]
    two(B, shoulder(A([172.6, 208, 222, 236, 334]), rake=(0, -0.9)))
    two(B, shoulder(under(A([300, 448]), 1.3), rake=(0, -0.9)))
    two(B, shoulder(under(A([414, 545]), 2.4), rake=(0, -0.9)))
    for u, d in ((334, 0), (448, 1.3)):                                          # the front edge of a piece is machined bright
        two(B, shoulder(under(A([u, u + 3]), d), rake=(-0.9, -0.9), bright=True))
    g.add("skin_plate_2l", shoulder(A([60, 171.4]), back=True), *[rivet(19.2, u, 6.4) for u in (68, 163)])
    g.pivot("skin_plate_2l", 10.2, 115, 17.0)
    g.add(B, shoulder(A([17, 58.8]), rake=(0.35, 0)))
    g.add(B, shoulder(A([6, 94.6]), rake=(0.35, 0)).mirror_x())
    g.add("skin_plate_1r", shoulder(A([95.8, 171.4]), back=True).mirror_x(), *[rivet(19.2, u, 6.4).mirror_x() for u in (103, 164)])
    g.pivot("skin_plate_1r", -10.2, 133.6, 17.0)                                 # it slides: nothing may rise into the picture of the iron sights
    w2 = lambda u: ease(u, 208, 240, 19.4, 18.9)
    second = lambda us: [(u, w2(u), ease(u, 300, 440, -6.9, -5.6), w2(u) - 2.0, ease(u, 208, 236, -20.0, -16.6) if u < 300 else ease(u, 300, 440, -16.6, -13.0)) for u in us]
    U2 = [6, 100, 208, 222, 240, 300, 370, 440]
    two(B, lapped(second(U2), rake=(0.3, -1.6)), True)
    third = lambda us: [(u, ease(u, 200, 226, 18.2, 15.9), ease(u, 200, 226, -21.6, -20.2), ease(u, 200, 226, 16.2, 14.2), ease(u, 196, 226, -37.0, -35.4)) for u in us]
    two(B, lapped(third([10, 100, 196, 206, 216, 226, 318]), rake=(0.3, -0.7)))
    two(B, liner(third([12, 200, 226, 318]), rake=(0.3, -0.7), out=1.0, back=2.2, grow=(0, 3)))
    for u, v in ((22, -32), (34, -32), (292, -31.4), (303, -31.4)):
        two(B, rivet(16.4 if u < 200 else 14.4, u, v))

    # -- the light: one long line, half of it for each of the two rounds.
    s = channel([(u, w2(u) - 0.8, second([u])[0][2] + 0.5) for u in (20, 100, 208, 222, 240, 300, 370, 440, 470)])
    g.add(L, s, s.mirror_x())
    s = backlight([(62, 17.3, 3.4), (170, 17.3, 3.4)], low=5.6, high=5.2)
    g.add("skin_light_in", s)

    # -- fore-end: a dark octagon inside, thinner where the barrel is thick, a light spine on top with holes, and a collar that ends it.
    octagon = lambda d: [(8 - d * 0.4, 18 - d), (19 - d, 7 - d * 0.4), (19 - d, -9 + d * 0.4), (8 - d * 0.4, -20 + d), (-8 + d * 0.4, -20 + d), (-19 + d, -9 + d * 0.4), (-19 + d, 7 - d * 0.4), (-8 + d * 0.4, 18 - d)]
    windows = [prism(stadium(u, -11, 30, 7), -30, 30, "core") for u in (482, 522)]
    g.add(B, boolean(loft([(209, octagon(3.5)), (246, octagon(3.5)), (247, octagon(3.0)), (550, octagon(3.0))], "liner"), windows))
    spine = [(7.2, 14), (7.2, 16.8), (6.0, 18), (-6.0, 18), (-7.2, 16.8), (-7.2, 14)]
    deck = skin([[(x, u, v) for x, v in spine] for u in (215.5, 552)], ["plank_edge", "plank_edge", "gunmetal", "plank_edge", "plank_edge", "core"], "plank_edge", "plank_edge")
    beds = [prism([(u + 1.2, 16.6), (u + 22.8, 16.6), (u + 24, 30), (u, 30)], -3.4, 3.4, "core") for u in range(236, 512, 36)]
    g.add(B, boolean(deck, beds))
    g.add(B, loft([(546, octagon(0.8)), (547.2, octagon(0.0)), (556, octagon(0.0)), (558.6, octagon(2.2))], "gunmetal"))
    for u in RINGS:
        g.add(B, lathe("u", 0, 0, [(u, 12.0), (u + 0.6, 13.3), (u + 4, 13.3), (u + 4.6, 12.0)], 20, "plank_edge"))

    # -- the silencer: three sleeves, each a little narrower and coming out of the one before.
    prof = [(634, 12.5), (636, 20.4), (644, 21.0), (646, 19.4), (650, 19.4), (650.6, 20.9), (652, 21.7), (716, 21.7), (718, 20.4), (718, 19.6), (720, 19.6), (772, 20.3), (774, 19.2), (774, 18.3), (776, 18.3),
            (812, 19.0), (813, 18.0), (816, 18.0), (816.6, 19.6), (826, 19.6), (830, 17.6), (830, 5.4), (800, 5.4), (800, 0)]
    mats = ["gunmetal", "plank_edge", "core", "core", "plank_edge", "plank_edge", "plank", "plank_edge", "core", "core", "plank", "plank_edge", "core", "core", "plank", "plank_edge", "core", "plank_edge", "plank_edge", "plank_edge", "gunmetal", "cavity", "cavity"]
    can = lathe("u", 0, 0, prof, 28, "plank", mats=mats)
    slots = []
    for a, b, off in ((660, 706, 0), (728, 764, 30), (783, 805, 0)):              # long slots along each sleeve, turned against each other
        for k in range(6):
            slots.append(prism(slant(rect(a, b, -1.7, 1.7, c=1.2), 0.0, 0), 18.0 if a < 700 else 17.0, 30, "core").rot_u(60 * k + off, 0))
    g.add(B, boolean(can, slots))

    # -- stock: the open frame of the normal gun in three planks: over the cradle of the bolt, back along the cheek, and the strut.
    cradle = [(-9, -17), (-12, -14.5), (-12, -11.3), (4.4, -11.3), (8.8, -8), (11.6, -3), (11.6, 9), (12.6, 11), (15, 9), (15, -7), (14.2, -7.3), (13.6, -13), (11, -17)]
    mats = ["liner", "liner", "gunmetal", "liner", "liner", "liner", "plank_edge", "plank_edge", "plank", "liner", "plank_low", "plank_low", "liner"]
    g.add(B, skin([[(x, u, v) for x, v in cradle] for u in (-122, -9)], mats, "plank_edge", "plank_edge"))
    bar = [(-118, 12.6, 15.6, 11.8, -9.0), (-210, 12.6, 15.6, 11.8, -8.6), (-303, 12.6, 15.6, 11.8, -13.0)]
    g.add(B, lapped_beam(bar, rake=(0.4, 0)))
    strut = [(-16, 7.6, -15.4, 7.0, -30.0), (-70, 8.2, -15.6, 7.4, -30.4), (-304, 9.6, -74.0, 8.6, -95.0)]
    g.add(B, lapped_beam(strut, low=0.42, step=0.7, rake=(0, 0)))
    g.add(B, prism([(-296, 17), (-318, 22), (-318, -100), (-306, -100), (-296, -70)], -11.4, 11.4, "liner", c=1.2))
    g.add(B, prism([(-98, 14), (-98, 26), (-107, 33), (-240, 33), (-250, 25), (-250, 14)], -13, 13, "cheek", c=4, rnd=True))
    for u in (-114, -290):
        two(B, rivet(12.4, u, 9.4, r=1.7))
    g.add(B, prism([(-298, -100), (-256, -100), (-246, -90), (-296, -76)], -6, 6, "grip", c=2))          # the foot it rests on

    # -- the well gives way to the magazine; on the magazine two short plates, one for each round.
    for side in "lr":
        s = plank([(126, 17.4, -40.0, 16.7, -58.0), (189, 17.4, -39.0, 16.7, -58.0)], t=1.6, rake=(-0.12, 0.12))
        g.add(f"skin_plate_3{side}", s if side == "l" else s.mirror_x())
        g.pivot(f"skin_plate_3{side}", 16.2 if side == "l" else -16.2, 157, -39)
    for a in (-67.5, -82.5):
        k = (a + 67.5) * -0.055
        two("part_mag", plank([(136.5 + k, 12.2, a - 1.6, 11.4, a - 13.6), (180.0 + k, 12.2, a + 1.4, 11.4, a - 10.8)], t=1.6, lip=0.8, foot=0.4))
    return g
