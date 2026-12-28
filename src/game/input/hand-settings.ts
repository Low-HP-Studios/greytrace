import { DEFAULT_TOUCH_SETTINGS, type SightSpeeds, type TouchSettings } from "../settings/touch/touch-settings";
import type { GameSettings } from "../types";
import type { OtherDevice } from "./hands";
import { DEFAULT_PAD_SETTINGS, type PadSettings } from "./pad/pad-settings";

/** The player's settings for his hands, for whoever reads them in the frame loop. Set by GameRoot. */
export const handSettings: { pad: PadSettings; touch: TouchSettings; fpsCap: number } = {
  pad: DEFAULT_PAD_SETTINGS,
  touch: DEFAULT_TOUCH_SETTINGS,
  fpsCap: 0,
};

const listeners = new Set<() => void>();

export function setHandSettings({ pad, touch, fpsCap }: Pick<GameSettings, "pad" | "touch" | "fpsCap">) {
  if (handSettings.pad === pad && handSettings.touch === touch && handSettings.fpsCap === fpsCap) return;
  handSettings.pad = pad;
  handSettings.touch = touch;
  handSettings.fpsCap = fpsCap;
  for (const listener of listeners) listener();
}

export function onHandSettings(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The zoom from which a sight counts as a scope. */
const SCOPE_FROM = 1.99;

function pickSpeed(speeds: SightSpeeds, sightZoom: number): number {
  if (sightZoom < SCOPE_FROM) return speeds.low;
  if (sightZoom < 2.99) return speeds.x2;
  if (sightZoom < 3.99) return speeds.x3;
  return sightZoom < 7.99 ? speeds.x4 : speeds.x8;
}

/**
 * How much of the hip's turning speed is left with this sight all the way up,
 * before the zoom is taken off as for the mouse. PlayerController goes there
 * with the raise. A finger's way already has the hip's own percent in it.
 */
export function getLookShare(device: OtherDevice, sightZoom: number): number {
  const { pad, touch } = handSettings;
  if (device === "touch") return pickSpeed(touch.thumbBy, sightZoom) / touch.thumbBy.hip;
  return sightZoom < SCOPE_FROM ? pad.aimed : pad.aimed * pad.scoped;
}

/** The same for the tilt. Its hip percent, too, is the writer's. */
export function getTiltShare(sightZoom: number): number {
  const { tiltBy } = handSettings.touch;
  return pickSpeed(tiltBy, sightZoom) / tiltBy.hip;
}

/** A frame that hung longer than this (s) must not turn the view on by the speed of one reading. */
export const LONGEST_TILT_S = 0.1;

/** With "While aiming" the tilt comes in with the sight, so that nothing jumps. */
export const getTiltRaise = (raise: number): number => (handSettings.touch.tilt === "aiming" ? raise : 1);
