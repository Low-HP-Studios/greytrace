/**
 * Aiming down sights: how the gun comes up and what a sight's zoom does to the
 * field of view. One number says how far the sight is up: 0 at the hip, exactly
 * 1 when it is in place. Everything that moves with the raise goes by it (gun,
 * zoom, hip ring, third-person camera), and at 1 the shot is exact.
 *
 * Zoom is relative to the player's own hip field of view: at zoom z everything
 * on screen is z times as large as from the hip, whatever the FOV setting.
 */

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
 * How much smaller or larger the held gun is drawn than the camera would draw
 * it. Its field of view goes from the hip's to the sight's own with the raise,
 * by its tangent; the zoom of the world does not touch it.
 */
export function gunScale(cameraFov: number, liveZoom: number, gunFov: number, raised: number): number {
  if (raised <= 0) return 1;
  const camera = Math.tan((cameraFov * DEG) / 2);
  const hip = camera * liveZoom;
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
