import type * as THREE from "three";
import type { TargetVisualHandle } from "../target-logic";
import type { TargetStore } from "../targets/target-store";
import type { WeaponDefinition } from "../weapons/catalog";
import type { SightId } from "../weapons/sight-choice";
import type { OtherDevice } from "./hands";

/**
 * Aim assist for sticks and thumbs. So far it does nothing: the view turns by
 * what the hand asks for. `PlayerController` calls it in live frames in which
 * a controller or a finger turns the view or walks, never for the mouse.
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

export const assist = {
  step(input: Readonly<AssistInput>, out: AssistOut) {
    out.yaw = out.ownYaw = input.handYaw + input.tiltYaw;
    out.pitch = out.ownPitch = input.handPitch + input.tiltPitch;
  },
  /** After a teleport, a pause, the menu: nothing of before is left. */
  reset() {},
};
