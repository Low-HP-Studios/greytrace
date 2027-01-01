# Decisions Log

Record notable technical or product decisions here.
Short entries are fine.

---

## 2026-02-26 - Use custom collisions instead of Rapier (for now)

### Decision

Use lightweight custom player collision (circle vs AABB) and simple jump/gravity logic.

### Why

- Faster to implement for a prototype
- Easier to tune movement feel immediately
- Lower integration complexity while validating controls/perf loop

### Trade-off

- Less robust than a physics-based controller
- Harder to extend to dynamic collisions / advanced movement

### Revisit when

- We need rigid bodies, slopes, moving objects, or proper world occlusion logic

---

## 2026-02-26 - Keep audio synth fallbacks enabled by default

### Decision

Allow prototype to function without bundled audio files.

### Why

- Keeps repo runnable immediately
- Avoids blocking on asset sourcing

### Trade-off

- Audio feel is less realistic until proper files are added

---

## 2026-02-26 - Desktop app starts fullscreen by default

### Decision

Launch desktop window in fullscreen for better prototype feel.

### Why

- Windowed mode looked poor and reduced usability for first-person testing

### Trade-off

- Slightly less convenient for debugging side-by-side with devtools/logs

---

## 2026-02-26 - Convert from FPS to TPS (third-person shooter)

### Decision

Switch from first-person to third-person perspective with visible character model.

### Why

- Player wanted to see their own character
- TPS provides better spatial awareness for testing movement feel
- More aligned with games like PUBG for the target experience

### What changed

- Added visible box-based humanoid character model
- Moved weapon rendering from camera-attached to character-attached
- Camera changed from first-person to orbit behind player
- Player ground position changed from eye-height to ground level (Y=0)

---

## 2026-02-26 - PUBG-style over-the-shoulder camera with ADS

### Decision

Camera offset to the right (shoulder offset) instead of centered behind character. Right-click ADS zooms closer with tighter offset.

### Why

- Centered camera has crosshair pointing at the character's back
- Shoulder offset lets camera look PAST the character so crosshair represents actual aim direction
- ADS provides precision aiming without switching to first-person

### Technical detail

- LookAt point offset by the same shoulder amount as camera
- This eliminates angular error between crosshair and bullet direction
- Without this fix, bullets were angled ~11° left at distance

---

## 2026-02-26 - Asymmetric gravity for Valorant-style jumping

### Decision

Replace single gravity constant with three-phase gravity: lighter rise, floaty peak, faster fall.

### Why

- Single gravity felt flat and unrealistic
- Valorant-style jump has snappy upward, hang-time at peak, fast landing
- Feels more responsive and gamey

### Constants

- Rise: -22, Peak (|vy| < 2.0): -10, Fall: -38
- Jump speed: 11.5

---

## 2026-03-02 - Migrated from Tauri to Electron

### Decision

Replace Tauri v2 desktop wrapper with Electron for full Chromium control.

### Why

- Tauri's WKWebView had broken pointer lock (`WrongDocumentError`), FPS locked at 60 (vsync), and no GPU flag control
- These are fundamental webview limitations, not fixable in JS
- Electron bundles full Chromium, giving us `--disable-frame-rate-limit`, `--disable-gpu-vsync`, reliable `requestPointerLock()`, and full shortcut control

### Trade-off

- Larger bundle size (~150MB vs ~10MB for Tauri)
- Acceptable for a game where performance matters more than download size

---

## 2026-02-26 - HP-based destructible targets

### Decision

Replace instant-disable targets with HP system. Targets have 100 HP, take 25 damage per shot, and respawn 2 seconds after destruction.

### Why

- Gives more gameplay feedback (HP bars, progressive damage)
- Tests ADS precision at range
- More engaging than one-shot disable

### Target design

- Humanoid dummy shape (head, torso, arms, legs)
- Billboard HP bar (green > yellow > red)
- Hit flash (red body) on damage
- Auto-respawn at full HP after 2 seconds

---

## 2026-02-27 - FBX Trooper model + FBX animations (same format)

### Decision

Use `tactical guy.fbx` (Trooper) for the player character and Mixamo `.fbx` files for all animations. Dropped the earlier `Skeleton Model.glb` approach.

### Why

- Mixing GLB model with FBX animations caused bone name mismatches — animations loaded but didn't visually drive the mesh
- The Skeleton Model GLB was likely a bare armature with no visible geometry
- Using FBX for both model and animations keeps bone naming consistent (both use `characters3dcom___` prefix from Mixamo/characters3d.com)

### Bone name remapping

- `remapAnimationClip` normalizes bone names by stripping known prefixes (`mixamorig:`, `characters3dcom___`, `mixamorig_`) before comparing
- Tracks targeting bones that don't exist in the model skeleton are filtered out before creating actions (eliminates finger bone warnings — model has 42 bones, animations target 53 including detailed fingers)

### Texture workaround

- FBXLoader logs `undefined map is not supported in three.js, skipping texture` for all 14 texture maps — the FBX uses material channel types Three.js doesn't recognize
- Fix: `applyCharacterTextures()` runs after model load, manually loads textures via `THREE.TextureLoader` with `encodeURI()` (space in `.fbm` folder name), and assigns `map` + `normalMap` per material
- Material names have numeric suffixes (`Body_0`, `Shoes_5`, etc.) — `findTextureEntry` uses partial matching against the texture map keys

### Cloning

- `SkeletonUtils.clone()` is used instead of `Group.clone(true)` to correctly preserve SkinnedMesh bone bindings

### Trade-off

- Texture mapping is hardcoded to the Trooper model's `.fbm` folder — switching character models requires updating `CHARACTER_TEXTURE_MAP`
- 14 `undefined map` warnings still appear during FBX loading (before our manual fix runs) — cosmetic only

---

## 2026-02-27 - Player spawns empty-handed

### Decision

Player starts without a weapon. Walk to the floating gun and press F to pick up.

### Why

- More natural gameplay loop — discover the weapon in the world
- Lets the player experience movement and camera before combat

### What changed

- `WeaponSystem.equipped` defaults to `false`
- Implemented `tryPickup` (distance check, 2.5 unit range), `drop` (place in front of player), and `canPickup`
- World gun mesh visible at spawn position until picked up


## 2026-09-27 - Retire desktop distribution tooling

Remove Electron runtime, installer builds, desktop release automation, and updater UI.
Keep Vite development, production web builds, shared settings notifications, and gameplay.
Replace installer CI with lint and web-build validation. Preserve existing hosted deployments
and historical desktop releases. Content removal and Cloudflare migration are separate steps.

Validation: production web build passes; lint reports zero errors and 12 existing warnings.
Browser smoke check reached the lobby, opened settings/audio, entered TDM practice,
and returned through the pause menu. Pointer capture did not complete in the embedded
browser (Chromium UnknownError), so mouse aiming, firing, audible playback, and fullscreen
still need a normal-browser manual pass. No deployment or release changes were published.


## 2026-12-09 - Pivot to an aim and movement trainer; cut off-plan systems

Greytrace becomes an aim and movement trainer for players of tactical, battle royale and
arena shooters (mouse and keyboard, first and third person). Planned phases: cut, custom
assets (player model, sounds), aim feel (sensitivity/FOV import), aim drills, movement drills.

Removed: inventory and weapon pickups (players spawn with rifle + sniper and unlimited reserve
ammo), PUBG-style HUD (replaced by a minimal ammo readout), gamepad support, unused MainMenu and
lobby character screens, School map code, lobby music, unreferenced assets, and six character
models without recorded licenses. Trooper remains as the placeholder character.

Constraint: do not copy other games' maps, characters, weapon models, sounds or HUDs.
Movement presets are original and tunable. Converting sensitivity values from other games is fine.

Validation: typecheck and production build pass; lint reports zero errors and the same 12
warnings. Embedded-browser smoke check reached the lobby, entered Range and Arena with both
weapons equipped, and opened settings. Pointer lock is unavailable in the embedded browser, so
aiming, firing and the in-game ammo HUD need a normal-browser pass.

## 2026-12-09 - One static day environment; remove deathmatch arena

Removed the three selectable sky themes (Northern Lights, Anime Sky, Space Nebula) and
their GLB domes in favour of one procedural day sky (`drei` `Sky`) with fixed lighting in
`scene/day-environment.ts`. Removed the deathmatch `Arena` map (`map1`) and its procedural
environment. Only `Range` remains until the configurable arena is built after the asset phase.
Jump-pad runtime support stays, since the new arena will likely reuse it.

## 2026-12-09 - Data-driven weapons: 13 original guns with learnable recoil

Replaced the fixed rifle and sniper with a catalog of 13 original guns (`weapons/catalog.ts`):
four sidearms, two SMGs, a shotgun, three rifles, two snipers and a heavy. A loadout is one
primary plus one sidearm, picked in the lobby's Loadout tab and saved in settings.

Shooting aims for stable, learnable feel: accurate first shots when still, inaccuracy that
scales with speed, a fixed spray pattern per gun with small noise, spray recovery after
release, and camera recoil that returns over the gun's recovery time unless the player
already pulled it down. Names, patterns and numbers are original; only the philosophy is
shared with tactical shooters. The old per-weapon recoil settings were removed.

Guns use the existing rifle or sniper model as placeholders until the model waves ship.
Validation: typecheck, lint (0 errors, 12 warnings) and build pass; fire modes, cadence,
pellets, rechamber and spray recovery were checked headlessly in the browser. Aiming and
firing feel still need a normal-browser play-test.

## 2026-12-22 - FBX clips and the FBX character path removed

Deleted the 50 FBX clips in `public/assets/animations` (85 MB of a 141 MB build) and all code
that only served an FBX character: the model and clip loaders, bone renaming, root-motion
stripping, by-hand textures and the per-state clip map. Their licence forbids use with AI, and
no registered body had loaded them since the GLB bodies and clip sets shipped.

This replaces the 2026-02-27 decision to use FBX for the model and animations. Characters are
GLB only now, and new motion comes from `scripts/blender/make_anims.py`. The files are still
in the git history; removing them there means rewriting it, which is a separate decision.

## 2027-01-01 - One motion: the animation clips and "Character motion: Classic" removed

The owner asked for the old things to go. The player, dummies and bots only move by our own code
(`src/game/anim/`) now. Gone are the setting, the two clip files (3.4 MB), the script that made them
(`make_anims.py`), the clip player and all that joined the two kinds of motion. Old saves with
"Classic" load and have the one motion. Everything is in the git history before this date.
