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
        "hem": 0.072,        # under the hips' joint
        "armhole": 0.115,    # its lowest place under the shoulder joint
        "room": 0.010,       # between the cloth and the body's outline at the chest
        "wide": 0.003,       # more of it at the hem
        # Share of the way it goes in with the body under the chest: at the sides, in front, behind.
        "waisted": (0.60, 0.25, 0.20),
        "lies": 0.006,       # on the shoulders
        "shoulder": 0.010,   # the sleeve is set in this far past the joint
        "scoop": 0.008,      # the armhole is cut in between
        "band": 0.017,       # height of the neckband
        "sleeve": 0.61,      # its end, as a share of the upper arm
        "sleeve_room": 0.013,
        "skin_from": 0.54,
    },
    "f": {
        "hem": 0.060,
        "armhole": 0.100,
        "room": 0.006,
        "wide": 0.002,
        "waisted": (1.15, 0.65, 0.50),
        "lies": 0.003,
        "shoulder": 0.000,
        "scoop": 0.009,
        "band": 0.015,
        "sleeve": 0.46,
        "sleeve_room": 0.008,
        "skin_from": 0.40,
    },
}

SHORTS = {
    "m": {"under_shirt": 0.050, "room": 0.018, "tucked": 0.007, "crotch": 0.135, "leg": 0.940, "flare": 0.030},
    "f": {"under_shirt": 0.050, "room": 0.010, "tucked": 0.007, "crotch": 0.130, "leg": 0.820, "flare": 0.015},
}

# The female body's skin goes on this far up under her shorter sleeves and shorts: shares of upper arm and thigh.
UNCOVERED = {"sleeve_t": 0.38, "leg_t": 0.74}

# Cotton jersey, and the heavier cloth of the shorts. full: how much longer the cloth is than the cut.
JERSEY = {"frames": 60, "ready": 6, "gap": 0.005, "friction": 12, "mass": 0.25, "stiff": 14, "shear": 5, "bend": 0.35, "full": 0.012, "self": True}
TWILL = {"frames": 50, "ready": 4, "gap": 0.004, "friction": 8, "mass": 0.3, "stiff": 18, "shear": 8, "bend": 1.2, "full": 0.008, "self": True}

# Linear red, green, blue: a washed charcoal and a near black.
COLORS = {"cloth_base_top": (0.058, 0.061, 0.068), "cloth_base_bottom": (0.018, 0.019, 0.023)}
