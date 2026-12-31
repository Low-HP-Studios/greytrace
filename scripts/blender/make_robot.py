"""Makes the robot that dummies and bots are: three meshes on the skeleton of the man's body.

    blender --background --factory-startup --python scripts/blender/make_robot.py [-- --out FOLDER]

Writes gt_robot.glb, gt_robot_lod1.glb and gt_robot_lod2.glb to public/assets/models/character/robot. The shape is in
robot/plate.py, the tools in robot/kit.py, colours and wear in src/game/scene/robot-look.ts. See "The robot" in README.md.
"""

import os
import sys

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

from robot import kit, plate  # noqa: E402

BODY = os.path.join(HERE, "../../public/assets/models/character/base/gt_m_body_noedge.glb")
OUT = os.path.join(HERE, "../../public/assets/models/character/robot")
HEIGHT = 1.8


def main():
    given = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    out = given[given.index("--out") + 1] if "--out" in given else OUT
    os.makedirs(out, exist_ok=True)
    rig = kit.Rig(BODY)
    near = None
    for level in range(3):
        kit.begin(rig, level)
        plate.build()
        mesh = kit.gather()
        low, high = mesh["points"][:, 1].min(), mesh["points"][:, 1].max()
        # The game makes every body as high as its mesh: a robot that is not exactly this high would be stretched.
        assert abs(low) < 2e-4 and abs(high - HEIGHT) < 1.5e-3, (low, high)
        near = near or mesh
        light = kit.shade(mesh, near)
        y = mesh["points"][:, 1]
        dirt = np.clip((0.62 - light) * 0.9, 0, 0.6) + np.clip(1 - y / 0.34, 0, 1) ** 1.6 * 0.55
        name = "gt_robot" + (f"_lod{level}" if level else "")
        triangles, points, size = kit.write(mesh, light, os.path.join(out, name + ".glb"), name, dirt)
        print(f"ROBOT {name}: {triangles} triangles, {points} points, {size / 1e3:.0f} kB, y {low:.4f} to {high:.4f}")


main()
