"""Pictures of a hold, to be judged by eye: numbers alone have fooled us before."""

import os

import bpy
import numpy as np
from mathutils import Matrix, Vector

# From where: (left, up, ahead), and what the picture is centred on.
VIEWS = {
    "left": (1, 0.08, 0.05), "right": (-1, 0.08, 0.05), "front": (0.25, 0.05, 1), "behind": (0.35, 0.7, -0.9),
    "below": (0.5, -1, 0.25), "above": (0.05, 1, -0.15),
}
SKIN = {"right": (0.80, 0.56, 0.42, 1), "left": (0.62, 0.72, 0.86, 1)}


def _clear():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def _mesh(name, points, faces, colour):
    mesh = bpy.data.meshes.new(name)
    # The gun's frame (Y up) to Blender's (Z up).
    mesh.from_pydata([(-p[0], p[2], p[1]) for p in points], [], [tuple(f) for f in faces])
    mesh.shade_smooth()
    thing = bpy.data.objects.new(name, mesh)
    thing.color = colour
    bpy.context.scene.collection.objects.link(thing)


def render(folder, name, gun_path, hands, held, size=560):
    os.makedirs(folder, exist_ok=True)
    _clear()
    scene = bpy.context.scene
    scene.render.engine = "BLENDER_WORKBENCH"
    shading = scene.display.shading
    shading.light, shading.color_type = "STUDIO", "OBJECT"
    shading.show_cavity, shading.cavity_type = True, "BOTH"
    shading.show_shadows, shading.shadow_intensity = True, 0.35
    scene.display.render_aa = "8"
    scene.render.resolution_x = scene.render.resolution_y = size
    scene.render.film_transparent = False
    scene.world = bpy.data.worlds.new("w")
    scene.world.color = (0.25, 0.27, 0.3)
    from .glb import Glb
    parts, _ = Glb(gun_path).parts()
    for part, t in parts.items():
        colour = (0.13, 0.14, 0.16, 1) if part != "part_trigger" else (0.75, 0.2, 0.1, 1)
        _mesh(part, t.reshape(-1, 3), np.arange(len(t) * 3).reshape(-1, 3), colour)
        bpy.data.objects[part].data.shade_flat()
    middle = {}
    only = os.environ.get("ONLY")
    for side in ("right", "left"):
        if side not in held or (only and side != only):
            continue
        grip = held[side]
        bones = grip.bones(grip.x)
        points = hands[side].skin(bones)
        _mesh(side, points, hands[side].faces, SKIN[side])
        middle[side] = np.mean([grip.point(bones, "Middle1"), grip.point(bones, "IndexT")], 0)
    camera = bpy.data.objects.new("camera", bpy.data.cameras.new("camera"))
    scene.collection.objects.link(camera)
    scene.camera = camera
    camera.data.lens = 85
    def shoot(centre, views, away, tag):
        look = Vector((-centre[0], centre[2], centre[1]))
        for view, (x, y, z) in views.items():
            way = Vector((-x, z, y)).normalized()
            camera.location = look + way * away
            up = Vector((0, 0, 1)) if abs(way.z) < 0.9 else Vector((0, 1, 0))
            right = up.cross(way).normalized()
            camera.matrix_world = Matrix.Translation(camera.location) @ Matrix((right, way.cross(right), way)).transposed().to_4x4()
            scene.render.filepath = os.path.join(folder, f"{name}-{tag}-{view}.png")
            bpy.ops.render.render(write_still=True)

    apart = len(middle) == 2 and np.linalg.norm(middle["right"] - middle["left"]) > 0.12
    for at in (("right", "left") if apart else ("both",)):
        centre = middle[at] if apart else np.mean(list(middle.values()), 0)
        shoot(centre, VIEWS, 0.72, at)
    # The finger on the trigger, close up from both sides and from below.
    if held["right"].blade is not None:
        for side in middle:
            bpy.data.objects[side].hide_render = True
        grip = held["right"]
        _mesh("pull", hands["right"].skin(grip.bones(grip.x, pulled=True)), hands["right"].faces, SKIN["right"])
        shoot(grip.blade, {"right": (-1, 0.1, 0.25), "left": (1, 0.1, 0.25), "below": (-0.3, -1, 0.3)}, 0.42, "trigger")
