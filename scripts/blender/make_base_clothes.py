"""Makes the T-shirt and the shorts every body wears, and the bodies' files of the game.

    blender --background --factory-startup --python scripts/blender/make_base_clothes.py --
        [--body m,f] [--blends DIR] [--out DIR]

It opens the bodies slim_arms.py made and never saves over them. The old clothes of add_base_clothes.py,
the body's own skin pushed out a little, are only the form now; nobody sees them any more:

  1. the form: the female chest becomes one low, soft shape, her waist, shoulders and calves get a clearer and
     softer line, and her skin goes on under shorter hems (base_clothes/form.py). It is saved as
     `<name>_form.blend`, and make_outfits.py lays the outfits round it too. `forms/<mesh>.glb`, the
     body as it came, is what scripts/characters/measure-hitboxes.mjs measures: neither loose cloth nor
     the changed form alter what can be hit
  2. the cut: panels, sleeves and halves as nets of squares round that form (base_clothes/cut.py)
  3. the drape: a fine net falls on the form in Blender's cloth simulation (base_clothes/drape.py), with
     the arms lower than in the rest pose, because that is how they hang in play
  4. the coarse net takes its places from it; folds, seams and weave go into one normal picture
  5. hems, neckband and what closes the openings are added, all of it is lifted back into the rest pose,
     and it takes the place of the old clothes in the body's mesh
  6. how little light gets between the legs, under the arms and into the openings goes into the points'
     colour, which the bodies' shader multiplies by: the game's sky light knows no shade of its own, and
     lit the cloth between the legs from the sand as if nothing stood round it

Numbers are in base_clothes/specs.py. About five minutes for both bodies, nearly all of it step 3.
See README.md, "Base clothes".
"""

import argparse
import copy
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
sys.dont_write_bytecode = True
import bmesh  # noqa: E402
import bpy  # noqa: E402
import numpy as np  # noqa: E402
from mathutils import Vector  # noqa: E402

import export_glb  # noqa: E402
import gt_blender as gt  # noqa: E402
from add_base_clothes import PRESETS, Cuts  # noqa: E402
from base_clothes.cut import ACROSS, DOWN_LEG, HALF, NECK, Shirt, Shorts  # noqa: E402
from base_clothes.drape import drape, push_out  # noqa: E402
from base_clothes.form import calm_chest, iron, soften, straighten_back, uncover  # noqa: E402
from base_clothes.sheet import K, Mender, Picture, normals_of, unit  # noqa: E402
from base_clothes.specs import ARMS_DOWN, BODIES, COLORS, JERSEY, SHIRT, SHORTS, TWILL, UNCOVERED  # noqa: E402
from export_body_lods import DEFAULT_TRIS  # noqa: E402
from make_lod1 import make_lod1  # noqa: E402
from outfits.wrap import Body, ease, strongest, tree_of  # noqa: E402

TAG = "base_clothes"
BLENDS = "D:/claude/greytrace-assets/blender/bodies"
GAME = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../public/assets/models/character/base")
TOP, BOTTOM = "cloth_base_top", "cloth_base_bottom"
SIDES = (("Left", 1), ("Right", -1))
ARM_BONES = ("Arm", "Hand")

SIZE = 1024
# How much of the folds' slope the picture shows: a little more than there is, the shirt is dark.
FOLDS = 1.35
HALF_WIDE = 2 * HALF + 1
BOXES = {
    "front": (0, 420, 480, 1024),
    "back": (484, 420, 964, 1024),
    "band": (968, 420, 1020, 1024),
    "halfLeft": (0, 0, 330, 416),
    "halfRight": (334, 0, 664, 416),
    "sleeveLeft": (668, 0, 1024, 206),
    "sleeveRight": (668, 210, 1024, 416),
}
# Share of a thigh's pull that the cloth over the seat does not follow.
HANGS = 0.5
# The light on the inside of a hem.
INSIDE = 0.45
# A place where the picture is flat: a corner of a leg's box that no cloth uses.
PLAIN = (322 / SIZE, 408 / SIZE)


def hang_arms(body, degrees):
    """The body with its arms lower, and for every bone the move that did it."""
    moves = np.repeat(np.eye(4)[None], len(body.bones), 0)
    joints = dict(body.joints)
    for side, sign in SIDES:
        at, a = body.joints[side + "Arm"], math.radians(degrees) * sign
        turn = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
        move = np.eye(4)
        move[:3, :3], move[:3, 3] = turn, at - turn @ at
        on_arm = [b for b in joints if b.startswith(side) and not any(w in b for w in ("Shoulder", "Leg", "Foot", "Toe"))]
        for bone in on_arm:
            joints[bone] = turn @ (body.joints[bone] - at) + at
            if bone in body.bones:
                moves[body.bones.index(bone)] = move
    posed = copy.copy(body)
    whole = np.einsum("nb,bij->nij", body.weights, moves)
    posed.points = np.einsum("nij,nj->ni", whole[:, :3, :3], body.points) + whole[:, :3, 3]
    posed.joints = joints
    posed.tree = tree_of(posed.points, posed.faces)
    return posed, moves


def lift_back(points, weights, moves):
    """Out of the pose with lower arms into the rest pose."""
    whole = np.linalg.inv(np.einsum("nb,bij->nij", weights, moves))
    return np.einsum("nij,nj->ni", whole[:, :3, :3], points) + whole[:, :3, 3]


# ---- the picture ----


def groove(distance, width):
    return -np.exp(-((distance / width) ** 2))


def stitches(distance, along):
    """One line of stitches: a dip with a rise at every stitch."""
    return groove(distance, 0.0013) * (0.0006 + 0.0003 * np.sin(along * 2 * np.pi / 0.0034))


def noise(shape, seed, coarse, stretch=(1, 1)):
    """Soft random relief from -1 to 1, about `coarse` pixels wide."""
    rng = np.random.default_rng(seed)
    f = np.hypot(np.fft.fftfreq(shape[0])[:, None] * coarse * stretch[0], np.fft.rfftfreq(shape[1])[None] * coarse * stretch[1])
    out = np.fft.irfft2(np.fft.rfft2(rng.standard_normal(shape)) * np.exp(-((f * 2.2) ** 2)), shape)
    return out / (np.abs(out).max() + 1e-9)


# Soft folds across the lower back, where a loose shirt sags from the sides: three places each, in metres from the
# middle and up from the hem, then how deep and how wide.
BACK_FOLDS = (
    ((-0.170, 0.255), (-0.060, 0.170), (0.060, 0.150), 0.0050, 0.017),
    ((0.175, 0.310), (0.085, 0.232), (-0.025, 0.208), 0.0044, 0.016),
    ((0.165, 0.165), (0.080, 0.108), (-0.040, 0.096), 0.0034, 0.015),
)


def sag(s, w):
    """Relief of those folds. w: from the middle of the back. Steeper above than below, as cloth that lies on itself."""
    out = np.zeros_like(s)
    for *places, deep, wide in BACK_FOLDS:
        x, y = np.array(places).T
        line = np.polyfit(x, y, 2)
        share = np.clip((w - x[0]) / (x[2] - x[0]), 0, 1)
        over = (s - np.polyval(line, w)) / np.sqrt(1 + np.polyval(np.polyder(line), w) ** 2)
        out += deep * np.sin(np.pi * share) * np.exp(-((over / np.where(over > 0, wide * 0.75, wide * 1.35)) ** 2))
    return out


def relief(part, seed):
    """height(along, across, size) in metres: seams, stitches, and the small wrinkles and threads of cotton."""

    def height(s, w, size):
        long, wide = size
        wrinkles = 0.0018 * noise(s.shape, seed, 46, (0.7, 1.25)) + 0.0008 * noise(s.shape, seed + 1, 20, (1.2, 0.8))
        h = wrinkles + 0.00005 * noise(s.shape, seed + 2, 2.4)
        if part in ("front", "back"):
            for up in (0.0195, 0.0255):
                h = h + stitches(s - up, w)
            h = h + 0.0008 * (groove(w, 0.0016) + groove(wide - w, 0.0016))  # side seams and armholes
            over = np.abs(w - wide / 2) > wide * NECK / ACROSS
            h = h + over * (0.0008 * groove(long - s, 0.0018) + stitches(long - s - 0.007, w) * (part == "back"))
            h = h + ~over * stitches(long - s - 0.005, w)
            if part == "back":
                h = h + sag(s, w - wide / 2)
        elif part.startswith("sleeve"):
            for up in (0.0175, 0.0235):
                h = h + stitches((long - s) - up, w)
            h = h + 0.0010 * groove(s, 0.0020)
        elif part.startswith("half"):
            for up in (0.0230, 0.0290):
                h = h + stitches(s - up, w)
        return h

    return height


# ---- the mesh ----


class Pieces:
    """Points, weights, squares, and the picture's place and material of each square."""

    def __init__(self):
        self.points, self.weights, self.faces, self.uv, self.kind, self.light = [], [], [], [], [], []
        self.count = 0

    def add(self, points, weights, light=1.0):
        """light: how much of it reaches the points, a number or one per point."""
        self.light.append(np.broadcast_to(light, len(points)))
        self.points.append(np.asarray(points, float))
        self.weights.append(np.asarray(weights, float))
        self.count += len(points)
        return self.count - len(points)

    def face(self, corners, uv, kind):
        self.faces.append([int(c) for c in corners])
        self.uv.append([tuple(p) for p in uv] if uv is not None else [PLAIN] * len(corners))
        self.kind.append(kind)

    def ring(self, first, second, kind, inside_out, uv=None):
        """Squares between two closed rings of ids. uv: two rows of places, one longer than the ring."""
        n = len(first)
        for j in range(n):
            k = (j + 1) % n
            corners = [first[j], first[k], second[k], second[j]]
            places = None if uv is None else [uv[0][j], uv[0][j + 1], uv[1][j + 1], uv[1][j]]
            if inside_out:
                corners.reverse()
                places = None if places is None else places[::-1]
            self.face(corners, places, kind)


class Dress:
    def __init__(self, sex, obj, rig, log):
        self.sex, self.log = sex, log
        self.spec, self.shorts_spec = SHIRT[sex], SHORTS[sex]
        self.preset = preset_of(sex)
        self.cuts = Cuts(rig, self.preset)
        self.rest = Body(obj, rig)
        self.form, self.moves = hang_arms(self.rest, ARMS_DOWN)
        smooth = copy.copy(self.rest)
        smooth.points = iron(self.rest, self.cuts)
        self.solid = hang_arms(smooth, ARMS_DOWN)[0]
        materials = [m.name for m in obj.data.materials]
        obj.data.calc_loop_triangles()
        self.skin_kind = np.array([materials[t.material_index] for t in obj.data.loop_triangles])
        self.pieces = Pieces()
        self.picture = Picture(SIZE, BOXES)
        body = self.solid
        collar = np.array(self.cuts.neck_co), np.array(self.cuts.neck_no)
        self.shirt = Shirt(body, self.spec, collar)
        self.shorts = Shorts(body, self.shorts_spec, self.shirt.hem)
        shorts = self.hang(self.shorts, "shorts")
        shirt = self.hang(self.shirt, "shirt", shorts)
        self.lay_shorts(*shorts)
        self.lay_shirt(*shirt)

    # -- simulation --

    def hang(self, piece, name, under=None):
        fine, faces, grids = piece.net.refine()
        body = self.solid
        points, triangles = body.points, body.faces
        if name == "shorts":
            pinned, spec = ease(fine[:, 2], piece.shirt_hem - 0.03, piece.shirt_hem), TWILL
        else:
            pinned, spec = np.zeros(len(fine)), JERSEY
            m = ACROSS // 2
            for grid in (grids["front"], grids["back"]):
                pinned[grid[-1, (m - NECK) * K : (m + NECK) * K + 1]] = 1
            for side, _ in SIDES:  # a sleeve's opening stays round, a little off the arm
                pinned[grids["sleeve" + side][-1]] = 1
            squares, there = under[1], under[0]
            triangles = np.vstack([triangles, np.concatenate([squares[:, [0, 1, 2]], squares[:, [0, 2, 3]]]) + len(points)])
            points = np.vstack([points, there])
        self.log(f"{name}: {len(fine)} points fall")
        return drape(fine, faces, (points, triangles), pinned, spec, self.log), faces, grids

    def coarse(self, piece, fine, faces, grids, seed, clear):
        """The coarse net of a draped one, and its part of the picture. clear: [(tree, metres per point)] it keeps off."""
        count = len(piece.net.points)
        mender = Mender(len(fine), faces)
        crisp, calm = mender.soften(fine, 2), mender.soften(fine, 9)
        low = calm[:count]
        squares = np.array([corners for *_, corners in piece.net.squares()])
        coarse_mender = Mender(count, squares)
        for turn in range(4):  # evening the folds out made every tube a little narrower
            for tree, least in clear:
                moved = push_out(low, tree, least) - low
                low = low + (coarse_mender.soften(moved, 1) if turn < 3 else moved)
        normals, crisp_normals = normals_of(low, squares), normals_of(crisp, faces)
        for name, ids in piece.net.patches.items():
            whole, grid = fill(ids), fill(grids[name])
            loud = np.full(ids.shape[1], FOLDS)
            if name.startswith("half"):  # what is pressed between the legs would look torn once they part
                loud[HALF_WIDE:] = 0.15
            self.picture.paint(name, crisp_normals[grid], low[whole], normals[whole], relief(name, seed), loud)
            seed += 10
        return low, normals, squares

    # -- weights --

    def weights(self, points, faces, drop=()):
        near = copy.copy(self.form)
        near.faces, near.tree = faces, tree_of(self.form.points, faces)
        return near.weights_at(points, drop=drop)

    def even_out(self, weights, squares, times, hold=None):
        out = Mender(len(weights), squares).soften(weights, times, 0.5, hold)
        return out / np.maximum(out.sum(1, keepdims=True), 1e-9)

    def across(self, points, weights, ahead, behind):
        """Loose cloth goes over from one leg to the other over some width, or one knee tears it in two."""
        legs = [self.form.bones.index(side + "UpLeg") for side, _ in SIDES]
        both = weights[:, legs].sum(1)
        wide = ahead + (behind - ahead) * ease(points[:, 1], -0.02, 0.08)
        left = ease(points[:, 0], -wide, wide)
        # Behind it hangs from the hips: a thigh that is drawn up would pull it round under the seat like a bag.
        hips = both * HANGS * ease(points[:, 1], 0.02, 0.10)
        both = both - hips
        out = weights.copy()
        out[:, self.form.bones.index("Hips")] += hips
        out[:, legs[0]], out[:, legs[1]] = both * left, both * (1 - left)
        return out

    @staticmethod
    def triangles(squares):
        return np.concatenate([squares[:, [0, 1, 2]], squares[:, [0, 2, 3]]])

    def both_ways(self, low, squares):
        """The cloth as trees, its squares cut along the one and the other diagonal: which one the exporter takes is its own choice."""
        return [tree_of(low, self.triangles(np.roll(squares, k, 1))) for k in (0, 1)]

    @staticmethod
    def depth(tree, point):
        """How far a point lies behind the cloth, below 0 in front of it, and the cloth's normal there."""
        hit, normal, _, distance = tree.find_nearest(Vector(point))
        return (distance if (hit - Vector(point)).dot(normal) > 0 else -distance), normal

    # -- light --

    def light(self, low, squares, normals, floor, power=1.0):
        """The share of the light round about that reaches each point, from what stands within 30 cm of it, never under `floor`."""
        trees = [self.form.tree, tree_of(low, self.triangles(squares))]
        n = 96
        k = np.arange(n) + 0.5
        high, turn = np.sqrt(1 - k / n), np.pi * (1 + 5**0.5) * k
        flat = np.sqrt(k / n)
        rays = np.stack([flat * np.cos(turn), flat * np.sin(turn), high], 1)
        out = np.ones(len(low))
        for i, (point, normal) in enumerate(zip(low, normals)):
            side = unit(np.cross(normal, [0.3, 0.2, 0.9]))
            start, shut = Vector(point + normal * 0.006), 0.0
            for ray in rays @ np.array([side, np.cross(normal, side), normal]):
                hits = [hit[3] for hit in (tree.ray_cast(start, Vector(ray), 0.30) for tree in trees) if hit[0] is not None]
                if hits:
                    shut += 1 - (min(hits) / 0.30) ** 2
            out[i] = 1 - shut / n
        out = Mender(len(low), squares).soften(out[:, None], 2)[:, 0]
        return floor + (1 - floor) * out**power

    # -- the edges --

    def hem(self, ring, inner, low, normals, weights, base, kind, inside_out, thick, deep, lean=0.0015):
        """The turned edge: its thickness, and the cloth folded up inside. Gives the ids and places of the last ring."""
        way = low[inner] - low[ring]
        # Evened out along the ring: in a sharp fold each point's own way in would lead through the cloth beside it.
        calm = normals.copy()
        for _ in range(3):
            for ids in (np.asarray(ring), np.asarray(inner)):
                calm[ids] = unit(np.roll(calm[ids], 1, 0) + 2 * calm[ids] + np.roll(calm[ids], -1, 0))
        normals = calm
        up, out = unit(way), normals[ring]
        share = np.minimum(deep / np.linalg.norm(way, axis=1), 1)[:, None]
        rows = [low[ring] - out * thick - up * 0.0004, low[ring] + way * share - unit(out * (1 - share) + normals[inner] * share) * (thick + lean)]
        # In a deep fold the edge folded up inside would still show through the cloth before it: there it goes further in.
        steps = [(a, b) for a in (0, 0.25, 0.5, 0.75, 1) for b in (0, 0.25, 0.5, 0.75)]
        for turn in range(20):
            worst = 0
            for a, b in steps:
                at = (rows[0] * (1 - a) + rows[1] * a) * (1 - b) + np.roll(rows[0] * (1 - a) + rows[1] * a, -1, 0) * b
                for i, point in enumerate(at):
                    depth, normal = min((self.depth(tree, point) for tree in self.front), key=lambda found: found[0])
                    least = thick * 0.75 + a * (lean + thick * 0.25 - 0.0008)
                    if depth < least:
                        by = np.array(normal) * (least + 0.0002 - depth)
                        for row, much in ((rows[0], 1 - a), (rows[1], a)):
                            row[i] -= by * much * (1 - b)
                            row[(i + 1) % len(ring)] -= by * much * b
                        worst = max(worst, least - depth)
            if not worst:
                break
        self.log(f"  a hem of {len(ring)} points: {turn} rounds until its inside lay behind it, {worst * 1000:.1f} mm left")
        first = np.asarray(ring) + base
        near = self.lit[ring]
        # What is folded up inside moves with the cloth in front of it, or it comes through in a stride.
        held = [weights[ring], weights[ring] * (1 - share) + weights[inner] * share]
        for points, own in zip(rows, held):
            second = self.pieces.add(points, own, near * (1.0 if first[0] == ring[0] + base else INSIDE)) + np.arange(len(ring))
            self.pieces.ring(first, second, kind, inside_out)
            first = second
        return first, rows[-1]

    def close(self, ids, points, start, end, at, skins, only, kind, inside_out):
        """From a hem's inside to the limb in it, a little under its skin: one never looks into empty clothes."""
        body = self.form
        way = unit(end - start)
        centre = start + (end - start) * at
        tree = tree_of(body.points, body.faces[np.isin(self.skin_kind, skins)])
        places = []
        for point in points:
            off = point - centre
            off = unit(off - way * (off @ way))
            hits = tree.ray_cast(Vector(centre), Vector(off), 0.2)
            reach = hits[3] if hits[0] is not None else 0.03
            places.append(centre + off * (reach - 0.004))
        limb = body.faces_where(body.share(*only) > 0.5)
        ring = self.pieces.add(places, self.weights(np.array(places), limb), INSIDE) + np.arange(len(points))
        self.pieces.ring(ids, ring, kind, inside_out)

    # -- shorts --

    def straighten_inside(self, fine, grids):
        """The inner sides of the legs, pressed together above and pushed apart below as they fell, as one straight line each."""
        for side, sign in SIDES:
            leg = grids["half" + side][: DOWN_LEG * K + 1]
            x = fine[leg, 0] * sign
            nearest = x[:, 2 * HALF * K :].min(1)
            down = np.linspace(1, 0, len(leg))
            by = (0.005 + 0.012 * down - nearest) * ease(down, 0, 0.25)
            column = np.arange(leg.shape[1])
            inner = 1 - ease(column, 0, 4 * K) + ease(column, (2 * HALF - 4) * K, 2 * HALF * K)
            moved = np.outer(by, inner) * sign
            ids, first = np.unique(leg, return_index=True)
            fine[ids, 0] += moved.ravel()[first]
        # Right under the crotch the cloth lay in crumples, whose sides the light picked out: smooth down from the line between the legs.
        line = grids["halfLeft"][DOWN_LEG * K, 2 * HALF * K :]
        t = np.linspace(0, 1, len(line))[:, None]
        fine[line] = fine[line[0]] * (1 - t) + fine[line[-1]] * t + np.sin(np.pi * t) * [0, 0, 0.006]
        rows = 3 * K
        for side, _ in SIDES:
            leg = grids["half" + side][(DOWN_LEG - 3) * K : DOWN_LEG * K + 1]
            t = np.linspace(0, 1, rows + 1)[:, None, None]
            smooth = fine[leg[0]] * (1 - t) + fine[leg[-1]] * t
            column = np.arange(leg.shape[1])
            inner = (1 - ease(column, 0, 2 * K) + ease(column, (2 * HALF - 2) * K, 2 * HALF * K))[None, :, None]
            places = fine[leg] * (1 - inner) + smooth * inner
            fine[leg.ravel()] = places.reshape(-1, 3)

    def lay_shorts(self, fine, faces, grids):
        piece, body = self.shorts, self.form
        self.straighten_inside(fine, grids)
        least = 0.003 + 0.010 * ease(piece.end + 0.20 - fine[: len(piece.net.points), 2], 0, 0.18)
        for side, _ in SIDES:  # less between the knees, or they push a bend into the inner line of the legs
            inside = getattr(piece, "half" + side)[:DOWN_LEG, 2 * HALF : -1]
            least[inside] = np.minimum(least[inside], 0.006)
        low, normals, squares = self.coarse(piece, fine, faces, grids, 300, [(body.tree, least)])
        self.shorts_tree = tree_of(low, self.triangles(squares))
        # The shirt was given its room over them as they fell. What it covers steps back now, or it cuts through in a stride.
        low = low - normals * (0.012 * ease(low[:, 2], self.shirt.hem - 0.004, self.shirt.hem + 0.018))[:, None]
        arms = body.share(*ARM_BONES)
        weights = self.weights(low, body.faces_where(arms < 0.5), drop=("Head", "Arm", "Hand", "Shoulder", "Foot", "Toe"))
        legs = {side: body.bones.index(side + "UpLeg") for side, _ in SIDES}
        # Under the shirt they are one with it, or a raised leg brings them through its hem.
        covered = ease(low[:, 2], piece.crotch, self.shirt.hem)[:, None]
        weights = self.across(low, weights, 0.030, 0.030) * (1 - covered) + self.across(low, weights, 0.045, 0.11) * covered
        below = ease(piece.crotch - low[:, 2], -0.005, 0.03)
        for side, _ in SIDES:
            other = legs["Right" if side == "Left" else "Left"]
            own = np.unique(getattr(piece, "half" + side)[:-6])
            moved = weights[own, other] * below[own]
            weights[own, legs[side]] += moved
            weights[own, other] -= moved
        weights = strongest(self.even_out(weights, squares, 5))
        self.front, self.lit = self.both_ways(low, squares), self.light(low, squares, normals, 0.15, 1.5)
        base = self.pieces.add(low, weights, self.lit)
        self.squares(piece, base, BOTTOM)
        for side, _ in SIDES:
            ids = getattr(piece, "half" + side)
            ring, inner = ids[0, :-1], ids[1, :-1]
            last, at = self.hem(ring, inner, low, normals, weights, base, BOTTOM, True, 0.0028, 0.022, 0.004)
            hip, knee = body.joints[side + "UpLeg"], body.joints[side + "Leg"]
            self.close(last, at, hip, knee, self.preset["leg_t"] + 0.012, ["skin_legs"], (side + "UpLeg", side + "Leg"), BOTTOM, True)

    def squares(self, piece, base, kind):
        for name, ids in piece.net.patches.items():
            uv = self.picture.uv(name, *ids.shape)
            for i in range(ids.shape[0] - 1):
                for j in range(ids.shape[1] - 1):
                    corners = [ids[i, j], ids[i, j + 1], ids[i + 1, j + 1], ids[i + 1, j]]
                    if min(corners) >= 0:
                        self.pieces.face([c + base for c in corners], [uv[i, j], uv[i, j + 1], uv[i + 1, j + 1], uv[i + 1, j]], kind)

    # -- shirt --

    def calm_openings(self, fine, grids):
        """A sleeve's opening was held round while the cloth above it fell on the arm, and stood off like a lip: it comes nearer."""
        tree = self.form.tree
        for side, _ in SIDES:
            for k, row in enumerate(grids["sleeve" + side][-2 * K :], 1):
                share = float(ease(k / (2 * K), 0, 1))
                for i in np.unique(row):
                    hit, _, _, distance = tree.find_nearest(Vector(fine[i]))
                    if distance > 0.005:
                        fine[i] += (np.array(hit) - fine[i]) / distance * (distance - 0.005) * 0.45 * share

    def lay_shirt(self, fine, faces, grids):
        piece, body = self.shirt, self.form
        self.calm_openings(fine, grids)
        off = np.full(len(piece.net.points), 0.004)
        for side, _ in SIDES:
            rows = getattr(piece, "sleeve" + side)
            for k, ids in enumerate(rows[1:], 1):
                off[ids] = 0.004 + 0.004 * k / (len(rows) - 1)
        height = fine[: len(off), 2] - piece.hem
        over = (0.003 + 0.005 * (1 - ease(height, 0.01, 0.05))) * (height < 0.075)
        low, normals, squares = self.coarse(piece, fine, faces, grids, 100, [(body.tree, off), (self.shorts_tree, over)])
        arms, head = body.share(*ARM_BONES), body.share("Head")
        no = ("Head", "ForeArm", "Hand", "LeftLeg", "RightLeg", "Foot", "Toe")
        weights = self.weights(low, body.faces_where((head < 0.5) & (arms < 2)), drop=no)
        trunk = np.unique(np.concatenate([piece.front[:-6].ravel(), piece.back[:-6].ravel()]))
        weights[trunk] = self.weights(low[trunk], body.faces_where(arms < 0.5), drop=no)
        for side, _ in SIDES:
            own = np.unique(getattr(piece, "sleeve" + side)[2:])
            weights[own] = self.weights(low[own], body.faces_where(body.share(side + "Arm", side + "Shoulder") > 0.5), drop=no)
        weights = self.across(low, weights, 0.045, 0.11)
        weights = strongest(self.even_out(weights, squares, 8))
        self.front = self.both_ways(low, squares)
        self.lit = self.light(low, squares, normals, 0.62)
        base = self.pieces.add(low, weights, self.lit)
        self.squares(piece, base, TOP)
        self.hem(piece.hem_ring, np.concatenate([piece.front[1, :-1], piece.back[1, :-1]]), low, normals, weights, base, TOP, True, 0.0024, 0.024, 0.005)
        for side, _ in SIDES:
            ids = getattr(piece, "sleeve" + side)
            last, at = self.hem(ids[-1, :-1], ids[-2, :-1], low, normals, weights, base, TOP, False, 0.0022, 0.016)
            shoulder, elbow = body.joints[side + "Arm"], body.joints[side + "ForeArm"]
            self.close(last, at, shoulder, elbow, self.preset["sleeve_t"] + 0.03, ["skin_arms"], (side + "Arm", side + "ForeArm"), TOP, False)
        self.neckband(piece, low, normals, weights, base)

    def neckband(self, piece, low, normals, weights, base):
        """A ribbed band from the neckline up to the skin of the neck, twice as fine as the shirt's own edge."""
        body = self.form
        at, no = (np.asarray(v) for v in piece.collar)
        ring = piece.neck
        n = len(ring)

        def finer(values):
            return np.stack([values, (values + np.roll(values, -1, 0)) / 2], 1).reshape(2 * n, -1)

        edge, out, held = finer(low[ring]), unit(finer(normals[ring])), finer(weights[ring])
        cut = body.cut(body.faces[self.skin_kind == "skin_head"], at + no * 0.003, no)
        cut = cut[np.linalg.norm(cut - at, axis=1) < 0.13]
        side = np.array([1.0, 0, 0])
        ahead = unit(np.cross(side, no))
        middle = (cut.max(0) + cut.min(0)) / 2
        turn = np.arctan2((cut - middle) @ ahead, (cut - middle) @ side)
        order = np.argsort(turn)
        far = np.linalg.norm(cut - middle, axis=1)[order]
        own = np.arctan2((edge - middle) @ ahead, (edge - middle) @ side)
        reach = np.interp(own, turn[order], far, period=2 * np.pi)
        for _ in range(3):
            reach = (np.roll(reach, 1) + 2 * reach + np.roll(reach, -1)) / 4
        away = np.outer(np.cos(own), side) + np.outer(np.sin(own), ahead)
        skin = middle + away * reach[:, None]
        top = skin + away * 0.0050 + no * 0.0035
        rows = [
            edge - out * 0.0002,
            edge * 0.97 + top * 0.03 + out * 0.0016,
            edge * 0.62 + top * 0.38 + out * 0.0024,
            edge * 0.26 + top * 0.74 + out * 0.0022,
            top + out * 0.0004,
            top + no * 0.0014 - away * 0.0022,
            skin + away * 0.0008 + no * 0.0012,
            skin - away * 0.0060 - no * 0.0030,
        ]
        skin_faces = body.faces_where(body.share(*ARM_BONES) < 0.5)
        uv = self.picture.uv("band", 2 * n + 1, 6)
        first = None
        for k, points in enumerate(rows):
            share = float(ease(k, 0, 4))
            mixed = held * (1 - share) + self.weights(points, skin_faces, drop=ARM_BONES) * share
            ids = self.pieces.add(points, strongest(mixed)) + np.arange(2 * n)
            if first is not None:
                places = (uv[:, k - 1], uv[:, k]) if k < 6 else None
                self.pieces.ring(first, ids, TOP, False, places)
            first = ids
        left, bottom, right, high = BOXES["band"]
        rows_, cols = high - bottom, right - left
        y, x = np.mgrid[0:rows_, 0:cols]
        ribs = 0.34 * np.cos(2 * np.pi * y / rows_ * 2 * n * 4) * (ease(x, 6, 12) * (1 - ease(x, cols - 10, cols - 4)))
        self.picture.normals[bottom:high, left:right] = unit(np.dstack([np.zeros_like(ribs), ribs, np.ones_like(ribs)]))

    # -- out --

    def build(self, materials, shade):
        """The clothes as one mesh in the rest pose."""
        pieces, body = self.pieces, self.form
        points, weights = np.vstack(pieces.points), strongest(np.vstack(pieces.weights))
        rest = lift_back(points, weights, self.moves)
        nearest = np.array([body.tree.find_nearest(Vector(p))[0][:] for p in points])
        mesh = bpy.data.meshes.new("base_clothes")
        mesh.from_pydata(rest.tolist(), [], pieces.faces)
        mesh.update()
        light = np.concatenate(pieces.light)[[i for corners in pieces.faces for i in corners]]
        color = mesh.color_attributes.new(shade, "BYTE_COLOR", "CORNER")
        color.data.foreach_set("color", np.stack([light, light, light, np.ones(len(light))], 1).astype(np.float32).ravel())
        uv = mesh.uv_layers.new(name="UVMap")
        uv.data.foreach_set("uv", np.array([p for corners in pieces.uv for p in corners], np.float32).ravel())
        for material in materials.values():
            mesh.materials.append(material)
        order = list(materials)
        mesh.polygons.foreach_set("material_index", np.array([order.index(kind) for kind in pieces.kind], np.int32))
        obj = bpy.data.objects.new("base_clothes", mesh)
        bpy.context.scene.collection.objects.link(obj)
        for index, bone in enumerate(body.bones):
            on = np.nonzero(weights[:, index] > 1e-4)[0]
            group = obj.vertex_groups.new(name=bone) if len(on) else None
            for i in on:
                group.add([int(i)], float(weights[i, index]), "REPLACE")
        bpy.ops.object.select_all(action="DESELECT")
        bpy.context.view_layer.objects.active = obj
        obj.select_set(True)
        bpy.ops.object.shade_smooth_by_angle(angle=math.radians(64), keep_sharp_edges=True)
        off = np.linalg.norm(points - nearest, axis=1)
        self.log(f"clothes: {gt.triangle_count(obj, False)} triangles, {len(points)} points; off the form mean {off.mean() * 1000:.0f} mm, most {off.max() * 1000:.0f}")
        return obj


def fill(ids):
    """A corner that was cut off gets the points beside it, so the patch is a whole rectangle."""
    ids = ids.copy()
    for j in range(1, ids.shape[1]):
        gone = ids[:, j] < 0
        ids[gone, j] = ids[gone, j - 1]
    return ids


def cloth_material(name, color, picture):
    old = bpy.data.materials.get(name)
    if old:
        old.name = name + "_old"
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    tree = material.node_tree
    shader = tree.nodes["Principled BSDF"]
    shader.inputs["Base Color"].default_value = (*color, 1)
    shader.inputs["Roughness"].default_value = 0.94
    shader.inputs["Metallic"].default_value = 0
    image = tree.nodes.new("ShaderNodeTexImage")
    image.image = picture
    normal = tree.nodes.new("ShaderNodeNormalMap")
    tree.links.new(image.outputs["Color"], normal.inputs["Color"])
    tree.links.new(normal.outputs["Normal"], shader.inputs["Normal"])
    return material


def save_picture(picture, path):
    """WebP, packed into the .blend, and so into the game's file as it is."""
    name = "gt_cloth_base_normal"
    old = bpy.data.images.get(name)
    if old:
        old.name = name + "_old"
    image = bpy.data.images.new(name, SIZE, SIZE, alpha=False, is_data=True)
    pixels = np.ones((SIZE, SIZE, 4), np.float32)
    pixels[..., :3] = picture.normals * 0.5 + 0.5
    image.pixels.foreach_set(pixels.ravel())
    image.file_format = "WEBP"
    image.filepath_raw = path
    image.save(quality=84)
    bpy.data.images.remove(image)
    image = bpy.data.images.load(path)
    image.name = name
    image.colorspace_settings.name = "Non-Color"
    image.pack()
    return image


def change_clothes(obj, clothes):
    """The old clothes go out of the body's mesh, the new ones in."""
    mesh = bmesh.new()
    mesh.from_mesh(obj.data)
    old = {i for i, m in enumerate(obj.data.materials) if m.name.startswith("cloth_base")}
    bmesh.ops.delete(mesh, geom=[f for f in mesh.faces if f.material_index in old], context="FACES")
    mesh.to_mesh(obj.data)
    mesh.free()
    for i in sorted(old, reverse=True):
        obj.data.materials.pop(index=i)
    bpy.ops.object.select_all(action="DESELECT")
    clothes.select_set(True)
    obj.hide_set(False)
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.join()


def preset_of(sex):
    """Where the skin of a body ends under its clothes."""
    return {**PRESETS[sex], **UNCOVERED} if sex == "f" else PRESETS[sex]


def make(sex, blends, out):
    def log(text):
        gt.log(TAG, text)

    file, name, game = BODIES[sex]
    bpy.ops.wm.open_mainfile(filepath=f"{blends}/{file}.blend", load_ui=False)
    obj = bpy.data.objects[name]
    rig = gt.armature_of(obj)
    os.makedirs(f"{blends}/forms", exist_ok=True)
    export_glb.export([obj], rig, f"{blends}/forms/{name}.glb", textures=False)
    if sex == "f":
        uncover(obj, (Cuts(rig, PRESETS[sex]), PRESETS[sex]), (Cuts(rig, preset_of(sex)), None))
        body = Body(obj, rig)
        trunk = body.faces_where((body.share(*ARM_BONES) < 0.5) & (body.share("Head") < 0.3))
        moved = calm_chest(body, trunk) + straighten_back(body, trunk) + soften(body)
        for vertex, by in zip(obj.data.vertices, moved):
            vertex.co += Vector(by)
        obj.data.update()
        log(f"the chest, the small of the back, shoulders and calves move by up to {np.linalg.norm(moved, axis=1).max() * 100:.1f} cm")
    bpy.ops.wm.save_as_mainfile(filepath=f"{blends}/{file.replace('_slim', '_form')}.blend", check_existing=False)

    dress = Dress(sex, obj, rig, log)
    picture = save_picture(dress.picture, f"{blends}/textures/{game}_clothes_normal.webp")
    clothes = dress.build({kind: cloth_material(kind, COLORS[kind], picture) for kind in (TOP, BOTTOM)}, obj.data.color_attributes.active_color_name)
    change_clothes(obj, clothes)
    make_lod1(obj, replace=True)
    bpy.ops.outliner.orphans_purge(do_recursive=True)
    bpy.ops.wm.save_as_mainfile(filepath=f"{blends}/{file.replace('_slim', '_dressed')}.blend", check_existing=False)

    os.makedirs(out, exist_ok=True)
    report = export_glb.Report()
    for level, tris in enumerate([None, *DEFAULT_TRIS.split(",")]):
        mesh = obj if tris is None else make_lod1(obj, int(tris), replace=True)
        export_glb.check_weights(mesh, rig, True, report)
        if report.errors:
            raise SystemExit(f"[{TAG}] {mesh.name} is not usable.")
        path = os.path.join(out, game + (f"_lod{level}" if level else "") + ".glb")
        export_glb.export([mesh], rig, path, textures=tris is None)
        log(f"{path}: {gt.triangle_count(mesh)} triangles, {os.path.getsize(path) / 1024:.0f} KB")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--body", default=",".join(BODIES))
    parser.add_argument("--blends", default=BLENDS)
    parser.add_argument("--out", default=GAME)
    options = parser.parse_args(gt.script_args())
    for sex in options.body.split(","):
        make(sex, options.blends, os.path.abspath(options.out))


if __name__ == "__main__":
    main()
