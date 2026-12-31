"""Hard parts on a skeleton, made in code: blocks of rings, turned parts, cables, screws; bevels, wear, shade and the GLB.

Everything is written down in the frame of a bone at rest (Y runs along the bone) in metres and kept in the frame of the
body. A part of a left limb, or one of a pair on the trunk, is made once and mirrored. A part belongs to one bone, or, if
it is soft, ring by ring to two. `LEVEL` 0 is the mesh for near by; 1 and 2 leave out what cannot be seen from afar but
keep the outline, because shots are tested against the mesh that is drawn.

Each point carries four numbers, `_LOOK`: how open it lies (shade), how worn its edge is, which material, how dirty.
"""

import json
import math
import struct

import bmesh
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

# In the order of PARTS in src/game/scene/robot-look.ts.
MATERIALS = ["head", "body", "leg", "joint", "metal", "face", "lamp", "cool", "cable", "liner", "hose", "beacon", "plate", "bolt"]
SHARP = math.radians(26)

LEVEL = 0


def at_level(near, middle, far):
    return (near, middle, far)[LEVEL]


# ── The skeleton, taken from the game's own body ─────────────────────

class Rig:
    def __init__(self, path):
        data = open(path, "rb").read()
        length = struct.unpack("<I", data[12:16])[0]
        self.json = json.loads(data[20:20 + length])
        self.binary = data[20 + length + 8:]
        skin = self.json["skins"][0]
        self.names = [self.json["nodes"][n]["name"] for n in skin["joints"]]
        view = self.json["accessors"][skin["inverseBindMatrices"]]
        start = self.json["bufferViews"][view["bufferView"]].get("byteOffset", 0) + view.get("byteOffset", 0)
        self.inverse = np.frombuffer(self.binary, "<f4", 16 * view["count"], start).reshape(-1, 16)
        self.rest = {name: np.linalg.inv(self.inverse[i].reshape(4, 4).T.astype(float)) for i, name in enumerate(self.names)}
        self.rest["World"] = np.eye(4)

    def place(self, bone, point):
        m = self.rest[bone]
        return m[:3, :3] @ np.asarray(point, float) + m[:3, 3]

    def to_bone(self, bone, point):
        return (np.linalg.inv(self.rest[bone]) @ np.append(point, 1.0))[:3]


RIG = None
SOLIDS = []
# Set for what lies behind the plate that comes off: it is shaded as if that plate were gone.
BEHIND = [False]


def begin(rig, level):
    global RIG, LEVEL
    RIG, LEVEL = rig, level
    SOLIDS.clear()


def other_side(name):
    return name.replace("Left", "Right") if name.startswith("Left") else name


def add(points, faces, weights, wear=None, normals=None):
    """points [n, 3] in the body's frame, faces (corners, material), weights: a dict of bones for each point, wear: a number for each
    corner of each face."""
    SOLIDS.append({"points": np.asarray(points, float), "faces": faces, "weights": weights, "wear": wear, "normals": normals, "behind": BEHIND[0]})
    return SOLIDS[-1]


def mirror(solid):
    normals = solid["normals"]
    flip = np.array([-1.0, 1.0, 1.0])
    add(solid["points"] * flip, [(tuple(reversed(f)), m) for f, m in solid["faces"]],
        [{other_side(b): w for b, w in one.items()} for one in solid["weights"]], [list(reversed(w)) for w in solid["wear"]],
        None if normals is None else [np.asarray(n)[::-1] * flip for n in normals])


# ── Blocks: rings of the same number of points, one above the other ──

def rect(w, d, c, x=0.0, z=0.0, back=None):
    """An oblong with its corners cut off. Sides: 0 +z, 1, 2 +x, 3, 4 -z, 5, 6 -x, 7. `back` is the cut at -z."""
    b = c if back is None else back
    p = [(-w + c, d), (w - c, d), (w, d - c), (w, -d + b), (w - b, -d), (-w + b, -d), (-w, -d + b), (-w, d - c)]
    return [(x + px, z + pz) for px, pz in p]


def oblong(w, d, x=0.0, z=0.0):
    """The same with whole corners, for small things. Sides: 0 +z, 1 +x, 2 -z, 3 -x."""
    return [(x - w, z + d), (x + w, z + d), (x + w, z - d), (x - w, z - d)]


def grown(poly, by):
    """The outline moved out by `by` (in, if negative)."""
    out, n = [], len(poly)
    turn = sum(poly[i][0] * poly[(i + 1) % n][1] - poly[(i + 1) % n][0] * poly[i][1] for i in range(n))
    s = -1.0 if turn > 0 else 1.0
    for i in range(n):
        a, b, c = np.array(poly[i - 1]), np.array(poly[i]), np.array(poly[(i + 1) % n])
        u, v = (b - a) / max(1e-9, np.linalg.norm(b - a)), (c - b) / max(1e-9, np.linalg.norm(c - b))
        nu, nv = np.array([-u[1], u[0]]) * s, np.array([-v[1], v[0]]) * s
        m = nu + nv
        m = m / max(0.35, float(m @ nu)) if np.linalg.norm(m) > 1e-6 else nu
        out.append(tuple(b + m * by))
    return out


class Block:
    """`bone` is the frame the numbers stand in ("World": that of the body), `owner` the bone it goes with.
    rings: (y, outline) or (y, outline, lean): with lean (x, z) the ring stands slanted, y grows by lean . point."""

    def __init__(self, bone, rings, mat, rows=None, sides=None, pair=False, soft=None, owner=None):
        self.bone, self.pair, self.owner = bone, pair, owner or bone
        self.bm = bm = bmesh.new()
        self.role = bm.faces.layers.int.new("role")
        self.ring_of = bm.verts.layers.int.new("ring")
        self.soft = soft
        self.rows = []
        for i, ring in enumerate(rings):
            y, outline = ring[:2]
            lean = ring[2] if len(ring) > 2 else (0.0, 0.0)
            row = []
            for x, z in outline:
                v = bm.verts.new((x, y + lean[0] * x + lean[1] * z, z))
                v[self.ring_of] = i
                row.append(v)
            self.rows.append(row)
        n = len(self.rows[0])
        self.face = {}
        for i, (a, b) in enumerate(zip(self.rows, self.rows[1:])):
            for k in range(n):
                j = (k + 1) % n
                f = bm.faces.new((a[k], a[j], b[j], b[k]))
                f[self.role] = MATERIALS.index((rows or {}).get(i) or (sides or {}).get(k) or mat)
                self.face[i, k] = f
        for i, row in ((-1, self.rows[0]), (-2, self.rows[-1])):
            f = bm.faces.new(row)
            f[self.role] = MATERIALS.index((rows or {}).get(i) or mat)
            self.face[i, 0] = f
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)

    def paint(self, faces, mat):
        for key in faces:
            self.face[key][self.role] = MATERIALS.index(mat)
        return self

    def recess(self, faces, rim, deep, floor=None, wall=None, seen=False):
        """Lets a field into these faces: `rim` metres of the old face stay round it. From afar it is flat, and gone unless it is `seen`."""
        if LEVEL and not seen or LEVEL == 2:
            return self.paint(faces, floor) if seen else self
        fs = [self.face[key] for key in faces]
        around = [g[self.role] for f in fs for e in f.edges for g in e.link_faces if g not in fs]
        edge = max(set(around), key=around.count)
        for f in bmesh.ops.inset_region(self.bm, faces=fs, thickness=rim, use_even_offset=True)["faces"]:
            f[self.role] = edge
        if LEVEL == 0:
            wide = min(deep * 0.35, 0.0012)
            for f in bmesh.ops.inset_region(self.bm, faces=fs, thickness=wide, depth=-deep, use_even_offset=True)["faces"]:
                f[self.role] = MATERIALS.index(wall) if wall else edge
        if floor:
            for f in fs:
                f[self.role] = MATERIALS.index(floor)
        return self

    def spot(self, key, u, v, lift=0.0):
        """A place on a face, u along the ring and v up, 0 to 1, and which way the face looks."""
        i, k = key
        row, up = self.rows[i], self.rows[i + 1]
        j = (k + 1) % len(row)
        a, b, c, d = (np.array(p.co) for p in (row[k], row[j], up[j], up[k]))
        p = (a * (1 - u) + b * u) * (1 - v) + (d * (1 - u) + c * u) * v
        n = np.cross(b - a, d - a)
        n = n / np.linalg.norm(n)
        middle = np.mean([p.co for r in self.rows for p in r], axis=0)
        if n @ (p - middle) < 0:
            n = -n
        return p + n * lift, n

    def done(self, bevel=0.0022, fine=1, sharp=SHARP):
        """Bevels the edges that stand out and hands the part over. `fine`: how many faces a bevel has; one looks round too."""
        bm = self.bm
        bm.normal_update()
        fresh = set()
        if bevel and LEVEL == 0:
            edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle_signed(0) > sharp]
            made = bmesh.ops.bevel(bm, geom=edges, offset=bevel, offset_type="OFFSET", segments=fine, profile=0.5, affect="EDGES",
                                   clamp_overlap=True, material=-1)
            fresh = set(made["faces"])
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=2e-5)
        fresh = {f for f in fresh if f.is_valid}
        bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
        fresh = {f for f in fresh if f.is_valid}
        bm.normal_update()
        bm.verts.index_update()
        old = {v: [f for f in v.link_faces if f not in fresh] for v in bm.verts}
        limit = math.cos(math.radians(40))

        def shine(f, v):
            """The normal of a corner: flat faces stay flat, the bevel between them is round."""
            around = old[v] or list(v.link_faces)
            if f in fresh:
                best = max(around, key=lambda g: g.normal.dot(f.normal)) if old[v] else f
            else:
                best = f
            total = Vector()
            for g in around:
                if g.normal.dot(best.normal) > (limit if old[v] else 0.2):
                    total += g.normal * g.calc_area()
            return np.array((total.normalized() if total.length > 1e-12 else f.normal))

        points = [RIG.place(self.bone, v.co) for v in bm.verts]
        wear = []
        weights = []
        for v in bm.verts:
            if self.soft is None:
                weights.append({self.owner: 1.0})
            else:
                y = v.co.y
                weights.append(self.soft(y))
        faces, normals = [], []
        turn = RIG.rest[self.bone][:3, :3]
        for f in bm.faces:
            faces.append((tuple(v.index for v in f.verts), f[self.role]))
            # The whole of a bevel is worn, with points of its own, so that nothing of it runs out over the flat face.
            wear.append([1.0 if f in fresh and (fine == 1 or not old[v]) else 0.0 for v in f.verts])
            normals.append([turn @ shine(f, v) for v in f.verts])
        solid = add(points, faces, weights, wear, normals)
        if self.pair:
            mirror(solid)
        bm.free()
        return self


def box(bone, middle, half, mat, pair=False, bevel=0.0012, fine=1):
    """An oblong block along the bone's axes, for fins, ribs and lugs."""
    x, y, z = middle
    w, h, d = half
    outline = oblong(w, d, x, z)
    Block(bone, [(y - h, outline), (y + h, outline)], mat, pair=pair).done(bevel, fine)


# ── Turned parts ─────────────────────────────────────────────────────

def frame_of(axis):
    axis = np.asarray(axis, float)
    axis = axis / np.linalg.norm(axis)
    help_ = np.array([0.0, 1.0, 0.0]) if abs(axis[1]) < 0.9 else np.array([1.0, 0.0, 0.0])
    u = np.cross(help_, axis)
    u /= np.linalg.norm(u)
    return u, np.cross(axis, u), axis


def turned(bone, at, axis, profile, mat, seg=20, pair=False, mats=None, squash=(1.0, 1.0), smooth=34, soft=None, closed=True, phase=0.0):
    """A body of rotation: profile (radius, height along the axis). mats: the material of each step."""
    u, v, a = frame_of(axis)
    seg = max(at_level(6, 5, 5), round(seg * at_level(0.85, 0.5, 0.36)))
    at = np.asarray(at, float)
    points, faces = [], []
    n = len(profile)
    for r, h in profile:
        for k in range(seg):
            t = 2 * math.pi * (k + phase) / seg
            points.append(at + u * (r * squash[0] * math.cos(t)) + v * (r * squash[1] * math.sin(t)) + a * h)
    steps = []
    for i in range(n - 1):
        role = MATERIALS.index((mats or {}).get(i, mat))
        for k in range(seg):
            j = (k + 1) % seg
            faces.append(((i * seg + k, i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k), role))
            steps.append((i, k + 0.5))
    if closed:
        if profile[0][0] > 1e-6:
            faces.append((tuple(reversed(range(seg))), MATERIALS.index((mats or {}).get(-1, mat))))
            steps.append((-1, 0))
        if profile[-1][0] > 1e-6:
            faces.append((tuple((n - 1) * seg + k for k in range(seg)), MATERIALS.index((mats or {}).get(-2, mat))))
            steps.append((-2, 0))
    # The shine: round about the axis, along the profile smooth where it bends little.
    slopes = []
    for (r0, h0), (r1, h1) in zip(profile, profile[1:]):
        size = max(1e-9, math.hypot(r1 - r0, h1 - h0))
        slopes.append(np.array([(h1 - h0) / size, -(r1 - r0) / size]))
    limit = math.cos(math.radians(smooth))
    turn = RIG.rest[bone][:3, :3]
    normals = []
    for (f, _), (i, _) in zip(faces, steps):
        out = []
        for c in f:
            ring, k = divmod(c, seg)
            t = 2 * math.pi * (k + phase) / seg
            way = u * math.cos(t) + v * math.sin(t)
            if i < 0:
                n2 = -a if i == -1 else a
            else:
                s = slopes[i]
                other = slopes[i - 1] if ring == i and i > 0 else slopes[i + 1] if ring == i + 1 and i + 1 < len(slopes) else None
                if other is not None and other @ s > limit:
                    s = s + other
                    s = s / np.linalg.norm(s)
                n2 = way * s[0] + a * s[1]
            out.append(turn @ n2)
        normals.append(out)
    wear = []
    for i in range(n):
        bend = slopes[min(i, n - 2)] @ slopes[max(i - 1, 0)]
        wear += [0.0 if LEVEL or bend > 0.94 or i in (0, n - 1) else 0.6] * seg
    placed = [RIG.place(bone, p) for p in points]
    weights = [soft((np.asarray(p) - at) @ a) if soft else {bone: 1.0} for p in points]
    wear = [[wear[c] for c in f] for f, _ in faces]
    keep = [i for i, (f, _) in enumerate(faces) if len({tuple(np.round(points[c], 7)) for c in f}) > 2]
    solid = add(placed, [faces[i] for i in keep], weights, [wear[i] for i in keep], [normals[i] for i in keep])
    if pair:
        mirror(solid)


def screw(bone, at, normal, r=0.0042, mat="metal", pair=False):
    """A flat round head with a dark socket. Not seen from afar."""
    if LEVEL:
        return
    turned(bone, np.asarray(at, float) - frame_of(normal)[2] * 0.0004, normal, [(r, 0.0), (r * 0.80, 0.0019), (r * 0.42, 0.0019), (0.0, 0.0010)], mat,
           seg=8, pair=pair, mats={2: "joint"}, closed=False, smooth=10)


# ── Cables ───────────────────────────────────────────────────────────

def cable(stops, r, mat="cable", seg=7, steps=5, pair=False, least=0, ribs=False):
    """A hose through places of different bones: (bone, place). Between two stops it belongs to both, so it bends with them."""
    if LEVEL > least:
        return
    seg = max(4, round(seg * at_level(1.0, 0.6, 0.5)))
    steps = max(1, round(steps * at_level(1.0, 0.5, 0.4)))
    p = [RIG.place(b, q) for b, q in stops]
    p = [p[0] * 2 - p[1], *p, p[-1] * 2 - p[-2]]
    line, weights = [], []
    for i in range(len(stops) - 1):
        a, b, c, d = p[i:i + 4]
        for s in range(steps + (i == len(stops) - 2)):
            t = s / steps
            line.append(0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t ** 2 + (3 * b - a - 3 * c + d) * t ** 3))
            one = {}
            for bone, w in ((stops[i][0], 1 - t), (stops[i + 1][0], t)):
                if w > 0:
                    one[bone] = one.get(bone, 0) + w
            weights.append(one)
    points, normals, faces, all_weights, wear = [], [], [], [], []
    u = None
    for i, q in enumerate(line):
        way = line[min(i + 1, len(line) - 1)] - line[max(i - 1, 0)]
        way /= np.linalg.norm(way)
        u = frame_of(way)[0] if u is None else u - way * (u @ way)
        u /= np.linalg.norm(u)
        v = np.cross(way, u)
        for k in range(seg):
            t = 2 * math.pi * k / seg
            n = u * math.cos(t) + v * math.sin(t)
            points.append(q + n * (r * (0.86 if ribs and i % 2 and not LEVEL else 1.0)))
            normals.append(n)
            all_weights.append(weights[i])
    shine = []
    for i in range(len(line) - 1):
        for k in range(seg):
            j = (k + 1) % seg
            f = (i * seg + k, i * seg + j, (i + 1) * seg + j, (i + 1) * seg + k)
            faces.append((f, MATERIALS.index(mat)))
            shine.append([normals[c] for c in f])
    solid = add(points, faces, all_weights, [[0.0] * 4] * len(faces), shine)
    if pair:
        mirror(solid)


# ── All of it together ───────────────────────────────────────────────

def gather():
    """The triangles of all parts as plain arrays, one point for each corner that differs."""
    corners = []
    for solid in SOLIDS:
        points, weights = solid["points"], solid["weights"]
        for (face, role), normals, wear in zip(solid["faces"], solid["normals"], solid["wear"]):
            if len(face) == 3:
                triangles = [(0, 1, 2)]
            elif len(face) == 4:
                a, b, c, d = (points[i] for i in face)
                triangles = [(0, 1, 2), (0, 2, 3)] if np.linalg.norm(a - c) <= np.linalg.norm(b - d) else [(0, 1, 3), (1, 2, 3)]
            else:
                from mathutils.geometry import tessellate_polygon
                triangles = tessellate_polygon([[Vector(points[i]) for i in face]])
            flat = np.mean(normals, axis=0)
            for t in triangles:
                p = [points[face[i]] for i in t]
                area = np.cross(p[1] - p[0], p[2] - p[0])
                if np.linalg.norm(area) < 1e-12:
                    continue
                if area @ flat < 0:
                    t = (t[0], t[2], t[1])
                corners.append([(points[face[i]], normals[i], role, wear[i], weights[face[i]], solid["behind"]) for i in t])
    ids, index, out = {}, [], []
    for triangle in corners:
        for point, normal, role, wear, weights, behind in triangle:
            key = (*np.round(point * 2e4).astype(int), *np.round(np.asarray(normal) * 60).astype(int), role, round(wear * 10), behind, *sorted(weights))
            if key not in ids:
                ids[key] = len(out)
                out.append((point, normal, role, wear, weights, behind))
            index.append(ids[key])
    return {
        "points": np.array([o[0] for o in out]), "normals": np.array([o[1] for o in out]),
        "roles": np.array([o[2] for o in out]), "wear": np.array([o[3] for o in out]), "weights": [o[4] for o in out],
        "behind": np.array([o[5] for o in out]),
        "index": np.array(index).reshape(-1, 3),
    }


def shade(mesh, solid=None, rays=40, far=0.16):
    """How much of the light from all sides reaches each point, by rays against `solid` (the near mesh, for all of them)."""
    of = solid or mesh
    points = [Vector(p) for p in of["points"]]
    whole = BVHTree.FromPolygons(points, of["index"].tolist())
    comes_off = np.isin(of["roles"], [MATERIALS.index("plate"), MATERIALS.index("bolt")])
    open_ = BVHTree.FromPolygons(points, of["index"][~comes_off[of["index"][:, 0]]].tolist())
    golden = math.pi * (3 - math.sqrt(5))
    ways = []
    for i in range(rays):
        h = math.sqrt((i + 0.5) / rays)
        r = math.sqrt(1 - h * h)
        ways.append((r * math.cos(i * golden), r * math.sin(i * golden), h))
    out = np.zeros(len(mesh["points"]))
    for i, (p, n) in enumerate(zip(mesh["points"], mesh["normals"])):
        u, v, a = frame_of(n)
        start = Vector(p + a * 0.0012)
        light = 0.0
        tree = open_ if mesh["behind"][i] else whole
        for x, y, h in ways:
            hit = tree.ray_cast(start, Vector(u * x + v * y + a * h), far)
            light += 1.0 if hit[0] is None else (hit[3] / far) ** 0.7 * 0.8
        out[i] = light / rays
    return out


def write(mesh, light, path, name, dirt):
    rig = RIG
    source = rig.json
    binary, views, accessors = bytearray(), [], []

    def put(array, kind, target=None, normalized=False, limits=False):
        while len(binary) % 4:
            binary.append(0)
        view = {"buffer": 0, "byteOffset": len(binary), "byteLength": array.nbytes}
        if target:
            view["target"] = target
        if array.ndim == 2 and target == 34962:
            view["byteStride"] = array.strides[0]
        views.append(view)
        binary.extend(array.tobytes())
        code = {"<f4": 5126, "<u4": 5125, "<u2": 5123, "|u1": 5121, "|i1": 5120}[array.dtype.str]
        one = {"bufferView": len(views) - 1, "componentType": code, "count": len(array), "type": kind}
        if normalized:
            one["normalized"] = True
        if limits:
            one["min"], one["max"] = [float(x) for x in array.min(0)], [float(x) for x in array.max(0)]
        accessors.append(one)
        return len(accessors) - 1

    points = mesh["points"].astype("<f4")
    count = len(points)
    normals = np.zeros((count, 4), "i1")
    normals[:, :3] = np.round(mesh["normals"] / np.linalg.norm(mesh["normals"], axis=1, keepdims=True) * 127)
    joints, weights = np.zeros((count, 4), "u1"), np.zeros((count, 4), "u1")
    for i, one in enumerate(mesh["weights"]):
        ranked = sorted(one.items(), key=lambda item: -item[1])[:4]
        total = sum(w for _, w in ranked)
        shares = [round(255 * w / total) for _, w in ranked]
        shares[0] += 255 - sum(shares)
        for k, (bone, _) in enumerate(ranked):
            joints[i, k], weights[i, k] = rig.names.index(bone), shares[k]
    look = np.stack([light, mesh["wear"], mesh["roles"] / 15.0, dirt], 1)
    look = np.round(np.clip(look, 0, 1) * 255).astype("u1")
    index = mesh["index"].reshape(-1)
    index = index.astype("<u2") if count < 65536 else index.astype("<u4")
    primitive = {
        "attributes": {
            "POSITION": put(points, "VEC3", 34962, limits=True), "NORMAL": put(normals, "VEC3", 34962, True),
            "JOINTS_0": put(joints, "VEC4", 34962), "WEIGHTS_0": put(weights, "VEC4", 34962, True),
            "_LOOK": put(look, "VEC4", 34962, True),
        },
        "indices": put(index, "SCALAR", 34963), "material": 0,
    }
    skin = {"joints": source["skins"][0]["joints"], "inverseBindMatrices": put(rig.inverse.astype("<f4"), "MAT4")}
    if "skeleton" in source["skins"][0]:
        skin["skeleton"] = source["skins"][0]["skeleton"]
    nodes = json.loads(json.dumps(source["nodes"]))
    for node in nodes:
        node.pop("extras", None)
        if "mesh" in node:
            node["name"] = name
    out = {
        "asset": {"version": "2.0", "generator": "Greytrace make_robot.py"}, "scene": 0,
        "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
        "scenes": [{"nodes": source["scenes"][0]["nodes"]}], "nodes": nodes, "skins": [skin],
        "meshes": [{"name": name, "primitives": [primitive]}],
        "materials": [{"name": "robot", "pbrMetallicRoughness": {"metallicFactor": 0, "roughnessFactor": 0.5}}],
        "accessors": accessors, "bufferViews": views, "buffers": [{"byteLength": len(binary)}],
    }
    text = json.dumps(out, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    binary += b"\0" * (-len(binary) % 4)
    with open(path, "wb") as file:
        file.write(struct.pack("<4sII", b"glTF", 2, 28 + len(text) + len(binary)))
        file.write(struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(binary), b"BIN\0") + bytes(binary))
    return len(mesh["index"]), count, 28 + len(text) + len(binary)
