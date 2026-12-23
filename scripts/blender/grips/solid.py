"""How far any point is from the surface of a gun or a hand: a grid of signed distances (metres, inside negative)."""

import numpy as np
from mathutils.bvhtree import BVHTree


class Solid:
    STEP = 0.002

    def __init__(self, triangles, low, high):
        """`triangles` (n, 3, 3), wound outwards; closed parts may overlap. The grid covers low..high."""
        self.low = np.array(low, float)
        self.size = np.ceil((np.array(high) - self.low) / self.STEP).astype(int) + 1
        t = np.asarray(triangles, float)
        area = np.linalg.norm(np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), axis=1)
        t = t[area > 1e-12]
        # Two of three directions have to agree that a point is inside: one stray open edge does no harm.
        inside = sum(self._inside(t, axis).astype(int) for axis in range(3)) >= 2
        near = (t.max(1) > self.low - 0.03).all(1) & (t.min(1) < np.array(high) + 0.03).all(1)
        self.values = self._distance(self._outer(t[near], inside))
        self.values = np.where(inside, -self.values, self.values)

    def _outer(self, t, inside):
        """Only the skin of the whole: surfaces inside another part would make the middle of a grip look shallow."""
        while True:
            edges = np.linalg.norm(t - np.roll(t, -1, 1), axis=2)
            big = edges.max(1) > 0.005
            if not big.any():
                break
            a, b, c = t[big].transpose(1, 0, 2)
            ab, bc, ca = (a + b) / 2, (b + c) / 2, (c + a) / 2
            t = np.concatenate([t[~big]] + [np.stack(q, 1) for q in ((a, ab, ca), (ab, b, bc), (ca, bc, c), (ab, bc, ca))])
        normal = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        ahead = t.mean(1) + normal / (np.linalg.norm(normal, axis=1, keepdims=True) + 1e-20) * self.STEP * 1.01
        cell = np.round((ahead - self.low) / self.STEP).astype(int)
        known = ((cell >= 0) & (cell < self.size)).all(1)
        cell = np.clip(cell, 0, self.size - 1)
        return t[~(known & inside[tuple(cell.T)])]

    def _axis(self, axis):
        return self.low[axis] + np.arange(self.size[axis]) * self.STEP

    def _distance(self, t):
        tree = BVHTree.FromPolygons([tuple(p) for p in t.reshape(-1, 3)], [(3 * i, 3 * i + 1, 3 * i + 2) for i in range(len(t))])
        far = 0.03
        out = np.full(self.size, far)
        xs, ys, zs = (self._axis(a) for a in range(3))
        find = tree.find_nearest
        for i, x in enumerate(xs):
            for j, y in enumerate(ys):
                for k, z in enumerate(zs):
                    hit = find((x, y, z), far)
                    if hit[3] is not None:
                        out[i, j, k] = hit[3]
        return out

    def _inside(self, t, axis):
        """Counts the surfaces a line along `axis` still has to leave: more out than in means inside."""
        u, v = (axis + 1) % 3, (axis + 2) % 3
        # A hair off the grid, so no line runs exactly along an edge of the (often axis-aligned) guns.
        us, vs = self._axis(u) + 1.31e-5, self._axis(v) + 0.77e-5
        steps = np.zeros((self.size[axis] + 1, self.size[u], self.size[v]), int)
        for a, b, c in t:
            lo_u, hi_u = min(a[u], b[u], c[u]), max(a[u], b[u], c[u])
            lo_v, hi_v = min(a[v], b[v], c[v]), max(a[v], b[v], c[v])
            i = np.arange(*np.searchsorted(us, (lo_u, hi_u)))
            j = np.arange(*np.searchsorted(vs, (lo_v, hi_v)))
            if not len(i) or not len(j):
                continue
            det = (b[u] - a[u]) * (c[v] - a[v]) - (c[u] - a[u]) * (b[v] - a[v])
            if abs(det) < 1e-14:
                continue
            pu, pv = us[i][:, None] - a[u], vs[j][None, :] - a[v]
            s = (pu * (c[v] - a[v]) - (c[u] - a[u]) * pv) / det
            r = ((b[u] - a[u]) * pv - pu * (b[v] - a[v])) / det
            hit = (s >= 0) & (r >= 0) & (s + r <= 1)
            if not hit.any():
                continue
            place = a[axis] + s * (b[axis] - a[axis]) + r * (c[axis] - a[axis])
            cell = np.clip(np.ceil((place - self.low[axis]) / self.STEP), 0, self.size[axis]).astype(int)
            hi, hj = np.nonzero(hit)
            np.add.at(steps, (cell[hi, hj], i[hi], j[hj]), 1 if det > 0 else -1)
        # Leaving surfaces ahead of a point: all of them, less those already passed.
        ahead = steps.sum(0)[None] - np.cumsum(steps, 0)[:-1]
        return np.moveaxis(ahead, (0, 1, 2), (axis, u, v)) > 0

    def at(self, points):
        """Signed distance at (n, 3) points, between the grid's points in a straight line; far off it, far."""
        g = (points - self.low) / self.STEP
        inside = ((g >= 0) & (g < self.size - 1.001)).all(1)
        g = np.clip(g, 0, self.size - 1.001)
        i = g.astype(int)
        f = g - i
        x, y, z = i.T
        fx, fy, fz = f.T
        v = self.values
        low = (v[x, y, z] * (1 - fz) + v[x, y, z + 1] * fz) * (1 - fy) + (v[x, y + 1, z] * (1 - fz) + v[x, y + 1, z + 1] * fz) * fy
        x = x + 1
        high = (v[x, y, z] * (1 - fz) + v[x, y, z + 1] * fz) * (1 - fy) + (v[x, y + 1, z] * (1 - fz) + v[x, y + 1, z + 1] * fz) * fy
        return np.where(inside, low * (1 - fx) + high * fx, 0.03)
