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


TIPS = ("Index", "Middle", "Ring")


def strong(trigger, web=0.043, thumb=(0.017, 0.030, 0.016), pistol=False, **other):
    """The right hand round a pistol grip, the web high under the frame, the index finger along it. `trigger`: (y, z) of its middle."""
    y, z = trigger
    return {
        "fingers": aim(2, -24), "palm": (0.91, 0.0, 0.41),
        "place": ("knuckles", (-0.018, 0.006, -0.014 if pistol else -0.012)),
        "bend": {
            "Thumb": (62, 10, 0, 10, 5) if pistol else (70, 0, 10, 20, 10),
            "Index": (4, 8, 6, 4),
            "Middle": (0, 30, 86, 50) if pistol else (0, 30, 84, 48),
            "Ring": (0, 32, 86, 50) if pistol else (0, 32, 84, 48),
            "Pinky": (-2, 30, 84, 46) if pistol else (-2, 36, 80, 44),
        },
        "touch": {"web": 1.4, "heel": 0.6, "ball": 0.4, "knuckles": 0.5,
                  "Middle2": 1.0, "Middle3": 1.0, "Ring2": 1.0, "Ring3": 1.0, "Pinky2": 1.0, "Pinky3": 1.0,
                  "Thumb3": 0.7, "Index2": 0.4, "Index3": 0.6},
        "at": [("web", (-0.004 if pistol else -0.002, web, None), 1.0), ("Thumb3", thumb, 0.6 if pistol else 0.5),
               ("Index3", (None, y + (0.0 if pistol else 0.003), None), 0.3), ("Middle2", (None, web - 0.041, None), 0.6)],
        **other,
        # The same hand with the finger on the trigger.
        "trigger": {"at": [("Index3", (-0.002, y, z), 1.0)], "bend": (2, 30, 42, 20)},
    }


def cupped(thumb=0.048, index=0.003, **other):
    """The left hand of a two-handed pistol hold: its heel on the free left panel, its fingers over the right hand's, both thumbs forward."""
    return {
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
        "at": [("Thumb3", (None, thumb, None), 0.5), ("Index2", (None, index, None), 0.6)],
        **other,
    }


UNDER_TOUCH = {"ball": 0.6, "heel": 0.3, "knuckles": 1.0,
               "Index2": 0.7, "Index3": 1.0, "Middle2": 0.7, "Middle3": 1.0, "Ring2": 0.7, "Ring3": 1.0,
               "Pinky2": 0.6, "Pinky3": 1.0, "Thumb2": 0.4, "Thumb3": 1.0}


def under(z, bottom, **other):
    """The left hand open under a handguard whose underside is at `bottom`, its knuckles at `z`; the tips stay below the top rail."""
    return {
        "fingers": (-0.80, 0.02, 0.60), "palm": (-0.10, 0.99, 0.0),
        "place": ("knuckles", (0.008, bottom - 0.002, z)),
        "bend": {
            "Thumb": (20, 20, 0, 6, 0),
            "Index": (2, 60, 40, 22),
            "Middle": (0, 62, 42, 24),
            "Ring": (0, 64, 42, 24),
            "Pinky": (-2, 66, 40, 22),
        },
        "touch": UNDER_TOUCH,
        "at": [("Thumb3", (None, bottom + 0.022, None), 0.3), ("knuckles", (None, None, z), 0.5),
               *((f"{f}3", (None, bottom + 0.033, None), 0.5) for f in TIPS)],
        **other,
    }


def under_small(z, bottom, **other):
    """The same for the smaller hand, which has to reach round it further."""
    return {
        **under(z, bottom),
        "fingers": (-0.76, 0.20, 0.62), "palm": (0.26, 0.966, 0.0),
        "place": ("knuckles", (-0.002, bottom - 0.002, z)),
        "bend": {
            "Thumb": (20, 20, 0, 6, 0),
            "Index": (2, 52, 42, 22),
            "Middle": (0, 54, 44, 24),
            "Ring": (0, 56, 46, 24),
            "Pinky": (-2, 58, 44, 24),
        },
        "at": [("Thumb3", (None, bottom + 0.024, None), 0.3), ("knuckles", (None, None, z), 0.5),
               *((f"{f}3", (None, bottom + 0.032, None), 0.45) for f in TIPS)],
        **other,
    }


def long_gun(z, bottom, half, top, web=0.043, trigger=(0.034, 0.060), near=0.13, **right):
    """A gun with a pistol grip and a handguard: `bottom`, `half` and `top` of its outline round the left hand at `z`."""
    edge = min(0.012, half * 0.5)
    return {
        "box": ((-0.075, -0.13, -0.11), (0.075, 0.12, 0.15)),
        "box_left": ((-0.085, bottom - 0.065, z - near), (0.085, bottom + 0.085, z + 0.14)),
        # Slots are holes in the handguard; a hand rests on its outline.
        "fill": [((z - 0.12, z + 0.14), ((half * 0.55, bottom), (half, bottom + edge), (half, top - edge), (half * 0.55, top)))],
        "right": strong(trigger, web, **right),
        "left": under(z, bottom),
        "small": {"right": {"fingers": aim(15, -24)}, "left": under_small(z - 0.006, bottom)},
    }


def pistol(trigger, web=0.045, thumb=0.048, **right):
    return {
        "box": ((-0.075, -0.13, -0.11), (0.075, 0.10, 0.15)),
        "over_right": True,
        "right": strong(trigger, web, (0.017, web - 0.005, 0.012), pistol=True, **right),
        "left": cupped(thumb, web - 0.042),
        "small": {"left": {"fingers": aim(-18, -28)}},
    }


# `small`: what the smaller hands of the female body do another way.
GRIPS = {
    "wren": pistol((0.036, 0.070)),
    "forge": long_gun(0.282, 0.068, 0.021, 0.124),
}
# First tries that nobody has finished by eye; solved only when asked for by name (--no-write --views).
DRAFTS = {
    "lancer": pistol((0.036, 0.071)),
    "anvil": pistol((0.034, 0.056), web=0.040, thumb=0.036),
    "viper": long_gun(0.207, 0.064, 0.019, 0.112, web=0.046, trigger=(0.033, 0.059)),
    "hush": long_gun(0.202, 0.061, 0.020, 0.110, web=0.046, trigger=(0.033, 0.059)),
    "tally": long_gun(0.296, 0.076, 0.020, 0.118, trigger=(0.036, 0.065)),
    "kestrel": long_gun(0.256, 0.053, 0.018, 0.108, web=0.036, trigger=(0.036, 0.065)),
    "arc": long_gun(0.142, 0.058, 0.019, 0.108, web=0.052, trigger=(0.048, 0.059), near=0.09),
    "pike": long_gun(0.267, 0.058, 0.017, 0.100, web=0.036, trigger=(0.040, 0.066)),
    "grinder": long_gun(0.392, 0.066, 0.030, 0.120, trigger=(0.034, 0.059)),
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


def for_body(gun, body):
    spec = {**DRAFTS, **GRIPS}[gun]
    small = spec.get("small", {}) if body == "f" else {}
    return {**spec, **{side: {**spec[side], **other} for side, other in small.items()}}
