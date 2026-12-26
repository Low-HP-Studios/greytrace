"""Strake: long plates overlap from the stock to the muzzle like the planks of a hull, a lit line lies in the groove.

Here is what all of its guns share. Each gun is a file of its own, `strake_<gun>.py`, and is found by that name.
The rules for every gun are in the README ("Collections"): what the hands hold keeps its outline, no socket, part or
origin moves, nothing new stands over the rail, and nothing is red, orange, purple or clear blue.
"""

import make_review_guns as rg
from make_review_guns import boolean, metal, poly, with_

LIGHT = "#d6ff57"


def colours():
    roles, _ = rg.style_defs("a")
    hull = metal("#206c71", rough=0.33, wear="#7fa39c", wear_amt=0.14, metallic=0.72, bevel=0.5, grain=0.004)
    edge = metal("#d3d8d4", rough=0.26, wear="#f2f5f2", wear_amt=0.2, metallic=1.0, bevel=0.25, grain=0.0)
    low = metal("#0f3b40", rough=0.46, wear="#5f827f", wear_amt=0.1, metallic=0.6, bevel=0.5, grain=0.004)
    dull = metal("#154a4f", rough=0.8, wear="#4f7774", wear_amt=0.08, metallic=0.35, bevel=0.5, grain=0.004)   # for a plate beside a sight: from behind the others shine
    steel = metal("#30353a", rough=0.46, wear="#7e858a", wear_amt=0.45)
    gunmetal = metal("#737c82", rough=0.36, wear="#b4bbbe", wear_amt=0.1, metallic=0.9, bevel=0.5, grain=0.003)
    core = metal("#101214", rough=0.62, wear="#33383c", wear_amt=0.25, metallic=0.5)
    bone = poly("#b4af9f", rough=0.6, wear_amt=0.1, grain=0.03)
    soft = poly("#191b1c", rough=0.78, wear_amt=0.08, grain=0.06, bevel=1.2)
    for role in ("handguard", "rail", "rail_hg", "body", "mount", "deck"):
        roles[role] = steel
    for role in ("stock", "cheek", "handstop"):
        roles[role] = soft
    for role in ("grip", "frame", "mag", "mag_base"):
        roles[role] = bone
    roles.update(accent=edge, upper=gunmetal, lower=gunmetal, slide=gunmetal, gunmetal=gunmetal, plank=hull, plank_low=low, plank_dull=dull, plank_edge=edge, core=core, liner=metal("#3b4145", rough=0.38, wear="#8a9297", wear_amt=0.35, bevel=0.4),
                 barrel=metal("#1b1d20", rough=0.42, wear="#777d82", wear_amt=0.4), muzzle=steel, small=metal("#24282b", rough=0.4),
                 grip_tex=with_(soft, pattern="stipple", pitch=1.7, depth=0.45, wear_amt=0.2),
                 light=poly(LIGHT, rough=0.4, wear_amt=0, grain=0), glow=poly(LIGHT, rough=0.4, wear_amt=0, grain=0))
    roles["knob"] = with_(roles["small"], pattern="ribs_u", pitch=2.2, depth=0.3)
    return roles


def pair(g, ports=()):
    """Gives `add(part, solid, cut=False)`: the piece on the gun's left and its mirror image on the right. cut: the ports are
    cut out of the right one. Only closed bodies: an open one (`channel`) would leave the cutter standing."""
    def add(part, solid, cut=False):
        other = solid.mirror_x()
        g.add(part, solid, boolean(other, ports) if cut else other)
    return add
