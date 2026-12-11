# Assets

## Current State

- **Character model**: Trooper FBX placeholder (`public/assets/models/character/Trooper/tactical guy.fbx`) for the player and targets, pending a custom model. Other character models were removed on 2026-12-09 because their licenses were unrecorded.
- **Animations**: Mixamo FBX files grouped by movement mode and rifle stance
- **Practice maps**: procedural `Range` only. The deathmatch `Arena` was removed on 2026-12-09; a configurable arena comes after the asset phase.
- **Sky**: procedural day sky (`@react-three/drei` `Sky`), tuned in `src/game/scene/day-environment.ts`. The selectable GLB sky domes were removed on 2026-12-09.
- Guns: 13 project-owned GLBs and 4 optics in `public/assets/weapons/` (listed in `weapons.json`), with per-gun CC0 sound sets
- Audio uses WebAudio synth fallback where no file exists

## Asset Locations

- Practice maps: `public/assets/map/`
- Models: `public/assets/models/`
- Character textures: `public/assets/models/character/Trooper/tactical guy.fbm/`
- Animations: `public/assets/animations/` (`movement/standing`, `movement/crouch`, `rifle/aim`, `rifle/ready`)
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

### Character Model (FBX)

- Model: `tactical guy.fbx` (Trooper) loaded via `loadFbxAsset()` with `SkeletonUtils.clone()`
- Textures: mixed baseColor materials with selective normal maps, manually applied from the model's `.fbm` directory
- FBXLoader can't auto-apply textures (unsupported map channel type) — `applyCharacterTextures()` manually loads them via `TextureLoader` with `encodeURI()` for space-safe URLs
- Texture map fallback is defined in `src/game/scene/scene-constants.ts`

### Animations (FBX)

- Mixamo FBX files in `public/assets/animations/`, renamed to kebab-case and grouped by gameplay context
- Each FBX contains a full rig but only `fbx.animations[0]` is extracted
- Bone names normalized via `normalizeBoneName()` (strips `mixamorig:`, `characters3dcom___` prefixes)
- Tracks for bones absent from the model (finger detail) are filtered out before creating actions
- Current clips: movement locomotion, crouch, rifle aim, and rifle ready states
- Unused legacy FBX files were removed to keep the animation set leaner

### Models (GLB)

- Drop `.glb` into `public/assets/models/`
- Load via `src/game/AssetLoader.ts`
- Fallback to placeholder mesh if load fails

### Audio

- Gun sounds: one folder per gun in `public/assets/audio/weapons/<gun>/` with an `info.json`, copied in from the review page picks by `scripts/weapons/promote_picks.py`; sources in `audio/weapons/SOURCES.md`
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
