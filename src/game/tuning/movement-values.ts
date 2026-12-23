import { MOVEMENT_TUNING, stepSlideSpeed } from "../movement";
import { loadPersistedSettings } from "../settings/settings-storage";
import type { TunedValue, TuningTab } from "./values";

/**
 * The Movement tab: normal movement as the game has it. `core` names the number
 * of the new movement core (`MOVE` in src/sim/movement/tuning.ts on the movement
 * branch) that a value becomes, so what feels right here is carried over.
 *
 * The body's steps are worked out from the real speed over the ground. The
 * limits of the speeds are where that still works (Character motion: New), as
 * measured in the animation lab: a sprint over 10.4 m/s throws a foot, and below
 * 0.35 m/s the body stands still and glides.
 */
type Live = { -readonly [K in keyof typeof MOVEMENT_TUNING]: number };
const live: Live = MOVEMENT_TUNING;

// The saved settings hold a share for each speed; no menu changes them.
const saved = loadPersistedSettings().settings.movement;
const WALK_SHARE = Math.max(0.2, saved.rifleWalkSpeedScale);
const JOG_SHARE = Math.max(0.2, saved.rifleJogSpeedScale);
const SPRINT_SHARE = Math.max(0.2, saved.rifleRunSpeedScale);
const CROUCH_SHARE = Math.min(1.2, Math.max(0.2, saved.crouchSpeedScale));

type Numbers = Omit<TunedValue, "get" | "set">;

/** A value that is one number of MOVEMENT_TUNING, shown `scale` times as large. */
const one = (field: keyof Live, scale: number, about: Numbers): TunedValue => ({
  ...about,
  get: () => live[field] * scale,
  set: (value) => {
    live[field] = value / scale;
  },
});

const PERCENT = { unit: "%", step: 1 } as const;
const jog = () => live.jogSpeed * JOG_SHARE;
const sprint = () => live.sprintSpeed * SPRINT_SHARE;
const speed = (value: number) => `${value.toFixed(1)} m/s`;
const seconds = (value: number) => `${value.toFixed(2)} s`;

/** Below this speed the pull is the one near the top, by which the jump climbs its last piece. */
const topPiece = () => live.peakVelocity ** 2 / (2 * live.gravityPeak);
const jumpHeight = () => {
  const { jumpSpeed, gravityUp, gravityPeak, peakVelocity } = live;
  return jumpSpeed <= peakVelocity
    ? jumpSpeed ** 2 / (2 * gravityPeak)
    : (jumpSpeed ** 2 - peakVelocity ** 2) / (2 * gravityUp) + topPiece();
};
const jumpSpeedFor = (height: number) =>
  height <= topPiece()
    ? Math.sqrt(2 * live.gravityPeak * height)
    : Math.sqrt((height - topPiece()) * 2 * live.gravityUp + live.peakVelocity ** 2);

function jumpTimes() {
  const { jumpSpeed, gravityUp, gravityPeak, gravityDown, peakVelocity } = live;
  const slow = Math.min(jumpSpeed, peakVelocity);
  const up = (jumpSpeed - slow) / gravityUp + slow / gravityPeak;
  const left = Math.max(0, jumpHeight() - topPiece());
  const fast = (Math.sqrt(peakVelocity ** 2 + 2 * gravityDown * left) - peakVelocity) / gravityDown;
  return { up, down: peakVelocity / gravityPeak + fast };
}

/** A full slide out of a sprint on flat ground, step by step as the game does it. */
function fullSlide() {
  let now = Math.min(live.slideMaxSpeed, sprint() + live.slideBoost);
  let time = 0;
  let way = 0;
  const step = 1 / 120;
  while (now >= live.slideExitSpeed && time <= live.slideMaxS) {
    now = stepSlideSpeed(now, 0, step, time);
    time += step;
    way += now * step;
  }
  return { time, way };
}

/** Height a second jump loses, from the speed it loses, and back. */
const heightLost = (speedLost: number) => (1 - (1 - speedLost) ** 2) * 100;
const speedLost = (height: number) => 1 - Math.sqrt(1 - height / 100);

export const MOVEMENT_TAB: TuningTab = {
  id: "movement",
  name: "Movement",
  sources: [MOVEMENT_TUNING],
  groups: [
    {
      id: "speed",
      name: "Speed on foot",
      values: [
        one("jogSpeed", JOG_SHARE, {
          key: "jogSpeed", name: "Jog", hint: "How fast you go with only W held.",
          unit: "m/s", min: 4, max: 7, step: 0.1, core: "jog",
        }),
        one("sprintSpeed", SPRINT_SHARE, {
          key: "sprintSpeed", name: "Sprint", hint: "How fast you go with Shift held.",
          unit: "m/s", min: 6.5, max: 10, step: 0.1, core: "sprint",
        }),
        one("walkSpeed", WALK_SHARE, {
          key: "walkSpeed", name: "Walk", hint: "The quiet walk, switched on with Z.",
          unit: "m/s", min: 0.8, max: 2, step: 0.1, core: "walk",
        }),
        one("crouchSpeed", CROUCH_SHARE, {
          key: "crouchSpeed", name: "Crouched", hint: "How fast you go while you stay low.",
          unit: "m/s", min: 1.5, max: 4, step: 0.1, core: "crouch",
        }),
        one("sidewaysShare", 100, {
          key: "sidewaysShare", name: "Sideways", hint: "A and D, as a part of the speed forward. Lower: strafing is slower.",
          ...PERCENT, min: 60, max: 100, core: "sideShare", live: () => `${speed(jog() * live.sidewaysShare)} at a jog`,
        }),
        one("backwardShare", 100, {
          key: "backwardShare", name: "Backwards", hint: "S, as a part of the speed forward. Lower: backing off is slower.",
          ...PERCENT, min: 60, max: 100, core: "backShare", live: () => `${speed(jog() * live.backwardShare)} at a jog`,
        }),
        one("aimShare", 100, {
          key: "aimShare", name: "Aiming on foot", hint: "The most you move down the sights, as a part of the jog.",
          ...PERCENT, min: 30, max: 100, core: "aimShare (given to the core, one for each gun family)", live: () => speed(jog() * live.aimShare),
        }),
      ],
    },
    {
      id: "start",
      name: "Start, stop, turn",
      values: [
        one("groundAccel", 1, {
          key: "groundAccel", name: "Starting", hint: "Higher: you are at full speed sooner. Lower: you feel heavier.",
          unit: "m/s²", min: 10, max: 100, step: 1, core: "accel", live: () => `jog after ${seconds(jog() / live.groundAccel)}`,
        }),
        one("groundDecel", 1, {
          key: "groundDecel", name: "Stopping", hint: "Higher: you stand still at once. Lower: you glide on a little.",
          unit: "m/s²", min: 10, max: 120, step: 1, core: "decel",
          live: () => `out of a sprint in ${seconds(sprint() / live.groundDecel)}, ${(sprint() ** 2 / (2 * live.groundDecel)).toFixed(2)} m`,
        }),
        one("groundReverseDecel", 1, {
          key: "groundReverseDecel", name: "Turning round", hint: "From A to D, or W to S. Higher: a sharper change of side.",
          unit: "m/s²", min: 10, max: 140, step: 1, core: "reverse",
        }),
        one("groundSlowdown", 1, {
          key: "groundSlowdown", name: "Slowing down", hint: "Letting go of Shift, or starting to aim, with W still held.",
          unit: "m/s²", min: 5, max: 80, step: 1, core: "slow",
        }),
        one("sprintRunUpS", 1, {
          key: "sprintRunUpS", name: "Sprint builds up over", hint: "0 is full sprint at once. Higher: a few normal steps come first.",
          unit: "s", min: 0, max: 1.5, step: 0.05, core: "runUpS",
        }),
      ],
    },
    {
      id: "jump",
      name: "Jump",
      live: () => {
        const { up, down } = jumpTimes();
        return `${seconds(up)} up, ${seconds(down)} down`;
      },
      values: [
        one("gravityUp", 1, {
          key: "gravityUp", name: "Rise", hint: "Higher: you shoot up. Lower: you float up. The height stays the same.",
          unit: "m/s²", min: 12, max: 50, step: 1, core: "gUp (as a minus)",
        }),
        one("gravityPeak", 1, {
          key: "gravityPeak", name: "Hang at the top", hint: "Lower: you hang longer at the highest point.",
          unit: "m/s²", min: 8, max: 40, step: 1, core: "gPeak (as a minus)",
        }),
        one("gravityDown", 1, {
          key: "gravityDown", name: "Fall", hint: "Higher: you drop back down hard. Lower: you sink.",
          unit: "m/s²", min: 15, max: 60, step: 1, core: "gDown (as a minus)",
        }),
        {
          key: "jumpHeight", name: "Jump height", hint: "How high your feet get from a stand.",
          unit: "m", min: 0.5, max: 2, step: 0.01, core: "jumpV (the speed for this height)",
          get: jumpHeight,
          set: (height) => {
            live.jumpSpeed = jumpSpeedFor(height);
          },
          dependsOn: ["gravityUp", "gravityPeak"],
        },
        {
          key: "hopLoss", name: "Jumping again at once", hint: "Height the second jump loses. Higher: hopping pays less.",
          ...PERCENT, min: 0, max: 80, core: "tiredHeight (what is left)",
          get: () => heightLost(live.jumpPenaltyPerJump),
          set: (height) => {
            live.jumpPenaltyPerJump = speedLost(height);
          },
        },
        {
          key: "hopLossMost", name: "The most it loses", hint: "Each more jump in a row loses more height, up to this.",
          ...PERCENT, min: 0, max: 80, core: "tiredHeight (it has one step only)",
          get: () => heightLost(live.jumpPenaltyMax),
          set: (height) => {
            live.jumpPenaltyMax = speedLost(height);
          },
        },
        one("jumpRecoverS", 1, {
          key: "jumpRecoverS", name: "Legs fresh again after", hint: "Time on the ground until a jump has its full height again.",
          unit: "s", min: 0, max: 2, step: 0.05, core: "tiredS",
        }),
        one("jumpBufferS", 1000, {
          key: "jumpBuffer", name: "Pressed too early", hint: "A jump pressed this long before you land still counts.",
          unit: "ms", min: 0, max: 300, step: 10, core: "bufferS",
        }),
        one("coyoteS", 1000, {
          key: "jumpAfterEdge", name: "Pressed too late", hint: "A jump still works this long after you walk off an edge.",
          unit: "ms", min: 0, max: 300, step: 10, core: "coyoteS",
        }),
      ],
    },
    {
      id: "air",
      name: "In the air and landing",
      values: [
        one("airAccel", 1, {
          key: "airAccel", name: "Steering in the air", hint: "Higher: you can bend a jump round. 0: you fly straight on.",
          unit: "m/s²", min: 0, max: 20, step: 0.5, core: "airAccel",
        }),
        one("airSpeedFloor", 1, {
          key: "airSpeedFloor", name: "Drift of a standing jump", hint: "The speed you can reach in the air after a jump from a stand.",
          unit: "m/s", min: 0, max: 6, step: 0.1, core: "airFloor",
        }),
        {
          key: "landDip", name: "View dip on landing", hint: "How far the view sinks when you land. 0: not at all.",
          unit: "cm", min: 0, max: 20, step: 0.5, core: null,
          get: () => live.landDipMax * 100,
          set: (depth) => {
            // Small and hard landings keep their difference.
            live.landDipPerMps *= depth / 100 / live.landDipMax;
            live.landDipMax = depth / 100;
          },
        },
        one("landDipPeakS", 1000, {
          key: "landDipTime", name: "Lowest point after", hint: "Lower: a quick knock. Higher: a soft, slow dip.",
          unit: "ms", min: 30, max: 200, step: 5, core: null,
        }),
      ],
    },
    {
      id: "slide",
      name: "Slide",
      live: () => {
        const { time, way } = fullSlide();
        return `full slide on flat ground: ${way.toFixed(1)} m in ${seconds(time)}`;
      },
      values: [
        one("slideMinStartSpeed", 1, {
          key: "slideFrom", name: "Speed you need", hint: "Slower than this, C only crouches. Over your sprint: no slides.",
          unit: "m/s", min: 4, max: 9, step: 0.1, core: "sprintOnShare (7.0 m/s today)",
        }),
        one("slideBoost", 1, {
          key: "slidePush", name: "Push at the start", hint: "Speed you gain as the slide begins.",
          unit: "m/s", min: 0, max: 5, step: 0.1, core: "boost",
          live: () => `starts at ${speed(Math.min(live.slideMaxSpeed, sprint() + live.slideBoost))}`,
        }),
        one("slideEarlyS", 1, {
          key: "slideGlide", name: "Glide", hint: "Time before the ground begins to brake. Higher: a longer slide.",
          unit: "s", min: 0, max: 1.5, step: 0.05, core: "earlyS",
        }),
        one("slideFrictionBase", 1, {
          key: "slideFriction", name: "Friction", hint: "Higher: the slide dies sooner. Lower: it runs on.",
          unit: "m/s²", min: 1, max: 12, step: 0.1, core: "slideBase",
        }),
        one("slideFrictionDrag", 1, {
          key: "slideDrag", name: "Extra friction when fast", hint: "Higher: a fast slide loses its speed quicker than a slow one.",
          unit: "per s", min: 0, max: 1, step: 0.01, core: "slideDrag",
        }),
        one("slideMaxS", 1, {
          key: "slideLongest", name: "Longest slide", hint: "It ends after this time, also downhill.",
          unit: "s", min: 0.5, max: 5, step: 0.1, core: "slideMaxS",
        }),
        one("slideExitSpeed", 1, {
          key: "slideEnd", name: "Ends below", hint: "Slower than this, the slide turns into a crouch.",
          unit: "m/s", min: 2, max: 5, step: 0.1, core: "slideExitShare (0.6 of the jog)",
        }),
        one("slideSteerRate", 180 / Math.PI, {
          key: "slideSteer", name: "Steering", hint: "How far A and D turn a slide each second.",
          unit: "°/s", min: 0, max: 180, step: 1, core: "steer (in radians)",
        }),
        one("slideSlopeAccel", 1, {
          key: "slideSlope", name: "Pull of a slope", hint: "Higher: downhill you speed up more, uphill you stop sooner.",
          unit: "m/s²", min: 0, max: 35, step: 1, core: "slopePull",
        }),
        one("slideBoostRechargeS", 1, {
          key: "slideWait", name: "Wait for the next full push", hint: "Counted from the start of a slide.",
          unit: "s", min: 0.3, max: 5, step: 0.1, core: "boostWaitS",
        }),
        one("slideEarlyPush", 100, {
          key: "slideEarlyPush", name: "Push if you slide too early", hint: "100: the part you have waited for. 0: no push at all.",
          ...PERCENT, min: 0, max: 100, core: "none: the core gives no push (0 %)",
        }),
        one("slideEarlyWaitS", 1, {
          key: "slideEarlyWait", name: "Wait after a slide too early", hint: "The next full push is at least this far away. Lower: spamming costs less.",
          unit: "s", min: 0, max: 5, step: 0.1, core: "boostEarlyS",
        }),
        one("slideCooldownS", 1, {
          key: "slideGap", name: "Gap between two slides", hint: "After one slide ends, C only crouches for this long.",
          unit: "s", min: 0, max: 2, step: 0.05, core: null,
        }),
      ],
    },
    {
      id: "crouch",
      name: "Crouching view",
      values: [
        one("crouchDownS", 2000, {
          key: "crouchDown", name: "Going down", hint: "Time the view takes to get low. Lower: you duck at once.",
          unit: "ms", min: 80, max: 800, step: 10, core: null,
        }),
        one("crouchUpS", 2000, {
          key: "crouchUp", name: "Standing up", hint: "Time the view takes to get back up.",
          unit: "ms", min: 80, max: 800, step: 10, core: null,
        }),
      ],
    },
    {
      id: "over",
      name: "Climbing and walls",
      values: [
        one("mantleBaseS", 1, {
          key: "climbTime", name: "Climbing onto something", hint: "Lower: you are up quicker. Higher things take a bit longer.",
          unit: "s", min: 0.1, max: 0.8, step: 0.02, core: "overRiseBase (counts the way up only)",
        }),
        one("vaultSpeedKeep", 100, {
          key: "vaultKeep", name: "Speed kept over low things", hint: "Lower: going over cover slows you down.",
          ...PERCENT, min: 50, max: 105, core: "overKeepLeast (for the highest ones)",
        }),
        one("wallJumpPush", 1, {
          key: "wallPush", name: "Wall jump, away", hint: "How hard you are pushed off the wall.",
          unit: "m/s", min: 2, max: 9, step: 0.1, core: "kickAwayMin (the core adds your own speed)",
        }),
        one("wallJumpUp", 1, {
          key: "wallUp", name: "Wall jump, up", hint: "How fast you go up off the wall.",
          unit: "m/s", min: 3, max: 9, step: 0.1, core: "liftPlain (as a height)",
        }),
      ],
    },
  ],
  presets: [
    {
      name: "New design",
      hint: "The numbers of the new movement, as far as today's game has them.",
      values: {
        jogSpeed: 5.6, sprintSpeed: 8.6, walkSpeed: 1, crouchSpeed: 2.7, sidewaysShare: 89, backwardShare: 80, aimShare: 60,
        groundAccel: 42, groundDecel: 56, groundReverseDecel: 64, groundSlowdown: 20, sprintRunUpS: 0.6,
        gravityUp: 28, gravityPeak: 16, gravityDown: 48, jumpHeight: 1.11, hopLoss: 50, hopLossMost: 50, jumpRecoverS: 0.6,
        jumpBuffer: 150, jumpAfterEdge: 150, airAccel: 6, airSpeedFloor: 3.2,
        slideFrom: 7, slidePush: 3, slideGlide: 0.4, slideFriction: 3.6, slideDrag: 0.34, slideLongest: 3, slideEnd: 3.4,
        slideSteer: 63, slideSlope: 21, slideWait: 1.9, slideEarlyPush: 0, slideEarlyWait: 1.5,
      },
    },
  ],
};
