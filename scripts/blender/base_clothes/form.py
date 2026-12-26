"""The shape under the clothes. Everything a body wears is laid round it, and none of it is ever drawn.

The female body came with a chest that showed through whatever was laid over it. `calm_chest` takes that
relief out and puts one low, wide, soft shape in its place, as under a sports top. It is done once, here,
so the T-shirt, the fitted suit, the four outfits, the bots and the dummies all get it.
"""

import numpy as np
from mathutils import Vector

from outfits.wrap import ease, tree_of

from .cut import straight_down

STEP = 0.006
TURN_STEP = 3.0
# Around the chest: degrees to each side, and heights from the Spine2 joint.
HALF, LOW, HIGH = 84.0, -0.085, 0.185
# The soft shape: how far it stands out, over how many degrees, its height over the Spine2 joint, and how far
# it runs out below and above.
OUT, WIDE, PEAK, FALL, RISE = 0.012, 76.0, 0.050, 0.115, 0.150


# The small of the back is filled up by this share of what a cloth from the shoulder blades to the seat bridges.
BACK_FILLED = 0.55


def around(tree, middle, turns, zs):
    """Distance of the skin from a line up through the trunk, by height and turn (degrees, 0 ahead)."""
    out = np.full((len(zs), len(turns)), np.nan)
    for i, z in enumerate(zs):
        for j, turn in enumerate(np.radians(turns)):
            way = Vector((np.sin(turn), -np.cos(turn), 0))
            hit = tree.ray_cast(Vector((0, middle, z)) + way * 0.6, -way)[0]
            if hit is not None:
                out[i, j] = np.hypot(hit[0], hit[1] - middle)
    return out


def bridge(y, inside):
    """The same sheet with everything `inside` laid as flat and as smooth as its rim allows."""
    rows, cols = y.shape
    index = -np.ones(y.shape, int)
    index[inside] = np.arange(inside.sum())
    # Least bending: the Laplacian of the Laplacian is 0 inside.
    kernel = {(0, 0): 20, (1, 0): -8, (-1, 0): -8, (0, 1): -8, (0, -1): -8, (1, 1): 2, (1, -1): 2, (-1, 1): 2, (-1, -1): 2,
              (2, 0): 1, (-2, 0): 1, (0, 2): 1, (0, -2): 1}
    count = int(inside.sum())
    matrix, right = np.zeros((count, count)), np.zeros(count)
    for i, j in zip(*np.nonzero(inside)):
        row = index[i, j]
        for (di, dj), k in kernel.items():
            a, b = min(max(i + di, 0), rows - 1), min(max(j + dj, 0), cols - 1)
            if inside[a, b]:
                matrix[row, index[a, b]] += k
            else:
                right[row] -= k * y[a, b]
    out = y.copy()
    out[inside] = np.linalg.solve(matrix, right)
    return out


def calm_chest(body, skin):
    """Metres each point of the body moves; `skin` are the faces of the trunk without the arms."""
    tree = tree_of(body.points, skin)
    base, middle = body.joints["Spine2"][2], body.joints["Spine2"][1] + 0.02
    turns = np.arange(-HALF - 12, HALF + 12.1, TURN_STEP)
    zs = np.arange(base + LOW - 0.03, base + HIGH + 0.03, STEP)
    far = around(tree, middle, turns, zs)
    for row in far:
        ok = ~np.isnan(row)
        row[~ok] = np.interp(turns[~ok], turns[ok], row[ok])
    turn, z = np.meshgrid(turns, zs)
    high = z - base
    round_ = (np.abs(turn) / HALF) ** 4 + np.abs((high - (LOW + HIGH) / 2) / ((HIGH - LOW) / 2)) ** 4
    calm = bridge(far, round_ < 1)
    d = high - PEAK
    share = np.clip(1 - np.abs(turn / WIDE) ** 2.2, 0, 1) ** 1.6 * np.exp(-((d / np.where(d > 0, RISE, FALL)) ** 2) * 2.2)
    move = calm + OUT * share - far

    return shift(body, skin, middle, turns, zs, far, move)


def straighten_back(body, skin):
    """The same for the small of the back: clothes of any kind fall past it, they do not show it."""
    tree = tree_of(body.points, skin)
    middle = body.joints["Spine2"][1] + 0.02
    turns = np.arange(180 - 96, 180 + 96.1, TURN_STEP)
    zs = np.arange(body.joints["Hips"][2] - 0.10, body.joints["Spine2"][2] + 0.16, STEP)
    far = around(tree, middle, turns, zs)
    for row in far:
        ok = ~np.isnan(row)
        row[~ok] = np.interp(turns[~ok], turns[ok], row[ok])
    side = 1 - ease(np.abs(turns - 180), 45, 94)
    ends = ease(zs, zs[0], zs[0] + 0.03) * (1 - ease(zs, zs[-1] - 0.03, zs[-1]))
    return shift(body, skin, middle, turns, zs, far, (straight_down(far) - far) * BACK_FILLED * side * ends[:, None])


def shift(body, skin, middle, turns, zs, far, move):
    """`move` is by how much the skin goes out at each height and turn; what lies under it does not come along."""
    points = body.points
    way = points[:, :2] - [0, middle]
    own = np.linalg.norm(way, axis=1)
    centre = (turns[0] + turns[-1]) / 2
    at = np.degrees(np.arctan2(way[:, 0], -way[:, 1]))
    at = centre + (at - centre + 180) % 360 - 180
    i = np.clip((points[:, 2] - zs[0]) / STEP, 0, len(zs) - 1.001)
    j = np.clip((at - turns[0]) / TURN_STEP, 0, len(turns) - 1.001)
    a, b = i.astype(int), j.astype(int)
    f, g = i - a, j - b

    def pick(grid):
        return (grid[a, b] * (1 - g) + grid[a, b + 1] * g) * (1 - f) + (grid[a + 1, b] * (1 - g) + grid[a + 1, b + 1] * g) * f

    trunk = np.zeros(len(points), bool)
    trunk[np.unique(skin)] = True
    within = trunk & (at > turns[0]) & (at < turns[-1]) & (points[:, 2] > zs[0]) & (points[:, 2] < zs[-1])
    amount = pick(move) * within * ease(own - pick(far), -0.05, -0.015)
    out = np.zeros_like(points)
    out[:, :2] = way / np.maximum(own, 1e-6)[:, None] * amount[:, None]
    return out


def iron(body, cuts, times=24):
    """The form for the cloth to fall on: without the steps the old clothes left at their hems. New points."""
    points = body.points.copy()
    at = np.array(cuts.waist_z)
    near = np.exp(-(((points[:, 2] - at) / 0.045) ** 2)) * (body.share("Arm", "Hand") < 0.5)
    for side in ("Left", "Right"):
        for place, limb, wide in ((cuts.sleeve[side], ("Arm", "ForeArm"), 0.035), (cuts.leg[side], ("UpLeg", "Leg"), 0.045)):
            along = (points - np.array(place[0])) @ np.array(place[1])
            near = np.maximum(near, np.exp(-((along / wide) ** 2)) * (body.share(*(side + bone for bone in limb)) > 0.5))
    # A strip of the old hem has both its rims at one place: they go on as one.
    edges = np.concatenate([body.faces[:, [0, 1]], body.faces[:, [1, 2]], body.faces[:, [2, 0]]])
    edges = np.concatenate([edges, edges[:, ::-1]])
    degree = np.maximum(np.bincount(edges[:, 0], minlength=len(points)), 1)[:, None]
    near = np.clip(near * 1.4, 0, 1)[:, None]
    for _ in range(times):
        total = np.zeros_like(points)
        np.add.at(total, edges[:, 0], points[edges[:, 1]])
        points += (total / degree - points) * 0.5 * near
    return points
