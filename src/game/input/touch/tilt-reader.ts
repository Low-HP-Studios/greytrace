import { Tilt } from "../../../sim/input/touch/tilt";
import { handSettings } from "../hand-settings";
import type { Hands } from "../hands";
import { TOUCH } from "./touch-numbers";

/**
 * The tilt of the phone in play: hears the sensor and tells the hands, once
 * before every frame, how fast the view is to turn. It comes on top of the
 * thumb. "While aiming" is the business of `getTiltRaise`: there it comes in
 * with the sight. Asking for the sensor is in tilt-permission.ts.
 */

const RADIANS = Math.PI / 180;

/** How the picture lies on the glass. Older iPhones only know the second. */
const getAngle = () => screen.orientation?.angle ?? (window as { orientation?: number }).orientation ?? 0;

export class TiltReader {
  private readonly tilt = new Tilt(TOUCH);
  private listening = false;

  constructor(private readonly hands: Hands, private readonly angle: () => number = getAngle) {}

  private readonly hear = ({ rotationRate }: DeviceMotionEvent) => {
    if (!rotationRate) return;
    // Not the event's own stamp: some phones count it on another clock.
    // eslint-disable-next-line no-restricted-properties -- real time: the phone is turned in it
    this.tilt.read(rotationRate.alpha, rotationRate.beta, rotationRate.gamma, performance.now());
  };

  /** `open`: play runs and a finger has it. `touched`: fingers are on the glass. */
  step(nowMs: number, open: boolean, touched: boolean) {
    const { hands, tilt } = this;
    const { tilt: when, tiltRatio, tiltBy, tiltInvert } = handSettings.touch;
    this.listen(when !== "off");
    if (when === "off") {
      hands.tilt(0, 0);
      return;
    }
    tilt.handsOff = !touched;
    // Also in a pause: where it lay before is not where it goes on.
    tilt.step(nowMs, this.angle());
    const share = open ? tiltRatio * tiltBy.hip * RADIANS : 0;
    hands.tilt(tilt.yaw * share, (tiltInvert ? -tilt.pitch : tilt.pitch) * share);
  }

  stop() {
    this.listen(false);
    this.hands.tilt(0, 0);
  }

  /** The sensor costs battery: only with the tilt switched on, and only in play. */
  private listen(on: boolean) {
    if (on === this.listening) return;
    this.listening = on;
    if (on) window.addEventListener("devicemotion", this.hear);
    else window.removeEventListener("devicemotion", this.hear);
  }
}
