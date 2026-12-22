"""Export only the far (LOD) meshes of a finished body: <out-name>_lod1.glb and _lod2.glb.

Runs make_lod1.py on the body mesh for each level and exports the result with
export_glb.py's own exporter: same armature, joint order, bind pose, UVs and
material names as the full body, no textures. The .blend is never saved, so the
body files stay as they are, and the full body GLB does not have to be rebuilt.

  blender --background gt_m_body.blend --python scripts/blender/export_body_lods.py -- \
      --object gt_m_body --out-name gt_m_body_noedge --out DIR [--tris 4275,2000]

The game pairs the parts by material name and checks the joints
(src/game/scene/runtime/character-mesh-lod.ts), so rerun this whenever the body
mesh, its weights or its rig change.
"""

import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import export_glb  # noqa: E402
import gt_blender as gt  # noqa: E402
from make_lod1 import make_lod1  # noqa: E402

TAG = "export_body_lods"
# LOD1: 30% of the 15k body budget with 5% headroom (make_lod1.py's default).
# LOD2: for characters under about 60 pixels tall.
DEFAULT_TRIS = "4275,2000"


def main():
    argv = gt.script_args()

    def option(name, default=None):
        if name in argv:
            return argv[argv.index(name) + 1]
        if default is None:
            raise SystemExit(f"[{TAG}] {name} is required.")
        return default

    obj = bpy.data.objects.get(option("--object"))
    if not obj or obj.type != "MESH":
        raise SystemExit(f"[{TAG}] --object must name the body mesh.")
    out_dir = option("--out")
    out_name = option("--out-name")
    os.makedirs(out_dir, exist_ok=True)
    arm = gt.armature_of(obj)
    materials = [slot.material.name for slot in obj.material_slots]

    for level, tris in enumerate(option("--tris", DEFAULT_TRIS).split(","), start=1):
        lod = make_lod1(obj, int(tris), replace=True)
        report = export_glb.Report()
        export_glb.check_weights(lod, arm, True, report)
        used = {lod.data.polygons[i].material_index for i in range(len(lod.data.polygons))}
        missing = [name for i, name in enumerate(materials) if i not in used]
        if missing:
            report.error(f"LOD{level} lost the parts {', '.join(missing)}.")
        if report.errors:
            raise SystemExit(f"[{TAG}] LOD{level} is not usable; nothing exported for it.")
        path = os.path.join(out_dir, f"{out_name}_lod{level}.glb")
        export_glb.export([lod], arm, path, textures=False)
        gt.log(TAG, f"{path}: {gt.triangle_count(lod)} triangles, "
                    f"{os.path.getsize(path) / 1024:.0f} KB")


if __name__ == "__main__":
    main()
