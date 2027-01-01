"""Works out how a gt_rig body stands at ease with empty hands, and writes it for the game.

Every number is authored here; nothing is read from an animation file. Keep it so: the
animation packs this project once had may not be used with AI.

The two bodies have different bone rolls and proportions, so the stand is described
rig-independently (chest lean, wrist targets, elbow and knee poles, finger curls) and
solved per body: an analytic two-bone IK and anatomical frames built from the rest joint
positions give world-space turns, which are written as the bones' own turns in the
convention of a GLB. The opened .blend is never saved.

Usage (terminal, once for both bodies):
    blender --background --python scripts/blender/make_stand.py --
        [--bodies D:/claude/greytrace-assets/blender/bodies] [--out src/game/anim/stand.json]

The game takes the arms of the range dummies from it (the robot has the male bones) and
the body on the menu's small pictures of outfits, cloths and hair. Run it again when the
bones of a body change, then `pnpm test stand`.
"""

import argparse
import json
import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from gt_blender import log, script_args  # noqa: E402

TAG = "make_stand"
ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# The body's id in characters.ts, and its file.
BODIES = {"m-noedge": "gt_m_body.blend", "f-swat": "gt_f_body_swat.blend"}

# Character space: faces -Y, left is +X, up is +Z.
FWD = Vector((0.0, -1.0, 0.0))
BACK = Vector((0.0, 1.0, 0.0))
DOWN = Vector((0.0, 0.0, -1.0))
FINGERS = ("Index", "Middle", "Ring", "Pinky")
SIDES = (("Left", 1.0), ("Right", -1.0))

# ---- the stand (degrees, and metres on a 0.89 m leg and a 0.525 m arm)
HIPS_DOWN = 0.008
CHEST_LEAN = 1.0
FOOT_OUT = 6.0                              # each foot turned out
KNEE = (0.15, -1.0, 0.0)
WRIST = (0.075, -0.04, -0.955)              # from the shoulder, in arm lengths
HAND_WAY = (0.05, -0.12, -1.0)              # where the fingers point
PALM_WAY = (-1.0, -0.1, 0.0)                # and where the palm looks
ELBOW = {"Left": (0.55, 0.35, -0.75), "Right": (0.6, 0.35, -0.7)}
CURL = {"index": 20.0, "others": 28.0, "thumb_in": 10.0, "thumb": 10.0}
CURL_OF_JOINT = (1.0, 1.15, 0.7)
# A leg bends no straighter than this share of its length, and the hips stay this much lower still (metres).
MOST_LEG = 0.992
EASY_KNEE = 0.002


def V(x, y, z):
    return Vector((x, y, z))


def rot(axis, deg):
    return Matrix.Rotation(math.radians(deg), 3, axis)


def frame(direction, hinge):
    y = direction.normalized()
    x = (hinge - y * hinge.dot(y)).normalized()
    return Matrix((x, y, x.cross(y))).transposed()


def share_of(turn, t):
    return Matrix.Identity(3).to_quaternion().slerp(turn.to_quaternion(), t).to_matrix()


def two_bone(root, target, l1, l2, pole):
    """Returns (mid joint, clamped end, hinge axis)."""
    to = target - root
    d = max(abs(l1 - l2) + 0.02, min((l1 + l2) * 0.997, to.length))
    a = to.normalized()
    side = (pole - a * pole.dot(a)).normalized()
    cos_a = max(-1.0, min(1.0, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d)))
    mid = root + a * (l1 * cos_a) + side * (l1 * math.sqrt(max(0.0, 1 - cos_a * cos_a)))
    return mid, root + a * d, side.cross(a).normalized()


def chain(a, b, c, nominal_pole):
    """Lengths of a limb, and the frames of its two bones at rest."""
    u, f = b - a, c - b
    axis = (c - a).normalized()
    off = u - axis * u.dot(axis)
    bent = math.degrees(u.angle(f)) > 5.0
    pole = off if bent else nominal_pole - axis * nominal_pole.dot(axis)
    hinge = pole.normalized().cross(axis).normalized()
    return {"l1": u.length, "l2": f.length, "f1": frame(u, hinge), "f2": frame(f, hinge), "fdir": f.normalized()}


def hand_frame(sg, d, n):
    d = d.normalized()
    n = (n - d * n.dot(d)).normalized()
    return Matrix((d, n.cross(d) * sg, n)).transposed()


def solve_arm(h, side, sg, chest, at, turns):
    """One hanging arm: `at` is where its clavicle is."""
    clav = side + "Shoulder"
    arm = chain(h[side + "Arm"], h[side + "ForeArm"], h[side + "Hand"], BACK + DOWN * 0.3)
    length = arm["l1"] + arm["l2"]
    left = chain(h["LeftArm"], h["LeftForeArm"], h["LeftHand"], BACK + DOWN * 0.3)
    wrist = V(sg * WRIST[0], WRIST[1], WRIST[2]) * (left["l1"] + left["l2"])
    from_shoulder = chest @ (h[side + "Arm"] - h[clav])
    target = at + from_shoulder + chest @ wrist
    # The clavicle gives a little to where the hand is.
    forward = max(-8.0, min(24.0, -wrist.y / length * 26.0))
    up = max(-4.0, min(16.0, wrist.z / length * 16.0))
    turns[clav] = chest @ rot("Z", -sg * forward) @ rot("Y", -sg * up)
    shoulder = at + turns[clav] @ (h[side + "Arm"] - h[clav])
    pole = ELBOW[side]
    elbow, end, hinge = two_bone(shoulder, target, arm["l1"], arm["l2"], chest @ V(sg * pole[0], pole[1], pole[2]))
    turns[side + "Arm"] = frame(elbow - shoulder, hinge) @ arm["f1"].transposed()
    fore = frame(end - elbow, hinge) @ arm["f2"].transposed()

    # The palm: d from the wrist to the middle knuckle, n out of it.
    hand = h[side + "Hand"]
    d = (h[side + "HandMiddle1"] - hand).normalized()
    across = h[side + "HandIndex1"] - h[side + "HandPinky1"]
    across = (across - d * across.dot(d)).normalized()
    n = d.cross(across) * sg
    way, palm = V(sg * HAND_WAY[0], HAND_WAY[1], HAND_WAY[2]), V(sg * PALM_WAY[0], PALM_WAY[1], PALM_WAY[2])
    turn = hand_frame(sg, chest @ way, chest @ palm) @ hand_frame(sg, d, n).transposed()
    turns[side + "Hand"] = turn
    # The forearm takes half of the wrist's twist.
    q = (fore.transposed() @ turn).to_quaternion()
    twist = 2.0 * math.atan2(Vector(q[1:]).dot(arm["fdir"]), q.w)
    twist = (twist + math.pi) % (2 * math.pi) - math.pi
    turns[side + "ForeArm"] = fore @ Matrix.Rotation(twist * 0.5, 3, arm["fdir"])

    for finger in FINGERS:
        a, b, c = (h[f"{side}Hand{finger}{i}"] for i in (1, 2, 3))
        ways = [(b - a).normalized(), (c - b).normalized(), (c - b).normalized()]
        axis = ways[0].cross(n).normalized()
        bend = 0.0
        for i, share in enumerate(CURL_OF_JOINT):
            bend += CURL["index" if finger == "Index" else "others"] * share
            rest = math.degrees(math.asin(max(-1.0, min(1.0, ways[i].dot(n)))))
            turns[f"{side}Hand{finger}{i + 1}"] = turn @ Matrix.Rotation(math.radians(bend - rest), 3, axis)
    thumb = (h[side + "HandThumb2"] - h[side + "HandThumb1"]).normalized()
    flex = thumb.cross((n * 0.5 - across * 0.5 + d * 0.3).normalized()).normalized()
    opposed = turn @ Matrix.Rotation(math.radians(CURL["thumb_in"]), 3, across.cross(n).normalized())
    for i, share in enumerate((0.0, 1.0, 1.9)):
        turns[f"{side}HandThumb{i + 1}"] = opposed @ Matrix.Rotation(math.radians(CURL["thumb"] * share), 3, flex)


def solve(arm):
    """{bone: turn from rest, in the armature's space}, and how far the hips are down."""
    bones = arm.data.bones
    h = {b.name: b.head_local.copy() for b in bones}
    chest = rot("X", CHEST_LEAN)
    turns = {"Hips": Matrix.Identity(3), "Spine": share_of(chest, 0.3), "Spine1": share_of(chest, 0.65),
             "Spine2": chest, "Neck": share_of(chest, 0.5), "Head": Matrix.Identity(3)}

    legs = {side: chain(h[side + "UpLeg"], h[side + "Leg"], h[side + "Foot"], FWD) for side, _ in SIDES}
    ankles = {}
    down = HIPS_DOWN * (legs["Left"]["l1"] + legs["Left"]["l2"]) / 0.89
    for side, sg in SIDES:
        foot, ball = h[side + "Foot"], h[side + "ToeBase"]
        turns[side + "Foot"] = turns[side + "ToeBase"] = rot("Z", sg * FOOT_OUT)
        # Turned out about the middle between heel and ball.
        heel, ball = V(0.0, 0.05, -foot.z), V(ball.x - foot.x, ball.y - foot.y, -foot.z)
        middle = (heel + ball) * 0.5
        ankles[side] = V(sg * abs(h["LeftUpLeg"].x), foot.y, foot.z) + middle - turns[side + "Foot"] @ middle
        most = (legs[side]["l1"] + legs[side]["l2"]) * MOST_LEG
        to = ankles[side] - h[side + "UpLeg"]
        down = max(down, -to.z - math.sqrt(most * most - to.x * to.x - to.y * to.y) + EASY_KNEE)
    for side, sg in SIDES:
        leg, hip = legs[side], h[side + "UpLeg"] - V(0, 0, down)
        knee, ankle, hinge = two_bone(hip, ankles[side], leg["l1"], leg["l2"], V(sg * KNEE[0], KNEE[1], KNEE[2]))
        turns[side + "UpLeg"] = frame(knee - hip, hinge) @ leg["f1"].transposed()
        turns[side + "Leg"] = frame(ankle - knee, hinge) @ leg["f2"].transposed()

    at = h["Hips"] - V(0, 0, down)
    for name, above in (("Spine", "Hips"), ("Spine1", "Spine"), ("Spine2", "Spine1")):
        at += turns[above] @ (h[name] - h[above])
    for side, sg in SIDES:
        solve_arm(h, side, sg, chest, at + chest @ (h[side + "Shoulder"] - h["Spine2"]), turns)
    return turns, down


def stand_of(arm):
    """Every bone's own turn and the place of the hips, as a GLB has them (where y is up)."""
    turns, down = solve(arm)
    up = rot("X", 90.0)
    out = {}
    for bone in arm.data.bones:
        if bone.name not in turns:
            continue
        above = bone.parent
        rest = bone.matrix_local.to_3x3()
        space = turns.get(above.name, Matrix.Identity(3)) @ above.matrix_local.to_3x3() if above else up
        q = (space.transposed() @ turns[bone.name] @ rest).to_quaternion()
        out[bone.name] = [round(v, 5) for v in (q.x, q.y, q.z, q.w)]
    hips = arm.data.bones["Hips"]
    place = hips.head_local - V(0, 0, down)
    place = up.transposed() @ place
    return {"hips": [round(v, 5) for v in place], "turns": out}


def main():
    ap = argparse.ArgumentParser(prog="make_stand.py")
    ap.add_argument("--bodies", default="D:/claude/greytrace-assets/blender/bodies")
    ap.add_argument("--out", default=os.path.join(ROOT, "src", "game", "anim", "stand.json"))
    args = ap.parse_args(script_args())
    stands = {}
    for body, file in BODIES.items():
        bpy.ops.wm.open_mainfile(filepath=os.path.join(args.bodies, file))
        stands[body] = stand_of(bpy.data.objects["gt_rig"])
        log(TAG, f"{body}: {len(stands[body]['turns'])} bones, hips at {stands[body]['hips']}")
    with open(args.out, "w", encoding="utf-8", newline="\n") as fh:
        fh.write("{\n" + ",\n".join(
            f' "{body}": {{\n  "hips": {json.dumps(stand["hips"])},\n  "turns": {{\n' + ",\n".join(
                f'   "{name}": {json.dumps(turn)}' for name, turn in stand["turns"].items()) + "\n  }\n }"
            for body, stand in stands.items()) + "\n}\n")
    log(TAG, f"wrote {args.out}")


main()
