# Blender scripts

Pipeline helpers for the character model phase. Run them inside Blender 4.x on the
machine where the assets are made. The full specs and the asset tracker live in the
"Greytrace — Character Model Phase" doc.

| Script | What it does |
| --- | --- |
| `rename_bones.py` | Renames an armature's bones to the Mixamo-compatible names the game uses (`Hips`, `Spine`, `LeftArm`, ...). Vertex groups on skinned meshes follow automatically. |
| `export_glb.py` | Checks a body or clothing piece against the specs (naming, bones, transforms, weights, triangles, textures, height) and exports `<name>.glb`, an optional `<name>_lod1.glb`, and `<name>.report.json`. |

## Typical run

1. Generate the base body in MPFB2 with the **Game engine** skeleton.
2. Select the armature, open `rename_bones.py` in Blender's Text Editor, press **Run Script**.
   Check the system console: it must end with "All required bones present".
3. Name the main mesh like the file it becomes (`gt_m_body`), and any LOD1 copy `gt_m_body_LOD1`.
4. Save the `.blend`, select the piece's meshes, run `export_glb.py`.
   Files land in `exports/` next to the `.blend`.
5. Upload the `.glb` files and the `.report.json` to Drive, then fill the tracker row.

## Terminal versions

```bash
blender body.blend --background --python scripts/blender/rename_bones.py -- --dry-run
```

```bash
blender body.blend --background --python scripts/blender/rename_bones.py -- --save
```

```bash
blender body.blend --background --python scripts/blender/export_glb.py -- --objects gt_m_body,gt_m_body_LOD1 --fix-weights
```

- `rename_bones.py`: `--armature NAME`, `--dry-run`, `--map extra.json` (`{"source": "MixamoName"}`), `--save`.
- `export_glb.py`: `--objects A,B`, `--out DIR`, `--fix-weights` (keep the 4 strongest weights, normalize), `--force` (export despite errors).

Both exit with code 1 in background mode when a required check fails.

## Budgets the export check enforces

| Piece | LOD0 triangles | LOD1 triangles | Max texture | Max file |
| --- | --- | --- | --- | --- |
| body | 15,000 | 4,500 | 2048 px | 8 MB |
| hair, headwear | 4,000 | 1,200 | 1024 px | 3 MB |
| top | 6,000 | 1,800 | 1024 px | 3 MB |
| vest | 5,000 | 1,500 | 1024 px | 3 MB |
| bottom | 4,000 | 1,200 | 1024 px | 3 MB |
| footwear | 2,000 | 600 | 1024 px | 3 MB |
| face, gloves | 1,500 | 450 | 1024 px | 3 MB |

A body with every slot filled stays under the 40,000-triangle dressed limit.
Change a budget in `TRI_BUDGET_LOD0` at the top of `export_glb.py`.
