"""One hand of a body: its bones, its skin, and the angles a person would use to describe a grip."""

import numpy as np

from .glb import Glb

FINGERS = ("Thumb", "Index", "Middle", "Ring", "Pinky")
LONG = FINGERS[1:]

# Every angle is in degrees from the rest pose, where the fingers lie nearly straight.
# (name, least, most, how the joint likes to be, how much it minds being elsewhere)
ANGLES = [
    ("Thumb.across", -10, 72),    # out of the palm's plane, towards what the hand holds
    ("Thumb.swing", -20, 40),     # in the palm's plane, towards the fingers
    ("Thumb.twist", -25, 25),
    ("Thumb.knuckle", -8, 40),
    ("Thumb.tip", -18, 50),
]
for _f in LONG:
    ANGLES += [(f"{_f}.spread", -14, 14), (f"{_f}.knuckle", -18, 95), (f"{_f}.middle", 0, 112), (f"{_f}.tip", -5, 72)]
NAMES = [a[0] for a in ANGLES]
LOW = np.array([a[1] for a in ANGLES], float)
HIGH = np.array([a[2] for a in ANGLES], float)


def unit(v):
    return v / np.linalg.norm(v)


def turn(axis, degrees):
    x, y, z = axis
    a = np.radians(degrees)
    c, s = np.cos(a), np.sin(a)
    k = 1 - c
    return np.array([
        [c + x * x * k, x * y * k - z * s, x * z * k + y * s],
        [y * x * k + z * s, c + y * y * k, y * z * k - x * s],
        [z * x * k - y * s, z * y * k + x * s, c + z * z * k],
    ])


class Hand:
    def __init__(self, glb: Glb, side, size=1.0):
        """`size`: the body's scale in the game. A hold is solved with the hand the player sees."""
        self.side, self.size = side, size
        self.sign = 1 if side == "Left" else -1
        skin = glb.json["skins"][0]
        joints = [glb.nodes[n].get("name") for n in skin["joints"]]
        inverse = glb.accessor(skin["inverseBindMatrices"]).reshape(-1, 4, 4).transpose(0, 2, 1)
        bind = {n: np.linalg.inv(m) for n, m in zip(joints, inverse)}
        at = {n: m[:3, 3] for n, m in bind.items()}
        self.bones = [f"{side}Hand"] + [f"{side}Hand{f}{i}" for f in FINGERS for i in (1, 2, 3)]
        node = {n["name"]: n for n in glb.nodes if "name" in n}
        self.rest = {b: glb.local(node[b]) for b in self.bones}
        wrist = at[f"{side}Hand"]
        self.arm_length = np.linalg.norm(wrist - at[f"{side}ForeArm"])

        # The palm's own axes: along the fingers, towards the index finger, out of the palm.
        joint = lambda f, i: at[f"{side}Hand{f}{i}"]
        along = unit(joint("Middle", 1) - wrist)
        across = joint("Index", 1) - joint("Pinky", 1)
        across = unit(across - along * across.dot(along))
        out = np.cross(along, across) * self.sign
        to_hand = np.linalg.inv(bind[f"{side}Hand"])[:3, :3]
        self.palm = np.stack([to_hand @ along, to_hand @ across, to_hand @ out], 1)  # columns, in the hand bone

        # The axes of the joints, each in the frame of its own bone.
        self.axes = {}
        for f in FINGERS:
            first = unit(joint(f, 2) - joint(f, 1))
            for i in (1, 2, 3):
                local = np.linalg.inv(bind[f"{side}Hand{f}{i}"])[:3, :3]
                if f == "Thumb":
                    bend = unit(np.cross(first, unit(out * 0.5 - across * 0.5 + along * 0.3)))
                    axes = [unit(np.cross(across, out)), unit(np.cross(across, along)), first] if i == 1 else [bend]
                else:
                    bend = unit(np.cross(first, out))
                    axes = [out * self.sign, bend] if i == 1 else [bend]
                self.axes[f"{side}Hand{f}{i}"] = [unit(local @ a) for a in axes]
        self.tips = {f: np.array([0, 0.9 * np.linalg.norm(joint(f, 3) - joint(f, 2)) + 0.004, 0]) for f in FINGERS}

        self._read_skin(glb, joints, inverse, along, across, out, wrist)

    def _read_skin(self, glb, joints, inverse, along, across, out, wrist):
        index = {b: i for i, b in enumerate(self.bones)}
        fore = f"{self.side}ForeArm"
        table = np.array([index.get(n, len(index) if n == fore else -1) for n in joints])
        points, faces, weights, normals, count = [], [], [], [], 0
        for mesh in glb.json["meshes"]:
            for prim in mesh["primitives"]:
                a = prim["attributes"]
                p = glb.accessor(a["POSITION"])
                j = table[glb.accessor(a["JOINTS_0"]).astype(int)]
                w = glb.accessor(a["WEIGHTS_0"])
                full = np.zeros((len(p), len(index) + 2))
                np.add.at(full, (np.arange(len(p))[:, None], j), w)
                mine = full[:, :-1].sum(1) > 0.5
                t = glb.accessor(prim["indices"]).astype(int).reshape(-1, 3)
                t = t[mine[t].all(1)]
                points.append(p), normals.append(glb.accessor(a["NORMAL"])), weights.append(full[:, :-1]), faces.append(t + count)
                count += len(p)
        points, normals, weights, faces = map(np.concatenate, (points, normals, weights, faces))
        # One vertex per place: seams in the texture are no seams in the skin.
        used = np.unique(faces)
        _, first, where = np.unique(np.round(points[used], 5), axis=0, return_index=True, return_inverse=True)
        lookup = np.zeros(count, int)
        lookup[used] = where.reshape(-1)
        self.faces = lookup[faces]
        keep = used[first]
        self.points, normals = points[keep], normals[keep]
        self.weights = weights[keep] / weights[keep].sum(1, keepdims=True)
        self.inverse = np.stack([inverse[joints.index(b)] for b in self.bones + [fore]])
        self.skin_only = self.weights[:, -1] < 0.5

        # Which skin does the holding: the inner side of each finger joint, and four parts of the palm.
        owner = self.weights.argmax(1)
        inner = normals @ out
        from_wrist = self.points - wrist
        x, y = from_wrist @ along, from_wrist @ across
        self.pads = {}
        for f in FINGERS:
            facing = inner if f != "Thumb" else normals @ unit(out * 0.5 - across * 0.6 + along * 0.2)
            for i in (1, 2, 3):
                self.pads[f"{f}{i}"] = np.nonzero((owner == index[f"{self.side}Hand{f}{i}"]) & (facing > 0.45))[0]
        reach = np.linalg.norm(self.joint_rest("Middle", 1))
        palm = (inner > 0.35) & (from_wrist @ out > -0.002)
        middle = y[palm].mean()
        self.pads["heel"] = np.nonzero(palm & (x > 0.1 * reach) & (x < 0.62 * reach) & (y < middle))[0]
        self.pads["ball"] = np.nonzero(palm & (x > 0.2 * reach) & (x < 0.7 * reach) & (y >= middle))[0]
        self.pads["knuckles"] = np.nonzero(palm & (x > 0.75 * reach) & (x < 1.1 * reach) & (owner == 0))[0]
        # The edge of the web between the thumb and the index finger.
        thumb, index_y = self.palm.T @ self.joint_rest("Thumb", 2), (self.palm.T @ self.joint_rest("Index", 1))[1]
        gap = np.abs(y - (index_y + 0.62 * (thumb[1] - index_y))) < 0.0055
        gap &= x < reach
        self.pads["web"] = np.nonzero(gap & (x > x[gap].max() - 0.009))[0]
        self.normals = normals

    def joint_rest(self, finger, i):
        """A finger joint in the rest pose, in the hand bone's frame."""
        m = np.eye(4)
        for k in range(1, i + 1):
            m = m @ self.rest[f"{self.side}Hand{finger}{k}"]
        return m[:3, 3]

    def locals(self, angles):
        """The fingers' local rotations (3x3) for the angles."""
        a = dict(zip(NAMES, angles))
        out = {}
        for f in FINGERS:
            for i in (1, 2, 3):
                bone = f"{self.side}Hand{f}{i}"
                axes = self.axes[bone]
                r = self.rest[bone][:3, :3]
                if f == "Thumb" and i == 1:
                    r = r @ turn(axes[0], a["Thumb.across"]) @ turn(axes[1], a["Thumb.swing"]) @ turn(axes[2], a["Thumb.twist"])
                elif i == 1:
                    r = r @ turn(axes[0], a[f"{f}.spread"]) @ turn(axes[1], a[f"{f}.knuckle"])
                else:
                    r = r @ turn(axes[0], a[f"{f}.{'knuckle' if f == 'Thumb' and i == 2 else 'middle' if i == 2 else 'tip'}"])
                out[bone] = r
        return out

    def pose(self, wrist, rotation, angles, fore=None):
        """Bone matrices in the gun's frame, (17, 4, 4) with the forearm last. `fore`: the way from elbow to wrist."""
        hand = np.eye(4)
        hand[:3, :3], hand[:3, 3] = rotation * self.size, wrist
        return self.chain(hand, self.locals(angles), fore)

    def chain(self, hand, turns, fore=None):
        """`pose` from the hand bone's matrix and the fingers' local rotations."""
        world = {self.bones[0]: hand}
        for f in FINGERS:
            above = hand
            for i in (1, 2, 3):
                bone = f"{self.side}Hand{f}{i}"
                m = self.rest[bone].copy()
                m[:3, :3] = turns[bone]
                above = above @ m
                world[bone] = above
        arm = self._forearm(hand, fore)
        return np.stack([world[b] for b in self.bones] + [arm])

    def _forearm(self, hand, fore):
        rest = self.rest[self.bones[0]]
        straight = hand @ np.linalg.inv(rest)
        if fore is None:
            return straight
        now = unit(straight[:3, 1])
        axis = np.cross(now, unit(np.asarray(fore, float)))
        s = np.linalg.norm(axis)
        r = np.eye(3) if s < 1e-6 else turn(axis / s, np.degrees(np.arctan2(s, now.dot(unit(np.asarray(fore, float))))))
        m = np.eye(4)
        m[:3, :3] = r @ straight[:3, :3]
        m[:3, 3] = hand[:3, 3] - m[:3, :3] @ rest[:3, 3]
        return m

    def skin(self, bones, which=slice(None)):
        points = self.points[which]
        m = np.einsum("vb,bij->vij", self.weights[which], bones @ self.inverse)
        return np.einsum("vij,vj->vi", m[:, :3, :3], points) + m[:, :3, 3]

    def facing(self, bones, pad):
        """Which way a finger's pad ("Index3") looks."""
        b = self.bones.index(f"{self.side}Hand{pad}")
        return unit((bones[b] @ self.inverse[b])[:3, :3] @ self.normals[self.pads[pad]].mean(0))

    def joint(self, bones, name):
        """A joint ("Index1") or fingertip ("IndexT") of posed bones."""
        f, i = name[:-1], name[-1]
        b = bones[self.bones.index(f"{self.side}Hand{f}{3 if i == 'T' else i}")]
        return b[:3, 3] + (b[:3, :3] @ self.tips[f] if i == "T" else 0)
