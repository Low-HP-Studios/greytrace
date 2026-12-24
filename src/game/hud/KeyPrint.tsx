import type { CSSProperties } from "react";
import { formatKeyCode } from "../settings-labels";

/**
 * Keys that carry a sign of a few pixels, with how far down to move it (em of
 * the enlarged sign) so that it stands in the middle of the cap.
 */
const SMALL_SIGNS: Record<string, number> = {
  Backquote: 0.28,
  Quote: 0.24,
  Comma: -0.33,
  Period: -0.3,
};

/** What is printed on a key, for a key cap in the HUD and the gun rack: tiny signs are drawn larger. */
export function KeyPrint({ code, print = formatKeyCode(code) }: { code: string; print?: string }) {
  if (!(code in SMALL_SIGNS)) return print;
  return (
    <span className="key-sign" style={{ "--key-sign-drop": `${SMALL_SIGNS[code]}em` } as CSSProperties}>
      {print}
    </span>
  );
}
