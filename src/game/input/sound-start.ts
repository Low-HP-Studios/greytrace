import { toast } from "sonner";
import { sharedAudioManager } from "../Audio";
import { getSession, isHeldByHands } from "../session";
import { handSettings, onHandSettings } from "./hand-settings";
import { isByFinger } from "./who-asks";

/**
 * The browser lets a page make sounds only after the player did something it
 * counts. A press on a controller counts in most, but not in all of them. Of a
 * finger only the lifting counts, never the landing.
 */

const WAIT_MS = 300;
const MESSAGE = "sound-asleep";

let playsSince: number | null = null;
let isTold = false;
/** By touch: where the clock of the sounds stood when it was last looked at, and whether it moved since. */
let clockS = 0;
let lookedAt = 0;
let stands = false;

/** At every press of a controller, and when one is connected (Safari allows it only there). */
export function wakeSound() {
  if (!sharedAudioManager.isAwake) sharedAudioManager.ensureStarted();
}

const isByTouch = () => getSession().by === "touch" && isHeldByHands(getSession());

/** After a call a phone says the sound runs, and its clock does not move. */
function watchClock(nowMs: number) {
  if (nowMs - lookedAt < WAIT_MS) return;
  lookedAt = nowMs;
  const now = sharedAudioManager.clockS;
  stands = now === clockS;
  clockS = now;
}

const isHeard = () => sharedAudioManager.isAwake && !stands;

/** Once per reading: a message while somebody plays without a mouse and hears nothing. */
export function stepSoundStart(nowMs: number) {
  if (!isHeldByHands(getSession())) {
    playsSince = null;
    stands = false;
  } else {
    if (playsSince === null) {
      playsSince = lookedAt = nowMs;
      clockS = -1;
    }
    if (isByTouch()) watchClock(nowMs);
    else stands = false;
    if (!isTold && nowMs - playsSince >= WAIT_MS && !isHeard()) {
      isTold = true;
      toast(isByTouch() ? "Tap for sound" : "Click once for sound", { id: MESSAGE, duration: Number.POSITIVE_INFINITY });
    }
  }
  if (isTold && (playsSince === null || isHeard())) {
    isTold = false;
    toast.dismiss(MESSAGE);
  }
}

/** Safari on iPhones: with "playback" the game is heard although the phone is on silent, and stops other apps' sound. */
type AudioSession = { type: string };
function tellSilent() {
  const { audioSession } = navigator as { audioSession?: AudioSession };
  const type = handSettings.touch.playWhenSilent ? "playback" : "auto";
  if (audioSession && audioSession.type !== type) audioSession.type = type;
}

/** Sound for whoever plays by touch: started by the tap on any button, and by the next one if it did not work. */
export function attachTouchSound(signal: AbortSignal) {
  tellSilent();
  const removeSettings = onHandSettings(tellSilent);
  signal.addEventListener("abort", removeSettings);
  window.addEventListener("click", (event) => {
    if (isByFinger(event)) wakeSound();
  }, { signal });
  // In play nothing is clicked.
  window.addEventListener("touchend", () => {
    if (!isByTouch()) return;
    if (stands && sharedAudioManager.isAwake) sharedAudioManager.startAgain();
    else wakeSound();
  }, { capture: true, passive: true, signal });
}
