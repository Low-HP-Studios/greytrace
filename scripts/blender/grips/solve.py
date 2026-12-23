"""Closes a hand on a gun: from a pose described by a person to one whose skin lies on the surface.

Least squares over the wrist's place and turn and all finger angles. What is asked for (see
specs.py) is weighed against what a hand can do; nothing here runs in the game.
"""

import numpy as np

from .hand import FINGERS, HIGH, LONG, LOW, NAMES, turn, unit

# Radii of the fingers at their joints (metres on the male hand), to keep them from passing through each other.
RADII = np.array([0.0092, 0.0085, 0.0078, 0.0066])
MM = 1000.0


def rotation_of(d, n, hand):
    """The hand bone's turn whose fingers point along `d` and whose palm faces `n`."""
    d = unit(np.asarray(d, float))
    n = np.asarray(n, float)
    n = unit(n - d * n.dot(d))
    across = np.cross(n, d) * hand.sign
    return np.stack([d, across, n], 1) @ hand.palm.T


class Grip:
    def __init__(self, hand, spec, solids, scale):
        """`solids`: what the hand must not enter. `scale`: this hand's size against the male one."""
        self.hand, self.spec, self.solids, self.scale = hand, spec, solids, scale
        self.start = rotation_of(spec["fingers"], spec["palm"], hand)
        like = {**{f"{f}.{j}": v for f in FINGERS for j, v in self._row(f, spec["bend"][f]).items()}}
        self.like = np.array([like[n] for n in NAMES], float)
        # Fingers part sideways far less willingly than they bend.
        self.stiff = np.array([5.0 if n.endswith("spread") else 2.0 if n == "Thumb.twist" else 1.0 for n in NAMES])
        self.skin = np.nonzero(hand.skin_only)[0]
        # Soft skin: the palm gives more than a fingertip.
        give = np.full(len(hand.points), 0.0012)
        for name in ("heel", "ball", "knuckles", "web"):
            give[hand.pads[name]] = 0.003
        self.give = give[self.skin]
        self.pads = {k: v for k, v in hand.pads.items() if len(v)}
        # How far the fingers may close, and how firmly they keep to the description: see `solve`.
        self.closing, self.keep = 1.0, 1.0
        bones = hand.pose(np.zeros(3), self.start, self.like)
        name, place = spec["place"]
        self.wrist = np.asarray(place, float) - self.point(bones, name)

    @staticmethod
    def _row(finger, values):
        keys = ("across", "swing", "twist", "knuckle", "tip") if finger == "Thumb" else ("spread", "knuckle", "middle", "tip")
        return dict(zip(keys, values))

    def point(self, bones, name):
        """A joint, a fingertip or the middle of a pad, by name."""
        if name in self.pads:
            return self.hand.skin(bones, self.pads[name]).mean(0)
        return self.hand.joint(bones, name)

    def bones(self, x):
        r = self.start
        for axis, a in zip(np.eye(3), x[3:6]):
            r = turn(axis, a * 1.0) @ r
        return self.hand.pose(self.wrist + x[:3] / MM, r, x[6:])

    def distance(self, points):
        return np.min([s.at(points) for s in self.solids], 0)

    def residuals(self, x):
        hand, spec = self.hand, self.spec
        bones = self.bones(x)
        skin = hand.skin(bones)
        far = self.distance(skin) * MM
        out = [2.5 * np.maximum(0, -far[self.skin] - self.give * MM)]
        # The skin that holds lies on the surface: its nearest few points touch.
        for name, weight in spec["touch"].items():
            if name[:-1] in LONG:
                weight *= self.closing
            near = np.sort(far[self.pads[name]])[:5]
            out.append([weight * max(0, near.mean() + 0.4)])
        for name, place, weight in spec.get("at", ()):
            place = np.array([np.nan if v is None else v for v in place], float)
            miss = (self.point(bones, name) - place) * MM
            out.append(weight * np.where(np.isnan(miss), 0, miss))
        angles = x[6:]
        out.append(3.0 * np.maximum(0, LOW - angles))
        out.append(3.0 * np.maximum(0, angles - HIGH))
        mind = spec.get("mind", 0.05) * self.keep
        out.append(mind * self.stiff * (angles - self.like))
        out.append(spec.get("mind_turn", 0.35) * x[3:6])
        out.append(spec.get("mind_place", 0.12) * x[:3])
        # The last joint of a finger bends with the one before it.
        for f in LONG:
            i = NAMES.index(f"{f}.middle")
            if f not in spec.get("tips_free", ()):
                out.append([0.10 * (angles[i + 1] - 0.62 * angles[i])])
        out.append(self._crowding(bones))
        return np.concatenate([np.atleast_1d(np.asarray(o, float)) for o in out])

    def _crowding(self, bones):
        lines = []
        for f in LONG:
            j = np.array([self.hand.joint(bones, f + i) for i in "123T"])
            lines.append(np.concatenate([j, (j[:-1] + j[1:]) / 2]))
        r = np.concatenate([RADII, (RADII[:-1] + RADII[1:]) / 2]) * self.scale
        out = []
        for a, b in zip(lines, lines[1:]):
            gap = np.linalg.norm(a[:, None] - b[None], axis=2) - (r[:, None] + r[None]) * 0.93
            out.append(np.minimum(0, gap).ravel() * MM * 0.8)
        return np.concatenate(out)

    def solve(self):
        """The palm settles first with the fingers held open round the grip, then they close.

        A thumb has two ways round a grip, and one of them goes through it: several are tried.
        """
        found = []
        for across, swing, twist in self.spec.get("thumb_tries", ((0, 0, 0), (18, -15, 15), (18, 10, -15), (-15, 15, 0))):
            self.x = np.concatenate([np.zeros(6), self.like])
            self.x[6:9] += (across, swing, twist)
            for self.closing, self.keep, rounds in ((0.0, 12.0, 14), (0.3, 3.0, 14), (1.0, 1.0, 25)):
                self._descend(rounds)
            found.append((self.cost, self.x))
        self.tried = [round(float(c)) for c, _ in found]
        self.cost, self.x = min(found, key=lambda f: f[0])
        self._descend(60)
        return self.x

    def _descend(self, rounds):
        x = self.x
        step = np.concatenate([np.full(3, 0.3), np.full(3, 0.3), np.full(len(NAMES), 0.5)])
        r = self.residuals(x)
        cost, damp = r @ r, 1.0
        for _ in range(rounds):
            j = np.stack([(self.residuals(x + step * e) - self.residuals(x - step * e)) / (2 * s)
                          for e, s in zip(np.eye(len(x)), step)], 1)
            a, g = j.T @ j, j.T @ r
            better = False
            for _ in range(8):
                move = np.linalg.solve(a + damp * np.diag(np.diag(a) + 1e-3), -g)
                move *= min(1, 5 / np.abs(move).max())
                r2 = self.residuals(x + move)
                if r2 @ r2 < cost:
                    better = cost - r2 @ r2 > 1e-4 * cost
                    x, r, cost, damp = x + move, r2, r2 @ r2, max(damp * 0.4, 1e-4)
                    break
                damp *= 3
            if not better:
                break
        self.x, self.cost = x, cost

    def report(self):
        bones = self.bones(self.x)
        far = self.distance(self.hand.skin(bones)) * MM
        pads = {k: round(float(np.sort(far[v])[:5].mean()), 1) for k, v in self.pads.items()}
        deep = np.sort(far[self.skin])[:3].round(1).tolist()
        return {"cost": round(float(self.cost), 1), "tried": self.tried, "deepest_mm": deep, "deepest_at": [self.hand.bones[min(int(self.hand.weights[self.skin[i]].argmax()), 15)][len(self.hand.side) + 4:] for i in np.argsort(far[self.skin])[:3]], "pads_mm": pads,
                "moved_mm": self.x[:3].round(1).tolist(), "turned": self.x[3:6].round(1).tolist(),
                "angles": {n: round(float(v)) for n, v in zip(NAMES, self.x[6:])}}
