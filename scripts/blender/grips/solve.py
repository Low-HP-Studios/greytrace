"""Closes a hand on a gun: from a pose described by a person to one whose skin lies on the surface.

Least squares over the wrist's place and turn and all finger angles, from several starts. What is
asked for (see specs.py) is weighed against what a hand can do, and `faults` says what is wrong
with the result in plain words: a hold with a fault is not written. Nothing here runs in the game.
"""

import numpy as np

from .hand import FINGERS, HIGH, LONG, LOW, NAMES, turn, unit

# Radii of the fingers at their joints (metres on the male hand), to keep them from passing through each other.
RADII = np.array([0.0092, 0.0085, 0.0078, 0.0066])
MM = 1000.0
INDEX = [NAMES.index(f"Index.{j}") for j in ("spread", "knuckle", "middle", "tip")]
INDEX_SKIN = ("Index1", "Index2", "Index3")
AXES = "xyz"
STARTS = 14

# What makes a hold fail (see `faults`).
MAX_INSIDE_MM = 5.0
MAX_OFF_MM = 5.0
MAX_TRIGGER_MM = 4.0
MAX_TRIGGER_TURN = 60.0
MAX_THUMB_FOLD = 75.0
MAX_COST = 700.0


def rotation_of(d, n, hand):
    """The hand bone's turn whose fingers point along `d` and whose palm faces `n`."""
    d = unit(np.asarray(d, float))
    n = np.asarray(n, float)
    n = unit(n - d * n.dot(d))
    across = np.cross(n, d) * hand.sign
    return np.stack([d, across, n], 1) @ hand.palm.T


class Grip:
    def __init__(self, hand, spec, solids, scale, blade=None):
        """
        `solids`: what the hand must not enter. `scale`: this hand's size in the game against the male one as made.
        `blade`: the middle of the trigger's front; the index finger then has a second pose, on it, and the hand
        settles where both are good.
        """
        self.hand, self.spec, self.solids, self.scale, self.blade = hand, spec, solids, scale, blade
        self.start = rotation_of(spec["fingers"], spec["palm"], hand)
        like = {f"{f}.{j}": v for f in FINGERS for j, v in self._row(f, spec["bend"][f]).items()}
        self.like = np.array([like[n] for n in NAMES] + (list(spec["pull"]) if blade is not None else []), float)
        # Fingers part sideways far less willingly than they bend.
        stiff = [5.0 if n.endswith("spread") else 2.0 if n == "Thumb.twist" else 1.0 for n in NAMES]
        self.stiff = np.array(stiff + ([2.0, 0.3, 0.3, 0.6] if blade is not None else []))
        index = INDEX if blade is not None else []
        self.low, self.high = np.concatenate([LOW, LOW[index]]), np.concatenate([HIGH, HIGH[index]])
        self.skin = np.nonzero(hand.skin_only)[0]
        # Soft skin: the palm gives more than a fingertip.
        give = np.full(len(hand.points), 0.0012)
        for name in ("heel", "ball", "knuckles", "web"):
            give[hand.pads[name]] = 0.003
        self.give = give[self.skin]
        self.pads = {k: v for k, v in hand.pads.items() if len(v)}
        owner = hand.weights.argmax(1)
        self.owned = {b[len(hand.side) + 4:]: np.nonzero(owner == i)[0] for i, b in enumerate(hand.bones) if i}
        self.pulling = np.concatenate([self.owned[n] for n in INDEX_SKIN])
        # How far the fingers may close, and how firmly they keep to the description: see `solve`.
        self.closing, self.keep = 1.0, 1.0
        bones = hand.pose(np.zeros(3), self.start, self.like[:len(NAMES)])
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

    def rotation(self, x):
        r = self.start
        for axis, a in zip(np.eye(3), x[3:6]):
            r = turn(axis, a * 1.0) @ r
        return r

    def angles(self, x, pulled=False):
        """The finger angles; `pulled`: with the index finger on the trigger."""
        a = x[6:6 + len(NAMES)]
        if pulled and self.blade is not None:
            a = a.copy()
            a[INDEX] = x[-4:]
        return a

    def bones(self, x, pulled=False):
        return self.hand.pose(self.wrist + x[:3] / MM, self.rotation(x), self.angles(x, pulled))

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
        for name, axis, low, high, weight in spec.get("stay", ()):
            out.append([weight * self._strayed(skin, name, axis, low, high)])
        for pad, way, weight in spec.get("face", ()):
            out.append(weight * 10 * (hand.facing(bones, pad) - unit(np.asarray(way, float))))
        angles = x[6:]
        out.append(3.0 * np.maximum(0, self.low - angles))
        out.append(3.0 * np.maximum(0, angles - self.high))
        out.append([1.5 * max(0, angles[3] + angles[4] - 60)])  # a thumb folded in on itself
        mind = spec.get("mind", 0.05) * self.keep
        out.append(mind * self.stiff * (angles - self.like))
        out.append(spec.get("mind_turn", 0.35) * x[3:6])
        out.append(spec.get("mind_place", 0.12) * x[:3])
        # The last joint of a finger bends with the one before it.
        for f in LONG:
            i = NAMES.index(f"{f}.middle")
            out.append([0.10 * (angles[i + 1] - 0.62 * angles[i])])
        out.append(self._crowding(bones))
        if self.blade is not None:
            out.extend(self._pull(x))
        return np.concatenate([np.atleast_1d(np.asarray(o, float)) for o in out])

    def _strayed(self, skin, name, axis, low, high):
        """How far (mm) the skin of a finger bone goes past where it has to stay."""
        p = skin[self.owned[name], AXES.index(axis)]
        return MM * max(0, (low - p.min()) if low is not None else 0, (p.max() - high) if high is not None else 0)

    def _pull(self, x):
        """The index finger's pad on the trigger's front, looking back at the shooter."""
        bones = self.bones(x, True)
        far = self.distance(self.hand.skin(bones, self.pulling)) * MM
        return (2.0 * np.maximum(0, -far - 1.2), np.array([0.9, 0.9, 1.1]) * self._off_blade(bones),
                8 * (self.hand.facing(bones, "Index3") - np.array([0, 0, -1.0])))

    def _off_blade(self, bones):
        """From the blade to the pad (mm). Anywhere on its lower half is as good."""
        x, y, z = (self.point(bones, "Index3") - self.blade) * MM
        return np.array([x, max(0, y - 3) + min(0, y + 9), z])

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

        A hand has more than one way round a gun, and some go through it. So it starts from the
        description, from other thumbs, and from descriptions shaken a little (always the same way);
        the best three are finished, and one without a fault wins over a cheaper one with.
        """
        shake = np.random.RandomState(7)
        thumbs = ((0, 0, 0), (18, -15, 15), (18, 10, -15), (-15, 15, 0))
        pulls = ((0, 0, 0, 0), (4, -14, 18, 16), (-4, 14, -10, 18), (2, -20, 40, 10))
        found = []
        for start in range(STARTS):
            x = np.concatenate([np.zeros(6), self.like])
            if start < len(thumbs):
                x[6:9] += thumbs[start]
            else:
                x[:3] += shake.normal(0, 4, 3)
                x[3:6] += shake.normal(0, 6, 3)
                x[6:11] += shake.normal(0, 12, 5)
                x[11:] += shake.normal(0, 8, len(x) - 11)
                x[6:] = np.clip(x[6:], self.low, self.high)
            if self.blade is not None:
                x[-4:] += pulls[start % len(pulls)]
            for self.closing, self.keep, rounds in ((0.0, 12.0, 9), (0.3, 3.0, 9), (1.0, 1.0, 14)):
                x, cost = self._descend(x, rounds, rough=True)
            found.append((cost, start, x))
        found.sort(key=lambda f: f[0])
        self.tried = [round(float(c)) for c, _, _ in found]
        ends = []
        for _, _, x in found[:3]:
            self.x, self.cost = self._descend(x, 60)
            ends.append((len(self.faults()), self.cost, self.x))
        _, self.cost, self.x = min(ends, key=lambda e: e[:2])
        return self.x

    def _descend(self, x, rounds, rough=False):
        step = np.concatenate([np.full(6, 0.3), np.full(len(self.like), 0.5)])
        r = self.residuals(x)
        cost, damp = r @ r, 1.0
        for _ in range(rounds):
            if rough:
                j = np.stack([(self.residuals(x + step * e) - r) / s for e, s in zip(np.eye(len(x)), step)], 1)
            else:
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
        return x, cost

    def faults(self):
        """What is wrong with the hold, in words; empty for one worth looking at. An eye has the last word."""
        out = []
        bones = self.bones(self.x)
        skin = self.hand.skin(bones)
        far = self.distance(skin) * MM
        order = self.skin[np.argsort(far[self.skin])]
        if far[order[2]] < -MAX_INSIDE_MM:
            name = self.hand.bones[min(int(self.hand.weights[order[0]].argmax()), 15)][len(self.hand.side) + 4:] or "palm"
            out.append(f"{name} {-far[order[2]]:.1f} mm inside")
        for name, weight in self.spec["touch"].items():
            off = np.sort(far[self.pads[name]])[:5].mean()
            if weight >= 0.8 and off > MAX_OFF_MM:
                out.append(f"{name} {off:.1f} mm off")
        for name, axis, low, high, _ in self.spec.get("stay", ()):
            past = self._strayed(skin, name, axis, low, high)
            if past > 2:
                out.append(f"{name} {past:.1f} mm past its {axis} limit")
        angles = self.x[6:]
        if angles[3] + angles[4] > MAX_THUMB_FOLD:
            out.append(f"thumb folded {angles[3] + angles[4]:.0f} degrees")
        for i in np.nonzero((angles < self.low - 3) | (angles > self.high + 3))[0]:
            out.append(f"{(NAMES + ['pull'] * 4)[i]} at {angles[i]:.0f} degrees")
        crowd = -self._crowding(bones).min() / 0.8
        if crowd > 4:
            out.append(f"fingers {crowd:.1f} mm in each other")
        if self.blade is not None:
            miss, turned = self.pull_miss()
            if miss > MAX_TRIGGER_MM:
                out.append(f"trigger pad {miss:.1f} mm off")
            if turned > MAX_TRIGGER_TURN:
                out.append(f"trigger pad turned {turned:.0f} degrees")
        if self.cost > MAX_COST:
            out.append(f"cost {self.cost:.0f}")
        return out

    def pull_miss(self):
        """The trigger pad: how far from the blade's front (mm), and how far from facing it squarely (degrees)."""
        bones = self.bones(self.x, True)
        return np.linalg.norm(self._off_blade(bones)), np.degrees(np.arccos(np.clip(-self.hand.facing(bones, "Index3")[2], -1, 1)))

    def report(self):
        bones = self.bones(self.x)
        far = self.distance(self.hand.skin(bones)) * MM
        out = {"cost": round(float(self.cost), 1), "tried": self.tried, "deepest_mm": np.sort(far[self.skin])[:3].round(1).tolist(),
               "pads_mm": {k: round(float(np.sort(far[v])[:5].mean()), 1) for k, v in self.pads.items()},
               "moved_mm": self.x[:3].round(1).tolist(), "turned": self.x[3:6].round(1).tolist(),
               "angles": {n: round(float(v)) for n, v in zip(NAMES, self.x[6:])}}
        if self.blade is not None:
            bones = self.bones(self.x, True)
            out["trigger"] = {"miss_mm": self._off_blade(bones).round(1).tolist(),
                              "turned": round(float(self.pull_miss()[1])), "angles": self.x[-4:].round().tolist()}
        return out
