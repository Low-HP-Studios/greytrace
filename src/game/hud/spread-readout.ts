import { MathUtils } from "three";
import { registerProbeSource } from "../scene/runtime/behaviour-probe";

/**
 * Shows the ring every hip shot lands in. It closes while the sight comes up,
 * so it goes straight into CSS variables on one HUD element (never React
 * state): `--ch-spread` is its radius in CSS pixels, `--ch-shown` how visible
 * the crosshair is. It is gone when the sight is in place and the shot exact.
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
let radius = 0;
let writtenRadius = -1;
let writtenShown = -1;
let writtenAway = false;

// Dev (?behaviour): the exact radius, and what the HUD element was given.
registerProbeSource("hud", "spread", () => ({
  radius,
  shown: element?.style.getPropertyValue("--ch-spread") ?? null,
  crosshair: element?.style.getPropertyValue("--ch-shown") ?? null,
}));

/** Ref callback for the element that wraps the crosshair. */
export function setSpreadElement(next: HTMLElement | null) {
  element = next;
  writtenRadius = -1;
  writtenShown = -1;
  writtenAway = false;
}

/**
 * @param coneDegrees largest angle between the aim and a shot right now
 * @param raised how far the sight is up, 1: in place
 * @param cameraFov vertical field of view on screen, degrees
 * @param away how far the view is turned away from the aim (radians): hit marks and numbers go too, they would stand
 *   on something else (`data-away`, App.css)
 */
export function publishSpread(
  coneDegrees: number,
  raised: number,
  cameraFov: number,
  viewHeight: number,
  delta: number,
  away = 0,
) {
  if (!element) return;
  const target = Math.min(
    MAX_RADIUS,
    Math.tan(coneDegrees * DEG) / (2 * Math.tan((cameraFov * DEG) / 2)),
  ) * viewHeight;
  radius = MathUtils.damp(radius, target, target > radius ? OPEN_RATE : CLOSE_RATE, delta);
  if (Math.abs(radius - writtenRadius) >= 0.25) {
    writtenRadius = radius;
    element.style.setProperty("--ch-spread", radius.toFixed(1));
  }
  const onAim = away === 0 ? 1 : MathUtils.clamp(1 - away / AWAY_BY, 0, 1);
  const shown = Math.round(MathUtils.clamp((1 - raised) / FADE_FROM, 0, 1) * onAim * 20) / 20;
  if (shown !== writtenShown) {
    writtenShown = shown;
    element.style.setProperty("--ch-shown", String(shown));
  }
  if ((onAim === 0) !== writtenAway) {
    writtenAway = onAim === 0;
    element.parentElement?.toggleAttribute("data-away", writtenAway);
  }
}
