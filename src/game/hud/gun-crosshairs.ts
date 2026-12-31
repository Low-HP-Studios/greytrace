import type { WeaponId } from "../weapons/catalog";

/** The crosshairs that belong to a kind of gun and not to the player (`GunCrosshairs` in Crosshair.tsx). */
export type GunCrosshairShape = "shotgun" | "sniper";

/**
 * Which gun has which. The Grinder's ring closes while it fires and a dot does not show that, but the owner wants the
 * other guns to stay with the player's own crosshair.
 */
const GUN_CROSSHAIRS: Partial<Record<WeaponId, GunCrosshairShape>> = {
  breach: "shotgun",
  pike: "sniper",
  kestrel: "sniper",
};

/** Null: the player's own crosshair, also with empty hands or a knife. */
export const getGunCrosshair = (gun: WeaponId | null): GunCrosshairShape | null =>
  (gun && GUN_CROSSHAIRS[gun]) ?? null;
