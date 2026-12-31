import { MathUtils } from "three";
import { registerProbeSource } from "../scene/runtime/behaviour-probe";
import type { WeaponId } from "../weapons/catalog";
import { getGunCrosshair, type GunCrosshairShape } from "./gun-crosshairs";

/**
 * Shows the ring every hip shot lands in. It closes while the sight comes up,
 * so it goes straight into CSS variables on one HUD element (never React
 * state): `--ch-spread` is its radius in CSS pixels, `--ch-shown` how visible
 * the crosshair is. It is gone when the sight is in place and the shot exact.
 * `data-shape` names the crosshair of the gun in the picture, if it has its own
 * (gun-crosshairs.ts): shape and size change in the same frame as the gun.
 */

/** Share of the screen height the radius may reach. */
const MAX_RADIUS = 0.4;
/** Opens at once, closes a little softer (1/s). */
const OPEN_RATE = 60;
const CLOSE_RATE = 22;
/** The crosshair starts to fade when this share of the raise is left. */
const FADE_FROM = 0.4;
/** Looking round it goes over this angle: the shots do not go to the middle of the picture any more (radians). */
const AWAY_BY = 0.05;

const DEG = Math.PI / 180;

let element: HTMLElement | null = null;
let shape: GunCrosshairShape | null = null;
let radius = 0;
let shown = 1;
/** The size belongs to another crosshair: the next one is taken as it is, not eased to. */
let isFresh = true;
let writtenRadius = -1;
let writtenAway = false;

// Dev (?behaviour): the exact radius, and what the HUD element was given.
registerProbeSource("hud", "spread", () => ({
  shape,
  radius,
  shown: element?.style.getPropertyValue("--ch-spread") ?? null,
  crosshair: element?.style.getPropertyValue("--ch-shown") ?? null,
}));

/** Ref callback for the element that wraps the crosshair. A new one starts with what is true now, not with a guess. */
export function setSpreadElement(next: HTMLElement | null) {
  element = next;
  writtenAway = false;
  // Still there if he looked round as the last one went: nothing would take it off again.
  next?.parentElement?.removeAttribute("data-away");
  writeShape();
  writeRadius();
  writeShown();
}

function writeShape() {
  if (shape) element?.setAttribute("data-shape", shape);
  else element?.removeAttribute("data-shape");
}

function writeRadius() {
  writtenRadius = radius;
  element?.style.setProperty("--ch-spread", radius.toFixed(1));
}

function writeShown() {
  element?.style.setProperty("--ch-shown", String(shown));
}

/** In the menu no frame runs: names the crosshair of this gun for play. It shows from the first frame that knows its size. */
export function showCrosshairAhead(gun: WeaponId | null) {
  shape = getGunCrosshair(gun);
  isFresh = true;
  shown = 0;
  writeShape();
  writeShown();
}

/** Radius of a cone on the screen, in the unit of `viewHeight`. */
export const coneRadius = (coneDegrees: number, cameraFov: number, viewHeight: number) =>
  Math.min(MAX_RADIUS, Math.tan(coneDegrees * DEG) / (2 * Math.tan((cameraFov * DEG) / 2))) * viewHeight;

/**
 * @param gun the gun in the picture, null: empty hands or a knife
 * @param coneDegrees largest angle between the aim and a shot right now
 * @param raised how far the sight is up, 1: in place
 * @param cameraFov vertical field of view on screen, degrees
 * @param away how far the view is turned away from the aim (radians): hit marks and numbers go too, they would stand
 *   on something else (`data-away`, App.css)
 */
export function publishSpread(
  gun: WeaponId | null,
  coneDegrees: number,
  raised: number,
  cameraFov: number,
  viewHeight: number,
  delta: number,
  away = 0,
) {
  const nextShape = getGunCrosshair(gun);
  if (nextShape !== shape) {
    shape = nextShape;
    // With the guns' own ones off the same lines stay, and move to the new ring as they always did.
    isFresh = !element || element.classList.contains("has-special");
    writeShape();
  }
  const target = coneRadius(coneDegrees, cameraFov, viewHeight);
  radius = isFresh ? target : MathUtils.damp(radius, target, target > radius ? OPEN_RATE : CLOSE_RATE, delta);
  isFresh = false;
  if (Math.abs(radius - writtenRadius) >= 0.25) writeRadius();
  const onAim = away === 0 ? 1 : MathUtils.clamp(1 - away / AWAY_BY, 0, 1);
  const nextShown = Math.round(MathUtils.clamp((1 - raised) / FADE_FROM, 0, 1) * onAim * 20) / 20;
  if (nextShown !== shown) {
    shown = nextShown;
    writeShown();
  }
  if (!element) return;
  if ((onAim === 0) !== writtenAway) {
    writtenAway = onAim === 0;
    element.parentElement?.toggleAttribute("data-away", writtenAway);
  }
}
