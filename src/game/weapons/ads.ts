/**
 * Aiming down sights: how the gun comes up and what a sight's zoom does to the
 * field of view. One number says how far the sight is up: 0 at the hip, exactly
 * 1 when it is in place. Everything that moves with the raise goes by it (gun,
 * zoom, hip ring, third-person camera), and at 1 the shot is exact.
 *
 * Zoom is relative to the player's own hip field of view: at zoom z everything
 * on screen is z times as large as from the hip, whatever the FOV setting.
 */

import { DEFAULT_FOV } from "../settings/view-size";

/** The way down, the same for every gun that does not name its own. */
export const LOWER_MS = 160;

/**
 * Only looks: from this far into the raise the flash and tracers have their
 * aimed form. The shot is exact at 1, not here.
 */
export const ADS_READY_T = 0.85;

/** Time from one zoom step of a scope to twice that. */
const ZOOM_STEP_MS = 120;

/** From this zoom on a sight is a scope, whose picture grows only once the glass is near the eye. */
const SCOPE_MIN_ZOOM = 2;
/** So far into the raise a scope starts to zoom. */
const SCOPE_ZOOM_FROM = 0.35;

const DEG = Math.PI / 180;

/** Vertical field of view (degrees) at `zoom`, for a hip field of view. */
export function zoomedFov(hipFov: number, zoom: number): number {
  return (2 * Math.atan(Math.tan((hipFov * DEG) / 2) / zoom)) / DEG;
}

/**
 * The zoom of the picture with a sight of `zoom` raised this far. It goes by the
 * raise alone, so gun, picture and mouse speed arrive together and nothing is
 * left to creep in at the end.
 */
export function zoomAt(zoom: number, raised: number): number {
  if (zoom < SCOPE_MIN_ZOOM) return zoom ** raised;
  const x = Math.min(1, Math.max(0, (raised - SCOPE_ZOOM_FROM) / (1 - SCOPE_ZOOM_FROM)));
  return zoom ** (x * x * (3 - 2 * x));
}

/**
 * How much larger the gun is drawn from the hip than the camera would draw it,
 * so that it keeps its size and place on the screen in every field of view the
 * player chooses: as if he had left it at `DEFAULT_FOV`. `hipFov` is the live
 * one; what a slide adds to it the gun goes along with, as ever. (It is smaller
 * than chosen while play eases in from the menu.)
 */
export function hipGunScale(hipFov: number, chosenFov: number): number {
  if (chosenFov === DEFAULT_FOV) return 1;
  const slide = Math.max(0, hipFov - chosenFov);
  return Math.tan((hipFov * DEG) / 2) / Math.tan(((DEFAULT_FOV + slide) * DEG) / 2);
}

/**
 * How much smaller or larger the held gun is drawn than the camera would draw
 * it. Its field of view goes from the hip's to the sight's own with the raise,
 * by its tangent; the zoom of the world does not touch it. `fromHip` is what it
 * is with the sight down (`hipGunScale`).
 */
export function gunScale(
  cameraFov: number,
  liveZoom: number,
  gunFov: number,
  raised: number,
  fromHip = 1,
): number {
  if (raised <= 0) return fromHip;
  const camera = Math.tan((cameraFov * DEG) / 2);
  const hip = (camera * liveZoom) / fromHip;
  return camera / (hip + (Math.tan((gunFov * DEG) / 2) - hip) * Math.min(1, raised));
}

/**
 * The raise after another `deltaMs`: it starts fast and stops dead in its place
 * after `raiseMs`. Turning round half way goes on from where it is.
 */
export function stepRaise(
  raised: number,
  aiming: boolean,
  raiseMs: number,
  deltaMs: number,
  lowerMs = LOWER_MS,
): number {
  // How far along in time; the hair's breadth keeps rounding from costing a frame.
  const along = 1 - Math.sqrt(aiming ? 1 - raised : raised) + deltaMs / (aiming ? raiseMs : lowerMs);
  const rest = along >= 1 - 1e-6 ? 0 : (1 - along) ** 2;
  return aiming ? 1 - rest : rest;
}

/** The sight's zoom on its way to the step the wheel chose; equal steps feel equally fast. */
export function stepZoom(current: number, chosen: number, deltaMs: number): number {
  const most = 2 ** (deltaMs / ZOOM_STEP_MS);
  return Math.min(Math.max(chosen, current / most), current * most);
}
