/**
 * Internal testing content (the movement course and the movement test area
 * behind the range spawn, the course's menu mode, signs and hotkeys) is only
 * built and drawn in dev, or in a production build opened with `?internal`.
 * Read once at load; the flag does not change while the page is open.
 */
function readInternalFlag(): boolean {
  if (import.meta.env.DEV) return true;
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).has("internal");
  } catch {
    return false;
  }
}

export const INTERNAL_CONTENT = readInternalFlag();
