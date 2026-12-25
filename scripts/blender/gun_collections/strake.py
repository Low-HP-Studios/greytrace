"""Strake: long plates overlap from the stock to the muzzle like the planks of a hull, a lit line lies in the groove.

The rules for every gun are in the plan and in the README ("Collections"): what the hands hold keeps its outline, no
socket, part or origin moves, nothing new stands over the rail, and nothing is red, orange, purple or clear blue.
"""

import make_review_guns as rg
from make_review_guns import boolean, both, lathe, loft, loft_c, metal, pin, poly, prism, rect, slant, strip, with_

from gun_collections.shapes import backlight, beam, channel, ease, liner, normal_gun, plank, rivet, skin

LIGHT = "#d6ff57"


def colours():
    roles, _ = rg.style_defs("a")
    hull = metal("#206c71", rough=0.33, wear="#7fa39c", wear_amt=0.14, metallic=0.72, bevel=0.5, grain=0.004)
    edge = metal("#d3d8d4", rough=0.26, wear="#f2f5f2", wear_amt=0.2, metallic=1.0, bevel=0.25, grain=0.0)
    low = metal("#0f3b40", rough=0.46, wear="#5f827f", wear_amt=0.1, metallic=0.6, bevel=0.5, grain=0.004)
    steel = metal("#30353a", rough=0.46, wear="#7e858a", wear_amt=0.45)
    gunmetal = metal("#737c82", rough=0.36, wear="#b4bbbe", wear_amt=0.1, metallic=0.9, bevel=0.5, grain=0.003)
    core = metal("#101214", rough=0.62, wear="#33383c", wear_amt=0.25, metallic=0.5)
    bone = poly("#c9c5b6", rough=0.52, wear_amt=0.1, grain=0.03)
    soft = poly("#191b1c", rough=0.78, wear_amt=0.08, grain=0.06, bevel=1.2)
    for role in ("handguard", "rail", "rail_hg", "slide", "body", "mount", "deck"):
        roles[role] = steel
    for role in ("stock", "cheek", "handstop"):
        roles[role] = soft
    for role in ("grip", "frame", "mag", "mag_base"):
        roles[role] = bone
    roles.update(accent=edge, upper=gunmetal, lower=gunmetal, gunmetal=gunmetal, plank=hull, plank_low=low, plank_edge=edge, core=core, liner=metal("#3b4145", rough=0.38, wear="#8a9297", wear_amt=0.35, bevel=0.4),
                 barrel=metal("#1b1d20", rough=0.42, wear="#777d82", wear_amt=0.4), muzzle=steel, small=metal("#24282b", rough=0.4),
                 grip_tex=with_(soft, pattern="stipple", pitch=1.7, depth=0.45, wear_amt=0.2),
                 light=poly(LIGHT, rough=0.4, wear_amt=0, grain=0), glow=poly(LIGHT, rough=0.4, wear_amt=0, grain=0))
    roles["knob"] = with_(roles["small"], pattern="ribs_u", pitch=2.2, depth=0.3)
    return roles


# ---------------------------------------------------------------- Forge

def forge():
    def change(part, role, box, piece):
        x0, x1, u0, u1, v0, v1 = box
        if part == "part_mag":
            if role == "mag" and x1 - x0 < 2 and v1 - v0 > 90:
                return None                                                    # its ribs: shingles take their place
            if role == "mag" and v1 - v0 > 150:                                # its body: a trough on each side for them
                trough = prism([(116.5, -91), (166, -84.5), (170, -150), (177, -191), (128.5, -197.5), (120, -150)], 8.4, 20, "core", c0=0)
                return boolean(piece, [trough, trough.mirror_x()])
            return piece
        if part != "body":
            return piece
        if role == "upper" and u1 - u0 > 200 and x1 - x0 > 39:                 # the receiver's slab: narrower, the plates give it its width
            # Bright metal above the lit line, near black behind the plates that open. Made here: before the gun is begun its origin is not set.
            for v0, v1, mat in ((-19.0, 5.0, "core"), (5.0, 28.6, "gunmetal")):
                side = prism(rect(3, 224, v0, v1), 16.4, 40, mat)
                piece = boolean(piece, [side, side.mirror_x()])
            return piece
        whole = role in ("muzzle", "stock", "cheek")
        fore_end = u0 > 225 and u1 < 570 and v1 - v0 > 50 and u1 - u0 > 300
        collar = 226 < u0 < 228 and u1 < 239
        rib = role == "upper" and x0 > 19 and u0 > 99 and u1 < 228
        well_plate = role == "lower" and x0 * x1 > 0
        gas_block = 408 < u0 and u1 < 438 and v1 > 20 and role == "small"
        cheek_pin = role == "small" and u1 < -50
        screws = role == "small" and x1 - x0 < 6 and v0 > -12 and u1 - u0 < 6
        return None if whole or fore_end or collar or rib or well_plate or cheek_pin or gas_block or screws else piece

    g = normal_gun("forge", change)
    B, L = "body", "skin_light"
    port = [prism(rect(92, 170, -8, 18.5, c=2.5), -40, 0, "core"), prism(rect(69, 97, -9, 15.5, c=1), -40, 0, "core")]

    def two(part, solid, cut=False):
        other = solid.mirror_x()
        g.add(part, solid, boolean(other, port) if cut else other)

    # -- receiver: three plates a side stand 6 mm off a narrow core.
    U = [2, 60, 130, 190, 208, 224]
    dip = lambda u, a, b: ease(u, 212, 268, a, b)                           # behind it the charging knob passes over the second plate
    x = lambda u: ease(u, 190, 242, 22.9, 20.9)
    p1 = [(u, 21.8, 28.7, 19.4, 20.2) for u in U]
    p2 = [(u, x(u), dip(u, 5.0, 9.6), x(u) - 3.4, dip(u, -6.6, -2.2)) for u in U]
    p3 = [(u, x(u), dip(u, -9.6, -5.2), x(u) - 3.4, dip(u, -20.6, -16.0)) for u in U]
    ends = (0.12, 0.45)
    two(B, plank(p1, rake=ends), True)
    two(B, liner([(4, 22, 19.2, 20.6, 16.8), (222, 21, 17.4, 19.6, 15.2)], t=2.6, out=0, back=2.0), True)
    for k, st in ((2, p2), (3, p3)):
        for side in "lr":
            piece = plank(st, rake=ends)
            under = liner(st, rake=ends)
            pins = [rivet(st[0][3] + 0.25, u, st[0][4] + 3.0) for u in (12, 24, 36)] if k == 3 else [rivet(st[0][3] + 0.2, u, st[0][4] + 2.9) for u in (12, 24)]
            node = f"skin_plate_{k}{side}"
            for s in (piece, under, *pins):
                if side == "r":
                    s = s.mirror_x()
                    s = boolean(s, port) if s.tris() > 40 else s
                g.add(node, s)
            g.pivot(node, 0, 6, (0, -14)[k - 2])
    # The frames of the hull, seen between and under the plates.
    for u in (30, 60, 180, 210):
        two(B, prism(rect(u, u + 3.4, -18.6, 18.6), 15.5, 19.2, "liner", c0=0, c1=0.6), True)
    line = [(8, 20.3, 5.6), (130, 20.3, 5.6), (190, 20.2, 5.6)] + [(u, x(u) - 2.7, dip(u, 5.0, 9.6) + 0.6) for u in (208, 224)]
    s = channel(line)
    g.add(L, s, boolean(s.mirror_x(), port))
    s = backlight([(40, 17.0, -4.0), (222, 17.0, -4.0)])                          # behind the plates: seen only when they are open
    g.add("skin_light_in", s, s.mirror_x())

    # -- fore-end: the same three plates sweep up to the muzzle, a keel plate under them. The old outline is the limit.
    F = [228, 246, 268, 300, 350, 410, 460]
    rise = lambda u, a, b: ease(u, 300, 520, a, b)
    drop = lambda u, a, b: ease(u, 212, 268, a, b)
    f1 = [(u, 14.2, 28.7, 19.4, 19.2 + rise(u, 0, 1.6)) for u in F] + [(510, 13.6, 28.7, 17.4, 21.6), (557, 12.6, 28.6, 14.8, 23.6)]
    f2 = [(u, x(u), drop(u, 5.0, 15.0) + rise(u, 0, 1.6), x(u) - 3.2, drop(u, -6.6, 3.6) + rise(u, 0, 3.0)) for u in F] \
        + [(500, 19.6, 17.0, 16.8, 9.0), (538, 17.4, 18.8, 15.4, 13.6)]
    f3 = [(u, x(u), drop(u, -9.6, 0.6) + rise(u, 0, 3.0), x(u) - 3.2, drop(u, -20.6, -10.8) + rise(u, 0, 4.0)) for u in F] \
        + [(494, 19.4, 5.4, 16.8, -1.6)]
    f4 = [(u, 20.4, -13.6, 12.0, -23.4) for u in (232, 300, 380, 424)] + [(452, 19.4, -10.4, 12.6, -16.8)]
    tip = -0.9
    vents = [prism(slant(rect(u, u + 9, 7.2, 12.6, c=1.6), -0.55, 10), 10, 30, "core") for u in (404, 422, 440)]
    two(B, plank(f1, rake=(0.45, tip)))
    main = plank(f2, rake=(0.45, tip))
    two(B, boolean(main, vents))
    two(B, plank(f3, rake=(0.45, tip)))
    two(B, plank(f4, rake=(0, tip)))
    two(B, liner(f2, rake=(0.45, tip), grow=(0, 5)))
    two(B, liner(f3, rake=(0.45, tip), grow=(0, 6)))
    two(B, liner(f4[:-1] + [(452, 19.4, -10.4, 12.6, -16.8)], rake=(0, tip), out=1.2, grow=(0, 7)))
    for st, us in ((f2, (240, 252)), (f3, (240, 252)), (f3, (470, 481))):
        for u in us:
            i = next(i for i in range(len(st) - 1) if st[i][0] <= u <= st[i + 1][0])
            k = (u - st[i][0]) / (st[i + 1][0] - st[i][0])
            xb, vb = (st[i][j] + (st[i + 1][j] - st[i][j]) * k for j in (3, 4))
            two(B, rivet(xb + 0.2, u, vb + 2.9))
    line = [(u, x(u) - 2.7, drop(u, 5.0, 15.0) + rise(u, 0, 1.6) + 0.6) for u in F] + [(500, 16.9, 17.6), (528, 15.2, 18.7)]
    s = channel([(q[0] + (0 if i else 1), *q[1:]) for i, q in enumerate(line)])
    g.add(L, s, s.mirror_x())
    # The core, the frames round it and the deck on top.
    hull = lambda b, w: [(7.0, 26.8), (12.4 * w, 20), (13.4 * w, b + 7), (8.0, b), (-8.0, b), (-13.4 * w, b + 7), (-12.4 * w, 20), (-7.0, 26.8)]
    g.add(B, skin([[(a, u, v) for a, v in q] for u, q in ((226, hull(-20.5, 1)), (430, hull(-20.5, 1)), (462, hull(-9.5, 1)), (508, hull(3.0, 0.98)))], ["core"] * 8))
    frame = [(8.6, 28.0), (17.4, 19.4), (17.4, -11.4), (9.4, -22.0), (-9.4, -22.0), (-17.4, -11.4), (-17.4, 19.4), (-8.6, 28.0)]
    for u in (244, 282, 320, 358, 396):
        g.add(B, loft([(u, frame), (u + 3.6, frame)], "liner"))
    for u, b in ((434, -13), (472, 0), (505, 9)):
        up = [(8.6, 28.0), (16.2, 19.8), (15.6, b + 4), (11, b), (-11, b), (-15.6, b + 4), (-16.2, 19.8), (-8.6, 28.0)]
        g.add(B, loft([(u, up), (u + 3.6, up)], "liner"))
    g.add(B, loft([(236, [(9.4, -24), (10.4, -21), (-10.4, -21), (-9.4, -24)]), (428, [(9.4, -24), (10.4, -21), (-10.4, -21), (-9.4, -24)])], "core"))
    deck = loft([(230, [(9.6, 27.0), (10.6, 28.4), (9.0, 30), (-9.0, 30), (-10.6, 28.4), (-9.6, 27.0)]),
                 (520, [(9.6, 27.0), (10.6, 28.4), (9.0, 30), (-9.0, 30), (-10.6, 28.4), (-9.6, 27.0)]),
                 (560, [(8.6, 27.4), (9.6, 28.4), (8.0, 29.6), (-8.0, 29.6), (-9.6, 28.4), (-8.6, 27.4)])], "deck")
    g.add(B, boolean(deck, [loft([(u, rect(-5.2, 5.2, 27.7, 40)), (u + 25, rect(-5.2, 5.2, 27.7, 40))], "core") for u in range(240, 480, 33)]))
    # The bulkhead that holds the plates' tips and the tower of the front sight.
    g.add(B, loft_c([(8.4, 28.0), (13.6, 23), (14.8, 14), (11.0, 7), (-11.0, 7), (-14.8, 14), (-13.6, 23), (-8.4, 28.0)], 524, 531, 1.0, "liner"))
    g.add(B, loft_c([(12, -12), (12, 9), (7, 21), (-7, 21), (-12, 9), (-12, -12)], 410, 436, 1.5, "small"))

    # -- stock: the plates fan out to the butt with air between them; a soft pad under the cheek.
    g.add(B, beam([(-9, 19.0, 28.6, 17.2, 16.4), (-60, 16.6, 29.2, 15.6, 12.4), (-150, 16.0, 29.2, 14.8, 6.8), (-196, 15.4, 25.6, 14.4, 2.6), (-238, 15.2, 18.6, 14.2, -5.0)],
                  rake=(0.1, 0)))
    g.add(B, prism([(-30, 27.6), (-36, 30), (-160, 30), (-172, 26.6), (-160, 25.4), (-36, 26)], -13.2, 13.2, "cheek", c=1.6, rnd=True))
    g.add(B, beam([(-9, 19.0, 6.4, 17.6, -7.0), (-60, 16.0, 6.6, 15.0, -8.6), (-150, 15.4, -5.4, 14.4, -26.4), (-238, 15.2, -18.6, 14.2, -47.0)], rake=(0.1, 0)))
    g.add(B, beam([(-9, 18.4, -10.0, 16.8, -21.4), (-60, 15.8, -12.4, 14.8, -23.4), (-150, 15.2, -36.0, 14.2, -56.0), (-238, 15.0, -61.0, 14.2, -96.5)], rake=(0.1, 0)))
    for st in ([(-14, 16.8, 6.4, 15.0, -7.0), (-60, 13.8, 6.6, 12.4, -8.6), (-150, 13.2, -5.4, 12.0, -26.4), (-230, 13.0, -17.4, 11.8, -45.0)],
               [(-14, 16.4, -10.0, 14.4, -20), (-60, 13.6, -12.4, 12.4, -22), (-150, 13.0, -36.0, 12.0, -55.0), (-230, 12.8, -58.6, 11.8, -91)]):
        g.add(B, beam([(u, w, v + 2.2, b, f) for u, w, v, b, f in st], lip=0.6, mat="liner", edge="liner", ends=("liner", "liner")))
    spine = [(-6, 16.6), (-6, -20), (-60, -21), (-100, -29), (-104, -14), (-150, -26), (-150, 4), (-104, 10), (-60, 14)]
    g.add(B, prism(spine, -9.6, 9.6, "core", c=0.6))
    for a, b in ((-176, -170), (-212, -206)):                                    # two struts carry the fan
        g.add(B, prism([(a, 8), (b, 8), (b - 4, -76), (a - 4, -72)], -6.2, 6.2, "liner", c=0.8))
    g.add(B, prism([(-226, 19), (-240, 20), (-240, -98), (-232, -95), (-226, -60)], -13.6, 13.6, "liner", c=1.2))
    for u, v in ((-24, 0.2), (-38, 0.2), (-24, -14.6), (-38, -14.8)):
        two(B, rivet(16.6 if v > -5 else 16.2, u, v, r=1.7))

    # -- magazine well: two short plates carry the line down to the magazine. Its shingles lie in a trough of the bone shell.
    for i in range(3):
        a, h = -26.0 - 17.4 * i, 14.6 + 0.8 * i
        st = [(119, 18.9, a - 7.0, 16.2, a - 7.0 - h), (178 + 0.8 * i, 18.9, a, 16.2, a - h - 1.0)] if i < 2 else [(119, 18.9, a - 7.0, 16.6, -76.6), (180, 18.9, a, 16.6, -76.6)]
        two(B, plank(st, t=3.2, rake=(-0.06, 0.02)))
    front = lambda v: 172 + 4 * (-80 - v) / 70 if v > -150 else 176 + 9 * (-150 - v) / 54
    rear = lambda v: 108 + 4 * (-80 - v) / 70 if v > -150 else 112 + 9 * (-150 - v) / 61
    UP = 6.0
    for i in range(4):
        a, b = -93.5 - 25.6 * i, -93.5 - 25.6 * i - 22.6
        top, low = [(rear(a) + 10.5, a), (front(a) - 7.6, a + UP)], [(front(b) - 7.6, b + UP), (rear(b) + 10.5, b)]
        mid = [(front((a + b) / 2) - 7.6, (a + b) / 2 + UP), (rear((a + b) / 2) + 10.5, (a + b) / 2)]
        ring = lambda e: [(e[0], *top[0]), (e[0], *top[1]), (e[1], *mid[0]), (e[2], *low[0]), (e[2], *low[1]), (e[1], *mid[1])]
        lip = [(u, v - 1.0) for u, v in top]
        s = skin([ring((7.6, 7.6, 7.6)), [(10.8, *top[0]), (10.8, *top[1]), (10.9, *mid[0]), (9.8, *low[0]), (9.8, *low[1]), (10.9, *mid[1])],
                  [(11.7, *lip[0]), (11.7, *lip[1]), (11.0, *mid[0]), (9.9, low[0][0], low[0][1] + 0.4), (9.9, low[1][0], low[1][1] + 0.4), (11.0, *mid[1])]],
                 ["plank_edge", "liner", "liner", "liner", "liner", "liner"], "core", "plank")
        g.add("part_mag", s, s.mirror_x())

    # -- muzzle: three rings that overlap, deep dark ports between them. Same length and bore.
    prof, mats = [(562, 9.4), (567, 11.2)], ["liner"]
    for a in (568, 595.5, 623):
        prof += [(a, 10.2), (a + 0.6, 12.0), (a + 20.0, 14.3), (a + 21.4, 13.4), (a + 21.4, 10.2)]
        mats += ["core", "gunmetal", "gunmetal", "plank_edge", "core"]
    prof += [(647, 10.2), (647.6, 11.8), (650, 11.2), (650, 5), (604, 5), (604, 0)]
    mats += ["core", "plank_edge", "plank_edge", "plank_edge", "cavity", "cavity", "cavity"]
    g.add(B, lathe("u", 0, 0, prof, 28, "plank", mats=mats[:len(prof) - 1] + ["cavity"]))
    for a in (590.4, 617.9):
        for turn in (0, 60, 120, 180, 240, 300):
            g.add(B, prism(rect(a - 1.2, a + 5.4, -1.3, 1.3), 9.6, 12.6, "liner").rot_u(turn, 0))
    return g
