import type { WeaponId } from "./weapons/catalog";

/** Dev only: how the tuning menu puts a gun in the hands. GameRoot fills it in, the same way as the gun rack. */
export const gunRequest: { take: (gun: WeaponId) => void } = { take: () => undefined };
