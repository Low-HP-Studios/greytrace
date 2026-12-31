"""PLATE: the training robot of the ranges, for dummies and bots alike. A head like a small box with one round eye, two breast plates
with a line of coolant between them, three belly plates, limbs in two shells with a real hinge between them.

The owner chose it (31 December 2026). What the numbers have to keep:
- Shots are tested against what is drawn, so its size is that of the player's body: `scripts/characters/robot-size.mjs` measures it
  from 24 sides in four poses. Nothing thin stands out.
- The zones are read by brightness: head bright, trunk and arms middle, legs dark. A part has the colour of the zone its bone counts for.
- The fingers are as thick as those of the man's body: the bots hold the Forge with his made hold.

Frames: Y runs along the bone. Trunk and head: +X its left, +Z its front. A left arm that hangs: +X the inside, +Z the front.
A left leg: +X the outside, -Z the front. Left parts are written down, right ones are their mirror.
"""

import math

import numpy as np

from . import kit
from .kit import Block, at_level, box, cable, oblong, rect, screw, turned


def ease(a, b, y):
    t = min(1.0, max(0.0, (y - a) / (b - a)))
    return t * t * (3 - 2 * t)


def between(first, second, a, b):
    """Weights of a soft part: wholly `first` up to y = a, wholly `second` from b."""
    def soft(y):
        t = ease(a, b, y)
        return {first: 1.0} if t <= 0 else {second: 1.0} if t >= 1 else {first: 1 - t, second: t}
    return soft


def half(name, **share):
    return lambda _: share or {name: 1.0}


def bolts(block, bone, places, r=0.0038, pair=False, mat="metal"):
    if kit.LEVEL:
        return
    for key, u, v in places:
        at, normal = block.spot(key, u, v)
        screw(bone, at, normal, r, mat, pair)


# ── Head and neck ────────────────────────────────────────────────────

HEAD_Z = 0.010
FRONT, BACK = 0, 4


def head():
    z = HEAD_Z
    outline = [
        (-0.041, 0.038, 0.052, 0.017, 0.004), (-0.026, 0.050, 0.071, 0.021, 0.002), (0.016, 0.0625, 0.0790, 0.023, 0.0),
        (0.031, 0.0650, 0.0800, 0.023, 0.0), (0.112, 0.0665, 0.0810, 0.023, 0.0), (0.1235, 0.0665, 0.0805, 0.023, 0.0),
        (0.1258, 0.0645, 0.0785, 0.023, 0.0), (0.1282, 0.0665, 0.0800, 0.023, 0.0),
        (0.152, 0.0610, 0.0735, 0.023, -0.002), (0.171, 0.0470, 0.0600, 0.020, -0.004), (0.1775, 0.0350, 0.0470, 0.016, -0.005),
    ]
    if kit.LEVEL:
        outline = [row for i, row in enumerate(outline) if i not in ((5, 6, 7) if kit.LEVEL == 1 else (1, 3, 5, 6, 7, 9))]
    rings = [(y, rect(w, d, c, 0, z + dz)) for y, w, d, c, dz in outline]
    skull = Block("Head", rings, "head", rows={-1: "liner", 5: "liner", 6: "liner"} if kit.LEVEL == 0 else {-1: "liner"})
    row = {0: 3, 1: 3, 2: 1}[kit.LEVEL]
    if kit.LEVEL == 2:
        skull.paint([(row, 7), (row, 0), (row, 1)], "face")
    else:
        skull.recess([(row, 7), (row, 0), (row, 1)], 0.0045, 0.0055, "face", "liner", seen=True)
    # A lid in the chin, a slit on each side of it, and a grille at the back.
    skull.recess([(1, 0)], 0.0075, 0.0020)
    skull.recess([(1, 1)], 0.0095, 0.0040, "liner", "liner")
    skull.recess([(1, 7)], 0.0095, 0.0040, "liner", "liner")
    skull.recess([(3, BACK)], 0.011, 0.005, "liner", "liner")
    skull.recess([(3, 2)], 0.013, 0.0022, "liner")
    skull.recess([(3, 6)], 0.013, 0.0022, "liner")
    bolts(skull, "Head", [((8, 1), 0.5, 0.45), ((8, 7), 0.5, 0.45), ((8, 3), 0.5, 0.45), ((8, 5), 0.5, 0.45),
                          ((1, 0), 0.20, 0.80), ((1, 0), 0.80, 0.80)], 0.0036)
    skull.done(0.0030, 2)
    if kit.LEVEL == 0:
        for i in range(3):
            y = 0.050 + 0.021 * i
            box("Head", (0, y, z - 0.0783), (0.0295, 0.0052, 0.0035), "head", bevel=0.0010)
    # The eye: a barrel with a stepped rim, a dark ring and the lamp behind a round glass.
    front = z + 0.0810
    profile = [(0.0300, -0.007), (0.0300, 0.0015), (0.0284, 0.0033), (0.0246, 0.0033), (0.0236, 0.0005), (0.0190, -0.0008), (0.0176, 0.0010), (0.0140, 0.0030), (0.0075, 0.0044), (0.0, 0.0050)]
    names = {0: "metal", 1: "metal", 2: "metal", 3: "liner", 4: "liner", 5: "lamp", 6: "lamp", 7: "lamp", 8: "lamp"}
    if kit.LEVEL:
        profile = [(0.0300, -0.002), (0.0300, 0.0033), (0.0190, 0.0033), (0.0, 0.0040)]
        names = {0: "metal", 1: "liner", 2: "lamp"}
    turned("Head", (0, 0.073, front), (0, 0, 1), profile, "metal", seg=at_level(30, 14, 14), mats=names, closed=False)
    # The covers of the hearing, flat on the sides.
    turned("Head", (0.0628, 0.070, z - 0.004), (1, 0.02, 0), [(0.0250, 0.0), (0.0250, 0.0062), (0.0232, 0.0080), (0.0180, 0.0080), (0.0172, 0.0060), (0.0100, 0.0060), (0.0092, 0.0078), (0.0, 0.0078)]
           if kit.LEVEL == 0 else [(0.0250, 0.0), (0.0240, 0.0078), (0.0, 0.0078)],
           "liner", seg=22, pair=True, mats={0: "metal", 1: "metal", 2: "metal", 6: "metal", 5: "metal"} if kit.LEVEL == 0 else {})


def neck():
    soft = lambda h: {"Spine2": 1.0} if h < 0.0 else between("Neck", "Head", 0.055, 0.088)(h)
    rings = [(0.066, -0.040), (0.066, -0.016)]
    for i in range(4):
        y = -0.012 + 0.0185 * i
        rings += [(0.0535, y), (0.0590 - 0.0012 * i, y + 0.003), (0.0590 - 0.0012 * i, y + 0.0125), (0.0535, y + 0.0155)]
    rings += [(0.042, 0.066), (0.034, 0.078)]
    if kit.LEVEL:
        rings = [(0.066, -0.040), (0.0590, -0.010), (0.0560, 0.054), (0.0420, 0.066), (0.0340, 0.078)]
    turned("Neck", (0, 0, -0.013), (0, 1, 0), rings, "joint", seg=at_level(20, 14, 8), soft=soft, smooth=40)
    # Hoses from the chest into the head: they bend with it.
    cable([("Spine2", (0.052, 0.262, 0.020)), ("Neck", (0.056, 0.010, 0.022)), ("Head", (0.037, -0.026, 0.024))], 0.0062, pair=True, steps=6)
    cable([("Spine2", (0.058, 0.262, -0.040)), ("Neck", (0.058, 0.020, -0.036)), ("Head", (0.036, -0.026, -0.030))], 0.0085, pair=True, steps=6, ribs=True)
    cable([("Spine2", (0.0, 0.262, -0.078)), ("Neck", (0.0, 0.020, -0.075)), ("Head", (0.0, -0.024, -0.046))], 0.0058, "hose", steps=6)


# ── Trunk ────────────────────────────────────────────────────────────

CHEST = "Spine2"
CHEST_Z = -0.0105
# Height, half width, half depth of the breast and of the back.
CHEST_ROWS = [(0.014, 0.146, 0.106), (0.034, 0.152, 0.114), (0.110, 0.1745, 0.1215), (0.192, 0.1805, 0.1155), (0.236, 0.163, 0.099), (0.263, 0.128, 0.080)]


def shell_front(w, d, x0=0.0235, thick=0.018):
    """Half of the breast seen from above, from the slot in the middle round to the side."""
    z = CHEST_Z
    outer = [(x0, z + d - 0.007), (x0 + 0.007, z + d), (0.092, z + d - 0.002), (w - 0.022, z + d - 0.030), (w, z + d - 0.062), (w, z + 0.004)]
    inner = [(w - thick, z + 0.004), (w - thick, z + d - 0.070), (w - 0.034, z + d - 0.048), (0.090, z + d - thick - 0.004), (x0 + 0.008, z + d - thick - 0.002), (x0, z + d - thick - 0.002)]
    return outer + inner


def shell_back(w, d, x0=0.030, thick=0.018):
    z = CHEST_Z
    outer = [(w, z - 0.004), (w, z - d + 0.050), (w - 0.026, z - d + 0.018), (0.088, z - d), (x0 + 0.007, z - d), (x0, z - d + 0.007)]
    inner = [(x0, z - d + thick), (x0 + 0.008, z - d + thick), (0.086, z - d + thick), (w - 0.036, z - d + 0.034), (w - thick, z - d + 0.056), (w - thick, z - 0.004)]
    return outer + inner


def chest():
    z = CHEST_Z
    core = [(-0.016, 0.128, 0.088), (0.02, 0.138, 0.095), (0.11, 0.158, 0.1035), (0.195, 0.164, 0.099), (0.24, 0.146, 0.083), (0.268, 0.100, 0.062), (0.276, 0.082, 0.056)]
    if kit.LEVEL == 2:
        core = [core[0], core[2], core[3], core[5]]
    Block(CHEST, [(y, rect(w, d - 0.004, 0.064 * w / 0.16, 0, z)) for y, w, d in core], "joint").done(0.004, 1)

    rows = CHEST_ROWS if kit.LEVEL < 2 else [CHEST_ROWS[i] for i in (0, 2, 3, 5)]
    lean = [(0.16, 0.0), (0.12, 0.0)] + [(0.0, 0.0)] * 4
    front = Block(CHEST, [(y, shell_front(w, d), lean[i] if i < len(lean) else (0, 0)) for i, (y, w, d) in enumerate(rows)], "body", pair=True)
    back = Block(CHEST, [(y, shell_back(w, d * 0.985), (0, 0)) for y, w, d in rows], "body", pair=True)
    if kit.LEVEL < 2:
        front.recess([(1, 1), (2, 1)], 0.010, 0.0026)
        front.recess([(1, 4), (2, 4)], 0.012, 0.0045, "liner", "liner")
        front.recess([(3, 1)], 0.009, 0.0022)
        front.recess([(1, 2), (2, 2)], 0.011, 0.0022)
        back.recess([(1, 3), (2, 3)], 0.010, 0.0024)
        back.recess([(3, 3)], 0.010, 0.0040, "liner", "liner")
        back.recess([(1, 0), (2, 0)], 0.012, 0.0030)
        bolts(front, CHEST, [((1, 1), 0.10, 0.12), ((1, 1), 0.92, 0.12), ((2, 1), 0.10, 0.93), ((2, 1), 0.92, 0.93)], pair=True)
        bolts(back, CHEST, [((1, 3), 0.08, 0.10), ((1, 3), 0.92, 0.10), ((2, 3), 0.08, 0.93), ((2, 3), 0.92, 0.93)], pair=True)
    front.done(0.0026)
    back.done(0.0026)
    if kit.LEVEL == 0:
        # Ribs in the open side of the breast, fins in the vent of the shoulder blade.
        for i in range(6):
            y = 0.058 + 0.0215 * i
            w = 0.1525 + 0.028 * min(1, (y - 0.034) / 0.076) if y < 0.11 else 0.1745 + 0.006 * (y - 0.11) / 0.082
            box(CHEST, (w - 0.0035, y, z + 0.032), (0.0030, 0.0042, 0.019), "metal", pair=True, bevel=0.0008)
        for i in range(4):
            x = 0.050 + 0.0095 * i
            box(CHEST, (x, 0.2135, z - 0.1035), (0.0022, 0.0125, 0.0040), "body", pair=True, bevel=0.0006)

    # Between the plates: a dark bar with the line of coolant and its coupling.
    Block(CHEST, [(0.022, rect(0.0205, 0.012, 0.003, 0, z + 0.0945)), (0.105, rect(0.0205, 0.012, 0.003, 0, z + 0.1045)), (0.19, rect(0.0205, 0.012, 0.003, 0, z + 0.0995)), (0.232, rect(0.0205, 0.012, 0.003, 0, z + 0.087))],
          "liner").recess([(1, 0)], 0.007, 0.002, "joint").done(0.0015, 1)
    for y0, y1, z0, z1 in ((0.034, 0.099, 0.1010, 0.1098), (0.143, 0.224, 0.1090, 0.0935)):
        Block(CHEST, [(y0, rect(0.0058, 0.0050, 0.002, 0, z + z0 + 0.003)), (y1, rect(0.0058, 0.0050, 0.002, 0, z + z1 + 0.003))], "cool").done(0.0012, 1)
    turned(CHEST, (0, 0.121, z + 0.1065), (0, 0, 1), [(0.0195, 0.0), (0.0195, 0.0090), (0.0178, 0.0108), (0.0142, 0.0108), (0.0134, 0.0090), (0.0122, 0.0094), (0.0075, 0.0112), (0.0, 0.0120)]
           if kit.LEVEL == 0 else [(0.0195, 0.0), (0.0185, 0.0106), (0.0138, 0.0106), (0.0, 0.0112)],
           "metal", seg=24, mats={4: "cool", 5: "cool", 6: "cool"} if kit.LEVEL == 0 else {2: "cool"}, closed=False)
    if kit.LEVEL == 0:
        for y, zz in ((0.0375, 0.1062), (0.2215, 0.0963)):
            for x in (-0.0135, 0.0135):
                screw(CHEST, (x, y, z + zz), (0, 0, 1), 0.0032)
        # The spine: a row of blocks in the channel of the back.
        for i in range(7):
            y = 0.020 + 0.0335 * i
            d = [0.103, 0.108, 0.113, 0.115, 0.113, 0.109, 0.098][i]
            Block(CHEST, [(y - 0.013, rect(0.0215, 0.016, 0.006, 0, z - d + 0.0130)), (y + 0.013, rect(0.0190, 0.014, 0.006, 0, z - d + 0.0110))], "liner").recess([(0, 4)], 0.006, 0.0018, "metal").done(0.0014, 1)
    else:
        Block(CHEST, [(0.0, rect(0.021, 0.016, 0.004, 0, z - 0.084)), (0.12, rect(0.021, 0.016, 0.004, 0, z - 0.0985)), (0.235, rect(0.021, 0.016, 0.004, 0, z - 0.082))], "liner").done(0)
    # The collar lies over both plates and holds the neck.
    if kit.LEVEL < 2:
        collar = Block(CHEST, [(0.244, rect(0.106, 0.082, 0.030, 0, z)), (0.266, rect(0.104, 0.080, 0.030, 0, z)), (0.281, rect(0.083, 0.068, 0.028, 0, z)), (0.2815, rect(0.070, 0.062, 0.026, 0, z - 0.001)), (0.272, rect(0.068, 0.060, 0.026, 0, z - 0.001))], "body", rows={3: "liner", -2: "joint"})
        bolts(collar, CHEST, [((1, 0), 0.5, 0.5), ((1, 2), 0.5, 0.5), ((1, 6), 0.5, 0.5), ((1, 4), 0.5, 0.5)], 0.0040)
        collar.done(0.0022)


def slat(w, d, x_end, thick=0.015, back=False):
    """A belly plate from above: round the front as far as x_end, or round the back."""
    s = -1 if back else 1
    outer = [(-w, s * x_end), (-w, s * (d - 0.046)), (-w + 0.042, s * d), (w - 0.042, s * d), (w, s * (d - 0.046)), (w, s * x_end)]
    inner = [(w - thick, s * x_end), (w - thick, s * (d - 0.052)), (w - 0.048, s * (d - thick)), (-w + 0.048, s * (d - thick)), (-w + thick, s * (d - 0.052)), (-w + thick, s * x_end)]
    out = outer + inner
    return list(reversed(out)) if back else out


def belly():
    # Bellows, soft from the hips to the chest. They show at the sides and between the plates.
    def soft(h):
        y = h
        if y < 0.0:
            return between("Hips", "Spine1", -0.075, 0.0)(y)
        return between("Spine1", CHEST, 0.055, 0.135)(y)
    count = at_level(10, 1, 1)
    rows = []
    for i in range(count):
        a = -0.078 + 0.232 * i / count
        b = 0.232 / count
        w = 0.128
        rows += [(a, w - 0.006), (a + b * 0.25, w), (a + b * 0.72, w), (a + b * 0.95, w - 0.006)] if kit.LEVEL == 0 else [(a, w), (a + b, w)]
    Block("Spine1", [(y, rect(w, w * 0.70, 0.038, 0, -0.002)) for y, w in rows], "joint", soft=soft).done(0, sharp=math.radians(60))
    z = -0.001
    plates = [(-0.040, 0.012, 0.1450, 0.1100, {"Spine": 0.6, "Spine1": 0.4}), (0.018, 0.070, 0.1410, 0.1085, {"Spine1": 1.0}), (0.076, 0.128, 0.1430, 0.1080, {"Spine1": 0.55, CHEST: 0.45})]
    for i, (y0, y1, w, d, share) in enumerate(plates):
        for back in (False, True):
            dd = d - (0.004 if back else 0)
            levels = [(y0, slat(w, dd, 0.012, back=back)), (y0 + 0.030, slat(w + 0.0015, dd + 0.0015, 0.012, back=back)), (y1, slat(w - 0.006, dd - 0.007, 0.012, back=back))]
            if kit.LEVEL == 2:
                levels = [levels[0], levels[2]]
            # The middle one before him comes off when he is badly hurt: the game leaves these two materials out.
            loose = i == 1 and not back
            plate = Block("Spine1", [(y, [(px, pz + z) for px, pz in o]) for y, o in levels], "plate" if loose else "body", soft=half("Spine1", **share), owner="Spine1")
            face = 8 if back else 2
            sides = (6, 10) if back else (0, 4)
            if kit.LEVEL == 0:
                plate.recess([(0, face)], 0.0075, 0.0022, "liner" if not back and i == 1 else None)
                for side in sides:
                    at, normal = plate.spot((0, side), 0.5, 0.62)
                    turn = kit.RIG.rest["Spine1"]
                    owner = max(share, key=share.get)
                    world = kit.RIG.place("Spine1", at)
                    screw(owner, kit.RIG.to_bone(owner, world), kit.RIG.rest[owner][:3, :3].T @ (turn[:3, :3] @ normal), 0.0040, "bolt" if loose else "metal")
            plate.done(0.0022)
    behind_the_plate()
    # Hoses down the open sides.
    cable([(CHEST, (0.138, 0.012, 0.004)), ("Spine1", (0.1405, 0.060, 0.006)), ("Hips", (0.138, 0.070, 0.012))], 0.0070, "hose", pair=True, steps=5)
    cable([(CHEST, (0.136, 0.012, -0.022)), ("Spine1", (0.1380, 0.060, -0.018)), ("Hips", (0.136, 0.070, -0.010))], 0.0080, pair=True, steps=8, ribs=True)


def behind_the_plate():
    """What the loose belly plate covers: two brackets it was screwed to, and the hoses of the coolant."""
    if kit.LEVEL == 2:
        return
    kit.BEHIND[0] = True
    for x in (-0.071, 0.071):
        box("Spine1", (x, 0.044, 0.0855), (0.0085, 0.0215, 0.0040), "metal", bevel=0.0010)
        screw("Spine1", (x, 0.044, 0.0893), (0, 0, 1), 0.0046, "joint")
    for x, mat, r in ((-0.040, "hose", 0.0052), (-0.024, "cable", 0.0042), (0.006, "hose", 0.0052), (0.034, "cable", 0.0042), (0.046, "cable", 0.0042)):
        cable([("Spine1", (x, 0.010, 0.0835)), ("Spine1", (x + 0.004, 0.044, 0.0865)), ("Spine1", (x - 0.003, 0.080, 0.0835))], r, mat, steps=2)
    box("Spine1", (0.004, 0.044, 0.0865), (0.055, 0.0050, 0.0052), "liner", bevel=0.0010)
    kit.BEHIND[0] = False


def hips():
    z = -0.002
    core = [(-0.112, 0.058, 0.066, 0.018), (-0.085, 0.098, 0.098, 0.03), (-0.02, 0.140, 0.108, 0.036), (0.078, 0.140, 0.102, 0.036)]
    Block("Hips", [(y, rect(w, d, c, 0, z)) for y, w, d, c in core], "joint").done(0.003, 1)
    # The belt.
    belt = Block("Hips", [(0.030, rect(0.1500, 0.1130, 0.040, 0, z)), (0.040, rect(0.1540, 0.1165, 0.041, 0, z)), (0.074, rect(0.1525, 0.1145, 0.041, 0, z)), (0.083, rect(0.1450, 0.1070, 0.040, 0, z))], "body")
    belt.recess([(1, 0)], 0.009, 0.0028, "liner")
    belt.recess([(1, 4)], 0.009, 0.0028, "liner")
    belt.recess([(1, 2)], 0.009, 0.0022)
    belt.recess([(1, 6)], 0.009, 0.0022)
    bolts(belt, "Hips", [((1, 1), 0.5, 0.5), ((1, 7), 0.5, 0.5), ((1, 3), 0.5, 0.5), ((1, 5), 0.5, 0.5)], 0.0044)
    belt.done(0.0024)
    if kit.LEVEL == 0:
        for i in range(-3, 4):
            box("Hips", (0.0135 * i, 0.057, z + 0.1140), (0.0040, 0.0075, 0.0022), "metal", bevel=0.0006)
    # A plate before and one behind, narrowing down between the legs.
    front = [(-0.121, 0.036, 0.078), (-0.092, 0.066, 0.103), (-0.040, 0.110, 0.1165), (0.022, 0.126, 0.1165)]
    back = [(-0.121, 0.038, 0.084), (-0.090, 0.074, 0.110), (-0.040, 0.116, 0.1200), (0.022, 0.129, 0.1140)]
    if kit.LEVEL == 2:
        front, back = [front[i] for i in (0, 2, 3)], [back[i] for i in (0, 2, 3)]
    for s, rows in ((1, front), (-1, back)):
        def outline(w, d):
            deep = d - 0.050
            o = [(-w, deep), (-w + 0.004, d - 0.020), (-w + 0.020, d), (w - 0.020, d), (w - 0.004, d - 0.020), (w, deep)]
            return [(x, z + s * zz) for x, zz in (o if s > 0 else reversed(o))]
        plate = Block("Hips", [(y, outline(w, d)) for y, w, d in rows], "body")
        if kit.LEVEL == 0:
            plate.recess([(1, 2), (2, 2)], 0.013, 0.0024)
            bolts(plate, "Hips", [((2, 2), 0.06, 0.88), ((2, 2), 0.94, 0.88), ((0, 2), 0.5, 0.5)], 0.0040)
        plate.done(0.0026)
    # The housings of the hip joints: drums about the axis the leg turns on, so that no step brings the thigh into them.
    at = kit.RIG.to_bone("Hips", kit.RIG.rest["LeftUpLeg"][:3, 3])
    r = 0.0800
    inner, outer = 0.052 - at[0], 0.1610 - at[0]
    rings = [(r - 0.012, inner), (r, inner + 0.010), (r, outer - 0.0150), (r - 0.0022, outer - 0.0130), (r - 0.0022, outer - 0.0105), (r - 0.0012, outer - 0.0085), (r - 0.0110, outer)]
    names = {2: "liner", 3: "liner"}
    if kit.LEVEL == 0:
        rings += [(0.0500, outer), (0.0480, outer - 0.0035), (0.0300, outer - 0.0035), (0.0285, outer + 0.0005), (0.0180, outer + 0.0005), (0.0165, outer - 0.0020), (0, outer - 0.0020)]
        names.update({7: "liner", 8: "liner", 9: "metal", 10: "metal", 11: "metal", 12: "liner"})
    else:
        rings = [(r - 0.012, inner), (r, inner + 0.010), (r, outer - 0.010), (r - 0.0110, outer), (0, outer)]
        names = {}
    turned("Hips", at, (1, 0, 0), rings, "body", seg=at_level(34, 24, 22), pair=True, mats=names, smooth=20, phase=0.5)
    if kit.LEVEL == 0:
        for i in range(8):
            t = 2 * math.pi * (i + 0.5) / 8
            screw("Hips", at + np.array([outer, 0.0595 * math.cos(t), 0.0595 * math.sin(t)]), (1, 0, 0), 0.0040, "joint", pair=True)
        for i in range(3):
            t = 2 * math.pi * i / 3
            screw("Hips", at + np.array([outer - 0.0035, 0.0390 * math.cos(t), 0.0390 * math.sin(t)]), (1, 0, 0), 0.0036, "metal", pair=True)


# ── Arms (the left one: +x inside, -x outside, +z front) ─────────────

def arm():
    up, low = "LeftArm", "LeftForeArm"
    # The socket on the collar bone, and the ball in it.
    if kit.LEVEL == 2:
        Block("LeftShoulder", [(0.050, oblong(0.050, 0.050)), (0.130, oblong(0.050, 0.050))], "joint", pair=True).done(0)
    else:
        turned("LeftShoulder", (0, 0.058, 0.002), (0, 1, 0), [(0.050, 0.0), (0.056, 0.006), (0.056, 0.040), (0.050, 0.046), (0.046, 0.046)], "liner", seg=22, pair=True)
    ball(up, (0, 0.0, 0), 0.052, 20, 9)
    pad = [(-0.0545, 0.024, 0.034, -0.012), (-0.046, 0.041, 0.047, -0.010), (-0.020, 0.0575, 0.0600, -0.0070), (0.016, 0.0610, 0.0630, -0.0045), (0.0655, 0.0600, 0.0620, -0.0025), (0.073, 0.0565, 0.0585, -0.0025)]
    if kit.LEVEL == 2:
        pad = [pad[i] for i in (0, 2, 5)]
    lean = [(0, 0), (0, 0), (0.10, 0), (-0.05, 0), (-0.22, 0), (-0.22, 0)] if kit.LEVEL < 2 else [(0, 0), (0.1, 0), (-0.22, 0)]
    cap = Block(up, [(y, rect(w, d, 0.018, x), lean[i]) for i, (y, w, d, x) in enumerate(pad)], "body", pair=True)
    # A small light above the field, seen from before him and from the side. Before the fields: they move the corners it is measured from.
    at, normal = cap.spot((2, 6), 0.5, 0.52) if kit.LEVEL < 2 else cap.spot((1, 6), 0.5, 0.2)
    profile = [(0.0098, -0.002), (0.0098, 0.0014), (0.0086, 0.0024), (0.0074, 0.0024), (0.0068, 0.0012), (0.0040, 0.0024), (0.0, 0.0028)] if kit.LEVEL == 0 else [(0.0100, -0.002), (0.0092, 0.0022), (0.0072, 0.0022), (0.0, 0.0024)]
    names = {0: "metal", 1: "metal", 2: "metal", 3: "liner", 4: "beacon", 5: "beacon"} if kit.LEVEL == 0 else {0: "liner", 1: "liner", 2: "beacon"}
    turned(up, at, normal, profile, "metal", seg=at_level(18, 14, 14), pair=True, mats=names, closed=False)
    cap.recess([(3, 6)], 0.011, 0.0028)
    cap.recess([(3, 0)], 0.012, 0.0024)
    cap.recess([(3, 4)], 0.012, 0.0024)
    bolts(cap, up, [((2, 6), 0.5, 0.5), ((3, 7), 0.5, 0.14), ((3, 5), 0.5, 0.14), ((3, 7), 0.5, 0.88), ((3, 5), 0.5, 0.88)], 0.0040, pair=True)
    cap.done(0.0026)
    # The bone, and the shell round it.
    turned(up, (0, 0.03, 0), (0, 1, 0), [(0.040, 0.0), (0.036, 0.10), (0.032, 0.172)], "joint", seg=14, pair=True)
    shell = [(0.0915, 0.0455, 0.0475), (0.0985, 0.0490, 0.0510), (0.142, 0.0480, 0.0500), (0.182, 0.0445, 0.0470), (0.189, 0.0405, 0.0430)]
    if kit.LEVEL:
        shell = [shell[0], shell[2], shell[4]] if kit.LEVEL == 1 else [shell[1], shell[4]]
    lean = [(-0.20, 0), (-0.20, 0), (0, 0), (0.0, -0.18), (0.0, -0.18)] if kit.LEVEL == 0 else [(-0.2, 0), (0, 0), (0, -0.18)] if kit.LEVEL == 1 else [(-0.2, 0), (0, -0.18)]
    tube = Block(up, [(y, rect(w, d, 0.0155, 0.0035), lean[i]) for i, (y, w, d) in enumerate(shell)], "body", pair=True)
    if kit.LEVEL == 0:
        tube.recess([(1, 6), (2, 6)], 0.010, 0.0026, "liner")
        bolts(tube, up, [((1, 7), 0.5, 0.35), ((2, 7), 0.5, 0.72), ((1, 5), 0.5, 0.35), ((2, 5), 0.5, 0.72)], 0.0034, pair=True)
    tube.done(0.0022)
    hinge(up, low, 0.2575, 0.0360, 0.0255, 0.0115, 0.190, outside=-1)
    # Forearm: a shell with a long field, a cuff, the wrist.
    shell = [(0.0430, 0.0355, 0.0390, 0.004, -0.005), (0.0520, 0.0415, 0.0440, 0.004, -0.005), (0.100, 0.0425, 0.0450, 0.0045, -0.006), (0.165, 0.0385, 0.0410, 0.003, -0.003), (0.213, 0.0345, 0.0375, 0.002, -0.001), (0.219, 0.0315, 0.0345, 0.002, -0.001)]
    lean = [(0, -0.30), (0, -0.30), (0, 0), (0, 0), (0, 0), (0, 0)]
    if kit.LEVEL:
        pick = (0, 2, 5) if kit.LEVEL == 1 else (1, 5)
        shell, lean = [shell[i] for i in pick], [lean[i] for i in pick]
    tube = Block(low, [(y, rect(w, d, 0.0135, x, z), lean[i]) for i, (y, w, d, x, z) in enumerate(shell)], "body", pair=True)
    if kit.LEVEL == 0:
        tube.recess([(2, 6), (3, 6)], 0.0085, 0.0028)
        tube.recess([(2, 0), (3, 0)], 0.0105, 0.0035, "liner", "liner")
        bolts(tube, low, [((1, 7), 0.5, 0.30), ((1, 5), 0.5, 0.30), ((3, 7), 0.5, 0.80), ((3, 5), 0.5, 0.80)], 0.0032, pair=True)
    tube.done(0.0020)
    if kit.LEVEL == 0:
        cable([(low, (0.0035, 0.098, 0.0375)), (low, (0.0035, 0.150, 0.0360)), (low, (0.0035, 0.204, 0.0320))], 0.0050, "hose", pair=True, steps=2)
    turned(low, (0.002, 0.216, -0.001), (0, 1, 0), [(0.0290, 0.0), (0.0290, 0.0040), (0.0325, 0.0055), (0.0325, 0.0150), (0.0300, 0.0170), (0.0260, 0.0170), (0.0260, 0.026)] if kit.LEVEL == 0 else [(0.031, 0), (0.030, 0.026)],
           "metal", seg=20, pair=True, mats={0: "joint", 5: "joint"})
    turned(low, (0.001, 0.238, 0), (0, 1, 0), [(0.0265, 0.0), (0.0245, 0.016), (0.0265, 0.032), (0.0265, 0.040)] if kit.LEVEL == 0 else [(0.0265, 0), (0.0265, 0.040)],
           "joint", seg=14, pair=True, soft=lambda h: between(low, "LeftHand", 0.010, 0.034)(h), smooth=60)


def ball(bone, at, r, seg=16, rows=8, mat="joint", pair=True):
    if kit.LEVEL == 2:
        return
    rows = at_level(rows, 5, 4)
    turned(bone, at, (0, 1, 0), [(r * math.sin(math.pi * i / rows), -r * math.cos(math.pi * i / rows)) for i in range(rows + 1)], mat, seg=seg, pair=pair, smooth=60, closed=False)


def hinge(up, low, length, r, drum, cheek, start, outside=1):
    """A real joint: a drum on the lower bone between the two cheeks of a fork on the upper one, round a pin with a bolted cap."""
    w = drum
    if kit.LEVEL == 2:
        # One soft piece in place of all of it.
        middle = r * 0.94
        Block(low, [(start - length, rect(w + cheek, middle * 0.8, 0.008)), (-0.2 * r, rect(w + cheek, middle, 0.012)), (r + 0.018, rect(w, middle * 0.8, 0.008))], "joint", pair=True,
              soft=between(up, low, -0.6 * r, 0.6 * r)).done(0)
        return
    # The web of the fork, and the drum with grooves, in the frame of the lower bone.
    Block(up, [(start - 0.004, oblong(w + 0.002, r * 0.62)), (length - r - 0.0015, oblong(w + 0.002, r * 0.66))], "joint", pair=True).done(0)
    rings = [(r - 0.004, -w), (r, -w + 0.002), (r, -w * 0.45), (r - 0.0035, -w * 0.38), (r - 0.0035, w * 0.38), (r, w * 0.45), (r, w - 0.002), (r - 0.004, w)] if kit.LEVEL == 0 else [(r, -w), (r, w)]
    turned(low, (0, 0, 0), (1, 0, 0), rings, "joint", seg=26, pair=True, mats={1: "metal", 5: "metal"}, smooth=50)
    neck_w = r * 0.80
    Block(low, [(0.004, rect(w * 0.96, neck_w, 0.008)), (r + 0.018, rect(w * 0.98, neck_w * 0.95, 0.008, 0, -0.003))], "joint", pair=True).done(0)
    for s in (-1, 1):
        x = s * (drum + 0.0012 + cheek / 2)
        # A cheek: a flat bar with a round end about the pin.
        if kit.LEVEL == 0:
            wide = r * 0.94
            points = [(-wide * 0.80, start - length), (wide * 0.80, start - length)]
            n = 9
            for i in range(n + 1):
                t = math.pi * i / n
                points.append((wide * math.cos(t), wide * math.sin(t)))
            plate_across(up, points, length, x, cheek / 2, "liner" if s != outside else "metal")
        else:
            turned(up, (x - cheek / 2, length, 0), (1, 0, 0), [(r * 0.94, 0), (r * 0.94, cheek)], "liner" if s != outside else "metal", seg=20, pair=True)
            if kit.LEVEL == 1:
                Block(up, [(start, rect(cheek / 2, r * 0.75, 0.001, x)), (length, rect(cheek / 2, r * 0.93, 0.001, x))], "liner" if s != outside else "metal", pair=True).done(0)
        if kit.LEVEL == 0:
            face = x + s * cheek / 2
            turned(up, (face, length, 0), (s, 0, 0), [(r * 0.62, 0.0), (r * 0.62, 0.0022), (r * 0.56, 0.0034), (r * 0.34, 0.0034), (r * 0.32, 0.0016), (0, 0.0016)], "joint", seg=22, pair=True, mats={1: "metal", 2: "metal", 0: "metal"})
            for i in range(5):
                t = 2 * math.pi * (i + 0.25) / 5
                screw(up, (face + s * 0.0034, length + r * 0.45 * math.cos(t), r * 0.45 * math.sin(t)), (s, 0, 0), r * 0.085, "joint", pair=True)


def plate_across(bone, points, y0, x, thin, mat):
    """A flat plate that lies across X: points (z, y from y0)."""
    n = len(points)
    turn = kit.RIG.rest[bone][:3, :3]
    cut = min(0.0014, thin * 0.5)
    centre = np.mean(points, axis=0)
    small = [tuple(np.array(p) + (centre - p) / np.linalg.norm(centre - np.array(p)) * cut) for p in points]
    layers = [(-thin, small), (-thin + cut, points), (thin - cut, points), (thin, small)]
    out, faces, normals, wear = [], [], [], []
    for i, (dx, outline) in enumerate(layers):
        for z, y in outline:
            out.append((x + dx, y0 + y, z))
    role = kit.MATERIALS.index(mat)
    def way(k):
        p, q = np.array(points[(k - 1) % n]), np.array(points[(k + 1) % n])
        d = q - p
        v = np.array([0.0, -d[0], d[1]])
        if v[1] * (points[k][1] - centre[1]) + v[2] * (points[k][0] - centre[0]) < 0:
            v = -v
        return v / np.linalg.norm(v)
    for i in range(3):
        for k in range(n):
            j = (k + 1) % n
            faces.append(((i * n + k, i * n + j, (i + 1) * n + j, (i + 1) * n + k), role))
            tilt = np.array([(-0.7, 0, 0), (0, 0, 0), (0.7, 0, 0)][i])
            flat = None
            if abs(points[j][1] - points[k][1]) < 1e-9 or k in (n - 1, 1):
                d = np.array(points[j]) - np.array(points[k])
                v = np.array([0.0, -d[0], d[1]])
                m = (np.array(points[j]) + np.array(points[k])) / 2 - centre
                flat = v / np.linalg.norm(v) * (1 if v[1] * m[1] + v[2] * m[0] > 0 else -1)
            shine = []
            for c in (k, j, j, k):
                v = (way(c) if flat is None else flat) + tilt
                shine.append(turn @ (v / np.linalg.norm(v)))
            normals.append(shine)
            wear.append([0.0 if i == 1 else 0.8] * 4)
    for layer, s in ((0, -1), (3, 1)):
        faces.append((tuple(layer * n + k for k in range(n)), role))
        normals.append([turn @ np.array([s, 0, 0])] * n)
        wear.append([0.0] * n)
    solid = kit.add([kit.RIG.place(bone, p) for p in out], faces, [{bone: 1.0}] * len(out), wear, normals)
    kit.mirror(solid)


FINGERS = {"Index": (0.0084, 0.0092), "Middle": (0.0087, 0.0095), "Ring": (0.0083, 0.0090), "Pinky": (0.0074, 0.0081), "Thumb": (0.0098, 0.0104)}


def hand():
    bone = "LeftHand"
    knuckles = {f: kit.RIG.to_bone(bone, kit.RIG.rest[f"LeftHand{f}1"][:3, 3]) for f in FINGERS}
    zs = [knuckles[f][2] for f in ("Index", "Middle", "Ring", "Pinky")]
    low, high = min(zs), max(zs)
    middle = (low + high) / 2
    wide = (high - low) / 2 + 0.0085
    y1 = float(np.mean([knuckles[f][1] for f in ("Index", "Middle", "Ring", "Pinky")]))
    x1 = float(np.mean([knuckles[f][0] for f in ("Index", "Middle", "Ring", "Pinky")]))
    palm = [(-0.008, 0.0165, 0.0240, 0.000, 0.000), (0.010, 0.0185, 0.0300, 0.001, middle * 0.35), (y1 * 0.55, 0.0165, wide * 0.97, x1 * 0.5 + 0.002, middle * 0.8), (y1 - 0.008, 0.0125, wide, x1 + 0.001, middle)]
    if kit.LEVEL == 2:
        palm = [palm[0], palm[3]]
    Block(bone, [(y, rect(w, d, 0.0075, x, z)) for y, w, d, x, z in palm], "joint", pair=True).done(0.0028, 1)
    # The plate on the back of the hand: it has the colour of the arms.
    plate = [(0.004, 0.0040, 0.0225, -0.0165, middle * 0.25), (0.012, 0.0058, 0.0270, -0.0180, middle * 0.4), (y1 * 0.6, 0.0055, wide * 0.90, x1 * 0.6 - 0.0165, middle * 0.85), (y1 - 0.014, 0.0045, wide * 0.92, x1 - 0.0125, middle)]
    if kit.LEVEL == 2:
        plate = [plate[1], plate[3]]
    top = Block(bone, [(y, rect(w, d, 0.0032, x, z)) for y, w, d, x, z in plate], "body", pair=True)
    if kit.LEVEL == 0:
        top.recess([(1, 6)], 0.0075, 0.0016)
        bolts(top, bone, [((1, 6), 0.12, 0.10), ((1, 6), 0.88, 0.10)], 0.0024, pair=True)
    top.done(0.0014, 1)
    for f, (thin, deep) in FINGERS.items():
        ends = [np.asarray(kit.RIG.rest[f"LeftHand{f}{k}"][:3, 3]) for k in (1, 2, 3)]
        sizes = [np.linalg.norm(ends[1] - ends[0]), np.linalg.norm(ends[2] - ends[1])]
        sizes.append(sizes[1] * (0.98 if f != "Thumb" else 0.95) + 0.002)
        if f == "Thumb":
            # Its root, a drum in the ball of the hand.
            ball("LeftHandThumb1", (0, 0.002, 0), 0.0135, 12, 6)
        if kit.LEVEL == 2 and f not in ("Middle", "Thumb"):
            continue
        for k, size in enumerate(sizes, 1):
            b = f"LeftHand{f}{k}"
            w, d = thin * (1.04 - 0.07 * k), deep * (1.04 - 0.07 * k)
            if kit.LEVEL == 2:
                d = d if f == "Thumb" else wide * 0.92
                Block(b, [(-0.004, oblong(w * 0.92, d * 0.97)), (size + (0.001 if k < 3 else 0.0), oblong(w * 0.87, d * 0.94))], "joint", pair=True).done(0)
                continue
            if kit.LEVEL == 1:
                Block(b, [(-0.003, oblong(w * 0.92, d * 0.92)), (size + (0.001 if k < 3 else 0.0), oblong(w * 0.86, d * 0.86))], "joint", pair=True).done(0)
                continue
            last = k == 3
            rings = [(0.0030, rect(w * 0.84, d * 0.84, 0.0034)), (0.0058, rect(w, d, 0.0042)), (size - 0.0050, rect(w * 0.95, d * 0.95, 0.0040))]
            rings.append((size + 0.0010, rect(w * 0.56, d * 0.60, 0.0028)) if last else (size - 0.0028, rect(w * 0.80, d * 0.80, 0.0034)))
            Block(b, rings, "cable" if last else "liner", pair=True).done(0)
            # The pin of the joint, across the finger.
            turned(b, (0, 0, 0), (0, 0, 1), [(w * 0.86, -d * 0.90), (w * 0.86, d * 0.90)], "metal", seg=10, pair=True)


# ── Legs (the left one: +x outside, -z front) ────────────────────────

def leg():
    up, low = "LeftUpLeg", "LeftLeg"
    turned(up, (0.004, 0.06, -0.006), (0, 1, 0), [(0.058, 0.0), (0.056, 0.17), (0.048, 0.32)], "joint", seg=16, pair=True)
    # The upper shell. Its upper edge falls to the inside, to clear the hips.
    shell = [(0.0880, 0.0730, 0.0790, 0.008, -0.009), (0.0960, 0.0785, 0.0845, 0.008, -0.009), (0.132, 0.0790, 0.0850, 0.007, -0.009), (0.194, 0.0755, 0.0815, 0.005, -0.008), (0.2015, 0.0710, 0.0770, 0.005, -0.008)]
    lean = [(-0.06, 0.0), (-0.06, 0.0), (0, 0), (0.08, 0.0), (0.08, 0.0)]
    if kit.LEVEL:
        pick = (0, 2, 4) if kit.LEVEL == 1 else (1, 4)
        shell, lean = [shell[i] for i in pick], [lean[i] for i in pick]
    tube = Block(up, [(y, rect(w, d, 0.026, x, z), lean[i]) for i, (y, w, d, x, z) in enumerate(shell)], "leg", pair=True)
    if kit.LEVEL == 0:
        tube.recess([(1, 4), (2, 4)], 0.013, 0.0030)
        tube.recess([(1, 2), (2, 2)], 0.013, 0.0036, "liner")
        tube.recess([(1, 0), (2, 0)], 0.014, 0.0030)
        bolts(tube, up, [((1, 3), 0.5, 0.20), ((2, 3), 0.5, 0.85), ((1, 5), 0.5, 0.20), ((2, 5), 0.5, 0.85), ((1, 1), 0.5, 0.20), ((2, 1), 0.5, 0.85)], 0.0044, pair=True)
    tube.done(0.0028)
    if kit.LEVEL == 0:
        for i in range(3):
            box(up, (0.0845 - 0.0010 * i, 0.1195 + 0.0265 * i, -0.009), (0.0026, 0.0075, 0.031), "leg", pair=True, bevel=0.0010)
    shell = [(0.2115, 0.0680, 0.0735, 0.004, -0.007), (0.2190, 0.0730, 0.0785, 0.004, -0.007), (0.287, 0.0690, 0.0740, 0.002, -0.005), (0.350, 0.0640, 0.0690, 0.001, -0.004), (0.3575, 0.0598, 0.0648, 0.001, -0.004)]
    lean = [(0.10, 0.0), (0.10, 0.0), (0, 0), (0.0, -0.30), (0.0, -0.30)]
    if kit.LEVEL:
        pick = (0, 2, 4) if kit.LEVEL == 1 else (1, 4)
        shell, lean = [shell[i] for i in pick], [lean[i] for i in pick]
    tube = Block(up, [(y, rect(w, d, 0.023, x, z), lean[i]) for i, (y, w, d, x, z) in enumerate(shell)], "leg", pair=True)
    if kit.LEVEL == 0:
        tube.recess([(1, 4)], 0.012, 0.0026, "liner")
        tube.recess([(1, 2), (2, 2)], 0.013, 0.0026)
        bolts(tube, up, [((2, 4), 0.2, 0.45), ((2, 4), 0.8, 0.45), ((1, 3), 0.5, 0.25), ((1, 5), 0.5, 0.25)], 0.0040, pair=True)
    tube.done(0.0026)
    hinge(up, low, 0.4365, 0.0510, 0.0315, 0.0130, 0.348, outside=1)
    # The knee cap rides on the shin.
    cap = [(-0.046, 0.028, -0.0650), (-0.033, 0.040, -0.0720), (0.018, 0.043, -0.0750), (0.043, 0.036, -0.0710), (0.051, 0.031, -0.0670)]
    if kit.LEVEL:
        cap = [cap[0], cap[2], cap[4]] if kit.LEVEL == 1 else [cap[1], cap[3]]

    def shield(w, z):
        o = [(-w, z + 0.034), (-w, z + 0.018), (-w + 0.018, z), (w - 0.018, z), (w, z + 0.018), (w, z + 0.034), (w - 0.012, z + 0.036), (w - 0.022, z + 0.016), (-w + 0.022, z + 0.016), (-w + 0.012, z + 0.036)]
        return list(reversed(o))
    plate = Block(low, [(y, shield(w, z)) for y, w, z in cap], "leg", pair=True)
    if kit.LEVEL == 0:
        plate.recess([(1, 6)], 0.0085, 0.0026)
        bolts(plate, low, [((2, 6), 0.5, 0.5)], 0.0040, pair=True)
    plate.done(0.0024)
    if kit.LEVEL < 2:
        for x in (-0.027, 0.027):
            box(low, (x, 0.053, -0.049), (0.0065, 0.018, 0.013), "liner", pair=True, bevel=0.0012)
    # The shin: narrow in front, full behind.
    rows = [(0.0600, 0.0485, 0.0540, 0.006), (0.0695, 0.0540, 0.0590, 0.006), (0.140, 0.0545, 0.0600, 0.007), (0.225, 0.0490, 0.0535, 0.005), (0.330, 0.0415, 0.0450, 0.002), (0.385, 0.0385, 0.0415, 0.001), (0.3925, 0.0355, 0.0385, 0.001)]
    lean = [(0, -0.24), (0, -0.24), (0, 0), (0, 0), (0, 0), (0, 0.10), (0, 0.10)]
    if kit.LEVEL:
        pick = (0, 2, 3, 6) if kit.LEVEL == 1 else (1, 2, 6)
        rows, lean = [rows[i] for i in pick], [lean[i] for i in pick]

    def calf(w, d, z):
        front, back = d * 0.42, d * 0.36
        o = [(-w + back, z + d), (w - back, z + d), (w, z + d - back), (w, z - d + front), (w * 0.40, z - d), (-w * 0.40, z - d), (-w, z - d + front), (-w, z + d - back)]
        return o
    tube = Block(low, [(y, calf(w, d, z), lean[i]) for i, (y, w, d, z) in enumerate(rows)], "leg", pair=True)
    if kit.LEVEL == 0:
        tube.recess([(2, 4), (3, 4), (4, 4)], 0.0095, 0.0026)
        tube.recess([(2, 2), (3, 2)], 0.0115, 0.0032, "liner")
        tube.recess([(2, 6), (3, 6)], 0.0115, 0.0032)
        tube.recess([(2, 0), (3, 0)], 0.0120, 0.0040, "liner", "liner")
        bolts(tube, low, [((1, 3), 0.5, 0.35), ((1, 5), 0.5, 0.35), ((4, 3), 0.5, 0.78), ((4, 5), 0.5, 0.78), ((4, 2), 0.5, 0.45), ((4, 6), 0.5, 0.45)], 0.0040, pair=True)
    tube.done(0.0026)
    if kit.LEVEL == 0:
        for i in range(5):
            y = 0.158 + 0.0265 * i
            box(low, (0, y, 0.0645 - 0.0022 * i), (0.0215 - 0.0010 * i, 0.0068, 0.0040), "joint", pair=True, bevel=0.0012)
    ankle()


def ankle():
    low, foot = "LeftLeg", "LeftFoot"
    turned(low, (0, 0.385, 0), (0, 1, 0), [(0.031, 0.0), (0.031, 0.012), (0.034, 0.014), (0.034, 0.024), (0.031, 0.026), (0.028, 0.026), (0.028, 0.06)] if kit.LEVEL == 0 else [(0.033, 0), (0.031, 0.06)],
           "metal", seg=20, pair=True, mats={0: "joint", 5: "joint"})
    ball(low, (0, 0.4555, 0), 0.0325, 16, 8)
    # Two rods behind the ankle, from the calf to the heel.
    cable([(low, (0.021, 0.372, 0.029)), (low, (0.021, 0.405, 0.033))], 0.0078, "liner", pair=True, steps=1)
    cable([(low, (-0.021, 0.372, 0.029)), (low, (-0.021, 0.405, 0.033))], 0.0078, "liner", pair=True, steps=1)
    x0, y0, z0 = kit.RIG.rest[foot][:3, 3]
    for s in (-0.021, 0.021):
        at = kit.RIG.to_bone(foot, (x0 + s, 0.052, z0 - 0.040))
        cable([(low, (s, 0.400, 0.033)), (foot, at)], 0.0048, "metal", pair=True, steps=3)


def outline_of_foot(rows, grow=0.0, x0=0.0):
    """From above, from the heel to the toes: rows (z, inside half, outside half) about the foot's middle line."""
    left = [(x0 + shift + o + grow, z) for z, i, o, shift in rows]
    right = [(x0 + shift - i - grow, z) for z, i, o, shift in reversed(rows)]
    return left + right


def foot():
    x0 = kit.RIG.rest["LeftFoot"][0, 3]
    bone, toe = "LeftFoot", "LeftToeBase"
    heel = [(-0.1050, 0.018, 0.018, 0.0), (-0.088, 0.029, 0.029, 0.0), (-0.030, 0.0300, 0.0310, 0.003), (0.040, 0.0335, 0.0365, 0.009), (0.0885, 0.0355, 0.0380, 0.014)]
    if kit.LEVEL == 2:
        heel = [heel[0], heel[1], heel[4]]
    def at(shrink, front=0.0, rear=0.0):
        rows = []
        for z, i, o, s in heel:
            zz = max(z, -0.1050 + rear)
            zz = min(zz, 0.0885 - front)
            rows.append((zz, i * shrink, o * shrink, s))
        return outline_of_foot(rows, 0.0, x0)
    sole = Block("World", [(0.0, at(0.97, 0.001, 0.003)), (0.004, at(1.03, 0, 0)), (0.0135, at(1.03, 0, 0)), (0.0160, at(0.985, 0.001, 0.002))], "joint", owner=bone, pair=True)
    sole.done(0.0014, 1)
    body = Block("World", [(0.0150, at(0.985, 0.002, 0.002)), (0.038, at(0.98, 0.003, 0.003), (0, 0)), (0.053, at(0.88, 0.014, 0.010), (0, -0.16)), (0.066, at(0.76, 0.044, 0.018), (0, -0.20)), (0.0730, at(0.66, 0.058, 0.026), (0, -0.20))], "leg", owner=bone, pair=True)
    if kit.LEVEL == 0:
        n = len(heel)
        body.recess([(0, 1), (0, 2)], 0.0062, 0.0022, "liner")
        body.recess([(0, n + 1), (0, n + 2)], 0.0062, 0.0022)
        for key, u in (((0, 3), 0.55), ((0, n), 0.45)):
            p, normal = body.spot(key, u, 0.55)
            screw(bone, kit.RIG.to_bone(bone, p), kit.RIG.rest[bone][:3, :3].T @ normal, 0.0036, pair=True)
    body.done(0.0024)
    if kit.LEVEL == 0:
        # A bolt in the heel.
        turned(bone, kit.RIG.to_bone(bone, (x0, 0.0415, -0.1005)), kit.RIG.rest[bone][:3, :3].T @ np.array([0, 0, -1.0]), [(0.0100, 0.0), (0.0100, 0.0040), (0.0084, 0.0054), (0.0055, 0.0054), (0.0050, 0.0032), (0, 0.0032)], "metal", seg=16, pair=True, mats={4: "joint", 3: "joint"})
    front = [(0.0915, 0.0355, 0.0380, 0.014), (0.122, 0.0335, 0.0360, 0.016), (0.146, 0.0260, 0.0270, 0.0165), (0.1570, 0.0135, 0.0145, 0.0165)]
    if kit.LEVEL == 2:
        front = [front[0], front[2], front[3]]
    def tip(shrink, end=0.0):
        return outline_of_foot([(min(z, 0.1570 - end), i * shrink, o * shrink, s) for z, i, o, s in front], 0.0, x0)
    Block("World", [(0.0, tip(0.97, 0.006), (0, 0.0)), (0.004, tip(1.03)), (0.0120, tip(1.03)), (0.0140, tip(0.985, 0.002))], "joint", owner=toe, pair=True).done(0.0014, 1)
    cap = Block("World", [(0.0130, tip(0.985, 0.002)), (0.030, tip(0.97, 0.004)), (0.041, tip(0.86, 0.020), (0, -0.10))], "leg", owner=toe, pair=True)
    if kit.LEVEL == 0:
        cap.done(0.0026)
    else:
        cap.done(0)
    # The gusset between the two halves.
    Block("World", [(0.006, rect(0.032, 0.012, 0.004, x0 + 0.015, 0.090)), (0.031, rect(0.030, 0.012, 0.004, x0 + 0.015, 0.088))], "joint", owner=bone, pair=True).done(0)


def build():
    for part in (head, neck, chest, belly, hips, arm, hand, leg, foot):
        part()
