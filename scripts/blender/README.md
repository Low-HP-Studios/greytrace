# Blender scripts

Pipeline helpers for the character and gun model phases. Run them inside Blender 4.x
on the machine where the assets are made. The full specs and trackers live in the
"Greytrace — Character Model Phase" and "Greytrace — Gun Model Phase" docs.

Tested with Blender 4.5 LTS and MPFB 2 (extensions.blender.org, build 20261010).

| Script | Workflow step | What it does |
| --- | --- | --- |
| `make_mpfb_base.py` | 1 (MPFB) | Generates a whole spec-ready base from MPFB: Game engine rig, helpers removed, decimated to 14k triangles, renamed, scaled, skin groups, LOD1, saved `.blend`. Terminal only. |
| `prep_base.py` | 2 | Cleans up an imported base (Fab): cm to m, optional `--rotate-z`, spec height, feet on origin, transforms applied, normals fixed. Reports A-pose angle and facing. |
| `clean_rig.py` | 2 (Fab) | Rebuilds a production rig (Rigify, Character Creator) as the 52-bone `gt_rig`: keeps the bones that map to Mixamo names, folds twist/face/toe weights into their parents, drops controls, cameras, actions and scripts. Optionally joins, decimates and downscales textures. |
| `bake_atlas.py` | 7 (Fab) | Bakes a multi-material piece into one material with one atlas: base colour (JPEG), tangent normal (PNG), ORM (JPEG), via Cycles on the GPU. Rectangles sized by surface area, head boosted. `--tint` for packs with blank colour maps. |
| `build_fab_body.py` | 1–9 (Fab) | Runs clean_rig → prep_base → bake_atlas → skin_groups → add_base_clothes (with `--clothes m\|f`) → make_lod1 → export_glb for a Fab body in one command. |
| `rename_bones.py` | 3 | Renames an armature's bones to the Mixamo-compatible names the game uses (`Hips`, `Spine`, `LeftArm`, ...). Vertex groups on skinned meshes follow automatically. |
| `skin_groups.py` | body only | Splits the body into `skin_head`, `skin_torso`, `skin_arms`, `skin_hands`, `skin_legs`, `skin_feet` by bone weights. The six materials share one texture set. |
| `add_base_clothes.py` | body only | Adds the always-on base clothes inside the body mesh: cuts hem lines, turns the skin inside them into a T-shirt (`cloth_base_top`) and knee-length shorts (`cloth_base_bottom`), pushed off the body and closed at the hems. Run after `skin_groups.py`, before `make_lod1.py`. |
| `make_lod1.py` | 8 | Duplicates a piece as `<name>_LOD1` and decimates it to 30% of its LOD0 budget. |
| `export_glb.py` | 9 | Checks a body or clothing piece against the specs (naming, bones, transforms, weights, triangles, textures, height) and exports `<name>.glb`, an optional `<name>_lod1.glb` (material names only: the game reuses LOD0's textured materials by name), and `<name>.report.json`. |
| `export_weapon_glb.py` | guns | Checks a gun (first- or third-person) or optic against the specs (naming, root at the origin, barrel along -Y, sockets, moving parts, triangles, textures, length) and exports `<name>.glb` plus `<name>.report.json`. |
| `make_review_guns.py` | guns (art-direction review) | Generates the Forge, the Wren and a red dot procedurally in three style directions, bakes one texture set each, runs the `export_weapon_glb.py` check and renders stills. See "Review guns". |
| `make_anims.py` | animations | Builds the procedural animation set (31 clips: rifle, unarmed, crouch) for one body and exports `gt_<m\|f>_anims_<body>.glb`: armature only, one glTF animation per clip. Optional EEVEE contact sheets. See "Animations". |
| `smoke_test.py` | — | Builds both MPFB bases, exports them, re-imports the GLBs and checks bones, materials, height, influences and budgets. |
| `gt_blender.py` | — | Shared helpers; keep it next to the other scripts. |

## Setup

1. Install Blender 4.5 LTS: `winget install BlenderFoundation.Blender.LTS.4.5`.
2. Install MPFB: `blender --background --online-mode --command extension install -s -e mpfb`
   (or Preferences > Get Extensions > search "MPFB").
3. Check everything works: `blender --background --python scripts/blender/smoke_test.py`.
   It must end with `SMOKE TEST PASSED`.

## Fastest path: MPFB base body

```bash
blender --background --python scripts/blender/make_mpfb_base.py -- --sex f --out D:/claude/greytrace-assets/blender/bodies/gt_f_body.blend
blender D:/claude/greytrace-assets/blender/bodies/gt_f_body.blend --background --python scripts/blender/export_glb.py -- --objects gt_f_body,gt_f_body_LOD1 --fix-weights
```

The bare MPFB base has no eyes, brows or hair and a flat skin colour. Add the skin
texture before the final export (it warns "No image textures found" until then).

## Fab base body (NoEdge male, SWAT Soldier female)

Both are Character Creator bodies: NoEdge ships a Blender Rigify rig (725 bones),
SWAT Soldier a CC_Base rig in centimetres with a weapon and gear on it. One command
runs the whole chain, each step in its own Blender process (Fab files are opened
with `--disable-autoexec`: the NoEdge file embeds a rig UI script):

```bash
blender --background --python scripts/blender/build_fab_body.py -- --source "D:/claude/greytrace-assets/source/fab/swat_female/SWAT_Blend.blend" --keep "^CC_Base_(Body|Eye)$" --sex f --clothes f --blend D:/claude/greytrace-assets/blender/bodies/gt_f_body_swat.blend --export D:/claude/greytrace-assets/export/swat
blender --background --python scripts/blender/build_fab_body.py -- --source "D:/claude/greytrace-assets/source/fab/noedge/blender file.blend" --keep "^(Body|Eye)$" --sex m --tint "Skin|Nails=0.80,0.60,0.50" --clothes m --blend D:/claude/greytrace-assets/blender/bodies/gt_m_body.blend --export D:/claude/greytrace-assets/export/noedge
```

Chain: `clean_rig.py` (52-bone `gt_rig`, join, decimate) → `prep_base.py` (height,
feet, transforms) → `bake_atlas.py` (one 2048 px texture set, one material) →
`skin_groups.py` → `add_base_clothes.py` (only with `--clothes`) → `make_lod1.py` →
`export_glb.py`. Results on 2026-12-09, dressed: SWAT female 14,276 triangles, 4.5 MB;
NoEdge male 14,280 triangles, 7.0 MB; LOD1 4,274 triangles and 0.2 MB each. Both pass
every check. Without `--clothes` the bodies are bare (about 13,400 triangles).

Notes:
- NoEdge ships **no skin colour maps** in any of its downloads (64 px white
  placeholders; textures.zip has 0-byte diffuse files). `--tint` multiplies a skin
  tone into the baked grey shading; change the RGB to change the tone.
- `bake_atlas.py` drops cornea, eyelash, tear-line and eye-occlusion faces: they are
  see-through layers that look wrong on an opaque game material.
- NoEdge's eyeballs use Character Creator's refractive eye shader, which draws the
  white of the eye on the cornea shell and leaves the eyeball black around the iris.
  With the cornea dropped that baked to black eyes, so `bake_atlas.py` bakes such
  eyeballs from their colour map directly (it logs "Refractive eye shader on ...").
- The NoEdge `Boxers` mesh is left out of `--keep`: the base shorts replace it. If it
  is kept, `add_base_clothes.py` deletes it (any loose piece fully under the clothes).
- Both rest at a 30-degree A-pose; the spec asks for about 45.
- Gear meshes (helmet, vest, belt ...) can go through `clean_rig.py --keep` into
  clothing pieces the same way.

### Base clothes

A body is never shown naked: `--clothes m|f` runs `add_base_clothes.py`, which makes a
dark crew-neck T-shirt and knee-length shorts out of the body's own surface, in the
same mesh. The skin under the clothes is removed, so nothing can poke through in any
pose, and the cloth keeps the body's weights. The exported GLB then has the materials
`skin_head`, `skin_arms`, `skin_hands`, `skin_legs`, `skin_feet` (no `skin_torso`: it
is fully covered), `cloth_base_top` and `cloth_base_bottom`: three texture sources.
The cloth materials are flat colours plus one shared 128 px tiling knit normal map
(`KHR_texture_transform`). Proper clothing pieces will later go over or replace this.

Cut positions (collar, sleeve and leg length, shirt hem), how far the cloth stands
off the skin, smoothing and colours are per-sex numbers in `PRESETS` at the top of
the script. It refuses to run twice on one mesh; rebuild the body to change them.

```bash
blender gt_m_body.blend --background --python scripts/blender/add_base_clothes.py -- --object gt_m_body --sex m --save
```

## Animations

`make_anims.py` authors every clip from numbers in the script and solves it per body,
because the rigs have different bone rolls and proportions. A clip is described
rig-independently (hips offset and lean, chest and head aim, ankle and wrist targets,
knee and elbow poles, one rifle frame both hands derive from, finger curls); an analytic
two-bone IK turns that into quaternion keys on the 52 `gt_rig` bones, every frame at
30 fps. The body `.blend` is opened and never saved.

**Licensing rule: never open, import, sample or reference any file under
`public/assets/animations` or any Fab animation pack (e.g. "Rifle Starter") for this
work. Their licence forbids use with AI. Poses and curves come from the script only.**

```bash
blender --background --python scripts/blender/make_anims.py -- --blend D:/claude/greytrace-assets/blender/bodies/gt_m_body.blend
blender --background --python scripts/blender/make_anims.py -- --blend D:/claude/greytrace-assets/blender/bodies/gt_f_body_swat.blend
```

Output goes to `D:/claude/greytrace-assets/export/anims/` (`--out` to change):
`gt_m_anims_noedge.glb` and `gt_f_anims_swat.glb`, each with a `.report.json`. The game
loads copies from `public/assets/models/character/dev/`. Options: `--preview DIR` renders
contact sheets with a stand-in rifle (`--views fr,fl,side,front,top,fp`; add `+` for an
upper-body close-up; `fp` is a first-person check, a 90-degree camera at the eyes looking
straight ahead; `--tile 300x360`, `--cols 5`, `--rows 4`); `--clips a,b` limits a preview
run (it skips the export); `--tag`, `--sex` for a body the script does not know;
`--no-export`.

31 clips. Speeds are the same for both bodies (strides are set in metres, not scaled by
leg length), and match the game's: walk 1.06, jog 5.7, sprint 9.2, crouch walk 2.73 m/s.

| Clip | Frames | Seconds | Loop | m/s at 1x | Steps/min | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `rifleIdle` | 81 | 2.667 | yes | | | rifle in the shoulder, muzzle 5 degrees low, head up |
| `rifleAimHold` | 91 | 3.0 | yes | | | shouldered, aimed straight ahead |
| `rifleWalk` | 33 | 1.067 | yes | 1.06 | 112 | |
| `rifleWalkBack` | 29 | 0.933 | yes | 1.06 | 129 | |
| `rifleWalkLeft`, `rifleWalkRight` | 21 | 0.667 | yes | 1.06 | 180 | side step, feet do not cross |
| `rifleJog` | 22 | 0.7 | yes | 5.7 | 171 | run with a flight phase, 2.0 m steps |
| `rifleJogBack` | 19 | 0.6 | yes | 4.2 | 200 | backpedal |
| `rifleJogLeft`, `rifleJogRight` | 21 | 0.667 | yes | 4.5 | 180 | sideways run: pelvis and legs turned into the travel, chest forward |
| `rifleRun` | 20 | 0.633 | yes | 9.2 | 189 | sprint, 21-degree lean, rifle at a high port in front of the right chest, muzzle 28 degrees down |
| `rifleCrouchIdle` | 81 | 2.667 | yes | | | hips 37% lower, rifle shouldered and ready |
| `rifleCrouchAim` | 91 | 3.0 | yes | | | crouched and aimed |
| `rifleCrouchWalk`, `rifleCrouchWalkBack`, `rifleCrouchWalkLeft`, `rifleCrouchWalkRight` | 17 | 0.533 | yes | 2.73 | 225 | rifle shouldered and ready; the side clips turn the legs into the travel |
| `rifleReload` | 67 | 2.2 | no | | | first and last frame equal `rifleIdle` frame 0 |
| `idle` | 91 | 3.0 | yes | | | unarmed, arms at the sides |
| `walk`, `walkBack`, `walkLeft`, `walkRight` | 33 / 29 / 21 / 21 | as the rifle walks | yes | 1.06 | 112 / 129 / 180 / 180 | unarmed, arms swing |
| `jog` | 22 | 0.7 | yes | 5.7 | 171 | unarmed run |
| `sprint` | 20 | 0.633 | yes | 9.2 | 189 | unarmed sprint |
| `crouchIdle` | 81 | 2.667 | yes | | | unarmed |
| `crouchWalk`, `crouchWalkBack`, `crouchWalkLeft`, `crouchWalkRight` | 17 | 0.533 | yes | 2.73 | 225 | unarmed |
| `death` | 37 | 1.2 | no | | | falls backwards, ends lying on the back |

Looping clips repeat their first frame as the last one. Tracks: quaternion rotation on
every bone (fingers included), translation on `Hips` only (parent space, rest position
included), no scale. The exporter writes full TRS per bone; the script strips the rest
from the GLB. The GLB has no mesh.

`.report.json` has, per clip: `duration_s`, `loop`, `rifle`, and for locomotion clips
`natural_speed_mps` (ground speed at 1x; the stance foot moves at exactly this speed, so
playback rate = player speed / this), `move_direction`, `stride_length_m` (one full cycle,
two steps), `step_length_m`, `cadence_steps_per_min`, `stance_fraction` and `footsteps`
(`[{"foot": "left"|"right", "t": 0..1}]`, the moment each foot lands, as a fraction of
the clip). Other clips have `natural_speed_mps: null` and `footsteps: []`.

The weapon is not in the rig. In every rifle clip the right hand keeps one pose relative
to the rifle (firm pistol grip, index along the frame), so one RightHand attachment works
per body; the bone-local barrel, up and grip-centre vectors are in each `.report.json`
(`right_hand_weapon_frame`). They differ between bodies because the bone rolls differ.
The left palm sits 0.25 m ahead of the grip centre along the barrel and 0.045 m above it.
Change those, and the finger curls, in the constants at the top of the script; leg
motion is in the `G_*` presets and `gait()`; add or retime clips in `CLIPS` (frame count
and speed there set the cadence and stride).

## Typical run (Text Editor)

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

## Review guns

`make_review_guns.py` builds the round-1 art-direction models from code, so a style is a
palette plus a few shape options rather than a hand-made file. Per gun it models the pieces
with bmesh (side profiles extruded with chamfered or rounded edges, lofted sections, lathes,
boolean cuts for ports, slots, serrations and rail teeth), gives each piece a procedural
Cycles material (rounded edges through the Bevel node, edge wear, grain, roughness
variation, stipple and rib patterns), bakes everything into one base colour / normal / ORM
set on the GPU, splits `part_bolt`, `part_trigger` and `part_mag` into their own objects,
adds the sockets, runs the `export_weapon_glb.py` check and renders three EEVEE stills
(`side`, `34`, `fp`).

```bash
blender --background --python scripts/blender/make_review_guns.py                              # everything: 3 guns x 3 styles
blender --background --python scripts/blender/make_review_guns.py -- --gun forge --style a     # one gun, one style
blender --background --python scripts/blender/make_review_guns.py -- --gun wren --style b --fast --out D:/tmp/models
```

Options: `--gun forge,wren,reddot|all`, `--style a,b,c|all`, `--out DIR` (default
`review/assets/models`; GLBs and reports land in `DIR/<style>/`, `styles.json` in `DIR`),
`--renders DIR` (default `review/assets/renders`, files `<style>_<gun>_<view>.png`),
`--blend DIR` (working `.blend` files and textures, default
`D:/claude/greytrace-assets/blender/review`), `--size PX` (2048; the red dot is capped at
1024), `--samples N` (48), `--fast` (512 px, 6 samples, for checking shapes), `--no-render`,
`--cpu`. It exits with code 1 when an export check fails.

Styles: `a` Graphite & Sand, `b` Olive Polymer, `c` Two-tone Tactical. Colours, which piece
gets which material, and the per-style shape options (handguard slot pattern, slide
serrations, accent strip) are in `style_defs()`. The guns are authored in millimetres with
`x` sideways (+x is the left side, the one the player sees), `u` forward and `v` up; `P()`
converts to Blender metres with the barrel along -Y and the origin on the grip. The red dot's
origin is the middle of its mount's underside (it sits on a gun's `socket_optic`); its
`sight_eye` is on the optical axis 80 mm behind the mount centre. The lens is the second
material: tinted, alpha-blended, with a 128 px emissive dot.
