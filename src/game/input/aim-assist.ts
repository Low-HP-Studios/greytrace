import type * as THREE from "three";
import { AIM_HELP, AimHelp, type HelpInput } from "../../sim/aim/aim-help";
import { HelpTargets } from "../scene/runtime/help-targets";
import type { TargetVisualHandle } from "../target-logic";
import type { TargetStore } from "../targets/target-store";
import type { WeaponDefinition } from "../weapons/catalog";
import type { SightId } from "../weapons/sight-choice";
import { handSettings } from "./hand-settings";
import type { OtherDevice } from "./hands";
import type { AssistStrength } from "./pad/pad-settings";

/**
 * Aim assist for sticks and thumbs, joined to the game. The rules are in
 * `sim/aim/aim-help.ts`, who can be helped onto in `scene/runtime/help-targets.ts`.
 * `PlayerController` calls it in live frames in which a controller or a finger
 * turns the view or walks, never for the mouse. It changes how far the view
 * turns while the player's own thumb turns it; no bullet hears of it.
 */

/** What it knows in one frame. One object, used again: copy what has to last. */
export type AssistInput = {
  /** Seconds of the frame, and game time. */
  dt: number;
  nowMs: number;
  device: OtherDevice;
  /** The camera as it was last drawn, and the player's speed (m/s). */
  eye: THREE.Vector3;
  velocityX: number;
  velocityY: number;
  velocityZ: number;
  /** Where the crosshair points before this frame's turn, with the visual kick (radians). */
  yaw: number;
  pitch: number;
  /** What stick or thumb ask for in this frame, slowed by the sight already (radians). */
  handYaw: number;
  handPitch: number;
  /** The same of the tilt: it is never touched. */
  tiltYaw: number;
  tiltPitch: number;
  /** How far the left stick or the thumb walks, 0 to 1. */
  push: number;
  /** Zoom on screen, that of the sight, how far it is up, and whether it is still on its way. */
  zoom: number;
  sightZoom: number;
  raise: number;
  raising: boolean;
  gun: WeaponDefinition | null;
  sight: SightId;
  /** Game time of the last shot. */
  lastShotMs: number;
};

/** The turn of the view, all of it; and the hand's own part, which alone pays off recoil. */
export type AssistOut = { yaw: number; pitch: number; ownYaw: number; ownPitch: number };

/** The range as the bullets see it. Set by the runtime of the current canvas. */
export type AssistWorld = {
  getMeshes: () => THREE.Object3D[];
  getStore: () => TargetStore;
  getHandles: () => ReadonlyMap<string, TargetVisualHandle>;
};
export const assistWorld: { current: AssistWorld | null } = { current: null };

/** From this zoom on a scope gets the shares `scoped` and `scopedFollow`. */
const SCOPE_FROM = 2.99;
/** A thumb on the glass is not heard of in every frame. After a longer rest (s) it starts anew. */
const LONGEST_REST_S = 0.25;

/** The word of the setting as a number, 0 to 1. */
export const strengthOf = (word: AssistStrength): number => (word === "off" ? 0 : AIM_HELP[word]);

const help = new AimHelp();
const targets = new HelpTargets();
const asked: HelpInput = {
  dt: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, pitch: 0, handYaw: 0, handPitch: 0, gyroYaw: 0, gyroPitch: 0,
  zoom: 1, raising: false, kicking: false, scoped: false, reach: 0, strength: 0, targets: targets.list, count: 0,
};
let lastMs = Number.NEGATIVE_INFINITY;

export const assist = {
  step(input: Readonly<AssistInput>, out: AssistOut) {
    out.yaw = out.ownYaw = input.handYaw + input.tiltYaw;
    out.pitch = out.ownPitch = input.handPitch + input.tiltPitch;
    const { gun, eye, nowMs } = input;
    const { current: world } = assistWorld;
    const strength = strengthOf(handSettings[input.device].assist);
    if (strength <= 0 || !gun || !world || input.dt <= 0) return;

    // Between two calls nothing turned: that time belongs to this one.
    const restS = (nowMs - lastMs) / 1000;
    const goesOn = restS >= 0 && restS <= LONGEST_REST_S;
    if (!goesOn) help.reset();
    lastMs = nowMs;

    asked.dt = goesOn ? Math.max(input.dt, restS) : input.dt;
    asked.x = eye.x;
    asked.y = eye.y;
    asked.z = eye.z;
    asked.vx = input.velocityX;
    asked.vy = input.velocityY;
    asked.vz = input.velocityZ;
    asked.yaw = input.yaw;
    asked.pitch = input.pitch;
    asked.handYaw = input.handYaw;
    asked.handPitch = input.handPitch;
    asked.gyroYaw = input.tiltYaw;
    asked.gyroPitch = input.tiltPitch;
    asked.zoom = input.zoom;
    asked.raising = input.raising;
    asked.kicking = nowMs - input.lastShotMs < AIM_HELP.kickS * 1000;
    asked.scoped = input.sightZoom >= SCOPE_FROM && input.raise > AIM_HELP.scopeUp;
    asked.reach = gun.bestRange[1];
    asked.strength = strength;
    if (asked.scoped && AIM_HELP.scoped <= 0 && AIM_HELP.scopedFollow <= 0) targets.count = 0;
    else targets.find(world, input, asked.reach * AIM_HELP.goneAt);
    asked.count = targets.count;

    const turn = help.step(asked);
    out.yaw += turn.yaw;
    out.pitch += turn.pitch;
    out.ownYaw += turn.ownYaw;
    out.ownPitch += turn.ownPitch;
  },
  /** After a teleport, a pause, the menu: nothing of before is left. */
  reset() {
    lastMs = Number.NEGATIVE_INFINITY;
    help.reset();
    targets.reset();
  },
};
