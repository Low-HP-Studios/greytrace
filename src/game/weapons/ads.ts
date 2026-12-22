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
