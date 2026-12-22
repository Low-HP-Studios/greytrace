import * as THREE from "three";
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
  crouch: { f: 2.7, fr: 2.55, fl: 2.55, r: 2.4, l: 2.4, br: 2.3, bl: 2.3, b: 2.2 },
} as const satisfies {
  jog: Record<MoveDirection, number>;
  sprint: number;
  crouch: Record<MoveDirection, number>;
};

/** Head travel the new peek is authored for (metres; today's camera moves 0.54). */
export const PLANNED_PEEK_TRAVEL = 0.4;

export type LabCommand = {
  /** Unit move direction in the aim frame, or 0 / 0 standing still. */
  right: number;
  forward: number;
  tier: "still" | "jog" | "sprint";
  crouched: boolean;
  /** Peek key: -1 left, 0 none, 1 right. */
  lean: -1 | 0 | 1;
};

export type LabState = {
  id: string;
  label: string;
  group: "Stand" | "Jog" | "Crouch" | "Peek" | "Change";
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
};

const STILL: LabCommand = { right: 0, forward: 0, tier: "still", crouched: false, lean: 0 };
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

const moving = (direction: MoveDirection, tier: "jog" | "sprint", crouched: boolean): LabCommand => ({
  right: DIRECTIONS[direction][0], forward: DIRECTIONS[direction][1], tier, crouched, lean: 0,
});

/** Keys held one after the other: [until seconds, direction or null]. */
type Keys = ReadonlyArray<readonly [number, MoveDirection | null]>;
const CHANGE_AT_S = 1;
const go = (then: MoveDirection | null, first: MoveDirection | null): Keys => [[CHANGE_AT_S, first], [Infinity, then]];

function change(id: string, label: string, keys: Keys, crouched = false, mirror = id): LabState {
  const at = (time: number) => keys.find(([until]) => time < until)![1];
  return {
    id, label, group: "Change", direction: null, duration: SCENE_SECONDS, holdAt: CHANGE_AT_S, mirror,
    command: (time) => {
      const direction = at(time);
      return direction ? moving(direction, "jog", crouched) : { ...STILL, crouched };
    },
    speed: (set, time = 0) => {
      const direction = at(time);
      if (!direction) return 0;
      if (set === "today") return crouched ? TODAY.crouch : TODAY.jog;
      return PLANNED_SPEEDS[crouched ? "crouch" : "jog"][direction];
    },
  };
}
const START_STOP = (direction: MoveDirection): Keys => [[SCENE_PRESS_S, null], [SCENE_RELEASE_S, direction], [Infinity, null]];

export const LAB_STATES: readonly LabState[] = [
  steady("idle", "Idle", "Stand", STILL, none),
  steady("sprint", "Sprint", "Stand", moving("f", "sprint", false),
    (set) => (set === "today" ? TODAY.sprint : PLANNED_SPEEDS.sprint), "f"),
  ...MOVE_DIRECTIONS.map((direction) =>
    steady(`jog-${direction}`, `Jog ${DIRECTION_LABELS[direction]}`, "Jog",
      moving(direction, "jog", false),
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
  change("go-f", "Start and stop, forward", START_STOP("f")),
  change("go-r", "Start and stop, right", START_STOP("r"), false, "go-l"),
  change("go-l", "Start and stop, left", START_STOP("l"), false, "go-r"),
  change("go-b", "Start and stop, back", START_STOP("b")),
  change("crouch-go-r", "Start and stop crouched, right", START_STOP("r"), true),
  change("turn-l-r", "Left, then right", go("r", "l")),
  change("tap-l-r", "Left and right, tapped", [
    [0.4, null], [0.65, "l"], [0.9, "r"], [1.15, "l"], [1.4, "r"], [Infinity, null],
  ]),
  change("turn-f-r", "Forward, then right", go("r", "f")),
  change("turn-f-b", "Forward, then back", go("b", "f")),
  change("turn-r-br", "Right, then back right", go("br", "r")),
  change("turn-bl-l", "Back left, then left", go("l", "bl")),
];

export function getLabState(id: string): LabState {
  const state = LAB_STATES.find((entry) => entry.id === id);
  if (!state) throw new Error(`Unknown lab state "${id}". Known: ${LAB_STATES.map((s) => s.id).join(", ")}`);
  return state;
}

/** Ground velocity asked for at `time`, in the lab's world: aim yaw 0 looks along -Z, right is +X. */
export function groundVelocity(state: LabState, set: SpeedSet, out: THREE.Vector3, time = 0): THREE.Vector3 {
  const command = state.command(time);
  const speed = state.speed(set, time);
  return out.set(command.right * speed, 0, -command.forward * speed);
}
