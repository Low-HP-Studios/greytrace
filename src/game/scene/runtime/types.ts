import type * as THREE from "three";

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
  /** In-game teleport (playground areas, course respawns); keeps the view mode. */
  teleportPlayer: (position: THREE.Vector3, yaw: number, pitch?: number) => void;
};
