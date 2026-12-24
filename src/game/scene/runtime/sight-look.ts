import * as THREE from "three";
import { SIGHT_COLOR_HEX } from "../../settings/sight-colors";
import { DEFAULT_SIGHT_SETTINGS, type SightSettings } from "../../types";

/** Marks, dots and rings may only grow so far, or they cover a head on the last row. */
const LARGEST_MARK = 1.5;
/** An iron's mark sits on its post: much smaller and it is lost there. */
const SMALLEST_MARK = 0.8;

/** What the player chose for everything he aims with, shared by all marks and glasses. */
export const sightLook = {
  color: { value: new THREE.Color(SIGHT_COLOR_HEX[DEFAULT_SIGHT_SETTINGS.color]) },
  /** For the reticles of the 2x, 3x and 8x. */
  scopeSize: { value: 1 },
  /** For the dot, the ring and the thin lines. */
  dotSize: { value: 1 },
  /** For the marks of the irons. */
  markSize: { value: 1 },
};

export function setSightLook({ color, size }: SightSettings): void {
  sightLook.color.value.set(SIGHT_COLOR_HEX[color]);
  sightLook.scopeSize.value = size;
  sightLook.dotSize.value = Math.min(size, LARGEST_MARK);
  sightLook.markSize.value = THREE.MathUtils.clamp(size, SMALLEST_MARK, LARGEST_MARK);
}
