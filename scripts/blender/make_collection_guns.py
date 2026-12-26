"""The guns of our own collections, as GLBs for the game: the shapes of gun_collections/ in the bake of make_review_guns.py.

  blender --background --factory-startup --python scripts/blender/make_collection_guns.py -- --collection strake --gun forge
    --gun LIST      guns, comma separated (default: every gun that has a file in gun_collections/)
    --size PX       texture size (default 1024)
    --samples N     samples of the bake (default 48)
    --fast          512 px, 6 samples: a quick look
    --pieces        bakes nothing: lists what the normal gun is made of, as `change(part, role, box, piece)` gets it.
                    Needs --gun, for any gun: this is where a new one begins
    --out DIR       default public/assets/weapons/<collection>/
    --textures DIR  where the baked pictures go (default D:/claude/greytrace-assets/blender/review/<collection>)

Afterwards run check_collection.py: it decides whether the gun may be used. See "Collections" in the README.
"""

import argparse
import os
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
sys.dont_write_bytecode = True

import bpy  # noqa: E402
import numpy as np  # noqa: E402

import bake_atlas as ba  # noqa: E402
import export_weapon_glb as ew  # noqa: E402
import gun_collections.shapes as shapes  # noqa: E402,F401  adds its roles before any material is made
import make_review_guns as rg  # noqa: E402
from gun_collections import gun_file, guns_of, shared  # noqa: E402


# How much finer than the finished textures the bake is. A long gun has one pixel for every 2 mm, and a bright edge
# is narrower than that: baked at that size, an edge that lies between two pixels gets none and stays black.
FINER = 4


def bake_finer(obj, name, size, samples, folder):
    """`bake_textures` of the normal guns in FINER times the size, each picture shrunk before it is saved. The samples are shared out, so it takes about as long."""
    save, pad = rg.save_image, ba.PAD

    def shrink_and_save(img, *rest, **kw):
        pixels = np.empty(len(img.pixels), dtype=np.float32)
        img.pixels.foreach_get(pixels)
        colour = img.colorspace_settings.name == "sRGB"
        pixels = pixels.reshape(size, FINER, size, FINER, 4)
        small = (pixels ** 2.2).mean(axis=(1, 3)) ** (1 / 2.2) if colour else pixels.mean(axis=(1, 3))
        img.scale(size, size)
        img.pixels.foreach_set(small.astype(np.float32).ravel())
        img.update()
        return save(img, *rest, **kw)

    rg.save_image, ba.PAD = shrink_and_save, pad * FINER
    try:
        rg.bake_textures(obj, name, size * FINER, max(2, round(samples / FINER ** 2)), False, folder)
    finally:
        rg.save_image, ba.PAD = save, pad


def light_material(color):
    """The lit line: black with a glow of its own. The game turns the glow up and down (scene/runtime/gun-look.ts)."""
    mat = bpy.data.materials.new("skin_light")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.02, 0.03, 0.01, 1)
    bsdf.inputs["Roughness"].default_value = 0.5
    bsdf.inputs["Emission Color"].default_value = (*rg.srgb(color), 1)
    bsdf.inputs["Emission Strength"].default_value = 1.0
    return mat


def mark_glow(obj, solid):
    """u of the light's texture coordinates: 1 on the line, falling to 0 at the far edge of the glow. v: 1 on a light behind plates that open."""
    glow = [v.co.copy() for f in solid.bm.faces if f.material_index == rg.MI["glow"] for v in f.verts]
    line = [v.co.copy() for f in solid.bm.faces if f.material_index == rg.MI["light"] for v in f.verts]
    key = lambda p: (round(p.x, 5), round(p.y, 5), round(p.z, 5))
    edge = {key(p) for p in glow} - {key(p) for p in line}
    inside = obj.name == "skin_light_in"
    mesh, at = obj.data, obj.matrix_world.translation
    uv = mesh.uv_layers.active.data
    for loop in mesh.loops:
        uv[loop.index].uv = (0.0 if key(mesh.vertices[loop.vertex_index].co + at) in edge else 1.0, 0.0 if inside else 1.0)


def make(collection, gun, a):
    look = shared(collection)
    rg.reset_scene()
    colours = look.colours()
    materials = [rg.make_src_material(f"src_{r}", colours.get(r, colours["small"])) for r in rg.ROLES]
    g = gun_file(collection, gun).build()
    g.name = f"gt_wpn_{gun}"
    solids = {name: s.copy() for name, s in g.parts.items() if name.startswith("skin_light")}
    tris = {name: s.tris() for name, s in g.parts.items()}
    # New parts stay where they are during the bake: what lies under them is shaded by them.
    rg.BAKED_IN_PLACE |= {name for name in g.parts if name.startswith("skin_")}
    baked, names = rg.assemble(g, materials)
    bake_finer(baked, f"gt_wpn_{gun}_{collection}", a.size, a.samples, os.path.join(a.textures or f"D:/claude/greytrace-assets/blender/review/{collection}", gun))
    root = bpy.data.objects.new(g.name, None)
    bpy.context.scene.collection.objects.link(root)
    meshes = rg.split_parts(baked, names, g, root)
    bpy.context.view_layer.update()
    glow = light_material(look.LIGHT)
    for obj in meshes:
        if obj.name in solids:
            mark_glow(obj, solids[obj.name])
            obj.data.materials.clear()
            obj.data.materials.append(glow)
    rg.hang_parts(g, meshes, root)
    for name, place in g.sockets.items():
        empty = bpy.data.objects.new(name, None)
        empty.location = place
        empty.parent = root
        bpy.context.scene.collection.objects.link(empty)
    bpy.context.view_layer.update()
    out = a.out or os.path.join(rg.REPO, "public", "assets", "weapons", collection)
    os.makedirs(out, exist_ok=True)
    ok = ew.process(root, {"out": out, "force": False, "roots": None})
    # The exporter's checks know the gun by its plain name; the file says which look it is.
    if ok:
        os.replace(os.path.join(out, f"{g.name}.glb"), os.path.join(out, f"{g.name}_{collection}.glb"))
    report = os.path.join(out, f"{g.name}.report.json")
    if os.path.exists(report):
        os.remove(report)
    print(f"[collection] {collection} {gun}: {sum(tris.values())} triangles, {'made' if ok else 'REFUSED'}", tris)
    return ok


def list_pieces(gun):
    def show(part, role, box, piece):
        print(f"{part:18}{role:12}" + "".join(f"{v:8.1f}" for v in box) + f"{piece.tris():7d}")
        return piece

    print(f"{gun}\n{'part':18}{'role':12}" + "".join(f"{k:>8}" for k in ("x0", "x1", "u0", "u1", "v0", "v1")) + "   tris")
    g = shapes.normal_gun(gun, show)
    print("origin (u, v):", tuple(rg.ORIGIN), " triangles:", sum(s.tris() for s in g.parts.values()))
    mm = lambda p: tuple(round(c, 1) for c in (p.x * 1000, -p.y * 1000 + rg.ORIGIN[0], p.z * 1000 + rg.ORIGIN[1]))
    for name, place in {**g.sockets, **g.pivots, **{k: p for k, (p, _) in g.hinges.items()}}.items():
        print(f"{name:24} x, u, v = {mm(place)}" + (f"  moves with {g.parents[name]}" if name in g.parents else ""))


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--collection", default="strake")
    p.add_argument("--gun")
    p.add_argument("--size", type=int, default=1024)
    p.add_argument("--samples", type=int, default=48)
    p.add_argument("--fast", action="store_true")
    p.add_argument("--pieces", action="store_true")
    p.add_argument("--out")
    p.add_argument("--textures")
    a = p.parse_args(sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else [])
    if a.pieces:
        for gun in a.gun.split(","):
            list_pieces(gun)
        return
    if a.fast:
        a.size, a.samples = 512, 6
    bad = [gun for gun in (a.gun.split(",") if a.gun else guns_of(a.collection)) if not make(a.collection, gun, a)]
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
