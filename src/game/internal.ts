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
 * THE SWITCH for the movement map: `true` puts it in everybody's menu. Until
 * then it is there on the dev server and with `?internal`, and with `?movement`
 * just as everybody would get it, with the small readout.
 */
const MOVEMENT_MAP_FOR_EVERYBODY: boolean = false;

export const MOVEMENT_MAP_OPEN = MOVEMENT_MAP_FOR_EVERYBODY || INTERNAL_CONTENT || hasFlag("movement");

/**
 * THE SWITCH for Saltern, the first map for two teams: `true` puts it in
 * everybody's menu. Until then it is there on the dev server, with `?internal`
 * and with `?saltern`.
 */
const SALTERN_FOR_EVERYBODY: boolean = false;

export const SALTERN_OPEN = SALTERN_FOR_EVERYBODY || INTERNAL_CONTENT || hasFlag("saltern");
