"""The player's outfits as data. make_outfits.py builds them, on either body.

Metres. Heights of trousers and boots are for a body with its hips at 0.973 m and are scaled to the
others. Places round the body are turns: 0 ahead, 0.25 its left side, 0.5 behind.
"""

# The colour word of each zone, in the order the game reads them (red vertex colour = number / 8).
# Only "main" takes the pattern of the cloth.
ZONES = ("main", "panel", "trim", "accent", "sole", "tone", "rib", "inside")
ZONE = {name: number for number, name in enumerate(ZONES)}

# Blender file and mesh of each body.
BODIES = {"m": ("gt_m_body.blend", "gt_m_body"), "f": ("gt_f_body_swat.blend", "gt_f_body")}

# First person keeps its outline only if the sleeve ends this far above the elbow (metres on the arm).
SLEEVE_END = {"watch": 0.028, "marshal": 0.030}

OUTFITS = {
    "watch": {
        "top": {
            "pad": 0.017,  # off the body
            "blouse": 0.015,  # more just over the hem
            "blouse_back": 0.004,  # the same behind: with more it stands off like a bag in a crouch
            "drape": 0.30,  # how far the waist hangs straight instead of going in
            "rib": 0.055,  # height of the ribbed hem
            "hem": -0.080,  # over the hips
            "creases": 1.0,  # depth of TRUNK_CREASES
            "gather": {"count": 17, "height": (0.0016, 0.0034)},
            "knit": True,
            "collar": "roll",
            "patch_edge": 0.170,  # lower edge of the shoulder patches under the neck
        },
        "sleeve": {"tight": False, "cuff": 0.034},
        "legs": {"end": 0.088, "wide": 0.017, "straight": 0.80, "turn_up": 0.050},
        "boots": {"top": 0.150, "laces": False},
        "hat": "knitted cap",
    },
    "marshal": {
        "top": {
            "pad": 0.015,
            "blouse": 0.006,
            "blouse_back": 0.002,
            "drape": 0.18,
            "rib": 0.030,
            "hem": -0.070,
            "creases": 0.6,
            "gather": {"count": 9, "height": (0.0010, 0.0022)},
            "collar": "stand",
            "yoke": 0.125,  # lower edge of the yoke under the neck
            "zip": True,
            "pockets": True,
            "butt_pad": True,
            "back_plate": True,
        },
        "sleeve": {"tight": True, "cuff": 0.026},
        "legs": {"end": 0.185, "wide": 0.012, "straight": 0.42, "tucked": True, "knees": True, "pocket": True},
        "boots": {"top": 0.225, "laces": True},
        "hat": "cap and ear defenders",
    },
}

# Creases as they are pulled in cloth, the same on both sides:
# part of the way from hem to neck, turns, angle, width, length, height.
TRUNK_CREASES = (
    (0.30, 0.20, 0.75, 0.013, 0.09, 0.007),
    (0.255, 0.185, 0.6, 0.012, 0.08, 0.006),
    (0.21, 0.22, 0.45, 0.013, 0.08, 0.006),
    (0.16, 0.20, 0.25, 0.012, 0.08, 0.005),
    (0.31, 0.31, -0.7, 0.013, 0.09, 0.008),
    (0.25, 0.33, -0.5, 0.013, 0.08, 0.007),
    (0.19, 0.36, -0.3, 0.013, 0.10, 0.007),
    (0.13, 0.40, -0.15, 0.013, 0.11, 0.006),
    (0.08, 0.44, 0.1, 0.012, 0.10, 0.005),
    (0.36, 0.13, 1.0, 0.011, 0.07, 0.004),
    (0.37, 0.38, -1.0, 0.011, 0.07, 0.005),
)
