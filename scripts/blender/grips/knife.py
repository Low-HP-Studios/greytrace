"""How the right hand holds a knife of knives/: the gun's solver (solve.py) with a finger through a ring, and hands that only carry it.

Frames, metres:
  G  the knife's own, as the game loads it: +X its left flat, +Y the spine, +Z the tip.
  H  the hold's: +Y towards the thumb's side of the fist, +Z where the knuckles point, +X the player's left.
     The right hand lies on the -X side with its palm towards +X.
"""

import numpy as np

from .hand import FINGERS, LONG, NAMES, unit
from .solid import Solid
from .solve import MM, Grip

MALE_REACH = 0.1642                # make_grips.py: the male hand as made
FINGER = 0.0088                    # half the index finger where the ring goes round it, on that hand
MAX_DEEP_MM = 2.0                  # skin in metal: a glove gives that much


class Fine(Solid):
    STEP = 0.0015                  # a blade is thin


def fist_spec():
    """Blade up: all four fingers round the grip, the thumb over the first one."""
    return {
        "fingers": (-0.36, 0.05, 0.93), "palm": (0.90, 0.0, 0.42),
        "place": ("knuckles", (-0.014, 0.004, -0.010)),
        "bend": {"Thumb": (58, 14, 0, 18, 26), "Index": (3, 52, 88, 46), "Middle": (0, 54, 92, 50), "Ring": (0, 56, 92, 50), "Pinky": (-3, 56, 90, 48)},
        "touch": {"ball": 0.5, "heel": 0.5, "knuckles": 0.9, "Index2": 0.8, "Index3": 0.8, "Middle2": 1.0, "Middle3": 1.0, "Ring2": 1.0, "Ring3": 1.0,
                  "Pinky2": 0.9, "Pinky3": 0.8, "Thumb3": 0.5},
        "at": [("Middle2", (None, 0.011, None), 0.8), ("Thumb3", (0.012, 0.040, 0.012), 0.35)],
        "mind": 0.06,
    }


def reverse_spec(y, pitch, outer):
    """Blade down: the index finger through the ring, whose middle is at `y`, the other three round the grip."""
    return {
        "fingers": (-0.36, -0.02, 0.93), "palm": (0.90, 0.0, 0.42),
        "place": ("knuckles", (-0.014, y - outer - 0.008 - 0.5 * pitch, -0.010)),
        "bend": {"Thumb": (52, 0, 0, 12, 16), "Index": (10, 47, 94, 28), "Middle": (1, 57, 82, 54), "Ring": (0, 58, 77, 46), "Pinky": (-3, 58, 60, 36)},
        "touch": {"heel": 0.4, "knuckles": 0.8, "Middle2": 1.0, "Middle3": 0.9, "Ring2": 1.0, "Ring3": 0.9, "Pinky2": 0.8, "Pinky3": 0.7, "Thumb3": 0.4},
        "at": [("Thumb3", (0.014, y + 0.006, 0.016), 0.35)],
        "mind": 0.06,
    }


# The turns from G to H (rows: H's x, y, z). The edge looks where the knuckles look.
TO_HOLD = {"fist": np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float), "reverse": np.array([[-1, 0, 0], [0, 0, -1], [0, -1, 0]], float)}

# The finger is the axle: it points out of the palm and a little ahead, so that the circle the knife draws stays clear of the
# forearm. The other fingers stand open behind it.
AXLE = dict(Thumb=(0, -16, 0, 0, 2), Index=(3, 62, 6, 4), Middle=(3, -10, 10, 6), Ring=(-3, -7, 14, 8), Pinky=(-10, -2, 18, 10))
# The open hand under a knife that goes over the backs of its fingers.
ROLL = dict(Thumb=(4, -10, 0, 0, 0), Index=(5, 8, 16, 8), Middle=(1, 10, 18, 8), Ring=(-3, 14, 20, 10), Pinky=(-8, 20, 24, 12))


class KnifeGrip(Grip):
    """`ring`: None or {y, z, hole (radius), half (its half thickness), play}, in H. `bare`: the knife without its ring."""

    def __init__(self, hand, spec, whole, bare, scale, ring=None):
        self.ring, self.bare = ring, bare
        super().__init__(hand, spec, [whole], scale)
        self.soft, self.firm, self.strict = self.give, self.give * 0.5, False
        self.through = np.zeros(len(hand.points), bool)
        if ring:
            for i in (1, 2, 3):
                self.through[self.owned[f"Index{i}"]] = True

    def distance(self, points):
        far = super().distance(points)
        if self.ring and len(points) == len(self.through):
            # In the hole the walls are asked by themselves (`_ring_rub`): the grid is too coarse for a thin ring.
            far = np.where(self.through, self.bare.at(points), far)
        return far

    def _ring_rub(self, bones):
        """How far (mm) the finger's skin goes past the wall of the hole, where it passes it."""
        r = self.ring
        skin = self.hand.skin(bones, np.nonzero(self.through)[0])
        off = np.hypot(skin[:, 1] - r["y"], skin[:, 2] - r["z"]) - r["hole"]
        return MM * np.maximum(0, off) * np.clip(1.5 - np.abs(skin[:, 0]) / r["half"], 0, 1)

    def _crossing(self, bones, finger):
        """Where a finger's bone goes through the middle plane of the knife; before the first joint and past the last it is drawn on straight."""
        j = [self.hand.joint(bones, finger + i) for i in "123T"]
        parts = list(zip(j, j[1:]))
        for p, q in parts:
            if (p[0] > 0) != (q[0] > 0):
                return p + (q - p) * p[0] / (p[0] - q[0])
        p, q = parts[-1] if abs(j[-1][0]) < abs(j[0][0]) else parts[0]
        return q if q[0] < 0 else p

    def _thumb_side(self, bones):
        """How far (mm) the thumb's last joint and tip are on the palm's side of the blade: round the other side it goes through it."""
        return np.array([self.hand.joint(bones, "Thumb" + i)[0] for i in "3T"]) * MM

    def _ring_axis(self, bones):
        """From the middle of the hole to the finger's bone where it crosses the ring's plane (mm)."""
        c = self._crossing(bones, "Index")
        return np.array([c[0], c[1] - self.ring["y"], c[2] - self.ring["z"]]) * MM

    def solve(self):
        """First as for a gun, where soft skin finds its way round the grip; then the metal gets hard."""
        self.give, self.strict = self.soft, False
        super().solve()
        self.give, self.strict = self.firm, True
        self.x, self.cost = self._descend(self.x, 60)
        return self.x

    def _behind(self, bones):
        """How far (mm) each finger falls short of going round the front of the grip."""
        return np.array([max(0, 7.0 - self._crossing(bones, f)[2] * MM) for f in (LONG[1:] if self.ring else LONG)])

    def deep(self, bones):
        """How deep (mm) the skin goes into the knife, without its two worst points."""
        return -np.sort(self.distance(self.hand.skin(bones))[self.skin])[2] * MM

    def residuals(self, x):
        bones = self.bones(x)
        far = self.distance(self.hand.skin(bones))[self.skin] * MM
        r = np.concatenate([super().residuals(x), 5.0 * self.strict * np.maximum(0, -far - 1.2), 1.5 * np.maximum(0, 9.0 - self._thumb_side(bones)), self._behind(bones)])
        if not self.ring:
            return r
        miss = self._ring_axis(bones)
        off = np.hypot(*miss[1:])
        miss[1:] *= max(0, off - self.ring["play"] * MM) / (off + 1e-9)          # anywhere the finger has room is as good
        return np.concatenate([r, 3.5 * miss, 3.0 * self._ring_rub(bones)])

    def faults(self):
        out = super().faults()
        bones = self.bones(self.x)
        if self.deep(bones) > MAX_DEEP_MM:
            out.append(f"{self.deep(bones):.1f} mm in the knife")
        if self._thumb_side(bones).min() < 5:
            out.append("Thumb on the wrong side of the blade")
        for f in LONG:
            if self._crossing(bones, f)[2] * MM < 3 and not (self.ring and f == "Index"):
                out.append(f"{f} closes behind the grip, not round its front")
        if self.ring:
            if np.sort(self._ring_rub(bones))[-3] > 1.5:
                out.append(f"Index {np.sort(self._ring_rub(bones))[-3]:.1f} mm in the ring's wall")
            if np.hypot(*self._ring_axis(bones)[1:]) > self.ring["play"] * MM + 2.5:
                out.append("Index not through the middle of the hole")
        return out


def angles(bend):
    keys = {f: ("across", "swing", "twist", "knuckle", "tip") if f == "Thumb" else ("spread", "knuckle", "middle", "tip") for f in FINGERS}
    flat = {f"{f}.{k}": v for f in FINGERS for k, v in zip(keys[f], bend[f])}
    return np.array([flat[n] for n in NAMES], float)


class Held:
    """A hand on the knife, in G: its place, its turn (3x3), its finger angles and what was measured."""

    def __init__(self, hand, turn, place, bones_turn, wrist, bend, faults, said):
        """turn, place: the knife (G) in the frame the hand was posed in."""
        self.hand, self.bend, self.faults, self.said = hand, bend, faults, said
        self.turn, self.wrist = turn.T @ bones_turn, turn.T @ (wrist - place)

    def bones(self):
        return self.hand.pose(self.wrist, self.turn, self.bend)


def closed(kind, hand, scale, triangles, ring, start=0.0):
    """The fist, or the reverse grip with the finger in the ring. ring: RING of the knife's file, millimetres. start: how much further up the
    grip the hand begins to look for its place, metres."""
    turn = TO_HOLD[kind]
    whole = triangles @ turn.T
    if kind == "fist":
        spec, inner, bare = fist_spec(), None, None
    else:
        centre = turn @ (np.array([0, ring["v"], ring["u"]]) / MM)
        pitch = np.linalg.norm(hand.joint_rest("Index", 1) - hand.joint_rest("Pinky", 1)) * hand.size / 3
        away = np.hypot(triangles[:, :, 1].mean(1) - ring["v"] / MM, triangles[:, :, 2].mean(1) - ring["u"] / MM)
        bare = triangles[away > ring["outer"] / 2 / MM - 0.0002] @ turn.T
        inner = {"y": centre[1], "z": centre[2], "hole": ring["hole"] / 2 / MM, "half": ring["thick"] / 2 / MM,
                 "play": max(0.0, ring["hole"] / 2 / MM - FINGER * scale)}
        spec = reverse_spec(centre[1], pitch, ring["outer"] / 2 / MM)
    where, (x, y, z) = spec["place"]
    spec["place"] = where, (x, y + start, z)
    mid = y
    box = (-0.075, mid - 0.085, -0.075), (0.075, mid + 0.085, 0.075)
    grip = KnifeGrip(hand, spec, Fine(whole, *box), Fine(bare, *box) if inner else None, scale, inner)
    grip.solve()
    bones = grip.bones(grip.x)
    return Held(hand, turn, np.zeros(3), grip.rotation(grip.x), bones[0][:3, 3], grip.angles(grip.x), grip.faults(),
                f"{grip.deep(bones):.1f} mm deep, cost {grip.cost:.0f}")


def axle(hand, scale, triangles, solid, ring, back):
    """The knife on the index finger, its blade towards the thumb's side; it turns about its own +X through the ring's middle.
    back: the finger comes from the other flat, as in the reverse grip."""
    bend = angles(AXLE)
    bones = hand.pose(np.zeros(3), np.eye(3), bend)
    a, b = hand.joint(bones, "Index2"), hand.joint(bones, "Index3")
    finger = unit(b - a)
    up = hand.palm[:, 1]
    up = unit(up - finger * up.dot(finger))
    x = -finger if back else finger
    turn = np.stack([x, np.cross(up, x), up], 1)
    centre = np.array([0, ring["v"], ring["u"]]) / MM
    skin = hand.skin(bones)
    owner = hand.weights.argmax(1)
    mine = np.isin(owner, [i for i, n in enumerate(hand.bones) if "Index" in n])
    best = None
    for along in np.arange(0.3, 1.25, 0.05):                        # where on the finger every other one stays clear and it has most room
        place = a + (b - a) * along - turn @ centre
        local = (skin - place) @ turn
        gaps = [np.inf, np.inf]
        for degrees in range(0, 360, 6):
            c, s = np.cos(np.radians(degrees)), np.sin(np.radians(degrees))
            y, z = local[:, 1] - centre[1], local[:, 2] - centre[2]
            at = np.stack([local[:, 0], c * y - s * z + centre[1], s * y + c * z + centre[2]], 1)
            far = solid.at(at)
            gaps = [min(gaps[0], np.sort(far[mine])[2]), min(gaps[1], far[~mine].min())]
        score = min(gaps[0], 0.001) * 10 + min(gaps[1], 0.005) * 3 - 0.004 * abs(along - 0.8)
        if best is None or score > best[0]:
            best = score, along, gaps, place
    _, along, (own, others), place = best
    faults = [f"the finger is {-own * MM:.1f} mm in the ring"] if own * MM < -MAX_DEEP_MM else []
    faults += [f"another finger is {-others * MM:.1f} mm in the way of the turn"] if others < 0.001 else []
    return Held(hand, turn, place, np.eye(3), np.zeros(3), bend, faults,
                f"at {along:.2f} of the middle joint, room for the finger {own * MM:.1f} mm, for the others {others * MM:.1f} mm through a whole turn")


def roll(hand, scale, triangles, solid):
    """The knife across the backs of the open fingers, halfway through the roll: raised until it touches."""
    bend = angles(ROLL)
    bones = hand.pose(np.zeros(3), np.eye(3), bend)
    mids = [(hand.joint(bones, f"{f}1") + hand.joint(bones, f"{f}2")) / 2 for f in LONG]
    way = unit(mids[0] - mids[3])                                   # the blade points past the index finger
    fingers = unit(np.mean([hand.joint(bones, f"{f}2") - hand.joint(bones, f"{f}1") for f in LONG], 0))
    out = unit(np.cross(fingers, way))
    out = out if out @ hand.palm[:, 2] < 0 else -out                # towards the backs
    turn = np.stack([out, np.cross(way, out), way], 1)
    place = np.mean(mids, 0) + turn @ np.array([0, 0, -0.004])
    skin = hand.skin(bones)
    low, high = 0.0, 0.08
    for _ in range(20):
        middle = (low + high) / 2
        deep = np.sort(solid.at((skin - place - out * middle) @ turn))[2]
        low, high = (low, middle) if deep > -0.0006 else (middle, high)
    return Held(hand, turn, place + out * high, np.eye(3), np.zeros(3), bend, [], "resting on the backs of the fingers")
