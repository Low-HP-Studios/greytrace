import { isPhone } from "../../phone/phone-profile";
import type { Shown } from "./inspector";

/** What the picture of a page shows: the model, or not yet, or not at all. */
export type StageStatus = "shown" | "late" | "missing";

/** Until then the model before stays in the picture. On a phone what he tapped shows sooner, as a still picture. */
const LATE_AFTER_MS = isPhone ? 90 : 600;

/** Tells how it goes with a model that was asked for. The returned function stops listening. */
export function followShown(work: Promise<Shown>, tell: (status: StageStatus) => void): () => void {
  const late = window.setTimeout(() => tell("late"), LATE_AFTER_MS);
  let over = false;
  void work.then((result) => {
    window.clearTimeout(late);
    if (!over && result !== "outdated") tell(result);
  });
  return () => {
    over = true;
    window.clearTimeout(late);
  };
}
