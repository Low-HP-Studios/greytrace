# The slot for the new motion

Empty on purpose: no new motion is authored yet. What is put here shows up in the
animation lab (`pnpm dev`, then `/review/anim/`) beside today's clips. Nothing in
the game reads this folder, and the production build leaves it out.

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

Implement `MotionDriver` (`../motion.ts`) with `covers()`, and return it from
`createNewMotion` in `../new-motion.ts`, alone or around `ClipMotion`. The driver
gets what the game knows (keys, speed, eased crouch and lean, pitch) and poses the
bones; the lab does the gun, the hands and the camera after it, as the game does.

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
