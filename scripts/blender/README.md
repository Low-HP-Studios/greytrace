# Blender scripts

Pipeline helpers for the character and gun model phases. Run them inside Blender 4.x
on the machine where the assets are made. The full specs and trackers live in the
"Greytrace — Character Model Phase" and "Greytrace — Gun Model Phase" docs.

| Script | What it does |
| --- | --- |
| `rename_bones.py` | Renames an armature's bones to the Mixamo-compatible names the game uses (`Hips`, `Spine`, `LeftArm`, ...). Vertex groups on skinned meshes follow automatically. |
| `export_glb.py` | Checks a body or clothing piece against the specs (naming, bones, transforms, weights, triangles, textures, height) and exports `<name>.glb`, an optional `<name>_lod1.glb`, and `<name>.report.json`. |
| `export_weapon_glb.py` | Checks a gun (first- or third-person) or optic against the specs (naming, root at the origin, barrel along -Y, sockets, moving parts, triangles, textures, length) and exports `<name>.glb` plus `<name>.report.json`. |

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

## Guns and optics

Each file has one root object named like the file, with everything parented under it:
`gt_wpn_kestrel` (first-person), `gt_wpn_kestrel_tp` (third-person), `gt_opt_reddot`.
Select the roots and run `export_weapon_glb.py`, or from a terminal:

```bash
blender guns.blend --background --python scripts/blender/export_weapon_glb.py -- --roots gt_wpn_kestrel,gt_wpn_kestrel_tp
```

| Kind | Triangles | Texture | File |
| --- | --- | --- | --- |
| Sidearm, first-person | 8,000 | 2048 px | 4 MB |
| SMG or shotgun, first-person | 10,000 | 2048 px | 4 MB |
| Rifle, first-person | 12,000 | 2048 px | 4 MB |
| Sniper or heavy, first-person | 15,000 | 2048 px | 4 MB |
| Any gun, third-person | 30% of first-person | 1024 px | 1 MB |
| Red dot, holographic | 1,500 | 1024 px | 1.5 MB |
| 2x, 4x, 8x scope | 3,000 | 1024 px | 1.5 MB |

Required empties: first-person `socket_optic`, `socket_muzzle`, `socket_mag`,
`socket_hand_l`, `socket_eject`; third-person `socket_muzzle`, `socket_hand_l`,
`socket_optic`; optics `sight_eye`. First-person guns also need separate
`part_trigger`, `part_mag` and `part_bolt` objects (the Anvil has `part_cylinder`
instead of a magazine and bolt; the Breach has `part_pump` instead of a bolt).
The gun list in `GUN_CLASS` mirrors `src/game/weapons/catalog.ts`; keep them in sync.
