import { getWeapon, type WeaponId } from "./catalog";
import type { OpticId } from "./optics";
import { getOwnOptic } from "./sight-choice";

/**
 * Where a dot or ring sight sits on a gun that was not made for one, and how
 * far the eye is behind it. A gun's own optic is always right on the model's
 * `socket_optic`. On a gun with a long scope that is far ahead, and so it is on
 * the Lancer and the Breach: there the small window comes further back.
 */
export type OpticPlace = {
  /** Along the rail from `socket_optic`, metres; + is forward. */
  forward: number;
  /** The part it rides on, if that moves. */
  on?: string;
  /** The eye is as far back as with the irons: a pistol is held out in two hands with every sight. */
  eyeAsWithIrons: boolean;
};

const FORWARD: Partial<Record<WeaponId, number>> = {
  // Behind the fingers that let the bolt's knob go.
  lancer: -0.07,
  breach: -0.07,
  tally: -0.04,
  pike: -0.05,
  kestrel: -0.05,
  // On the rear end of the top cover, which opens for a new belt.
  grinder: -0.08,
};
const RIDES_ON: Partial<Record<WeaponId, string>> = { grinder: "part_cover" };

/** Null: on the socket as it is, with the eye where the optic has it. */
export function getOpticPlace(id: WeaponId, optic: OpticId): OpticPlace | null {
  if (optic === getOwnOptic(id)) return null;
  return { forward: FORWARD[id] ?? 0, on: RIDES_ON[id], eyeAsWithIrons: getWeapon(id).slot === "sidearm" };
}
