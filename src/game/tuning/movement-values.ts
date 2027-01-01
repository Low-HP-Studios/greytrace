import { MOVE } from "../../sim/movement/tuning";
import { speedToRise } from "../../sim/movement/wall";
import { VIEW_TUNING } from "../movement";
import { loadPersistedSettings } from "../settings/settings-storage";
import { DEFAULT_MOVEMENT_SETTINGS } from "../types";
import { MOVING_RECOIL } from "../weapons/moving-recoil";
import type { TunedValue, TuningTab } from "./values";

/**
 * The Movement tab: the numbers of `MOVE` a player can feel, and how the view
 * answers. The limits keep every move working, not every station of the lab:
 * some of those ask for the numbers the game has by itself. The keys keep the
 * `move2.` they were first saved under.
 */
type Live = { -readonly [K in keyof typeof MOVE]: number };
const live: Live = MOVE;
type View = { -readonly [K in keyof typeof VIEW_TUNING]: number };
const view: View = VIEW_TUNING;

// The saved settings hold a share for each speed; no menu changes them.
const saved = loadPersistedSettings().settings.movement;
const shareOf = (name: "rifleWalkSpeedScale" | "rifleJogSpeedScale" | "rifleRunSpeedScale" | "crouchSpeedScale") =>
  Math.max(0.2, saved[name] / DEFAULT_MOVEMENT_SETTINGS[name]);
const WALK_SHARE = shareOf("rifleWalkSpeedScale");
const JOG_SHARE = shareOf("rifleJogSpeedScale");
const SPRINT_SHARE = shareOf("rifleRunSpeedScale");
const CROUCH_SHARE = shareOf("crouchSpeedScale");

type Numbers = Omit<TunedValue, "get" | "set" | "code">;

/** Where numbers of `MOVE` stand, and what has to stand there. */
const inCode = (...fields: (keyof Live)[]): TunedValue["code"] => ({
  at: `src/sim/movement/tuning.ts: ${fields.map((field) => `MOVE.${field}`).join(", ")}`,
  text: () => fields.map((field) => `${field}: ${Number(live[field].toFixed(4))}`).join(", "),
});

const inView = (...fields: (keyof View)[]): TunedValue["code"] => ({
  at: `src/game/movement.ts: ${fields.map((field) => `VIEW_TUNING.${field}`).join(", ")}`,
  text: () => fields.map((field) => `${field}: ${Number(view[field].toFixed(4))}`).join(", "),
});

/** A value that is one number of MOVE, shown `scale` times as large. */
const one = (field: keyof Live, scale: number, about: Omit<Numbers, "key">): TunedValue => ({
  ...about,
  key: `move2.${field}`,
  code: inCode(field),
  get: () => live[field] * scale,
  set: (value) => {
    live[field] = value / scale;
  },
});

/** Numbers newer than the saves of 24 December: those were played without them. */
const since = (was: NonNullable<TunedValue["before"]>["was"]): Pick<TunedValue, "before"> =>
  ({ before: { beside: "move2.jog", was } });
/** The same for the view, whose numbers are in older saves too. */
const sinceDip = (was: number): Pick<TunedValue, "before"> => ({ before: { beside: "landDip", was } });

/** How long the view takes to get low or back up: the code has the time to about halfway. */
const crouchTime = (field: "crouchDownS" | "crouchUpS", about: Omit<Numbers, "unit" | "min" | "max" | "step">): TunedValue => ({
  ...about, unit: "ms", min: 80, max: 800, step: 10, code: inView(field),
  get: () => view[field] * 2000,
  set: (value) => {
    view[field] = value / 2000;
  },
});

const PERCENT = { unit: "%", step: 1 } as const;
export const jog = () => live.jog * JOG_SHARE;
const sprint = () => Math.max(jog(), live.sprint * SPRINT_SHARE);
const speed = (value: number) => `${value.toFixed(1)} m/s`;
const seconds = (value: number) => `${value.toFixed(2)} s`;

/** Near the top (slower than `peakV`) the pull is another one. */
const topPiece = () => live.peakV ** 2 / (2 * -live.gPeak);
const jumpHeight = () =>
  live.jumpV <= live.peakV
    ? live.jumpV ** 2 / (2 * -live.gPeak)
    : (live.jumpV ** 2 - live.peakV ** 2) / (2 * -live.gUp) + topPiece();

function jumpTimes() {
  const { jumpV, gUp, gPeak, gDown, peakV } = live;
  const slow = Math.min(jumpV, peakV);
  const left = Math.max(0, jumpHeight() - topPiece());
  return {
    up: (jumpV - slow) / -gUp + slow / -gPeak,
    down: peakV / -gPeak + (Math.sqrt(peakV ** 2 + 2 * -gDown * left) - peakV) / -gDown,
  };
}

/** A pushed slide out of a full sprint on flat ground, as slide.ts steps it. */
export function fullSlide() {
  let now = Math.min(sprint() + live.boost, sprint() + live.boostOver);
  let time = 0;
  let way = 0;
  const step = 1 / 120;
  while (now >= live.slideExitShare * jog() && time <= live.slideMaxS) {
    const braked = Math.min(1, Math.max(0, (time - live.earlyS) / live.earlyBlendS));
    now -= (live.slideBase + live.slideDrag * now) * (live.earlyShare + (1 - live.earlyShare) * braked) * step;
    time += step;
    way += now * step;
  }
  return { time, way };
}

// What these are to each other stays as it is in the code.
const BOOST_ROOM = MOVE.boostOver - MOVE.boost;
const RISE_PER_M = MOVE.overRisePerM / MOVE.overRiseBase;
const CLIMB_END = MOVE.climbTo / MOVE.climbFrom;
const TURN_FULL = MOVE.airTurnFullS / MOVE.airTurnS;
const SWING_FULL = MOVE.swingFullS / MOVE.swingS;
const LEDGE_LATE = MOVE.ledgeLateS / MOVE.ledgeS;
const PERFECT_LATE = MOVE.ledgePerfectLateS / MOVE.ledgePerfectS;
const KICK_LATE_S = MOVE.kickEndS - MOVE.beatS;

export const MOVEMENT_TAB: TuningTab = {
  id: "movement",
  name: "Movement",
  sources: [MOVE, VIEW_TUNING, MOVING_RECOIL],
  groups: [
    {
      id: "move2.speed",
      name: "Speed on foot",
      values: [
        one("jog", JOG_SHARE, {
          name: "Jog", hint: "How fast you go with only W held.", unit: "m/s", min: 4, max: 7, step: 0.1,
        }),
        one("sprint", SPRINT_SHARE, {
          name: "Sprint", hint: "How fast you go with Shift held, once it has built up.", unit: "m/s", min: 6.5, max: 10, step: 0.1,
        }),
        one("runUpS", 1, {
          name: "Sprint builds up over", hint: "0 is full sprint at once. Higher: a few normal steps come first.",
          unit: "s", min: 0, max: 1.5, step: 0.05,
        }),
        one("runUpFrom", 100, {
          name: "Sprint begins at", hint: "It starts to build up at this part of the jog. Lower: sooner after a stand.",
          ...PERCENT, min: 0, max: 100, ...since(80),
        }),
        one("shotKeeps", 100, {
          name: "Sprint left after a shot", hint: "100: it is back at once. 0: it builds up again.",
          ...PERCENT, min: 0, max: 100, ...since(0),
        }),
        one("walk", WALK_SHARE, {
          name: "Walk", hint: "The quiet walk, switched on with Z.", unit: "m/s", min: 0.8, max: 2, step: 0.1,
        }),
        one("crouch", CROUCH_SHARE, {
          name: "Crouched", hint: "How fast you go while you stay low.", unit: "m/s", min: 1.5, max: 4, step: 0.1,
        }),
        one("diagonalShare", 100, {
          name: "Forward and sideways", hint: "W with A or D, as a part of the speed forward. 100: a side key costs nothing.",
          ...PERCENT, min: 60, max: 100, ...since((numberOf) => (100 + numberOf("move2.sideShare")) / 2),
        }),
        one("sideShare", 100, {
          name: "Sideways", hint: "A and D, as a part of the speed forward. Lower: strafing is slower.",
          ...PERCENT, min: 60, max: 100, live: () => `${speed(jog() * live.sideShare)} at a jog`,
        }),
        one("backShare", 100, {
          name: "Backwards", hint: "S, as a part of the speed forward. Lower: backing off is slower.",
          ...PERCENT, min: 60, max: 100, live: () => `${speed(jog() * live.backShare)} at a jog`,
        }),
        one("peekShare", 100, {
          name: "While peeking", hint: "Speed with Q or E held. 100: no slower.", ...PERCENT, min: 40, max: 100,
        }),
        one("handsFree", 100, {
          name: "Sprint with empty hands", hint: "With no gun out, against the sprint above. Slides and jumps go along.",
          ...PERCENT, min: 100, max: 130, live: () => speed(sprint() * live.handsFree),
        }),
        one("handsFreeJog", 100, {
          name: "Jog with empty hands", hint: "The same for the jog.",
          ...PERCENT, min: 100, max: 130, live: () => speed(jog() * live.handsFreeJog),
          ...since((numberOf) => numberOf("move2.handsFree")),
        }),
      ],
    },
    {
      id: "move2.start",
      name: "Start, stop, turn",
      values: [
        one("accel", 1, {
          name: "Starting", hint: "Higher: you are at full speed sooner. Lower: you feel heavier.",
          unit: "m/s²", min: 10, max: 100, step: 1, live: () => `jog after ${seconds(jog() / live.accel)}`,
        }),
        one("decel", 1, {
          name: "Stopping", hint: "Higher: you stand still at once. Lower: you glide on a little.",
          unit: "m/s²", min: 10, max: 120, step: 1,
          live: () => `out of a sprint in ${seconds(sprint() / live.decel)}, ${(sprint() ** 2 / (2 * live.decel)).toFixed(2)} m`,
        }),
        one("reverse", 1, {
          name: "Turning round", hint: "From A to D, or W to S. Higher: a sharper change of side.",
          unit: "m/s²", min: 10, max: 140, step: 1,
        }),
        one("slow", 1, {
          name: "Slowing down", hint: "Letting go of Shift, or starting to aim, with W still held.",
          unit: "m/s²", min: 5, max: 80, step: 1,
        }),
        one("glide", 1, {
          name: "Back to the sprint", hint: "After a slide jump or a throw, with Shift held. Lower: the speed lasts longer.",
          unit: "m/s²", min: 3, max: 80, step: 1, ...since((numberOf) => numberOf("move2.slow")),
        }),
        one("turnKeep", 100, {
          name: "Speed kept in a turn", hint: "100: turning with keys or mouse costs no speed. 0: every turn is a small brake.",
          ...PERCENT, min: 0, max: 100, ...since(0),
        }),
      ],
    },
    {
      id: "move2.shoot",
      name: "Shooting on the move",
      values: [
        {
          key: "recoilOnTheMove", name: "Less recoil at full speed",
          hint: "0: like standing. The spray keeps its shape. Nothing in the air, and nothing for a key held at a wall.",
          ...PERCENT, min: 0, max: 60,
          code: {
            at: "src/game/weapons/moving-recoil.ts: MOVING_RECOIL.less",
            text: () => `less: ${Number(MOVING_RECOIL.less.toFixed(4))}`,
          },
          ...sinceDip(0),
          get: () => MOVING_RECOIL.less * 100,
          set: (value) => {
            MOVING_RECOIL.less = value / 100;
          },
        },
      ],
    },
    {
      id: "move2.slide",
      name: "Slide",
      live: () => {
        const { time, way } = fullSlide();
        return `full slide on flat ground: ${way.toFixed(1)} m in ${seconds(time)}`;
      },
      values: [
        {
          key: "move2.boost", name: "Push at the start", hint: "Speed you gain as the slide begins.",
          unit: "m/s", min: 0, max: 5, step: 0.1, code: inCode("boost", "boostOver"),
          live: () => `starts at ${speed(sprint() + live.boost)}`,
          get: () => live.boost,
          set: (value) => {
            live.boost = value;
            live.boostOver = value + BOOST_ROOM;
          },
        },
        one("boostWaitS", 1, {
          name: "Wait for the next push", hint: "The line under the stance sign. Counted from the start of a slide.",
          unit: "s", min: 0.3, max: 5, step: 0.1,
        }),
        one("boostEarlyS", 1, {
          name: "Wait after a slide too early", hint: "The next push is at least this far away. Lower: spamming costs less.",
          unit: "s", min: 0, max: 5, step: 0.1,
        }),
        one("earlyKeeps", 100, {
          name: "Sprint left after a slide too soon", hint: "0: it builds up again, so sliding all the time is slow. 100: it is back at once.",
          ...PERCENT, min: 0, max: 100, ...since(100),
        }),
        one("earlyS", 1, {
          name: "Glide", hint: "Time before the ground begins to brake. Higher: a longer slide.",
          unit: "s", min: 0, max: 1.5, step: 0.05,
        }),
        one("slideBase", 1, {
          name: "Friction", hint: "Higher: the slide dies sooner. Lower: it runs on.", unit: "m/s²", min: 1, max: 12, step: 0.1,
        }),
        one("slideDrag", 1, {
          name: "Extra friction when fast", hint: "Higher: a fast slide loses its speed quicker than a slow one.",
          unit: "per s", min: 0, max: 1, step: 0.01,
        }),
        one("slideMaxS", 1, {
          name: "Longest slide", hint: "It ends after this time, also downhill.", unit: "s", min: 0.5, max: 5, step: 0.1,
        }),
        one("slideExitShare", 100, {
          name: "Ends below", hint: "Slower than this part of the jog, the slide turns into a crouch.",
          ...PERCENT, min: 40, max: 90, live: () => speed(jog() * live.slideExitShare),
        }),
        one("steer", 180 / Math.PI, {
          name: "Steering", hint: "How far A and D turn a slide each second.", unit: "°/s", min: 0, max: 180, step: 1,
        }),
        one("brake", 1, {
          name: "Braking with S", hint: "Higher: S stops a slide sooner.", unit: "m/s²", min: 0, max: 30, step: 1,
        }),
        one("slopePull", 1, {
          name: "Pull of a slope", hint: "Higher: downhill you speed up more, uphill you stop sooner.",
          unit: "m/s²", min: 0, max: 35, step: 1,
        }),
      ],
    },
    {
      id: "move2.jump",
      name: "Jump",
      live: () => {
        const { up, down } = jumpTimes();
        return `${seconds(up)} up, ${seconds(down)} down`;
      },
      values: [
        one("gUp", -1, {
          name: "Rise", hint: "Higher: you shoot up. Lower: you float up. The height stays the same.",
          unit: "m/s²", min: 12, max: 50, step: 1,
        }),
        one("gPeak", -1, {
          name: "Hang at the top", hint: "Lower: you hang longer at the highest point.", unit: "m/s²", min: 8, max: 40, step: 1,
        }),
        one("gDown", -1, {
          name: "Fall", hint: "Higher: you drop back down hard. Lower: you sink.", unit: "m/s²", min: 15, max: 60, step: 1,
        }),
        {
          key: "move2.jumpHeight", name: "Jump height", hint: "How high your feet get from a stand.",
          unit: "m", min: 0.5, max: 2, step: 0.01, code: inCode("jumpV"),
          get: jumpHeight,
          set: (height) => {
            live.jumpV = speedToRise(height);
          },
          dependsOn: ["move2.gUp", "move2.gPeak"],
        },
        {
          key: "move2.tiredHeight", name: "Jumping again at once", hint: "Height the second jump loses. Higher: hopping pays less.",
          ...PERCENT, min: 0, max: 80, code: inCode("tiredHeight"),
          get: () => (1 - live.tiredHeight) * 100,
          set: (lost) => {
            live.tiredHeight = 1 - lost / 100;
          },
        },
        one("tiredS", 1, {
          name: "Legs fresh again after", hint: "Time on the ground until a jump has its full height again.",
          unit: "s", min: 0, max: 2, step: 0.05,
        }),
        one("hopTax", 1, {
          name: "Speed a hop costs", hint: "Taken from what is over your sprint, for a jump out of a slide or right after landing.",
          unit: "m/s", min: 0, max: 6, step: 0.1,
        }),
        one("bufferS", 1000, {
          name: "Pressed too early", hint: "A jump pressed this long before you land or touch a wall still counts.",
          unit: "ms", min: 0, max: 240, step: 10,
        }),
        one("coyoteS", 1000, {
          name: "Pressed too late", hint: "A jump still works this long after you run off an edge.",
          unit: "ms", min: 0, max: 300, step: 10,
        }),
      ],
    },
    {
      id: "move2.air",
      name: "In the air and landing",
      values: [
        one("airAccel", 1, {
          name: "Braking in the air", hint: "Holding S or W: how fast it changes your speed along the way you fly.",
          unit: "m/s²", min: 0, max: 20, step: 0.5,
        }),
        one("airBend", 1, {
          name: "Bending a jump", hint: "Side key and mouse: higher bends the way round quicker. 0: you fly straight on.",
          unit: "m/s²", min: 0, max: 40, step: 0.5, ...since((numberOf) => numberOf("move2.airAccel")),
        }),
        one("airTurn", 100, {
          name: "Fresh key turns you", hint: "A direction key pressed just after the jump: how far it turns you toward it. 0: not at all.",
          ...PERCENT, min: 0, max: 100, ...since(0),
        }),
        {
          key: "move2.airTurnS", name: "It works for", hint: "After leaving the ground. In full for the first half, then less and less.",
          unit: "ms", min: 100, max: 800, step: 20, code: inCode("airTurnS", "airTurnFullS"),
          get: () => live.airTurnS * 1000,
          set: (value) => {
            live.airTurnS = value / 1000;
            live.airTurnFullS = live.airTurnS * TURN_FULL;
          },
        },
        one("airTurnCost", 100, {
          name: "It costs", hint: "Speed lost for a quarter turn by a key. It never adds any.", ...PERCENT, min: 0, max: 50,
        }),
        one("wheelSwing", 1, {
          name: "Wheel turns you", hint: "Forward on the wheel: how far the first notch of a jump swings your speed toward where you look. 0: not at all.",
          unit: "°", min: 0, max: 120, step: 5,
        }),
        one("flickSwing", 1, {
          name: "A flick of the stick", hint: "The same for a controller and a finger: one fresh push ahead or to the side.",
          unit: "°", min: 0, max: 180, step: 5,
        }),
        one("swingNext", 100, {
          name: "What is left after it", hint: "How strong the next notch or flick of the same jump is, of the one before. Lower: many notches do less.",
          ...PERCENT, min: 0, max: 100,
        }),
        {
          key: "move2.swingS", name: "Wheel and flick work for", hint: "After leaving the ground. In full for the first half, then less and less.",
          unit: "ms", min: 100, max: 1000, step: 20, code: inCode("swingS", "swingFullS"),
          get: () => live.swingS * 1000,
          set: (value) => {
            live.swingS = value / 1000;
            live.swingFullS = live.swingS * SWING_FULL;
          },
        },
        one("wheelHoldS", 1000, {
          name: "A notch holds forward for", hint: "On foot too: scroll on and you keep going.", unit: "ms", min: 10, max: 200, step: 5,
        }),
        one("airFloor", 1, {
          name: "Drift of a standing jump", hint: "The speed you can reach in the air after a jump from a stand.",
          unit: "m/s", min: 0, max: 6, step: 0.1,
        }),
        {
          key: "landDip", name: "View dip on landing", hint: "How far the view sinks when you land. 0: not at all.",
          unit: "cm", min: 0, max: 20, step: 0.5, code: inView("landDipMax", "landDipPerMps"),
          get: () => view.landDipMax * 100,
          set: (depth) => {
            // Small and hard landings keep their difference.
            view.landDipPerMps *= depth / 100 / view.landDipMax;
            view.landDipMax = depth / 100;
          },
        },
        {
          key: "landDipTime", name: "Lowest point after", hint: "Lower: a quick knock. Higher: a soft, slow dip.",
          unit: "ms", min: 30, max: 200, step: 5, code: inView("landDipPeakS"),
          get: () => view.landDipPeakS * 1000,
          set: (value) => {
            view.landDipPeakS = value / 1000;
          },
        },
      ],
    },
    {
      id: "move2.over",
      name: "Over low things",
      values: [
        one("overMax", 1, {
          name: "With a jump", hint: "The highest top one jump takes you over or onto, over your feet at that moment.",
          unit: "m", min: 1.2, max: 1.8, step: 0.05,
        }),
        {
          key: "move2.overRise", name: "Time to get up 1 m", hint: "Lower: over and up quicker. Higher things take longer.",
          unit: "s", min: 0.1, max: 0.6, step: 0.01, code: inCode("overRiseBase", "overRisePerM"),
          get: () => live.overRiseBase + live.overRisePerM,
          set: (time) => {
            live.overRiseBase = time / (1 + RISE_PER_M);
            live.overRisePerM = time - live.overRiseBase;
          },
        },
        one("overKeepLeast", 100, {
          name: "Speed kept over the highest", hint: "Low things cost no speed, the highest leave you this much.",
          ...PERCENT, min: 30, max: 100,
        }),
        one("ledgeBoost", 1, {
          name: "Ledge boost, good", hint: "Jump again as you come onto the top: this much faster than your sprint. 0: no boost at all.",
          unit: "m/s", min: 0, max: 8, step: 0.1, ...since(0),
          live: () => speed(Math.min(sprint() + live.ledgeBoost, live.ledgeTop)),
        }),
        one("ledgePerfect", 1, {
          name: "Ledge boost, perfect", hint: "The same for a press in the very moment.",
          unit: "m/s", min: 0, max: 10, step: 0.1,
          live: () => speed(Math.min(sprint() + live.ledgePerfect, live.ledgeTop)),
        }),
        {
          key: "move2.ledgeS", name: "Time for a good one", hint: "How long before you come onto the top the jump may come, and a little less after it. Higher: easier.",
          unit: "ms", min: 60, max: 300, step: 10, code: inCode("ledgeS", "ledgeLateS"),
          get: () => live.ledgeS * 1000,
          set: (value) => {
            live.ledgeS = value / 1000;
            live.ledgeLateS = live.ledgeS * LEDGE_LATE;
          },
        },
        {
          key: "move2.ledgePerfectS", name: "Time for a perfect one", hint: "From so long before you come onto the top to about as long after it.",
          unit: "ms", min: 10, max: 120, step: 5, code: inCode("ledgePerfectS", "ledgePerfectLateS"),
          get: () => live.ledgePerfectS * 1000,
          set: (value) => {
            live.ledgePerfectS = value / 1000;
            live.ledgePerfectLateS = live.ledgePerfectS * PERFECT_LATE;
          },
        },
      ],
    },
    {
      id: "move2.wall",
      name: "Wall jump and climb",
      values: [
        one("kickAwayMin", 1, {
          name: "Push away", hint: "The least speed away from the wall. Your own speed counts if it is more.",
          unit: "m/s", min: 2, max: 8, step: 0.1,
        }),
        one("kickMaxShare", 100, {
          name: "Fastest wall jump", hint: "As a part of your sprint. Higher: you keep more of a fast run.",
          ...PERCENT, min: 80, max: 150, live: () => speed(sprint() * live.kickMaxShare),
        }),
        one("liftPlain", 1, {
          name: "Height", hint: "How far a wall jump lifts you over the place you touched. Above 1.5 m you can get onto the high covers.", unit: "m", min: 0.4, max: 1.8, step: 0.05,
        }),
        one("liftCrouch", 1, {
          name: "Height with crouch", hint: "The same with C held or just pressed: higher and a little slower. Above 1.4 m you can get onto the high covers.",
          unit: "m", min: 0.4, max: 2.2, step: 0.05,
        }),
        {
          key: "move2.beatS", name: "Time on the wall", hint: "How long a touch holds you, so long you can still press jump.",
          unit: "ms", min: 100, max: 600, step: 10, code: inCode("beatS", "kickEndS"),
          get: () => live.beatS * 1000,
          set: (value) => {
            live.beatS = value / 1000;
            live.kickEndS = live.beatS + KICK_LATE_S;
          },
        },
        one("kickFullS", 1000, {
          name: "Perfect jump up to", hint: "Pressed within this time: full speed, and the next slide has its push. Later is weaker.",
          unit: "ms", min: 50, max: 600, step: 10,
        }),
        one("kickSteer", 1, {
          name: "Turned by A and D", hint: "How far the keys turn your way off the wall.", unit: "°", min: 0, max: 60, step: 1,
        }),
        one("sameWallLower", 1, {
          name: "Same wall again", hint: "It works again only this much lower, until you land.", unit: "m", min: 0.5, max: 3, step: 0.1,
        }),
        one("climbFeet", 1, {
          name: "Climb height", hint: "How far W carries your feet up a wall. Your hands reach further.",
          unit: "m", min: 0.5, max: 2.4, step: 0.1,
        }),
        {
          key: "move2.climbFrom", name: "Climb speed", hint: "At the start. It gets slower on the way up.",
          unit: "m/s", min: 2, max: 8, step: 0.1, code: inCode("climbFrom", "climbTo"),
          get: () => live.climbFrom,
          set: (value) => {
            live.climbFrom = value;
            live.climbTo = value * CLIMB_END;
          },
        },
      ],
    },
    {
      id: "move2.crouch",
      name: "Crouch, slide and step: the view",
      values: [
        crouchTime("crouchDownS", {
          key: "crouchDown", name: "Going down", hint: "Time the view takes to get low. Lower: you duck at once.",
        }),
        crouchTime("crouchUpS", { key: "crouchUp", name: "Standing up", hint: "Time the view takes to get back up." }),
        {
          key: "slideTilt", name: "Tilt in a slide", hint: "How far the picture leans over. 0: it stays level.",
          unit: "°", min: 0, max: 6, step: 0.2, code: inView("slideCameraRollDeg"), ...sinceDip(3.2),
          get: () => view.slideCameraRollDeg,
          set: (value) => {
            view.slideCameraRollDeg = value;
          },
        },
        one("softStep", 1, {
          name: "Steps and low tops", hint: "How fast the view settles after a landing on a stair or a high curb. Higher: more direct. Lower: softer.",
          unit: "per s", min: 10, max: 60, step: 1, ...since(23),
        }),
      ],
    },
  ],
  presets: [],
};
