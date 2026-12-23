import type { WeaponId } from "./weapons/catalog";

/**
 * Dev only: the tuning menu asks for a gun in the hands. GameRoot puts it into
 * the loadout (`carry`), and the frame loop draws it as soon as it is carried.
 */
export const gunRequest: { wanted: WeaponId | null; carry: (gun: WeaponId) => void } = {
  wanted: null,
  carry: () => undefined,
};

export function requestGun(gun: WeaponId) {
  gunRequest.wanted = gun;
  gunRequest.carry(gun);
}
