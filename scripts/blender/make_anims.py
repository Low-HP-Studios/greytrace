"""Build Greytrace's procedural animation set for one character body and export it as a GLB.

Every pose and curve is authored here from numbers (general knowledge of human gait and
weapon handling). No animation file or pack is read, sampled or referenced. Keep it so:
the Fab animation packs' licence forbids use with AI.

The bodies have different bone rolls and proportions, so clips are described
rig-independently (hips offset and lean, chest and head aim, ankle and wrist targets,
knee and elbow poles, a rifle frame that both hands derive from, finger curls) and solved
per body: an analytic two-bone IK and anatomical frames built from the rest joint
positions give world-space rotations, which are written as local quaternion keys on the
gt_rig deform bones (every frame, 30 fps). No constraints are left behind; the opened
.blend is never saved.

Usage (terminal):
    blender --background --python make_anims.py -- --blend D:/.../gt_m_body.blend
        [--out D:/claude/greytrace-assets/export/anims] [--tag noedge] [--sex m]
        [--clips rifleIdle,rifleWalk] [--preview DIR] [--views fr,side,fp] [--no-export]

Output: <out>/gt_<m|f>_anims_<tag>.glb (armature only, one glTF animation per clip) and
a .report.json next to it (clip list with natural speeds and footstep times, RightHand
weapon-attachment convention).
"""

import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gt_blender import log, script_args, skinned_meshes  # noqa: E402

TAG = "make_anims"
FPS = 30
DEFAULT_OUT = "D:/claude/greytrace-assets/export/anims"
KNOWN_BODIES = {
    "gt_m_body": ("m", "noedge"),
    "gt_f_body_swat": ("f", "swat"),
}

# Character space: faces -Y, left is +X, up is +Z.
FWD = Vector((0.0, -1.0, 0.0))
BACK = Vector((0.0, 1.0, 0.0))
LEFT = Vector((1.0, 0.0, 0.0))
RIGHT = Vector((-1.0, 0.0, 0.0))
UP = Vector((0.0, 0.0, 1.0))
DOWN = Vector((0.0, 0.0, -1.0))

# Rifle convention, shared by every rifle clip (metres, in the rifle frame B/U/R):
# the grip centre G sits in the right palm; the left palm sits under the handguard.
GRIP_RAKE = math.radians(15.0)     # grip leans back from perpendicular to the barrel
GRIP_ALONG_FINGERS = 0.085         # wrist -> grip centre along the hand's finger direction
GRIP_OFF_PALM = 0.028              # ... and out of the palm
HANDGUARD_FWD = 0.25               # grip centre -> left palm contact, along the barrel
HANDGUARD_UP = 0.045               # ... and up (underside of the handguard)
# Left palm under the handguard: facing up, turned this far towards the weapon's right (-:
# its left, so the fingers wrap up the right side), fingers across and this far forward.
# With the elbow low and out, the rising forearm then meets a nearly straight wrist.
HANDGUARD_PALM_ROLL = -15.0
HANDGUARD_FINGERS_FWD = 38.0
STOCK_LEN = 0.27                   # grip centre -> butt plate, back along the barrel
# Rifle clips only (not the pistol clips): the right hand turns on the grip from the base
# grip above, about the grip centre. First it rises in its palm plane (metacarpals up
# towards the bore: a real hand holds a pistol grip diagonally across the palm, from the
# heel of the hand to the base of the index finger), then it rolls round the grip's axis
# (+: the knuckles come round the front of the grip, the forearm comes in from the side).
# The game applies the same turn to the shouldered guns (weaponAttach in characters.ts is
# the base grip; GRIP_TURN in stances.ts this one).
# 0 / 0 (2026-12-12): turned 35 / 25 the grip came out of the back of the clip's hand
# (the fingers stay curled for the base grip), so the gun looked held outside the hand.
# The rifle clips hold the base grip again, as the pistol clips do; the elbow and left-palm
# changes that came with the turn stay.
RIFLE_GRIP_RISE = 0.0
RIFLE_GRIP_ROLL = 0.0

# Finger curls: (index, other fingers, thumb opposition, thumb flexion) in degrees. The
# finger numbers are the knuckle flexion; the two joints after it bend 1.15x and 0.7x that
# (72 -> 72 + 83 + 50 degrees: fingers closed round the grip).
GRIP_CURL = Vector((4, 72, 40, 26))        # right hand: firm pistol grip, index straight
TRIGGER_FINGER_UP = 18.0           # ... and swung up this much, to lie along the frame above the trigger
HANDGUARD_CURL = Vector((54, 58, 24, 14))  # left hand: wrapped round the handguard

# Pistol convention, for the pistol clips only (metres, in the same B/U/R frame, which
# here is the pistol's: G is the grip centre, B the bore, U up). The right hand holds the
# grip exactly as it holds the rifle grip (GRIP_* above), so the game's RightHand attach
# frame (right_hand_convention) is the same for every gun. The left palm presses on the
# left side of the grip and over the right fingers, canted forward and down, fingers
# wrapped round the front of the right hand, support thumb forward along the frame.
PISTOL_SUPPORT_SIDE = 0.034        # grip centre -> left palm contact, towards the weapon's left
PISTOL_SUPPORT_FWD = 0.012         # ... along the bore
PISTOL_SUPPORT_DOWN = 0.030        # ... and down
PISTOL_SUPPORT_CANT = 32.0         # left fingers point this many degrees below the bore
PISTOL_SUPPORT_CURL = Vector((44, 50, 6, 4))  # left hand: over the right fingers, thumb straight
PISTOL_SIGHT_UP = 0.080            # grip centre -> sight line, along weapon up
PISTOL_EYE_RIGHT = 0.032           # head centre -> right (dominant) eye

FINGERS = ("Index", "Middle", "Ring", "Pinky")
REQUIRED_BONES = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"] + [
    side + part for side in ("Left", "Right")
    for part in ["Shoulder", "Arm", "ForeArm", "Hand", "UpLeg", "Leg", "Foot", "ToeBase"]
    + [f"Hand{f}{i}" for f in ("Thumb",) + FINGERS for i in (1, 2, 3)]
]


# ----------------------------------------------------------------------------- math

def V(*a):
    return Vector(a)


def rot(axis, deg):
    return Matrix.Rotation(math.radians(deg), 3, axis)


def eul(pyr):
    """(pitch, yaw, roll) degrees -> world rotation. Pitch + leans forward, yaw + turns
    left, roll + leans to the character's left."""
    return rot("Z", pyr[1]) @ rot("X", pyr[0]) @ rot("Y", pyr[2])


def frame(direction, hinge):
    y = direction.normalized()
    x = (hinge - y * hinge.dot(y)).normalized()
    z = x.cross(y)
    return Matrix((x, y, z)).transposed()


def slerp_m(a, b, t):
    return a.to_quaternion().slerp(b.to_quaternion(), t).to_matrix()


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3.0 - 2.0 * t)


def pcurve(u, keys):
    """Periodic curve over u in [0, 1): smoothstep between (t, value) keys."""
    u %= 1.0
    n = len(keys)
    for i in range(n):
        t0, v0 = keys[i]
        t1, v1 = keys[(i + 1) % n]
        if i == n - 1:
            t1 += 1.0
        uu = u if u >= t0 else u + 1.0
        if t0 <= uu <= t1:
            return v0 + (v1 - v0) * smooth((uu - t0) / (t1 - t0))
    return keys[0][1]


def mix(a, b, t):
    out = {}
    for k, va in a.items():
        vb = b[k]
        out[k] = va + (vb - va) * t
    return out


def spline(keys, t):
    """Smooth path through [(time, pose)] keys: cubic Hermite, finite-difference tangents,
    flat at both ends. Works on every numeric field of the pose dicts."""
    if t <= keys[0][0]:
        return dict(keys[0][1])
    if t >= keys[-1][0]:
        return dict(keys[-1][1])
    i = max(j for j in range(len(keys) - 1) if keys[j][0] <= t)
    t0, p0 = keys[i]
    t1, p1 = keys[i + 1]
    s = (t - t0) / (t1 - t0)
    h00 = 2 * s ** 3 - 3 * s ** 2 + 1
    h10 = s ** 3 - 2 * s ** 2 + s
    h01 = -2 * s ** 3 + 3 * s ** 2
    h11 = s ** 3 - s ** 2
    out = {}
    for k in p0:
        def tangent(j):
            if j == 0 or j == len(keys) - 1:
                return keys[j][1][k] * 0.0
            return (keys[j + 1][1][k] - keys[j - 1][1][k]) * (1.0 / (keys[j + 1][0] - keys[j - 1][0]))
        m0 = tangent(i) * (t1 - t0)
        m1 = tangent(i + 1) * (t1 - t0)
        out[k] = p0[k] * h00 + m0 * h10 + p1[k] * h01 + m1 * h11
    return out


def two_bone(root, target, l1, l2, pole):
    """Returns (mid joint, clamped end, hinge axis, reach shortfall in metres)."""
    to = target - root
    d = to.length
    hi = (l1 + l2) * 0.997
    lo = abs(l1 - l2) + 0.02
    gap = max(0.0, d - hi)
    dc = max(lo, min(hi, d))
    a = to / d if d > 1e-6 else DOWN.copy()
    pp = pole - a * pole.dot(a)
    if pp.length < 1e-5:
        pp = a.orthogonal()
    pp.normalize()
    cos_a = max(-1.0, min(1.0, (l1 * l1 + dc * dc - l2 * l2) / (2 * l1 * dc)))
    mid = root + a * (l1 * cos_a) + pp * (l1 * math.sqrt(max(0.0, 1 - cos_a * cos_a)))
    return mid, root + a * dc, pp.cross(a).normalized(), gap


# ----------------------------------------------------------------------------- body

class Body:
    """Rest-pose measurements of one gt_rig; everything the solver needs."""

    def __init__(self, arm):
        bones = arm.data.bones
        missing = [n for n in REQUIRED_BONES if n not in bones]
        if missing:
            raise RuntimeError(f"gt_rig is missing bones: {missing}")
        self.order = []

        def walk(b):
            self.order.append(b.name)
            for c in b.children:
                walk(c)
        for b in bones:
            if not b.parent:
                walk(b)
        self.parent = {b.name: (b.parent.name if b.parent else None) for b in bones}
        self.rest = {b.name: b.matrix_local.to_3x3() for b in bones}
        self.head = {b.name: b.head_local.copy() for b in bones}
        h = self.head
        self.hip_h = h["Hips"].z
        self.c_rest = (h["LeftArm"] + h["RightArm"]) * 0.5
        self.leg, self.arm, self.hand, self.foot = {}, {}, {}, {}
        for side, sg in (("Left", 1.0), ("Right", -1.0)):
            self.leg[side] = self._chain(h[side + "UpLeg"], h[side + "Leg"], h[side + "Foot"], FWD)
            self.arm[side] = self._chain(h[side + "Arm"], h[side + "ForeArm"], h[side + "Hand"],
                                         BACK + DOWN * 0.3)
            ankle, ball = h[side + "Foot"], h[side + "ToeBase"]
            self.foot[side] = {
                "heel": V(0.0, 0.05, -ankle.z),
                "ball": V(ball.x - ankle.x, ball.y - ankle.y, -ankle.z),
            }
            wrist = h[side + "Hand"]
            d = (h[side + "HandMiddle1"] - wrist).normalized()
            lat = h[side + "HandIndex1"] - h[side + "HandPinky1"]
            lat = (lat - d * lat.dot(d)).normalized()
            n = d.cross(lat) * sg
            hd = {"d": d, "l": lat, "n": n, "frame": self.hand_frame(sg, d, n), "fing": {}}
            for f in FINGERS:
                segs = [h[f"{side}Hand{f}{i}"] for i in (1, 2, 3)]
                d1 = (segs[1] - segs[0]).normalized()
                dirs = [d1, (segs[2] - segs[1]).normalized()]
                dirs.append(dirs[1])
                hd["fing"][f] = {
                    "axis": d1.cross(n).normalized(),
                    "rest_curl": [math.degrees(math.asin(max(-1, min(1, x.dot(n))))) for x in dirs],
                }
            t1 = (h[side + "HandThumb2"] - h[side + "HandThumb1"]).normalized()
            hd["thumb_opp"] = lat.cross(n).normalized()
            hd["thumb_flex"] = t1.cross((n * 0.5 - lat * 0.5 + d * 0.3).normalized()).normalized()
            self.hand[side] = hd
        self.leg_len = self.leg["Left"]["l1"] + self.leg["Left"]["l2"]
        self.arm_len = self.arm["Left"]["l1"] + self.arm["Left"]["l2"]
        self.ls = self.leg_len / 0.89       # leg scale (strides, hip travel)
        self.us = self.arm_len / 0.525      # upper-body scale (hand targets off the chest)
        self.hip_x = abs(h["LeftUpLeg"].x)
        # How far the back of the body sits behind the Hips joint (for lying on the ground).
        self.back_depth = 0.13
        ys = [(o.matrix_world @ v.co) for o in skinned_meshes(arm) if not o.name.endswith("_LOD1")
              for v in o.data.vertices]
        ys = [c.y - h["Hips"].y for c in ys if abs(c.x) < 0.2 and self.hip_h - 0.1 < c.z < self.c_rest.z]
        if ys:
            self.back_depth = max(ys)

    @staticmethod
    def _chain(a, b, c, nominal_pole):
        u, f = b - a, c - b
        axis = (c - a).normalized()
        off = u - axis * u.dot(axis)
        bend = math.degrees(u.angle(f))
        pp = off.normalized() if bend > 5.0 else (nominal_pole - axis * nominal_pole.dot(axis)).normalized()
        hinge = pp.cross(axis).normalized()
        return {"l1": u.length, "l2": f.length, "f1": frame(u, hinge), "f2": frame(f, hinge),
                "fdir": f.normalized()}

    @staticmethod
    def hand_frame(sg, d, n):
        d = d.normalized()
        n = (n - d * n.dot(d)).normalized()
        lat = n.cross(d) * sg
        return Matrix((d, lat, n)).transposed()

    def right_hand_convention(self):
        """Weapon frame in RightHand bone-local axes: the base grip, which the pistol clips
        hold; the rifle clips hold it turned by rifle_grip_turn (RIFLE_GRIP_RISE/ROLL)."""
        hd = self.hand["Right"]
        d, lat, n = hd["d"], hd["l"], hd["n"]
        inv = self.rest["RightHand"].transposed()
        barrel = d * math.cos(GRIP_RAKE) + lat * math.sin(GRIP_RAKE)
        up = lat * math.cos(GRIP_RAKE) - d * math.sin(GRIP_RAKE)
        grip = d * GRIP_ALONG_FINGERS + n * GRIP_OFF_PALM

        def r(v):
            return [round(x, 4) for x in (inv @ v)]
        return {
            "barrel_dir": r(barrel), "weapon_up": r(up), "grip_down": r(-lat),
            "weapon_right": r(barrel.cross(up)), "grip_centre_m": r(grip),
            "left_palm_from_grip_m": {"along_barrel": HANDGUARD_FWD, "weapon_up": HANDGUARD_UP},
        }


# ----------------------------------------------------------------------------- poses

def rifle_pose(g, b, u, follow=1.0):
    return {"rifle_G": g, "rifle_B": b.normalized(), "rifle_U": u.normalized(), "follow": follow}


def base_pose(body):
    """Standing, feet under the hips, arms hanging; rifle fields at low-ready but released."""
    us = body.us
    p = {
        "hips": V(0, 0, 0), "hips_rot": V(0, 0, 0), "chest_rot": V(0, 0, 0), "head_rot": V(0, 0, 0),
        "stance_w": 1.0,
        "foot_L": V(0, 0, 0), "foot_R": V(0, 0, 0),
        "frot_L": V(0, 6, 0), "frot_R": V(0, -6, 0),
        "knee_L": V(0.15, -1, 0), "knee_R": V(-0.15, -1, 0),
        "rh_w": 0.0, "lh_w": 0.0, "shrug": 0.0,
        "elbow_L": V(0.55, 0.35, -0.75), "elbow_R": V(-0.6, 0.35, -0.7),
        "curl_L": V(20, 28, 10, 10), "curl_R": V(20, 28, 10, 10), "idx_up_L": 0.0, "idx_up_R": 0.0,
    }
    p.update(rifle_pose(V(-0.10, -0.28, -0.20) * us, V(0.47, -0.62, -0.63), V(-0.15, 0, 1)))
    for side, sg in (("L", 1.0), ("R", -1.0)):
        sh = body.head[("Left" if sg > 0 else "Right") + "Arm"] - body.c_rest
        p["h_pos_" + side] = sh + V(sg * 0.075, -0.04, -0.955) * body.arm_len
        p["h_d_" + side] = V(sg * 0.05, -0.12, -1).normalized()
        p["h_n_" + side] = V(-sg, -0.1, 0).normalized()
    return p


def hold_rifle(p):
    p["rh_w"], p["lh_w"] = 1.0, 1.0
    p["curl_R"] = GRIP_CURL
    # The hand rises RIFLE_GRIP_RISE on a rifle's grip: the trigger finger swings back
    # down by as much, so it still lies along the frame above the trigger.
    p["idx_up_R"] = TRIGGER_FINGER_UP - RIFLE_GRIP_RISE
    p["curl_L"] = HANDGUARD_CURL
    return p


def ready_pose(body, drop=5.0, yaw=0.0):
    """Rifle in the shoulder, muzzle `drop` degrees low and `yaw` degrees left of straight
    ahead: the carry of every standing rifle clip except the sprint. High enough to show
    in the lower right of a first-person camera at the eyes."""
    p = hold_rifle(base_pose(body))
    b = rot("Z", yaw) @ rot("X", drop) @ FWD
    butt = V(-0.135, -0.06, -0.02) * body.us
    p.update(rifle_pose(butt + b * STOCK_LEN, b, V(-0.08, 0, 1), follow=0.0))
    p["hips_rot"] = V(1, -5, 0)
    p["chest_rot"] = V(4, -16, 0)
    p["head_rot"] = V(2, -2, 0)
    p["elbow_R"] = V(-0.75, 0.25, -0.6)
    p["elbow_L"] = V(0.6, 0.0, -0.8)
    return p


def sprint_carry(body):
    """High port for the sprint: rifle in front of the right chest, muzzle forward and
    about 30 degrees down, so it stays in the lower right of a first-person view."""
    p = hold_rifle(base_pose(body))
    b = rot("Z", 12.0) @ rot("X", 28.0) @ FWD
    # Height is set from the head, not the shoulders, so both bodies show the same amount
    # of rifle to a camera at the eyes.
    z = body.head["Head"].z - body.c_rest.z - 0.14
    p.update(rifle_pose(V(-0.16 * body.us, -0.34 * body.us, z), b, V(-0.25, 0, 1), follow=0.0))
    p["chest_rot"] = V(0, -10, 0)
    # Elbows a little out and up at the high port, so the wrists stay nearly straight.
    p["elbow_R"] = V(-0.9, 0.3, -0.3)
    p["elbow_L"] = V(0.8, 0.1, -0.5)
    return p


def low_ready(body, crouched=False):
    p = hold_rifle(base_pose(body))
    us = body.us
    if crouched:
        p.update(rifle_pose(V(-0.10, -0.29, -0.19) * us, V(0.47, -0.78, -0.36), V(-0.15, 0, 1)))
    else:
        p.update(rifle_pose(V(-0.10, -0.28, -0.20) * us, V(0.47, -0.62, -0.63), V(-0.15, 0, 1)))
    p["chest_rot"] = V(3, -10, 0)
    p["hips_rot"] = V(0, -3, 0)
    p["head_rot"] = V(0, 0, 0)
    p["elbow_R"] = V(-0.5, 0.5, -0.8)
    p["elbow_L"] = V(0.65, 0.1, -0.75)
    return p


def aim_pose(body):
    p = hold_rifle(base_pose(body))
    us = body.us
    p.update(rifle_pose(V(-0.115, -0.33, 0.005) * us, V(0, -1, 0), V(0, 0, 1), follow=0.0))
    p["hips_rot"] = V(2, -8, 0)
    p["chest_rot"] = V(7, -26, 0)
    p["head_rot"] = V(9, -3, -13)
    p["hips"] = V(0, 0.01, -0.012) * body.ls
    p["elbow_R"] = V(-0.8, 0.1, -0.6)
    p["elbow_L"] = V(0.6, 0.0, -0.8)
    p["foot_L"] = V(0.0, -0.06, 0) * body.ls
    p["foot_R"] = V(0.0, 0.07, 0) * body.ls
    p["frot_R"] = V(0, -22, 0)
    p["stance_w"] = 1.15
    return p


def port_arms(body):
    p = hold_rifle(base_pose(body))
    us = body.us
    p.update(rifle_pose(V(-0.11, -0.2, -0.26) * us, V(0.62, -0.3, 0.62), V(-0.35, -0.85, 0.3)))
    p["elbow_R"] = V(-0.7, 0.55, -0.45)
    p["elbow_L"] = V(0.75, 0.25, -0.6)
    return p


def breathe(p, ph, amount=1.0):
    s = math.sin(2 * math.pi * ph)
    p["chest_rot"] = p["chest_rot"] + V(-0.7 * s, 0, 0) * amount
    p["shrug"] += 1.2 * s * amount
    p["hips"] = p["hips"] + V(0, 0, 0.0025 * s) * amount
    p["head_rot"] = p["head_rot"] + V(0.4 * s, 0, 0) * amount
    return p


def gait(p, body, ph, travel, duty, lift, direction=(0.0, -1.0), strike=-14.0, toe_off=38.0,
         swing_pitch=28.0, bounce=0.02, run_bounce=False, sway=0.018, hip_yaw=5.0, hip_roll=2.0,
         stagger=0.0, shift=0.0, reverse=False, swing_tan=1.0, lift_peak=0.5, swing_warp=0.0,
         osc=None, max_drop=None):
    """In-place walk/run cycle on the legs and hips. ph 0 = left foot strike. `travel` is the
    ground covered per cycle in metres (speed x cycle time, not scaled by the body); the
    stance foot travels backwards at exactly that speed (treadmill), over travel x duty. The
    swing foot returns on a Hermite curve; swing_tan scales its end speeds (1 = matches the
    stance speed; runs use less so the foot does not trail far behind after toe-off).
    duty < 0.5 gives a flight phase. lift_peak is where in the swing the foot is highest
    (runs kick the heel up early); swing_warp > 0 brings the swing foot forward early, so
    the leg is folded under the hips when the other foot lands. max_drop caps the constant hip drop bake_clip adds for
    leg reach, so a long run stride does not turn into a squat."""
    ls = body.ls
    S = travel * duty
    dx, dy = direction
    p["_loco"] = {"travel": travel, "duty": duty, "reverse": reverse, "direction": (dx, dy)}
    if max_drop is not None:
        p["_max_drop"] = max_drop * ls
    if reverse:
        ph = (1.0 - ph) % 1.0
    k_lift = math.log(0.5) / math.log(lift_peak)
    for side, off, sg in (("L", 0.0, 1.0), ("R", 0.5, -1.0)):
        u = (ph + off) % 1.0
        if u < duty:
            along = S * (0.5 - u / duty)
            z = 0.0
        else:
            t = (u - duty) / (1.0 - duty)
            m = -S * (1.0 - duty) / duty * swing_tan
            w = t + swing_warp * math.sin(math.pi * t)
            along = ((2 * w ** 3 - 3 * w ** 2 + 1) * (-S / 2) + (w ** 3 - 2 * w ** 2 + w) * m
                     + (-2 * w ** 3 + 3 * w ** 2) * (S / 2) + (w ** 3 - w ** 2) * m)
            z = lift * ls * math.sin(math.pi * min(1.0, t * 1.08) ** k_lift) ** 2
        pitch = pcurve(u, [
            (0.0, strike), (0.16 * duty, 0.0), (0.55 * duty, 0.0), (duty, toe_off),
            (duty + 0.3 * (1 - duty), swing_pitch), (duty + 0.72 * (1 - duty), strike * 0.6),
        ])
        # Side steps: the trailing foot lands a little ahead, the leading one a little behind.
        lead = sg * dx
        along += shift * ls     # runs land closer to the hips and push off further behind
        p["foot_" + side] = p["foot_" + side] + V(dx * along, dy * along - stagger * lead * ls, z)
        fr = p["frot_" + side]
        p["frot_" + side] = V(fr[0] + pitch, fr[1], fr[2])
    two = 4 * math.pi
    if run_bounce:       # lowest at mid-stance, highest in flight
        bz = -bounce * math.cos(two * (ph - duty * 0.5))
    else:                # lowest in double support, highest at mid-stance
        bz = -bounce * math.cos(two * (ph - (duty - 0.5) * 0.5))
    c = math.cos(2 * math.pi * ph)
    s = math.sin(2 * math.pi * (ph - (duty - 0.5) * 0.5))
    fwdness = -dy if osc is None else osc
    p["hips"] = p["hips"] + V(sway * s * abs(fwdness), 0, bz) * ls
    p["hips_rot"] = p["hips_rot"] + V(0, -hip_yaw * c * fwdness, hip_roll * s)
    p["chest_rot"] = p["chest_rot"] + V(0.6 * math.cos(two * ph), hip_yaw * 0.35 * c * fwdness, -hip_roll * 0.5 * s)
    return p


def turn_legs(p, body, yaw):
    """Turn the leg planes (where the feet stand, toes, knees) by yaw degrees, + = left."""
    r = rot("Z", yaw)
    for key, sg in (("L", 1.0), ("R", -1.0)):
        base = V(sg * body.hip_x * p["stance_w"], 0, 0)
        p["foot_" + key] = p["foot_" + key] + (r @ base - base)
        fr = p["frot_" + key]
        p["frot_" + key] = V(fr[0], fr[1] + yaw, fr[2])
        p["knee_" + key] = r @ p["knee_" + key]
    return p


# Leg presets (gait keyword sets). Speeds live in the CLIPS table.
G_WALK = dict(duty=0.60, lift=0.085, bounce=0.027)
G_WALK_BACK = dict(duty=0.62, lift=0.07, strike=-9, toe_off=30, swing_pitch=18, hip_yaw=3.5,
                   bounce=0.022, reverse=True)
G_SHUFFLE = dict(duty=0.60, lift=0.08, strike=-3, toe_off=14, swing_pitch=8, sway=0.0, hip_yaw=0.0,
                 hip_roll=1.5, bounce=0.016, stagger=0.035)
# Run, 5.6 m/s at 180 steps/min (1.87 m steps): contact about 0.17 s, a flight phase
# between steps, the foot landing close under the hips with the knee a little bent.
# (Was 171 steps/min with 2 m steps and a hip drop capped short of the stance leg's
# need: the legs reached out stiff and the feet popped. Fixed 2026-12-11.)
G_JOG = dict(duty=0.21, lift=0.27, strike=-5, toe_off=48, swing_pitch=58, bounce=0.026,
             run_bounce=True, sway=0.010, hip_yaw=8, hip_roll=3, shift=-0.15, swing_tan=0.35,
             lift_peak=0.46, swing_warp=0.04, max_drop=0.15)
# Sprint, 8.6 m/s at 240 steps/min (2.15 m steps): contact about 0.1 s, forefoot strike
# under the hips, knee driven high in front. (Was 190 steps/min with 2.9 m steps.)
G_SPRINT = dict(duty=0.18, lift=0.34, strike=5, toe_off=56, swing_pitch=74, bounce=0.026,
                run_bounce=True, sway=0.006, hip_yaw=10, hip_roll=3, shift=-0.18, swing_tan=0.3,
                lift_peak=0.42, swing_warp=0.08, max_drop=0.15)
RUN_SPEED_MPS = 5.6       # the game's jog (rifle jog scale x base): clips match it at 1x
SPRINT_SPEED_MPS = 8.6    # the game's sprint
# Running sideways (hips turned into the travel) and backpedal, 4-5 m/s.
G_JOG_SIDE = dict(duty=0.30, lift=0.26, strike=-4, toe_off=44, swing_pitch=48, bounce=0.028,
                  run_bounce=True, sway=0.0, hip_yaw=7, hip_roll=2.5, shift=-0.08, swing_tan=0.25,
                  lift_peak=0.38, swing_warp=0.14, max_drop=0.09)
G_JOG_BACK = dict(duty=0.34, lift=0.17, strike=-4, toe_off=30, swing_pitch=30, bounce=0.024,
                  run_bounce=True, sway=0.010, hip_yaw=6, hip_roll=2.5, shift=0.04, swing_tan=0.45,
                  lift_peak=0.45, max_drop=0.08, reverse=True)
CROUCH_MOVE_DEPTH = 0.32     # hips drop this share of their height while crouch-walking (0.37 idle)
G_CROUCH = dict(duty=0.45, lift=0.10, strike=-8, toe_off=32, swing_pitch=22, bounce=0.014,
                sway=0.02, hip_yaw=6, hip_roll=1.5, swing_tan=0.7, lift_peak=0.42)
G_CROUCH_BACK = dict(duty=0.47, lift=0.09, strike=-6, toe_off=26, swing_pitch=16, bounce=0.012,
                     sway=0.018, hip_yaw=4, hip_roll=1.5, swing_tan=0.7, reverse=True)
G_CROUCH_SIDE = dict(duty=0.45, lift=0.10, strike=-5, toe_off=26, swing_pitch=18, bounce=0.014,
                     sway=0.0, hip_yaw=5, hip_roll=1.5, swing_tan=0.7, lift_peak=0.42)


def shuffle(p, body, ph, travel, sign):
    """Side step without crossing: the feet close to about 0.1 m and open again."""
    s_len = travel * G_SHUFFLE["duty"]
    p["stance_w"] = (0.10 * body.ls + 0.83 * s_len) / (2.0 * body.hip_x)
    return gait(p, body, ph, travel, direction=(sign, 0.0), **G_SHUFFLE)


def side_run(p, body, ph, travel, sign, preset, turn=42.0, feet=60.0, chest=7.0):
    """Run or scurry sideways: the pelvis and legs turn into the travel, the chest stays
    (nearly) facing forward."""
    hr, cr = p["hips_rot"], p["chest_rot"]
    p["hips_rot"] = V(hr[0] * 0.6, hr[1] + sign * turn, hr[2] + sign * 3.0)
    p["chest_rot"] = V(cr[0], cr[1] + sign * chest, cr[2] + sign * 4.0)
    turn_legs(p, body, sign * feet)
    return gait(p, body, ph, travel, direction=(sign, 0.0), osc=0.5, **preset)


# ----------------------------------------------------------------------------- clips

def c_rifle_idle(body, ph):
    p = ready_pose(body)
    p["hips"] = V(0.008 * math.sin(2 * math.pi * ph), 0, -0.01) * body.ls
    return breathe(p, ph)


def c_rifle_aim(body, ph):
    p = aim_pose(body)
    a = 2 * math.pi * ph
    p["rifle_G"] = p["rifle_G"] + V(0.0025 * math.sin(a), 0, 0.002 * math.sin(2 * a))
    p["chest_rot"] = p["chest_rot"] + V(-0.4 * math.sin(a), 0.4 * math.cos(a), 0)
    p["hips"] = p["hips"] + V(0.004 * math.sin(a), 0, 0.002 * math.sin(a))
    return p


def upper_bob(p, ph, amt):
    a = 4 * math.pi * ph
    p["rifle_G"] = p["rifle_G"] + V(0, 0, -amt * math.cos(a - 0.9))
    return p


def walk_base(body, lean=5.0):
    p = ready_pose(body)
    cr = p["chest_rot"]
    p["chest_rot"] = V(lean, cr[1], 0)
    p["hips_rot"] = V(lean * 0.4, -2, 0)
    p["stance_w"] = 0.85
    p["frot_L"], p["frot_R"] = V(0, 4, 0), V(0, -4, 0)
    return p


def c_walk(body, ph, tr):
    p = upper_bob(walk_base(body), ph, 0.006)
    return gait(p, body, ph, tr, **G_WALK)


def c_walk_back(body, ph, tr):
    p = upper_bob(walk_base(body, 3.0), ph, 0.005)
    return gait(p, body, ph, tr, **G_WALK_BACK)


def c_strafe(body, ph, tr, sign):
    p = upper_bob(walk_base(body), ph, 0.005)
    return shuffle(p, body, ph, tr, sign)


def jog_base(body):
    p = walk_base(body, 11.0)
    p["hips_rot"], p["stance_w"] = V(5, 0, 0), 0.86
    p["frot_L"], p["frot_R"] = V(0, 3, 0), V(0, -3, 0)
    return p


def c_jog(body, ph, tr):
    p = upper_bob(jog_base(body), ph, 0.012)
    return gait(p, body, ph, tr, **G_JOG)


def c_jog_back(body, ph, tr):
    p = upper_bob(walk_base(body, 9.0), ph, 0.008)
    p["hips"] = V(0, 0.03, 0) * body.ls
    p["hips_rot"], p["stance_w"] = V(8, 0, 0), 0.95
    return gait(p, body, ph, tr, **G_JOG_BACK)


def c_jog_side(body, ph, tr, sign):
    p = upper_bob(walk_base(body, 8.0), ph, 0.010)
    p["stance_w"] = 0.9
    return side_run(p, body, ph, tr, sign, G_JOG_SIDE)


def sprint_base(p, body):
    p["chest_rot"] = V(21, p["chest_rot"][1], 0)
    p["hips_rot"], p["stance_w"] = V(11, 0, 0), 0.84
    p["head_rot"] = V(4, 0, 0)
    p["hips"] = V(0, 0.03, 0) * body.ls
    p["frot_L"], p["frot_R"] = V(0, 2, 0), V(0, -2, 0)
    return p


def c_run(body, ph, tr):
    p = sprint_base(sprint_carry(body), body)
    a = 2 * math.pi * ph
    # The rifle only rocks a little with the stride, so it stays in a first-person view.
    p["rifle_G"] = p["rifle_G"] + V(0.006 * math.cos(a), 0.008 * math.cos(a), -0.010 * math.cos(2 * a - 0.9))
    p["rifle_B"] = (p["rifle_B"] + V(0.03 * math.cos(a), 0, 0.02 * math.cos(2 * a))).normalized()
    return gait(p, body, ph, tr, **G_SPRINT)


def crouch_legs(p, body, depth=0.37):
    p["hips"] = V(0, 0.07 * body.ls, -depth * body.hip_h)
    p["stance_w"] = 1.12
    p["knee_L"], p["knee_R"] = V(0.2, -1, 0), V(-0.2, -1, 0)
    p["frot_L"], p["frot_R"] = V(0, 10, 0), V(0, -12, 0)
    return p


def crouch_base(body, aim=False, depth=0.37):
    """Crouched, rifle in the shoulder: aimed, or at the ready with the muzzle a little low."""
    p = crouch_legs(aim_pose(body) if aim else ready_pose(body, drop=4.0, yaw=0.0), body, depth)
    p["hips_rot"] = V(15, -6, 0)
    p["chest_rot"] = V(21, -24 if aim else -18, 0)
    p["head_rot"] = V(8, -3, -12) if aim else V(1, 0, 0)
    # The leaning chest carries the head forward: move the rifle with it.
    p["rifle_G"] = p["rifle_G"] + V(0, -0.03, -0.012) * body.us
    return p


def crouch_stance(p, body, ph):
    p["foot_L"] = V(0, -0.15, 0) * body.ls
    p["foot_R"] = V(0, 0.16, 0) * body.ls
    p["frot_R"] = V(24, -14, 0)
    p["hips"] = p["hips"] + V(0.006 * math.sin(2 * math.pi * ph), 0, 0)
    return p


def c_crouch_idle(body, ph):
    return breathe(crouch_stance(crouch_base(body), body, ph), ph, 0.9)


def c_crouch_aim(body, ph):
    p = crouch_stance(crouch_base(body, aim=True), body, ph)
    a = 2 * math.pi * ph
    p["rifle_G"] = p["rifle_G"] + V(0.002 * math.sin(a), 0, 0.002 * math.sin(2 * a))
    p["chest_rot"] = p["chest_rot"] + V(-0.4 * math.sin(a), 0.3 * math.cos(a), 0)
    return p


def c_crouch_walk(body, ph, tr):
    p = upper_bob(crouch_base(body, depth=CROUCH_MOVE_DEPTH), ph, 0.005)
    return gait(p, body, ph, tr, **G_CROUCH)


def c_crouch_walk_back(body, ph, tr):
    p = upper_bob(crouch_base(body, depth=CROUCH_MOVE_DEPTH), ph, 0.005)
    return gait(p, body, ph, tr, **G_CROUCH_BACK)


def c_crouch_walk_side(body, ph, tr, sign):
    p = upper_bob(crouch_base(body, depth=CROUCH_MOVE_DEPTH), ph, 0.005)
    return side_run(p, body, ph, tr, sign, G_CROUCH_SIDE, turn=36.0, feet=55.0, chest=5.0)


# ----------------------------------------------------------------------------- pistol clips
#
# The game plays these as an upper-body overlay (Spine1 and up) over the rifle legs, so
# each one copies the legs, hips and Spine of the rifle clip it stands in for, frame for
# frame (same cycle length): pistolIdle <- rifleIdle, pistolAimHold <- rifleAimHold,
# pistolCrouchIdle <- rifleCrouchIdle, pistolCrouchAim <- rifleCrouchAim. Chest and head
# angles are world angles, so the chest is square to the target whatever the hips do.

LEG_KEYS = ("hips", "hips_rot", "stance_w", "foot_L", "foot_R", "frot_L", "frot_R", "knee_L", "knee_R")


def pistol_base(body, legs):
    p = base_pose(body)
    for k in LEG_KEYS:
        p[k] = legs[k]
    p["spine_chest"] = legs["chest_rot"]
    p["pistol"] = 1.0
    p["rh_w"], p["lh_w"] = 1.0, 1.0
    p["curl_R"], p["idx_up_R"] = GRIP_CURL, TRIGGER_FINGER_UP
    p["curl_L"] = PISTOL_SUPPORT_CURL
    return p


def pistol_low_ready(body, legs, ph, crouched=False):
    """Both hands on the pistol in front of the lower chest, muzzle about 35 degrees
    down, elbows relaxed, chest nearly square, head a little down."""
    p = pistol_base(body, legs)
    s = math.sin(2 * math.pi * ph)
    p["chest_rot"] = V(13 if crouched else 3, -3, 0) + V(-0.7 * s, 0, 0)
    p["head_rot"] = V(5, -1, 0) + V(0.4 * s, 0, 0)
    p["shrug"] = 1.2 * s
    b = rot("Z", 4.0) @ rot("X", 35.0) @ FWD
    u = rot("Z", 4.0) @ rot("X", 35.0) @ UP
    p.update(rifle_pose(V(-0.035, -0.27, -0.215) * body.us + V(0, 0, 0.003 * s), b, u, follow=1.0))
    p["elbow_R"] = V(-0.55, 0.35, -0.75)
    p["elbow_L"] = V(0.55, 0.35, -0.75)
    return p


def pistol_aim(body, legs, ph, lean=6.0, reach=0.93):
    """Two-handed isosceles: chest square with a slight forward lean, head level and
    upright, both arms forward, sights at the right eye. `reach` is the right wrist's
    distance from the (unprotracted) shoulder as a share of the arm length; the clavicle
    then comes forward and the arm ends up about 85-90% extended."""
    p = pistol_base(body, legs)
    a = 2 * math.pi * ph
    p["chest_rot"] = V(lean - 0.4 * math.sin(a), 0.3 * math.cos(a), 0)
    p["head_rot"] = V(0, 0, 0)
    p["shrug"] = -1.0 + 0.6 * math.sin(a)
    p.update(rifle_pose(V(0, 0, 0), FWD, UP, follow=0.0))
    s = body.hip_h / 0.97
    c_w, head, r_hd = chest_and_head(body, p)
    eye = head + r_hd @ (V(0, -0.085, 0.085) * s) + RIGHT * PISTOL_EYE_RIGHT * s
    wrist_off = rh_on_rifle(p)[0]          # wrist relative to the grip centre (G = 0 here)
    q = (eye - UP * PISTOL_SIGHT_UP + wrist_off) - (c_w + (body.head["RightArm"] - body.c_rest))
    L = reach * body.arm_len
    qf = q.dot(FWD)
    dist = -qf + math.sqrt(max(0.0, qf * qf - q.length_squared + L * L))
    g = eye - UP * PISTOL_SIGHT_UP + FWD * dist - c_w
    p["rifle_G"] = g + V(0.002 * math.sin(a), 0, 0.0015 * math.sin(2 * a))
    p["elbow_R"] = V(-0.6, 0.1, -0.8)
    p["elbow_L"] = V(0.6, 0.1, -0.8)
    return p


def c_pistol_idle(body, ph):
    return pistol_low_ready(body, c_rifle_idle(body, ph), ph)


def c_pistol_aim(body, ph):
    return pistol_aim(body, c_rifle_aim(body, ph), ph)


def c_pistol_crouch_idle(body, ph):
    return pistol_low_ready(body, c_crouch_idle(body, ph), ph, crouched=True)


def c_pistol_crouch_aim(body, ph):
    return pistol_aim(body, c_crouch_aim(body, ph), ph, lean=12.0)


def rifle_point(p, along, up, right):
    b, u = p["rifle_B"].normalized(), p["rifle_U"]
    u = (u - b * u.dot(b)).normalized()
    return p["rifle_G"] + b * along + u * up + b.cross(u) * right


def c_reload(body, t):
    """t in seconds. The rifle comes down from the shoulder to in front of the belly, then
    the left hand: handguard -> magazine -> belt -> magazine -> charging handle on the right
    of the receiver -> handguard, and the rifle goes back up. First and last poses equal
    rifleIdle at phase 0."""
    idle = c_rifle_idle(body, 0.0)
    low = low_ready(body)
    for k in ("hips", "hips_rot", "stance_w", "foot_L", "foot_R", "frot_L", "frot_R", "knee_L", "knee_R"):
        low[k] = idle[k]

    def presented(tilt):
        p = dict(low)
        p["rifle_G"] = low["rifle_G"] + V(-0.03, -0.05, 0.03) * tilt
        p["rifle_B"] = (low["rifle_B"] + V(-0.12, -0.1, 0.42) * tilt).normalized()
        p["rifle_U"] = (low["rifle_U"] + V(0.3, 0, 0) * tilt).normalized()
        p["head_rot"] = V(9, 4, 0) * tilt
        p["lh_w"] = 0.0
        p["elbow_L"] = V(0.75, 0.2, -0.6)
        return p

    def left(p, pos, d, n, curl):
        p["h_pos_L"], p["h_d_L"], p["h_n_L"], p["curl_L"] = pos, d.normalized(), n.normalized(), curl
        return p

    hip = body.head["LeftUpLeg"] - body.c_rest
    belt = hip + V(0.085, -0.075, 0.07)
    mag_d, mag_n = V(-0.55, -0.35, 0.75), V(-0.75, 0.1, -0.65)
    k_mag = presented(1.0)
    left(k_mag, rifle_point(k_mag, 0.07, -0.13, -0.10), mag_d, mag_n, V(45, 50, 30, 20))
    k_pull = presented(1.0)
    left(k_pull, rifle_point(k_pull, 0.06, -0.19, -0.11), mag_d, mag_n, V(60, 65, 35, 25))
    k_belt = presented(0.8)
    left(k_belt, belt, V(-0.25, -0.5, -0.8), V(-0.95, 0.25, 0.1), V(55, 60, 30, 20))
    k_belt["elbow_L"] = V(0.8, 0.55, -0.2)
    k_belt["head_rot"] = V(12, 12, 0)
    k_seat = presented(1.0)
    left(k_seat, rifle_point(k_seat, 0.07, -0.12, -0.10), mag_d, mag_n, V(40, 45, 30, 20))
    k_ch0 = presented(0.7)
    # Over the top of the receiver (the magazine blocks the way underneath), fingers
    # hooked on the right side.
    ch_d, ch_n = V(-0.8, -0.3, -0.45), V(-0.25, 0.3, -0.9)
    left(k_ch0, rifle_point(k_ch0, 0.07, 0.135, 0.01), ch_d, ch_n, V(55, 60, 35, 25))
    k_ch0["elbow_L"] = V(0.8, 0.1, 0.1)
    k_ch1 = presented(0.7)
    left(k_ch1, rifle_point(k_ch1, -0.02, 0.135, 0.01), ch_d, ch_n, V(60, 65, 35, 25))
    k_ch1["elbow_L"] = V(0.8, 0.2, 0.1)
    k_ch2 = presented(0.6)
    left(k_ch2, rifle_point(k_ch2, 0.08, 0.15, 0.0), ch_d, ch_n, V(35, 40, 30, 20))
    k_ch2["elbow_L"] = V(0.8, 0.1, 0.0)
    near = dict(idle)
    near["lh_w"] = 0.0
    wrist_now = lh_on_rifle(idle)
    left(near, wrist_now[0] + V(0.02, 0.0, -0.035), wrist_now[1], wrist_now[2], V(35, 38, 20, 12))
    keys = [(0.0, idle), (0.14, near), (0.42, k_mag), (0.52, k_pull), (0.80, k_belt), (0.95, k_belt),
            (1.24, k_pull), (1.34, k_seat), (1.58, k_ch0), (1.70, k_ch1), (1.80, k_ch2),
            (2.06, near), (2.2, idle)]
    return spline(keys, t)


def c_death(body, t):
    """Hit, buckle, fall backwards and a little to the side, lie on the back."""
    k0 = c_rifle_idle(body, 0.0)
    hh, ls, al = body.hip_h, body.ls, body.arm_len

    def arms(p, lpos, rpos, ld, rd, ln, rn, curl=V(22, 30, 12, 10)):
        shl = body.head["LeftArm"] - body.c_rest
        shr = body.head["RightArm"] - body.c_rest
        p["rh_w"], p["lh_w"] = 0.0, 0.0
        p["h_pos_L"], p["h_pos_R"] = shl + lpos * al, shr + rpos * al
        p["h_d_L"], p["h_d_R"] = ld.normalized(), rd.normalized()
        p["h_n_L"], p["h_n_R"] = ln.normalized(), rn.normalized()
        p["curl_L"], p["curl_R"] = curl, curl
        p["idx_up_R"] = 0.0
        return p

    k1 = dict(k0)   # hit: chest thrown back, knees give
    k1.update({"hips": V(0.01, 0.05 * ls, -0.10 * hh), "hips_rot": V(-8, 6, 2), "chest_rot": V(-24, 10, 4),
               "head_rot": V(-30, 8, 4), "shrug": 6.0,
               "elbow_L": V(0.8, 0.5, -0.3), "elbow_R": V(-0.8, 0.5, -0.3)})
    arms(k1, V(0.45, -0.45, -0.25), V(-0.5, -0.4, -0.35), V(0.5, -0.6, 0.3), V(-0.5, -0.6, 0.2),
         V(0, -0.3, -1), V(0.3, -0.3, -1))
    k2 = dict(k1)   # falling: seat drops behind the feet
    k2.update({"hips": V(0.04, 0.15 * ls, -0.50 * hh), "hips_rot": V(-48, 12, 4), "chest_rot": V(-62, 16, 6),
               "head_rot": V(-50, 16, 6), "shrug": 8.0,
               "foot_L": V(0.02, -0.22, 0) * ls, "foot_R": V(-0.03, -0.12, 0) * ls,
               "frot_L": V(-18, 12, 0), "frot_R": V(-10, -18, 0),
               "knee_L": V(0.35, -0.8, 0.5), "knee_R": V(-0.45, -0.7, 0.5)})
    arms(k2, V(0.75, -0.3, 0.1), V(-0.8, -0.25, 0.0), V(1, -0.3, 0.3), V(-1, -0.3, 0.2),
         V(0, -1, 0.2), V(0, -1, 0.2))
    k3 = dict(k2)   # on the ground
    lying = {"hips": V(0.06, 0.20 * ls, body.back_depth - hh), "hips_rot": V(-88, 14, 0), "chest_rot": V(-90, 20, 0),
             "head_rot": V(-84, 34, 0), "shrug": 2.0,
             "foot_L": V(0.07, -0.64, 0) * ls, "foot_R": V(-0.10, -0.46, 0) * ls,
             "frot_L": V(-62, 28, 0), "frot_R": V(-48, -40, 0),
             "knee_L": V(0.5, -0.2, 1), "knee_R": V(-0.8, -0.2, 1),
             "elbow_L": V(0.6, 0.6, -0.5), "elbow_R": V(-0.6, 0.6, -0.5)}
    k3.update(lying)
    arms(k3, V(0.72, 0.1, 0.38), V(-0.8, 0.1, -0.28), V(1, 0, 0.6), V(-1, 0, -0.4),
         V(0, -1, 0), V(0, -1, 0), V(35, 42, 15, 12))
    k3b = dict(k3)  # small rebound before settling
    k3b.update({"hips": k3["hips"] + V(0, 0, 0.018), "chest_rot": V(-89, 20, 0), "head_rot": V(-78, 32, 0)})
    keys = [(0.0, k0), (0.22, k1), (0.58, k2), (0.86, k3), (0.96, k3b), (1.08, k3), (1.2, k3)]
    return spline(keys, t)


# ----------------------------------------------------------------------------- unarmed clips

def arm_pose(p, body, key, swing, elbow, out=6.0, inward=0.0):
    """Place one free arm by angles in degrees, in the chest frame: shoulder swing
    (+ forward), elbow flexion, abduction, forearm turned in across the body."""
    sg = 1.0 if key == "L" else -1.0
    side = "Left" if sg > 0 else "Right"
    ch = body.arm[side]
    sw, el, o, inn = (math.radians(x) for x in (swing, elbow, out, inward))
    u = V(sg * math.sin(o), -math.sin(sw) * math.cos(o), -math.cos(sw) * math.cos(o))
    f = V(sg * (math.sin(o) * 0.5 - math.sin(inn)), -math.sin(sw + el), -math.cos(sw + el)).normalized()
    sh = body.head[side + "Arm"] - body.c_rest
    p["h_pos_" + key] = sh + u * ch["l1"] + f * (ch["l2"] * 0.985)
    p["h_d_" + key] = f
    n = V(-sg, 0.0, 0.0)
    p["h_n_" + key] = (n - f * n.dot(f)).normalized()
    p["elbow_" + key] = (u - f) * 2.0 + V(sg * 0.3, 0.5, 0.0)
    return p


def swing_arms(p, body, ph, amp, elbow, centre=0.0, elbow_amp=0.0, out=6.0, inward=0.0,
               curl=None):
    """Counter-swing: the left arm is back when the left foot strikes (ph 0)."""
    c = math.cos(2 * math.pi * (ph - 0.03))
    for key, sg in (("L", 1.0), ("R", -1.0)):
        fwd = -sg * c                       # +1 = this arm fully forward
        arm_pose(p, body, key, centre + amp * fwd, elbow + elbow_amp * fwd, out, inward)
        if curl is not None:
            p["curl_" + key] = curl
    p["rh_w"], p["lh_w"] = 0.0, 0.0
    return p


LOOSE_FIST = V(48, 55, 18, 14)


def unarmed_base(body, lean=3.0):
    p = base_pose(body)
    p["chest_rot"] = V(lean, 0, 0)
    p["hips_rot"] = V(lean * 0.4, 0, 0)
    p["stance_w"] = 0.85
    p["frot_L"], p["frot_R"] = V(0, 4, 0), V(0, -4, 0)
    return p


def c_idle(body, ph):
    p = base_pose(body)
    p["hips"] = V(0.01 * math.sin(2 * math.pi * ph), 0, -0.008) * body.ls
    p["hips_rot"] = V(0, 0, 0.5 * math.sin(2 * math.pi * ph))
    p["chest_rot"] = V(1, 0, 0)
    breathe(p, 2 * ph, 0.8)
    s = math.sin(4 * math.pi * ph)
    for side in "LR":
        p["h_pos_" + side] = p["h_pos_" + side] + V(0, -0.004 * s, 0.003 * s)
    return p


def c_u_walk(body, ph, tr):
    p = gait(unarmed_base(body), body, ph, tr, **G_WALK)
    return swing_arms(p, body, ph, 19.0, 16.0, centre=3.0, elbow_amp=8.0)


def c_u_walk_back(body, ph, tr):
    p = gait(unarmed_base(body, 2.0), body, ph, tr, **G_WALK_BACK)
    return swing_arms(p, body, 1.0 - ph, 11.0, 18.0, centre=4.0, elbow_amp=4.0)


def c_u_strafe(body, ph, tr, sign):
    p = shuffle(unarmed_base(body), body, ph, tr, sign)
    return swing_arms(p, body, ph, 4.0, 22.0, centre=6.0, out=10.0)


def c_u_jog(body, ph, tr):
    p = unarmed_base(body, 10.0)
    p["hips_rot"], p["stance_w"] = V(5, 0, 0), 0.86
    gait(p, body, ph, tr, **G_JOG)
    return swing_arms(p, body, ph, 30.0, 84.0, centre=-6.0, elbow_amp=7.0, out=9.0, inward=14.0,
                      curl=LOOSE_FIST)


def c_u_sprint(body, ph, tr):
    p = sprint_base(base_pose(body), body)
    gait(p, body, ph, tr, **G_SPRINT)
    return swing_arms(p, body, ph, 44.0, 88.0, centre=-4.0, elbow_amp=14.0, out=6.0, inward=8.0,
                      curl=LOOSE_FIST)


def u_crouch_base(body, depth=0.37):
    p = crouch_legs(base_pose(body), body, depth)
    p["hips_rot"] = V(16, 0, 0)
    p["chest_rot"] = V(27, 0, 0)
    p["head_rot"] = V(0, 0, 0)
    return p


def u_crouch_arms(p, body, ph, amp):
    return swing_arms(p, body, ph, amp, 62.0, centre=22.0, elbow_amp=4.0, out=12.0, inward=16.0)


def c_u_crouch_idle(body, ph):
    p = crouch_stance(u_crouch_base(body), body, ph)
    u_crouch_arms(p, body, 0.25, 0.0)
    return breathe(p, ph, 0.9)


def c_u_crouch_walk(body, ph, tr):
    return u_crouch_arms(gait(u_crouch_base(body, CROUCH_MOVE_DEPTH), body, ph, tr, **G_CROUCH), body, ph, 12.0)


def c_u_crouch_walk_back(body, ph, tr):
    return u_crouch_arms(gait(u_crouch_base(body, CROUCH_MOVE_DEPTH), body, ph, tr, **G_CROUCH_BACK), body, 1.0 - ph, 8.0)


def c_u_crouch_walk_side(body, ph, tr, sign):
    p = side_run(u_crouch_base(body, CROUCH_MOVE_DEPTH), body, ph, tr, sign, G_CROUCH_SIDE, turn=36.0, feet=55.0, chest=5.0)
    return u_crouch_arms(p, body, ph, 6.0)


# ----------------------------------------------------------------------------- movement actions
# Slide, mantle, vault, wall kick and landing. The game seeks the one-shots by the move's
# own progress (0..1), so their frame count only sets how finely the move is sampled.
# The feet are relative to the player's position, which the game moves along the
# mantle/vault path: during a mantle that point rises past the ledge, so the legs tuck
# up out of the wall. Rifle-held throughout; the game's arm IK keeps the hands on the
# real gun, except the left hand while it is planted (mantle, vault).

ACTION_CLIPS = {"rifleSlide", "rifleMantle", "rifleVault", "rifleWallKick", "rifleLand"}
SLIDE_HIP_DROP = 0.62      # hips drop this share of their standing height in the slide
SLIDE_SEAT_BACK = 0.12     # ... and sit this far back (metres x leg scale)
SLIDE_CHEST_BACK = 20.0    # chest leans back this many degrees


def clean(p):
    """A key pose without the gait bookkeeping, so spline() sees only pose fields."""
    p = dict(p)
    p.pop("_loco", None)
    p.pop("_max_drop", None)
    return p


def plant_left(p, body, fwd, side, down, fingers=V(0.15, -1, -0.1)):
    """Left hand off the rifle, flat on a surface: palm down, fingers forward.
    Offsets in metres from the shoulder midpoint, in the chest frame."""
    p["lh_w"] = 0.0
    p["h_pos_L"] = V(side, -fwd, -down) * body.us
    p["h_d_L"] = fingers.normalized()
    p["h_n_L"] = V(0, 0, -1)
    p["elbow_L"] = V(0.8, 0.3, 0.1)
    p["curl_L"] = V(8, 10, 8, 6)
    return p


def slide_pose(body):
    """Knee slide: seat low and rolled back, chest leaning back but up, right (lead) leg
    nearly straight out in front with the heel on the ground and the toes up, left leg
    folded under with the knee out to the side and the shin and the top of the foot on
    the ground behind it. Rifle level and forward, cheek near the stock."""
    p = ready_pose(body, drop=2.0, yaw=0.0)
    hh, ls = body.hip_h, body.ls
    p["hips"] = V(0.01, SLIDE_SEAT_BACK * ls, -SLIDE_HIP_DROP * hh)
    p["hips_rot"] = V(-34, -10, 5)
    p["chest_rot"] = V(-SLIDE_CHEST_BACK, -16, 2)
    p["head_rot"] = V(3, -3, -6)
    p["stance_w"] = 1.0
    p["foot_R"] = V(-0.04, -0.66, 0.0) * ls
    p["frot_R"] = V(-58, -8, 0)
    p["knee_R"] = V(-0.1, -0.3, 1)
    p["foot_L"] = V(0.04, 0.49, 0.073) * ls
    p["frot_L"] = V(140, 30, 0)
    p["toe_L"] = -20.0
    p["knee_L"] = V(1.0, -1.0, -1.6)
    return p


def c_slide(body, ph):
    p = slide_pose(body)
    a = 2 * math.pi * ph
    # Ground judder through the hips, a little sway in the chest.
    p["hips"] = p["hips"] + V(0.004 * math.sin(2 * a), 0, 0.006 * math.sin(3 * a)) * body.ls
    p["chest_rot"] = p["chest_rot"] + V(0.8 * math.sin(a), 0, 0.6 * math.sin(2 * a))
    return p


def c_land(body, t):
    """Knees and hips soak up a drop, then stand back to the ready."""
    k0 = clean(c_rifle_aim(body, 0.0))
    hh = body.hip_h
    k1 = dict(k0)
    k1.update({"hips": k0["hips"] + V(0, 0.03 * body.ls, -0.17 * hh), "hips_rot": k0["hips_rot"] + V(14, 0, 0),
               "chest_rot": k0["chest_rot"] + V(9, 0, 0), "head_rot": k0["head_rot"] + V(-6, 0, 0),
               "knee_L": V(0.3, -1, 0), "knee_R": V(-0.3, -1, 0), "stance_w": 1.2, "shrug": 3.0})
    k2 = dict(k0)
    k2.update({"hips": k0["hips"] + V(0, 0.01 * body.ls, -0.05 * hh), "hips_rot": k0["hips_rot"] + V(4, 0, 0),
               "chest_rot": k0["chest_rot"] + V(2, 0, 0), "stance_w": 1.1})
    return spline([(0.0, k0), (0.22, k1), (0.6, k2), (1.0, k0)], t)


def c_wall_kick(body, t):
    """In the air: knees tuck, one leg drives down and back off the wall, then both
    hang ready to land."""
    ls = body.ls
    k0 = clean(c_rifle_aim(body, 0.0))
    k0.update({"hips_rot": V(6, -8, 0), "chest_rot": V(8, -24, 0)})
    tuck = dict(k0)
    tuck.update({"hips": V(0, 0.02, -0.05) * ls, "hips_rot": V(16, -8, 0), "chest_rot": V(14, -24, 0),
                 "foot_L": V(0.02, -0.18, 0.34) * ls, "foot_R": V(-0.02, -0.08, 0.30) * ls,
                 "frot_L": V(30, 6, 0), "frot_R": V(30, -6, 0),
                 "knee_L": V(0.2, -1, 0.2), "knee_R": V(-0.2, -1, 0.2)})
    kick = dict(tuck)
    kick.update({"hips": V(0, 0.0, 0.0), "hips_rot": V(-6, -8, 0), "chest_rot": V(4, -24, 0),
                 "head_rot": V(-4, -2, 0),
                 "foot_L": V(0.04, 0.30, 0.0) * ls, "frot_L": V(40, 6, 0),
                 "foot_R": V(-0.02, -0.22, 0.32) * ls, "frot_R": V(10, -6, 0),
                 "knee_L": V(0.2, -1, -0.2), "knee_R": V(-0.2, -1, 0.3)})
    hang = dict(k0)
    hang.update({"hips": V(0, 0.01, -0.02) * ls, "foot_L": V(0.0, -0.10, 0.12) * ls,
                 "foot_R": V(0.0, 0.10, 0.08) * ls, "frot_L": V(15, 6, 0), "frot_R": V(25, -6, 0)})
    return spline([(0.0, k0), (0.18, tuck), (0.42, kick), (1.0, hang)], t)


def c_mantle(body, t):
    """Reach, plant the left hand on the ledge, pull the legs up under the body, step the
    right foot onto the top and stand at the ready. The ledge top starts about chest high
    and ends under the feet (the game lifts the player point along the path)."""
    ls, hh = body.ls, body.hip_h
    stand = clean(c_rifle_aim(body, 0.0))
    reach = dict(stand)
    reach.update({"hips": V(0, 0.02 * ls, -0.10 * hh), "hips_rot": V(10, -6, 0), "chest_rot": V(16, -18, 0),
                  "head_rot": V(-8, 0, 0),
                  "knee_L": V(0.25, -1, 0), "knee_R": V(-0.25, -1, 0)})
    plant_left(reach, body, 0.42, 0.12, -0.18)
    pull = dict(stand)
    pull.update({"hips": V(0, 0.05 * ls, 0.0), "hips_rot": V(24, -6, 0), "chest_rot": V(32, -16, 0),
                 "head_rot": V(-16, 0, 0),
                 "foot_L": V(0.02, -0.02, 0.36) * ls, "foot_R": V(-0.02, 0.10, 0.20) * ls,
                 "frot_L": V(30, 6, 0), "frot_R": V(40, -6, 0),
                 "knee_L": V(0.2, -1, 0.3), "knee_R": V(-0.2, -1, 0.2)})
    plant_left(pull, body, 0.36, 0.14, 0.22)
    step = dict(stand)
    step.update({"hips": V(0, 0.06 * ls, -0.20 * hh), "hips_rot": V(26, -6, 0), "chest_rot": V(30, -16, 0),
                 "head_rot": V(-12, 0, 0),
                 "foot_R": V(-0.02, -0.26, 0.0) * ls, "frot_R": V(4, -6, 0),
                 "foot_L": V(0.03, 0.30, 0.18) * ls, "frot_L": V(45, 6, 0),
                 "knee_L": V(0.2, -1, -0.4), "knee_R": V(-0.2, -1, 0.2)})
    plant_left(step, body, 0.22, 0.18, 0.52)
    rise = dict(stand)
    rise.update({"hips": V(0, 0.02 * ls, -0.05 * hh), "hips_rot": V(8, -6, 0), "chest_rot": V(10, -22, 0),
                 "foot_L": V(0.0, 0.08, 0.05) * ls, "frot_L": V(20, 6, 0)})
    return spline([(0.0, stand), (0.14, reach), (0.40, pull), (0.66, step), (0.84, rise), (1.0, stand)], t)


def c_vault(body, t):
    """Speed vault at a sprint: left hand on the top, legs swing over to the right side
    tucked, then the right foot reaches for the landing and the run carries on."""
    ls, hh = body.ls, body.hip_h
    run = clean(c_run(body, 0.0, SPRINT_SPEED_MPS * 15 / FPS))
    take = dict(run)
    take.update({"hips": V(0, 0.0, -0.04 * hh), "hips_rot": V(14, -6, 0), "chest_rot": V(24, -14, 0),
                 "foot_R": V(0.0, 0.04, 0.0) * ls, "frot_R": V(20, -4, 0),
                 "foot_L": V(0.0, 0.24, 0.12) * ls, "frot_L": V(40, 4, 0)})
    plant_left(take, body, 0.40, 0.18, 0.42)
    over = dict(run)
    over.update({"hips": V(-0.03 * ls, 0.0, 0.02), "hips_rot": V(12, -24, -16), "chest_rot": V(22, -26, -12),
                 "head_rot": V(-6, 6, 8),
                 "foot_L": V(-0.36, -0.10, 0.26) * ls, "foot_R": V(-0.40, 0.08, 0.20) * ls,
                 "frot_L": V(20, -30, -20), "frot_R": V(30, -36, -20),
                 "knee_L": V(-0.6, -0.8, 0.1), "knee_R": V(-0.7, -0.7, 0.1),
                 "stance_w": 0.8})
    plant_left(over, body, 0.20, 0.26, 0.62)
    reach = dict(run)
    reach.update({"hips": V(0, 0.0, -0.03 * hh), "hips_rot": V(6, -8, -4), "chest_rot": V(16, -12, -2),
                  "foot_R": V(0.0, -0.30, 0.06) * ls, "frot_R": V(-8, -4, 0),
                  "foot_L": V(0.0, 0.16, 0.24) * ls, "frot_L": V(50, 4, 0),
                  "knee_L": V(0.2, -1, -0.2)})
    return spline([(0.0, run), (0.18, take), (0.5, over), (0.78, reach), (1.0, run)], t)


def normed(fn):
    """One-shot sampled by progress 0..1 over the clip."""
    return lambda body, i, n: fn(body, i / n)


def looped(fn):
    return lambda body, i, n: fn(body, (i % n) / n)


def timed(fn):
    return lambda body, i, n: fn(body, i / FPS)


def moving(fn, speed, *extra):
    """Looping locomotion clip covering `speed` m/s of ground at 1x."""
    return lambda body, i, n: fn(body, (i % n) / n, speed * n / FPS, *extra)


# name, frame count (cycle length for loops), looping, pose function.
# Game speeds: walk 1.06, jog 5.6, sprint 8.6, crouch walk 2.73 m/s.
CLIPS = [
    ("rifleIdle", 80, True, looped(c_rifle_idle)),
    ("rifleAimHold", 90, True, looped(c_rifle_aim)),
    ("rifleWalk", 32, True, moving(c_walk, 1.06)),
    ("rifleWalkBack", 28, True, moving(c_walk_back, 1.06)),
    ("rifleWalkLeft", 20, True, moving(c_strafe, 1.06, 1.0)),
    ("rifleWalkRight", 20, True, moving(c_strafe, 1.06, -1.0)),
    ("rifleJog", 20, True, moving(c_jog, RUN_SPEED_MPS)),
    ("rifleJogBack", 18, True, moving(c_jog_back, 4.2)),
    ("rifleJogLeft", 20, True, moving(c_jog_side, 4.5, 1.0)),
    ("rifleJogRight", 20, True, moving(c_jog_side, 4.5, -1.0)),
    ("rifleRun", 15, True, moving(c_run, SPRINT_SPEED_MPS)),
    ("rifleCrouchIdle", 80, True, looped(c_crouch_idle)),
    ("rifleCrouchAim", 90, True, looped(c_crouch_aim)),
    ("rifleCrouchWalk", 16, True, moving(c_crouch_walk, 2.73)),
    ("rifleCrouchWalkBack", 16, True, moving(c_crouch_walk_back, 2.73)),
    ("rifleCrouchWalkLeft", 16, True, moving(c_crouch_walk_side, 2.73, 1.0)),
    ("rifleCrouchWalkRight", 16, True, moving(c_crouch_walk_side, 2.73, -1.0)),
    ("rifleReload", 66, False, timed(c_reload)),
    ("idle", 90, True, looped(c_idle)),
    ("walk", 32, True, moving(c_u_walk, 1.06)),
    ("walkBack", 28, True, moving(c_u_walk_back, 1.06)),
    ("walkLeft", 20, True, moving(c_u_strafe, 1.06, 1.0)),
    ("walkRight", 20, True, moving(c_u_strafe, 1.06, -1.0)),
    ("jog", 20, True, moving(c_u_jog, RUN_SPEED_MPS)),
    ("sprint", 15, True, moving(c_u_sprint, SPRINT_SPEED_MPS)),
    ("crouchIdle", 80, True, looped(c_u_crouch_idle)),
    ("crouchWalk", 16, True, moving(c_u_crouch_walk, 2.73)),
    ("crouchWalkBack", 16, True, moving(c_u_crouch_walk_back, 2.73)),
    ("crouchWalkLeft", 16, True, moving(c_u_crouch_walk_side, 2.73, 1.0)),
    ("crouchWalkRight", 16, True, moving(c_u_crouch_walk_side, 2.73, -1.0)),
    ("death", 36, False, timed(c_death)),
    # Pistol upper bodies; cycle lengths match the rifle clips whose legs they copy.
    ("pistolIdle", 80, True, looped(c_pistol_idle)),
    ("pistolAimHold", 90, True, looped(c_pistol_aim)),
    ("pistolCrouchIdle", 80, True, looped(c_pistol_crouch_idle)),
    ("pistolCrouchAim", 90, True, looped(c_pistol_crouch_aim)),
    # Movement actions (2026-12-11).
    ("rifleSlide", 40, True, looped(c_slide)),
    ("rifleMantle", 24, False, normed(c_mantle)),
    ("rifleVault", 18, False, normed(c_vault)),
    ("rifleWallKick", 12, False, normed(c_wall_kick)),
    ("rifleLand", 10, False, normed(c_land)),
]
RIFLE_FREE_CLIPS = {"idle", "walk", "walkBack", "walkLeft", "walkRight", "jog", "sprint", "crouchIdle",
                    "crouchWalk", "crouchWalkBack", "crouchWalkLeft", "crouchWalkRight"}
PISTOL_CLIPS = {"pistolIdle", "pistolAimHold", "pistolCrouchIdle", "pistolCrouchAim"}


# ----------------------------------------------------------------------------- solver

def rifle_axes(p):
    b = p["rifle_B"].normalized()
    u = p["rifle_U"]
    u = (u - b * u.dot(b)).normalized()
    return b, u, b.cross(u)


def rifle_grip_turn(b, u, r):
    """The rifle grip turn (RIFLE_GRIP_RISE, then RIFLE_GRIP_ROLL) as a world rotation,
    from the rifle axes: about the grip centre, applied to the base grip's hand."""
    g = (b * math.sin(GRIP_RAKE) + u * math.cos(GRIP_RAKE)).normalized()
    return (Matrix.Rotation(math.radians(RIFLE_GRIP_ROLL), 3, g)
            @ Matrix.Rotation(math.radians(RIFLE_GRIP_RISE), 3, r))


def rh_on_rifle(p):
    b, u, r = rifle_axes(p)
    lat = u * math.cos(GRIP_RAKE) + b * math.sin(GRIP_RAKE)
    d = b * math.cos(GRIP_RAKE) - u * math.sin(GRIP_RAKE)
    n = -d.cross(lat)
    if not p.get("pistol"):
        turn = rifle_grip_turn(b, u, r)
        d, n = turn @ d, turn @ n
    return p["rifle_G"] - d * GRIP_ALONG_FINGERS - n * GRIP_OFF_PALM, d, n


def lh_on_rifle(p):
    b, u, r = rifle_axes(p)
    contact = p["rifle_G"] + b * HANDGUARD_FWD + u * HANDGUARD_UP
    roll, fwd = math.radians(HANDGUARD_PALM_ROLL), math.radians(HANDGUARD_FINGERS_FWD)
    n = r * math.sin(roll) + u * math.cos(roll)
    across = r * math.cos(roll) - u * math.sin(roll)
    d = across * math.cos(fwd) + b * math.sin(fwd)
    return contact - d * 0.075 - n * 0.02, d, n


def lh_on_pistol(p):
    """Support hand of the pistol convention: palm on the left of the grip, facing the
    weapon's right, fingers canted forward and down round the right hand's fingers."""
    b, u, r = rifle_axes(p)
    contact = p["rifle_G"] - r * PISTOL_SUPPORT_SIDE + b * PISTOL_SUPPORT_FWD - u * PISTOL_SUPPORT_DOWN
    c = math.radians(PISTOL_SUPPORT_CANT)
    d = b * math.cos(c) - u * math.sin(c)
    n = (r * 0.96 + u * 0.12 - b * 0.1).normalized()
    return contact - d * 0.075 - n * 0.02, d, n


def spine_rot(p, r_h, r_c):
    """Spine sits 30% of the way from hips to chest. Pistol clips keep the Spine of the
    rifle clip they overlay ("spine_chest"), so the game's upper-body split (Spine1 and
    up from this clip, Spine from the legs clip) gives the chest this clip authors."""
    if "spine_chest" in p:
        return slerp_m(r_h, eul(p["spine_chest"]), 0.3)
    return slerp_m(r_h, r_c, 0.3)


def chest_and_head(body, p):
    """World position of the chest centre (shoulder midpoint) and the head joint, exactly
    as solve() poses the spine (hip drop excluded: it moves both the same)."""
    h, par = body.head, body.parent
    r_h, r_c, r_hd = eul(p["hips_rot"]), eul(p["chest_rot"]), eul(p["head_rot"])
    rd = {"Hips": r_h, "Spine": spine_rot(p, r_h, r_c), "Spine1": slerp_m(r_h, r_c, 0.65),
          "Spine2": r_c, "Neck": slerp_m(r_c, r_hd, 0.5), "Head": r_hd}
    pos = {"Hips": h["Hips"] + p["hips"]}
    for name in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
        pos[name] = pos[par[name]] + rd[par[name]] @ (h[name] - h[par[name]])
    c_world = pos["Spine2"] + r_c @ (body.c_rest - h["Spine2"])
    return c_world, pos["Head"], r_hd


def solve(body, p, stats=None):
    """Pose description -> ({bone: world rotation delta from rest}, hips world offset)."""
    h, par = body.head, body.parent
    Rd, pos = {}, {}
    r_h, r_c, r_hd = eul(p["hips_rot"]), eul(p["chest_rot"]), eul(p["head_rot"])
    ident = Matrix.Identity(3)
    for name in body.order:            # bones above Hips (MPFB "Root") stay at rest
        if name == "Hips":
            break
        Rd[name], pos[name] = ident, h[name].copy()
    pos["Hips"] = h["Hips"] + p["hips"]
    Rd["Hips"] = r_h
    Rd["Spine"] = spine_rot(p, r_h, r_c)
    Rd["Spine1"] = slerp_m(r_h, r_c, 0.65)
    Rd["Spine2"] = r_c
    Rd["Neck"] = slerp_m(r_c, r_hd, 0.5)
    Rd["Head"] = r_hd

    def fk(name):
        pos[name] = pos[par[name]] + Rd[par[name]] @ (h[name] - h[par[name]])
        return pos[name]
    for name in ("Spine", "Spine1", "Spine2", "Neck", "Head"):
        fk(name)
    c_world = pos["Spine2"] + r_c @ (body.c_rest - h["Spine2"])
    r_f = slerp_m(ident, r_c, max(0.0, min(1.0, p["follow"])))
    hands = {"Left": lh_on_pistol(p) if p.get("pistol") else lh_on_rifle(p), "Right": rh_on_rifle(p)}

    for side, sg, key in (("Left", 1.0, "L"), ("Right", -1.0, "R")):
        # ---- arm
        w = p["lh_w" if sg > 0 else "rh_w"]
        on = hands[side]
        tgt = (c_world + r_f @ on[0]) * w + (c_world + r_c @ p["h_pos_" + key]) * (1 - w)
        d = ((r_f @ on[1]) * w + (r_c @ p["h_d_" + key]) * (1 - w)).normalized()
        n = ((r_f @ on[2]) * w + (r_c @ p["h_n_" + key]) * (1 - w)).normalized()
        tgt.z = max(tgt.z, 0.035)
        clav = side + "Shoulder"
        fk(clav)
        ch = body.arm[side]
        sj0 = pos[clav] + r_c @ (h[side + "Arm"] - h[clav])
        v = r_c.transposed() @ (tgt - sj0)
        reach = ch["l1"] + ch["l2"]
        prot = max(-8.0, min(24.0, -v.y / reach * 26.0))
        elev = max(-4.0, min(16.0, v.z / reach * 16.0)) + p["shrug"]
        Rd[clav] = r_c @ rot("Z", -sg * prot) @ rot("Y", -sg * elev)
        sj = fk(side + "Arm")
        pole = r_c @ p["elbow_" + key]
        elbow, wrist, hinge, gap = two_bone(sj, tgt, ch["l1"], ch["l2"], pole)
        if elbow.z < 0.12:      # keep the elbow off the floor (falls, lying): swing it upwards
            pole = pole.normalized() + UP * (2.5 * (0.12 - elbow.z) / 0.12)
            elbow, wrist, hinge, gap = two_bone(sj, tgt, ch["l1"], ch["l2"], pole)
        if stats is not None:
            stats["arm_gap"] = max(stats.get("arm_gap", 0.0), gap)
            if gap > 0.005 and os.environ.get("GT_ANIM_DEBUG"):
                log(TAG, f"  overreach {side} arm {gap:.3f} m at frame {stats.get('frame')}")
            if stats.get("frame") == 0 and os.environ.get("GT_ANIM_DEBUG"):
                log(TAG, f"  {side} arm at {(tgt - sj).length / reach:.0%} of reach, elbow "
                         f"{math.degrees((elbow - sj).angle(wrist - elbow)):.0f} deg bent")
        Rd[side + "Arm"] = frame(elbow - sj, hinge) @ ch["f1"].transposed()
        r_fore = frame(wrist - elbow, hinge) @ ch["f2"].transposed()
        hd = body.hand[side]
        r_hand = Body.hand_frame(sg, d, n) @ hd["frame"].transposed()
        q = (r_fore.transposed() @ r_hand).to_quaternion()
        twist = 2.0 * math.atan2(Vector(q[1:]).dot(ch["fdir"]), q.w)
        twist = (twist + math.pi) % (2 * math.pi) - math.pi
        Rd[side + "ForeArm"] = r_fore @ Matrix.Rotation(twist * 0.5, 3, ch["fdir"])
        Rd[side + "Hand"] = r_hand
        pos[side + "ForeArm"], pos[side + "Hand"] = elbow, wrist
        curl = p["curl_" + key]
        for f in FINGERS:
            fd = hd["fing"][f]
            base = curl[0] if f == "Index" else curl[1]
            total = 0.0
            # The trigger finger can swing sideways in the palm plane, towards the thumb.
            r_fing = r_hand
            if f == "Index" and p["idx_up_" + key]:
                r_fing = r_hand @ Matrix.Rotation(math.radians(sg * p["idx_up_" + key]), 3, hd["n"])
            for i, k in enumerate((1.0, 1.15, 0.7)):
                total += base * k
                ang = total - fd["rest_curl"][i]
                Rd[f"{side}Hand{f}{i + 1}"] = r_fing @ Matrix.Rotation(math.radians(ang), 3, fd["axis"])
        r_opp = Matrix.Rotation(math.radians(curl[2]), 3, hd["thumb_opp"])
        Rd[side + "HandThumb1"] = r_hand @ r_opp
        Rd[side + "HandThumb2"] = r_hand @ r_opp @ Matrix.Rotation(math.radians(curl[3]), 3, hd["thumb_flex"])
        Rd[side + "HandThumb3"] = r_hand @ r_opp @ Matrix.Rotation(math.radians(curl[3] * 1.9), 3, hd["thumb_flex"])

        # ---- leg
        fp, fr = p["foot_" + key], p["frot_" + key]
        r_foot = eul(fr)
        ft = body.foot[side]
        heel, ball = r_foot @ ft["heel"], r_foot @ ft["ball"]
        wb = smooth(0.5 + (heel.z - ball.z) / 0.02)
        corr = (ft["heel"] - heel) * (1 - wb) + (ft["ball"] - ball) * wb
        ankle = V(sg * body.hip_x * p["stance_w"] + fp.x + corr.x, h[side + "Foot"].y + fp.y + corr.y,
                  fp.z - min(heel.z, ball.z))
        hip = fk(side + "UpLeg")
        lg = body.leg[side]
        knee, ankle_c, hinge, gap = two_bone(hip, ankle, lg["l1"], lg["l2"], p["knee_" + key])
        if stats is not None:
            stats["leg_gap"] = max(stats.get("leg_gap", 0.0), gap)
            need = (lg["l1"] + lg["l2"]) * 0.992
            horiz = math.hypot(ankle.x - hip.x, ankle.y - hip.y)
            if horiz < need:
                stats["drop"] = max(stats.get("drop", 0.0), (hip.z - ankle.z) - math.sqrt(need * need - horiz * horiz))
        Rd[side + "UpLeg"] = frame(knee - hip, hinge) @ lg["f1"].transposed()
        Rd[side + "Leg"] = frame(ankle_c - knee, hinge) @ lg["f2"].transposed()
        Rd[side + "Foot"] = r_foot
        toe = p.get("toe_" + key)      # explicit toe bend (slide); otherwise flatten the toes on a toe-off
        if toe is not None:
            Rd[side + "ToeBase"] = r_foot @ rot("X", toe)
        else:
            Rd[side + "ToeBase"] = r_foot @ rot("X", -fr[0] * 0.85) if fr[0] > 0 else r_foot
    for name in body.order:
        if name not in Rd:
            Rd[name] = Rd[par[name]] if par[name] else ident
    return Rd, p["hips"]


def bake_clip(arm, body, name, n, loop, fn):
    """Evaluate fn on frames 0..n, solve, and key quaternions (and Hips location)."""
    poses = [fn(body, (0 if (loop and i == n) else i), n) for i in range(n + 1)]
    # Constant hip drop so no stance leg is asked to over-extend (keeps hips motion smooth).
    stats = {}
    for p in poses:
        solve(body, p, stats)
    drop = max(0.0, stats.get("drop", 0.0))
    if name == "death" or name in ACTION_CLIPS:
        drop = 0.0
    loco = poses[0].get("_loco")
    if "_max_drop" in poses[0]:
        drop = min(drop, poses[0]["_max_drop"])
    stats = {}
    act = bpy.data.actions.new(name)
    act.use_fake_user = True
    arm.animation_data_create()
    arm.animation_data.action = act
    prev = {}
    pbones = arm.pose.bones
    for i, p in enumerate(poses):
        if drop:
            p = dict(p)
            p["hips"] = p["hips"] + V(0, 0, -drop)
        stats["frame"] = i
        Rd, hips_off = solve(body, p, stats)
        for bname in body.order:
            pb = pbones[bname]
            rest = body.rest[bname]
            rdp = Rd[body.parent[bname]] if body.parent[bname] else Matrix.Identity(3)
            q = (rest.transposed() @ rdp.transposed() @ Rd[bname] @ rest).to_quaternion()
            if bname in prev and prev[bname].dot(q) < 0.0:
                q.negate()
            prev[bname] = q
            pb.rotation_quaternion = q
            pb.keyframe_insert("rotation_quaternion", frame=i, group=bname)
            if bname == "Hips":
                pb.location = rest.transposed() @ hips_off
                pb.keyframe_insert("location", frame=i, group=bname)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "LINEAR"
    # A looping clip must close exactly, quaternion sign included.
    closed = True
    if loop:
        for fc in act.fcurves:
            a, b = fc.keyframe_points[0].co[1], fc.keyframe_points[-1].co[1]
            if abs(a - b) > 1e-5:
                closed = False
    info = {"name": name, "frames": n + 1, "duration_s": round(n / FPS, 3), "loop": loop,
            "loop_closed": closed if loop else None,
            "rifle": name not in RIFLE_FREE_CLIPS and name not in PISTOL_CLIPS,
            "pistol": name in PISTOL_CLIPS,
            "natural_speed_mps": None, "footsteps": [],
            "hip_drop_m": round(drop, 4),
            "max_arm_overreach_m": round(stats.get("arm_gap", 0.0), 4),
            "max_leg_overreach_m": round(stats.get("leg_gap", 0.0), 4)}
    if loco:
        info.update(locomotion_info(loco, n / FPS))
    return act, info


def locomotion_info(loco, seconds):
    """Ground speed, step length, cadence and heel-strike times of a gait() clip."""
    duty = loco["duty"]
    if loco["reverse"]:     # time runs backwards: a foot lands where its stance used to end
        steps = [("left", (1.0 - duty) % 1.0), ("right", (0.5 - duty) % 1.0)]
    else:
        steps = [("left", 0.0), ("right", 0.5)]
    dx, dy = loco["direction"]
    if loco["reverse"]:
        dx, dy = -dx, -dy
    move = "left" if dx > 0.5 else "right" if dx < -0.5 else "forward" if dy < 0 else "back"
    return {
        "natural_speed_mps": round(loco["travel"] / seconds, 3),
        "move_direction": move,
        "stride_length_m": round(loco["travel"], 3),
        "step_length_m": round(loco["travel"] / 2.0, 3),
        "cadence_steps_per_min": round(120.0 / seconds, 1),
        "stance_fraction": duty,
        "footsteps": [{"foot": f, "t": round(t, 4)} for f, t in sorted(steps, key=lambda x: x[1])],
    }


def lowest_point(arm, built):
    """Lowest skinned-mesh vertex over each clip (sampled), to catch feet under the floor."""
    scene = bpy.context.scene
    meshes = [m for m in skinned_meshes(arm) if not m.name.endswith("_LOD1")]
    for act, info in built:
        assign_action(arm, act)
        low = math.inf
        n = info["frames"] - 1
        for f in sorted({round(n * k / 12) for k in range(13)}):
            scene.frame_set(f)
            dg = bpy.context.evaluated_depsgraph_get()
            for m in meshes:
                ev = m.evaluated_get(dg)
                me = ev.to_mesh()
                mw = ev.matrix_world
                zmin, vi = min(((mw @ v.co).z, v.index) for v in me.vertices)
                if zmin < low:
                    low = zmin
                    if os.environ.get("GT_ANIM_DEBUG") and zmin < -0.015:
                        g = max(m.data.vertices[vi].groups, key=lambda x: x.weight)
                        log(TAG, f"  {info['name']} frame {f}: lowest {zmin:.3f} on {m.vertex_groups[g.group].name}")
                ev.to_mesh_clear()
        info["lowest_mesh_z_m"] = round(low, 3) if meshes else None


def assign_action(arm, act):
    ad = arm.animation_data
    ad.action = act
    if hasattr(ad, "action_slot") and ad.action_slot is None and len(act.slots):
        ad.action_slot = act.slots[0]


# ----------------------------------------------------------------------------- previews

def box(name, lo, hi, mat):
    import bmesh
    me = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts:
        v.co = Vector(((lo[i] + hi[i]) / 2 + v.co[i] * (hi[i] - lo[i]) for i in range(3)))
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    return me


def make_proxy_rifle():
    """Preview-only stand-in, in rifle axes: x = barrel, y = weapon right, z = weapon up,
    origin at the grip centre. Never exported."""
    import bmesh
    mat = bpy.data.materials.new("gt_preview_rifle")
    mat.diffuse_color = (0.05, 0.05, 0.06, 1)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.04, 0.05, 0.07, 1)
    parts = [
        ((-0.06, -0.022, 0.035), (0.46, 0.022, 0.105)),    # receiver + handguard
        ((0.46, -0.01, 0.06), (0.70, 0.01, 0.08)),         # barrel
        ((-0.27, -0.018, 0.0), (-0.06, 0.018, 0.09)),      # stock
        ((-0.035, -0.015, -0.07), (0.015, 0.015, 0.04)),   # grip
        ((0.07, -0.013, -0.15), (0.125, 0.013, 0.04)),     # magazine
        ((0.02, -0.006, 0.105), (0.10, 0.006, 0.135)),     # sight
    ]
    bm = bmesh.new()
    for lo, hi in parts:
        tmp = box("tmp", lo, hi, mat)
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    me = bpy.data.meshes.new("gt_preview_rifle")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new("gt_preview_rifle", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def make_proxy_pistol():
    """Preview-only pistol stand-in, in the same axes as make_proxy_rifle. Never exported."""
    import bmesh
    mat = bpy.data.materials.new("gt_preview_pistol")
    mat.use_nodes = True
    mat.node_tree.nodes.get("Principled BSDF").inputs["Base Color"].default_value = (0.04, 0.05, 0.07, 1)
    parts = [
        ((-0.045, -0.013, 0.030), (0.150, 0.013, 0.072)),   # slide
        ((-0.035, -0.015, -0.085), (0.020, 0.015, 0.032)),  # grip
        ((0.020, -0.005, -0.005), (0.065, 0.005, 0.030)),   # trigger guard
        ((0.138, -0.003, 0.072), (0.146, 0.003, PISTOL_SIGHT_UP + 0.004)),   # front sight
        ((-0.040, -0.009, 0.072), (-0.030, 0.009, PISTOL_SIGHT_UP + 0.004)),  # rear sight
    ]
    bm = bmesh.new()
    for lo, hi in parts:
        tmp = box("tmp", lo, hi, mat)
        bm.from_mesh(tmp)
        bpy.data.meshes.remove(tmp)
    me = bpy.data.meshes.new("gt_preview_pistol")
    bm.to_mesh(me)
    bm.free()
    me.materials.append(mat)
    ob = bpy.data.objects.new("gt_preview_pistol", me)
    bpy.context.scene.collection.objects.link(ob)
    return ob


def rifle_local_matrix(body, turned=False):
    """Gun frame relative to the RightHand bone (4x4, bone-local): the base grip (pistol
    clips), or turned=True the rifle clips' grip (rifle_grip_turn about the grip centre)."""
    hd = body.hand["Right"]
    d, lat, n = hd["d"], hd["l"], hd["n"]
    b = d * math.cos(GRIP_RAKE) + lat * math.sin(GRIP_RAKE)
    u = lat * math.cos(GRIP_RAKE) - d * math.sin(GRIP_RAKE)
    r = b.cross(u)
    head = body.head["RightHand"]
    grip = d * GRIP_ALONG_FINGERS + n * GRIP_OFF_PALM
    basis = Matrix((b, r, u)).transposed()
    if turned:
        # The hand turned by T about the grip centre: in the hand's frame the grip centre
        # stays put and the gun is turned by T^-1 (weapon-visuals.ts createWeaponHandAttach).
        basis = rifle_grip_turn(b, u, r).inverted() @ basis
    world = basis.to_4x4()
    world.translation = head + grip
    rest = body.rest["RightHand"].to_4x4()
    rest.translation = head
    return rest.inverted() @ world


def render_previews(arm, body, built, outdir, tag, views, engine, tile=(300, 360), cols=5, rows=4):
    import numpy as np
    os.makedirs(outdir, exist_ok=True)
    scene = bpy.context.scene
    scene.render.engine = engine
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.film_transparent = False
    scene.view_settings.view_transform = "Standard"
    old_world = scene.world
    world = bpy.data.worlds.new("gt_preview_world")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    bg.inputs[0].default_value = (0.62, 0.66, 0.72, 1)
    bg.inputs[1].default_value = 0.8
    for ob in scene.objects:
        if ob.type == "MESH" and ob.name.endswith("_LOD1"):
            ob.hide_render = True
        if ob.type in {"LIGHT", "CAMERA"}:
            ob.hide_render = True
    sun = bpy.data.objects.new("gt_preview_sun", bpy.data.lights.new("gt_preview_sun", "SUN"))
    sun.data.energy = 3.0
    sun.rotation_euler = (math.radians(50), 0, math.radians(-30))
    scene.collection.objects.link(sun)
    fmat = bpy.data.materials.new("gt_preview_floor")
    fmat.use_nodes = True
    fmat.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = (0.32, 0.33, 0.35, 1)
    floor = bpy.data.objects.new("gt_preview_floor", box("gt_preview_floor", (-3, -3, -0.02), (3, 3, 0.0), fmat))
    scene.collection.objects.link(floor)
    rifle = make_proxy_rifle()
    pistol = make_proxy_pistol()
    rifle_local = rifle_local_matrix(body, turned=True)
    pistol_local = rifle_local_matrix(body)
    cam = bpy.data.objects.new("gt_preview_cam", bpy.data.cameras.new("gt_preview_cam"))
    cam.data.type = "ORTHO"
    scene.collection.objects.link(cam)
    scene.camera = cam
    cam_dirs = {"fr": V(-0.62, -1.0, 0.28), "fl": V(0.62, -1.0, 0.28), "side": V(-1, 0, 0.05),
                "front": V(0, -1, 0.1), "top": V(0.0, -0.3, 1.0)}
    tile_path = os.path.join(outdir, f"_tile_{tag}.png")
    sheets = []
    per_sheet = rows
    # First-person check ("fp"): a 90-degree camera at the eyes, looking straight ahead.
    head_rest = body.rest["Head"].to_4x4()
    head_rest.translation = body.head["Head"]
    eye_local = head_rest.inverted() @ (body.head["Head"] + V(0, -0.085, 0.085) * (body.hip_h / 0.97))
    for view in views:
        fp = view == "fp"
        zoom = view.endswith("+")          # "fr+" = upper-body close-up
        tw, th = (480, 270) if fp else tile
        scene.render.resolution_x, scene.render.resolution_y = tw, th
        if fp:
            cam.data.type = "PERSP"
            cam.data.sensor_fit = "HORIZONTAL"
            cam.data.angle = math.radians(90.0)
            cam.data.clip_start = 0.10
            cam.rotation_euler = FWD.to_track_quat("-Z", "Y").to_euler()
        else:
            cam.data.type = "ORTHO"
            cam.data.clip_start = 0.1
            dvec = cam_dirs[view.rstrip("+")].normalized()
            cam.data.ortho_scale = 1.0 if zoom else 2.1
            cam.location = V(0, -0.1 if zoom else 0, 1.22 if zoom else 0.93) * (body.hip_h / 0.97) + dvec * 6.0
            cam.rotation_euler = (-dvec).to_track_quat("-Z", "Y").to_euler()
        for s0 in range(0, len(built), per_sheet):
            group = built[s0:s0 + per_sheet]
            sheet = np.zeros((th * len(group), tw * cols, 4), dtype=np.float32)
            for row, (act, info) in enumerate(group):
                n = info["frames"] - 1
                frames = [round(n * k / cols) for k in range(cols)] if info["loop"] else \
                    [round(n * k / (cols - 1)) for k in range(cols)]
                assign_action(arm, act)
                rifle.hide_render = info["name"] in RIFLE_FREE_CLIPS or info["name"] in PISTOL_CLIPS
                pistol.hide_render = info["name"] not in PISTOL_CLIPS
                for col, f in enumerate(frames):
                    scene.frame_set(f)
                    bpy.context.view_layer.update()
                    rifle.matrix_world = arm.matrix_world @ arm.pose.bones["RightHand"].matrix @ rifle_local
                    pistol.matrix_world = arm.matrix_world @ arm.pose.bones["RightHand"].matrix @ pistol_local
                    if fp:
                        cam.location = arm.matrix_world @ arm.pose.bones["Head"].matrix @ eye_local
                    scene.render.filepath = tile_path
                    bpy.ops.render.render(write_still=True)
                    img = bpy.data.images.load(tile_path, check_existing=False)
                    px = np.empty(tw * th * 4, dtype=np.float32)
                    img.pixels.foreach_get(px)
                    bpy.data.images.remove(img)
                    y0 = th * (len(group) - 1 - row)
                    sheet[y0:y0 + th, col * tw:(col + 1) * tw, :] = px.reshape(th, tw, 4)
            names = "+".join(i["name"] for _a, i in group)
            out = os.path.join(outdir, f"{tag}_{view.replace('+', 'zoom')}_{s0 // per_sheet + 1}.png")
            img = bpy.data.images.new("gt_sheet", tw * cols, th * len(group), alpha=False)
            img.pixels.foreach_set(sheet.ravel())
            img.filepath_raw = out
            img.file_format = "PNG"
            img.save()
            bpy.data.images.remove(img)
            sheets.append({"path": out.replace("\\", "/"), "rows": [i["name"] for _a, i in group]})
            log(TAG, f"preview {out}  rows: {names}")
    if os.path.exists(tile_path):
        os.remove(tile_path)
    for ob in (sun, floor, rifle, pistol, cam):
        bpy.data.objects.remove(ob, do_unlink=True)
    scene.world = old_world
    bpy.data.worlds.remove(world)
    return sheets


# ----------------------------------------------------------------------------- export

def strip_glb_channels(path):
    """Drop every translation channel except Hips' and every scale channel from the GLB
    (the exporter samples full TRS per bone). Rewrites the JSON chunk only."""
    import struct
    with open(path, "rb") as fh:
        data = fh.read()
    magic, version, _length = struct.unpack_from("<III", data, 0)
    jlen, _jtype = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20:20 + jlen].decode("utf-8"))
    rest = data[20 + jlen:]
    nodes = gltf["nodes"]
    removed = 0
    for anim in gltf.get("animations", []):
        keep = []
        for ch in anim["channels"]:
            path_ = ch["target"]["path"]
            node = nodes[ch["target"]["node"]]["name"]
            if path_ == "scale" or (path_ == "translation" and node != "Hips"):
                removed += 1
                continue
            keep.append(ch)
        used = sorted({c["sampler"] for c in keep})
        remap = {old: new for new, old in enumerate(used)}
        anim["samplers"] = [anim["samplers"][i] for i in used]
        for c in keep:
            c["sampler"] = remap[c["sampler"]]
        anim["channels"] = keep
    # Rebuild the binary chunk with only the accessors that are still referenced.
    blen, _btype = struct.unpack_from("<II", rest, 0)
    blob = rest[8:8 + blen]
    used_acc = set()
    for anim in gltf.get("animations", []):
        for smp in anim["samplers"]:
            used_acc.update((smp["input"], smp["output"]))
    for skin in gltf.get("skins", []):
        if "inverseBindMatrices" in skin:
            used_acc.add(skin["inverseBindMatrices"])
    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            used_acc.update(prim.get("attributes", {}).values())
            if "indices" in prim:
                used_acc.add(prim["indices"])
    acc_map, view_map, new_acc, new_views, new_blob = {}, {}, [], [], bytearray()
    for old in sorted(used_acc):
        acc = dict(gltf["accessors"][old])
        vi = acc["bufferView"]
        if vi not in view_map:
            view = dict(gltf["bufferViews"][vi])
            start = view.get("byteOffset", 0)
            new_blob += b"\x00" * ((4 - len(new_blob) % 4) % 4)
            view["byteOffset"] = len(new_blob)
            new_blob += blob[start:start + view["byteLength"]]
            view_map[vi] = len(new_views)
            new_views.append(view)
        acc["bufferView"] = view_map[vi]
        acc_map[old] = len(new_acc)
        new_acc.append(acc)
    for anim in gltf.get("animations", []):
        for smp in anim["samplers"]:
            smp["input"], smp["output"] = acc_map[smp["input"]], acc_map[smp["output"]]
    for skin in gltf.get("skins", []):
        if "inverseBindMatrices" in skin:
            skin["inverseBindMatrices"] = acc_map[skin["inverseBindMatrices"]]
    for mesh in gltf.get("meshes", []):
        for prim in mesh["primitives"]:
            prim["attributes"] = {k: acc_map[v] for k, v in prim.get("attributes", {}).items()}
            if "indices" in prim:
                prim["indices"] = acc_map[prim["indices"]]
    new_blob += b"\x00" * ((4 - len(new_blob) % 4) % 4)
    gltf["accessors"], gltf["bufferViews"] = new_acc, new_views
    gltf["buffers"] = [{"byteLength": len(new_blob)}]
    rest = struct.pack("<II", len(new_blob), 0x004E4942) + bytes(new_blob)
    js = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    js += b" " * ((4 - len(js) % 4) % 4)
    out = struct.pack("<III", magic, version, 12 + 8 + len(js) + len(rest)) + struct.pack("<II", len(js), 0x4E4F534A) + js + rest
    with open(path, "wb") as fh:
        fh.write(out)
    return removed


def export_glb(arm, built, path):
    scene = bpy.context.scene
    for ob in list(bpy.data.objects):
        if ob is not arm:
            bpy.data.objects.remove(ob, do_unlink=True)
    arm.hide_set(False)
    arm.hide_viewport = False
    ad = arm.animation_data
    ad.action = None
    for tr in list(ad.nla_tracks):
        ad.nla_tracks.remove(tr)
    for pb in arm.pose.bones:
        pb.matrix_basis = Matrix.Identity(4)
    last = 1
    for act, info in built:
        tr = ad.nla_tracks.new()
        tr.name = info["name"]
        strip = tr.strips.new(info["name"], 0, act)
        strip.name = info["name"]
        last = max(last, info["frames"] - 1)
    scene.frame_start, scene.frame_end = 0, last
    bpy.ops.object.select_all(action="DESELECT")
    arm.select_set(True)
    bpy.context.view_layer.objects.active = arm
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path, export_format="GLB", use_selection=True,
        export_animations=True, export_animation_mode="ACTIONS", export_force_sampling=True,
        export_frame_step=1, export_frame_range=False, export_anim_slide_to_zero=True,
        export_optimize_animation_size=False, export_optimize_animation_keep_anim_armature=True,
        export_anim_single_armature=True, export_reset_pose_bones=True,
        export_morph=False, export_skins=True, export_def_bones=False,
        export_yup=True, export_apply=False, export_materials="NONE",
        export_cameras=False, export_lights=False, export_extras=False,
    )
    return strip_glb_channels(path)


# ----------------------------------------------------------------------------- main

def parse_args():
    import argparse
    ap = argparse.ArgumentParser(prog="make_anims.py")
    ap.add_argument("--blend", help="body .blend to open (default: the file already open)")
    ap.add_argument("--out", default=DEFAULT_OUT)
    ap.add_argument("--tag", help="body tag in the file name (noedge, swat)")
    ap.add_argument("--sex", choices=["m", "f"])
    ap.add_argument("--clips", help="comma-separated subset (for previews; exports are always complete)")
    ap.add_argument("--preview", help="directory for contact sheets (EEVEE)")
    ap.add_argument("--views", default="fr,fl")
    ap.add_argument("--engine", default="BLENDER_EEVEE_NEXT")
    ap.add_argument("--tile", default="300x360", help="preview tile size in pixels, WxH")
    ap.add_argument("--cols", type=int, default=5, help="frames per clip in the contact sheet")
    ap.add_argument("--rows", type=int, default=4, help="clips per contact sheet")
    ap.add_argument("--no-export", action="store_true")
    return ap.parse_args(script_args())


def main():
    args = parse_args()
    if args.blend:
        bpy.ops.wm.open_mainfile(filepath=args.blend)
    stem = os.path.splitext(os.path.basename(bpy.data.filepath))[0]
    sex, tag = KNOWN_BODIES.get(stem, (None, stem))
    sex, tag = args.sex or sex, args.tag or tag
    arm = bpy.data.objects.get("gt_rig")
    if arm is None or arm.type != "ARMATURE":
        raise RuntimeError("No armature named gt_rig in this file")
    if sex is None:
        names = [m.name for m in skinned_meshes(arm)]
        sex = "m" if any(n.startswith("gt_m_") for n in names) else "f"
    scene = bpy.context.scene
    scene.render.fps, scene.render.fps_base = FPS, 1.0
    for pb in arm.pose.bones:
        pb.rotation_mode = "QUATERNION"
        pb.matrix_basis = Matrix.Identity(4)
    arm.data.pose_position = "POSE"
    if arm.animation_data:
        arm.animation_data_clear()
    body = Body(arm)
    log(TAG, f"{stem}: {len(arm.data.bones)} bones, leg {body.leg_len:.3f} m, arm {body.arm_len:.3f} m, "
             f"hips {body.hip_h:.3f} m")

    wanted = set(args.clips.split(",")) if args.clips else None
    if wanted and not args.no_export:
        log(TAG, "--clips given: skipping the export (exports always hold every clip)")
        args.no_export = True
    built = []
    for name, n, loop, fn in CLIPS:
        if wanted and name not in wanted:
            continue
        built.append(bake_clip(arm, body, name, n, loop, fn))
    lowest_point(arm, built)
    log(TAG, f"{'clip':<21} {'frames':>6} {'sec':>6}  loop  closed  {'m/s':>5}  {'spm':>5}  hipdrop  arm-over  "
             f"leg-over  lowest-z")
    for _act, i in built:
        spd = i["natural_speed_mps"]
        log(TAG, f"{i['name']:<21} {i['frames']:>6} {i['duration_s']:>6.3f}  {'yes' if i['loop'] else 'no ':<4}  "
                 f"{'-' if i['loop_closed'] is None else ('yes' if i['loop_closed'] else 'NO'):<6}  "
                 f"{'-' if spd is None else format(spd, '.2f'):>5}  "
                 f"{format(i['cadence_steps_per_min'], '.0f') if spd is not None else '-':>5}  "
                 f"{i['hip_drop_m']:>7.3f}  {i['max_arm_overreach_m']:>8.3f}  {i['max_leg_overreach_m']:>8.3f}  "
                 f"{i['lowest_mesh_z_m']}")
    conv = body.right_hand_convention()
    log(TAG, f"RightHand bone-local weapon frame: {json.dumps(conv)}")

    sheets = []
    if args.preview:
        sheets = render_previews(arm, body, built, args.preview, f"gt_{sex}_anims_{tag}",
                                 [v for v in args.views.split(",") if v], args.engine,
                                 tuple(int(x) for x in args.tile.split("x")), args.cols, args.rows)
    if not args.no_export:
        path = os.path.join(args.out, f"gt_{sex}_anims_{tag}.glb").replace("\\", "/")
        removed = export_glb(arm, built, path)
        report = {"file": os.path.basename(path), "source": stem, "fps": FPS,
                  "bones": len(arm.data.bones), "clips": [i for _a, i in built],
                  "right_hand_weapon_frame": conv,
                  "rifle_grip_turn_deg": {"rise": RIFLE_GRIP_RISE, "roll": RIFLE_GRIP_ROLL},
                  "previews": sheets}
        with open(os.path.splitext(path)[0] + ".report.json", "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=2)
        log(TAG, f"exported {path} ({os.path.getsize(path) / 1024:.0f} KB, {len(built)} clips, "
                 f"{removed} non-Hips translation/scale channels stripped)")
    log(TAG, "done")


if __name__ == "__main__":
    try:
        main()
    except Exception as exc:  # noqa: BLE001
        import traceback
        traceback.print_exc()
        log(TAG, f"FAILED: {exc}")
        if bpy.app.background:
            sys.exit(1)
