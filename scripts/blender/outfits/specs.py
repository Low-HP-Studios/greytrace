"""The player's outfits as data. make_outfits.py builds them, on either body.

Metres. Heights of trousers and boots are for a body with its hips at 0.973 m and are scaled to the
others. Places round the body are turns: 0 ahead, 0.25 its left side, 0.5 behind.
"""

# The colour word of each zone, in the order the game reads them (red vertex colour = number / 8).
# Only "main" takes the pattern of the cloth.
ZONES = ("main", "panel", "trim", "accent", "sole", "tone", "rib", "inside")
ZONE = {name: number for number, name in enumerate(ZONES)}

# Blender file and mesh of each body.
BODIES = {"m": ("gt_m_body_form.blend", "gt_m_body"), "f": ("gt_f_body_swat_form.blend", "gt_f_body")}

# First person keeps its outline only if the sleeve ends this far above the elbow (metres on the arm).
SLEEVE_END = {"watch": 0.028, "marshal": 0.030, "marram": 0.030, "squall": 0.030}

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
    # The dune walker (marram is dune grass).
    "marram": {
        "top": {
            "pad": 0.016,
            "flare": 0.004,  # more at the hem: the top falls loose, without a rib
            "blouse": 0.0,
            "blouse_back": 0.0,
            "drape": 0.45,
            "rib": 0.020,
            "hem": -0.130,
            "hem_zone": "main",
            # The hem, turns and metres up: tails before and behind, high at the sides over the holster.
            "hem_line": ((0.0, 0.004), (0.10, 0.008), (0.17, 0.034), (0.225, 0.062), (0.275, 0.062), (0.34, 0.030), (0.42, 0.004), (0.5, 0.0)),
            "creases": 0.75,
            "gather": {"count": 9, "height": (0.0012, 0.0026)},
            "collar": "shirt",
            "shirt": True,
        },
        "sleeve": {"tight": False, "cuff": 0.044, "turned": "tone", "loose": 0.003},
        "legs": {"end": 0.528, "wide": 0.016, "straight": 0.0, "shorts": True, "flare": 0.013},
        "boots": {"top": 0.180, "laces": False, "gaiter": "tone"},
        "hat": "cap with a neck cloth",
        # from: turns where its front edge starts; back_rise: how flat it lies out behind; folds: waves round.
        "neck_cloth": {"from": 0.225, "back_rise": 0.02, "folds": 7, "fold": 0.0045, "zone": "tone"},
    },
    # The spray smock.
    "squall": {
        "top": {
            "pad": 0.021,
            "flare": 0.008,
            "blouse": 0.0,
            "blouse_back": 0.0,
            "drape": 0.55,
            "rib": 0.034,
            "hem": -0.105,
            "hem_zone": "panel",
            "hem_line": ((0.0, 0.0), (0.12, 0.004), (0.20, 0.020), (0.28, 0.020), (0.38, 0.002), (0.5, -0.004)),
            # The lower edge of the storm cape: turns, metres under the neck. Longest in the middle of the back.
            "cape": ((0.0, 0.112), (0.10, 0.122), (0.20, 0.160), (0.26, 0.170), (0.32, 0.180), (0.41, 0.218), (0.5, 0.272)),
            "creases": 0.7,
            "gather": {"count": 7, "height": (0.0012, 0.0024)},
            "collar": "stand",
        },
        "sleeve": {"tight": False, "cuff": 0.040, "turned": "panel", "loose": 0.002},
        "legs": {"end": 0.268, "wide": 0.012, "straight": 0.42, "tucked": True, "puff": 0.008, "shin_rows": 4},
        "boots": {"top": 0.315, "laces": False, "shaft": 0.007},
        "hat": "hood",
        # brow: metres under the crown where the face opening starts; open, chin: half of it in turns; point: how far
        # the crown stands out behind; seam: half of the gap in front, in turns; brim: metres.
        "hood": {"brow": 0.058, "open": 0.158, "chin": 0.105, "point": 0.026, "seam": 0.045, "brim": 0.026},
    },
}

# Her own cut of the same tops, put over the numbers above on the female body: closer, and taken in at the waist.
# With the men's numbers a top hung from the chest like a tent, and she read as a boy in his father's jacket.
CUT_FOR_HER = {
    "watch": {"pad": 0.012, "blouse": 0.007, "blouse_back": 0.002, "drape": 0.0},
    "marshal": {"pad": 0.011, "blouse": 0.003, "blouse_back": 0.001, "drape": 0.0},
    "marram": {"pad": 0.012, "flare": 0.002, "drape": 0.08},
    "squall": {"pad": 0.014, "flare": 0.003, "drape": 0.10},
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
