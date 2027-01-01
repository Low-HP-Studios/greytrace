import type { WeaponId } from "../../weapons/catalog";
import type { GunWear, HandWear } from "./looking-at";

/** What another page, the store, wants him to look at when he comes to Customize. Nothing of it is worn. */
type Asked = { gun: WeaponId; look: Partial<GunWear> } | { gun?: undefined; look: HandWear };

let asked: Asked | null = null;

export function askToLook(what: Asked) {
  asked = what;
}

/** The gun Customize has to open with, when one was asked for. */
export const getAskedGun = (): WeaponId | null => asked?.gun ?? null;

/** Read when a look begins (use-looking-at.ts); it holds until the page is there, then it is forgotten. */
export const askedOfGun = (gun: WeaponId): Partial<GunWear> | null => asked?.gun === gun ? asked.look : null;
export const askedOfHands = (): Partial<HandWear> | null => asked && !asked.gun ? asked.look : null;

export function forgetAsked() {
  asked = null;
}
