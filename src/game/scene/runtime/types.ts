import type * as THREE from "three";
import type { MovementDriver } from "../../movement-driver";
import type { WeaponSlotId } from "../../Weapon";
import type { WeaponId } from "../../weapons/catalog";

export type HitMarkerKind = "body" | "head" | "kill";
export type AimingState = {
  ads: boolean;
  firstPerson: boolean;
  /** Looking through a magnified optic drawn in the scene (not the sniper overlay). */
  scoped: boolean;
};

export type GameplayRuntimeHandle = {
  requestPointerLock: () => Promise<boolean>;
  releasePointerLock: () => void;
  resetForMenu: () => void;
  /** Player feet position (live object: copy what you keep); null before the controller exists. */
  getPlayerPosition: () => THREE.Vector3 | null;
  /** What moves the player; null before the controller exists. */
  getMover: () => MovementDriver | null;
  /** In-game teleport (scripts of the movement lab); keeps the view mode. */
  teleportPlayer: (position: THREE.Vector3, yaw: number, pitch?: number) => void;
  /** Takes the slot's gun in hand; with `gunId` that gun, which replaces it. */
  takeInHand: (slot: WeaponSlotId, gunId?: WeaponId) => void;
  /** For the start of a challenge: this slot's gun in hand, both guns full, no bullet in the air. */
  readyGuns: (slot: WeaponSlotId) => void;
  /** The slot's gun is up and could fire. */
  isGunUp: (slot: WeaponSlotId) => boolean;
  /** As if the button was let go, and pressed no more until the next press. */
  cancelTrigger: () => void;
  /** The slot in the hands, or on its way there; null with empty hands. */
  getSlotInHand: () => WeaponSlotId | null;
};
