import { toast } from "sonner";
import { sharedAudioManager } from "../Audio";
import { getSession, isHeldByHands } from "../session";

/**
 * The browser lets a page make sounds only after the player did something it
 * counts. A press on a controller counts in most, but not in all of them.
 */

const WAIT_MS = 300;
const MESSAGE = "sound-asleep";

let playsSince: number | null = null;
let isTold = false;

/** At every press of a controller, and when one is connected (Safari allows it only there). */
export function wakeSound() {
  if (!sharedAudioManager.isAwake) sharedAudioManager.ensureStarted();
}

/** Once per reading: a message while somebody plays without a mouse and hears nothing. */
export function stepSoundStart(nowMs: number) {
  if (!isHeldByHands(getSession())) {
    playsSince = null;
  } else {
    playsSince ??= nowMs;
    if (!isTold && nowMs - playsSince >= WAIT_MS && !sharedAudioManager.isAwake) {
      isTold = true;
      toast(getSession().by === "touch" ? "Tap for sound" : "Click once for sound", { id: MESSAGE, duration: Number.POSITIVE_INFINITY });
    }
  }
  if (isTold && (playsSince === null || sharedAudioManager.isAwake)) {
    isTold = false;
    toast.dismiss(MESSAGE);
  }
}
