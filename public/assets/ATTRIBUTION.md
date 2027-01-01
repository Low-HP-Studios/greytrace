# Asset Attribution

The current runtime uses authored procedural geometry for practice maps and synthesized audio fallbacks.

The golden-hour sky, clouds, sea, terrain, palm trees and beach props on the range are procedural (shaders and generated geometry in `src/game/scene/DaySky.tsx` and `src/game/scene/beach/`). No third-party sky, water or vegetation assets are bundled.

Bundled third-party runtime assets: see the character and weapon folders under `/public/assets/models` and `/public/assets/weapons`; record each one here as it is replaced.

## Beach textures (`/public/assets/textures/beach/`)

Downloaded on 2026-12-12 from Poly Haven (1K JPG maps, `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/<id>/`).

| Files | Source | Author | License |
| --- | --- | --- | --- |
| `aerial_beach_01_nor_gl_1k.jpg` | [Aerial Beach 01](https://polyhaven.com/a/aerial_beach_01) (Poly Haven) | Rob Tuytel | CC0 1.0 |

## Beach footsteps (`/public/assets/audio/footsteps/beach/`)

`sand_1..4.ogg` and `water_1..4.ogg` are original, synthesized by `scripts/audio/make_beach_steps.py` (noise and tone synthesis, no recordings). Project-owned.

## Menu (`/public/assets/menu/`)

The pictures behind the menu and on its tiles are pictures of our own halls and maps, taken in the game and cut by `scripts/menu/make-menu-pictures.py`, which also draws the pointer (`src/game/menu/pointer/*.png`). No third-party assets.

## Hits, walls, cases, steps and buttons (`/public/assets/audio/`)

Cut and levelled from Freesound recordings by `scripts/audio/make_hit_sounds.py` and `scripts/audio/make_move_sounds.py`. Nothing in them is made by code. Every page was read on 2026-12-31 or before: CC0 1.0, so no attribution is required; it is recorded anyway.

| Files | Recording | Author | License |
| --- | --- | --- | --- |
| `hits.flac` | [262516, metal sheet hit](https://freesound.org/s/262516/) | stereo-surgeon | CC0 1.0 |
| `hits.flac`, `walls.flac` | [556648, toolbox metal drop](https://freesound.org/s/556648/) | Nox_Sound | CC0 1.0 |
| `hits.flac` | [587443, scrap metal dropping, crashing](https://freesound.org/s/587443/) | SamsterBirdies | CC0 1.0 |
| `walls.flac` | [321477, concrete hit](https://freesound.org/s/321477/) | DSLRguide | CC0 1.0 |
| `weapons/cases/*.flac` | [834236, bullet casings falling](https://freesound.org/s/834236/) and the older ones listed in [`audio/weapons/SOURCES.md`](audio/weapons/SOURCES.md) | barryshamir and others | CC0 1.0 |
| `footsteps/hall/*.ogg`, `footsteps/moves.flac` (steps, jump, landing, slide, kick off a wall, throw off a ledge) | [465299, concrete footsteps](https://freesound.org/s/465299/) | SoftDistortionFX | CC0 1.0 |
| `footsteps/moves.flac` (the sleeve in the kick and the throw) | [719963, grab leather, soft](https://freesound.org/s/719963/) | Kinoton | CC0 1.0 |
| `footsteps/moves.flac` (the air in the throw) | [181906, short swooshes 2](https://freesound.org/s/181906/) | CapsLok | CC0 1.0 |
| `moves/run.flac` (checkpoint and finish of a movement map) | [854142, carabiner](https://freesound.org/s/854142/) | Oldome | CC0 1.0 |
| `moves/run.flac` (the finish) | [262516, metal sheet hit](https://freesound.org/s/262516/) | stereo-surgeon | CC0 1.0 |
| `moves/run.flac` (the weight of the checkpoint; the air and the clothes of a fall) | [465299](https://freesound.org/s/465299/), [181906](https://freesound.org/s/181906/), [719963](https://freesound.org/s/719963/) | SoftDistortionFX, CapsLok, Kinoton | CC0 1.0 |
| `footsteps/moves.flac` (crouch), out of `weapons/reload/common/magPouch_1..2.wav` | [435404](https://freesound.org/s/435404/), [536231](https://freesound.org/s/536231/), [555153](https://freesound.org/s/555153/) | moosegravy, Rudmer_Rotteveel, nomerodin1 | CC0 1.0 |
| `ui/hover.flac`, `ui/press.flac`, out of `weapons/reload/pistol/dryfire.wav` and `weapons/reload/boltAction/dryfire.wav` | [589848](https://freesound.org/s/589848/), [249161](https://freesound.org/s/249161/) | NoonerBear, MHockett | CC0 1.0 |

The hit, the steps, the slides, the crouch and the two buttons from before came from a paid library or had no licence on record. They were removed on 2026-12-31 and remain in the git history before that date: do not restore them.

## Hits of Strake (`/public/assets/audio/hits-squash.flac`)

Original, worked out by `scripts/audio/make_squash_hits.py`. No recordings, no samples, not modelled on the sound of another game. Project-owned.

## Training robot (`/public/assets/models/character/robot/`)

`gt_robot.glb`, `gt_robot_lod1.glb` and `gt_robot_lod2.glb`, the robot that dummies and bots are, are original, worked out by `scripts/blender/make_robot.py` from numbers. No model, picture or scan of others, not modelled on a robot of another game. Only the places and names of its bones come from `gt_m_body_noedge.glb`. Project-owned.

## Punch sounds (`/public/assets/audio/melee/`)

`swing`, `heavySwing`, `body`, `heavy`, `wall`, `fists/`, `voice/` and `fantail/` are pieces of the recordings below, cut, filtered and laid over each other by `scripts/audio/make_melee_sounds.py`, which names the second of every piece. No tone and no noise is made by code. The recordings themselves are not in the repository.

| Used for | Source | Author | License |
|---|---|---|---|
| Punches, the arm in the air, fists; the weight under the knife | Punch #4 to #13: [s2459](https://bigsoundbank.com/sound-s2459.html), [s2460](https://bigsoundbank.com/sound-s2460.html), [s2461](https://bigsoundbank.com/sound-s2461.html), [s2462](https://bigsoundbank.com/sound-s2462.html), [s2463](https://bigsoundbank.com/sound-s2463.html), [s2464](https://bigsoundbank.com/sound-s2464.html), [s2465](https://bigsoundbank.com/sound-s2465.html), [s2466](https://bigsoundbank.com/sound-s2466.html), [s2467](https://bigsoundbank.com/sound-s2467.html), [s2468](https://bigsoundbank.com/sound-s2468.html) | Joseph Sardin, BigSoundBank.com | CC0 1.0 |
| The low weight under a punch and under the knife | [Concrete footsteps, 465299](https://freesound.org/s/465299/) | SoftDistortionFX | CC0 1.0 |
| A fist or the knife on a wall | [Concrete hit, 321477](https://freesound.org/s/321477/) | dslrguide | CC0 1.0 |
| The knife in the air | [A wooden stick swung by hand: Short swooshes 2, 181906](https://freesound.org/s/181906/) | CapsLok | CC0 1.0 |
| A big strike of the knife in the air | [A metal bar swung: Swooshes, medium variations, 855283](https://freesound.org/s/855283/) | Oldome | CC0 1.0 |
| The knife into somebody: the slice | [Cutting, slicing flesh with knife, 637470](https://freesound.org/s/637470/) | kyles | CC0 1.0 |
| ... deep in | [Large swede stab with whoosh, 385966](https://freesound.org/s/385966/) | minituffy | CC0 1.0 |
| ... and the tear | [Cloth, s0013](https://bigsoundbank.com/cloth-s0013.html) | Joseph Sardin, BigSoundBank.com | CC0 1.0 |
| The knife on a wall: the scrape | [Serpette scraped on a stone 1, s0332](https://bigsoundbank.com/serpette-scraped-on-a-stone-1-s0332.html) | DavidGreck, BigSoundBank.com | CC0 1.0 |
| The knife on steel | [Metal sheet hit, 262516](https://freesound.org/s/262516/) | stereo-surgeon | CC0 1.0 |
| The knife out of its sheath and back | [Unsheathing a knife, 737535](https://freesound.org/s/737535/) | Nalgotico | CC0 1.0 |
| The clicks of the knife, its ring and its boards | [Pocket knife, 244772](https://freesound.org/s/244772/) | SyntaxSeed | CC0 1.0 |
| The ring on the finger | [Metal, movement, rattle, handle, carabiner, 854142](https://freesound.org/s/854142/) | Oldome | CC0 1.0 |
| The glove on the grip, the sleeve before a strike | [Foley, grab leather, soft, 719963](https://freesound.org/s/719963/) | Kinoton | CC0 1.0 |
| Knuckles, neck | [Knuckles cracking, 217656](https://freesound.org/s/217656/) | reitanna | CC0 1.0 |
| Voice of the man | [Male fight grunts, 511023](https://freesound.org/s/511023/) | ale_batec | CC0 1.0 |
| Voice of the woman | [Female grunts, breaths, 218908](https://freesound.org/s/218908/) | martian | CC0 1.0 |

## Characters (`/public/assets/models/character/base/`)

Checked on the Fab listings on 2026-12-09: both use the Fab Standard License and mark "Allows usage with AI: Yes".

| File | Source | Author | License | Changes |
| --- | --- | --- | --- | --- |
| `gt_m_body_noedge.glb` | [Free Rigged 3D Character](https://www.fab.com/listings/b0a43d07-2a5f-458a-a91c-25b26dbf4889) (Fab) | NoEdge | Fab Standard License | Rebuilt by `scripts/blender/build_fab_body.py`: 52-bone rig with Mixamo names, decimated to ~14k triangles, textures baked into one atlas with a skin tint (the pack ships blank colour maps), arms and shoulders made slimmer (`slim_arms.py`), our own T-shirt and shorts (`make_base_clothes.py`). |
| `gt_f_body_swat.glb` | [SWAT Soldier (Female)](https://www.fab.com/listings/cde31a26-ecb0-4b66-a1b6-61487553df72) (Fab) | Patromes | Fab Standard License | Body and eyes only (gear, weapon and animation removed), rebuilt as above; arms and shoulders made slimmer (`slim_arms.py`), the chest calmed, shoulders, waist and calves reshaped, and our own T-shirt and shorts (`make_base_clothes.py`). |
| `gt_m_anims_noedge.glb`, `gt_f_anims_swat.glb` | Original, generated by `scripts/blender/make_anims.py` | Low HP Studios | Project-owned | Procedural clips; no third-party motion data. |

## Outfits (`/public/assets/models/character/outfits/`)

`outfits/*`: original shapes by Low HP Studios, made by `scripts/blender/make_outfits.py`, fitted to the bodies `gt_m_body_noedge` (NoEdge) and `gt_f_body_swat` (Patromes), Fab Standard License. The seat of the trousers is taken from the surface of those bodies. The normal pictures (`<name>.webp`) are drawn by the same script; nothing is copied from another model or picture.

## Hair (`/public/assets/models/character/hair/`)

`hair/*`: original shapes by Low HP Studios, made by `scripts/blender/make_hair.py`, fitted to the heads of the same two bodies and to the hats of the outfits. They have no pictures; their look is drawn in code (`src/game/suits/hair-shader.ts`). Nothing is copied from another model or picture.

## Guns and optics (`/public/assets/weapons/gt_*.glb`)

| Files | Source | Author | License | Notes |
| --- | --- | --- | --- | --- |
| `gt_wpn_<gun>.glb` (13 guns), `gt_opt_dot.glb`, `gt_opt_holo.glb`, `gt_opt_2x.glb`, `gt_opt_3x.glb`, `gt_opt_8x.glb` | Original, generated by `scripts/blender/make_review_guns.py` (`--final`) | Low HP Studios | Project-owned | Procedural geometry and baked textures; no third-party meshes or textures. Picked on the review page (`review/picks.json`) and copied in by `scripts/weapons/promote_picks.py`, which also writes `weapons.json`. |
| `strake/gt_wpn_<gun>_strake.glb` | Original, generated by `scripts/blender/make_collection_guns.py` from the same builders | Low HP Studios | Project-owned | Our own collection "Strake", named after the planks of a boat's hull; procedural geometry and baked textures. |
| `melee/gt_melee_<knife>.glb`, `melee/<knife>.webp`, `melee/<knife>-mark.png` | Original, generated by `scripts/blender/make_knife.py`; the pictures by `scripts/weapons/make-melee-pictures.cjs` | Low HP Studios | Project-owned | The knife of the collection "Strake": "Fantail", a claw with four boards that open like a bird's tail; procedural geometry and baked textures. |
| `marks/*.png` (with other sights and as Strake: `<gun>-strake.png`), `marks/*.json` | Drawn from the models above by `scripts/weapons/make-marks.mjs` | Low HP Studios | Project-owned | Small side views for the HUD. |

## Fonts (loading screen, maintenance screen, menu, settings and pause screens, review page)

Self-hosted from npm through Fontsource and bundled by Vite (imported in `src/main.tsx`, `src/game/menu/menu.css` and `review/main.tsx`). No font CDN is used anywhere; the old Google Fonts links (Google Sans Flex, Stalinist One) were removed.

| Font | Package | Author | License | Use |
| --- | --- | --- | --- | --- |
| Big Shoulders Display (700, 800, 900, Latin) | [`@fontsource/big-shoulders-display`](https://fontsource.org/fonts/big-shoulders-display) | The Big Shoulders Project Authors (Patric King, XXIX) | SIL Open Font License 1.1 | Display headings, tabs, gun names, Play button, loading and maintenance screen titles |
| Archivo (variable weight and width) | [`@fontsource-variable/archivo`](https://fontsource.org/fonts/archivo) | The Archivo Project Authors (Omnibus-Type) | SIL Open Font License 1.1 | Interface text, labels, numbers, loading and maintenance screen text, review page |

## Lottie runtime (loading screen, bundled by Vite)
- `@lottiefiles/dotlottie-react` and `@lottiefiles/dotlottie-web` (including `dotlottie-player.wasm`), MIT, https://github.com/LottieFiles/dotlottie-web. The WASM is emitted into `dist/assets/` by the build and is not fetched from a CDN.

## Gun sounds (`/public/assets/audio/weapons/<gun>/`)

| Files | Source | Author | License | Notes |
| --- | --- | --- | --- | --- |
| Shots and tails (`shot_1..3.wav`, `tail.wav`) of all 13 guns | Cut and mixed by `scripts/audio/make_gun_shots.py` from [The Free Firearm Sound Library](https://opengameart.org/content/the-free-firearm-sound-library), listed per gun in [`audio/weapons/SOURCES.md`](audio/weapons/SOURCES.md) | Ben Jaszczak and others, submitted by bart | CC0 1.0 (read on the page on 2026-12-31) | Nothing in them is made by code. |
| The .357 Magnum in the Anvil's shots (`anvil/shot_1..3.wav`) | [.357 Magnum, s0438](https://bigsoundbank.com/sound-s0438.html) | Joseph Sardin, BigSoundBank.com | CC0 1.0 (read on the page on 2026-12-31) | |
| Heat hiss, bolt, pump and cylinder sounds | Cut and levelled by `scripts/audio/make_gun_extras.py` from Freesound recordings, listed per gun with links in [`audio/weapons/SOURCES.md`](audio/weapons/SOURCES.md) | Various Freesound uploaders | CC0 1.0 (checked on each sound page) | Built from 128 kbps previews; swap in the original recordings before release. |
| Reload cues and dry-fire clicks (`reload/<family>/*.wav`, `reload/common/magPouch_*.wav`, `<gun>/reload.json`) | Cut and levelled by `scripts/audio/make_reload_sounds.py` from Freesound recordings, listed per family with links in [`audio/weapons/SOURCES.md`](audio/weapons/SOURCES.md) | Various Freesound uploaders | CC0 1.0 (checked on each sound page) | Built from 128 kbps previews; swap in the original recordings before release. |
| In the shots of the Hush: SIG Sauer P226 with a silencer | [Freesound 828790](https://freesound.org/s/828790/) | areniporgen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Hush, Lancer: Springfield 1911 Operator with a silencer, .45 | [Freesound 827945](https://freesound.org/s/827945/) | areniporgen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Viper: FN P90, a long burst | [Freesound 740896](https://freesound.org/s/740896/) | areniporgen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Grinder: Heckler & Koch G3 | [Freesound 712577](https://freesound.org/s/712577/) | areniporgen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Arc: machine gun, short bursts | [Freesound 165809](https://freesound.org/s/165809/) | sidohzen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Breach: Remington 870 | [Freesound 702672](https://freesound.org/s/702672/) | areniporgen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| The Breach's pump (`breach/pump.wav`): Mossberg 500A, a shot and the pump | [Freesound 159710](https://freesound.org/s/159710/) | anthonychan0 | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Kestrel: .50 caliber rifle | [Freesound 668071](https://freesound.org/s/668071/) | ajhartman42295 | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Pike: rifle in 6.5 x 55 | [Freesound 410552](https://freesound.org/s/410552/) | straget | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Tally: Izhmash Saiga MK-106 | [Freesound 696023](https://freesound.org/s/696023/) | areniporgen | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| In the shots of the Wren, Hornet: close single shots in .22, 7.5 mm and 9 mm | [Freesound 377786](https://freesound.org/s/377786/) | johanwestling | CC0 1.0 (read on the page on 2026-12-31) | Mixed in by `scripts/audio/make_gun_shots.py` |
| Shots and tails of the collection Strake (`<gun>-strake/*.wav`) and its plate sounds (`reload/strake/*.wav`) | Made by `scripts/audio/make_collection_sounds.py` from the shots and tails in the first row and the clicks of real bolts in the same library | As in the first row | CC0 1.0 | The sources of each gun are named in its `info.json`. |

The older placeholders with no recorded source or licence (the gold-skin rifle and sniper FBX, the sights FBX, and the gunshot, sniper shell, reload, dry-fire and kill sounds) were removed on 2026-12-10. Reload cues and per-gun dry fire were added on 2026-12-11 (row above); dry fire for a gun whose set has not loaded still uses the synthesized fallback in `src/game/Audio.ts`. The kill sounds are our own since 2026-12-25 (section above).

The FBX animation clips that used to be in `/public/assets/animations/` (a Fab pack whose licence forbids use with AI) were removed on 2026-12-22. The character clips that ship are our own procedural work (see Characters above). The FBX files remain in the git history before that date: do not restore them or process them with AI tools.

Pipeline-ready asset locations:
- `/public/assets/map/*.glb`
- `/public/assets/models/*.glb`
- `/public/assets/audio/*.{wav,mp3,ogg,flac}`

If you add or reactivate downloadable third-party assets, record the source and license here before pretending legal review is a future-you problem.
