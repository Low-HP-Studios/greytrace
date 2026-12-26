"""The Hush in Strake: quiet, level staves on a rounded hull, gathered by six leaning hoops that are its silencer. In each gap between two hoops lies a ring of light."""

from make_review_guns import MI, MM, ORIGIN, boolean, lathe, prism, rect

from gun_collections.shapes import beam, channel, liner, normal_gun, plank, rivet, skin, smooth
from gun_collections.strake import pair

# See check_collection.py.
LIMITS = {
    "origin": (28, -86),
    "stretches": [
        {"name": "stock", "u": (-229, -12), "out": 0.0, "up": 0.05, "down": 0.05},
        {"name": "receiver", "u": (2, 154), "out": 0.0, "up": 0.05, "down": 0.05, "plates": 22.0},
        {"name": "silencer under the hand", "u": (174, 292), "out": 0.05, "up": 0.1, "down": 0.05, "plates": 20.0},
        {"name": "silencer", "u": (294, 409), "out": 1.0, "up": 1.0, "down": 1.0},
    ],
    "part_mag": 0.05,
}
FREE = [
    {"name": "charging handle", "u": (90.7, 148.3), "v": (3.4, 16.0), "x": (16.9, 33)},
    {"name": "its notch", "u": (90.7, 103.4), "v": (11.0, 21.6), "x": (16.9, 33)},
    {"name": "ejection port", "u": (90.5, 141.5), "v": (-3.0, 14.5), "x": (-40, -16.9)},
]

AXIS = 4.0                        # of the silencer
STEP = 40.4                       # from hoop to hoop. The light has ten steps as long: a ring lies in the middle of one, and the first five are dashes along the receiver
FIRST = 6.0
LEAN = 0.34                       # mm forward for each mm up


def lean(solid, till=394.0, end=407.0):
    """Leans a hoop forward; the muzzle itself stays square."""
    for vert in solid.bm.verts:
        u, v = -vert.co.y / MM + ORIGIN[0], vert.co.z / MM + ORIGIN[1]
        vert.co.y -= LEAN * (v - AXIS) * (1 - smooth((u - till) / (end - till))) * MM
    return solid


def stave(stations, t=2.2, lip=1.0, foot=0.7, rake=(0.0, 0.0), ends=("plank_edge", "plank_edge")):
    """`plank` for a slope: it lies along the line from its top edge to its foot. stations: (u, x and v of the top edge, x and v of the foot)."""
    rings = []
    for i, (u, xt, vt, xb, vb) in enumerate(stations):
        long = ((xb - xt) ** 2 + (vb - vt) ** 2) ** 0.5
        dx, dv = (xb - xt) / long, (vb - vt) / long
        nx, nv = -dv, dx
        k = rake[0] if i == 0 else rake[1] if i == len(stations) - 1 else 0.0
        ring = [(0, -t), (0, -lip), (lip, 0), (long * 0.55, 0.6), (long, -foot), (long - foot, -foot * 2), (long, -t)]
        rings.append([(xt + dx * a + nx * b, u + k * a, vt + dv * a + nv * b) for a, b in ring])
    return skin(rings, ["plank_edge", "plank_edge", "plank", "plank", "liner", "liner", None], *ends)


def build():
    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag":
            if role == "mag_base" and x1 - x0 > 20 or x1 - x0 < 2:
                return None                                                    # its floor and its ribs
            if v1 - v0 > 150:
                trough = prism([(120.6, -66), (142.4, -66), (147.6, -168), (126.6, -168)], 7.4, 20, "core", c0=0)
                return boolean(piece.set_mat("mag"), [trough, trough.mirror_x()])
            return piece
        if part != "body":
            return piece
        if role == "upper":                                                    # the receiver: narrower below its shoulders
            for v0, v1, mat in ((-30, 1.0, "core"), (1.0, 19.0, "gunmetal")):
                side = prism(rect(3, 180, v0, v1), 16.4, 40, mat)
                piece = boolean(piece, [side, side.mirror_x()])
            return piece
        if role == "stock":
            return None if u1 < 0 else piece.set_mat("grip")
        if role == "handstop":
            return piece.set_mat("grip")
        well = role == "grip_tex" and 100 < u0 < 160
        front_pin = role == "small" and u0 > 150 and x1 - x0 > 30
        return None if well or front_pin or role == "muzzle" else piece

    g = normal_gun("hush", change)
    B, L = "body", "skin_light"
    two = pair(g)

    # -- receiver: a stave on the shoulder, one behind the handle, the long one under the line, and one at its foot.
    # In front they are gathered in and end under the first hoop.
    draw = lambda u, a, b: a + (b - a) * smooth((u - 146) / 22)
    U = [4, 40, 84, 112, 146, 154, 162, 172]
    # The handle is laid up in its notch: there the shoulder's foot makes room.
    dip = lambda u: smooth((u - 76) / 9) * smooth((118 - u) / 9)
    S = [4, 76, 82, 88, 106, 112, 118, 146, 158, 172]
    for side in (1, -1):
        s = stave([(u, 9.6, draw(u, 27.9, 25.0), 19.6 - 4.4 * dip(u) * (side == 1) - draw(u, 0, 1.4), 18.4 + 4.6 * dip(u) * (side == 1)) for u in S], rake=(0.1, 0.0), ends=("plank_low", "plank_edge"))
        g.add(B, s if side == 1 else s.mirror_x())
    top = {1: -1.2, -1: -7.0}                                                  # under the handle; on the right under the port
    low = {1: -10.0, -1: -12.4}
    for side in (1, -1):
        put = lambda part, s: g.add(part, s if side == 1 else s.mirror_x())
        rise = lambda u: 0 if side == 1 else 5.8 * smooth((u - 143) / 20)
        rear = lambda u: 0 if side == 1 else 5.8 * smooth((84 - u) / 60)
        T = lambda u: top[side] + rise(u) + rear(u)
        F = lambda u: low[side] + (rise(u) + rear(u)) * 0.41
        V = sorted({*U, 24, 60, 128, 142})
        X = lambda u: draw(u, 21.6, 18.6)
        put(B, plank([(u, X(u), T(u), X(u) - 2.2, F(u)) for u in V], rake=(0.1, 0.0), ends=("plank_low", "plank_edge")))
        put(L, channel([(u, X(u) - 2.4, T(u) + 0.6) for u in V[:-1]] + [(170, 16.4, T(170) + 0.6)]))
        put(B, plank([(u, 21.4, 16.8, 20.0, T(u) + 5.2) for u in (4, 24, 60)] + [(83, 21.4, 16.8, 20.0, T(83) + 5.2)], rake=(0.1, -0.5), ends=("plank_low", "plank_edge")))
        put(B, liner([(u, 21.4, 16.8, 20.0, T(u) + 5.2) for u in (4, 24, 60, 83)], rake=(0.1, -0.5), out=1.0, grow=(0, 3)))
        for u in (14, 26):
            put(B, rivet(19.6, u, T(u) + 8.2))
        put(B, rivet(X(14) - 1.7, 14, F(14) + 3.0))
        # The foot stave, over the edge of the housing.
        W = [64, 100, 138, 154, 170]
        low3 = [(u, draw(u, 21.0, 17.6), F(u) - 2.2, 15.4, -20.6 + 2.6 * smooth((u - 146) / 20)) for u in W]
        put(B, plank(low3, rake=(-1.0, 0.0)))
        put(B, liner(low3, rake=(-1.0, 0.0), out=1.2, back=1.8))
    for u in (114, 156):                                                       # frames, seen above the line
        two(B, prism(rect(u, u + 3, 4.8, 17.6) if u > 150 else rect(u, u + 3, 16.4, 18.6), 15.5, 17.8, "liner", c0=0, c1=0.5))

    # -- the silencer: six hoops, each wide and bright at the rear and tucked in towards the next. The outline of the old one is the limit.
    segs = 24
    for k in range(6):
        a = FIRST + STEP * (4 + k)
        b = a + STEP
        r = 19.9 if a < 300 else 20.7
        prof = [(a, r - 1.2), (a + 1.1, r), (a + 3.4, r - 0.1), (a + 4.4, r - 0.9)]
        mats = ["plank_edge", "plank_edge", "liner", "plank"]
        if k < 5:
            prof += [(b - 4.0, 17.5), (b - 3.0, 16.6)]
            mats += ["plank_edge"]
        else:
            prof += [(b - 8, 18.6), (b - 6.8, 17.0), (b - 6.0, 17.0), (b - 5.2, 18.2), (b - 1.4, 18.2), (b, 16.6), (b, 5), (b - 26, 5), (b - 26, 0)]
            mats += ["plank_edge", "core", "plank_edge", "gunmetal", "plank_edge", "gunmetal", "cavity", "cavity"]
        hoop = lathe("u", 0, AXIS, prof, segs, "plank", mats=mats + ["cavity"], caps=False)
        for face in hoop.bm.faces:                                             # a light and a dark half, as on the staves
            if face.material_index == MI["plank"] and face.calc_center_median().z / MM + ORIGIN[1] < AXIS - 5:
                face.material_index = MI["plank_low"]
        g.add(B, lean(hoop))
        if k < 5:                                                              # the ring of light at the foot of the next hoop, and its glow on that wall
            r2 = 19.9 if b < 300 else 20.7                                      # it looks back at the player, over the narrow end of the one before
            g.add("skin_light", lean(lathe("u", 0, AXIS, [(b - 2.6, 15.8), (b - 0.7, 17.5), (b, r2 - 1.2)], segs, "light", mats=["glow", "light", "light"], caps=False)))
    g.add(B, lathe("u", 0, AXIS, [(160, 15.2), (388, 15.2)], 12, "core", caps=False))

    # -- the well: two steep shingles. The magazine: three long ones in its bone shell.
    for i in range(2):
        a = -23.0 - 17.6 * i
        two(B, plank([(114, 16.2, a - 6.8, 15.0, a - 23.6), (149 - 1.4 * i, 16.2, a, 15.0, a - 17.0)], t=2.6, lip=0.9, rake=(-0.06, 0.04)))
    back = lambda v: 122.2 + (-68 - v) * 5.4 / 100
    for i in range(3):
        a, h = -69.0 - 33.0 * i, 27.6
        corners = [(back(a), a - 5.0), (back(a) + 19.0, a), (back(a - h) + 19.0, a - h), (back(a - h), a - h - 3.0)]
        ring = lambda x, y: [(x, *corners[0]), (x, *corners[1]), (y, *corners[2]), (y, *corners[3])]
        lower = [(9.8, corners[0][0], corners[0][1] - 1.0), (9.8, corners[1][0], corners[1][1] - 1.0), (8.2, corners[2][0], corners[2][1] + 0.4), (8.2, corners[3][0], corners[3][1] + 0.4)]
        s = skin([ring(6.6, 6.6), ring(9.0, 7.9), lower], ["plank_edge", "liner", "liner", "liner"], "core", "plank")
        g.add("part_mag", s, s.mirror_x())
    g.add("part_mag", prism([(121.5, -173), (156, -170), (156.5, -177), (122.5, -181)], -11, 11, "plank", c=1.6),
          prism([(122.6, -171.6), (155, -168.8), (155, -171), (122.6, -174)], -10.2, 10.2, "plank_edge", c=0.5))

    # -- stock: the old frame as two slim planks that part towards the butt, air between them.
    g.add(B, beam([(-9, 7.0, 18.0, 6.0, 6.0), (-60, 7.0, 16.9, 6.0, 5.6), (-196, 7.0, 14.0, 6.0, 3.4), (-214, 7.0, 9.4, 6.0, -1.0)]))
    g.add(B, beam([(-9, 7.0, 2.6, 6.0, -10.6), (-60, 7.0, 0.4, 6.0, -9.6), (-130, 7.0, -9.4, 6.0, -20.6), (-196, 7.0, -23.0, 6.0, -36.6), (-214, 7.0, -35.0, 6.0, -60.0)]))
    g.add(B, prism([(-9, 7), (-9, 0), (-64, -1), (-64, 7)], -5.0, 5.0, "core"))
    g.add(B, prism([(-205, 8), (-212, 7), (-217, -57), (-208, -55)], -5.6, 5.6, "liner", c=0.8))
    return g
