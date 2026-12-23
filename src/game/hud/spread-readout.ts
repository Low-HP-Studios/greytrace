import { MathUtils } from "three";
import { registerProbeSource } from "../scene/runtime/behaviour-probe";

/**
 * Shows the gun's real spread around the point of aim. It changes every frame
 * while moving or firing, so it goes straight into CSS variables on one HUD
 * element (never React state): `--ch-spread` is the radius in CSS pixels that
 * every shot lands inside, `--ads-spread-cue` how visible the ADS ticks are.
 */

/** Share of the screen height the radius may reach. */
const MAX_RADIUS = 0.4;
/** Opens at once, closes a little softer (1/s). */
const OPEN_RATE = 60;
const CLOSE_RATE = 22;
/** Extra spread (degrees over a still, aimed shot) where the ADS ticks appear / are full. */
const CUE_FROM = 0.08;
const CUE_FULL = 0.35;

const DEG = Math.PI / 180;

let element: HTMLElement | null = null;
let radius = 0;
let writtenRadius = -1;
let writtenCue = -1;

// Dev (?behaviour): the exact radius, and what the HUD element was given.
registerProbeSource("hud", "spread", () => ({
  radius,
  shown: element?.style.getPropertyValue("--ch-spread") ?? null,
  cue: element?.style.getPropertyValue("--ads-spread-cue") ?? null,
}));

/** Ref callback for the element that wraps the crosshair and the ADS ticks. */
export function setSpreadElement(next: HTMLElement | null) {
  element = next;
  writtenRadius = -1;
  writtenCue = -1;
}

/**
 * @param coneDegrees largest angle between the aim and a shot right now
 * @param stillDegrees the same for an aimed, unmoving first shot
 * @param aimed the shot has its aimed accuracy
 * @param cameraFov vertical field of view on screen, degrees
 */
export function publishSpread(
  coneDegrees: number,
  stillDegrees: number,
  aimed: boolean,
  cameraFov: number,
  viewHeight: number,
  delta: number,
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
  const cue = aimed
    ? Math.round(MathUtils.smoothstep(coneDegrees - stillDegrees, CUE_FROM, CUE_FULL) * 20) / 20
    : 0;
  if (cue !== writtenCue) {
    writtenCue = cue;
    element.style.setProperty("--ads-spread-cue", String(cue));
  }
}
