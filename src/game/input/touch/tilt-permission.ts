import { holdPlay } from "../../scene/play-readiness";
import { handSettings } from "../hand-settings";

/**
 * Whether this phone tells how it is turned. An iPhone asks its owner first,
 * and only inside a tap: call these at the start of a click handler, before
 * anything is waited for.
 */

export type TiltAnswer =
  | "on"
  /** The player or his browser said no. */
  | "refused"
  /** Nothing is heard of a sensor. */
  | "none"
  /** Browsers are silent about it outside of https. */
  | "unsafe";

/** What he reads when it does not work. */
export const TILT_TROUBLE: Readonly<Record<Exclude<TiltAnswer, "on">, string>> = {
  refused: "Your browser said no. Allow motion for this page, then reload it.",
  none: "Your phone does not tell how it is turned, so tilt stays off.",
  unsafe: "Tilt needs a safe page. Open the game with https in front of its address.",
};

/** A sensor that is there is heard of within this time. */
const FIRST_READING_MS = 1000;

/** Not in every browser. */
type Request = (() => Promise<string>) | undefined;

let isGranted = false;
let asking: Promise<TiltAnswer> | null = null;

const getRequest = (): Request =>
  typeof DeviceMotionEvent === "undefined"
    ? undefined
    : (DeviceMotionEvent as unknown as { requestPermission: Request }).requestPermission;

/** The first reading with something in it. */
function hearSensor(): Promise<boolean> {
  return new Promise((resolve) => {
    const end = (isHeard: boolean) => {
      window.removeEventListener("devicemotion", listen);
      window.clearTimeout(timer);
      resolve(isHeard);
    };
    const listen = ({ rotationRate }: DeviceMotionEvent) => {
      if (typeof rotationRate?.alpha === "number" && typeof rotationRate.beta === "number") end(true);
    };
    const timer = window.setTimeout(() => end(false), FIRST_READING_MS);
    window.addEventListener("devicemotion", listen);
  });
}

async function ask(): Promise<TiltAnswer> {
  if (!window.isSecureContext) return "unsafe";
  if (typeof DeviceMotionEvent === "undefined") return "none";
  const asked = getRequest()?.call(DeviceMotionEvent);
  if (asked && await asked.catch(() => "denied") !== "granted") return "refused";
  isGranted = true;
  return await hearSensor() ? "on" : "none";
}

/** For the switch: he has just picked a tilt. */
export function askTilt(): Promise<TiltAnswer> {
  asking ??= ask().finally(() => {
    asking = null;
  });
  return asking;
}

/**
 * For Play and Resume with the tilt switched on: a page that was loaded anew has to
 * ask again. Play waits for the answer; one who has said yes before sees nothing of it.
 */
export function askTiltForPlay(onRefused: () => void) {
  if (handSettings.touch.tilt === "off" || isGranted || asking || !window.isSecureContext) return;
  const request = getRequest();
  if (!request) {
    isGranted = true;
    return;
  }
  const letGo = holdPlay();
  // No tap, no question: that is not his no.
  request.call(DeviceMotionEvent).catch(() => "unasked").then((answer) => {
    isGranted = answer === "granted";
    if (answer === "denied") onRefused();
  }).finally(letGo);
}
