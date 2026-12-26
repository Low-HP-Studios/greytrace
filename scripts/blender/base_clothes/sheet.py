"""A garment as a net of squares, coarse for the game and fine for the cloth simulation, and its picture.

A `Net` is made of patches: grids of points, sewn together where they share points. `refine` cuts every
square into K x K, which is what the cloth is simulated with. The coarse points are taken from the fine
cloth afterwards, and what they cannot show (folds, creases) goes into the normal picture, patch by patch.
"""

import numpy as np

K = 4


class Net:
    def __init__(self):
        self.points = []
        self.patches = {}

    def add(self, point):
        self.points.append(np.asarray(point, float))
        return len(self.points) - 1

    def patch(self, name, ids):
        """ids [rows, cols] of points; -1 where the patch has a corner cut off."""
        self.patches[name] = np.asarray(ids)

    def squares(self):
        for name, ids in self.patches.items():
            for i in range(ids.shape[0] - 1):
                for j in range(ids.shape[1] - 1):
                    corners = ids[i, j], ids[i, j + 1], ids[i + 1, j + 1], ids[i + 1, j]
                    if min(corners) >= 0:
                        yield name, i, j, corners

    def refine(self):
        """Fine points as shares of the coarse ones, the fine squares, and each patch as a grid of fine ids."""
        count = len(self.points)
        shares = [([i], [1.0]) for i in range(count)]
        edges, faces = {}, []
        grids = {name: -np.ones(((ids.shape[0] - 1) * K + 1, (ids.shape[1] - 1) * K + 1), int) for name, ids in self.patches.items()}

        def on_edge(a, b, step):
            if step in (0, K):
                return a if step == 0 else b
            key = (a, b, step) if a < b else (b, a, K - step)
            if key not in edges:
                edges[key] = len(shares)
                shares.append(([a, b], [1 - step / K, step / K]))
            return edges[key]

        for name, i, j, (a, b, c, d) in self.squares():
            local = np.zeros((K + 1, K + 1), int)
            for s in range(K + 1):
                for t in range(K + 1):
                    if s == 0:
                        local[s, t] = on_edge(a, b, t)
                    elif s == K:
                        local[s, t] = on_edge(d, c, t)
                    elif t == 0:
                        local[s, t] = on_edge(a, d, s)
                    elif t == K:
                        local[s, t] = on_edge(b, c, s)
                    else:
                        p, q = s / K, t / K
                        local[s, t] = len(shares)
                        shares.append(([a, b, c, d], [(1 - p) * (1 - q), (1 - p) * q, p * q, p * (1 - q)]))
            grids[name][i * K : i * K + K + 1, j * K : j * K + K + 1] = local
            for s in range(K):
                for t in range(K):
                    faces.append((local[s, t], local[s, t + 1], local[s + 1, t + 1], local[s + 1, t]))
        coarse = np.array(self.points)
        fine = np.array([sum(coarse[i] * w for i, w in zip(*share)) for share in shares])
        return fine, np.array(faces), grids


class Mender:
    """Evens a net out between neighbours. Points on an open edge listen to their edge only."""

    def __init__(self, count, faces):
        edges = np.concatenate([faces[:, [i, (i + 1) % faces.shape[1]]] for i in range(faces.shape[1])])
        edges.sort(1)
        edges, uses = np.unique(edges, axis=0, return_counts=True)
        self.rim = np.zeros(count, bool)
        self.rim[edges[uses == 1].ravel()] = True
        inner = edges[~(self.rim[edges[:, 0]] & self.rim[edges[:, 1]])]
        along = edges[uses == 1]
        pairs = np.concatenate([inner, along])
        pairs = np.concatenate([pairs, pairs[:, ::-1]])
        own_rim = self.rim[pairs[:, 0]]
        self.pairs = pairs[~own_rim | self.rim[pairs[:, 1]]]
        self.count = count
        self.degree = np.maximum(np.bincount(self.pairs[:, 0], minlength=count), 1)[:, None]

    def near(self, values):
        out = np.zeros_like(values)
        np.add.at(out, self.pairs[:, 0], values[self.pairs[:, 1]])
        return out / self.degree

    def soften(self, values, times, share=0.5, hold=None):
        values = values.copy()
        for _ in range(times):
            step = (self.near(values) - values) * share
            if hold is not None:
                step = step * hold
            values += step
        return values


def normals_of(points, faces):
    a, b, c, d = (points[faces[:, k]] for k in range(4))
    normal = np.cross(c - a, d - b)
    out = np.zeros_like(points)
    for k in range(4):
        np.add.at(out, faces[:, k], normal)
    return out / np.maximum(np.linalg.norm(out, axis=1, keepdims=True), 1e-12)


def spread(grid, rows, cols):
    """A grid of numbers or vectors stretched to rows x cols, straight between its points."""
    i = np.linspace(0, grid.shape[0] - 1, rows)
    j = np.linspace(0, grid.shape[1] - 1, cols)
    a, b = np.minimum(i.astype(int), grid.shape[0] - 2), np.minimum(j.astype(int), grid.shape[1] - 2)
    f, g = (i - a)[:, None], (j - b)[None]
    if grid.ndim == 3:
        f, g = f[..., None], g[..., None]
    p = grid[a][:, b] * (1 - g) + grid[a][:, b + 1] * g
    q = grid[a + 1][:, b] * (1 - g) + grid[a + 1][:, b + 1] * g
    return p * (1 - f) + q * f


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-12)


class Picture:
    """The normal picture. Boxes are pixels: left, low, right, high, counted from below."""

    def __init__(self, size, boxes):
        self.size, self.boxes = size, boxes
        self.normals = np.zeros((size, size, 3))
        self.normals[..., 2] = 1

    def uv(self, part, rows, cols):
        """Places of a patch's points. Half a pixel inside the box, so nothing of the next one comes in."""
        left, low, right, high = self.boxes[part]
        u = np.linspace(left + 0.5, right - 0.5, cols) / self.size
        v = np.linspace(low + 0.5, high - 0.5, rows) / self.size
        return np.stack(np.meshgrid(u, v), -1)

    def paint(self, part, fine_normals, coarse, coarse_normals, height=None, loud=1.0):
        """What the fine grid shows and the coarse one does not. `height(along, across, size)` adds metres of relief,
        for metres from the first row and column. `loud`: how much of the slopes is drawn, a number or one per column."""
        left, low, right, high = self.boxes[part]
        rows, cols = high - low, right - left
        at = spread(coarse, rows, cols)
        across, along = np.gradient(at, axis=1), np.gradient(at, axis=0)
        wide = np.maximum(np.linalg.norm(across, axis=2), 1e-4)
        tall = np.maximum(np.linalg.norm(along, axis=2), 1e-4)
        normal = unit(spread(coarse_normals, rows, cols))
        t = unit(across - normal * (across * normal).sum(2, keepdims=True))
        b = unit(along - normal * (along * normal).sum(2, keepdims=True))
        there = unit(spread(fine_normals, rows, cols))
        z = np.maximum((there * normal).sum(2), 0.25)
        slope = np.dstack([(there * t).sum(2) / z, (there * b).sum(2) / z])
        if height is not None:
            s, w = np.cumsum(tall, 0), np.cumsum(wide, 1)
            h = height(s, w, (s[-1:], w[:, -1:]))
            slope[..., 0] -= np.gradient(h, axis=1) / wide
            slope[..., 1] -= np.gradient(h, axis=0) / tall
        if np.ndim(loud):
            loud = np.interp(np.linspace(0, len(loud) - 1, cols), np.arange(len(loud)), loud)[None, :, None]
        slope = slope * loud
        self.normals[low:high, left:right] = unit(np.dstack([slope, np.ones(slope.shape[:2])]))
