# Body motion by code

`HumanMotion` turns one request of plain numbers into one pose of the whole body and
writes it to the bones: standing and turning on the spot, walking, running, sprinting and
crouch walking in every direction, peeking, aiming, jumping, landing and sliding.

Three callers use it: the player and the bots, with the setting "Character motion: New"
(`scene/runtime/player-motion.ts`, `scene/runtime/target-motion.ts`), and the animation lab
(`/review/anim/`, driver `review/anim/human-driver.ts`). This note is for any caller.

## Bots and range dummies

Each bot has a `BotMotion` and each dummy a `DummyMotion` of its own. A dummy has empty
hands, so it does not use `HumanMotion` but `RelaxedStand`: weight from leg to leg, breath,
and the arms as the first frame of its idle clip holds them.

- **The pose is put on just before it is drawn,** not in the frame loop. A shot is tested
  against the bones' world matrices, and those have to be the ones the player saw last.
  `step` only leaves the request in `lod.pose`; the model's `updateMatrixWorld` takes it
  (`target-anim-lod.ts`), and `lod.posed` then puts the gun in the hand. Nothing in the
  frame loop may update a matrix of such a body (`userData.posedWhenDrawn`).
- **Rate** (`stepMotionLod`): every frame when the body fills more than 12 % of the screen's
  height (about 16 m without a zoom), at most every second frame and 60 a second down to 5 %,
  every third and 30 below, 10 off the screen, half of that for the dummies. In between the
  whole body glides with its root, so far feet slide a little within those frames.
- The velocity is the way since the last pose over its time, so a foot is back in its place
  on the ground with every pose, at any rate.
- The fall is still the death clip. The pose the hit found goes over into it in 0.16 s.
- `drawnNext` of `HumanBody` saves working out every matrix twice.

## The player

`PlayerMotion` owns the player's `HumanMotion`. `PlayerController` fills its `frame`, steps
it and puts the camera on its eye (`placeEye`, `roll`). `GameplayRuntime` leaves clips,
head and torso turns out while `posing` is true and plays the steps `takeFootstep` reports.

- During play the motion has the body, with a gun and with empty hands. The clips have it only
  outside play and in the menu. Body and eye go over in 0.2 s, both ways, and what is left of the clips' legs in that time is
  kept over the ground (`keepFeetUp`, `foot-floor.ts`), low in a slide too. A foot that one of
  the two poses has in the ground of its own (a clip, or the motion looking down) stays there
  by that pose's share, or the knee would kick in one frame.
- Empty hands: `empty` goes 0 to 1 in 0.12 s half time, and the wrists go from the gun to their
  new place by `Parkour.keepHands`, at most about 10 cm a frame, in the middle of any move too.
  Over a block the free arms are the base and the hand plans of `parkour.ts` lie over them.
- A punch: `stepPunch` before the pose (one frame ahead, because the rules step after the body), `finishPunch`
  first in the frame. The flying one swaps the legs under him; while it has them `stepFeet` does not raise them.
- The gun points where it shoots in every run: its sway is a push up, down, to and fro
  (`gunStep`), never a turn. It leaves the aim only for a wall in front of the muzzle, a reload,
  an inspect and a switch; a shot brings it down from a wall in about 0.07 s.
- Out of a slide over a block the tilt goes in 0.2 s, but the dip in 0.05 s (`slideDip`): any
  longer and the eye goes through the top edge of the cover.
- A peek only goes as far as the eye has room (`scene/runtime/peek-room.ts`): 14 cm stay
  free to every wall, in every frame, and more when the picture is so wide that its near corners
  reach further (`eyeRoomFor`; behind the shoulder they do sooner). The eased lean itself is held there, so eye, head and
  gun agree. The player's way over the next 0.2 s is worked out from his speed, the keys and
  the turn of the mouse, round the boxes he runs into, and the peek comes in on that way
  (`leftSoon`, and in even steps `leftNow`). So it is in at a corner, and at a cover's top the
  eye sinks to when he ducks or comes down (`nextEyeHeight`). Close over a cover's top a box
  counts as smaller bit by bit: the eye bobs, and one hard edge there would switch the peek.
- Out to the right in first person the left shoulder comes round to a long gun, further for
  a reload (`scene/runtime/peek-shoulders.ts`). Otherwise the gun has to come back past the
  eye to stay in that hand. The picture is drawn without that shoulder (`armFade` in
  `fp-body.ts`, as down the sights): it would stand in the left of the view. Down the sights
  the gun cannot come back at all, so that shoulder tips after the hand (`tipShoulderToReach`).
- The keys are eased in every frame (`stepKeys`), also while the clips have the body, and the
  eye's peek, tilt and crouch come from there both ways. A peek held over a block or let go
  on landing goes on as anywhere else.
- V moves the camera and nothing else at once. Body and gun hang from the eye (`ownEye` in
  `player-motion.ts`), never from the camera, which is still on its way. The body goes under the
  eye with the same share as the picture changes (`bodyUnderEye`), and what the motion does
  differently for his own eyes comes in over 0.07 s half time (`ownView`).
- The two views hold the gun in different places. `ViewChange` (`scene/runtime/view-change.ts`)
  takes it from one to the other in 0.24 s or more, seen from the player, and lets the elbows
  follow only as fast as an arm turns. With the sight up it stands exactly where the sight needs
  it. The arms are solved after it, so hands on the gun stay on it and a hand on an edge on that.
- The camera comes into the head through the neck. What it has not passed yet sinks out of the
  picture (`arrive` in `fp-body.ts`); gun and hands are ahead of the eye and stay whole.
- With the setting on Classic nothing of this runs. Only the arms of `free-arms.ts` lie over the
  clips that hold a rifle which is not there (`scene/runtime/classic-arms.ts`).

## Setting up

```ts
const body = new HumanBody(model, createWeaponHandAttach(definition.weaponAttach), fingers);
const motion = new HumanMotion(body);
const easing = new StanceEasing();
```

- `model` is a `gt_rig` body, scaled to the game's height, with its feet at y 0 of its
  parent and no rotation of its own. The parent (the player group) carries place and yaw.
- `fingers` is bone name to local rotation, how the hand closes. The lab takes it from the
  first frame of our own `rifleIdle`. There is no runtime finger fitting.
- One `HumanMotion` per character. Nothing is shared between two of them.

## Inputs, every frame

`HumanMotionInput` is one reused object. The aim frame looks along the aim's yaw, on the ground.

| Field | Unit | Meaning |
|---|---|---|
| `velocityRight`, `velocityForward` | m/s, aim frame | How the player really moves over the ground, not the keys |
| `verticalSpeed` | m/s, + up | As the controller has it; the last value in the air sets how deep the knees bend |
| `grounded` | | Under 0.05 s off the ground is a step down, unless `verticalSpeed` is over 2 |
| `sliding` | | True only while the game's slide moves the player |
| `grade` | rise per metre | Optional, for a slide: how the ground rises along the way, downhill less than 0 |
| `crouch` | 0..1, eased | 1 crouched, and 1 during a slide |
| `lean` | -1..1, eased | -1 left, 1 right |
| `sprint` | 0..1, eased | The sprint's steps; the gun stays at the shoulder and on the aim, a little lower |
| `aim` | 0..1, eased | Down the sights |
| `aimPitch` | radians, + up | |
| `aimYaw` | radians in the world, + left | Any range; it may wrap |
| `firstPerson` | 0..1, eased | The player's own body: less bounce, a smaller landing dip, and the slide as his own eyes need it; without it a slide has the long leg, and with empty hands he lies back |
| `pistol` | 0..1, eased | 1 a gun held in the pistol stance, between the two while the guns change |
| `run` | object or null | A run with a gun off the aim (`run-carry.ts`): more turn and reach in the shoulders; null is a run with the gun held still. Only the player passes it |
| `punch` | object or null | A punch, or fists held up for one (`PunchMotion.cue`); null when there is none. Read `bow` after `update`: the head is that much lower from outside. Only the player passes it |
| `empty` | 0..1, eased | 1 nothing in the hands: square stance, free arms, and `sprint` is the run flat out (`DASH`) |

**Easing.** Feed the four eased values from `StanceEasing`: `step(keys, dt)` with targets
(crouch, sprint and aim 0 or 1, lean -1, 0 or 1), then read `crouch`, `lean`, `sprint` and
`aim`. Do not pass the camera's damped values: they start at full speed, which jerks the
head. `sprint` is 0 while crouched, sliding or aiming. A value that jumps by more than 0.4
in one frame is blended over, but that is a net, not a way to work. `lean` has no such net:
the body keeps to it in every frame, also while one motion goes over to another.

**From `AnimationInput`** (phase 2 blueprint): the velocities, `verticalSpeed`, `grounded`,
`aimYaw`, `aimPitch` and `slide.active` fit as they are (`slide.active` only without the
`recover` phase). The eased ones come from `StanceEasing`.

## Frames of reference

- The pose is in the body frame: +X the body's left, +Y up, +Z forward, metres and radians,
  y 0 at the player's feet.
- **The parent has to be turned to `aimYaw + CHARACTER_YAW_OFFSET`, always.** The motion
  turns the hips and legs from there itself, on the spot and running. An old `bodyYaw` that
  trails the aim, or a head turned against it, would be applied twice.
- The height of the parent is the player's height, in the air too.
- The first-person eye is the head the others see: `body.head` (body frame) less 0.085 m,
  `right = -head.x`. It includes crouch, peek, slide and landing. Do not add the camera's own
  landing dip, slide drop or peek offset on top. In first person it is at 0.71 m down in a slide,
  where the game's camera is now at 0.81; seen from outside with empty hands the head is lower.

## Call order

1. Step the player and the weapon.
2. Place the parent and turn it to the aim.
3. Reset the arm stretch of the hand code (`resetStanceArmStretch`), as today.
4. `easing.step(keys, dt)`, fill the input, `motion.update(input, dt)`. Clip mixers do not run.
5. Put the camera on the eye, then `placeFirstPersonBody`.
6. Place the gun, fit it to reach, and run the hand IK, as today.

Use the frame's real `dt`, capped as the game caps it. A `dt` of 0 shows the last pose
again; what changed in the input is taken up by the next frame with time in it. A body that
is updated less often (far bots) gets the time since its last update.

After the update `footfalls` says which feet came down in it (left, right), for the sound of
the steps. The first contact after a jump or a slide is left out.

## What may turn the chest

The motion owns hips, spine, neck and head.

- Rifles: a small turn on top, such as `turnChestForReach`, is fine after the update.
- **Pistols: nothing else may turn the chest.** The pistol's pose is taken from the chest,
  so any yaw there moves the barrel. The motion keeps the chest square and gives a turn on
  the spot to the hips alone. The old chest untwist and head counter-turn (`pistolTwist`)
  must be off.
- No other lean, look or peek rotation on the spine: `lean` and `aimPitch` are in the pose.
- A change of the way in the air leans the whole body into it, with a gun too (`AIR_BANK`, at
  most `MOST_AIR_BANK`; half on the chest with a pistol). `airLean` is its part to the left;
  `PlayerMotion` rolls the view with it by less than a degree. It comes from the velocity alone,
  and is left out while a parkour pose is on: walls and edges have poses of their own.
- `ParkourCue.thrown` is the push off a ledge (0-1, a short pulse): one knee up, the other leg
  straight behind, empty arms thrown up (`throwArms`). A held gun only sinks and comes back
  (`GUN_HEAVE`, in `PlayerMotion.gunStep`): its barrel stays on the aim.
- Recoil belongs on the gun and the arms.

## Reset

`motion.reset()` and `easing.snap(keys)` forget everything: heading, steps, landing and
blends. The next update stands in its pose at once. Call them

- on spawn, respawn and teleport, and when a pooled bot gets a new life;
- when a body comes back after it was not updated for more than about a quarter of a second;
- when the character model changes: make a new `HumanBody` and `HumanMotion`.

Do not reset on a weapon switch, a change of view, a pause or a jump.

## Between the old clips and this motion

Only one of the two may write the bones of a character in a frame.

- **To this motion:** `mixer.stopAllAction()`, stop calling `mixer.update`, turn the parent
  to the aim, then `reset`, `snap` and `update`.
- **Back to clips:** `reset`, start the wanted action afresh (`reset().play()`), then update
  the mixer. A mixer only writes values that changed since it last wrote them, so one that
  was merely paused leaves bones where this motion put them. Hence the full stop above.
- **Without a jump:** keep the bones' local rotations and the hips' position of the last
  frame; for 0.2 s, after each update and before the gun is placed, turn every bone from the
  kept rotation to the new one with a share going 1 to 0. Before the clips move the bones
  again, put back what they wrote themselves. `PlayerMotion` does this. Feet slide in that time,
  and may go into the floor: `keepFootOverFloor` bends such a leg until its foot is out.

## Cost

About 0.013 ms standing or sliding, 0.018 in the air and 0.03 moving, per body and update, in
Chrome on the owner's PC. No objects are made per frame. With the arms and all, a bot is about
0.05 ms a pose; clips with the same hands were about 0.02.

## Files

| File | What it does |
|---|---|
| `human-motion.ts` | Chooses the mode (`stand`, `move`, `air`, `slide`), the phase of the steps, and calls the rest |
| `gait.ts`, `gait-presets.ts` | Steps for any direction and speed; the numbers to tune |
| `stances.ts`, `turn-steps.ts` | Where the feet stand; stepping round on the spot |
| `air.ts`, `slide.ts` | Jump, fall and landing; the slide |
| `upper-body.ts` | Aim, peek and gun |
| `free-arms.ts` | The arms and fingers of empty hands, as joint angles from the chest; `DASH_SEEN` is the swing before the player's own eyes |
| `pose-blend.ts` | Carries the body from one motion to the next; `slower` stretches the way out of a low slide |
| `punch.ts` | The beats of a punch (`PunchBeat`) and what trunk, guard and legs do in it, laid over the finished pose; the hand is `scene/runtime/punch-hand.ts`, the fists held up are `scene/runtime/guard-hands.ts` |
| `knife.ts` | The same for a strike with the knife: its numbers for each of the four (`KNIFE_LOOK`), and `writeKnife` for what they do not say |
| `relaxed-stand.ts` | At ease with empty hands (range dummies) |
| `stance-easing.ts`, `ease.ts` | Easing of the keys; springs |
| `foot-floor.ts` | Lifts a foot out of the floor after another pose was laid over this one; `raiseFoot` puts a foot on the step it is over |
| `human-pose.ts`, `human-body.ts` | The pose as numbers; putting it on the bones |
