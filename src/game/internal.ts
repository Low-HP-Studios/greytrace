import { isPhone } from "./phone/phone-profile";

/**
 * What only some may see. Read once at load; it does not change while the page
 * is open.
 */
function hasFlag(name: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).has(name);
  } catch {
    return false;
  }
}

/** Testing content (the full readout of the movement map): the dev server, or a production build opened with `?internal`. */
export const INTERNAL_CONTENT = import.meta.env.DEV || hasFlag("internal");

/**
 * THE SWITCH for the movement map: `true`, since 26 December 2026, puts it in
 * everybody's menu, with the small readout. With `false` it is there only on
 * the dev server, with `?internal` and with `?movement`.
 */
const MOVEMENT_MAP_FOR_EVERYBODY: boolean = true;

export const MOVEMENT_MAP_OPEN = MOVEMENT_MAP_FOR_EVERYBODY || INTERNAL_CONTENT || hasFlag("movement");

/**
 * THE SWITCH for Saltern, the first map for two teams: `true` puts it in
 * everybody's menu. Until then it is there on the dev server, with `?internal`
 * and with `?saltern`.
 */
const SALTERN_FOR_EVERYBODY: boolean = false;

export const SALTERN_OPEN = SALTERN_FOR_EVERYBODY || INTERNAL_CONTENT || hasFlag("saltern");

/**
 * THE SWITCH for controllers: `true`, since 27 December 2026, lets everybody
 * play with one. With `false` they work only on the dev server and with
 * `?pad`: no controller is read and the Controller tab is not there.
 */
const PAD_FOR_EVERYBODY: boolean = true;

export const PAD_OPEN = PAD_FOR_EVERYBODY || import.meta.env.DEV || hasFlag("pad");

/**
 * THE SWITCH for play by touch: `true`, since 30 December 2026, opens it on every
 * phone and tablet. With `false` it is open there only on the dev server.
 * `?touch` opens it on any device. Closed, a tap on Play goes the way of a click.
 */
const TOUCH_FOR_EVERYBODY: boolean = true;

export const TOUCH_PLAY = ((TOUCH_FOR_EVERYBODY || import.meta.env.DEV) && isPhone) || hasFlag("touch");

/** With `?touch&report` the pause has a text to copy: how the game runs on this phone (phone/Report.tsx). */
export const REPORT_OPEN = TOUCH_PLAY && hasFlag("report");

/** Dev server only, with `?picture`: a camera of its own for scripts/menu/make-play-pictures.cjs (scene/PictureCamera.tsx). */
export const PICTURE_CAMERA = import.meta.env.DEV && hasFlag("picture");
