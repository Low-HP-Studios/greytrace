/**
 * Internal testing content (the movement lab behind the range spawn with its
 * menu mode, signs and readout) is only built and drawn in dev, or in a
 * production build opened with `?internal`.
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
