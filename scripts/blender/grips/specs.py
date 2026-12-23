"""How each gun is held, in words a person can check against a photo of a real hold.

Everything is in the gun's frame, metres: +X its left, +Y up, +Z towards the muzzle, the
middle of the grip at the origin. For a hand:

  fingers, palm   which way the fingers and the palm point before the hand settles
  place           (pad or joint, point): what goes where to begin with
  bend            degrees per finger: spread, knuckle, middle, tip; the thumb: across, swing, twist, knuckle, tip
  touch           pads that have to lie on the gun, and how much that matters
  at              (pad, joint or fingertip, point with None for "anywhere", how much)
  stay            (finger bone, axis, least, most, how much): all its skin stays within
  face            (pad, direction, how much)
  pull            the index finger's bend on the trigger; where the trigger is comes from the GLB
  mind*           how strongly the hand keeps to `bend`, `fingers`/`palm` and `place`
"""

from math import cos, radians, sin


def aim(up, left=0.0):
    """A direction `up` degrees above the bore and `left` degrees to the gun's left."""
    return (sin(radians(left)) * cos(radians(up)), sin(radians(up)), cos(radians(left)) * cos(radians(up)))


TIPS = ("Index", "Middle", "Ring")


def strong(web=0.043, along=0.037, thumb=(0.017, 0.030, 0.016), pistol=False, **other):
    """The right hand round a pistol grip, the web high under the frame; the index finger lies `along` the frame at that height."""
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
               ("Index3", (None, along, None), 0.3), ("Middle2", (None, web - 0.041, None), 0.6)],
        "pull": (4, 24, 44, 24),
        **other,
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
        # The thumb lies along the frame, clear of the trigger, and all of it on the left.
        "stay": [("Thumb3", "y", thumb - 0.013, None, 1.6), ("Thumb3", "x", 0.003, None, 1.6)],
        **other,
    }


UNDER_TOUCH = {"ball": 0.6, "heel": 0.3, "knuckles": 1.0,
               "Index2": 0.7, "Index3": 1.0, "Middle2": 0.7, "Middle3": 1.0, "Ring2": 0.7, "Ring3": 1.0,
               "Pinky2": 0.6, "Pinky3": 1.0, "Thumb2": 0.4, "Thumb3": 1.0}


def under(z, bottom, half, top, **other):
    """The left hand open under a handguard whose underside is at `bottom`, its knuckles at `z`; the tips stay below the top rail."""
    return {
        "fingers": (-0.76, 0.20, 0.62), "palm": (0.26, 0.966, 0.0),
        "place": ("knuckles", (-0.002, bottom - 0.002, z)),
        "bend": {
            "Thumb": (20, 20, 0, 6, 0),
            "Index": (2, 52, 42, 22),
            "Middle": (0, 54, 44, 24),
            "Ring": (0, 56, 46, 24),
            "Pinky": (-2, 58, 44, 24),
        },
        "touch": UNDER_TOUCH,
        "at": [("Thumb3", (None, bottom + 0.024, None), 0.3), ("knuckles", (None, None, z), 0.5),
               *((f"{f}3", (None, bottom + 0.028, None), 0.7) for f in TIPS)],
        "stay": [*((f"{f}3", "y", None, top - 0.007, 1.5) for f in (*TIPS, "Pinky")), *((f"{f}3", "x", None, 0.002, 0.5) for f in (*TIPS, "Pinky")),
                 ("Thumb3", "x", half * 0.6, None, 0.8), ("Thumb3", "y", bottom + 0.004, top - 0.004, 0.8)],
        **other,
    }


def fore_fist(y, z, **other):
    """The left hand closed round a stub grip under the barrel, its middle at (y, z): the thumb up along the frame, the forearm coming from the left."""
    return {
        "fingers": aim(4, -12), "palm": (-0.98, 0.0, -0.2),
        "place": ("knuckles", (0.016, y - 0.004, z - 0.008)),
        "bend": {
            "Thumb": (40, 10, 0, 6, 4),
            "Index": (4, 40, 80, 44),
            "Middle": (0, 40, 86, 48),
            "Ring": (0, 40, 86, 48),
            "Pinky": (-2, 40, 84, 46),
        },
        "touch": {"ball": 0.8, "heel": 0.4, "knuckles": 0.6, "Index2": 0.8, "Index3": 0.8, "Middle2": 1.0, "Middle3": 1.0,
                  "Ring2": 0.7, "Ring3": 0.8, "Thumb3": 0.6},
        "at": [("Middle2", (None, y + 0.010, None), 0.5), ("Thumb3", (None, y + 0.034, None), 0.5)],
        "stay": [("Thumb3", "x", 0.004, None, 0.8), *((f"{f}3", "x", None, 0.004, 0.5) for f in TIPS)],
        **other,
    }


def long_gun(z, bottom, half, top, web=0.043, along=0.050, near=0.13, **right):
    """A gun with a pistol grip and a handguard: `bottom`, `half` and `top` of its outline round the left hand at `z`."""
    edge = min(0.012, half * 0.5)
    return {
        "box": ((-0.080, -0.13, -0.11), (0.080, 0.12, 0.16)),
        "box_left": ((-0.090, bottom - 0.080, z - near), (0.090, bottom + 0.100, z + 0.14)),
        # Slots are holes in the handguard; a hand rests on its outline.
        "fill": [((z - 0.12, z + 0.14), ((half * 0.55, bottom), (half, bottom + edge), (half, top - edge), (half * 0.55, top)))],
        "right": strong(web, along, **right),
        "left": under(z, bottom, half, top),
        "small": {"right": {"fingers": aim(15, -24)}},
    }


def pistol(web=0.045, thumb=0.048, along=0.047, **right):
    return {
        "box": ((-0.080, -0.13, -0.11), (0.080, 0.12, 0.16)),
        "over_right": True,
        "right": strong(web, along, (0.017, web - 0.005, 0.012), pistol=True, **right),
        "left": cupped(thumb, web - 0.042),
        "small": {"left": {"fingers": aim(-18, -28)}},
    }


def stock_wrist(z, bottom, half, top):
    """A straight stock without a pistol grip (the Breach): the strong hand over its neck, turned down along the slope, the thumb across the top."""
    return {
        "box": ((-0.080, -0.13, -0.11), (0.080, 0.12, 0.16)),
        "box_left": ((-0.090, bottom - 0.080, z - 0.13), (0.090, bottom + 0.120, z + 0.14)),
        "right": {
            **strong(),
            "fingers": aim(-20, -4), "palm": (0.86, 0.0, 0.50), "mind_turn": 0.5,
            "place": ("knuckles", (-0.018, -0.004, 0.016)),
            "at": [("web", (-0.002, 0.048, None), 1.0), ("Thumb3", (0.014, 0.034, None), 0.4),
                   ("Index3", (None, 0.023, None), 0.4), ("Middle2", (None, -0.004, None), 0.4)],
            # The neck is wide and slants away: the little finger only follows.
            "touch": {**strong()["touch"], "Pinky2": 0.4, "Pinky3": 0.6},
        },
        "left": under(z, bottom, half, top),
    }


def stub_gun(y, z, **right):
    """A pistol with a stub grip in front (the Hornet): one hand on each."""
    both = pistol(**right)
    return {
        "box": both["box"], "box_left": ((-0.080, -0.10, z - 0.13), (0.080, 0.12, z + 0.12)),
        "right": both["right"], "left": fore_fist(y, z),
    }


# `small`: what the smaller hands of the female body do another way.
GRIPS = {
    "wren": pistol(),
    "forge": long_gun(0.282, 0.068, 0.021, 0.124),
    "lancer": pistol(thumb=0.040),
    "anvil": pistol(web=0.040, thumb=0.036, along=0.044),
    "viper": long_gun(0.176, 0.064, 0.019, 0.112, web=0.046),
    "hush": long_gun(0.202, 0.061, 0.020, 0.110, web=0.046),
    "tally": long_gun(0.296, 0.076, 0.020, 0.118),
    "kestrel": long_gun(0.256, 0.053, 0.018, 0.108, web=0.036),
    "arc": long_gun(0.142, 0.058, 0.019, 0.108, web=0.052, along=0.064, near=0.09),
    "pike": long_gun(0.267, 0.058, 0.017, 0.100, web=0.041),
    "breach": stock_wrist(0.358, 0.008, 0.019, 0.064),
    "hornet": stub_gun(0.019, 0.137),
    "grinder": long_gun(0.360, 0.066, 0.030, 0.120),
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
    spec = GRIPS[gun]
    small = spec.get("small", {}) if body == "f" else {}
    return {**spec, **{side: {**spec[side], **other} for side, other in small.items()}}
