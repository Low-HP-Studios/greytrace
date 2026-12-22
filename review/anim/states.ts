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
  group: "Stand" | "Jog" | "Crouch" | "Peek";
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
  speed: (set: SpeedSet) => number;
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
];

export function getLabState(id: string): LabState {
  const state = LAB_STATES.find((entry) => entry.id === id);
  if (!state) throw new Error(`Unknown lab state "${id}". Known: ${LAB_STATES.map((s) => s.id).join(", ")}`);
  return state;
}

/** Ground velocity in the lab's world: aim yaw 0 looks along -Z, right is +X. */
export function groundVelocity(state: LabState, set: SpeedSet, out: THREE.Vector3): THREE.Vector3 {
  const command = state.command(0);
  const speed = state.speed(set);
  return out.set(command.right * speed, 0, -command.forward * speed);
}
