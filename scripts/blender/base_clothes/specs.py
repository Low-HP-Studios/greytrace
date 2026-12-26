"""The T-shirt and the shorts every body wears, as numbers. Metres, unless it says otherwise."""

# Files of a body: as slim_arms.py leaves it, the mesh in it, and its name in the game.
BODIES = {
    "m": ("gt_m_body_slim", "gt_m_body", "gt_m_body_noedge"),
    "f": ("gt_f_body_swat_slim", "gt_f_body", "gt_f_body_swat"),
}

# How far the arms hang under their rest pose while the cloth is laid on, in degrees. In play they hang or
# hold a gun, so the shirt is made for that and only then lifted back into the rest pose.
ARMS_DOWN = 27

SHIRT = {
    "m": {
        "hem": 0.083,        # under the hips' joint
        "armhole": 0.115,    # its lowest place under the shoulder joint
        "room": 0.015,       # between the cloth and the body's outline at the chest
        "wide": 0.003,       # more of it at the hem
        "waisted": 0.35,     # share of the way it goes in with the body at the sides
        "lies": 0.006,       # on the shoulders
        "shoulder": 0.010,   # the sleeve is set in this far past the joint
        "scoop": 0.008,      # the armhole is cut in between
        "band": 0.017,       # height of the neckband
        "sleeve": 0.64,      # its end, as a share of the upper arm
        "sleeve_room": 0.019,
        "skin_from": 0.54,
    },
    "f": {
        "hem": 0.078,
        "armhole": 0.105,
        "room": 0.014,
        "wide": 0.002,
        "waisted": 0.35,
        "lies": 0.006,
        "shoulder": 0.010,
        "scoop": 0.007,
        "band": 0.016,
        "sleeve": 0.62,
        "sleeve_room": 0.017,
        "skin_from": 0.52,
    },
}

SHORTS = {
    "m": {"under_shirt": 0.050, "room": 0.021, "tucked": 0.007, "crotch": 0.135, "leg": 0.955, "flare": 0.036},
    "f": {"under_shirt": 0.050, "room": 0.019, "tucked": 0.007, "crotch": 0.130, "leg": 0.955, "flare": 0.034},
}

# Cotton jersey, and the heavier cloth of the shorts. full: how much longer the cloth is than the cut.
JERSEY = {"frames": 60, "ready": 6, "gap": 0.005, "friction": 12, "mass": 0.25, "stiff": 14, "shear": 5, "bend": 0.35, "full": 0.012, "self": True}
TWILL = {"frames": 50, "ready": 4, "gap": 0.004, "friction": 8, "mass": 0.3, "stiff": 18, "shear": 8, "bend": 1.2, "full": 0.008, "self": True}

# Linear red, green, blue: a washed charcoal and a near black.
COLORS = {"cloth_base_top": (0.058, 0.061, 0.068), "cloth_base_bottom": (0.018, 0.019, 0.023)}
