"""How each gun is held, in words a person can check against a photo of a real hold.

Everything is in the gun's frame, metres: +X its left, +Y up, +Z towards the muzzle, the
middle of the grip at the origin. For a hand:

  fingers, palm   which way the fingers and the palm point before the hand settles
  place           (pad or joint, point): what goes where to begin with
  bend            degrees per finger: spread, knuckle, middle, tip; the thumb: across, swing, twist, knuckle, tip
  touch           pads that have to lie on the gun, and how much that matters
  at              (pad, joint or fingertip, point with None for "anywhere", how much)
  mind*           how strongly the hand keeps to `bend`, `fingers`/`palm` and `place`
"""

from math import cos, radians, sin


def aim(up, left=0.0):
    """A direction `up` degrees above the bore and `left` degrees to the gun's left."""
    return (sin(radians(left)) * cos(radians(up)), sin(radians(up)), cos(radians(left)) * cos(radians(up)))


GRIPS = {
    "wren": {
        "box": ((-0.075, -0.13, -0.11), (0.075, 0.10, 0.15)),
        "over_right": True,
        "right": {
            "fingers": aim(2, -24), "palm": (0.91, 0.0, 0.41),
            "place": ("knuckles", (-0.018, 0.006, -0.014)),
            "bend": {
                "Thumb": (62, 10, 0, 10, 5),
                "Index": (4, 8, 6, 4),
                "Middle": (0, 30, 86, 50),
                "Ring": (0, 32, 86, 50),
                "Pinky": (-2, 30, 84, 46),
            },
            "touch": {"web": 1.4, "heel": 0.6, "ball": 0.4, "knuckles": 0.5,
                      "Middle2": 1.0, "Middle3": 1.0, "Ring2": 1.0, "Ring3": 1.0, "Pinky2": 1.0, "Pinky3": 1.0,
                      "Thumb3": 0.7, "Index2": 0.4, "Index3": 0.6},
            "at": [("web", (-0.004, 0.045, None), 1.0), ("Thumb3", (0.017, 0.040, 0.012), 0.6), ("Index3", (None, 0.036, None), 0.3), ("Middle2", (None, 0.002, None), 0.6)],
        },
        "trigger": {"at": [("Index3", (-0.002, 0.036, 0.070), 1.0)], "bend": (2, 30, 42, 20)},
        "left": {
            "fingers": aim(-24, -14), "palm": (-1.0, 0.1, -0.15),
            "place": ("ball", (0.022, 0.0, 0.0)),
            "bend": {
                "Thumb": (12, 22, 0, 4, 0),
                "Index": (0, 40, 52, 30),
                "Middle": (0, 44, 56, 32),
                "Ring": (0, 46, 58, 32),
                "Pinky": (0, 46, 56, 30),
            },
            "touch": {"ball": 1.0, "heel": 0.6, "knuckles": 0.8,
                      "Index2": 0.8, "Index3": 1.0, "Middle2": 0.8, "Middle3": 1.0, "Ring2": 0.8, "Ring3": 1.0,
                      "Pinky2": 0.6, "Pinky3": 0.8, "Thumb2": 0.4, "Thumb3": 0.8},
            "at": [("Thumb3", (None, 0.048, None), 0.5), ("Index2", (None, 0.003, None), 0.6)],
        },
    },
    "forge": {
        "box": ((-0.075, -0.13, -0.11), (0.075, 0.12, 0.15)),
        "box_left": ((-0.085, 0.0, 0.15), (0.085, 0.15, 0.42)),
        # The handguard's slots are holes; a hand rests on its outline.
        "fill": [((0.16, 0.42), ((0.011, 0.068), (0.021, 0.080), (0.021, 0.111), (0.011, 0.124)))],
        "right": {
            "fingers": aim(2, -24), "palm": (0.91, 0.0, 0.41),
            "place": ("knuckles", (-0.018, 0.006, -0.012)),
            "bend": {
                "Thumb": (70, 0, 10, 20, 10),
                "Index": (4, 8, 6, 4),
                "Middle": (0, 30, 84, 48),
                "Ring": (0, 32, 84, 48),
                "Pinky": (-2, 36, 80, 44),
            },
            "touch": {"web": 1.4, "heel": 0.6, "ball": 0.4, "knuckles": 0.5,
                      "Middle2": 1.0, "Middle3": 1.0, "Ring2": 1.0, "Ring3": 1.0, "Pinky2": 1.0, "Pinky3": 1.0,
                      "Thumb3": 0.7, "Index2": 0.4, "Index3": 0.6},
            "at": [("web", (-0.002, 0.043, None), 1.0), ("Thumb3", (0.017, 0.030, 0.016), 0.5),
                   ("Index3", (None, 0.037, None), 0.3), ("Middle2", (None, 0.004, None), 0.6)],
        },
        "trigger": {"at": [("Index3", (-0.002, 0.034, 0.060), 1.0)], "bend": (2, 30, 42, 20)},
        "left": {
            "fingers": (-0.80, 0.02, 0.60), "palm": (-0.10, 0.99, 0.0),
            "place": ("knuckles", (0.008, 0.066, 0.282)),
            "bend": {
                "Thumb": (20, 20, 0, 6, 0),
                "Index": (2, 60, 40, 22),
                "Middle": (0, 62, 42, 24),
                "Ring": (0, 64, 42, 24),
                "Pinky": (-2, 66, 40, 22),
            },
            "touch": {"ball": 0.6, "heel": 0.3, "knuckles": 1.0,
                      "Index2": 0.7, "Index3": 1.0, "Middle2": 0.7, "Middle3": 1.0, "Ring2": 0.7, "Ring3": 1.0,
                      "Pinky2": 0.6, "Pinky3": 1.0, "Thumb2": 0.4, "Thumb3": 1.0},
            "at": [("Thumb3", (None, 0.090, None), 0.3), ("knuckles", (None, None, 0.282), 0.5),
                   *((f"{f}3", (None, 0.101, None), 0.5) for f in ("Index", "Middle", "Ring"))],
        },
    },
}


# The left hand away from its hold, in degrees like the bends above: on its way, and round a magazine.
SHAPES = {
    "open": {"Thumb": (30, 6, 0, 8, 10), "Index": (4, 22, 24, 12), "Middle": (0, 26, 28, 14),
             "Ring": (-2, 30, 32, 16), "Pinky": (-6, 34, 34, 16)},
    "carry": {"Thumb": (52, 18, 10, 14, 18), "Index": (2, 46, 46, 22), "Middle": (0, 50, 50, 24),
              "Ring": (0, 54, 54, 26), "Pinky": (-2, 58, 54, 26)},
}


def prism(span, profile):
    """Triangles, wound outwards, of a bar along the bore; `profile`: the left half of its outline from below."""
    import numpy as np
    outline = [*profile, *((-x, y) for x, y in reversed(profile))]
    near, far = (np.array([(x, y, z) for x, y in outline]) for z in span)
    n = len(outline)
    out = [(far[0], far[i], far[i + 1]) for i in range(1, n - 1)]
    out += [(near[0], near[i + 1], near[i]) for i in range(1, n - 1)]
    for i in range(n):
        j = (i + 1) % n
        out += [(near[i], near[j], far[j]), (near[i], far[j], far[i])]
    return np.array(out)


# What the smaller hand of the female body does another way: {gun: {side: {key: value}}}.
SMALL_HAND = {
    "wren": {"left": {"fingers": aim(-18, -28)}},
    "forge": {"right": {"fingers": aim(15, -24)}, "left": {
        "fingers": (-0.76, 0.20, 0.62), "palm": (0.26, 0.966, 0.0),
        "place": ("knuckles", (-0.002, 0.066, 0.276)),
        "bend": {
            "Thumb": (20, 20, 0, 6, 0),
            "Index": (2, 52, 42, 22),
            "Middle": (0, 54, 44, 24),
            "Ring": (0, 56, 46, 24),
            "Pinky": (-2, 58, 44, 24),
        },
        "at": [("Thumb3", (None, 0.092, None), 0.3), ("knuckles", (None, None, 0.276), 0.5),
               *((f"{f}3", (None, 0.104, None), 0.25) for f in ("Index", "Middle", "Ring"))],
    }},
}


def for_body(gun, body):
    spec = GRIPS[gun]
    if body != "f" or gun not in SMALL_HAND:
        return spec
    return {**spec, **{side: {**spec[side], **other} for side, other in SMALL_HAND[gun].items()}}
