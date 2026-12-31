"""Our knives as GLBs for the game: the shapes of knives/ in the bake of make_review_guns.py, like the guns of a collection.

  blender --background --factory-startup --python scripts/blender/make_knife.py -- [--knife rigger]
    --knife NAME    a file in knives/ (default: rigger)
    --size PX       texture size (default 1024, as the guns have)
    --samples N     samples of the bake (default 48)
    --fast          512 px, 6 samples: a quick look
    --turn          bakes nothing: only turns the boards of a fan through and says what they meet
    --out DIR       default public/assets/weapons/melee/
    --textures DIR  where the baked pictures go (default D:/claude/greytrace-assets/blender/review/melee)

Writes gt_melee_<knife>.glb. Afterwards: make_knife_grips.py, scripts/weapons/make-melee-pictures.cjs, scripts/phone/make-phone-set.py
and `pnpm test melee-looks`. See "Knives" in the README.

The origin is the middle of the grip. In the game +X is the knife's left flat, +Y the spine, +Z the tip; metres.
"""

import argparse
import importlib
import math
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import bpy  # noqa: E402
from mathutils import Matrix  # noqa: E402
from mathutils.bvhtree import BVHTree  # noqa: E402

import export_weapon_glb as ew  # noqa: E402
import gun_collections.shapes  # noqa: E402,F401  adds its roles before any material is made
import make_review_guns as rg  # noqa: E402
from make_collection_guns import bake_finer, light_material, mark_glow  # noqa: E402

MAX_TRIS = 6000
MAX_MB = 1.25                  # the guns of a collection have 1.2 to 1.8
LENGTH_M = (0.18, 0.24)
SOCKETS = ("socket_ring", "socket_edge_heel", "socket_edge_end", "socket_tip")


def turn_through(knife, steps=48):
    """A knife with boards that turn (`FAN`: part -> degrees at rest and wide): what goes through what on the way from shut to wide. The pins are
    left out: on them the boards hang. A list of words, empty when every board is free everywhere."""
    g = knife.build(pins=False)
    tree = lambda s: BVHTree.FromBMesh(s.bm)
    still = {name: tree(s) for name, s in g.parts.items() if name not in knife.FAN}
    met = {}
    for step in range(steps + 1):
        opening = 2 * step / steps
        moved = {}
        for name, (rest, wide) in knife.FAN.items():
            pin = g.pivots[name]
            degrees = rest * min(opening, 1) + (wide - rest) * max(0, opening - 1)
            turned = g.parts[name].copy().transform(Matrix.Translation(pin) @ Matrix.Rotation(math.radians(-degrees), 4, "X") @ Matrix.Translation(-pin))
            moved[name] = tree(turned)
        names = list(moved)
        pairs = [(a, b, still[b]) for a in names for b in still] + [(a, b, moved[b]) for i, a in enumerate(names) for b in names[i + 1:]]
        for a, b, other in pairs:
            hits = len(moved[a].overlap(other))
            if hits:
                first, _, most = met.get((a, b), (opening, opening, 0))
                met[a, b] = first, opening, max(most, hits)
    return [f"{a} goes through {b} from {first:.2f} to {last:.2f} open ({most} faces)" for (a, b), (first, last, most) in met.items()]


def make(name, a):
    knife = importlib.import_module(f"knives.{name}")
    rg.reset_scene()
    if hasattr(knife, "FAN"):
        met = turn_through(knife)
        print("[knife]", "; ".join(met) or "the boards are free from shut to wide")
        if met or a.turn:
            return not met
    colours = knife.colours()
    materials = [rg.make_src_material(f"src_{r}", colours.get(r, colours["small"])) for r in rg.ROLES]
    g = knife.build()
    g.name = f"gt_melee_{name}"
    lights = {part: s.copy() for part, s in g.parts.items() if part.startswith("skin_light")}
    # The bars stay where they are during the bake: the grooves are shaded by them. The shackle is baked by itself, it turns.
    rg.BAKED_IN_PLACE |= set(lights)
    baked, names = rg.assemble(g, materials)
    bake_finer(baked, g.name, a.size, a.samples, os.path.join(a.textures or "D:/claude/greytrace-assets/blender/review/melee", name))
    root = bpy.data.objects.new(g.name, None)
    bpy.context.scene.collection.objects.link(root)
    meshes = rg.split_parts(baked, names, g, root)
    bpy.context.view_layer.update()
    glow = light_material(knife.LIGHT)
    for obj in meshes:
        if obj.name in lights:
            mark_glow(obj, lights[obj.name])
            obj.data.materials.clear()
            obj.data.materials.append(glow)
    rg.hang_parts(g, meshes, root)
    at = {obj.name: obj for obj in meshes}
    for socket, place in g.sockets.items():
        empty = bpy.data.objects.new(socket, None)
        parent = at.get(knife.HANGS.get(socket), root)
        empty.parent = parent
        empty.location = place - parent.location
        bpy.context.scene.collection.objects.link(empty)
    bpy.context.view_layer.update()
    return export(root, a.out or os.path.join(rg.REPO, "public", "assets", "weapons", "melee"))


def export(root, folder):
    """The checks of the guns that make sense for a knife, then the file. False: something is wrong, and nothing is written."""
    objs = [root, *ew.descendants(root)]
    meshes = [o for o in objs if o.type == "MESH"]
    report = ew.Report()
    ew.check_root(root, report)
    ew.check_meshes(meshes, report)
    low, high = ew.world_bounds(meshes)
    size = high - low
    tris = ew.triangle_count(meshes)
    if not LENGTH_M[0] <= size.y <= LENGTH_M[1]:
        report.error(f"{size.y * 1000:.0f} mm long")
    if tris > MAX_TRIS:
        report.error(f"{tris} triangles, at most {MAX_TRIS}")
    missing = set(SOCKETS) - {o.name for o in objs}
    if missing:
        report.error(f"no {', '.join(sorted(missing))}")
    if report.errors:
        return False
    os.makedirs(folder, exist_ok=True)
    path = os.path.join(folder, f"{root.name}.glb")
    ew.export(objs, path)
    size_mb = os.path.getsize(path) / 1e6
    if size_mb > MAX_MB:
        report.warn(f"{size_mb:.2f} MB, wanted at most {MAX_MB}")
    print(f"[knife] {root.name}: {tris} triangles, {size.y * 1000:.1f} x {size.z * 1000:.1f} x {size.x * 1000:.1f} mm, {size_mb:.2f} MB",
          {o.name: ew.triangle_count([o]) for o in meshes})
    return True


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--knife", default="rigger")
    p.add_argument("--size", type=int, default=1024)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--fast", action="store_true")
    p.add_argument("--turn", action="store_true")
    p.add_argument("--out")
    p.add_argument("--textures")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if a.fast:
        a.size, a.samples = 512, 6
    sys.exit(0 if make(a.knife, a) else 1)


if __name__ == "__main__":
    main()
