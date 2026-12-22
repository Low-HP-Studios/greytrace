/**
 * Aiming down sights: how fast the gun comes up, when the shot counts as
 * aimed, and what a sight's zoom does to the field of view and the mouse.
 *
 * Zoom is relative to the player's own hip field of view: at zoom z everything
 * on screen is z times as large as from the hip, whatever the FOV setting.
 */

/** How fast the gun follows the aim button (1/s, exponential). */
export const ADS_BLEND_RATE = 15;

/**
 * From this far into the raise the shot has its aimed accuracy. Scope pictures
 * appear at the same moment, never before.
 */
export const ADS_READY_T = 0.85;

/** Time from pressing aim to ADS_READY_T (about 126 ms), plus a frame. */
export const ADS_RAISE_MS = (-Math.log(1 - ADS_READY_T) / ADS_BLEND_RATE) * 1000 + 14;

/** Optics from this zoom up are scopes: the view through them replaces the gun. */
const SCOPE_MIN_ZOOM = 2;
/** Zoom while a scope is still on its way to the eye. */
const SCOPE_RAISE_ZOOM = 1.2;
/** How fast the zoom follows once the eye is on the scope, and between its steps (1/s). */
const SCOPE_ZOOM_RATE = 45;

const DEG = Math.PI / 180;

/** Vertical field of view (degrees) at `zoom`, for a hip field of view. */
export function zoomedFov(hipFov: number, zoom: number): number {
  return (2 * Math.atan(Math.tan((hipFov * DEG) / 2) / zoom)) / DEG;
}

/**
 * Next frame's zoom on the way to `stepZoom` (the sight's current step).
 * Sights zoom in with the raise; a scope snaps to its zoom as its picture
 * appears, and back as soon as it is dropped.
 */
export function stepAdsZoom(
  current: number,
  stepZoom: number,
  aiming: boolean,
  adsT: number,
  delta: number,
): number {
  const scope = stepZoom >= SCOPE_MIN_ZOOM;
  const target = !aiming ? 1 : scope && adsT <= ADS_READY_T ? SCOPE_RAISE_ZOOM : stepZoom;
  const rate = Math.max(current, target) > 1.5 ? SCOPE_ZOOM_RATE : ADS_BLEND_RATE;
  // In log space zooming in and out feel equally fast.
  const from = Math.log(current);
  const next = from + (Math.log(target) - from) * (1 - Math.exp(-rate * delta));
  return Math.exp(next);
}
