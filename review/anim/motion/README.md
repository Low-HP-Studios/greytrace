# The slot for the new motion

No clips here: the new motion is made by code in `src/game/anim` and posed by
`../human-driver.ts`. The animation lab (`pnpm dev`, then `/review/anim/`) shows it
beside today's clips; the game does not use it yet. A `manifest.json` put here takes
its place in the lab. Nothing in the game reads this folder, and the production
build leaves it out.

Motion is ours only: made by our own Blender scripts (`scripts/blender`) or by
code. No packs, no downloads, nothing measured or copied from one.

## Clips from Blender

Put the GLB and a `manifest.json` here:

```json
{
  "glb": "new_moves.glb",
  "clips": {
    "idle": { "clip": "standIdle" },
    "jog-f": { "clip": "jogForward", "speed": 5.6 },
    "jog-r": { "clip": "jogRight", "speed": 5.0 },
    "peek-r": { "clip": "peekRight" }
  },
  "eye": { "peekTravel": 0.4, "peekRollDeg": 0, "height": 1.4, "crouchHeight": 1.08 },
  "bodyYaw": {}
}
```

- The keys of `clips` are lab states (`states.ts`, or `lab.cjs states`). Any that
  are missing just say so in the lab, so one state can be judged at a time.
- Clips are in place, on the `gt_rig` bones. The first and last frame of a loop are the same.
- `speed` is the ground speed in game metres at normal playback.
- A peek is posed, not played: the start of the clip is upright, the end fully out,
  and the lean moves through it. `crouch-in-out` blends `idle` with `crouch-idle`.
- `eye` (all optional) moves the first-person camera; `bodyYaw` turns the whole
  body for a state, in radians, left positive. New diagonals should not need it.

**Mind the scale.** The body is 1.80 m in Blender and the game draws it at 1.65 m,
0.9167 of that. A clip that covers 5.6 m/s in Blender covers 5.13 in the game and
slides 8 percent. Author the stride for `game speed / 0.9167` (6.11 m/s for the
forward jog) and write the game speed in the manifest.

## Motion in code

`human-motion.ts` turns the way of travel, crouch, lean, sprint and aim into one
`HumanPose` of plain numbers (`human-pose.ts`); `human-body.ts` puts that on any
`gt_rig` body. `gait.ts` walks and runs in any direction: a planted foot moves at
exactly the ground's speed. The numbers to tune are in `gait-presets.ts` (steps) and
at the top of `human-motion.ts` (standing, crouching, peeking).

- The body hangs from its head, so the first-person body stays under the camera.
- Beyond 112 degrees from straight ahead the body runs backwards: another step, not
  a blend. Turning through that angle needs a crossfade, which is not built.
- Lean and crouch follow the springs in `ease.ts`; the driver owns them in the lab.

Results on `m-noedge` (`../new.json`), planned speeds, seen by others:

| State | Speed | Slide | today | Slide, first-person body | Steps a minute | Snap | today |
|---|---|---|---|---|---|---|---|
| sprint | 8.6 m/s | 3.1 cm | 15.5 cm | 2.9 cm | 230 | 999 deg/s | 970 |
| jog-f | 5.6 m/s | 2.4 cm | 6.9 cm | 2.2 cm | 188 | 220 deg/s | 1178 |
| jog-fr | 5.3 m/s | 2.0 cm | 19.8 cm | 1.9 cm | 188 | 226 deg/s | 1178 |
| jog-r | 5 m/s | 1.8 cm | 20.1 cm | 1.8 cm | 188 | 229 deg/s | 1422 |
| jog-br | 4.7 m/s | 1.5 cm | 53.1 cm | 1.6 cm | 230 | 0 deg/s | 1133 |
| jog-b | 4.5 m/s | 1.1 cm | 7.5 cm | 1.1 cm | 226 | 0 deg/s | 1133 |
| jog-bl | 4.7 m/s | 1.5 cm | 53.1 cm | 1.6 cm | 230 | 0 deg/s | 1133 |
| jog-l | 5 m/s | 1.2 cm | 20.1 cm | 2.2 cm | 188 | 229 deg/s | 1391 |
| jog-fl | 5.3 m/s | 1.3 cm | 19.8 cm | 2.3 cm | 188 | 222 deg/s | 1178 |
| crouch-f | 2.7 m/s | 1.4 cm | 8.6 cm | 1.4 cm | 190 | 0 deg/s | 0 |
| crouch-fr | 2.55 m/s | 1.3 cm | 17.8 cm | 2.2 cm | 189 | 0 deg/s | 0 |
| crouch-r | 2.4 m/s | 1.6 cm | 17.6 cm | 3.4 cm | 188 | 0 deg/s | 0 |
| crouch-br | 2.3 m/s | 1.1 cm | 43.9 cm | 2.4 cm | 196 | 0 deg/s | 0 |
| crouch-b | 2.2 m/s | 1.4 cm | 11.0 cm | 1.3 cm | 192 | 0 deg/s | 0 |
| crouch-bl | 2.3 m/s | 1.1 cm | 45.6 cm | 2.4 cm | 196 | 0 deg/s | 0 |
| crouch-l | 2.4 m/s | 1.1 cm | 17.2 cm | 2.9 cm | 188 | 0 deg/s | 0 |
| crouch-fl | 2.55 m/s | 1.3 cm | 17.5 cm | 2.2 cm | 189 | 0 deg/s | 0 |

Peek: head and eye 40 cm, hips 13 to 15, the bend shared over the hips, spine and
neck, 90 percent out after 216 ms, feet on the ground.

## Speeds to author for

`PLANNED_SPEEDS` in `../states.ts`, m/s:

| | forward | forward diagonal | sideways | backward diagonal | backward |
|---|---|---|---|---|---|
| Jog | 5.6 | 5.3 | 5.0 | 4.7 | 4.5 |
| Crouch | 2.7 | 2.55 | 2.4 | 2.3 | 2.2 |

Sprint 8.6. Peek: the head travels 40 cm. The diagonals and the crouch speeds other
than forward are proposals; the rest is from the plan.

## What to beat

Today's clips at today's speeds, seen by others (`lab.cjs measure`, all numbers in
`../baseline.json`):

| State | Speed | Slide | of it sideways | Slide, first-person body | Steps a minute | Snap |
|---|---|---|---|---|---|---|
| sprint | 8.59 m/s | 15.5 cm | 0.0 cm | 16.2 cm | 240 | 970 deg/s |
| jog-f | 5.62 m/s | 6.9 cm | 0.9 cm | 7.5 cm | 181 | 1178 deg/s |
| jog-fr | 5.62 m/s | 19.8 cm | 17.6 cm | 53.1 cm | 181 | 1178 deg/s |
| jog-r | 5.62 m/s | 20.1 cm | 8.5 cm | 9.9 cm | 225 | 1422 deg/s |
| jog-br | 5.62 m/s | 53.1 cm | 46.3 cm | 54.7 cm | 267 | 1133 deg/s |
| jog-b | 5.62 m/s | 7.5 cm | 0.8 cm | 8.1 cm | 267 | 1133 deg/s |
| crouch-f | 2.70 m/s | 8.6 cm | 3.2 cm | 7.8 cm | 223 | 0 deg/s |
| crouch-fr | 2.70 m/s | 17.8 cm | 14.7 cm | 44.6 cm | 223 | 0 deg/s |
| crouch-r | 2.70 m/s | 17.6 cm | 8.3 cm | 12.2 cm | 223 | 0 deg/s |
| crouch-br | 2.70 m/s | 43.9 cm | 38.2 cm | 43.9 cm | 223 | 0 deg/s |
| crouch-b | 2.70 m/s | 11.0 cm | 3.3 cm | 10.5 cm | 223 | 0 deg/s |

- Slide: how far the planted sole moves over the ground, per step.
- Snap: the largest change of the knee's bending speed between two frames while the leg is nearly straight.
- The first-person body slides more on the forward diagonals (it cannot turn away from the aim).

Peek, right: the head moves 15 cm, the hips 0, and one spine joint takes
all 18 degrees; the player's own eye moves 54 cm and tilts 14. The new one should
share the bend over the hips and the spine and reach 40 cm with the feet still.

Sprint, seen by others: the gun is carried at face height, beside the head. The new
carry should come down to the chest.

## Checking without a visible browser

```bash
node <repo>/scripts/anim/lab.cjs sheet jog-fr peek-l --base http://localhost:1420 --out shots
node <repo>/scripts/anim/lab.cjs measure --base http://localhost:1420 --out numbers.json
```

Run it from a folder that has `puppeteer-core`. All options are at the top of the script.
