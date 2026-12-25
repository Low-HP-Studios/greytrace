"""Clothes as surfaces wrapped round cross-sections of a body. Used by make_outfits.py.

A garment is a tube of rings. Each ring is the outline (convex, like cloth that hangs from the
furthest points) of the body cut by a plane, plus a thickness. A place on it is `at(u, phi, off)`:
the ring number, how far round in turns, and metres off the cloth. Everything sewn on (pockets,
pads, laces) is laid out in the same three numbers, so it fits any body.

Axes are Blender's: X to the body's left, -Y ahead, Z up.
"""

import math

import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# Points round a ring while it is worked out; the mesh takes far fewer.
FINE = 144
TURN = np.arange(FINE) / FINE * 2 * math.pi
# Folds narrower than this (metres) are too fine for the mesh: they go in the normal picture.
MESH_FOLD = 0.0095
# Below this the skin comes through when the body bends.
LEAST_PAD = 0.0045


def ease(x, start, end):
    """0 at `start`, 1 at `end`, smooth in between."""
    t = np.clip((np.asarray(x, float) - start) / (end - start), 0, 1)
    return t * t * (3 - 2 * t)


def tree_of(points, faces):
    return BVHTree.FromPolygons([Vector(p) for p in points], [tuple(f) for f in faces])


class Body:
    """Skin, weights and joints of a rigged body in its rest pose."""

    def __init__(self, obj, rig):
        mesh = obj.data
        mesh.calc_loop_triangles()
        self.obj, self.rig = obj, rig
        self.points = np.array([v.co[:] for v in mesh.vertices])
        self.faces = np.array([t.vertices[:] for t in mesh.loop_triangles])
        self.bones = [group.name for group in obj.vertex_groups]
        weights = np.zeros((len(self.points), len(self.bones)))
        for vertex in mesh.vertices:
            for entry in vertex.groups:
                weights[vertex.index, entry.group] = entry.weight
        self.weights = weights / np.maximum(weights.sum(1, keepdims=True), 1e-9)
        self.joints = {bone.name: np.array(bone.head_local) for bone in rig.data.bones}
        self.tree = tree_of(self.points, self.faces)
        # The female is smaller; heights in specs.py are for a body with its hips at 0.973 m.
        self.scale = self.joints["Hips"][2] / 0.973

    def share(self, *names):
        """How much of each point follows the bones with one of these words in their name."""
        ids = [i for i, bone in enumerate(self.bones) if any(name in bone for name in names)]
        return self.weights[:, ids].sum(1)

    def faces_where(self, mask):
        return self.faces[mask[self.faces].all(1)]

    def cut(self, faces, origin, normal):
        """Points where a plane cuts the faces."""
        distance = (self.points - origin) @ normal
        edges = np.concatenate([faces[:, [0, 1]], faces[:, [1, 2]], faces[:, [2, 0]]])
        a, b = distance[edges[:, 0]], distance[edges[:, 1]]
        crossed = (a > 0) != (b > 0)
        edges, a, b = edges[crossed], a[crossed], b[crossed]
        k = (a / (a - b))[:, None]
        return self.points[edges[:, 0]] * (1 - k) + self.points[edges[:, 1]] * k

    def weights_at(self, points, drop=(), only=None):
        """Weights of the nearest skin.

        `only`: look on these bones' skin alone. The nearest skin to a trouser leg may belong to the
        other leg, and a point that follows both legs tears the cloth in the first step.
        """
        faces, tree = self.faces, self.tree
        if only:
            faces = self.faces_where(self.share(*only) > 0.5)
            tree = tree_of(self.points, faces)
        out = np.zeros((len(points), len(self.bones)))
        for i, point in enumerate(points):
            hit, _, index, _ = tree.find_nearest(Vector(point))
            a, b, c = faces[index]
            origin = self.points[a]
            ab, ac, at = self.points[b] - origin, self.points[c] - origin, np.array(hit) - origin
            bb, bc, cc, pb, pc = ab @ ab, ab @ ac, ac @ ac, at @ ab, at @ ac
            area = bb * cc - bc * bc
            s = (cc * pb - bc * pc) / area if area else 0
            t = (bb * pc - bc * pb) / area if area else 0
            out[i] = self.weights[a] * (1 - s - t) + self.weights[b] * s + self.weights[c] * t
        for i, bone in enumerate(self.bones):
            if any(name in bone for name in drop) or (only and not any(name in bone for name in only)):
                out[:, i] = 0
        out = np.maximum(out, 0)
        return out / np.maximum(out.sum(1, keepdims=True), 1e-9)


def smooth_round(values, sigma):
    """Gaussian along the last axis, which is a closed ring; `sigma` in steps."""
    n = values.shape[-1]
    waves = np.fft.rfftfreq(n) * 2 * np.pi
    return np.fft.irfft(np.fft.rfft(values) * np.exp(-0.5 * (waves * sigma) ** 2), n)


def outline(points, pad, soft=2.0):
    """Radius by angle (0 ahead, a quarter turn to the side) of the convex outline of (side, ahead) points."""
    directions = np.stack([np.sin(TURN), np.cos(TURN)], 1)
    reach = smooth_round((points @ directions.T).max(0) + pad, soft)
    facing = np.cos(TURN[:, None] - TURN[None, :])
    radius = np.where(facing > 0.05, reach[:, None] / np.maximum(facing, 0.05), 9.0).min(0)
    return smooth_round(radius, soft)


class Rings:
    """Collects the cross-sections a Tube is made of."""

    def __init__(self):
        self.centres, self.sides, self.fronts, self.radii = [], [], [], []

    def add(self, centre, side, front, radius):
        for values, value in zip((self.centres, self.sides, self.fronts, self.radii), (centre, side, front, radius)):
            values.append(np.asarray(value, float))

    def tube(self, smooth=0.0):
        return Tube(self.centres, self.sides, self.fronts, self.radii, smooth)


class Tube:
    def __init__(self, centres, sides, fronts, radii, smooth=0.0):
        centres, sides, fronts, radii = map(np.asarray, (centres, sides, fronts, radii))
        self.centres, self.fronts = centres, fronts
        self.count = len(centres)
        self.rings = np.arange(self.count)
        round_it = np.sin(TURN)[None, :, None] * sides[:, None] + np.cos(TURN)[None, :, None] * fronts[:, None]
        self.grid = centres[:, None] + radii[..., None] * round_it
        if smooth:
            self.smooth(smooth)
        self.refresh()

    def smooth(self, sigma):
        """Along the tube; `sigma` in rings."""
        steps = np.arange(-int(3 * sigma) - 1, int(3 * sigma) + 2)
        weight = np.exp(-0.5 * (steps / sigma) ** 2)
        near = np.clip(self.rings[:, None] + steps[None], 0, self.count - 1)
        self.grid = np.einsum("nkmd,k->nmd", self.grid[near], weight / weight.sum())
        self.refresh()

    def refresh(self):
        """Normals and lengths, after `grid` was changed."""
        along = np.gradient(self.grid, axis=0)
        across = np.roll(self.grid, -1, 1) - np.roll(self.grid, 1, 1)
        normal = np.cross(across, along)
        normal /= np.maximum(np.linalg.norm(normal, axis=2, keepdims=True), 1e-12)
        # A tube listed from top to bottom winds the other way: without this it is drawn inside out.
        self.inside_out = bool((normal * (self.grid - self.grid.mean(1, keepdims=True))).sum(2).mean() < 0)
        self.normal = -normal if self.inside_out else normal
        steps = np.linalg.norm(np.diff(self.grid, axis=0), axis=2).mean(1)
        self.along = np.concatenate([[0], np.cumsum(steps)])
        self.length = float(self.along[-1])

    def _pick(self, values, u, phi):
        u = np.clip(np.asarray(u, float), 0, self.count - 1)
        phi = np.asarray(phi, float) % 1.0 * FINE
        i = np.minimum(u.astype(int), self.count - 2)
        j = np.floor(phi).astype(int) % FINE
        k = (j + 1) % FINE
        f, g = (u - i)[..., None], (phi - np.floor(phi))[..., None]
        near = values[i, j] * (1 - g) + values[i, k] * g
        far = values[i + 1, j] * (1 - g) + values[i + 1, k] * g
        return near * (1 - f) + far * f

    def at(self, u, phi, off=0.0):
        normal = self._pick(self.normal, u, phi)
        normal = normal / np.maximum(np.linalg.norm(normal, axis=-1, keepdims=True), 1e-9)
        return self._pick(self.grid, u, phi) + normal * np.asarray(off, float)[..., None]

    def metres(self, u):
        """How far along the tube a ring number is."""
        return np.interp(u, self.rings, self.along)

    def ring_at(self, metres):
        return np.interp(metres, self.along, self.rings)

    def girth(self, u):
        ring = self.grid[int(round(float(u)))]
        return float(np.linalg.norm(np.roll(ring, -1, 0) - ring, axis=1).sum())


class Folds:
    """Creases as (metres along, turns round, angle, width, length, height); angle 0 runs round the tube."""

    def __init__(self, creases, girth):
        self.creases, self.girth = creases, girth

    def height(self, along, phi, least=0.0):
        """Only creases at least `least` wide."""
        out = np.zeros(np.broadcast(along, phi).shape)
        for at, turn, angle, width, length, height in self.creases:
            if width < least:
                continue
            across = ((phi - turn + 0.5) % 1.0 - 0.5) * self.girth
            ahead = along - at
            x = ahead * math.cos(angle) - across * math.sin(angle)
            y = ahead * math.sin(angle) + across * math.cos(angle)
            k = ((x + 0.25 * y * y / length) / width) ** 2
            out = out + height * (1 - 0.9 * k) * np.exp(-0.75 * k) * np.exp(-((y / length) ** 2))
        return out


class Cloth:
    """A tube with folds, and what is sewn on it. `free` says how much of a fold there is, by metres along."""

    def __init__(self, tube, creases=(), girth=1.0, free=None):
        self.tube, self.folds = tube, Folds(creases, girth)
        self.free = free or (lambda along: np.ones(np.shape(along)))
        self.sheet = None

    def at(self, u, phi, off=0.0):
        u, phi, off = np.broadcast_arrays(u, phi, off)
        along = self.tube.metres(u)
        return self.tube.at(u, phi, off + self.folds.height(along, phi, MESH_FOLD) * self.free(along))

    def lay(self, mesh, rows, cols, zone, uv=None):
        """The cloth itself: a closed grid at these ring numbers and `cols` even turns. Then things can be sewn on.
        `rows` may be [rows, cols], for a hem or a seam that rises and falls on its way round."""
        rows = np.asarray(rows, float)
        if rows.ndim == 2:
            u, phi = rows, np.broadcast_to(np.arange(cols) / cols, rows.shape)
        else:
            u, phi = np.meshgrid(rows, np.arange(cols) / cols, indexing="ij")
        points = self.at(u, phi)
        base = mesh.grid(points, zone, uv, closed=True, flip=self.tube.inside_out)
        self.sheet = (rows, points, base)
        return points

    def row_at(self, u, phi):
        """Which row of the grid lies at ring `u`, with parts of the way to the next."""
        rows, points, _ = self.sheet
        if rows.ndim == 1:
            return np.interp(u, rows, np.arange(len(rows)))
        cols = points.shape[1]
        turn = np.ravel(phi) % 1.0 * cols
        j = np.floor(turn).astype(int) % cols
        g = turn - np.floor(turn)
        here = rows[:, j] * (1 - g) + rows[:, (j + 1) % cols] * g
        return np.array([np.interp(v, here[:, i], np.arange(len(rows))) for i, v in enumerate(np.ravel(u))]).reshape(np.shape(u))

    def ring_of(self, row, phi):
        """The other way round: the ring number of a row of the grid at these turns."""
        rows, points, _ = self.sheet
        cols = points.shape[1]
        rows = rows if rows.ndim == 2 else np.repeat(rows[:, None], cols, 1)
        row, phi = np.broadcast_arrays(np.asarray(row, float), phi)
        i = np.clip(row.astype(int), 0, len(rows) - 2)
        turn = phi % 1.0 * cols
        j = np.floor(turn).astype(int) % cols
        k, f, g = (j + 1) % cols, row - i, turn - np.floor(turn)
        return (rows[i, j] * (1 - g) + rows[i, k] * g) * (1 - f) + (rows[i + 1, j] * (1 - g) + rows[i + 1, k] * g) * f

    def on_sheet(self, u, phi, off=0.0):
        """Places on the faces of the grid, not on the finer tube they stand for, and what each hangs on:
        four points of the mesh with their shares. So nothing sewn on sinks in or comes off in any pose."""
        rows, points, base = self.sheet
        u, phi, off = np.broadcast_arrays(u, phi, off)
        cols = points.shape[1]
        at = self.row_at(u, phi)
        i = np.minimum(at.astype(int), len(rows) - 2)
        turn = phi % 1.0 * cols
        j = np.floor(turn).astype(int) % cols
        k = (j + 1) % cols
        f, g = at - i, turn - np.floor(turn)
        shares = np.stack([(1 - f) * (1 - g), (1 - f) * g, f * (1 - g), f * g], -1)
        corners = np.stack([i * cols + j, i * cols + k, (i + 1) * cols + j, (i + 1) * cols + k], -1)
        places = (points.reshape(-1, 3)[corners] * shares[..., None]).sum(-2)
        places = places + (self.tube.at(u, phi, 1.0) - self.tube.at(u, phi)) * off[..., None]
        return places, (corners.reshape(-1, 4) + base, shares.reshape(-1, 4))

    def sew(self, mesh, u, phi, off, zone, uv=None, flip=False):
        """A strip or a piece on the cloth: grids of ring numbers, turns and metres off."""
        places, hold = self.on_sheet(u, phi, off)
        mesh.grid(places, zone, uv, flip=self.tube.inside_out ^ flip, hold=hold)

    def fine_folds(self, along, phis):
        """height(along, phi) of the folds, less what a mesh with these rows and columns already shows."""
        if along.ndim == 2:
            coarse = self.folds.height(along, np.broadcast_to(phis, along.shape), MESH_FOLD) * self.free(along)
        else:
            coarse = self.folds.height(along[:, None], phis[None], MESH_FOLD) * self.free(along)[:, None]
        rows, cols = coarse.shape

        def row_of(s, phi):
            if along.ndim == 1:
                return np.interp(s, along, np.arange(rows))
            out = np.zeros(s.shape)
            for column in range(s.shape[1]):  # every column of the picture is one turn
                turn = phi[0, column] * cols
                j, b = int(turn) % cols, turn - math.floor(turn)
                out[:, column] = np.interp(s[:, column], along[:, j] * (1 - b) + along[:, (j + 1) % cols] * b, np.arange(rows))
            return out

        def height(s, phi):
            si = row_of(s, phi)
            i = np.minimum(si.astype(int), rows - 2)
            a, p = si - i, phi * cols
            j = p.astype(int) % cols
            b, k = p - np.floor(p), (j + 1) % cols
            shown = (coarse[i, j] * (1 - b) + coarse[i, k] * b) * (1 - a) + (
                coarse[i + 1, j] * (1 - b) + coarse[i + 1, k] * b
            ) * a
            return self.folds.height(s, phi) * self.free(s) - shown

        return height

    def band(self, mesh, profile, phis, zone, closed=True, back=False):
        """A strip round the tube. `profile` is its section as (ring, metres off), outside in the direction of
        rising rings; `back` for one listed the other way."""
        u, off = np.array(profile, float).T
        rows, cols = np.meshgrid(u, phis, indexing="ij")
        return self.strip(mesh, rows, cols, np.repeat(off[:, None], len(phis), 1), zone, closed, back)

    def strip(self, mesh, rows, cols, off, zone, closed=True, back=False):
        """The same from grids of ring numbers, turns and metres off."""
        points = self.at(rows, cols, off)
        mesh.grid(points, zone, closed=closed, flip=self.tube.inside_out ^ back, foot=self.at(rows, cols))
        return points

    def patch(self, mesh, u, phi, up, zone, rows=2, cols=3, corner=0.014, dome=0.0, taper=1.0, picture=None):
        """A soft pad between rings `u` and turns `phi`: round corners, a rolled edge that goes down into the cloth.

        up: metres over the cloth; dome: more in the middle; taper: width at u[0] against u[1];
        picture(a, b) places a (0..1 round) and b (0..1 along) in the normal picture.
        """
        tube, middle = self.tube, (u[0] + u[1]) / 2
        height = abs(float(tube.metres(u[1]) - tube.metres(u[0])))
        width = abs(phi[1] - phi[0]) * tube.girth(middle)
        corner = min(corner, height * 0.45, width * 0.45)

        def lines(size, count):
            half = size / 2
            inner = np.linspace(-(half - corner), half - corner, count + 1)
            return np.concatenate([[-half, -half + 0.004], inner, [half - 0.004, half]]), half

        (b, half_b), (a, half_a) = lines(height, rows), lines(width, cols)
        rim_b, rim_a = np.minimum(half_b - np.abs(b), 9), np.minimum(half_a - np.abs(a), 9)
        rim = np.minimum(rim_b[:, None], rim_a[None])
        b, a = np.meshgrid(b, a, indexing="ij")
        off = np.interp(rim, [0, 0.004, corner], [-0.004, up * 0.80, up])
        off += dome * (1 - (a / half_a) ** 2) * (1 - (b / half_b) ** 2)
        # Square corners become quarter circles.
        x, y = np.abs(a) - (half_a - corner), np.abs(b) - (half_b - corner)
        turned = (x > 1e-9) & (y > 1e-9)
        shrink = np.where(turned, np.maximum(x, y) / np.maximum(np.hypot(x, y), 1e-9), 1.0)
        a = np.where(turned, np.sign(a) * (half_a - corner + x * shrink), a)
        b = np.where(turned, np.sign(b) * (half_b - corner + y * shrink), b)
        where_b, where_a = b / height + 0.5, a / width
        rings = u[0] + (u[1] - u[0]) * where_b
        turns = (phi[0] + phi[1]) / 2 + (phi[1] - phi[0]) * where_a * (taper + (1 - taper) * where_b)
        uv = np.stack(picture(where_a + 0.5, where_b), -1) if picture else None
        self.sew(mesh, rings, turns, off, zone, uv, flip=(u[1] < u[0]) ^ (phi[1] < phi[0]))


class Mesh:
    """Grows a mesh: points, faces with a zone, and a place in the normal picture per corner."""

    def __init__(self, plain):
        self.points, self.feet, self.faces, self.zones, self.uv = [], [], [], [], []
        # Points that are sewn on: (first point, four points each hangs on, their shares).
        self.held = []
        # Where the normal picture is flat, for everything without a place of its own.
        self.plain = plain

    def add_points(self, points, foot=None):
        """`foot`: where to take the weights, when it is not the point itself."""
        points = np.asarray(points, float).reshape(-1, 3)
        base = len(self.points)
        self.points.extend(points.tolist())
        self.feet.extend(points.tolist() if foot is None else np.asarray(foot, float).reshape(-1, 3).tolist())
        return base

    def face(self, corners, zone, uv=None):
        self.faces.append(corners)
        self.zones.append(zone)
        self.uv.append(uv or [self.plain] * len(corners))

    def grid(self, points, zone, uv=None, closed=False, flip=False, foot=None, hold=None):
        """points [rows, cols, 3]; zone a number or zone(row, col); uv [rows, cols, 2], one column more if closed."""
        rows, cols = points.shape[:2]
        base = self.add_points(points, foot)
        if hold:
            self.held.append((base, *hold))
        for i in range(rows - 1):
            for j in range(cols if closed else cols - 1):
                corners = [(i, j), (i, j + 1), (i + 1, j + 1), (i + 1, j)]
                if flip:
                    corners.reverse()
                self.face(
                    [base + a * cols + b % cols for a, b in corners],
                    zone(i, j) if callable(zone) else zone,
                    None if uv is None else [tuple(uv[a, b]) for a, b in corners],
                )
        return base

    def weights(self, body, base=0, change=None, **where):
        """Weights of all points from `base` on (Body.weights_at). `change(points, weights)`: before anything sewn
        on takes its weights from them."""
        out = body.weights_at(np.array(self.feet[base:]), **where)
        if change:
            out = change(np.array(self.feet[base:]), out)
        for first, corners, shares in self.held:
            if first >= base:
                out[first - base : first - base + len(corners)] = (out[corners - base] * shares[..., None]).sum(1)
        return out

    def fan(self, ring, centre, zone, flip=False):
        count = len(ring)
        base = self.add_points(np.vstack([ring, centre]))
        for j in range(count):
            corners = [base + j, base + (j + 1) % count, base + count]
            self.face(corners[::-1] if flip else corners, zone)

    def strap(self, points, normals, width, thick, zone, hold=None):
        """A band along a line of points on a surface."""
        if hold:
            hold = tuple(np.repeat(part, 4, 0) for part in hold)
        along = np.gradient(points, axis=0)
        along /= np.linalg.norm(along, axis=1, keepdims=True)
        side = np.cross(normals, along)
        side /= np.linalg.norm(side, axis=1, keepdims=True)
        half = width / 2
        section = ((-half, -0.002), (-half * 0.8, thick), (half * 0.8, thick), (half, -0.002))
        self.grid(np.stack([points + side * a + normals * b for a, b in section], 1), zone, hold=hold)


def strongest(weights, keep=4):
    """The glTF limit: four bones for a point, together 1."""
    weights = weights.copy()
    np.put_along_axis(weights, np.argsort(-weights, 1, kind="stable")[:, keep:], 0, 1)
    return weights / np.maximum(weights.sum(1, keepdims=True), 1e-9)
