# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Commands

```bash
pnpm install          # install dependencies
pnpm dev              # start Vite web dev server
pnpm build            # TypeScript check + Vite web build
pnpm typecheck        # tsc --noEmit (no tests exist)
pnpm lint             # eslint .
pnpm preview          # preview the Vite web build
```

Package manager is `pnpm`. There are no automated tests.

## Architecture

Greytrace is becoming a web-based aim and movement trainer (mouse and keyboard, first and third person) built with React + Three.js (via `@react-three/fiber`). Players pick a loadout (one primary, one sidearm) from 13 original guns and spawn with unlimited reserve ammo; there is no inventory, loot, or gamepad support.

### Screen flow (`src/App.tsx`)

`App.tsx` shows `LoadingScreen` (the LOW HP STUDIOS page with a real loading percentage from `game/load-progress.ts`, which counts the requests `AssetLoader` starts) and mounts `GameRoot` behind it straight away. `GameRoot` drives an `ExperiencePhase` (`menu -> playing`; `bootReveal`, `entering` and `returning` are no longer used) and renders `ExperienceMenuOverlay` during `menu`. The menu has its own static backdrop; under it the r3f canvas is hidden and renders no frames (`SceneCanvas` sets `frameloop="never"` while the phase is `menu`), and entering a range fades the scene in.

### Game layer (`src/game/`)

- **`GameRoot.tsx`** — Top-level game component. Owns React state for settings, experience phase, pause/settings modal, HUD overlays (crosshair, hit markers, damage numbers, `TrainerHud`), and perf metrics. Very large; slated to be split.
- **`scene/SceneCanvas.tsx`** — The r3f `<Canvas>`: lighting, fog, presentation transitions, map environment, targets, and the `GameplayRuntime`.
- **`scene/GameplayRuntime.tsx`** — Per-frame gameplay orchestration: wires `usePlayerController` and `WeaponSystem`, character animation/locomotion state, first-person body placement, weapon meshes, tracers, bullet raycasts, impact marks, jump pads. Very large; slated to be split.
- **`PlayerController.ts`** — `usePlayerController` hook: pointer lock, WASD, sprint/walk, crouch, slide, jump, lean, mouse look, ADS, first/third-person toggle, and collision. Returns a `PlayerControllerApi` read each frame by `GameplayRuntime`.
- **`movement.ts`** — Pure movement math (ground/air acceleration, sprint momentum, slide eligibility).
- **`Weapon.ts`** — `WeaponSystem` class: primary and sidearm slots, fire modes (auto, semi, burst, bolt), spray patterns with recovery, movement inaccuracy, pellets, reload, switch timing. The camera side of recoil is `weapons/recoil-spring.ts` (used by `PlayerController`): each kick eases into the aim through a critically damped spring, plus a small view punch, and the aim eases back after the spray; frame-rate independent.
- **`weapons/catalog.ts`** — Every gun as data: damage steps by range and zone, spread, spray pattern, recovery, ADS zoom. `WeaponKind` (`rifle`/`sniper`) is now only a handling class (sniper scope overlay, sniper ADS camera, audio).
- **`weapons/gun-rig.ts`**, **`scene/WeaponModels.ts`** — Per-gun GLB models (`public/assets/weapons/weapons.json`): `useLoadoutGuns` loads the primary and sidearm with their optic and builds each rig once (grip origin, barrel +Z, sockets for muzzle/eject/optic, eye point for ADS). Also used by the dev review page (`review/`).
- **`Targets.tsx`** — Shootable character targets with HP, hit flash, death/respawn, plus helpers (`createDefaultTargets`, `raycastVisibleTargets`).
- **`hitboxes.ts`** — `HitboxRig`: pose-following hitboxes for any skinned humanoid (head ellipsoids, sliced limb capsules and bone-space boxes fitted to the mesh once, moved from the bone matrices, analytic ray tests; zones head/body/leg as in `catalog.ts`). The crosshair (camera ray) decides the hit; the muzzle ray only checks world occlusion; range is measured from the muzzle. Dev-only `?hitboxes` draws them and adds `window.__hitboxDebug` (`scene/HitboxDebug.tsx`, `scene/hitbox-debug.ts`; `coverage()` compares the hitboxes with the drawn mesh from many views, `scene/hitbox-coverage.ts`).
- **`Audio.ts`**, **`audio/gun-sounds.ts`** — `AudioManager` (Web Audio API) with voice pooling; each gun plays its own sound set from `public/assets/audio/weapons/<gun>/`; synthesizes fallbacks when files are missing (reload, dry fire, kill confirm).
- **`weapons/gun-parts.ts`** — Animates the held gun's moving parts (trigger, bolt/slide, pump, cylinder, hammer, mag) from the weapon state.
- **`weapons/reload-choreography.ts`** — Per-gun reload styles (magazine rifle, pistol, bolt action, shotgun, revolver, heavy): timelines for the gun pose, the left-hand target and part states, and the reload sound cues (`AudioManager.playReloadCue`); empty vs tactical reloads come from `WeaponSystem`.
- **`weapons/stances.ts`**, **`scene/runtime/weapon-stance.ts`**, **`scene/runtime/arm-ik.ts`** — Per-gun stance class (rifle, long rifle, heavy, shotgun, pistol) and placement (the strong hand stays in the clips' grip; the first-person hip and sprint carries), and the two-bone arm IK that puts both hands on the held gun in first and third person after the animation plays.
- **`scene/runtime/fp-body.ts`** — True first-person body: the body stays solid in first person, the head is collapsed in the colour pass only (its shadow stays), and the body is placed under the camera each frame (head joint behind the eye, sideways roll about the feet for peeks, pushed back to keep the chest and collar clear when looking down). `?fpdebug` puts placement numbers and a near-plane probe on `window.__fpBody`.
- **`scene/practice-maps.ts`** — Map registry. `range` (procedural target range with the playground); `bots`, `drones` and `course` are the same map spawning in that playground area (menu modes in `menu/menu-modes.ts`). The movement course and the movement test area behind the spawn are internal testing content (`internal.ts`: dev server or `?internal`); without it they are not built at all and `course` starts at the range spawn.
- **`scene/playground/`** — The playground on the range map: `layout.ts` (all data: `PLAYGROUND_AREAS` with spawns and hotkeys, the movement course with gates, gaps and fail zones, bot arena, drone field, signs, and the sections: `PLAYGROUND_SECTIONS` areas and light strips, `ACTIVATOR_PLATES` on pedestal blocking volumes), `PlaygroundBots.tsx` + `bot-brain.ts` (moving bots on the target path, animation LOD), `PlaygroundDrones.tsx` + `drone-flight.ts` (instanced procedural drones with body-shaped hitboxes), `PlaygroundStatic.tsx` (floor markings and signs, merged), `PlaygroundActivators.tsx` + `sections.ts` (shootable plates that switch the target lanes, bot arena and drone field on/off, bot speed/difficulty plates; a hit reaches a mesh through `userData.onBulletHit`, `runtime/ballistics.ts`), `PlaygroundController.tsx` (spawn section on at play start, leaving an area turns it off; hotkeys H/3-5/N, B opens the gun picker `hud/GunPicker.tsx`; with internal content 6/G and the course timer, best time in `greytrace.course.v1`), `playground-store.ts` (HUD store for `hud/PlaygroundHud.tsx`, section states, gun picker open). An off section's targets are not updated, drawn or hit. Map boxes and ramps are drawn merged by `scene/greybox-geometry.ts`.
- **`scene/MapEnvironment.tsx`** — Renders the active map environment: the golden-hour `DaySky` (procedural clouds and sun disc), and on the range the beach from `scene/beach/`: `Sea.tsx` (endless water plane following the camera, analytic seabed depth for shallows, foam and opacity), `BeachTerrain.tsx` + `terrain-geometry.ts` (shore, dunes and islets around the 160 m range square), `PalmTrees.tsx` and `BeachProps.tsx` (instanced, near/far LOD, kept out of the shooting lanes), `beach-materials.ts` (Poly Haven sand, concrete and wood textures on the range floor and greybox; walls concrete, cover wood, via the `surface` attribute from `greybox-geometry.ts`), `beach-layout.ts` (shore profile, islets, `BEACH_PLAYER_BOUNDS` and the shore ramps that let the player wade into the shallows but not the deep water, `footstepSurfaceAt` for sand/water footsteps in `audio/surface-steps.ts`). Quality follows the graphics settings through `getEnvironmentQuality` in `settings/graphics-presets.ts` (Low: 512 textures, simple water, half the palms and rocks). Lighting colours are in `day-environment.ts`.
- **`scene/SunLight.tsx`**, **`scene/runtime/sun-shadow.ts`**, **`scene/BlobShadows.tsx`**, **`scene/runtime/shadow-casters.ts`** — The sun and its shadows: a texel-snapped shadow box that follows the camera (High: 2048 map over 80 m, all objects; Low: 1024 over 64 m, characters cast and the floor receives), and instanced blob shadows under characters when shadows are off or outside the box. Targets and bots in the target visual registry are picked up automatically; other characters call `registerShadowCaster`. `SUN_DIRECTION` is a low golden-hour sun (about 14 degrees up, front right of the down-range view); the sky's sun disc uses the same vector. Inside the shadow box a small contact blob stays under the feet (stronger on the Medium/Low profile) because the shadow map loses thin lower legs.
- **`scene/CharacterModel.ts`**, **`characters.ts`** — Character loading/animation. Only the Trooper placeholder remains until the custom model ships.
- **`settings/`** — Settings defaults, persistence (`localStorage`), and menu constants. **`SettingsPanels.tsx`** holds shared settings UI components. `graphics-presets.ts` holds the Low/Medium/High graphics presets (render scale, max pixel ratio, antialiasing, shadows, FPS cap).
- **`hud/`** — `TrainerHud` (ammo/reload) and `MinimalStatsBar` (FPS/CPU/GPU, fed by `perf-metrics-store.ts` so perf samples never re-render `GameRoot`).
- **Performance** — `scene/runtime/FrameRateControl.tsx` (FPS cap pacer, dynamic resolution from `dynamic-resolution.ts`), `skeleton-share.ts` (one skeleton per character), `target-anim-lod.ts` (far/off-screen targets animate at a lower rate). `?perfprobe` puts per-frame JS timings on `window.__probe` (works in the production build).
- **`ExperienceMenuOverlay.tsx`**, **`LoadoutPanel.tsx`**, **`menu/`** — Main menu: top tabs (Play, Loadout, Career placeholder). The Play screen has the mode selector (`menu/menu-modes.ts`: add a mode by appending an entry; a `mapId` makes it playable; `internal: true` lists it only on the dev server or with `?internal`) and the primary and sidearm previews. Gun pictures are drawn once per gun into a throwaway offscreen renderer and cached as images (`menu/gun-thumbnails.ts`, `menu/GunPreview.tsx`). Loadout gun cards with stat bars (`menu/weapon-stats.ts`). Fullscreen prompt and top-bar toggle in `menu/fullscreen.ts` and `menu/FullscreenPrompt.tsx` ("Don't ask again" in `greytrace.fullscreen-prompt.v1`). `menu/menu.css` styles the menu and the settings/pause modal in `GameRoot` (graphite with one accent, self-hosted OFL fonts via Fontsource, no backdrop blur).
- **`types.ts`** — Shared types and defaults (`GameSettings`, `ControlBindings`, `PlayerSnapshot`, `TargetState`, `WorldBounds`, ...).

### Key patterns

- State that drives the DOM HUD lives in `GameRoot`; the r3f scene reports upward via callbacks.
- `PlayerController`, `GameplayRuntime`, and `Weapon` run in the r3f `useFrame` loop — avoid allocations inside `useFrame`, and never set React state every frame (write to refs, CSS variables or a small store instead). `Scene` is memoized; keep its props stable.
- Collision is custom (AABB, walkable surfaces, blocking volumes) — no physics engine.
- Assets live in `public/assets/`. Record any third-party asset's source and license in `public/assets/ATTRIBUTION.md`; do not add assets without a known license.
- Do not copy other games' maps, characters, weapon models, sounds, or HUDs. Sensitivity conversion values from other games are fine.
- Vite dev server runs on port `1420`. Web build only; desktop packaging was retired on 2026-09-27.
