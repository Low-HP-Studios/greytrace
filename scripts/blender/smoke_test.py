"""End-to-end check of the Blender pipeline. Needs Blender 4.2+ with MPFB enabled.

    blender --background --python scripts/blender/smoke_test.py -- [--keep DIR]

For each sex it generates an MPFB base (make_mpfb_base.py), exports it
(export_glb.py), then re-imports the GLB and checks what the game relies on:
Mixamo bone names, the six skin_* materials, height, feet on the ground, at most
4 influences, and the triangle budgets. Exits 1 on any failure.
Output goes to a temp folder unless --keep DIR is given.
"""

import json
import os
import subprocess
import sys
import tempfile

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import gt_blender as gt  # noqa: E402

REQUIRED = [
    "Hips", "Spine", "Spine1", "Spine2", "Neck", "Head",
    "LeftShoulder", "LeftArm", "LeftForeArm", "LeftHand",
    "RightShoulder", "RightArm", "RightForeArm", "RightHand",
    "LeftUpLeg", "LeftLeg", "LeftFoot", "LeftToeBase",
    "RightUpLeg", "RightLeg", "RightFoot", "RightToeBase",
]
SKIN = {"skin_head", "skin_torso", "skin_arms", "skin_hands", "skin_legs", "skin_feet"}
failures = []


def check(cond, msg):
    print(f"  {'ok  ' if cond else 'FAIL'} {msg}")
    if not cond:
        failures.append(msg)


def blender(*args):
    cmd = [bpy.app.binary_path, "--background", *args]
    r = subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace")
    tail = "\n".join(line for line in r.stdout.splitlines() if line.startswith("["))
    print(tail)
    if r.returncode != 0:
        print(r.stderr[-2000:])
    return r.returncode


def verify_glb(path, sex):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    arms = [o for o in bpy.data.objects if o.type == "ARMATURE"]
    # Only skinned meshes: the importer adds an "Icosphere" it uses to draw bones.
    meshes = [o for o in bpy.data.objects if o.type == "MESH" and gt.armature_of(o)]
    check(len(arms) == 1, f"one armature (found {len(arms)})")
    bones = set(arms[0].data.bones.keys()) if arms else set()
    check(not [b for b in REQUIRED if b not in bones], "all required Mixamo bones")
    mats = {s.material.name for m in meshes for s in m.material_slots if s.material}
    check(SKIN <= mats, f"six skin_* materials ({sorted(mats)})")
    # Every region must actually own faces (glTF splits primitives per material).
    faces = {}
    for m in meshes:
        for p in m.data.polygons:
            name = m.material_slots[p.material_index].material.name
            region = name.split("__")[0]
            faces[region] = faces.get(region, 0) + 1
    check(all(faces.get(r, 0) > 100 for r in SKIN), f"faces per region {dict(sorted(faces.items()))}")
    lo, hi = gt.world_bounds(meshes)
    h = hi.z - lo.z
    check(abs(h - gt.BODY_HEIGHT_M[sex]) < 0.03, f"height {h:.3f} m")
    check(abs(lo.z) < 0.02, f"feet at z={lo.z:.3f}")
    over = 0
    for m in meshes:
        for v in m.data.vertices:
            if sum(1 for g in v.groups if g.weight > 0) > 4:
                over += 1
    check(over == 0, f"max 4 influences ({over} vertices over)")


def main():
    argv = gt.script_args()
    out = argv[argv.index("--keep") + 1] if "--keep" in argv else tempfile.mkdtemp(prefix="gt_smoke_")
    os.makedirs(out, exist_ok=True)
    for sex in ("m", "f"):
        print(f"\n=== {sex} ===")
        blend = os.path.join(out, f"gt_{sex}_body.blend")
        rc = blender("--python", os.path.join(HERE, "make_mpfb_base.py"), "--", "--sex", sex, "--out", blend)
        check(rc == 0 and os.path.exists(blend), "make_mpfb_base.py")
        if rc:
            continue
        name = f"gt_{sex}_body"
        rc = blender(blend, "--python", os.path.join(HERE, "export_glb.py"), "--",
                     "--objects", f"{name},{name}_LOD1", "--fix-weights", "--out", out)
        check(rc == 0, "export_glb.py passes every check")
        report = json.load(open(os.path.join(out, f"{name}.report.json"), encoding="utf-8"))
        check(report["tris_lod0"] <= gt.TRI_BUDGET_LOD0["body"], f"LOD0 {report['tris_lod0']} tris")
        check(report.get("tris_lod1", 1e9) <= gt.TRI_BUDGET_LOD0["body"] * gt.LOD1_RATIO,
              f"LOD1 {report.get('tris_lod1')} tris")
        print(f"  info files {report.get('files_mb')}  warnings {report['warnings']}")
        glb = os.path.join(out, f"{name}.glb")
        if os.path.exists(glb):
            verify_glb(glb, sex)
    print(f"\nOutput: {out}")
    print("SMOKE TEST PASSED" if not failures else f"SMOKE TEST FAILED ({len(failures)}): {failures}")
    sys.exit(1 if failures else 0)


if __name__ == "__main__":
    main()
