import { hands } from "../input/hands";

/**
 * What a page shows because the controller stands on a tile, without choosing it. There is one focus, so there
 * is one of these. It ends when the focus goes, and as soon as the player goes on with the mouse or the keys;
 * with the controller back in his hands it shows again.
 */
type Look = { show: () => void; end: () => void };

/** The tile that has the focus, whoever brought it there. */
let standing: Look | null = null;
/** What the page shows comes from it, not from the mouse. */
let shows = false;

function follow() {
  const isPad = hands.device === "pad";
  if (!standing || shows === isPad) return;
  shows = isPad;
  if (isPad) standing.show();
  else standing.end();
}

export function standOn(look: Look) {
  standing = look;
  shows = false;
  follow();
}

export function leaveStanding() {
  if (shows) standing?.end();
  standing = null;
  shows = false;
}

/** The mouse is on a tile: what the page shows now is his. */
export function lookByMouse() {
  shows = false;
}

hands.onDevice(follow);
