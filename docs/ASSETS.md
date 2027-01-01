# Assets

## Current State

- **Characters**: two GLB bodies in `public/assets/models/character/base/` (`gt_m_body_noedge.glb`, `gt_f_body_swat.glb`), each with two lighter far meshes, for the player, targets and bots
- **Motion**: made by code while the game runs (`src/game/anim/`); there are no animation files
- **Practice maps**: procedural `Range` only. The deathmatch `Arena` was removed on 2026-12-09; a configurable arena comes after the asset phase.
- **Sky**: procedural day sky (`@react-three/drei` `Sky`), tuned in `src/game/scene/day-environment.ts`. The selectable GLB sky domes were removed on 2026-12-09.
- Guns: 13 project-owned GLBs and 4 optics in `public/assets/weapons/` (listed in `weapons.json`), with per-gun CC0 sound sets
- Audio uses WebAudio synth fallback where no file exists

## Asset Locations

- Practice maps: `public/assets/map/`
- Models: `public/assets/models/`
- Characters: `public/assets/models/character/base/`
- Audio: `public/assets/audio/`
- Attribution file: `public/assets/ATTRIBUTION.md`

## Rules

- Use only free assets with commercial-friendly licenses (`CC0`, `CC BY`, or similarly permissive)
- Record source + license in `public/assets/ATTRIBUTION.md`
- If the license requires attribution, ship the credit text with the build instead of pretending QA will remember it later
- Prefer keeping originals and documenting edits/conversions

## Import Pipeline

### Practice Maps

- `Range` remains procedural and keeps the existing stress-box test path
- Imported `.glb` practice maps are still pipeline-ready, but the current runtime does not depend on them
- Stress mode stays range-only for now, because one performance fire at a time is enough

### Characters (GLB)

- Registered in `src/game/characters.ts`: body, far meshes and where the gun sits in the right hand
- Built by the scripts in `scripts/blender/` (see its README); textures and materials are inside the GLB
- Loaded with `loadGlbAsset()` and cloned with `SkeletonUtils.clone()`; each clone gets its own materials so fades do not leak between characters

### Models (GLB)

- Drop `.glb` into `public/assets/models/`
- Load via `src/game/AssetLoader.ts`
- Fallback to placeholder mesh if load fails

### Audio

- Gun sounds: one folder per gun in `public/assets/audio/weapons/<gun>/` with an `info.json`: the shots by `scripts/audio/make_gun_shots.py`, cases, steam, bolts and so on from the review page picks by `scripts/weapons/promote_picks.py`; sources in `audio/weapons/SOURCES.md`
- Other sounds: `public/assets/audio/` (footsteps, hit, UI); `AudioManager` attempts file load first
- Synth fallback runs if decode/load fails, and for reload, dry fire and kill confirm, which have no file
- Record every file's source and licence in `public/assets/ATTRIBUTION.md`

## Asset Review Checklist

- License checked
- Attribution added
- File size reasonable
- Format works in web + desktop builds
- Gameplay bounds and collision authored if the asset is decorative scenery
- Fallback still works if file is missing

## Trade-off

Code-built blockouts are easier to make playable than arbitrary scene imports, but they are still blockouts.
That buys faster iteration on movement and layout, while the art pass gets to wait its turn like everyone else.
