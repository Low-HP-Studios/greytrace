import { MOVEMENT_TUNING } from "../../src/game/movement";
import { DEFAULT_MOVEMENT_SETTINGS } from "../../src/game/types";

/**
 * What the character is asked to do, in the player's terms. Every motion
 * (today's clips, the new ones) is driven from these, so both sides of the lab
 * always get the same request at the same moment.
 */
export type MoveDirection = "f" | "fr" | "r" | "br" | "b" | "bl" | "l" | "fl";
export type SpeedSet = "today" | "planned";

const DIAGONAL = Math.SQRT1_2;
/** Unit move direction in the aim frame: [right, forward]. */
const DIRECTIONS: Record<MoveDirection, readonly [number, number]> = {
  f: [0, 1],
  fr: [DIAGONAL, DIAGONAL],
  r: [1, 0],
  br: [DIAGONAL, -DIAGONAL],
  b: [0, -1],
  bl: [-DIAGONAL, -DIAGONAL],
  l: [-1, 0],
  fl: [-DIAGONAL, DIAGONAL],
};
const DIRECTION_LABELS: Record<MoveDirection, string> = {
  f: "forward",
  fr: "forward right",
  r: "right",
  br: "back right",
  b: "back",
  bl: "back left",
  l: "left",
  fl: "forward left",
};
export const MOVE_DIRECTIONS = Object.keys(DIRECTIONS) as MoveDirection[];
const MIRRORED: Record<MoveDirection, MoveDirection> = {
  f: "f", b: "b", r: "l", l: "r", fr: "fl", fl: "fr", br: "bl", bl: "br",
};

/** Same speed in every direction, as the game moves now (m/s). */
const TODAY = {
  jog: MOVEMENT_TUNING.jogSpeed * DEFAULT_MOVEMENT_SETTINGS.rifleJogSpeedScale,
  sprint: MOVEMENT_TUNING.sprintSpeed * DEFAULT_MOVEMENT_SETTINGS.rifleRunSpeedScale,
  crouch: MOVEMENT_TUNING.jogSpeed * DEFAULT_MOVEMENT_SETTINGS.crouchSpeedScale,
  walk: MOVEMENT_TUNING.jogSpeed * DEFAULT_MOVEMENT_SETTINGS.rifleWalkSpeedScale,
};

/**
 * The speeds the new motion is authored for (m/s). Forward jog and sprint stay;
 * sideways and backward are the owner's slower values. Diagonals are the point
 * between the two on the ellipse through them, rounded to 0.1. Crouch walking
 * is slowed by the same shares.
 */
export const PLANNED_SPEEDS = {
  jog: { f: 5.6, fr: 5.3, fl: 5.3, r: 5.0, l: 5.0, br: 4.7, bl: 4.7, b: 4.5 },
  sprint: 8.6,
  /** The walk key, in every direction. */
  walk: TODAY.walk,
  /** Aiming slows the jog to this share: a proposal, the game does not slow yet. */
  aimShare: 0.6,
  crouch: { f: 2.7, fr: 2.55, fl: 2.55, r: 2.4, l: 2.4, br: 2.3, bl: 2.3, b: 2.2 },
} as const satisfies {
  jog: Record<MoveDirection, number>;
  sprint: number;
  walk: number;
  aimShare: number;
  crouch: Record<MoveDirection, number>;
};

/** Head travel the new peek is authored for (metres; today's camera moves 0.54). */
export const PLANNED_PEEK_TRAVEL = 0.4;

export type LabCommand = {
  /** Unit move direction in the aim frame, or 0 / 0 standing still. */
  right: number;
  forward: number;
  tier: "still" | "walk" | "jog" | "sprint";
  /** Crouch key: in a fast run it starts a slide, as in the game. */
  crouched: boolean;
  /** Peek key: -1 left, 0 none, 1 right. */
  lean: -1 | 0 | 1;
  /** Aiming down the sights. */
  aiming: boolean;
  /** Jump key. */
  jump: boolean;
  /** Where the player looks, radians in the world, + left. */
  aimYaw: number;
  /** Height of the ground under the player, metres: a drop is a ledge walked off. */
  ground: number;
};

export type LabState = {
  id: string;
  label: string;
  group: "Stand" | "Jog" | "Crouch" | "Peek" | "Walk" | "Aim" | "Change" | "Turn" | "Air" | "Slide" | "Random";
  direction: MoveDirection | null;
  /**
   * null: one steady state that repeats with the motion's own cycle.
   * Otherwise a short scene of this many seconds (key down, hold, key up).
   */
  duration: number | null;
  /** When the scene is fully in its pose (peeks and the crouch), seconds. */
  holdAt: number;
  /** The state that is this one mirrored left to right. */
  mirror: string;
  command: (time: number) => LabCommand;
  /** Of a scene that moves: the speed asked for at `time`; the body gets there as fast as in the game. */
  speed: (set: SpeedSet, time?: number) => number;
  /** The lab does not play today's clips for this one. */
  newOnly?: boolean;
};

const STILL: LabCommand = {
  right: 0, forward: 0, tier: "still", crouched: false, lean: 0, aiming: false, jump: false, aimYaw: 0, ground: 0,
};
/** Scenes: the key goes down here ... */
export const SCENE_PRESS_S = 0.2;
/** ... and up here. */
export const SCENE_RELEASE_S = 1.1;
const SCENE_SECONDS = 2;
const pressed = (time: number) => time >= SCENE_PRESS_S && time < SCENE_RELEASE_S;
const none = () => 0;

function steady(
  id: string,
  label: string,
  group: LabState["group"],
  command: LabCommand,
  speed: LabState["speed"],
  direction: MoveDirection | null = null,
  mirror = id,
): LabState {
  return {
    id, label, group, direction, duration: null, holdAt: 0, mirror, command: () => command, speed,
  };
}

function scene(
  id: string,
  label: string,
  group: LabState["group"],
  mirror: string,
  command: LabState["command"],
): LabState {
  return {
    id, label, group, direction: null, duration: SCENE_SECONDS, holdAt: SCENE_RELEASE_S - 0.05,
    mirror, command, speed: none,
  };
}

type MovingTier = Exclude<LabCommand["tier"], "still">;
const moving = (direction: MoveDirection, tier: MovingTier, crouched = false): LabCommand => ({
  ...STILL, right: DIRECTIONS[direction][0], forward: DIRECTIONS[direction][1], tier, crouched,
});

/** Keys held until `until` seconds. What is left out is not pressed. */
type Keys = {
  until: number;
  go?: MoveDirection | null;
  tier?: MovingTier;
  crouched?: boolean;
  lean?: LabCommand["lean"];
  aiming?: boolean;
  jump?: boolean;
  /** Radians a second, + left. */
  turn?: number;
  ground?: number;
};

/** The speed for a direction and tier. */
function speedOf(set: SpeedSet, direction: MoveDirection, { tier, crouched, aiming }: LabCommand): number {
  if (tier === "walk" && !crouched) return TODAY.walk;
  if (set === "today") return crouched ? TODAY.crouch : tier === "sprint" ? TODAY.sprint : TODAY.jog;
  if (crouched) return PLANNED_SPEEDS.crouch[direction];
  if (tier === "sprint") return PLANNED_SPEEDS.sprint;
  return PLANNED_SPEEDS.jog[direction] * (aiming ? PLANNED_SPEEDS.aimShare : 1);
}

function script(
  id: string,
  label: string,
  group: LabState["group"],
  keys: readonly Keys[],
  options: { seconds?: number; mirror?: string; holdAt?: number; newOnly?: boolean } = {},
): LabState {
  const at = (time: number) => keys.find(({ until }) => time < until) ?? keys[keys.length - 1];
  const yawAt = (time: number) => {
    let yaw = 0;
    let from = 0;
    for (const { until, turn = 0 } of keys) {
      yaw += turn * Math.max(0, Math.min(time, until) - from);
      from = until;
      if (time < until) break;
    }
    return yaw;
  };
  const command = (time: number): LabCommand => {
    const { go = null, tier = "jog", crouched = false, lean = 0, aiming = false, jump = false, ground = 0 } = at(time);
    const base = go ? moving(go, tier, crouched) : { ...STILL, crouched };
    return { ...base, lean, aiming, jump, ground, aimYaw: yawAt(time) };
  };
  return {
    id, label, group, direction: null, duration: options.seconds ?? SCENE_SECONDS, holdAt: options.holdAt ?? CHANGE_AT_S,
    mirror: options.mirror ?? id, command, newOnly: options.newOnly,
    speed: (set, time = 0) => {
      const { go } = at(time);
      return go ? speedOf(set, go, command(time)) : 0;
    },
  };
}

const CHANGE_AT_S = 1;
const go = (then: MoveDirection | null, first: MoveDirection | null): Keys[] =>
  [{ until: CHANGE_AT_S, go: first }, { until: Infinity, go: then }];
const startStop = (direction: MoveDirection, keys: Omit<Keys, "until" | "go"> = {}): Keys[] => [
  { ...keys, until: SCENE_PRESS_S, go: null }, { ...keys, until: SCENE_RELEASE_S, go: direction },
  { ...keys, until: Infinity, go: null },
];
const crouching = (keys: Keys[]): Keys[] => keys.map((entry) => ({ ...entry, crouched: true }));

const TURN_AT_S = 0.2;
const turning = (angle: number, seconds: number): Keys[] =>
  [{ until: TURN_AT_S }, { until: TURN_AT_S + seconds, turn: angle / seconds }, { until: Infinity }];
const jumping = (direction: MoveDirection | null, tier: MovingTier = "jog"): Keys[] => [
  { until: 0.2, go: direction, tier }, { until: 0.4, go: direction, tier, jump: true }, { until: Infinity, go: direction, tier },
];
const dropping = (height: number): Keys[] =>
  [{ until: 0.2, go: "f", ground: height }, { until: Infinity, go: "f" }];
/** Sprint, slide, and what comes after it: a slide ends by itself or when the key is let go. */
const sliding = (then: MoveDirection | null, held: boolean): Keys[] => [
  { until: 0.4, go: "f", tier: "sprint" }, { until: 1.1, go: "f", tier: "sprint", crouched: true },
  { until: Infinity, go: then, crouched: held },
];

/** Strafing, and turning at an even rate from the jump on. */
const tracking = (direction: MoveDirection, turn: number, at: number): Keys[] => [
  { until: at, go: direction }, { until: at + 0.1, go: direction, jump: true, turn }, { until: Infinity, go: direction, turn },
];
/** Scenes whose key can fall at another moment of the step: `walk-jog@0.35` changes at 0.35 s instead of the first of these. */
type TimedScene = { at: number; label: string; group: LabState["group"]; seconds?: number; keys: (at: number) => Keys[] };
const TIMED_SCENES: Record<string, TimedScene> = {
  "slide-cut": {
    at: 0.8, label: "Slide, let go while fast", group: "Slide",
    keys: (at) => [
      { until: 0.4, go: "f", tier: "sprint" }, { until: at, go: "f", tier: "sprint", crouched: true },
      { until: Infinity, go: "f", tier: "sprint" },
    ],
  },
  "slide-cut-stop": {
    at: 0.8, label: "Slide, let go of everything", group: "Slide",
    keys: (at) => [{ until: 0.4, go: "f", tier: "sprint" }, { until: at, go: "f", tier: "sprint", crouched: true }, { until: Infinity }],
  },
  "slide-cut-back": {
    at: 0.8, label: "Slide, let go and turn back", group: "Slide",
    keys: (at) => [
      { until: 0.4, go: "f", tier: "sprint" }, { until: at, go: "f", tier: "sprint", crouched: true }, { until: Infinity, go: "b" },
    ],
  },
  "slide-jump-crouch": {
    at: 0.8, label: "Slide, jump and land crouched", group: "Slide", seconds: 2.4,
    keys: (at) => [
      { until: 0.4, go: "f", tier: "sprint" }, { until: at, go: "f", tier: "sprint", crouched: true },
      { until: at + 0.1, go: "f", tier: "sprint", crouched: true, jump: true }, { until: Infinity, go: "f", crouched: true },
    ],
  },
  "walk-jog": {
    at: 0.8, label: "Walk, then jog", group: "Walk",
    keys: (at) => [{ until: at, go: "f", tier: "walk" }, { until: Infinity, go: "f" }],
  },
  "walk-jog-r": {
    at: 0.8, label: "Walk, then jog, right", group: "Walk",
    keys: (at) => [{ until: at, go: "r", tier: "walk" }, { until: Infinity, go: "r" }],
  },
  "walk-sprint": {
    at: 0.8, label: "Walk, then sprint", group: "Walk",
    keys: (at) => [{ until: at, go: "f", tier: "walk" }, { until: Infinity, go: "f", tier: "sprint" }],
  },
  // Going right the target drifts left.
  "jump-track-r": {
    at: 0.4, label: "Jump right, eyes on a target", group: "Air", seconds: 1.6, keys: (at) => tracking("r", 2.5, at),
  },
  "jump-track-l": {
    at: 0.4, label: "Jump left, eyes on a target", group: "Air", seconds: 1.6, keys: (at) => tracking("l", -2.5, at),
  },
  "jump-round": {
    at: 0.4, label: "Jump, jogging, and turn round in the air", group: "Air", seconds: 1.6,
    keys: (at) => [
      { until: at, go: "f" }, { until: at + 0.1, go: "f", jump: true }, { until: at + 0.15, go: "f" },
      { until: at + 0.45, go: "f", turn: Math.PI / 0.3 }, { until: Infinity, go: "f" },
    ],
  },
};

function timedScene(name: string, at: number | null): LabState {
  const { at: usual, label, group, seconds, keys } = TIMED_SCENES[name];
  return script(at === null ? name : `${name}@${at}`, label, group, keys(at ?? usual), { seconds, newOnly: group !== "Walk" });
}

/** Numbers in 0..1 that are the same for the same seed (mulberry32). */
function randomNumbers(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Which keys a random scene presses. */
type RandomKind = "stand" | "crouch" | "mixed" | "all";
const RANDOM_SECONDS = 20;
const RANDOM_LABELS: Record<RandomKind, string> = {
  stand: "Random keys, standing", crouch: "Random keys, crouched", mixed: "Random keys, crouch and peek mixed in",
  all: "Random keys, everything",
};

/** Keys at random, some much quicker than a person's: `random-all@7` is another run of `random-all`. */
function randomScene(kind: RandomKind, seed: number | null): LabState {
  const random = randomNumbers((seed ?? 1) * 7919 + kind.length);
  const chance = (share: number) => random() < share;
  const keys: Keys[] = [];
  let time = 0;
  while (time < RANDOM_SECONDS) {
    time += 0.06 + random() * random() * 1.1;
    const direction = chance(0.2) ? null : MOVE_DIRECTIONS[Math.floor(random() * MOVE_DIRECTIONS.length)];
    const everything = kind === "all";
    const crouched = kind === "crouch" || ((kind === "mixed" || everything) && chance(0.25));
    const free = everything && !crouched;
    const sprint = free && chance(0.35);
    const flick = chance(0.2) ? 9 : 2.5;
    keys.push({
      until: time, crouched,
      go: sprint ? "f" : direction,
      tier: sprint ? "sprint" : free && chance(0.15) ? "walk" : "jog",
      lean: kind !== "stand" && kind !== "crouch" && !sprint && chance(0.2) ? (chance(0.5) ? 1 : -1) : 0,
      aiming: everything && !sprint && chance(0.3),
      jump: free && chance(0.25),
      turn: everything && chance(0.5) ? (random() * 2 - 1) * flick : 0,
    });
  }
  const id = seed === null ? `random-${kind}` : `random-${kind}@${seed}`;
  return script(id, RANDOM_LABELS[kind], "Random", keys, { seconds: RANDOM_SECONDS, newOnly: kind === "all" });
}

export const LAB_STATES: readonly LabState[] = [
  steady("idle", "Idle", "Stand", STILL, none),
  steady("sprint", "Sprint", "Stand", moving("f", "sprint"),
    (set) => (set === "today" ? TODAY.sprint : PLANNED_SPEEDS.sprint), "f"),
  ...MOVE_DIRECTIONS.map((direction) =>
    steady(`jog-${direction}`, `Jog ${DIRECTION_LABELS[direction]}`, "Jog",
      moving(direction, "jog"),
      (set) => (set === "today" ? TODAY.jog : PLANNED_SPEEDS.jog[direction]),
      direction, `jog-${MIRRORED[direction]}`)),
  steady("crouch-idle", "Crouch idle", "Crouch", { ...STILL, crouched: true }, none),
  scene("crouch-in-out", "Crouch down and up", "Crouch", "crouch-in-out",
    (time) => ({ ...STILL, crouched: pressed(time) })),
  ...MOVE_DIRECTIONS.map((direction) =>
    steady(`crouch-${direction}`, `Crouch walk ${DIRECTION_LABELS[direction]}`, "Crouch",
      moving(direction, "jog", true),
      (set) => (set === "today" ? TODAY.crouch : PLANNED_SPEEDS.crouch[direction]),
      direction, `crouch-${MIRRORED[direction]}`)),
  scene("peek-l", "Peek left", "Peek", "peek-r",
    (time) => ({ ...STILL, lean: pressed(time) ? -1 : 0 })),
  scene("peek-r", "Peek right", "Peek", "peek-l",
    (time) => ({ ...STILL, lean: pressed(time) ? 1 : 0 })),
  scene("crouch-peek-l", "Crouched peek left", "Peek", "crouch-peek-r",
    (time) => ({ ...STILL, crouched: true, lean: pressed(time) ? -1 : 0 })),
  scene("crouch-peek-r", "Crouched peek right", "Peek", "crouch-peek-l",
    (time) => ({ ...STILL, crouched: true, lean: pressed(time) ? 1 : 0 })),
  script("go-f", "Start and stop, forward", "Change", startStop("f")),
  script("go-r", "Start and stop, right", "Change", startStop("r"), { mirror: "go-l" }),
  script("go-l", "Start and stop, left", "Change", startStop("l"), { mirror: "go-r" }),
  script("go-b", "Start and stop, back", "Change", startStop("b")),
  script("go-sprint", "Start and stop, sprinting", "Change", startStop("f", { tier: "sprint" })),
  script("crouch-go-r", "Start and stop crouched, right", "Change", crouching(startStop("r"))),
  script("turn-l-r", "Left, then right", "Change", go("r", "l")),
  script("tap-l-r", "Left and right, tapped", "Change", [
    { until: 0.4 }, { until: 0.65, go: "l" }, { until: 0.9, go: "r" }, { until: 1.15, go: "l" },
    { until: 1.4, go: "r" }, { until: Infinity },
  ]),
  script("turn-f-r", "Forward, then right", "Change", go("r", "f")),
  script("turn-f-b", "Forward, then back", "Change", go("b", "f")),
  script("turn-r-br", "Right, then back right", "Change", go("br", "r")),
  script("turn-bl-l", "Back left, then left", "Change", go("l", "bl")),
  script("crouch-turn-b-fl", "Crouched, back, then forward left", "Change", [
    { until: 0.5, go: "b", crouched: true }, { until: Infinity, go: "fl", crouched: true },
  ]),
  script("jog-sprint-jog", "Jog, sprint, jog", "Change", [
    { until: 0.6, go: "f" }, { until: 1.5, go: "f", tier: "sprint" }, { until: Infinity, go: "f" },
  ], { seconds: 2.4 }),
  script("jog-crouch-jog", "Jog, crouch walk, jog", "Change", [
    { until: 0.6, go: "f" }, { until: 1.5, go: "f", crouched: true }, { until: Infinity, go: "f" },
  ], { seconds: 2.4 }),
  ...MOVE_DIRECTIONS.map((direction) =>
    steady(`walk-${direction}`, `Walk ${DIRECTION_LABELS[direction]}`, "Walk", moving(direction, "walk"),
      () => TODAY.walk, direction, `walk-${MIRRORED[direction]}`)),
  script("go-walk", "Start and stop, walking", "Walk", startStop("f", { tier: "walk" })),
  script("walk-jog-walk", "Walk, jog, walk", "Walk", [
    { until: 0.8, go: "f", tier: "walk" }, { until: 1.6, go: "f" }, { until: Infinity, go: "f", tier: "walk" },
  ], { seconds: 2.8 }),
  steady("aim-idle", "Aiming, standing", "Aim", { ...STILL, aiming: true }, none),
  ...(["f", "r", "l", "b"] as const).map((direction) =>
    steady(`aim-${direction}`, `Aiming, ${DIRECTION_LABELS[direction]}`, "Aim",
      { ...moving(direction, "jog"), aiming: true },
      (set) => (set === "today" ? TODAY.jog : PLANNED_SPEEDS.jog[direction] * PLANNED_SPEEDS.aimShare),
      direction, `aim-${MIRRORED[direction]}`)),
  script("aim-in-out", "Gun up and down", "Aim", [
    { until: SCENE_PRESS_S }, { until: SCENE_RELEASE_S, aiming: true }, { until: Infinity },
  ]),
  script("aim-sprint", "Sprint, then aim", "Aim", [
    { until: 0.7, go: "f", tier: "sprint" }, { until: Infinity, go: "f", aiming: true },
  ]),
  script("turn-90-l", "Quarter turn left", "Turn", turning(Math.PI / 2, 0.3), { seconds: 1.6, mirror: "turn-90-r" }),
  script("turn-90-r", "Quarter turn right", "Turn", turning(-Math.PI / 2, 0.3), { seconds: 1.6, mirror: "turn-90-l" }),
  script("turn-30-l", "Small turn left", "Turn", turning(Math.PI / 6, 0.2), { seconds: 1.6 }),
  script("turn-180", "Flick round", "Turn", turning(Math.PI, 0.16), { seconds: 1.6 }),
  script("turn-slow", "Turning on and on, slowly", "Turn", [{ until: Infinity, turn: 1.4 }], { seconds: 4 }),
  script("turn-fast", "Turning on and on, fast", "Turn", [{ until: Infinity, turn: 5 }], { seconds: 3 }),
  script("turn-crouch", "Quarter turn, crouched", "Turn", crouching(turning(Math.PI / 2, 0.3)), { seconds: 1.6 }),
  script("turn-jog", "Jogging round a corner", "Turn", [
    { until: 0.5, go: "f" }, { until: 1.1, go: "f", turn: Math.PI / 1.2 }, { until: Infinity, go: "f" },
  ]),
  script("jump", "Jump, standing", "Air", jumping(null), { seconds: 1.6, holdAt: 0.5 }),
  script("jump-jog", "Jump, jogging", "Air", jumping("f"), { seconds: 1.6, holdAt: 0.5 }),
  script("jump-sprint", "Jump, sprinting", "Air", jumping("f", "sprint"), { seconds: 1.6, holdAt: 0.5 }),
  script("jump-r", "Jump, going right", "Air", jumping("r"), { seconds: 1.6, holdAt: 0.5 }),
  script("jump-b", "Jump, going back", "Air", jumping("b"), { seconds: 1.6, holdAt: 0.5 }),
  script("jump-stop", "Jump, jogging, and stop", "Air", [
    { until: 0.2, go: "f" }, { until: 0.4, go: "f", jump: true }, { until: Infinity },
  ], { seconds: 1.8, holdAt: 0.5 }),
  script("drop-1", "Off a ledge of 1 m", "Air", dropping(1), { seconds: 1.6, holdAt: 0.45, newOnly: true }),
  script("drop-3", "Off a ledge of 3 m", "Air", dropping(3), { seconds: 1.8, holdAt: 0.6, newOnly: true }),
  script("drop-3-still", "Off a ledge of 3 m, and stand", "Air", [
    { until: 0.2, go: "f", ground: 3 }, { until: Infinity },
  ], { seconds: 1.8, holdAt: 0.6, newOnly: true }),
  script("slide-crouch", "Slide, then crouched on", "Slide", sliding("f", true), { seconds: 2.6, holdAt: 0.8 }),
  script("slide-stop", "Slide, then crouched", "Slide", sliding(null, true), { seconds: 2.6, holdAt: 0.8 }),
  script("slide-jog", "Slide, then jog", "Slide", sliding("f", false), { seconds: 2, holdAt: 0.8 }),
  script("slide-jump", "Slide, then jump", "Slide", [
    { until: 0.4, go: "f", tier: "sprint" }, { until: 0.9, go: "f", tier: "sprint", crouched: true },
    { until: Infinity, go: "f", jump: true },
  ], { seconds: 2, holdAt: 0.8 }),
  ...Object.keys(TIMED_SCENES).map((name) => timedScene(name, null)),
  ...(["stand", "crouch", "mixed", "all"] as const).map((kind) => randomScene(kind, null)),
];

/** The same object for the same id: rigs and recordings are kept by it. */
const seededStates = new Map<string, LabState>();
function seeded(id: string, make: () => LabState): LabState {
  const state = seededStates.get(id) ?? make();
  seededStates.set(id, state);
  return state;
}

export function getLabState(id: string): LabState {
  const [, kind, seed] = /^random-(\w+)@(\d+)$/.exec(id) ?? [];
  if (kind && kind in RANDOM_LABELS) return seeded(id, () => randomScene(kind as RandomKind, Number(seed)));
  const [, name, at] = /^([\w-]+)@([\d.]+)$/.exec(id) ?? [];
  if (name && name in TIMED_SCENES) return seeded(id, () => timedScene(name, Number(at)));
  const state = LAB_STATES.find((entry) => entry.id === id);
  if (!state) throw new Error(`Unknown lab state "${id}". Known: ${LAB_STATES.map((s) => s.id).join(", ")}`);
  return state;
}
