"""The cut of the T-shirt and the shorts: where every point of their nets starts, before gravity has its say.

A front and a back panel, joined at the sides below the arms and along the shoulders, with a tube for each
sleeve set into the armholes; and shorts out of two halves joined in front, behind and between the legs.
All of it is laid out on the posed form (arms hanging lower than in the rest pose), some centimetres of
room round its outline.

Axes are Blender's: X to the body's left, -Y ahead, Z up. Lengths in metres.
"""

import math

import numpy as np

from outfits.wrap import FINE, TURN, ease, outline

from .sheet import Net

X = np.array([1.0, 0.0, 0.0])
AHEAD = np.array([0.0, -1.0, 0.0])
UP = np.array([0.0, 0.0, 1.0])
SIDES = (("Left", 1), ("Right", -1))

# Squares across a panel, up its closed part, up the armhole, half of the neck, and down a sleeve.
ACROSS, UP_BODY, UP_ARM, NECK, DOWN_SLEEVE = 24, 13, 8, 5, 7
# Squares of the shorts: a half panel, between the legs, down to the crotch, down a leg.
HALF, INNER, UP_SEAT, DOWN_LEG = 9, 6, 5, 8


def plane_cut(body, faces, origin, normal, axes):
    cut = body.cut(faces, origin, normal) - origin
    return np.stack([cut @ axis for axis in axes], 1)


def arc(points, count):
    """`count` + 1 places at even steps along an open line."""
    steps = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(points, axis=0), axis=1))])
    at = np.linspace(0, steps[-1], count + 1)
    return np.stack([np.interp(at, steps, points[:, k]) for k in range(points.shape[1])], 1)


def straight_down(radii, end=0):
    """Cloth hangs over what stands out furthest: along each line down, the lowest arched line over all of it.
    `end`: the row of its hem, 0 or -1. Below the last place that carries it, it falls straight."""
    out = radii.copy()
    radii = radii.copy()
    radii[end] = radii[:3].max(0) if end == 0 else radii[-3:].max(0)
    rows = np.arange(len(radii))
    for column in range(radii.shape[1]):
        line, hull = radii[:, column], []
        for i in rows:
            while len(hull) > 1 and (line[hull[-1]] - line[hull[-2]]) * (i - hull[-2]) <= (line[i] - line[hull[-2]]) * (hull[-1] - hull[-2]):
                hull.pop()
            hull.append(i)
        out[:, column] = np.interp(rows, hull, line[hull])
    return out


class Shirt:
    def __init__(self, body, spec, collar):
        """collar: a point and the normal of the plane where the skin of the neck begins."""
        self.body, self.spec, self.collar = body, spec, collar
        self.net = Net()
        self.arms = body.share("LeftArm", "LeftFore", "LeftHand", "RightArm", "RightFore", "RightHand")
        self.trunk_faces = body.faces_where(self.arms < 0.5)
        joints = body.joints
        self.hem = joints["Hips"][2] - spec["hem"]
        self.armpit = joints["LeftArm"][2] - spec["armhole"]
        self.lay_panels()
        for side, sign in SIDES:
            self.lay_sleeve(side, sign)

    # -- the trunk --

    def ring(self, z, faces):
        flat = plane_cut(self.body, faces, np.array([0, 0.03, z]), UP, (X, AHEAD))
        flat = np.vstack([flat, flat * [-1, 1]])
        return outline(flat, 0, 3.0)

    def lay_panels(self):
        spec, net, joints = self.spec, self.net, self.body.joints
        heights = np.linspace(self.hem, self.armpit, UP_BODY + 1)
        above = self.armpit + np.array([0.025, 0.05])  # the shoulder blades and the chest lie here
        radii = np.array([self.ring(z, self.trunk_faces) for z in (*heights, *above)])
        room = spec["room"] + spec["wide"] * (1 - ease(heights, self.hem, self.armpit))
        # It falls straight from what stands out furthest, and is cut in at the waist by the shares of `waisted`.
        straight = straight_down(radii)[: len(heights)]
        sides, fore, aft = spec["waisted"]
        waist = sides * np.sin(TURN) ** 2 + np.where(np.cos(TURN) > 0, fore, aft) * np.cos(TURN) ** 2
        radii = straight + (radii[: len(heights)] - straight) * waist + room[:, None]
        self.radii, self.heights = radii, heights
        rows = []
        quarter = FINE // 4
        for z, radius in zip(heights, radii):
            line = np.stack([np.sin(TURN) * radius, 0.03 - np.cos(TURN) * radius, np.full(FINE, z)], 1)
            front = arc(np.roll(line, quarter, 0)[: 2 * quarter + 1], ACROSS)
            back = arc(np.roll(line, -quarter, 0)[: 2 * quarter + 1], ACROSS)
            rows.append((front, back))
        ids = [[net.add(p) for p in (*front[:-1], *back[:-1])] for front, back in rows]
        ids = np.array([[*row, row[0]] for row in ids])
        front_ids, back_ids = [ids[:, : ACROSS + 1]], [ids[:, ACROSS:]]

        # Over the shoulders: each column is a line cut lengthwise through the body, from the height of the
        # armpit up the front, over the top and down the back.
        shoulder = joints["LeftArm"]
        seam_y = 0.55 * shoulder[1] + 0.45 * joints["Neck"][1]
        self.seam_y = seam_y
        neck_at, neck_no = self.collar
        body_cut = self.body.cut(self.body.faces, neck_at - neck_no * 0.002, neck_no)
        skin = body_cut[np.linalg.norm(body_cut - neck_at, axis=1) < 0.13]

        def on_neck(points):
            """Above 0 where the neckband or the skin of the neck lies: metres past the band's lower edge."""
            far = np.linalg.norm(np.asarray(points)[:, None] - skin[None], axis=2).min(1)
            above = (np.asarray(points) - neck_at) @ neck_no > 0
            return spec["band"] + np.where(above, far, -far)

        angles = np.linspace(-0.15, math.pi + 0.15, 200)
        faces = self.body.faces_where(self.arms < 2)

        def line_at(x, room):
            """Points over the shoulder at this distance from the middle, by angle: 0 ahead, a quarter turn up."""
            origin = np.array([x, seam_y, self.armpit])
            cut = plane_cut(self.body, faces, origin, X, (AHEAD, UP))
            cut = cut[cut[:, 1] > -0.05]
            if abs(x) < 0.12:
                cut = cut[(cut @ [-neck_no[1], neck_no[2]] - (neck_at - origin) @ neck_no) < 0.004]
            reach = (cut @ np.stack([np.cos(angles), np.sin(angles)])).max(0) + room
            facing = np.cos(angles[:, None] - angles[None])
            radius = np.where(facing > 0.05, reach[:, None] / np.maximum(facing, 0.05), 9.0).min(0)
            return np.stack([np.full(200, x), seam_y - np.cos(angles) * radius, self.armpit + np.sin(angles) * radius], 1)

        # Half the neck, along the shoulder: where the line over the shoulder meets the neck's plane.
        top = np.linspace(0.03, 0.12, 46)
        apex = np.array([line_at(x, 0.006)[np.argmin(np.abs(angles - math.pi / 2))] for x in top])
        half_neck = float(np.interp(0, -on_neck(apex), top))
        tip = shoulder[0] + spec["shoulder"]
        self.half_neck = half_neck
        c = np.linspace(-1, 1, ACROSS + 1)
        at_top = np.sign(c) * np.interp(np.abs(c), [0, NECK / (ACROSS / 2), 1], [0, half_neck, tip])
        last_front, last_back = rows[-1]
        steps = np.arange(1, UP_ARM + 1) / UP_ARM
        lines = {}
        up_front, up_back = [], []
        for t in steps:
            wide = last_front[-1, 0] * (1 - t) + tip * t - spec["scoop"] * math.sin(math.pi * t)
            room = spec["room"] * (1 - ease(t, 0, 0.7)) + spec["lies"] * ease(t, 0, 0.7)
            blend = float(ease(t, 0, 1))
            row_f, row_b = [], []
            for i in range(ACROSS + 1):
                for panel, row in ((last_front, row_f), (last_back[::-1], row_b)):
                    x = panel[i, 0] / last_front[-1, 0] * (1 - blend) + at_top[i] / tip * blend
                    x *= wide
                    key = (round(x, 5), round(float(room), 5))
                    if key not in lines:
                        lines[key] = line_at(*key)
                    line = lines[key]
                    middle = math.pi / 2
                    ends = middle
                    if abs(i - ACROSS // 2) < NECK:  # the neck: these columns end at its plane
                        over = on_neck(line)
                        side = angles < middle if row is row_f else angles > middle
                        below = np.nonzero(side & (over < 0))[0]
                        ends = angles[below.max()] if row is row_f else angles[below.min()]
                    a = ends * t if row is row_f else math.pi - (math.pi - ends) * t
                    row.append([np.interp(a, angles, line[:, k]) for k in range(3)])
            up_front.append(row_f)
            up_back.append(row_b)
        low_f, low_b = last_front, last_back[::-1]
        for n, t in enumerate(steps):  # from the closed part into the panels without a step
            k = 1 - float(ease(t, 0, 0.45))
            for row, low, line in ((up_front[n], low_f, 0), (up_back[n], low_b, 0)):
                for i in range(ACROSS + 1):
                    row[i] = np.asarray(row[i])
                    row[i][:2] = row[i][:2] * (1 - 0.5 * k) + low[i][:2] * 0.5 * k
        front_up = np.array([[net.add(p) for p in row] for row in up_front])
        back_up = []
        for n, row in enumerate(up_back):
            out = []
            for i, p in enumerate(row):
                joined = n == UP_ARM - 1 and abs(i - ACROSS // 2) >= NECK
                if joined:
                    net.points[front_up[n, i]] = (net.points[front_up[n, i]] + p) / 2
                out.append(front_up[n, i] if joined else net.add(p))
            back_up.append(out[::-1])  # the back runs from the left side to the right one
        self.front = np.vstack([*front_ids, front_up])
        self.back = np.vstack([*back_ids, np.array(back_up)])
        net.patch("front", self.front)
        net.patch("back", self.back)
        m = ACROSS // 2
        # The neck's edge, all the way round from the right shoulder over the front to the left one and back.
        self.neck = np.concatenate([self.front[-1, m - NECK : m + NECK], self.back[-1, m - NECK : m + NECK]])
        self.hem_ring = np.concatenate([self.front[0, :-1], self.back[0, :-1]])

    # -- the sleeves --

    def arm(self, side):
        shoulder, elbow = self.body.joints[side + "Arm"], self.body.joints[side + "ForeArm"]
        length = float(np.linalg.norm(elbow - shoulder))
        return shoulder, (elbow - shoulder) / length, length

    def lay_sleeve(self, side, sign):
        spec, net, body = self.spec, self.net, self.body
        shoulder, down, length = self.arm(side)
        ahead = AHEAD - down * (AHEAD @ down)
        ahead /= np.linalg.norm(ahead)
        out = np.cross(ahead, down)
        out = -out if out[2] < 0 else out
        # The armhole from the armpit up in front, over the shoulder and down behind.
        col_f, col_b = (ACROSS, 0) if sign > 0 else (0, ACROSS)
        front, back = self.front[UP_BODY:, col_f], self.back[UP_BODY:, col_b]
        hole = np.concatenate([front, back[-2:0:-1]])
        points = np.array([net.points[i] for i in hole])
        off = points - shoulder
        angle = np.unwrap(np.arctan2(off @ ahead, -(off @ out)))  # 0 under the arm, growing over the front
        angle -= angle[0]
        even = np.arange(len(hole)) / len(hole) * 2 * math.pi
        skin = body.faces_where(body.share(side + "Arm", side + "Fore", side + "Hand") > 0.45)
        end = spec["sleeve"] * length
        rows = [hole]
        for n in range(1, DOWN_SLEEVE + 1):
            k = n / DOWN_SLEEVE
            d = end * (0.30 + 0.70 * k)
            origin = shoulder + down * d
            flat = plane_cut(body, skin, origin, down, (ahead, -out))
            flat = flat[np.linalg.norm(flat, axis=1) < 0.12]
            middle = (flat.max(0) + flat.min(0)) / 2
            tight_there = d < spec["skin_from"] * length  # the old cloth is still on the form here
            radius = outline(flat - middle, spec["sleeve_room"] - (0.007 if tight_there else 0.0), 3.0)
            turn = angle * (1 - k) + even * k
            r = np.interp(turn % (2 * math.pi), np.append(TURN, 2 * math.pi), np.append(radius, radius[0]))
            ring = origin + np.outer(middle[0] + np.sin(turn) * r, ahead) - np.outer(middle[1] + np.cos(turn) * r, out)
            w = float(ease(k, 0, 0.75))
            along = (points - shoulder) @ down
            slid = points + down * np.maximum(d - along, 0)[:, None] * 0.98
            rows.append([net.add(p) for p in slid * (1 - w) + ring * w])
        ids = np.array(rows)
        ids = np.concatenate([ids, ids[:, :1]], 1)
        if sign < 0:
            ids = ids[:, ::-1]
        ids = ids[:, ::-1]
        net.patch("sleeve" + side, ids)
        setattr(self, "sleeve" + side, ids)


class Shorts:
    def __init__(self, body, spec, shirt_hem):
        self.body, self.spec = body, spec
        self.net = Net()
        joints = body.joints
        self.waist = shirt_hem + spec["under_shirt"]
        self.shirt_hem = shirt_hem
        legs = {side: body.faces_where(body.share(side + "UpLeg", side + "Leg", side + "Foot") > 0.5) for side, _ in SIDES}
        arms = body.share("Arm", "Hand")
        trunk = body.faces_where(arms < 0.5)
        hip, knee = joints["LeftUpLeg"], joints["LeftLeg"]
        crotch = hip[2] - spec["crotch"]
        end = hip[2] + (knee[2] - hip[2]) * spec["leg"]
        self.end, self.crotch = end, crotch
        net = self.net

        # The seat: one ring round both legs.
        heights = np.linspace(crotch, self.waist, UP_SEAT + 1)
        rings = []
        for z in heights:
            flat = plane_cut(body, trunk, np.array([0, 0.03, z]), UP, (X, AHEAD))
            flat = np.vstack([flat, flat * [-1, 1]])
            rings.append(outline(flat, 0, 3.0))
        rings = straight_down(np.array(rings))
        loose = spec["room"] * (1 - ease(heights, shirt_hem - 0.075, shirt_hem))[:, None]
        tight = np.array([outline(np.vstack([f, f * [-1, 1]]), 0, 2.0) for f in (plane_cut(body, trunk, np.array([0, 0.03, z]), UP, (X, AHEAD)) for z in heights)])
        under = ease(heights, shirt_hem - 0.02, shirt_hem + 0.02)[:, None]
        rings = rings * (1 - under) + (tight - spec["tucked"]) * under + loose
        seat = np.stack([np.sin(TURN)[None] * rings, 0.03 - np.cos(TURN)[None] * rings, np.repeat(heights[:, None], FINE, 1)], 2)
        half = FINE // 2
        left = np.array([arc(row[: half + 1], 2 * HALF) for row in seat])
        right = np.array([arc(np.vstack([row[half:], row[:1]]), 2 * HALF) for row in seat])
        ids = np.array([[net.add(p) for p in (*a[:-1], *b[:-1])] for a, b in zip(left, right)])
        ids = np.concatenate([ids, ids[:, :1]], 1)
        halves = {"Left": ids[:, : 2 * HALF + 1], "Right": ids[:, 2 * HALF :]}
        self.waist_ring = ids[-1, :-1]

        # Between the legs: a line of points both halves share.
        fore, aft = net.points[halves["Left"][0, 0]], net.points[halves["Left"][0, -1]]
        steps = np.arange(1, INNER) / INNER
        between = [net.add(aft * (1 - s) + fore * s + UP * 0.004 * math.sin(math.pi * s)) for s in steps]
        # Each leg goes on from its half and that line.
        for side, sign in SIDES:
            top = halves[side][0]
            ring0 = [*top, *(between if sign > 0 else between[::-1])]
            start = np.array([net.points[i] for i in ring0])
            axis_x = body.joints[side + "UpLeg"][0]
            hp, kn = body.joints[side + "UpLeg"], body.joints[side + "Leg"]
            zs = np.linspace(crotch, end, DOWN_LEG + 1)
            radii, middles = [], []
            for z in zs:
                k = (hp[2] - z) / (hp[2] - kn[2])
                origin = np.array([*(hp + (kn - hp) * k)[:2], z])
                flat = plane_cut(body, legs[side], origin, UP, (X * sign, AHEAD))
                middle = (flat.max(0) + flat.min(0)) / 2
                middles.append(origin + X * sign * middle[0] + AHEAD * middle[1])
                radii.append(outline(flat - middle, 0, 3.0))
            wide = np.linspace(spec["room"], spec["flare"], DOWN_LEG + 1)[:, None]
            radii = straight_down(np.array(radii), -1) + wide
            # Turn round the leg, 0 ahead and growing outwards: the outer part is the half panel's.
            span = math.radians(282)
            outer = np.linspace(-(span - math.pi) / 2, math.pi + (span - math.pi) / 2, 2 * HALF + 1)
            inner = np.linspace(outer[-1], outer[0] + 2 * math.pi, INNER + 1)[1:-1]
            turn = np.concatenate([outer, inner])
            if sign < 0:  # the right half runs from behind to the front
                turn = np.concatenate([outer[::-1], 2 * math.pi - (inner - math.pi) + math.pi])
                turn[2 * HALF + 1 :] = np.linspace(outer[0] + 2 * math.pi, outer[-1], INNER + 1)[1:-1]
            rows = [ring0]
            for n in range(1, DOWN_LEG + 1):
                r = np.interp(turn % (2 * math.pi), np.append(TURN, 2 * math.pi), np.append(radii[n], radii[n][0]))
                ring = middles[n] + np.outer(np.sin(turn) * r, X * sign) + np.outer(np.cos(turn) * r, AHEAD)
                w = float(ease(n / DOWN_LEG, 0, 0.55))
                slid = start * [1, 1, 0] + [0, 0, zs[n]]
                place = slid * (1 - w) + ring * w
                # Off the other leg: near the middle it turns away in a curve, not with a bend.
                gap, curve = 0.004, 0.026 * float(ease(n / DOWN_LEG, 0.2, 0.9))
                past = place[:, 0] * sign - gap
                place[:, 0] = (gap + (past + np.sqrt(past**2 + curve**2)) / 2) * sign
                rows.append([net.add(p) for p in place])
            rows = np.array(rows)
            rows = np.concatenate([rows, rows[:, :1]], 1)
            upper = halves[side][1:]
            pad = -np.ones((len(upper), rows.shape[1] - upper.shape[1]), int)
            grid = np.vstack([rows[::-1], np.concatenate([upper, pad], 1)])
            net.patch("half" + side, grid)
            setattr(self, "half" + side, grid)
            setattr(self, "leg" + side, rows[-1, :-1])
