# Systems

## Player Controller

### Responsibilities

- Mouse look (yaw/pitch with damping)
- WASD movement + sprint
- Jump with asymmetric gravity (Valorant-style: snappy rise, floaty peak, fast fall)
- Collision resolution (XZ plane, circle vs AABB)
- TPS camera orbit (over-the-shoulder, PUBG-style)
- ADS zoom (right-click hold, smooth interpolation)
- Action keys (`1` primary, `2` sidearm, `3` or `X` unarmed, `R` reload, `T` reset targets)
- Trigger state for firing (left-click)
- Pointer lock management (standard Chromium API)

### Inputs

- Keyboard events (WASD, Shift, Space, Escape, F, G, R)
- Mouse move/down/up (left-click fire, right-click ADS)
- Pointer lock change events

### Outputs

- `PlayerSnapshot` (position, speed, state flags)
- `PlayerControllerApi` (addRecoil, getPosition, getYaw, isADS, isSprinting, isMoving, isGrounded)
- Action/trigger/snapshot callbacks
- Camera transform updates each frame

### Camera details

- Arm length: 6 (normal) / 3 (ADS)
- Shoulder offset: 1.2 right (normal) / 0.5 right (ADS)
- LookAt point offset by shoulder so camera aims past the character
- Elevation from pitch, clamped between min/max angles

### Current limitations

- Flat-ground jump only
- No crouch, no slope handling, no step-up logic
- Electron pointer lock works natively via Chromium (no fallback needed)

## Character Model

### Responsibilities

- Load the selected body GLB (`characters.ts`) and clone it with `SkeletonUtils.clone()` for correct skinned mesh handling
- Give each clone its own materials, so fades do not leak between characters
- Scale model to `CHARACTER_TARGET_HEIGHT` (1.65m) and ground it
- Drive `AnimationMixer` with the body's own clip set
- Pick clips from the movement state, ground speed, stance and gun

### Animation pipeline

- `character-clip-set.ts` loads the body's animation GLB (`loadCharacterClipSet()`) and chooses the clips (`resolveClipSetPlan()`)
- One clip drives the legs, or the whole body; a second replaces it from `spine1` up while aiming, holding a pistol and so on
- Locomotion plays at ground speed / the clip's natural speed, so the feet match the ground; footstep sounds come from the clip's own foot plants
- Crossfades take 0.25 s by default and carry the gait phase between loops

### Current limitations

- No diagonal, start or stop clips: those states borrow the nearest loop
- No unarmed sideways or backwards jog: the rifle jog's legs carry the unarmed upper body

## Weapon System

### Responsibilities

- Equip/drop world state with pickup/drop mechanics
- Auto-fire cadence (rifle: 78ms, sniper: 700ms)
- Muzzle flash timing (rifle: 45ms, sniper: 70ms)
- Tracer timing (70ms)
- Weapon switching (rifle/sniper, 180ms transition)
- Sniper rechamber (980ms)

### Pickup / Drop

- Player spawns empty-handed, weapon floats at a world position
- Press **F** to pick up within 2.5 unit range
- Press **G** to drop — weapon placed 1.8 units forward in look direction
- `canPickup()` drives interaction prompt in HUD

### Shot processing

- Shot origin and direction from camera (`getWorldPosition` + `getWorldDirection`)
- Raycasts against target hit spheres + world geometry
- Tracer visual originates from muzzle position toward hit/miss endpoint
- Damage zones: head (up to 125 rifle / 200 sniper), body (25 rifle / 90 sniper), leg (reduced)

### Current behavior

- Two weapons: rifle (auto) and sniper (semi-auto with rechamber)
- Switch with 1/2, empty hands with 3 or X; the last key pressed wins at once
- No ammo/reload

### Future ideas

- Weapon presets (`smg`, `dmr`)
- Recoil pattern debug graph
- Spread bloom vs recoil split

## Targets

### Responsibilities

- Render destructible humanoid target dummies
- HP system (100 HP per target, 25 damage per shot = 4 shots to kill)
- Floating HP bars that billboard toward camera (green > yellow > red)
- Ray hit tests against target hit spheres (center at chest height)
- Hit flash (red body flash for 180ms)
- Destruction: disabled at 0 HP, respawn at full HP after 2 seconds
- Manual reset via `T` key (all targets back to full HP)

### Target layout

- 5 humanoid dummies spread across the map
- Each has head, torso, arms, legs geometry
- Hit sphere radius: 0.6, centered at body height

### Current limitations

- Direct target raycast (no wall occlusion checks yet)
- No score tracking / timer mode
- Static positions only (no moving targets)

## Audio

### Responsibilities

- Create/resume WebAudio context on user gesture
- Per-gun sound sets (`src/game/audio/gun-sounds.ts`, files in `public/assets/audio/weapons/<gun>/`): shot variations, tail, heat hiss, bolt/pump/cylinder, scheduled per shot and at the end of a string of shots, with small voice pools
- Footstep cadence by movement/sprint state; steps, jump, landing and slide by the ground (`surface-steps.ts`)
- Hits, bullets in walls (`hit-sounds.ts`), cases and belt links (`case-sounds.ts`)
- Synth fallbacks for reload, dry fire, kill confirm, and shots until a gun's set has loaded

### Current limitations

- Reload, dry fire and kill confirm are synthesized (no licensed recordings yet)
- Heat hiss on slow guns comes late: the end of a string is only known after the pause
- No surface-dependent footsteps
- No spatial audio positioning

## Stats Bar / Stress Mode

### Responsibilities

- Top right: Off, FPS only or Full (Graphics settings, or `P`)
- FPS and frame time of the frames really drawn; 1% low is the average of the slowest 1% of the last ten seconds' frames
- CPU: main-thread time of the r3f frame against the time between frames (`scene/runtime/frame-meter.ts`)
- GPU: timer queries around the draws, against the same time, about twice a second (`scene/runtime/gpu-frame-timer.ts`); left out where the browser has none
- Both are the game's own load, not the PC's. Not counted: the browser's own compositing and the antialiasing resolve
- Orange marks a problem only: FPS well under the cap or the display's rate (read in the menu, `scene/runtime/display-rate.ts`), visible hitches, and the side (CPU or GPU) that fills the frame meanwhile
- Spawn render stress boxes (50/100/200)

### Current limitations

- Stress mode is mostly render load, not true physics load
- No CSV/session export yet

## UI Overlay

### Layout

- 4 corner panels: info (top-left), stats bar (top-right), controls (bottom-left), settings (bottom-right)
- Center: crosshair + hit marker (playing), pause info (paused)
- Toggleable HUD visibility from pause menu
- Pause menu is pointer-events transparent (clicks pass through to canvas)

### Controls displayed

- WASD move, Mouse look, Left Click fire, Right Click ADS, Shift sprint, Space jump
- F pickup, G drop, R reset targets, Esc pause, P steps the stats bar (off, FPS only, full)
