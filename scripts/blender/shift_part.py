"""Moves one part of a finished gun GLB without baking the gun again: only the part's node moves.

    python scripts/blender/shift_part.py part_trigger wren=-0.012 forge=-0.005

Metres along the barrel, minus towards the shooter. Put the same step into the gun's function in
make_review_guns.py, or the next full build undoes it, and run make_grips.py for the gun afterwards.
"""

import json
import os
import struct
import sys

WEAPONS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "assets", "weapons")


def shift(path, part, step):
    with open(path, "rb") as f:
        data = f.read()
    size = struct.unpack("<I", data[12:16])[0]
    scene = json.loads(data[20:20 + size])
    node = next(n for n in scene["nodes"] if n.get("name") == part)
    at = node.setdefault("translation", [0, 0, 0])
    at[2] = round(at[2] + step, 6)
    text = json.dumps(scene, separators=(",", ":"), ensure_ascii=False).encode()
    text += b" " * (-len(text) % 4)
    rest = data[20 + size:]
    with open(path, "wb") as f:
        f.write(struct.pack("<4sII", b"glTF", 2, 20 + len(text) + len(rest)) + struct.pack("<I4s", len(text), b"JSON") + text + rest)
    return at


if __name__ == "__main__":
    for ask in sys.argv[2:]:
        gun, step = ask.split("=")
        print(gun, shift(os.path.join(WEAPONS, f"gt_wpn_{gun}.glb"), sys.argv[1], float(step)))
