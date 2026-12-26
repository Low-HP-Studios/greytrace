/** What the browser says about itself, as far as it matters here. */
export type BrowserSays = {
  userAgent: string;
  maxTouchPoints: number;
  /** Chrome and Edge only. */
  mobile?: boolean;
};

/**
 * Is this a phone or a tablet? It decides about files, pages and play by touch.
 * Not by the pointer: some phones answer as if they had a mouse, and a laptop
 * with a touch screen is no phone. `?phone` and `?phone=0` overrule it.
 */
export function looksLikePhone({ userAgent, maxTouchPoints, mobile }: BrowserSays, search: string): boolean {
  const asked = new URLSearchParams(search).get("phone");
  if (asked !== null) return asked !== "0";
  // An iPad calls itself a Mac; no Mac has a touch screen.
  return mobile === true || /Android|iPhone|iPad|iPod/.test(userAgent) ||
    (userAgent.includes("Macintosh") && maxTouchPoints > 1);
}

function ask(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") return false;
  const { userAgent = "", maxTouchPoints = 0 } = navigator;
  const { userAgentData } = navigator as Navigator & { userAgentData?: { mobile?: boolean } };
  return looksLikePhone({ userAgent, maxTouchPoints, mobile: userAgentData?.mobile }, window.location?.search ?? "");
}

/** Read once at load. */
export const isPhone = ask();
