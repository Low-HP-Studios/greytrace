"""Run the whole pipeline for a Fab / Character Creator base body, step by step.

    blender --background --python scripts/blender/build_fab_body.py -- \
        --source "D:/claude/greytrace-assets/source/fab/swat_female/SWAT_Blend.blend" \
        --keep "^CC_Base_(Body|Eye)$" --sex f \
        --blend D:/claude/greytrace-assets/blender/bodies/gt_f_body_swat.blend \
        --export D:/claude/greytrace-assets/export/swat
    Options (after the bare `--`):
      --source FILE    the Fab .blend (opened with scripts disabled)
      --keep REGEX     meshes that make up the body (clean_rig.py --keep)
      --sex m|f        names the piece gt_<sex>_body and sets the spec height
      --blend FILE     working .blend to write (overwritten)
      --export DIR     where the GLBs and report go
      --tris N         LOD0 triangles (default 14000)
      --tint "RX=R,G,B"  passed to bake_atlas.py, for packs with blank colour maps
      --clothes m|f|none  add the always-on base clothes (add_base_clothes.py preset;
                       default none: a bare body)

Steps: clean_rig -> prep_base -> bake_atlas -> skin_groups -> [add_base_clothes] ->
make_lod1 -> export_glb.
Each runs in its own Blender process; the first failure stops the build.
"""

import os
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gt_blender as gt  # noqa: E402

import bpy  # noqa: E402

TAG = "build_fab_body"


def parse_args():
    argv = gt.script_args()
    opts = {"source": None, "keep": None, "sex": None, "blend": None, "export": None, "tris": "14000", "tint": None,
            "clothes": "none"}
    i = 0
    while i < len(argv):
        key = argv[i][2:]
        if key not in opts:
            raise SystemExit(f"[{TAG}] Unknown option {argv[i]!r}")
        opts[key] = argv[i + 1]
        i += 2
    missing = [k for k in ("source", "keep", "sex", "blend", "export") if not opts[k]]
    if missing:
        raise SystemExit(f"[{TAG}] Missing --{', --'.join(missing)}")
    return opts


def step(name, *args):
    cmd = [bpy.app.binary_path, "--background", *args]
    gt.log(TAG, f"--- {name}")
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    for line in r.stdout.splitlines():
        if line.startswith("[") or "ERROR" in line or "warning" in line:
            print(line)
    if r.returncode != 0:
        print(r.stdout[-3000:])
        print(r.stderr[-3000:])
        raise SystemExit(f"[{TAG}] {name} failed (exit {r.returncode}).")


def main():
    o = parse_args()
    piece = f"gt_{o['sex']}_body"
    blend = os.path.abspath(o["blend"])
    script = lambda s: os.path.join(HERE, s)  # noqa: E731
    step("clean_rig", o["source"], "--disable-autoexec", "--python", script("clean_rig.py"), "--",
         "--keep", o["keep"], "--join", piece, "--tris", o["tris"], "--out", blend)
    step("prep_base", blend, "--python", script("prep_base.py"), "--", "--sex", o["sex"], "--save")
    bake = ["--object", piece, "--save"] + (["--tint", o["tint"]] if o["tint"] else [])
    step("bake_atlas", blend, "--python", script("bake_atlas.py"), "--", *bake)
    step("skin_groups", blend, "--python", script("skin_groups.py"), "--", "--object", piece, "--save")
    if o["clothes"] != "none":
        step("add_base_clothes", blend, "--python", script("add_base_clothes.py"), "--",
             "--object", piece, "--sex", o["clothes"], "--save")
    step("make_lod1", blend, "--python", script("make_lod1.py"), "--", "--object", piece, "--replace", "--save")
    step("export_glb", blend, "--python", script("export_glb.py"), "--",
         "--objects", f"{piece},{piece}_LOD1", "--fix-weights", "--out", os.path.abspath(o["export"]))
    gt.log(TAG, f"Done: {o['export']}")


if __name__ == "__main__":
    main()
