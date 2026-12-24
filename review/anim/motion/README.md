# The slot for the new motion

No clips here: the new motion is made by code in `src/game/anim` and posed by
`../human-driver.ts`. The animation lab (`pnpm dev`, then `/review/anim/`) shows it
beside the clips, and the player uses it with "Character motion: New". A `manifest.json` put here takes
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

How it works and how to drive it is in `src/game/anim/README.md`. The numbers to tune are in
`gait-presets.ts` (steps), `stances.ts`, `upper-body.ts`, `air.ts` and `slide.ts`.

- The body hangs from its head, so the first-person body stays under the camera.
- Beyond 112 degrees from straight ahead the body runs backwards: another step, not
  a blend. It goes back to running forwards at 106.
- `pose-blend.ts` carries the body over between motions (start, stop, reverse, forwards
  to backwards): what it is off from the new motion fades out, and a foot on the ground
  stays there until it steps. A stop is two small steps.
- With a pistol the chest is square to the aim, because the barrel follows the chest,
  and more upright, which keeps the left arm out of the player's view.
- Crouch, lean, sprint and aim are eased by `stance-easing.ts`, from the keys.

Results on `m-noedge` (`../new.json`), seen by others ("today": the clips before this motion,
at the speeds the game had then):

| State | Speed | Slide | today | Slide, first-person body | Steps a minute | Snap | today |
|---|---|---|---|---|---|---|---|
| sprint | 8.6 m/s | 3.5 cm | 15.5 cm | 3.8 cm | 230 | 0 deg/s | 969 |
| jog-f | 5.6 m/s | 3.2 cm | 6.9 cm | 4.5 cm | 188 | 0 deg/s | 1178 |
| jog-fr | 5.3 m/s | 3.5 cm | 19.8 cm | 4.9 cm | 188 | 0 deg/s | 1178 |
| jog-r | 5 m/s | 2.4 cm | 20.1 cm | 5.4 cm | 188 | 0 deg/s | 1421 |
| jog-br | 4.7 m/s | 2.9 cm | 53.1 cm | 2.9 cm | 230 | 0 deg/s | 1133 |
| jog-b | 4.5 m/s | 2.9 cm | 7.5 cm | 2.9 cm | 226 | 0 deg/s | 1133 |
| jog-bl | 4.7 m/s | 2.8 cm | 53.1 cm | 2.9 cm | 230 | 0 deg/s | 1133 |
| jog-l | 5 m/s | 3.9 cm | 20.1 cm | 4.4 cm | 188 | 0 deg/s | 1391 |
| jog-fl | 5.3 m/s | 3.9 cm | 19.8 cm | 4.7 cm | 188 | 0 deg/s | 1178 |
| crouch-f | 2.7 m/s | 2.3 cm | 8.6 cm | 2.3 cm | 214 | 0 deg/s | 0 |
| crouch-fr | 2.55 m/s | 1.8 cm | 17.8 cm | 2.6 cm | 223 | 0 deg/s | 0 |
| crouch-r | 2.4 m/s | 2.0 cm | 17.6 cm | 3.6 cm | 236 | 0 deg/s | 0 |
| crouch-br | 2.3 m/s | 1.2 cm | 43.9 cm | 2.4 cm | 220 | 0 deg/s | 0 |
| crouch-b | 2.2 m/s | 1.2 cm | 11.0 cm | 1.2 cm | 220 | 0 deg/s | 0 |
| crouch-bl | 2.3 m/s | 1.2 cm | 45.6 cm | 2.5 cm | 220 | 0 deg/s | 0 |
| crouch-l | 2.4 m/s | 2.0 cm | 17.2 cm | 3.7 cm | 236 | 0 deg/s | 0 |
| crouch-fl | 2.55 m/s | 1.8 cm | 17.5 cm | 2.5 cm | 223 | 0 deg/s | 0 |

How smooth and how placed, against today's clips:

| State | Ankle kink | today | Knee kink | today | Knee at landing | today | Twist | today | Head height | today |
|---|---|---|---|---|---|---|---|---|---|---|
| idle | 0.00 cm | 0.00 cm | 0.0 deg | 0.0 deg | - | - | 1 deg | 18 deg | 145.1 cm | 147.1 cm |
| sprint | 1.21 cm | 1.83 cm | 9.8 deg | 9.8 deg | 26/28 | 20/18 | 35 deg | 23 deg | 138.6 cm | 141.3 cm |
| jog-f | 0.68 cm | 1.26 cm | 6.1 deg | 9.8 deg | 28/29 | 24/24 | 31 deg | 30 deg | 140.1 cm | 141.8 cm |
| jog-fr | 0.68 cm | 1.26 cm | 6.4 deg | 9.8 deg | 29/39 | 24/24 | 19 deg | 21 deg | 139.5 cm | 141.5 cm |
| jog-r | 0.73 cm | 1.76 cm | 6.5 deg | 11.9 deg | 29/44 | 20/10 | 39 deg | 22 deg | 139.5 cm | 140.0 cm |
| jog-br | 1.34 cm | 1.53 cm | 7.7 deg | 9.4 deg | 39/46 | 45/45 | 44 deg | 27 deg | 138.2 cm | 140.7 cm |
| jog-b | 1.21 cm | 1.53 cm | 5.6 deg | 9.4 deg | 42/42 | 45/45 | 25 deg | 27 deg | 139.4 cm | 140.7 cm |
| jog-bl | 1.34 cm | 1.53 cm | 7.4 deg | 9.4 deg | 48/38 | 45/45 | 14 deg | 27 deg | 138.4 cm | 140.7 cm |
| jog-l | 0.71 cm | 1.75 cm | 5.0 deg | 11.6 deg | 50/29 | 12/20 | 48 deg | 57 deg | 138.4 cm | 140.1 cm |
| jog-fl | 0.71 cm | 1.26 cm | 4.5 deg | 9.8 deg | 39/29 | 24/24 | 49 deg | 60 deg | 139.2 cm | 141.9 cm |
| crouch-idle | 0.00 cm | 0.00 cm | 0.0 deg | 0.0 deg | - | - | 2 deg | 12 deg | 115.2 cm | 112.7 cm |
| crouch-f | 1.11 cm | 1.05 cm | 3.7 deg | 2.0 deg | 67/67 | 82/80 | 31 deg | 20 deg | 116.5 cm | 117.2 cm |
| crouch-fr | 1.14 cm | 1.05 cm | 3.1 deg | 2.0 deg | 82/82 | 82/80 | 16 deg | 15 deg | 116.5 cm | 116.8 cm |
| crouch-r | 1.20 cm | 1.38 cm | 2.8 deg | 2.5 deg | 92/90 | 79/83 | 36 deg | 22 deg | 116.5 cm | 117.6 cm |
| crouch-br | 1.41 cm | 1.13 cm | 3.0 deg | 2.5 deg | 92/100 | 101/102 | 48 deg | 17 deg | 116.5 cm | 117.2 cm |
| crouch-b | 1.41 cm | 1.13 cm | 2.7 deg | 2.5 deg | 97/98 | 101/102 | 30 deg | 17 deg | 116.5 cm | 117.2 cm |
| crouch-bl | 1.42 cm | 1.13 cm | 3.0 deg | 2.5 deg | 99/93 | 101/102 | 16 deg | 17 deg | 116.5 cm | 117.2 cm |
| crouch-l | 1.22 cm | 1.19 cm | 2.5 deg | 2.3 deg | 91/90 | 84/78 | 47 deg | 46 deg | 116.5 cm | 117.6 cm |
| crouch-fl | 1.14 cm | 1.05 cm | 2.9 deg | 2.0 deg | 83/82 | 82/80 | 49 deg | 38 deg | 116.5 cm | 117.4 cm |

- Kink: how far one point (120 a second) of the ankle's height, or of the knee's
  bend, is off the straight line between its neighbours, times two. A pop is one large
  kink. Keep the ankle under 1.5 cm.
- Knee at landing: left/right. Twist: the largest turn between hips and chest.
- Head height: the mean; a crouch walk stays within 3 cm of the crouch.
- `gun` in the JSON is the barrel's yaw and pitch off the aim, seen by others.

Starting, stopping and turning (keys pressed at 0.4 or 1 s, the game's own acceleration):

| Scene | Slide | today | Ankle kink | today | Knee kink | today |
|---|---|---|---|---|---|---|
| go-f | 2.3 cm | 16.1 cm | 0.80 cm | 2.06 cm | 5.5 deg | 13.0 deg |
| go-r | 1.9 cm | 24.1 cm | 0.82 cm | 3.06 cm | 5.4 deg | 13.4 deg |
| go-l | 2.1 cm | 20.8 cm | 0.79 cm | 3.80 cm | 5.4 deg | 11.0 deg |
| go-b | 1.8 cm | 10.4 cm | 1.13 cm | 1.02 cm | 5.9 deg | 6.3 deg |
| crouch-go-r | 0.9 cm | 19.1 cm | 1.00 cm | 1.50 cm | 2.6 deg | 2.3 deg |
| turn-l-r | 5.5 cm | 26.7 cm | 0.75 cm | 10.25 cm | 6.0 deg | 20.0 deg |
| tap-l-r | 3.9 cm | 44.2 cm | 1.39 cm | 11.44 cm | 5.4 deg | 33.3 deg |
| turn-f-r | 3.3 cm | 14.9 cm | 1.30 cm | 1.64 cm | 6.3 deg | 11.2 deg |
| turn-f-b | 3.9 cm | 8.5 cm | 1.15 cm | 8.50 cm | 7.5 deg | 21.7 deg |
| turn-r-br | 3.1 cm | 30.3 cm | 1.00 cm | 1.65 cm | 6.8 deg | 11.2 deg |
| turn-bl-l | 3.2 cm | 34.4 cm | 1.21 cm | 1.60 cm | 7.0 deg | 10.2 deg |

The view (`view` in the JSON), on the first-person body. These scenes have one key to time:
`walk-jog@0.35` presses it at 0.35 s.

| Scene | What happens | Lowest eye | Eye step | Gun step | Slide | Knee kink |
|---|---|---|---|---|---|---|
| slide-cut | let go of crouch in a fast slide, still running | 72 cm | 5.7 cm | 0.7 cm | 3.1 cm | 8.7 deg |
| slide-cut-stop | the same, all keys up | 72 cm | 5.7 cm | 1.1 cm | 2.1 cm | 8.7 deg |
| slide-cut-back | the same, then backwards | 72 cm | 5.7 cm | 1.1 cm | 3.3 cm | 8.7 deg |
| slide-jump-crouch | jump out of a slide, crouch held | 72 cm | 5.7 cm | 1.2 cm | 2.1 cm | 8.7 deg |
| walk-jog | let go of walk | 130 cm | 0.9 cm | 0.2 cm | 2.5 cm | 5.5 deg |
| walk-jog-r | the same, sideways | 129 cm | 1.8 cm | 0.3 cm | 3.0 cm | 5.2 deg |
| walk-sprint | from a walk into a sprint | 128 cm | 0.9 cm | 0.9 cm | 2.3 cm | 8.2 deg |
| jump-track-r | strafe jump right, the view turning left | 126 cm | 1.9 cm | 1.4 cm | 4.8 cm | 5.0 deg |
| jump-track-l | its mirror | 127 cm | 1.9 cm | 1.5 cm | 3.9 cm | 5.5 deg |
| jump-round | jump and turn right round | 128 cm | 1.9 cm | 0.9 cm | 4.7 cm | 6.4 deg |
| tap-l-r | left and right, tapped | 130 cm | 0.9 cm | 1.9 cm | 3.8 cm | 5.4 deg |
| turn-l-r | left, then right | 128 cm | 1.0 cm | 1.5 cm | 7.2 cm | 5.5 deg |

- Eye step: the most the eye goes up or down in one 60 Hz frame; gun step: the same for the gun in
  the aim frame. Sliding in is the largest eye step there is, about 6 cm; coming up is under it.
- To compare the lowest eye with: 130 cm jogging, 106 crouched, 71 down in a slide (64 with a peek).
  `slide-jump-crouch` starts in a slide, hence its 72: after landing the eye stays over 99.

Keys at random (`lab.cjs smooth random-stand random-crouch random-mixed random-all --seeds 1-20`,
60 Hz, seen by others, 400 s each). A thrown foot is one whose way over the ground changes by
more than 15 cm from one frame to the next; a sprint alone reaches 11.

| Keys | Thrown feet | Worst |
|---|---|---|
| standing | 0 | 13.4 cm |
| crouched | 1 | 16.2 cm |
| crouch and peek mixed in | 0 | 13.1 cm |
| everything: jumps, slides, aim, flicks | 18 | 26.6 cm |

Most of the last row is a foot that moved with a slide of 10 m/s and stands still in the next
frame. Today's clips throw 255, 118 and 211 feet in the first 200 s of the first three.

Walking, aiming, turning, in the air and sliding (measured with the movement before
`MovementSim`, whose jumps and slides were a little different):

| Scene | Slide | Ankle kink | Knee kink | Foot jump |
|---|---|---|---|---|
| walk-f | 0.9 cm | 0.45 cm | 3.3 deg | 1.6 cm |
| walk-r | 0.8 cm | 0.48 cm | 3.4 deg | 1.6 cm |
| walk-b | 0.7 cm | 0.55 cm | 2.3 deg | 2.7 cm |
| go-walk | 1.4 cm | 0.80 cm | 5.0 deg | 3.7 cm |
| aim-f | 4.4 cm | 0.58 cm | 3.7 deg | 2.3 cm |
| aim-r | 4.8 cm | 0.59 cm | 4.1 deg | 2.5 cm |
| aim-b | 2.0 cm | 0.96 cm | 3.3 deg | 2.9 cm |
| aim-sprint | 3.6 cm | 1.27 cm | 9.8 deg | 11.5 cm |
| turn-90-l | 2.4 cm | 0.35 cm | 2.2 deg | 4.1 cm |
| turn-slow | 1.3 cm | 0.27 cm | 1.6 deg | 1.4 cm |
| turn-fast | 5.1 cm | 0.46 cm | 2.3 deg | 4.2 cm |
| turn-180 | 11.9 cm | 0.67 cm | 3.7 deg | 9.8 cm |
| turn-crouch | 2.5 cm | 0.46 cm | 1.1 deg | 4.0 cm |
| turn-jog | 3.6 cm | 0.60 cm | 5.4 deg | 5.9 cm |
| jump | 0.4 cm | 0.92 cm | 8.9 deg | 2.2 cm |
| jump-jog | 3.6 cm | 1.05 cm | 6.9 deg | 7.8 cm |
| jump-sprint | 3.3 cm | 1.61 cm | 8.6 deg | 13.9 cm |
| jump-b | 2.2 cm | 1.18 cm | 8.2 deg | 7.6 cm |
| drop-1 | 3.6 cm | 0.66 cm | 6.7 deg | 7.8 cm |
| drop-3 | 3.5 cm | 0.68 cm | 7.5 deg | 7.6 cm |
| drop-3-still | 1.3 cm | 0.48 cm | 7.6 deg | 7.3 cm |
| slide-crouch | 4.3 cm | 1.27 cm | 9.8 deg | 14.1 cm |
| slide-jog | 2.4 cm | 1.52 cm | 9.8 deg | 14.1 cm |
| slide-jump | 2.1 cm | 1.27 cm | 9.8 deg | 14.8 cm |

- `turn-180` is half a turn in 0.16 s: one foot is dragged round, nobody steps that fast.
- Landing: the hips stand at 86 cm and give to 70 after a jump on the spot and to 64 after a
  fall of 3 m while moving on; to 77 and 73 for the first-person body. Lowest after about 0.1 s.

Peek: head and eye 40 cm, hips 13 to 16, the bend shared over the hips, spine and
neck, 90 percent out after 216 ms, feet on the ground.

## Speeds to author for

`SPEEDS` in `../states.ts`, m/s:

| | forward | forward diagonal | sideways | backward diagonal | backward |
|---|---|---|---|---|---|
| Jog | 5.6 | 5.3 | 5.0 | 4.7 | 4.5 |
| Crouch | 2.7 | 2.55 | 2.4 | 2.3 | 2.2 |

Sprint 8.6. Peek: the head travels 40 cm. Scenes (`../player.ts`) are moved by the
game's own `MovementSim` from the keys of the scene.

## What to beat

The clips as they were before this motion, at the speeds the game had then, seen by others
(all numbers in `../baseline.json`):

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
