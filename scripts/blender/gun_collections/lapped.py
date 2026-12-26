"""The plates of the long guns: as `plank` and `beam` of shapes.py, but the lower half lies one step further in, like a second board
under the first. The step is more than looks: on a long plate that tapers, a line between two colours inside one face is drawn
by the texture and comes out as stairs; along a step it is an edge of the mesh and stays straight.
"""

from gun_collections.shapes import raked, skin


def lapped(stations, t=2.8, lip=1.1, low=0.36, step=0.9, rake=(0.0, 0.0), mat="plank", edge="plank_edge", foot=0.7, ends=("plank_edge", "plank_edge"), back=True):
    """stations: (u, x of the top edge, v of it, x of the foot, v of it), on the left side. The foot has to lie further in than `step`."""
    def section(xt, vt, xb, vb):
        crease = vt * low + vb * (1 - low)
        return [(xt - t, vt), (xt - lip, vt), (xt, vt - lip), (xt - 0.1, crease), (xt - step, crease - 0.25), (xb, vb + foot), (xb - foot, vb), (xb - t, vb)]
    return skin(raked(stations, section, rake), [edge, edge, mat, "liner", mat + "_low", "liner", "liner", "core" if back else None], *ends)


def lapped_beam(stations, lip=1.1, low=0.36, step=0.9, foot=0.8, rake=(0.0, 0.0), mat="plank", edge="plank_edge", top=None, ends=("plank_edge", "plank_edge")):
    """Through the whole width of a gun, for a stock. stations: (u, half width at the top, v, half width at the foot, v)."""
    def section(w, vt, wb, vb):
        crease = vt * low + vb * (1 - low)
        half = [(w - lip, vt), (w, vt - lip), (w - 0.1, crease), (w - step, crease - 0.25), (wb, vb + foot), (wb - foot, vb)]
        return half + [(-x, v) for x, v in reversed(half)]
    side = [edge, mat, "liner", mat + "_low", "liner"]
    return skin(raked(stations, section, rake), [*side, "liner", *reversed(side), top or mat], *ends)


def folded(stations, mats, t=2.0, rake=(0.0, 0.0), ends=("plank_edge", "plank_edge"), back=None):
    """A plate bent over an edge of the gun, on its left side. stations: (u, [(x, v), ...]) with the outer line from the top down,
    mats: one role for each stretch of that line. back: the role of its inner side, which only a plate that opens needs."""
    rings, last = [], len(stations) - 1
    for i, (u, line) in enumerate(stations):
        inner = []
        for j, (x, v) in enumerate(line):
            (ax, av), (bx, bv) = line[max(j - 1, 0)], line[min(j + 1, len(line) - 1)]
            dx, dv = bx - ax, bv - av
            size = (dx * dx + dv * dv) ** 0.5
            inner.append((x + dv / size * t, v - dx / size * t))
        k = rake[0] if i == 0 else rake[1] if i == last else 0.0
        top = max(v for _, v in line)
        rings.append([(x, u + k * (top - v), v) for x, v in [*line, *reversed(inner)]])
    return skin(rings, [*mats, "liner", *[back] * len(mats), "liner"], *ends)
