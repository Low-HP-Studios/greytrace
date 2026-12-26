"""The styles: each grows a few hundred locks on a head.

A lock is a pointed ribbon: a line of points (`path`), which way its face looks (`face`) and how wide it
is (`width`) at each of them. Two or three layers lie over each other; the scalp under them is painted
by the game, so no skin shows between two locks.

`flow(place, d, s, root)` in a style says which way hair goes on from a place on the head: `d` is the
direction of that place from the middle, `s` the way along the lock (0 to 1), `root` the direction it
started from. All of them are arrays with one row for each lock.
"""

import numpy as np

from hair.head import ease, height_of, look_up, toward, turn_of, unit


class Locks:
    def __init__(self):
        self.groups = []
        self.band = None  # middle and axis of a band that holds the hair together
        self.over_ears = False  # else nothing goes through an ear

    def add(self, path, face, width, layer, arch=0.28, soft=0.55):
        """`layer` 0 (inner) to 1 (outer) for the color; `arch`: how round the ribbon is across; `soft`: share of the head's own roundness in the light on it."""
        self.groups.append((path, face, width, np.broadcast_to(np.asarray(layer, float), (len(path),)), arch, soft))


# ---- roots ----


def spread(rng, count, keep, jitter=0.02):
    """`count` directions evenly over the ball, a little out of line, those that `keep` wants."""
    i = np.arange(count) + 0.5
    z = 1 - 2 * i / count
    a = np.pi * (1 + 5**0.5) * i
    r = np.sqrt(1 - z * z)
    d = np.stack([r * np.cos(a), r * np.sin(a), z], 1)
    d = unit(d + rng.normal(0, jitter, d.shape))
    return d[keep(d)]


def edge(head, rng, farthest, count, above=1.5):
    """A row of roots along the hairline, evenly along its way, from one side to the other up to the turn `farthest`."""
    turns = np.linspace(-farthest, farthest, 721)
    line = toward(np.radians(turns), np.radians(head.line(abs(turns))))
    way = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
    at = np.interp(np.linspace(0, way[-1], count) + rng.normal(0, 0.25 * way[-1] / count, count), way, turns)
    heights = head.line(abs(at)) + above + rng.uniform(-1.0, 1.8, count)
    return toward(np.radians(at), np.radians(heights))


# ---- locks ----


def grow(head, rng, roots, flow, length, height, steps, rise=0.35, tip=0.0, wander=0.15, roll=0.25, hang=None):
    """Lays a lock from each root along `flow`, `length` metres long.

    `height(d, s, root)`: metres off the skin, reached after the part `rise` of the lock; the last
    third stands off by `tip` more. `wander`: how far locks lean out of the flow, `roll`: how far they
    turn about their own way (radians). `hang(place, d, s)`: 0 to 1, how much a lock hangs free there
    instead of lying on the head.
    """
    count = len(roots)
    path, face = np.zeros((count, steps, 3)), np.zeros((count, steps, 3))
    under = -0.0005
    place = head.middle + roots * (head.radius(roots) + under)[:, None]
    lean = rng.normal(0, wander, (count, 1))
    for i in range(steps):
        s = i / (steps - 1)
        d = unit(place - head.middle)
        off = under + (height(d, s, roots) - under) * float(ease(s, -0.05, rise)) + tip * max(s - 0.6, 0) / 0.4
        least = (head.radius(d) + off)[:, None]
        free = 0.0
        if hang is None:
            place = head.middle + d * least
        else:
            # Pushed out of the head, but not pulled in to it.
            free = hang(place, d, s)[:, None]
            now = np.linalg.norm(place - head.middle, axis=1, keepdims=True)
            place = head.middle + d * np.where(now > least, least * (1 - free) + now * free, least)
        path[:, i], face[:, i] = place, d
        way = flow(place, d, s, roots)
        way = unit(way - (way * d).sum(1, keepdims=True) * d * (1 - free))
        way = unit(way + np.cross(way, d) * lean * (1 if i else 1.5))
        place = place + way * (length / (steps - 1))[:, None]
    return path, square(path, face, rng.normal(0, roll, count))


def square(path, face, roll=None):
    """The faces square to the way of the lock, turned about it by `roll`."""
    way = unit(np.gradient(path, axis=1))
    across = unit(np.cross(way, face))
    face = unit(np.cross(across, way))
    if roll is None:
        return face
    roll = roll[:, None, None]
    return unit(face * np.cos(roll) + across * np.sin(roll))


def cut(path, face, lowest, steps, early=1.0):
    """Cuts each lock at its height `lowest` and shares its points out again; with `early` over 1 more of them lie near the root."""
    paths, faces = np.zeros((len(path), steps, 3)), np.zeros((len(path), steps, 3))
    for i in range(len(path)):
        z = path[i, :, 2]
        below = np.nonzero(z < lowest[i])[0]
        end = len(z) - 1.0
        if len(below) and below[0] > 0:
            j = below[0]
            end = j - 1 + (z[j - 1] - lowest[i]) / max(z[j - 1] - z[j], 1e-6)
        at, own = end * np.linspace(0, 1, steps) ** early, np.arange(len(z))
        for axis in range(3):
            paths[i, :, axis] = np.interp(at, own, path[i, :, axis])
            faces[i, :, axis] = np.interp(at, own, face[i, :, axis])
    return paths, unit(faces)


def leaf(steps, widest, root=0.35, full=0.25, power=2.6, end=0.0):
    """Widths of a lock: `root` of the widest at the skin, all of it after the part `full`, down to `end` of it at the tip; the higher `power`, the later it narrows."""
    s = np.linspace(0, 1, steps)
    shape = np.maximum((root + (1 - root) * ease(s, 0, full)) * (1 - s**power), end * s)
    return widest[:, None] * shape[None]


# ---- styles ----


def crop(head, rng):
    """Short on top and combed forward; the sides are only painted on the scalp."""
    locks = Locks()

    def lowest(root):
        return 22 + 10 * ease(turn_of(root), 60, 150)

    def flow(_place, _d, _s, root):
        top = ease(height_of(root), lowest(root), lowest(root) + 16)[:, None]
        crown = ease(root[:, 1:2], 0.25, 0.75)
        ahead = np.array([0.22, -1.0, 0]) + np.array([0.55, 0, 0]) * root[:, :1]
        swirl = np.array([0.9, -0.1, 0]) * crown
        return (ahead * (1 - 0.6 * crown) + swirl) * top + (1 - top) * np.array([0, -0.35, -1.0])

    for layer, (count, off, wide, long) in enumerate(
        ((620, 0.0045, 0.0145, 0.030), (700, 0.0100, 0.0125, 0.034), (860, 0.0150, 0.0108, 0.033))
    ):
        roots = spread(rng, count, lambda d: (head.above_line(d) > 1.5) & (height_of(d) > lowest(d) + 2 * layer))
        if layer:
            roots = np.vstack([roots, edge(head, rng, 46, 20 + 6 * layer, 2 + 2 * layer)])
        top = ease(height_of(roots), lowest(roots) - 2, lowest(roots) + 16)
        length = (0.015 + (long - 0.015) * top) * rng.uniform(0.8, 1.2, len(roots))
        path, face = grow(
            head, rng, roots, flow, length,
            lambda _d, _s, root: 0.0016 + off * ease(height_of(root), lowest(root) - 4, lowest(root) + 20),
            steps=6, rise=0.5, tip=0.0035 * layer / 2, wander=0.24, roll=0.26,
        )
        width = wide * (0.7 + 0.3 * top) * rng.uniform(0.75, 1.2, len(roots))
        locks.add(path, face, leaf(6, width, root=0.6, power=3.2), 0.35 + 0.65 * layer / 2)
    return locks


def swept(head, rng):
    """Up from the forehead and back over the head."""
    locks = Locks()

    def lowest(root):
        return 18 + 6 * ease(turn_of(root), 70, 150)

    def flow(_place, _d, s, root):
        top = ease(height_of(root), lowest(root) - 4, lowest(root) + 14)[:, None]
        front = ease(-root[:, 1:2], 0.1, 0.8)
        back = np.array([0.30, 1.0, 0]) + np.array([0, 0, 1.1]) * (1 - s) * front + np.array([-0.35, 0, 0]) * root[:, :1]
        return back * top + (1 - top) * np.array([0, 1.0, -0.45])

    for layer, (count, off, wide) in enumerate(((330, 0.006, 0.021), (330, 0.014, 0.019), (330, 0.0215, 0.018))):
        roots = spread(rng, count, lambda d: (head.above_line(d) > 1.5) & (height_of(d) > lowest(d)))
        roots = np.vstack([roots, edge(head, rng, 50, 16 + 7 * layer, 1.5 + 2.5 * layer)])
        top = ease(height_of(roots), lowest(roots) - 2, lowest(roots) + 18)
        length = (0.030 + 0.050 * top) * rng.uniform(0.85, 1.2, len(roots))

        def height(_d, s, root):
            front = ease(-root[:, 1], -0.05, 0.72)
            return 0.0016 + off * ease(height_of(root), lowest(root) - 6, lowest(root) + 22) * (0.42 + 0.80 * front * (1 - 0.35 * s))

        path, face = grow(head, rng, roots, flow, length, height, steps=8, rise=0.42, wander=0.10, roll=0.2)
        width = wide * (0.65 + 0.35 * top) * rng.uniform(0.75, 1.2, len(roots))
        locks.add(path, face, leaf(8, width, root=0.45, power=3), 0.35 + 0.65 * layer / 2)
    return locks


def bob(head, rng):
    """To the chin, parted on one side, tucked behind the ears."""
    locks = Locks()
    size = head.scale
    # The part runs from the forehead back to the crown; hair falls away from its nearest point.
    part, crown = -0.295, 0.42

    def away(d):
        return np.stack([d[:, 0] - part, np.maximum(d[:, 1] - crown, 0), 0 * d[:, 0]], 1)

    def flow(_place, d, s, root):
        turn, height = turn_of(d), height_of(d)
        on_top = ease(height, 14, 58)[:, None]
        back = 0.12 + 1.1 * ease(-root[:, 1], 0.42, 0.74)
        out = unit(unit(away(d)) + np.stack([0 * back, back, 0 * back], 1) * (1 - 0.6 * s))
        way = on_top * out + (1 - on_top) * np.array([0, 0.10, -1.0])
        # Where it comes near the forehead's hairline it turns back, or it would lie on the face.
        near = 0.75 * (ease(head.above_line(d), 26, 4) * ease(turn, 82, 60))[:, None]
        way = way * (1 - near) + near * np.array([0, 1.0, 0.1])
        over_ear = (ease(turn, 116, 96) * ease(height, 44, 20))[:, None]
        return (1 - over_ear) * way + over_ear * np.array([0, 1.0, -0.42])

    ends = head.middle[2] - 0.128 * size

    def hang(place, _d, _s):
        return ease(place[:, 2], head.middle[2], head.middle[2] - 0.05) * 0.80

    # Ends of the locks: they hang in strands of a few centimetres, some longer than others.
    waves = rng.uniform(0, 6.28, 3)

    def end_at(root):
        turn = np.arctan2(root[:, 0], -root[:, 1])
        strand = np.sin(9 * turn + waves[0]) * 0.5 + np.sin(17 * turn + waves[1]) * 0.35 + np.sin(29 * turn + waves[2]) * 0.3
        return 0.0055 * strand

    for layer, (count, off, wide) in enumerate(((54, 0.004, 0.047), (86, 0.009, 0.030), (240, 0.0140, 0.0190))):
        roots = spread(rng, count, lambda d: (head.above_line(d) > 2.0) & ((height_of(d) > 8) | (turn_of(d) > 112)))
        roots = roots[np.linalg.norm(away(roots), axis=1) > 0.05]
        # A row along each side of the part, and one round its end at the crown.
        y = np.linspace(-0.74, crown, 9 + 5 * layer)
        up = np.sqrt(np.maximum(0.9 - y * y, 0.05))
        sides = np.vstack([unit(np.stack([part + 0 * y + side * (0.022 + 0.026 * layer), y, up], 1)) for side in (-1, 1)])
        q = np.linspace(-0.5 * np.pi, 0.5 * np.pi, 9 + 2 * layer) + 0.1 * layer
        round_ = np.stack([part + np.sin(q) * (0.03 + 0.03 * layer), crown + np.cos(q) * (0.03 + 0.03 * layer)], 1)
        round_ = np.concatenate([round_, np.sqrt(1 - (round_**2).sum(1, keepdims=True))], 1)
        front = edge(head, rng, 62, 32 + 4 * layer, 0.8 + 1.8 * layer)
        roots = np.vstack([roots, sides[head.above_line(sides) > 2.0], round_, front])

        z = (head.middle + roots * 0.09 * size)[:, 2]
        length = np.maximum((z - ends) * 0.92, 0.02) + ease(roots[:, 2], 0.1, 1.0) * 0.045 * size
        length = 1.4 * (length + ease(-roots[:, 1], 0.0, 0.9) * 0.075 * size)

        # In strands: some lie a little higher than their neighbors, which breaks up the shell.
        strand = 1 + 0.14 * layer * rng.uniform(-1, 1, len(roots))

        def height(d, _s, _root):
            at_ear = ease(turn_of(d), 110, 80) * ease(height_of(d), 40, 12)
            from_part = 0.30 + 0.70 * ease(np.linalg.norm(away(d), axis=1), 0.0, 0.42)
            # Few locks start over the forehead, and what stands off there floats; on the crown it makes a peak.
            low = 1 - 0.55 * ease(-d[:, 1], 0.05, 0.6) - 0.30 * ease(d[:, 2], 0.6, 0.95) * ease(-d[:, 1], 0.5, 0.0)
            return 0.0018 + off * strand * (0.55 + 0.45 * ease(d[:, 2], -0.3, 0.5)) * (1 - 0.45 * at_ear) * low * from_part

        path, face = grow(head, rng, roots, flow, length, height, steps=18, rise=0.18, wander=0.035, roll=0.24, hang=hang)
        lowest = ends + end_at(roots) + rng.uniform(-0.011, 0.013, len(roots)) - 0.004 * (layer < 2)
        path, face = cut(path, face, lowest, 10 if layer == 2 else 8, early=1.3)
        # The ends turn in toward the neck, each by its own amount, and sway to one side.
        down = ease(path[..., 2], ends + 0.045, ends - 0.005)[..., None]
        out = unit((path - head.middle) * np.array([1, 1, 0]))
        path = path - out * down * rng.uniform(0.002, 0.012, (len(path), 1, 1)) + np.cross(out, [0, 0, 1]) * down * rng.normal(0, 0.0035, (len(path), 1, 1))
        width = wide * rng.uniform(0.6, 1.25, len(roots))
        # A lock that would lie past the temple, beside the eye, is left out.
        d = unit(path - head.middle)
        free = ~((turn_of(d) < 58) & (head.above_line(d) < -6) & (height_of(d) > -45)).any(1)
        path, face, width = path[free], face[free], width[free]
        locks.add(path, square(path, face), leaf(path.shape[1], width, root=0.45, power=2.2), 0.30 + 0.70 * layer / 2, arch=0.40, soft=0.34)
    return locks


def layers(head, rng):
    """To the jaw in soft layers, parted a little to one side: it lies over the ears and comes forward beside the face."""
    locks = Locks()
    locks.over_ears = True
    size = head.scale
    part, crown, opening = -0.24, 0.40, 47.5

    def lerp(a, b, t):
        return a + (b - a) * t

    # Where the part begins, at the hairline.
    ahead = np.linspace(-0.9, 0, 91)
    on_part = np.stack([part + 0 * ahead, ahead, np.sqrt(1 - part**2 - ahead**2)], 1)
    first = ahead[np.argmax(head.above_line(on_part) > 2.0)]

    # How far off the skin the outside of the hair is all round at the height of the ears, which are under it.
    round_ = np.radians(np.arange(-180, 181, 3))
    heights = np.radians([4, 0, -6, -12, -18, -24])
    wide = np.max([look_up(head.whole, toward(round_, h)) * np.cos(h) for h in heights], axis=0)
    wide = np.max([np.roll(wide[:-1], k) for k in range(-3, 4)], axis=0)
    for _ in range(6):
        wide = (wide + np.roll(wide, 1) + np.roll(wide, -1)) / 3
    girth = np.append(wide, wide[0])

    # Below the ears it falls in strands, each with its own length.
    middles, at = [], -178.0
    while at < 178:
        middles.append(at)
        at += rng.uniform(8, 15)
    middles = np.array(middles)
    longer = rng.uniform(-0.009, 0.010, len(middles))
    fuller = rng.uniform(-0.0045, 0.0045, len(middles))
    turned = rng.uniform(-0.006, 0.004, len(middles))
    waves = rng.uniform(0, 6.28, 4)

    for layer, (count, off, broad) in enumerate(((42, 0.004, 0.040), (70, 0.009, 0.026), (108, 0.0140, 0.0180), (16, 0.0165, 0.0125))):
        side = np.where(np.arange(count) % 2, 1.0, -1.0)
        share = (np.arange(count) // 2 + rng.uniform(0.1, 0.9, count)) / (count / 2)
        # A few more in front, where one looks.
        turn = lerp(opening, 180.0, share**1.15) if layer < 3 else lerp(opening - 4, 74, share)

        # Roots: along the part from the forehead to the crown, then round its end.
        t = (turn - opening) / (180 - opening)
        y = np.interp(t, [0, 0.10, 0.72, 1], [first, first + 0.10, crown, crown])
        q = np.interp(t, [0.72, 1], [0.0, 0.5 * np.pi])
        gap = 0.014 + 0.014 * min(layer, 2)
        x = part + side * np.cos(q) * gap
        y = y + np.sin(q) * gap
        roots = unit(np.stack([x, y, np.sqrt(np.maximum(1 - x * x - y * y, 0.02))], 1))
        low = head.above_line(roots) < 1.5
        roots[low] = toward(np.arctan2(roots[low, 0], -roots[low, 1]), np.radians(head.line(turn_of(roots[low])) + 1.5 + 1.5 * layer))

        front = ease(turn, 92, opening)[:, None]
        strand = np.argmin(abs((side * turn)[:, None] - middles[None]), 1)
        end = -(0.113 + 0.005 * ease(turn, 60, 110) - 0.008 * ease(turn, 120, 155)) * size + longer[strand] + rng.uniform(-0.004, 0.004, count)
        if layer == 2:
            # Layers: about half of the outer locks end higher.
            up = rng.uniform(0.010, 0.046, count) + 0.026 * ease(turn, 74, 56)
            end = end + np.where(rng.random(count) < 0.55, up, 0) * size
        elif layer == 3:
            # Loose ones along the face, which break its edge: from the cheekbone to the jaw.
            end = -rng.uniform(0.050, 0.108, count) * size
        else:
            end = end + 0.004 * (layer == 0)

        steps = 60
        s = np.linspace(0, 1, steps)[None]
        over = np.clip(s / 0.52, 0, 1)  # over the head
        down = np.clip((s - 0.52) / 0.48, 0, 1)  # beside it
        # Over the head: the short way to the place where it falls, in front in an arch that leaves the forehead free.
        goal = toward(np.radians(side * turn), np.radians(np.full(count, 2.0)))
        angle = np.arccos(np.clip((roots * goal).sum(1), -1, 1))[:, None]
        d = (np.sin((1 - over) * angle)[..., None] * roots[:, None] + np.sin(over * angle)[..., None] * goal[:, None]) / np.sin(angle)[..., None]
        arch = np.sin(np.pi * over**0.8) * (0.02 + (0.17 - 0.055 * side[:, None]) * front)
        d = unit(d + np.array([0, 0.25, 1.0]) * arch[..., None])
        way = np.arctan2(d[..., 0], -d[..., 1])
        height = height_of(d)

        def lie(d):
            """From the middle of the head to the lock where it lies on the head."""
            from_part = 0.4 * (s > 0) + 0.6 * ease(over, 0, 0.30)
            top = ease(height_of(d), 5, 60)
            return head.radius(d) + 0.0008 + off * (0.75 + 0.30 * top) * from_part

        far = lie(d)
        flat = np.interp(np.degrees(way), np.degrees(round_), girth) + off * 0.55
        far = far + (np.maximum(flat, far) - far) * ease(height, 34, 4)
        place = d * far[..., None]

        # Beside it: down from there, a little fuller at the cheeks, and in toward the neck at the end.
        z = lerp(place[:, -1:, 2], end[:, None], down)
        fall = ease(z, 0, -0.085 * size)
        phase = 2.2 * np.sin(np.radians(side * turn) * 2 + waves[0])[:, None] + rng.normal(0, 0.45, (count, 1))
        wave = np.sin(z / (0.080 * size) * 2 * np.pi + phase) * ease(z, 0.02, -0.07)
        gather = (0.42 - 0.12 * front) * ease(z, -0.03 * size, end[:, None])
        to = np.degrees(way[:, -1:]) * 0 + (side * turn)[:, None]
        to = to + (middles[strand][:, None] - to) * gather - side[:, None] * front * 11 * fall + 6.0 * wave
        r = flat[:, -1:] + 0.002 * ease(z, 0, -0.03 * size) - (0.021 + 0.003 * front - turned[strand][:, None]) * ease(z, -0.030 * size, -0.122 * size)
        r = r + fuller[strand][:, None] * fall + 0.0045 * np.sin(z / (0.080 * size) * 2 * np.pi + phase + 1.3) * fall
        # The last two centimetres turn in, each lock by its own amount.
        r = r - ease(z, end[:, None] + 0.024, end[:, None]) * rng.uniform(-0.004, 0.012, (count, 1))
        beside = np.stack([np.sin(np.radians(to)) * r, -np.cos(np.radians(to)) * r, z], -1)
        place = np.where((s > 0.52)[..., None], beside, place)

        # Even steps, a few more of them near the root and the end; never through the skin.
        long = np.concatenate([np.zeros((count, 1)), np.cumsum(np.linalg.norm(np.diff(place, axis=1), axis=2), 1)], 1)
        rows = (11, 13, 14, 14)[layer]
        path = np.zeros((count, rows, 3))
        for i in range(count):
            path[i] = np.stack([np.interp(np.linspace(0, long[i, -1], rows), long[i], place[i, :, axis]) for axis in range(3)], 1)
        for _ in range(2):
            path[:, 1:-1] = path[:, 1:-1] / 2 + (path[:, :-2] + path[:, 2:]) / 4
        away = np.linalg.norm(path, axis=2)
        d = path / away[..., None]
        skin = np.maximum(head.radius(d), look_up(head.whole, d) * (height_of(d) > -45)) + 0.0015 + 0.002 * layer
        skin[:, 0] = 0
        path = d * np.maximum(away, skin)[..., None]

        out = unit(d * np.array([1, 1, 0.25]) * ease(-d[..., 2:], -0.3, 0.2) + d * (1 - ease(-d[..., 2:], -0.3, 0.2)))
        width = broad * size * rng.uniform(0.65, 1.25, count)
        face = square(path, out, rng.normal(0, 0.16, count))
        # What would come nearer to the eyes and the mouth than this is left out.
        side_way = np.degrees(width[:, None] / 2 / np.linalg.norm(path[..., :2], axis=2))
        free = ~((turn_of(d) - side_way * 0.8 < 33) & (height_of(d) < 15) & (height_of(d) > -46)).any(1)
        path, face, width = path[free], face[free], width[free]
        locks.add(head.middle + path, face, leaf(rows, width, root=0.70, power=2.7, end=0.04), 0.30 + 0.70 * min(layer, 2) / 2, arch=0.34, soft=0.38)
    return locks


def knot(head, rng):
    """All of it drawn back into a knot."""
    locks = Locks()
    axis = unit(np.array([0, 0.80, 0.60]))
    base = head.middle + axis * (head.radius(axis[None])[0] + 0.004)

    def flow(place, _d, s, root):
        return unit(base - place) + np.array([0, 0, 0.55]) * (1 - s) * ease(-root[:, 1:2], 0.2, 0.8)

    for layer, (count, off, wide, row) in enumerate(((230, 0.003, 0.025, 74), (270, 0.007, 0.020, 66))):
        roots = spread(rng, count, lambda d: (head.above_line(d) > 1.2) & (d @ axis < 0.95))
        roots = np.vstack([roots, edge(head, rng, 180, row, 1.0 + layer * 3)])
        length = np.arccos(np.clip(roots @ axis, -1, 1)) * 0.100 * head.scale * rng.uniform(0.94, 1.0, len(roots))
        path, face = grow(
            head, rng, roots, flow, length,
            lambda d, _s, _root: 0.0012 + off * (0.5 + 0.7 * ease(d[:, 2], 0.2, 0.8)),
            steps=7, rise=0.25, wander=0.02, roll=0.14,
        )
        width = wide * rng.uniform(0.7, 1.2, len(roots))
        locks.add(path, face, leaf(7, width, power=8, root=0.5), 0.45 + 0.55 * layer, arch=0.32, soft=0.45)

    # The knot itself: strands wound over a ball.
    u = unit(np.cross(axis, [1, 0, 0]))
    v = np.cross(axis, u)
    count, steps, ball = 42, 10, 0.0290 * head.scale
    s = np.linspace(0, 1, steps)[None]
    inner = (np.arange(count) % 2)[:, None]
    down = np.radians(118 - np.where(inner, 121, 98) * s)
    round_ = np.arange(count)[:, None] / count * 2 * np.pi + rng.normal(0, 0.05, (count, 1)) + rng.normal(2.0, 0.14, (count, 1)) * s
    d = (np.sin(down) * np.cos(round_))[..., None] * u + (np.sin(down) * np.sin(round_))[..., None] * v + (np.cos(down) * 0.8)[..., None] * axis
    path = base + axis * 0.020 + d * (ball * (1 + rng.normal(0, 0.05, (count, 1)) + 0.03 * (1 - inner)))[..., None]
    width = 0.0165 * head.scale * rng.uniform(0.85, 1.15, count)
    locks.add(path, square(path, unit(d)), leaf(steps, width, root=0.8, power=5), 0.9)
    locks.band = (base + axis * 0.003, axis)
    return locks


def curls(head, rng):
    """Short ringlets: strips wound round small rollers that lie on the head, away from the crown."""
    locks = Locks()
    per_turn = 6
    for layer, (count, off, size, long, turns) in enumerate(((205, 0.0, 0.0074, 0.021, 1.5), (228, 0.0075, 0.0078, 0.024, 2.0))):
        roots = spread(rng, count, lambda d: head.above_line(d) > 5.0, jitter=0.05)
        # On the neck and along the hairline they are smaller and closer together.
        low = spread(rng, 480, lambda d: (head.above_line(d) > 5.0) & (height_of(d) < -6), jitter=0.05)
        row = low if layer == 0 else edge(head, rng, 180, 40, 4.5)
        small = np.concatenate([np.ones(len(roots)), np.full(len(row), 0.72)])
        roots = np.vstack([roots, row])
        count = len(roots)
        up = ease(height_of(roots), -25, 45)
        small = small * (0.80 + 0.30 * up) * rng.uniform(0.82, 1.2, count)
        # Which way the roller lies: down from the crown, and a good deal to either side.
        down = roots * roots[:, 2:] - np.array([0, 0, 1.0]) + np.array([0, -0.5, 0]) * ease(roots[:, 2:], 0.5, 0.9)
        down = unit(down - (down * roots).sum(1, keepdims=True) * roots)
        lean = rng.normal(0, 0.85, (count, 1))
        along = down * np.cos(lean) + np.cross(roots, down) * np.sin(lean)
        steps = int(per_turn * turns) + 1
        s = np.linspace(0, 1, steps)[None]
        way = long * small[:, None] * (s - 0.5)
        d = unit(roots[:, None] + along[:, None] * (way / head.radius(roots)[:, None])[..., None])
        side = unit(np.cross(d, along[:, None]))
        radius = size * small[:, None] * (1.0 - 0.35 * s**2)
        lift = off * (0.15 + 0.95 * up) * rng.uniform(0.5, 1.2, count)
        middle = head.middle + d * (head.radius(d) + radius * 0.55 + lift[:, None] * (0.7 + 0.3 * s))[..., None]
        q = rng.uniform(0, 6.28, (count, 1)) + rng.choice([-1, 1], (count, 1)) * 2 * np.pi * turns * s
        out = np.cos(q)[..., None] * d + np.sin(q)[..., None] * side
        path = middle + out * radius[..., None]
        width = long / turns * small * rng.uniform(0.78, 1.0, count)
        locks.add(path, square(path, out), leaf(steps, width, root=0.75, full=0.15, power=5, end=0.35), 0.30 + 0.70 * layer, arch=0.30, soft=0.25)
    return locks


STYLES = {"crop": crop, "swept": swept, "curls": curls, "bob": bob, "layers": layers, "knot": knot}
