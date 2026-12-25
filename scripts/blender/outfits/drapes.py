"""Cloth that hangs from the head onto the shoulders: a neck cloth and a hood. Used by make_outfits.py.

Both are laid from a line on the head to a line on the top, and then let go: every point settles
between its neighbours and is pushed out of what is under it. They listen to the head above, to the
neck in the middle and to the very places of the top they lie on below, so a turned or tilted head
bends them like a neck and never pulls them off the shoulders.
"""

import math

import numpy as np
from mathutils import Vector

from .specs import ZONE
from .wrap import FINE, TURN, ease, outline, smooth_round, tree_of

X = np.array([1.0, 0.0, 0.0])
AHEAD = np.array([0.0, -1.0, 0.0])
UP = np.array([0.0, 0.0, 1.0])
# Metres within which one layer minds another.
NEAR = 0.05
FOLLOWS = ("Head", "Neck", "Spine2", "Shoulder")


def flat_way(phi):
    """Level direction of a turn: 0 ahead, 0.25 to the left, 0.5 behind."""
    phi = np.asarray(phi, float) * 2 * np.pi
    return np.stack([np.sin(phi), -np.cos(phi), np.zeros_like(phi)], -1)


class HeadShape:
    """Head and neck as level rings: a middle and a reach for every height and turn."""

    def __init__(self, body):
        self.crown = float(body.points[:, 2].max())
        self.neck = body.joints["Neck"]
        skin = body.faces_where(body.share("Head", "Neck") > 0.5)
        self.heights = np.linspace(self.neck[2] - 0.012, self.crown - 0.004, 40)
        middles, reaches = [], []
        for z in self.heights:
            cut = body.cut(skin, np.array([0, 0, z]), UP)
            flat = np.stack([cut[:, 0], -cut[:, 1]], 1)
            flat = flat[np.hypot(flat[:, 0], flat[:, 1] + 0.02) < 0.13]
            flat = np.vstack([flat, flat * [-1, 1]])
            middle = (flat[:, 1].max() + flat[:, 1].min()) / 2
            middles.append(middle)
            reaches.append(outline(flat - [0, middle], 0, 3))
        # The middle wanders with chin and nose: one calm line instead, and the reach from there.
        calm = np.polyval(np.polyfit(self.heights, middles, 2), self.heights)
        for i, (middle, line) in enumerate(zip(middles, calm)):
            points = np.stack([np.sin(TURN), np.cos(TURN)], 1) * reaches[i][:, None] + [0, middle - line]
            reaches[i] = outline(points, 0, 1)
        self.middles, self.reaches = calm, np.array(reaches)

    def middle(self, z):
        z = np.asarray(z, float)
        return np.stack([np.zeros_like(z), -np.interp(z, self.heights, self.middles), z], -1)

    def reach(self, z, phi):
        z, phi = np.broadcast_arrays(np.asarray(z, float), np.asarray(phi, float) % 1.0)
        i = np.interp(z, self.heights, np.arange(len(self.heights)))
        a = np.minimum(i.astype(int), len(self.heights) - 2)
        f, turn = i - a, phi * FINE
        j = np.floor(turn).astype(int) % FINE
        k, g = (j + 1) % FINE, turn - np.floor(turn)
        r = self.reaches
        return (r[a, j] * (1 - g) + r[a, k] * g) * (1 - f) + (r[a + 1, j] * (1 - g) + r[a + 1, k] * g) * f

    def at(self, z, phi, off=0.0):
        return self.middle(z) + flat_way(phi) * (self.reach(z, phi) + off)[..., None]

    def tree(self):
        phis = np.arange(48) / 48
        z, phi = np.meshgrid(self.heights, phis, indexing="ij")
        return grid_tree(self.at(z, phi), closed=True)


def grid_faces(rows, cols, closed=False):
    faces = []
    for i in range(rows - 1):
        for j in range(cols if closed else cols - 1):
            a, b = i * cols + j, i * cols + (j + 1) % cols
            faces += [(a, b, b + cols), (a, b + cols, a + cols)]
    return np.array(faces)


def grid_tree(points, closed=False):
    return outside_out(points.reshape(-1, 3), grid_faces(*points.shape[:2], closed))


def outside_out(points, faces):
    """A tree whose normals all point out of the tube the faces make."""
    corners = points[faces]
    normals = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    if (normals * (corners.mean(1) - points.mean(0))).sum() < 0:
        faces = faces[:, ::-1]
    return tree_of(points, faces)


def worn_so_far(outfit):
    """A tree of everything on the shoulders but the collar: the trunk, the sleeves and what is sewn on them."""
    points = np.array(outfit.clothes.points)
    shoulders = points[:, 2] > outfit.body.joints["Neck"][2] - 0.22
    shoulders[slice(*outfit.collar_points)] = False
    faces = []
    for face, zone in zip(outfit.clothes.faces, outfit.clothes.zones):
        if zone != ZONE["inside"] and shoulders[face].all():
            faces += [(face[0], face[k], face[k + 1]) for k in range(1, len(face) - 1)]
    faces = np.array(faces)
    corners = points[faces]
    middles = corners.mean(1)
    normals = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    skin = tree_of(outfit.body.points, outfit.body.faces)
    ways = middles - np.array([skin.find_nearest(Vector(place))[0] for place in middles])
    turned = (normals * ways).sum(1) < 0
    faces[turned] = faces[turned][:, ::-1]
    return tree_of(points, faces)


def cover(points, below, clear, deep=0.02, times=12):
    """Lifts a grid wherever a tube under it, `below` = (points, faces), comes nearer than `clear` metres or
    through it, also between the points of the grid."""
    corners = below[0][below[1]]
    normals = np.cross(corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0])
    if (normals * (corners.mean(1) - below[0].mean(0))).sum() < 0:
        normals = -normals
    size = np.linalg.norm(normals, axis=1)
    corners, normals = corners[size > 1e-9], (normals / np.maximum(size, 1e-12)[:, None])[size > 1e-9]
    shares = np.array([(1, 1, 1), (4, 1, 1), (1, 4, 1), (1, 1, 4), (1, 1, 0), (0, 1, 1), (1, 0, 1), (1, 0, 0), (0, 1, 0), (0, 0, 1)], float)
    shares /= shares.sum(1, keepdims=True)
    places = np.einsum("sc,fcd->fsd", shares, corners).reshape(-1, 3)
    ways = np.repeat(normals, len(shares), 0)
    flat, faces = points.reshape(-1, 3).copy(), grid_faces(*points.shape[:2])
    for _ in range(times):
        tree, lift = tree_of(flat, faces), np.zeros_like(flat)
        for place, way in zip(places, ways):
            hit, _, index, far = tree.ray_cast(Vector(place - way * deep), Vector(way), deep + clear)
            if hit is None:
                continue
            for corner in faces[index]:
                near = 1 / (1 + np.linalg.norm(flat[corner] - np.array(hit)) / 0.02)
                if (deep + clear - far) * near > np.linalg.norm(lift[corner]):
                    lift[corner] = way * (deep + clear - far) * near
        if not lift.any():
            break
        flat += lift
    return flat.reshape(points.shape)


def settle(points, free, layers, steps=90):
    """Lets a grid [rows, cols, 3] settle. `free`: 0 to 1 per row or point; layers: (tree, metres to keep off it)."""
    points = points.copy()
    free = np.broadcast_to(np.asarray(free, float)[:, None] if np.ndim(free) == 1 else free, points.shape[:2])
    rows, cols = np.arange(points.shape[0]), np.arange(points.shape[1])
    above, below = np.minimum(rows + 1, rows[-1]), np.maximum(rows - 1, 0)
    right, left = np.minimum(cols + 1, cols[-1]), np.maximum(cols - 1, 0)
    for _ in range(steps):
        # A free edge is only drawn along itself, or it would shrink to the middle.
        along = (points[above] + points[below]) / 2
        across = (points[:, right] + points[:, left]) / 2
        between = (along + across) / 2
        between[:, [0, -1]] = along[:, [0, -1]]
        points += (between - points) * free[..., None] * 0.5
        push_out(points, free, layers)
    return points


def push_out(points, free, layers):
    for i, j in np.argwhere(free > 0):
        for tree, clear in layers:
            hit, normal, _, far = tree.find_nearest(Vector(points[i, j]), NEAR)
            if hit is None:
                continue
            hit, normal = np.array(hit), np.array(normal)
            off = (points[i, j] - hit) @ normal
            # Past the open end of a tube its rim is nearest, and says nothing.
            if off < clear and abs(off) > 0.7 * far:
                points[i, j] += normal * (clear - off) * min(free[i, j] * 2, 1)


def calm_weights(weights, times=3, keep_first=1):
    """Neighbouring rows share a little, so the bend is spread; [rows, cols, bones]."""
    for _ in range(times):
        near = (np.roll(weights, 1, 0) + np.roll(weights, -1, 0)) / 2
        near[0], near[-1] = weights[0], weights[-1]
        near[:keep_first] = weights[:keep_first]
        weights = weights * 0.5 + near * 0.5
    return weights


class Laid:
    """A finished sheet: other things are laid on it, with its weights."""

    def __init__(self, points, weights, tip=None):
        """`tip`: (place, weights) of a point that closes the sheet over its last row."""
        rows, cols = points.shape[:2]
        self.points, self.weights = points.reshape(-1, 3), weights.reshape(-1, weights.shape[-1])
        self.faces = grid_faces(rows, cols)
        if tip:
            self.points, self.weights = np.vstack([self.points, tip[0]]), np.vstack([self.weights, tip[1]])
            last = (rows - 1) * cols
            self.faces = np.vstack([self.faces, [(last + j, last + j + 1, rows * cols) for j in range(cols - 1)]])
        self.tree = tree_of(self.points, self.faces)

    def hold(self, place):
        """Nearest place, the way out of it, and its weights."""
        hit, normal, index, _ = self.tree.find_nearest(Vector(place))
        return self._held(np.array(hit), np.array(normal), index)

    def _held(self, hit, normal, index):
        corners = self.faces[index]
        shares = np.linalg.lstsq(np.vstack([self.points[corners].T, np.ones(3)]), np.append(hit, 1), rcond=None)[0]
        shares = np.maximum(shares, 0)
        return hit, normal, (shares / shares.sum()) @ self.weights[corners]

    def along_ray(self, origin, way):
        for shift in (0.0, 1e-4, 3e-4, 1e-3):  # a ray that meets an edge exactly can slip through
            hit, normal, index, _ = self.tree.ray_cast(Vector(np.asarray(origin) + [shift, shift, 0]), Vector(way))
            if hit is not None:
                break
        else:
            raise ValueError(f"nothing of the sheet lies {way} of {origin}")
        normal = np.array(normal)
        return self._held(np.array(hit), normal if normal @ way > 0 else -normal, index)


def landing(trunk, middle, phi, rise):
    """Where a line from inside the neck, `rise` up for one out, comes through the top: from outside in."""
    way = flat_way(phi) + UP * rise
    way /= np.linalg.norm(way)
    hit, _, _, _ = trunk.ray_cast(Vector(middle + way * 0.5), Vector(-way))
    return np.array(hit)


def crossways(piece, holds, laid, line, wide, up, zone, name=None):
    """A strip `wide` metres along places and directions `line` = [(origin, way)], laid on a sheet; the strip lies
    across X. wide, up: one number or one per station."""
    count = len(line)
    wide, up = np.broadcast_to(wide, count), np.broadcast_to(up, count)
    rows, weights = [], []
    for (origin, way), w, high in zip(line, wide, up):
        row, held = [], []
        for side, off in ((-1, -0.001), (-0.93, 0.8), (-0.52, 1.0), (0, 1.0), (0.52, 1.0), (0.93, 0.8), (1, -0.001)):
            hit, normal, weight = laid.along_ray(origin + X * side * w / 2, way)
            row.append(hit + normal * (off * high if off > 0 else off))
            held.append(weight)
        rows.append(row)
        weights.append(held)
    points = np.array(rows)
    piece.grid(points, zone)
    holds.append(np.array(weights).reshape(-1, laid.weights.shape[-1]))
    return points


# ---- the two pieces ----


def neck_cloth(outfit, rim, spec):
    """From the band of the cap, over the ears, down onto the shoulders. `rim(phi)`: points on the cap."""
    body, mesh = outfit.body, outfit.hat
    head = HeadShape(body)
    trunk = outside_out(np.array(outfit.clothes.points[: outfit.trunk.max() + 1]), outfit.trunk)
    collar = outfit.collar_tree
    cols, rows = 27, 12
    phis = np.linspace(spec["from"], 1 - spec["from"], cols)
    back = 1 - np.abs(phis - 0.5) / (0.5 - spec["from"])  # 1 in the middle of the back, 0 at the front edges
    inside = head.neck + [0, 0, -0.075]
    rise = np.interp(np.abs(phis - 0.5), [0, 0.10, 0.22, 0.30], [spec["back_rise"], spec["back_rise"] + 0.10, 0.42, 0.40])
    ends = np.array([landing(trunk, inside, phi, up) for phi, up in zip(phis, rise)])
    out = flat_way(phis)
    ends += out * 0.006 + UP * 0.006
    start = rim(phis)
    k = np.linspace(0, 1, rows)[:, None, None]
    points = start * (1 - k) + ends * k
    # It falls from the widest place of the head, not from the band.
    points += out[None] * (0.016 * np.sin(np.pi * k) * (0.4 + 0.6 * back[None, :, None]))
    layers = [(head.tree(), 0.010), (collar, 0.006), (worn_so_far(outfit), 0.008)]
    free = np.ones(rows)
    free[0], free[1], free[-1] = 0, 0.5, 0.12
    points = settle(points, free, layers, 70)
    # Soft folds, deeper towards the loose end.
    fall = ease(np.linspace(0, 1, rows), 0.25, 1.0)[:, None]
    fold = np.cos((phis - 0.5) * 2 * np.pi * spec["folds"])[None] * fall * spec["fold"]
    points += out[None] * fold[..., None]
    push_out(points, np.broadcast_to(free[:, None], points.shape[:2]), layers)

    weights = body.weights_at(points.reshape(-1, 3), only=FOLLOWS).reshape(rows, cols, -1)
    laid = Laid(np.array(outfit.clothes.points[: outfit.trunk.max() + 1])[:, None], outfit.weights[0][:, None])
    laid.faces, laid.tree = outfit.trunk, trunk
    lying = np.array([laid.hold(p)[2] for p in points.reshape(-1, 3)]).reshape(rows, cols, -1)
    share = ease(np.linspace(0, 1, rows), 0.50, 0.95)[:, None, None]
    weights = calm_weights(weights * (1 - share) + lying * share)
    weights[0] = 0
    weights[0, :, body.bones.index("Head")] = 1

    holds = outfit.hat_holds
    outfit.hat_default()
    uv = np.stack(outfit.in_box("quilt", np.linspace(0, 1, cols)[None].repeat(rows, 0), np.linspace(0, 1, rows)[:, None].repeat(cols, 1)), -1)
    mesh.grid(points, lambda i, j: ZONE[spec["zone"]], uv, flip=True)
    holds.append(weights.reshape(-1, weights.shape[-1]))
    edge(outfit, points, weights, np.r_[[(i, 0) for i in range(1, rows)], [(rows - 1, j) for j in range(1, cols)], [(i, cols - 1) for i in range(rows - 2, 0, -1)]], 0.013, 0.0022, ZONE["trim"], flip=True)


def edge(outfit, points, weights, path, wide, thick, zone, flip=False, top=None, lift=0.0):
    """A bound edge: a band folded over the rim of a sheet, along a path of its points (row, column). `top`: the row
    where the two sides of an opening meet; `lift`: metres further off, where the sheet bulges between its points."""
    rows, cols = points.shape[:2]
    line = np.array([points[i, j] for i, j in path])
    held = np.array([weights[i, j] for i, j in path])
    centre = points.reshape(-1, 3).mean(0)
    along = np.gradient(line, axis=0)
    along /= np.linalg.norm(along, axis=1, keepdims=True)
    # Into the sheet: towards the next points of the grid.
    into = []
    for i, j in path:
        ways = []
        if i in (0, rows - 1):
            ways.append(points[i + (1 if i == 0 else -1), j] - points[i, j])
        if i == top:
            ways = [points[i + 1, j] - points[i, j]]
        elif j in (0, cols - 1):
            ways.append(points[i, j + (1 if j == 0 else -1)] - points[i, j])
        into.append(sum(way / np.linalg.norm(way) for way in ways))
    into = np.array(into)
    into -= along * (into * along).sum(1, keepdims=True)
    into /= np.linalg.norm(into, axis=1, keepdims=True)
    normal = np.cross(along, into)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True)
    outwards = ((line - centre) * normal).sum(1).mean() > 0
    normal = normal if outwards else -normal
    section = ((wide, lift - 0.0004), (wide * 0.85, lift + thick), (-0.0005, thick), (-0.0005, -thick), (wide * 0.85, -thick))
    band = np.stack([line + into * a + normal * b for a, b in section], 1)
    outfit.hat.grid(band, zone, flip=flip)
    outfit.hat_holds.append(np.repeat(held, len(section), 0))
    return band


def hood(outfit, spec):
    """A hood worn up: a dark wedge over the crown that runs out at the neck, a soft point behind, a stiff brim,
    drawn in at the neck by a tab with a toggle, folds under it, and sewn to the top round the collar."""
    body, mesh = outfit.body, outfit.hat
    head = HeadShape(body)
    crown, neck = head.crown, head.neck
    trunk_points = np.array(outfit.clothes.points[: outfit.trunk.max() + 1])
    trunk = outside_out(trunk_points, outfit.trunk)
    laid_top = Laid(trunk_points[:, None], outfit.weights[0][:, None])
    laid_top.faces, laid_top.tree = outfit.trunk, trunk
    chin = crown - neck[2]  # metres from the neck joint to the crown

    down = np.array([0.003, 0.010, 0.020, 0.033, 0.046, 0.0575, 0.0590, 0.0630, 0.072, 0.086, 0.102, 0.120, 0.138, 0.156, 0.174])[::-1]
    down = down * chin / 0.259
    low_rows, cols = 6, 31
    rows = low_rows + len(down)
    brow = spec["brow"] * chin / 0.259
    # Half of the face opening in turns: closed over the brow, widest at the eyes, closing under the chin.
    below = np.clip((down - brow) / 0.045, 0, 1)
    opening = spec["open"] * np.sqrt(1 - (1 - below) ** 2) - (spec["open"] - spec["chin"]) * ease(down, 0.115, 0.175)
    opening = np.where(down <= brow, 0, opening)
    way = np.linspace(0, 1, cols)
    phi = opening[:, None] + (1 - 2 * opening[:, None]) * way[None]
    behind = np.exp(-(((phi - 0.5) / 0.10) ** 2))
    z = np.broadcast_to(crown - down[:, None], phi.shape)
    lift = 0.013 * (1 - ease(down, 0, 0.09))[:, None]
    pad = 0.0165 + 0.004 * (1 - ease(down, 0.01, 0.05))[:, None]
    # Behind it stands off the round of the skull, with a soft point high at the back.
    pad = pad + spec["point"] * behind * np.exp(-(((down[:, None] - 0.042) / 0.030) ** 2))
    pad = pad + 0.004 * behind * ease(down, 0.09, 0.13)[:, None]
    # At the sides it hangs from its widest place, over the ears, and does not go in under them.
    reach = head.reach(np.minimum(z, crown - 0.005), phi)
    wide = np.maximum.accumulate(reach[::-1], 0)[::-1]  # from the crown down
    full = np.maximum(reach, (np.roll(reach, 1, 0) + np.roll(reach, 2, 0) + np.roll(reach, 3, 0)) / 3 * ease(down, 0.02, 0.07)[:, None])
    beside = 1 - np.exp(-(((phi - 0.5) / 0.15) ** 2))
    under = ease(down, 0.085, 0.125)[:, None]
    pad = pad + beside * ((full - reach) * (1 - under) + (wide - reach) * under)
    upper = head.at(np.minimum(z, crown - 0.005), phi, pad) + UP * lift[..., None]

    # The seam round the collar.
    start = np.linspace(spec["seam"], 1 - spec["seam"], cols)
    inside = neck + [0, 0, -0.062]
    rise = np.interp(np.abs(start - 0.5), [0, 0.12, 0.25, 0.38, 0.47], [0.24, 0.27, 0.30, -0.02, -0.34])
    # On narrow shoulders it ends nearer to the neck, or it lies on the arm and the arm tears it.
    narrow = max(1 - body.joints["LeftArm"][0] / 0.189, 0)
    rise += 0.9 * narrow * np.exp(-(((np.abs(start - 0.5) - 0.25) / 0.10) ** 2))
    seam = np.array([landing(trunk, inside, a, b) for a, b in zip(start, rise)]) + flat_way(start) * 0.004 + UP * 0.004
    k = np.linspace(0, 1, low_rows + 1)[:-1, None, None]
    lower = seam * (1 - k) + upper[0] * k
    points = np.concatenate([lower, upper])
    layers = [(head.tree(), 0.013), (outfit.collar_tree, 0.0095), (worn_so_far(outfit), 0.006)]
    free = np.concatenate([[0], np.ones(low_rows - 1), 1 - ease(-down, -down[0], -down[0] + 0.055)])
    points = settle(points, free, layers, 60)

    # The strap draws it in; above it the cloth puffs out a little, below it falls in folds.
    s = np.arange(rows)
    around = np.exp(-(((way - 0.5) / 0.24) ** 2))[None, :, None]
    strap_row = low_rows + 2.0
    out = flat_way(way * (1 - 2 * 0.12) + 0.12)[None]
    puff = 0.0125 * np.exp(-(((s - strap_row - 2.0) / 1.0) ** 2)) + 0.0090 * np.exp(-(((s - strap_row + 4.2) / 1.1) ** 2))
    gathers = 0.0060 * np.cos((way - 0.5) * 2 * np.pi * 6)[None] * np.exp(-(((s - strap_row + 2.2) / 1.7) ** 2))[:, None]
    points += out * (puff[:, None, None] * around + gathers[..., None])
    for _ in range(4):
        push_out(points, np.broadcast_to(1.0, points.shape[:2]), layers)
    points = cover(points, (trunk_points, outfit.trunk), 0.004)

    weights = body.weights_at(points.reshape(-1, 3), only=FOLLOWS).reshape(rows, cols, -1)
    lying = np.array([laid_top.hold(p)[2] for p in points[: low_rows + 1].reshape(-1, 3)]).reshape(low_rows + 1, cols, -1)
    share = 1 - ease(np.arange(low_rows + 1), 0, low_rows - 0.5)[:, None, None]
    weights[: low_rows + 1] = weights[: low_rows + 1] * (1 - share) + lying * share
    weights = calm_weights(weights, 3)
    # Closed over the brow: both ends of a row are one place there.
    closed = np.linalg.norm(points[:, 0] - points[:, -1], axis=1) < 1e-6
    weights[closed, -1] = weights[closed, 0]

    outfit.hat_default()
    holds = outfit.hat_holds
    lengths = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points[:, cols // 2], axis=0), axis=1))])
    uv = np.stack(outfit.in_box("hat", np.broadcast_to(way, (rows, cols)), np.broadcast_to((lengths / lengths[-1])[:, None], (rows, cols))), -1)
    mesh.grid(points, ZONE["main"], uv)
    holds.append(weights.reshape(-1, weights.shape[-1]))
    head_only = np.zeros(weights.shape[-1])
    head_only[body.bones.index("Head")] = 1
    tip = points[-1].mean(0) + [0, 0, 0.004]
    base = mesh.add_points(np.vstack([points[-1], tip]))
    for j in range(cols - 1):
        mesh.face([base + j, base + j + 1, base + cols], ZONE["main"])
    holds.append(np.vstack([weights[-1], head_only]))

    laid = Laid(points, weights, (tip, head_only))
    # The wedge: from the brow over the crown, running out at the neck, as the cape does on the back.
    centre = np.array([0, 0.018, crown - 0.095 * chin / 0.259])
    line = []
    for a in np.radians(np.concatenate([[42, 52, 64, 77, 90], np.linspace(100, 180, 9)])):
        line.append((centre, np.array([0, -math.cos(a), math.sin(a)])))
    height = float(points[int(strap_row), cols // 2, 2])
    for height in np.linspace(centre[2], height + 0.016, 5)[1:]:
        line.append((np.array([0, 0.045, height]), np.array([0.0, 1.0, 0.0])))
    wide = np.interp(np.arange(len(line)), [0, 5, 10, len(line) - 1], [0.052, 0.074, 0.070, 0.006]) * body.scale
    crossways(mesh, holds, laid, line, wide, 0.0055, ZONE["panel"])

    # The tab at the neck, with a toggle like those in front.
    height = float(points[int(strap_row), cols // 2, 2])
    turns = 0.5 + np.array([-0.078, -0.076, -0.045, 0, 0.045, 0.076, 0.078])
    rows_, held = [], []
    for v, off in ((-0.0055, -0.001), (-0.0045, 0.0080), (0.0045, 0.0080), (0.0055, -0.001)):
        for turn in turns:
            origin = np.array([0, 0.03, height + v])
            hit, normal, weight = laid.along_ray(origin, flat_way(turn))
            rows_.append(hit + normal * off)
            held.append(weight)
    mesh.grid(np.array(rows_).reshape(4, -1, 3), ZONE["trim"])
    holds.append(np.array(held))
    rows_, held = [], []
    for v, off in ((-0.0085, 0.002), (-0.0070, 0.0125), (0.0070, 0.0125), (0.0085, 0.002)):
        for turn in (0.459, 0.462, 0.5, 0.538, 0.541):
            hit, normal, weight = laid.along_ray(np.array([0, 0.03, height + v]), flat_way(turn))
            rows_.append(hit + normal * (0.002 if turn in (0.459, 0.541) else off))
            held.append(weight)
    mesh.grid(np.array(rows_).reshape(4, -1, 3), ZONE["accent"])
    holds.append(np.array(held))

    # The face opening: a bound edge, and a short stiff brim over the brow.
    first = int(np.argmax(closed)) if closed.any() else rows - 1
    path = [(i, 0) for i in range(first + 1)] + [(i, cols - 1) for i in range(first - 1, -1, -1)]
    edge(outfit, points, weights, path, 0.014, 0.0024, ZONE["trim"], top=first)
    edge(outfit, points, weights, [(0, j) for j in range(cols)], 0.012, 0.0026, ZONE["trim"], lift=0.003)
    brim(outfit, points, weights, first, cols, spec["brim"])

    def height_of(s, p):
        seam = np.exp(-((((p - 0.5) * 0.62) / 0.05) ** 2))
        creases = 0.0011 * np.sin(p * 41 + 9 * np.sin(s * 21)) * np.sin(s * 55 + p * 13)
        return creases * (0.35 + 0.65 * np.exp(-(((s - lengths[int(strap_row)]) / 0.05) ** 2))) + 0.0004 * seam

    outfit.picture.paint("hat", height_of, 0.62, float(lengths[-1]))


def brim(outfit, points, weights, first, cols, reach):
    """Along the top of the opening, from one temple to the other."""
    down = [(i, 0) for i in range(first - 5, first)]
    path = down + [(first, 0)] + [(i, cols - 1) for i, _ in reversed(down)]
    line = np.array([points[i, j] for i, j in path])
    held = np.array([weights[i, j] for i, j in path])
    across = line[:, 0] / np.abs(line[:, 0]).max()
    out = np.maximum(1 - np.abs(across) ** 2.4, 0) ** 0.6
    root = line - AHEAD * 0.004
    tip = line + np.outer(out * reach, AHEAD + UP * -0.10) + np.outer(out, UP * 0.0015)
    half = (root + tip) / 2 + np.outer(out, UP * 0.003)
    under = np.outer(np.ones(len(path)), UP * 0.003)
    outfit.hat.grid(np.stack([root, half, tip, tip - under, half - under, root - under]), ZONE["trim"], flip=True)
    outfit.hat_holds.append(np.tile(held, (6, 1)))
