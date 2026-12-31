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
| `add_base_clothes.py` | body only | Step one of the base clothes, run by `build_fab_body.py`: cuts hem lines and turns the skin inside them into `cloth_base_top` and `cloth_base_bottom`. What it makes is only the form now; the clothes the game shows are `make_base_clothes.py`'s. |
| `slim_arms.py` | body only | Gives a finished body slimmer arms, even from the shoulder to the wrist, and writes `<name>_slim.blend`. Exports nothing. Terminal only. See "Slim arms". |
| `make_base_clothes.py` | body only | Makes the T-shirt and shorts of the two bodies (cut, hung in Blender's cloth simulation, laid into a light mesh with one normal picture) and exports the game's bodies. Terminal only. See "T-shirt and shorts". |
| `make_lod1.py` | 8 | Duplicates a piece as `<name>_LOD1` and decimates it to 30% of its LOD0 budget. |
| `export_glb.py` | 9 | Checks a body or clothing piece against the specs (naming, bones, transforms, weights, triangles, textures, height) and exports `<name>.glb`, an optional `<name>_lod1.glb` (material names only: the game reuses LOD0's textured materials by name), and `<name>.report.json`. |
| `export_body_lods.py` | 9 | Exports only the far meshes of a finished body (`<name>_lod1.glb` at 4,275 triangles, `<name>_lod2.glb` at 2,000) with `make_lod1.py` and `export_glb.py`, without saving the `.blend` or rebuilding the full GLB. The game has no use for them since dummies and bots are robots. Terminal only. |
| `export_weapon_glb.py` | guns | Checks a gun (first- or third-person) or optic against the specs (naming, root at the origin, barrel along -Y, sockets, moving parts, triangles, textures, length) and exports `<name>.glb` plus `<name>.report.json`. |
| `make_review_guns.py` | guns (art-direction review) | Generates the review guns and optics procedurally (round 1: Forge and Wren in three styles; round 2: Anvil, Viper and Kestrel in shape variants) and the optics, bakes one texture set each, runs the `export_weapon_glb.py` check and renders stills. See "Review guns". |
| `make_finish_data.py` | guns (finishes) | Makes what the weapon finishes need from the generated guns and optics: an edge distance map per model and `zones.json`, in `public/assets/weapons/finishes/`. The GLBs are not changed. Run it again after a gun or optic is rebuilt (`--gun arc,wren` for some of them). |
| `make_anims.py` | animations | Builds the procedural animation set (40 clips: rifle, pistol upper-body, unarmed, crouch, movement actions) for one body and exports `gt_<m\|f>_anims_<body>.glb`: armature only, one glTF animation per clip. Optional EEVEE contact sheets. See "Animations". |
| `make_outfits.py` | outfits | Makes the player's outfits (Watch, Marshal, Marram, Squall) for both bodies: clothes and hat in one GLB per body, and one normal picture per outfit. Terminal only. See "Outfits". |
| `make_hair.py` | hair | Makes the player's hair (Crop, Swept, Curls, Bob, Layers, Knot) for both bodies, one GLB each. Terminal only. See "Hair". |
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

### Base clothes (the form)

What this makes is no longer what the game shows: `make_base_clothes.py` takes it as the form to hang real
clothes on. A body is never shown naked: `--clothes m|f` runs `add_base_clothes.py`, which makes a
dark crew-neck T-shirt and knee-length shorts out of the body's own surface, in the
same mesh. The skin under the clothes is removed, so nothing can poke through in any
pose, and the cloth keeps the body's weights. The exported GLB then has the materials
`skin_head`, `skin_arms`, `skin_hands`, `skin_legs`, `skin_feet` (no `skin_torso`: it
is fully covered), `cloth_base_top` and `cloth_base_bottom`: three texture sources.
The cloth materials are flat colours plus one shared 128 px tiling knit normal map
(`KHR_texture_transform`).

Cut positions (collar, sleeve and leg length, shirt hem), how far the cloth stands
off the skin, smoothing and colours are per-sex numbers in `PRESETS` at the top of
the script. It refuses to run twice on one mesh; rebuild the body to change them.

```bash
blender gt_m_body.blend --background --python scripts/blender/add_base_clothes.py -- --object gt_m_body --sex m --save
```

### Slim arms

The two bodies came with the arms and shoulders of a bodybuilder, and the owner did not want that (26 December
2026). `slim_arms.py` takes shoulder cap, biceps, triceps and the thick of the forearm in. **The game's bodies
come from its files, `gt_m_body_slim.blend` and `gt_f_body_swat_slim.blend`**; the ones without `_slim` are
only what it starts from, and it never saves over them.

```bash
blender --background --factory-startup --python scripts/blender/slim_arms.py
```

`ARMS` in the script says how far the skin may be from the bone, in four directions and at ten places of the
arm; `CAP` is how much the shoulder's cap goes in on top. Points only move, so bones, weights, pictures and
the order of the points stay, and nothing moves from the glove's cuff to the fingertips. Girth in cm, before
and after: upper arm under the sleeve 33.5 to 26.5 (female 30.2 to 24.0), elbow 26.8 to 24.0 (24.4 to 21.8), thick
of the forearm 29.0 to 24.7 (24.7 to 21.6), wrist as it was.

Run after it, in this order: `make_base_clothes.py`, `node scripts/characters/measure-hitboxes.mjs`,
`make_outfits.py`, `make_hair.py` (the neck cloths and hoods lie on the shoulders, and hair makes room for
them), `make_grips.py -- --keep` (the hands are the same, so the holds stay), then `pnpm test`.

### T-shirt and shorts

The first clothes were the body's own skin pushed outward, and looked like it: "a layer above the character"
(the owner, 26 December 2026). `make_base_clothes.py` makes real ones and puts them in the body's mesh in place
of the old, with the same two materials, so there is no draw call more.

```bash
blender --background --factory-startup --python scripts/blender/make_base_clothes.py
blender --background --factory-startup --python scripts/blender/make_base_clothes.py -- --body f
```

1. The form (`base_clothes/form.py`): the `_slim` body. On the women's body `calm_chest` first gives the chest one
   soft, covered front, `straighten_back` fills up the small of the back a little, `soften` lowers the caps of the
   shoulders (`SHOULDER`), takes in the waist (`WAIST`) and makes the calves slimmer (`CALF`), and `uncover` turns the
   old clothes back into skin where her sleeves and shorts end higher (`UNCOVERED` in `specs.py`). No bone, hand or
   height moves. It is saved as `<name>_form.blend`; the outfits are laid round it, so they have the same shape.
2. The cut (`cut.py`): how the shirt hangs from shoulders, blades and chest to a straight hem, and tubes for the
   legs, with the arms 27 degrees lower than at rest, so that the armpits have the folds of hanging arms. She has a
   cut of her own, or she looks like a young man (the owner, 26 December 2026): the seam on the shoulder, short close
   sleeves, a waist, shorter shorts. `waisted` is the share of the way the shirt goes in with the body under the
   chest: at the sides, in front, behind. Her hem needs its ease (`wide`), or it kinks in the middle of the back.
3. The drape (`drape.py`): a fine sheet falls in Blender's cloth simulation and gets its folds.
4. The light mesh (4,824 triangles for both pieces): the folds, seams, stitches and the ribbed neckband go into
   one 1024 px normal picture (WebP), hems and openings get a turned-in edge, and the weights come from the form;
   the shirt over the seat goes half with the hips instead of the raised thigh (`HANGS`), or it bags in a crouch.
   Three soft folds across the lower back (`BACK_FOLDS`) are only in that picture.
5. The light (`light`): the game's sky light knows no shade, and lit the cloth between the legs from the sand as a
   pale patch. How little reaches a point is worked out here and stands in the points' colour (`COLOR_0`), which the
   bodies' shader multiplies by anyway; skin is white there. `export_glb.py` writes only that one colour. Look at the
   front of the shorts on the Character page after a change, also with a gun in the hand.

All measures are in `base_clothes/specs.py` (room at chest and waist, sleeve length, flare, colors, frames). The
result is the same bytes every time. `cloth_base_top` and `cloth_base_bottom` are the names the game goes by.

**A shot meets the drawn body, clothes too** (`src/game/scene/runtime/drawn-body.ts`). The hitboxes, for bounds and the aim assist, do not grow with loose clothes: those of the two bodies are fixed numbers in
`src/game/hitbox-fits.json`, measured by `node scripts/characters/measure-hitboxes.mjs` on `forms/<mesh>.glb`, the
form before the chest is calmed. Run it only when a body itself changes, not for clothes.

After it: `make_outfits.py` (when the form changed), then `pnpm test`. In the game look at both bodies from behind
with a gun on the back (`backRoom` in `src/game/characters.ts` is the room over this T-shirt, `outfitBackRoom` what
her outfits need on top of their own), in a slide, and looking down in first person.

## Outfits

`make_outfits.py` makes the player's four whole outfits, Watch (jumper, turned-up trousers,
knitted cap), Marshal (range jacket, work trousers, cap and ear defenders), Marram (long sun
shirt, shorts, gaiters, cap with a neck cloth) and Squall (hooded smock with a cape, sea boots):
`gt_<m|f>_outfit_<name>.glb`, with one skinned mesh `clothes` and one `hat`, and `<name>.webp`,
the normal picture both bodies share. They go to `public/assets/models/character/outfits/`.

```bash
blender --background --factory-startup --python scripts/blender/make_outfits.py
blender --background --factory-startup --python scripts/blender/make_outfits.py -- --body m --outfit watch
blender --background --factory-startup --python scripts/blender/make_outfits.py -- --check   # same files again?
```

All of it takes about ten seconds. The bodies come from
`D:/claude/greytrace-assets/blender/bodies/` (`--bodies` for another place) and are only read: the
`_form` files of `make_base_clothes.py`. Hers are cut closer than his: `CUT_FOR_HER` in `outfits/specs.py`.
**Run it again when a body mesh, its weights or its height change**, then `make_hair.py` and `pnpm test outfits`,
which holds the files to the limits below.

What the outfits are (widths, lengths, pockets, colours of the parts) is data in
`outfits/specs.py`. `outfits/wrap.py` lays a cloth round a body: rings of the body's outline plus
some room, joined to a tube, with folds in it. Folds of about a centimetre and more are in the
mesh, finer ones and the knit in the picture. Pockets, pads, straps and laces are sewn onto the
faces of the cloth (`Cloth.sew`), so they neither sink in nor come off in any pose.
`outfits/drapes.py` makes what hangs from the head onto the shoulders, the neck cloth and the
hood: a sheet is laid from the head to the top, settles between its neighbours and is pushed out
of all that is worn under it. A rim that rises and falls (a hem, a cape) is a list of turns and
metres in the specs. Marram's shorts end above the knee: the game shows the body's own legs with
the leggings of the fitted suit under them, so the shorts must reach below the top of `skin_legs`.

Zones: the red vertex colour is the zone's number divided by 8. The game gives each its colour.

| 0 | 1 | 2 | 3 | 4 | 5 | 6 | 7 |
| --- | --- | --- | --- | --- | --- | --- | --- |
| main cloth, takes the pattern | panel | trim | accent | sole | second tone | rib | inside |

Weights come from the nearest place on the body, with four rules:

- A piece only listens to its own limb. A trouser leg that hears the other leg is torn out in a slide.
- The first ring of a sleeve has the weights of the place on the trunk it is sewn to, or the
  shoulder opens when the arm goes up. What is sewn on has the weights of the cloth under it.
- Clothes never move with the head or a hand, and a hat moves with the head only. A neck cloth and
  a hood go over from the head through the neck to the very places of the top they lie on; in first
  person the game takes them away whole.
- A cape does not go along with the arm next to the neck, and goes over to it evenly from there
  (`calm_yoke`). With the skin's own weights its seam gets teeth and its points come through the hood.

Three more things keep Squall whole, on the narrow female shoulders above all: the hood ends nearer
to the neck there, `cover` in `drapes.py` lifts it off the cape between its points too, and the
sleeve has a row of its own right under the edge of the cape's lip. Look at a change here with the
arms forward, looking 60 degrees down and straight up, in Sailcloth, where dark points show.

Limits: 12,000 triangles with the hat, 700 KB for a GLB, 80 KB for a picture, cloth at most 6 cm
off the body (8 cm where a loose hem hangs between the legs), sleeves end above the elbow and nothing goes past it. First person must keep its
outline, and the gun on the back has only 3 cm more room.

The normal picture is for `flipY = false` and a `normalScale` of (1, 1). GLTFLoader turns the
second number round for its own materials; a material made by hand must not.

## Hair

`make_hair.py` makes the player's six haircuts with locks, for both bodies:
`gt_<m|f>_hair_<crop|swept|curls|bob|layers|knot>.glb` in `public/assets/models/character/hair/`. Shaved
and Buzz need no file: the scalp and its stubble are painted by `src/game/suits/hair-shader.ts`.

```bash
blender --background --factory-startup --python scripts/blender/make_hair.py
blender --background --factory-startup --python scripts/blender/make_hair.py -- --body m --style bob
blender --background --factory-startup --python scripts/blender/make_hair.py -- --check   # same files again?
```

It takes some seconds and only reads the bodies in `D:/claude/greytrace-assets/blender/bodies/`
(`--bodies` for another place) and the hats of the outfits. **Run it again when a head or a hat
changes**, then `pnpm test hair`.

A haircut is a few hundred solid locks: pointed ribbons, rounded across, in two or three layers that
grow over the head, with the painted scalp between them. Nothing in it is see-through, so nothing has
to be sorted.

- `hair/head.py` measures the head from one point inside it, `middle`: the skull without its ears as
  a table by turn and height, and the hairline (`TURNS`, `LINE`). The painted scalp goes by the same
  hairline: `hair-catalog.ts` has the same numbers, and the test compares them.
- `hair/styles.py` has the six styles: where locks start, which way they lie, how far off the head
  and how wide. `grow` takes one from its root along the way, `cut` ends it at a height. No lock may
  lie on the face; keep the roots along the hairline even (`edge`), or it looks like a wig.
- Layers lies over the ears (`Locks.over_ears`): `Head.whole` is the head with them, and `free_ears`
  leaves it alone. It is worked out as one shape: over the head from the part to the place where a lock
  falls (`goal`), then down round the head (`girth` is how far out, `middles` are the strands the ends
  gather in). Its lower edge is where neck, collar and a stock at the cheek still leave room; the
  strands in front may come to 30 degrees beside the face, the other styles stay behind 50.
- `hair/press.py` works out how flat each point has to lie under each hat, and checks with a ray
  that none is outside after it. If a hat and hair disagree, the hair gives way. With `over_ears` the
  hair stays outside of the ears where the hat leaves room, and only what hangs behind them goes into
  the skin under a neck cloth or a hood.

At each point, besides its place and normal: `TEXCOORD_0` metres across (in units of 2 cm, moved by a
random number) and along (10 cm); `COLOR_0` the layer (0 inner to 127 outer, 255 the tie of the knot), a random number of the
lock, root to tip, and side to side; `_FLOW` the way the lock runs; `_UNDER` for each hat of
`extras.hats` how many steps of 0.25 mm it goes toward `extras.middle`. There are no weights: the
game hangs all of it on the head bone.

Limits: 12,000 triangles, 11,000 points, 460 KB, no point outside a hat.

## Animations

`make_anims.py` authors every clip from numbers in the script and solves it per body,
because the rigs have different bone rolls and proportions. A clip is described
rig-independently (hips offset and lean, chest and head aim, ankle and wrist targets,
knee and elbow poles, one rifle frame both hands derive from, finger curls); an analytic
two-bone IK turns that into quaternion keys on the 52 `gt_rig` bones, every frame at
30 fps. The body `.blend` is opened and never saved.

**Licensing rule: never open, import, sample or reference any Fab animation pack (e.g.
"Rifle Starter") for this work, including the FBX clips that were in
`public/assets/animations` until 2026-12-22 and are still in the git history. Their
licence forbids use with AI. Poses and curves come from the script only.**

```bash
blender --background --python scripts/blender/make_anims.py -- --blend D:/claude/greytrace-assets/blender/bodies/gt_m_body.blend
blender --background --python scripts/blender/make_anims.py -- --blend D:/claude/greytrace-assets/blender/bodies/gt_f_body_swat.blend
```

Output goes to `D:/claude/greytrace-assets/export/anims/` (`--out` to change):
`gt_m_anims_noedge.glb` and `gt_f_anims_swat.glb`, each with a `.report.json`. The game
loads copies from `public/assets/models/character/base/`. Options: `--preview DIR` renders
contact sheets with a stand-in rifle (`--views fr,fl,side,front,top,fp`; add `+` for an
upper-body close-up; `fp` is a first-person check, a 90-degree camera at the eyes looking
straight ahead; `--tile 300x360`, `--cols 5`, `--rows 4`); `--clips a,b` limits a preview
run (it skips the export); `--tag`, `--sex` for a body the script does not know;
`--no-export`.

40 clips (31, the pistol upper-body clips `pistolIdle`, `pistolAimHold`, `pistolCrouchIdle`, `pistolCrouchAim`, which reuse the rifle clips' legs, hips and Spine, and five movement actions). Speeds are the same for both bodies (strides are set in metres, not scaled by
leg length), and match the game's: walk 1.06, jog 5.6, sprint 8.6, crouch walk 2.73 m/s.

| Clip | Frames | Seconds | Loop | m/s at 1x | Steps/min | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| `rifleIdle` | 81 | 2.667 | yes | | | rifle in the shoulder, muzzle 5 degrees low, head up |
| `rifleAimHold` | 91 | 3.0 | yes | | | shouldered, aimed straight ahead |
| `rifleWalk` | 33 | 1.067 | yes | 1.06 | 112 | |
| `rifleWalkBack` | 29 | 0.933 | yes | 1.06 | 129 | |
| `rifleWalkLeft`, `rifleWalkRight` | 21 | 0.667 | yes | 1.06 | 180 | side step, feet do not cross |
| `rifleJog` | 21 | 0.667 | yes | 5.6 | 180 | run with a flight phase, 1.87 m steps, foot lands under the hips |
| `rifleJogBack` | 19 | 0.6 | yes | 4.2 | 200 | backpedal |
| `rifleJogLeft`, `rifleJogRight` | 21 | 0.667 | yes | 4.5 | 180 | sideways run: pelvis and legs turned into the travel, chest forward |
| `rifleRun` | 16 | 0.5 | yes | 8.6 | 240 | sprint, 2.15 m steps, 21-degree lean, rifle at a high port in front of the right chest, muzzle 28 degrees down |
| `rifleCrouchIdle` | 81 | 2.667 | yes | | | hips 37% lower, rifle shouldered and ready |
| `rifleCrouchAim` | 91 | 3.0 | yes | | | crouched and aimed |
| `rifleCrouchWalk`, `rifleCrouchWalkBack`, `rifleCrouchWalkLeft`, `rifleCrouchWalkRight` | 17 | 0.533 | yes | 2.73 | 225 | rifle shouldered and ready; the side clips turn the legs into the travel |
| `rifleReload` | 67 | 2.2 | no | | | first and last frame equal `rifleIdle` frame 0 |
| `idle` | 91 | 3.0 | yes | | | unarmed, arms at the sides |
| `walk`, `walkBack`, `walkLeft`, `walkRight` | 33 / 29 / 21 / 21 | as the rifle walks | yes | 1.06 | 112 / 129 / 180 / 180 | unarmed, arms swing |
| `jog` | 21 | 0.667 | yes | 5.6 | 180 | unarmed run |
| `sprint` | 16 | 0.5 | yes | 8.6 | 240 | unarmed sprint |
| `crouchIdle` | 81 | 2.667 | yes | | | unarmed |
| `crouchWalk`, `crouchWalkBack`, `crouchWalkLeft`, `crouchWalkRight` | 17 | 0.533 | yes | 2.73 | 225 | unarmed |
| `death` | 37 | 1.2 | no | | | falls backwards, ends lying on the back |
| `rifleSlide` | 41 | 1.333 | yes | | | knee slide hold: hips 62% lower and rolled back, chest leaning back 20 degrees, right leg nearly straight out in front (heel down, toes up), left leg folded under (knee out to the side, shin and top of the foot on the ground), rifle level |
| `rifleMantle` | 25 | 0.8 | no | | | (no longer played) reach, left hand on the ledge, legs tuck up, right foot steps on, stand |
| `rifleVault` | 19 | 0.6 | no | | | (no longer played) speed vault: left hand on the top, legs swing over on the right, back into the sprint |
| `rifleWallKick` | 13 | 0.4 | no | | | in the air: tuck, one leg drives off the wall, hang |
| `rifleLand` | 11 | 0.333 | no | | | knees and hips soak up a hard landing |

The five movement actions are seeked by the game from the move's progress (0..1), not
played at 1x; their feet are relative to the player point, which the game moves along
the mantle or vault path. They get no automatic hip drop. The run and sprint were
re-timed on 2026-12-11 (faster cadence, shorter steps, foot landing under the hips);
every other clip bakes bit-identical to before. The slide was re-posed the same day (it read as a
floating seated tuck); only `rifleSlide` changed. While the slide plays, the game drops
the first-person camera to the clip's head height (`VIEW_TUNING.slideCameraDrop`)
and plays this clip's own upper body when aiming, so the body stays on the ground.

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
That frame is the base grip, which the pistol clips hold. The rifle clips hold it turned
about the grip centre (`rifle_grip_turn`, `rifle_grip_turn_deg` in the report): the hand
rises 35 degrees in its palm plane (`RIFLE_GRIP_RISE`: a hand holds a raked pistol grip
diagonally, heel to index knuckle) and then rolls 25 degrees round the grip's axis
(`RIFLE_GRIP_ROLL`: knuckles round the front of the grip), so the forearm of a shouldered
rifle, elbow low and out, meets a nearly straight wrist (about 19 degrees of extension and
5 to 8 of ulnar deviation in `rifleIdle`/`rifleAimHold`, from 65 and 66 before). The game
applies the same turn (`src/game/weapons/stances.ts` `CLIP_GRIP_TURN_DEG`); change both
together. The trigger finger swings down by the rise, so it still lies along the frame.
The left palm sits 0.25 m ahead of the grip centre along the barrel and 0.045 m above it,
facing up and in, rolled 15 degrees (`HANDGUARD_PALM_ROLL`) with the fingers 38 degrees
forward (`HANDGUARD_FINGERS_FWD`), the left elbow (`aim_pose`, `ready_pose`) further out.
Re-baked on 2026-12-11 for this: every `rifle*` clip and `death` (it starts from
`rifleIdle`) changed; the pistol and unarmed clips bake bit-identical.
Set back to 0 / 0 on 2026-12-12: the fingers stay curled for the base grip, so the turned
hand left the grip sticking out of the back of the palm (the gun looked held outside the
hand, unlike the live build). The rifle clips hold the base grip again (wrists bend as on
the live build); the left palm and elbow changes stay. Re-baked: every `rifle*` clip and
`death` changed, the pistol and unarmed clips bake bit-identical.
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
`gt_wpn_kestrel` (first-person), `gt_wpn_kestrel_tp` (third-person), `gt_opt_dot`.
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
| Dot, ring (`dot`, `holo`) | 1,500 | 1024 px | 1.5 MB |
| 2x, 3x, 8x scope | 3,000 | 1024 px | 1.5 MB |

Required empties: first-person `socket_optic`, `socket_muzzle`, `socket_mag`,
`socket_hand_l`, `socket_eject`; third-person `socket_muzzle`, `socket_hand_l`,
`socket_optic`; optics `sight_eye`. First-person guns also need separate
`part_trigger`, `part_mag` and `part_bolt` objects (the Anvil has `part_cylinder`
instead of a magazine and bolt; the Breach has `part_pump` instead of a bolt).
The gun list in `GUN_CLASS` mirrors `src/game/weapons/catalog.ts`; keep them in sync.

## Review guns

`make_review_guns.py` builds the art-direction review models from code, so a style is a
palette plus a few shape options rather than a hand-made file. Per gun it models the pieces
with bmesh (side profiles extruded with chamfered or rounded edges, lofted sections, lathes,
boolean cuts for ports, slots, flutes, serrations and rail teeth), gives each piece a
procedural Cycles material (rounded edges through the Bevel node, edge wear, grain, roughness
variation, stipple and rib patterns), bakes everything into one base colour / normal / ORM
set on the GPU, splits the moving parts into their own objects, adds the sockets, runs the
`export_weapon_glb.py` check and renders EEVEE stills.

```bash
# round 1: Forge and Wren in three styles
blender --background --python scripts/blender/make_review_guns.py                              # everything: 2 models x 3 styles
blender --background --python scripts/blender/make_review_guns.py -- --gun forge --style a     # one gun, one style
blender --background --python scripts/blender/make_review_guns.py -- --gun wren --style b --fast --out D:/tmp/models

# round 2: Anvil, Viper, Kestrel (v1-v3), all in style a
blender --background --python scripts/blender/make_review_guns.py -- --round 2
blender --background --python scripts/blender/make_review_guns.py -- --round 2 --gun kestrel --variant v2

# round 3: Hornet, Lancer, Hush, Breach (v1-v3), all in style a
blender --background --python scripts/blender/make_review_guns.py -- --round 3

# round 4: Arc, Tally, Pike, Grinder (v1-v3), all in style a
blender --background --python scripts/blender/make_review_guns.py -- --round 4
```

Options: `--round 1|2|3|4` (default 1), `--gun NAME,...|all` (round 1: `forge`, `wren`;
round 2: `anvil`, `viper`, `kestrel`; round 3: `hornet`, `lancer`, `hush`,
`breach`; round 4: `arc`, `tally`, `pike`, `grinder`), `--style a,b,c|all` (rounds
2 to 4 use the first one given, default `a`), `--variant v1,v2,v3|all` (rounds 2 to 4), `--out DIR`,
`--renders DIR`, `--blend DIR` (working `.blend` files and textures), `--size PX` (2048;
optics are capped at 1024), `--samples N` (48), `--fast` (512 px, 6 samples, for checking
shapes), `--no-render`, `--cpu`. It exits with code 1 when an export check fails.

| | Round 1 | Round 2 |
| --- | --- | --- |
| GLB + report | `review/assets/models/<style>/` | `review/assets/models/r2/<gun>/<variant>/` |
| Index | `review/assets/models/styles.json` | `r2/<gun>/variants.json` (a list) |
| Stills | `review/assets/renders/<style>_<gun>_<view>.png` | `review/assets/renders/r2/<gun>_<variant>_<view>.png` |
| Working files | `D:/claude/greytrace-assets/blender/review` | `D:/claude/greytrace-assets/blender/review/r2` |

Rounds 3 and 4 use the round-2 layout with `r3` / `r4` in place of `r2`. The first optics
of rounds 1, 2 and 4 can no longer be built; what was built of them stays on the review page.

Styles: `a` Graphite & Sand, `b` Olive Polymer, `c` Two-tone Tactical. Colours, which piece
gets which material, and the per-style shape options (handguard slot pattern, slide
serrations, accent strip) are in `style_defs()`. Round-2 to round-4 variant names and descriptions are in
`VARIANTS`; each builder reads `variant` from its options. The guns are authored in
millimetres with `x` sideways (+x is the left side, the one the player sees), `u` forward and
`v` up; `P()` converts to Blender metres with the barrel along -Y and the origin on the grip.

Parts (each is its own object with its origin on the pivot or travel start):

- Every gun: `part_trigger`. Forge, Viper, Kestrel, Hornet, Lancer, Hush, Arc, Tally, Pike,
  Grinder: `part_mag` and
  `part_bolt` (the Wren's and Hornet's `part_bolt` is the slide, sights included; the
  Lancer's and Hush's is the bolt with its charging knob; the Kestrel's is the bolt body, shroud and handle, origin on the
  bolt axis, so it can turn and slide back along +Y).
- Anvil: `part_cylinder` (origin on the cylinder axis, which is also the bore axis) and
  `part_hammer` (origin on its pin). No `part_mag` / `part_bolt`; `socket_mag` sits at the
  cylinder centre.
- Arc (bullpup): `part_mag` is behind the grip; `part_bolt` is the bolt at the rear ejection
  port plus the charging knob near the front, origin at the bolt's rear on the bore axis.
- Pike: `part_bolt` is a straight-pull bolt - body, shroud and a handle that sticks straight
  out to the right in a track cut along the receiver. Origin on the bolt axis; it slides
  straight back along +Y with no rotation.
- Grinder: `part_cover` is the feed-tray top cover with the optic rail on it, origin on its
  front hinge (it swings up about X). `part_mag` is the belt container (box, drum or pouch by
  variant), with the belt of linked rounds hanging on it; `part_bolt`
  is the charging handle on the right with the bolt behind the ejection port. The iron sights
  sit on fixed towers on the receiver and barrel, not on the cover.
- Breach: `part_pump` (fore-end and its two action bars; origin on the barrel axis at the
  fore-end's middle, slides back along +Y by up to 64 mm; the bolt behind the port goes with it) and `part_mag`, which the
  export check still requires for it: here it is one shell lying in the loading port under
  the receiver, origin at the shell's middle on the magazine-tube axis. The tube itself is
  fixed and part of `body`. No `part_bolt`.
- For the reloads and the inspect: `part_mag_rounds` (the rounds seen in the top of a magazine, on `part_mag`),
  `part_round` (the live round on the face of the bolt, on `part_bolt`; on the Breach a shell on `part_pump`),
  `part_mag_catch`, `part_slide_catch` (Wren, Hornet), `part_charge` (the Forge's knob), `part_sight_rear_leaf`
  (the Lancer's folding window), `part_belt` and `part_belt_end` (Grinder: from the box, and in the tray),
  and on the Anvil `part_yoke`, `part_ejector`, `part_round_1` to `6`, `part_case_1` to `6`, `part_loader` with
  `part_loader_rounds`. `Gun.child` hangs a part on another, `Gun.copy` uses a mesh again.
- A part only a reload shows (`hidden=True`: `part_round`, `part_case_*`, `part_loader`) is exported at scale 0.0001, so
  the menu, the marks, the bots and the review page need not know of it. The game sets the scale to 1 to show it.
- Whatever a reload opens is modelled: `mag_feed` makes the open top of a magazine with lips and follower, `raceway`,
  `chamber` and `bolt_body` the inside of a receiver. Roles `inside`, `brass` and `bullet` keep the factory look in
  every finish. The parts that move are baked apart from each other (`bake_offsets`), or wells, bolts and rounds would
  be black where they touch at rest.
- Iron sights: `part_sight_rear` and `part_sight_front`, feet and towers included, hidden under
  an optic. The Breach has only the front one. The Wren and the Hornet carry theirs on the slide: both
  parts are children of `part_bolt` (`IronSight.on_slide`). The Lancer's Window is one thin frame with one ball in
  it, made to read like a holo sight; keep everything else out of it. The Anvil's posts have round tops (`round_top`) and end beside the lower half of the bright mark: the owner found taller and thicker ones too much. All of them are drawn by `IronSight` in mm from
  the line the bullet takes; pistols 1.285 times larger, because the game draws them through a wider
  view. The bright mark on the front post is not in the model: `src/game/weapons/iron-sights.ts` has it.
- Every gun can wear the dot and the ring. `part_optic_mount` is what carries them on a gun without a rail: on the
  Wren and the Hornet a plate on one leg from the right side of the frame (`slide_bridge`), so the sight stands still
  while the slide runs back 0.2 mm under it, on the Anvil a plate on the top strap. The game shows it only with
  an optic on. Where an optic sits along the rail, and how far the eye is behind it, is in
  `src/game/weapons/optic-places.ts`. `tests/iron-sights.test.mjs` checks the window and the slide.

Sight empties:

- `sight_eye_iron` (every gun): on the line the bullet takes, at the rear sight (the Breach: at its bead). How far the eye is
  behind it is in `iron-sights.ts`. Round 1 to 4 models from before had `sight_iron`, the eye itself.
- `sight_mark` (every gun): on the same line, just in front of the front post; the game draws the mark here.
- `sight_eye` (optics): on the optical axis, where the eye is while aiming: 92 mm behind the glass of the dot and the ring,
  68, 66 and 64 mm behind that of the 2x, 3x and 8x. An optic's origin is the middle of its mount's underside; it sits
  on a gun's `socket_optic`. The scopes reach back from it, so the eyepiece hangs over the grip and the hand is in view.

Optics (`build_dot`, `build_holo`, `build_2x`, `build_3x`, `build_8x`; final bake only):

- `sight_glass` is the glass at the eye. Its outline is exactly the opening: the game cuts it out of the gun, the gloves
  and the body and draws the dot, ring or lines in it (`src/game/scene/runtime/sight-glass.ts`). Keep it flat, facing the
  eye, and nothing in front of it. There is no reticle in the models.
- `lens` is the lens at the front of a scope, dark and glossy. With the glass that makes three materials.
- `part_lever` (8x): the ribbed zoom ring with its lever, upright, origin on the optical axis; the game turns it.
- Everything seen while aiming is the eyepiece: role `eyepiece`, with bevels in the brighter `edge`, and `collar()` makes
  such a frame between two outlines. Round frames have 64 sides. What is behind the eyepiece hides behind it.

Stills: `side` (orthographic, left side), `34` (three-quarter from the front right), `fp`
(first-person hold for guns) and `sight` (down the
iron sights).

### Final bake

The owner's picks (`review/picks.json`), baked for the game with 1K textures into one flat, git-ignored folder:

```bash
blender --background --python scripts/blender/make_review_guns.py -- --final
```

- Writes `review/assets/models/final/gt_wpn_<gun>.glb` and `gt_opt_<optic>.glb` (each with a `.report.json`) plus
  `manifest.json` (`file`, `source` as `<round>/<variant>`, `tris`, `bytes`, `lengthM`).
- The list of picks is `FINAL` in the script. Object names, sockets, parts and eye points match the review versions.
- `--gun breach,grinder` bakes a subset (the manifest still lists every file in the folder); `--size 2048` overrides the texture size.
- Side and sight stills of the two guns fixed after review (Breach, Grinder) go to `review/assets/renders/final/`; `--no-render` skips them.
- Working files go to `D:/claude/greytrace-assets/blender/review/final/`.

### Collections

A gun of our own collection (`src/game/weapons/collections/`) is the normal gun with another outside. Its script runs the
normal builder, changes or drops single pieces of it and adds its own. `gun_collections/shapes.py` has the plates, liners
and lit lines, `gun_collections/strake.py` the colours and `pair` (a piece and its mirror), and every gun has a file.
It is only a look: gun numbers, times, holds, sockets, the origins of parts and the sights stay those of the normal gun.

**The files of one gun.** All are found by their names. No list names the guns, so several can be made side by side.

| What | File |
|---|---|
| shape and check limits | `scripts/blender/gun_collections/strake_<gun>.py`: `LIMITS`, `FREE` (if needed), `build()` |
| model | `public/assets/weapons/strake/gt_wpn_<gun>_strake.glb` |
| sound numbers | `scripts/audio/collection_sounds/strake_<gun>.py`: `SPEC` |
| sounds | `public/assets/audio/weapons/<gun>-strake/` |
| look in the game | `src/game/weapons/collections/<gun>-strake.ts`: `look`. The tile in the menus appears with this file |
| rack picture | `public/assets/weapons/pictures/<gun>.strake.webp` |
| HUD mark | `public/assets/weapons/marks/<gun>-strake.png` and `.json` |

**Steps.** `<blender>` is `blender --background --factory-startup --python`; times are for one gun on the owner's PC.

```bash
<blender> scripts/blender/make_collection_guns.py -- --pieces --gun arc       # 1 s: every piece of the normal gun with its box, sockets, origins
<blender> scripts/blender/make_collection_guns.py -- --fast --gun arc         # 4 s: a rough bake, after every change of the shape
node <repo>/scripts/weapons/make-pictures.cjs --views <folder> --gun arc      # 2 s: beside the normal gun from six sides; needs no look yet
<blender> scripts/blender/check_collection.py -- --gun arc                    # 13 s: places, limits, free boxes, holds of both bodies
<blender> scripts/blender/make_collection_guns.py -- --gun arc                # 20 s: the full bake, once the shape is finished; then the check again
python scripts/audio/make_collection_sounds.py <sound-sources> --gun arc --listen <folder>    # 3 s: needs numpy, scipy, soundfile
# now write src/game/weapons/collections/arc-strake.ts, last of all
node scripts/weapons/make-marks.mjs --gun arc
node <repo>/scripts/weapons/make-pictures.cjs --gun arc                       # 2 s
pnpm typecheck && pnpm test collections && pnpm test gun-marks
```

`make-pictures.cjs` runs in a folder that has `puppeteer-core`. After that look at the gun in the game: hip, sights up,
a reload with and without rounds left, a cut reload, an inspect, both bodies, and from behind the shoulder.
Once all guns are together, run `make-pictures.cjs` without `--gun`: only that writes `gun-pictures.json`, and
until then the dev server says that pictures are out of date. Lanes that work side by side do not commit that file.

**Shape**
- Numbers are millimetres: `x` to the left, `u` along the barrel, `v` up, in the space of the normal gun's builder. `--pieces`
  prints them, with the `origin` that `LIMITS` needs. The limits themselves are in mm of the GLB: `u` there counts from the grip.
- `build()` calls `normal_gun(gun, change)`; `change(part, role, box, piece)` gives back the piece, another one, or None.
  Make shapes inside `change` or after `normal_gun`: before the gun is begun its origin is not set, and they land somewhere else.
- Two faces in one place flicker: cut a pocket or leave a gap, do not lay a dark face into a light one. `check_collection.py` finds
  such faces where they are seen and differ in color, and any plate that rises over the gun on its way open: over the irons it
  would stand in the picture. It reads that way from the look file, so run it again after that file is written.
- On a curved face a line between two colors comes out frayed. Make every color a ring of its own with a step between them.
- Cut only closed bodies with `boolean`: an open one (`channel`, `liner`) leaves the cutter standing.
- `LIMITS`: up to 3 mm at the sides, nothing above the rail or in front of the sights. A part with a name (`part_...`)
  may be no larger than the normal one unless the limits name it; a pistol's slide 1.1 mm a side at most (1.15 in the check).
- Triangles: 8,000 a sidearm, 10,000 an SMG or shotgun, 12,000 a rifle, 15,000 a sniper or the heavy. Over it nothing is written.
- `skin_plate_<n>l` and `r` are plates that open, one side is enough where the other has no room. Set the origin with
  `g.pivot(name, x, u, v)`: at the rear end on the middle plane for `turnDeg`, at the upper edge for `swingDeg`.
  `g.child(name, part, x, u, v)` hangs a node on a moving part instead.
- `skin_light...` are the lit line (any number of nodes), `skin_light_in` the light behind the plates, shown only while they
  are open. `channel` and `backlight` make them: the first texture number is 1 on the line and 0 where its glow ends, the
  second tells the inner light from the line. Each has its own small emissive material.
- Every node called `skin_...` is baked in place, so a plate shows the shadow of what lies behind it.
- The bake is made four times finer than the texture and then shrunk (`FINER`). A long gun has only about one pixel for 2 mm,
  and before this, bright edges narrower than that came out black here and there, most of them on the Grinder.
- Colors that meet at less than 36 degrees share a piece of the texture and run into each other a little; above that the line is sharp.
- `liner` ends 0.2 mm inside its plank by itself. Any other piece that ends in the plane of its neighbor flickers: move one of them by 0.2 mm.
- Beside a sight use the role `plank_dull`: a bright edge there shines into the picture of somebody who aims.
- `lapped.py` (`lapped`, `lapped_beam`, `folded`) makes the plates of the long guns, with a real step between the light and the dark half.
- A broad face with no edge in it looks plain from the hip, however good it looks from the side. On the Grinder and the Kestrel a second
  course fixed it (`two_rows`, `shoulder`).

**What the look can do** (types and their comments in `collections/index.ts`)
- `light`: `from` and `to` in metres along the barrel from the node's origin; the line is as long as the magazine is full.
  `round` lays it round the barrel (shares of a turn, clockwise from the top as the player sees it) and `gap` leaves out the
  share at the bottom that the gun hides. `steps` cuts it, `level` dims it, `stepPerShot` flashes one step for each shot of a burst. The magazine must be a multiple of `steps`.
- `plates` open when the magazine, belt box or cylinder has left and are shut 120 ms after the rounds count. No hand reaches
  another place on the gun before that (the tightest is the Pike, 125 ms). `after` and `takes` open them one by one, `openMs` slower.
- `follows` binds a plate to a part instead: no time, no sound, also in a shot and an inspect. `over` is metres for a part that
  slides and degrees for one that turns. Use it for a plate that has to move otherwise than its part; one that moves exactly
  with it is simply a piece of that part (`g.add("part_cover", ...)`, and name the part in `LIMITS`).
- The Breach loads shell by shell and nothing leaves the gun: timed plates never open there, each shell lights its step.
  The Anvil's cylinder keeps the rounds that stay in it, and so does its line. Nothing has to be said for that.

All 13 guns are made. Triangles: Forge 11,375, Arc 8,624, Tally 10,988, Viper 9,518, Hush 9,972, Breach 9,745, Grinder 14,882, Pike 8,626,
Kestrel 10,124, Wren 6,240, Hornet 6,244, Lancer 7,184, Anvil 7,990. The Grinder, the Hush and the Anvil have almost no room left.
An optic on a Strake gun is the normal one, painted by the finish; `scopes` in `finishes/catalog.ts` gives the Pike and the Kestrel
a dark scope with raked bands, because a plain petrol tube was the largest and plainest face of the whole set.
What to look up for a gun of the same kind:

| Gun | Data it uses |
|---|---|
| Hush | `level: 0.6`; rings: several `skin_light` nodes along the suppressor, or `steps` (30 rounds: 2, 3, 5, 6) |
| Tally | three plates with `after` 0, 0.3, 0.6, `takes: 0.4` and `openMs: 240`; `steps: 8`, one mark for each round |
| Lancer | `steps: 3, stepPerShot: true` |
| Pike, Kestrel | `follows: { part: "part_bolt", over: <metres> }`, with `up`, `out` or `swingDeg`; Kestrel `steps: 2` |
| Breach | `steps: 5`, `plates: []` or only ones that follow `part_pump` |
| Anvil | `round: true, steps: 6`, three on each side of the frame (`from: 0.12, to: 0.88, gap: 0.328`, the same numbers as in `_ring`); the origin of its `skin_light` on the middle of the ring |
| Grinder | the plate as a piece of `part_cover`, or `follows: { part: "part_cover", over: <degrees> }` |

**Sound.** The script stops when a take is more than 0.5 dB louder than the normal gun or more than 6 dB away in a band.
The Forge's `SPEC` fits the Tally, Lancer, Pike and Kestrel as it is. Quick, short guns (Viper, Hornet, Hush, Grinder) need a
shorter ring and push, or they are too loud 90 ms after the shot: tones higher, their ms to a third or less, `body` about 10 ms, `sub` under 10 ms.
The Breach needs a lower, longer ring and more push. The Arc needs a higher and quieter ring. The Hush is the hardest: its lowest band
comes out too weak with little `push` and too long with much of it. The Anvil needs a `push` between 0.36 and 0.9.

**What went wrong so far**
- Petrol that looked right in Blender was nearly black on the range. Judge colours in the game, never in the bake.
- Plates that only move outward cannot be seen from behind the gun. A turn of a few degrees, each plate a little more, can.
- What lies behind an open plate is seen: it needs a liner, a light, or both.
- A plate runs through a port or a knob's way unless `pair(g, ports)` cuts it and `FREE` guards it. Use the box of the port from `--pieces`,
  and check the bolt all the way back.
- A light for each round has to be seen from the hip, all of them. The Anvil's first ring went all the way round: its frame hid one light
  and half of two more, so the fourth shot changed nothing. Take a picture after each shot, on both bodies.
- The line under `look` names only what this gun has: not every gun has plates that open.
- A bake is not the same to the last bit each time (a few pixels by one step). Bake only the gun you changed.
- Sounds, marks and pictures are written with LF; git shows them as changed although nothing is.

If the check complains, change the plates, never the hold, a socket, a part or a limit.

### Knives

A knife is a look for the bare fist (`src/game/weapons/melee-looks/`). `knives/<knife>.py` builds it,
`make_knife.py` bakes and exports it like a gun:

```bash
blender --background --factory-startup --python scripts/blender/make_knife.py                    # about 25 s; -- --knife fantail
blender --background --factory-startup --python scripts/blender/make_knife_grips.py              # about 2 min, both bodies
node <repo>/scripts/weapons/make-melee-pictures.cjs    # from a folder with puppeteer-core
python scripts/phone/make-phone-set.py
pnpm test melee-looks
```

- Out: `public/assets/weapons/melee/gt_melee_<knife>.glb`, at most 6,000 triangles, one set of three pictures of
  1024 px packed as on the guns, 1 to 1.25 MB.
- In the GLB the origin is the middle of the grip, +X the left flat, +Y the spine, +Z the tip, in metres.
- Parts: `body`, `part_ring` (the shackle, turns about its own Y, 130 degrees to each side), `skin_light_1` to `3`
  (the first one next to the hand) and `skin_light_kill` (the slot). Empties: `socket_ring` (the middle of the
  finger ring, a child of `part_ring`), `socket_edge_heel`, `socket_edge_end`, `socket_tip`.
- The holds are written to `src/game/weapons/melee-looks/<knife>-holds.json`: `fist` and `reverse` are solved
  (skin at most 2 mm in the metal), `axle`, `axleReverse` and `roll` are set by hand in `grips/knife.py` and
  checked, the axle through a whole turn of the knife. `--views <folder>` draws them from six sides.
- `--knife fantail`: the claw. Its four boards (`part_leaf_1` to `4`) are built shut, each a hollow shell with the origin on
  its pin. `FAN` has the degrees at rest and wide open; the same numbers stand in `melee-looks/fantail.ts`. A bake
  first turns them through from shut to wide and refuses when a board meets another one, the claw or the light
  (`--turn` does only that, 5 s), and the holds are checked with the boards at every opening. The board in front lies over
  the next one: raise a board's point (`top` in `leaf`) before you make it thicker. `skin_light_kill` is all of the light
  under the boards. `part_ring` is one piece with the grip. `straight` keeps edges as edges, `soft` rounds them.
- The owner chose the Fantail with its boards standing open: at rest it is 1, never shut.
- The owner chose the Rigger's outline, boards, steps, bars and colors: repair, do not redesign. Its boards are
  large flat faces; as smooth as the narrow plates of the guns they flash bright turquoise in the sun.

## The robot

What dummies and bots are, whatever body the player has. `robot/plate.py` is its shape as numbers, `robot/kit.py` the
tools (plates with bevels and sunk fields, turned parts, screws, hoses, how open a place is to the sky),
`make_robot.py` writes the files:

```bash
blender --background --factory-startup --python scripts/blender/make_robot.py     # about 20 s
node scripts/characters/robot-size.mjs                                             # about 2 min
node scripts/characters/measure-hitboxes.mjs
pnpm test robot                                                                    # also its wounds
pnpm test drawn-body
```

- Out: `public/assets/models/character/robot/gt_robot.glb` (37,000 triangles), `_lod1` (6,000) and `_lod2` (3,000), one
  mesh each on the 52 bones of the male body, exactly as high as he is, no pictures. `_LOOK` beside the points says how
  open a place is, how worn, which part (`MATERIALS` in `kit.py`, the same order as `ROBOT_PARTS` in
  `src/game/scene/robot-look.ts`) and how dirty. Colors, wear, eye and flash are in that shader, not in the file.
- Shots are tested against what is drawn, so its size is a rule of the game: head, trunk with arms, and legs within 5%
  of the male body from the mean of 24 sides, all three meshes alike, no thin thing sticking out.
  `robot-size.mjs` says it.
- The middle belly plate is of the materials `plate` and `bolt`, the last two: the game leaves them out on a robot that is
  badly hurt. `behind_the_plate()` is what one sees then, shaded as if the plate were gone (`BEHIND` in `kit.py`; not on
  `_lod2`). `beacon` is the small light on each shoulder. The near mesh has 37,854 of its 38,000 triangles, `_lod1` 6,060
  of 6,200.
- A part has the color of the zone its bone counts for: hips are trunk, the thigh is leg. The joint of the hip is a
  drum about the axis of the leg, so the thigh never turns into it.
- The fingers are as thick as the man's: bots hold the Forge with his made hold.
- The owner chose the outline, the one eye and the line of coolant: repair, do not redesign.

## Grip poses

How the hands of both bodies hold each gun. `grips/specs.py` describes a hold, `make_grips.py` closes the hand on the
gun once and saves it, and the game plays the saved pose back.

```bash
blender --background --python scripts/blender/make_grips.py -- --gun wren --body m,f --views D:/tmp/grips --jobs 4
blender --background --python scripts/blender/make_grips.py -- --stale
```

- Run it for a gun after every rebuild of its GLB, and for all guns after a change to a body's mesh, rig or height.
  `--stale` lists the guns that need it.
- `--keep` is for a rebuild that left the held parts alone, such as new sights: it lays the committed poses on the new
  models and keeps them if they still fit. Solving again may end in another hold that is just as good.
- A hold with a fault is refused: nothing is written and the exit code is 1. Change the description, not the limits.
- `--check` solves everything again and compares it with the committed poses (all 13 guns: 3 to 4 minutes with `--jobs 6`).
- Look at every picture of `--views` before you commit.
- `shift_part.py` moves one part of a finished GLB, such as a trigger, without a new bake. Put the same step into the
  gun's function in `make_review_guns.py`.
