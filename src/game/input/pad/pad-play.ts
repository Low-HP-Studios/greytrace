import { FreshDirection } from "../../../sim/input/fresh-direction";
import { holdInSprint, SprintLatch } from "../../../sim/input/sprint-latch";
import { type LookNumbers, type LookOut, type MoveNumbers, type MoveOut, shapeLook, shapeMove } from "../../../sim/input/stick";
import type { HandAction } from "../actions";
import { handSettings } from "../hand-settings";
import type { Hands } from "../hands";
import { PAD } from "./pad-numbers";
import { getPadLayout, PAD_ACTIONS, type PadAction, type PadSettings, PAUSE_BUTTON } from "./pad-settings";
import type { PadButton, PadState } from "./pad-state";

type Writable<T> = { -readonly [K in keyof T]: T[K] };

const RADIANS = Math.PI / 180;
const POWER = {
  fine: () => PAD.curveFine,
  normal: () => PAD.curveNormal,
  quick: () => PAD.curveQuick,
  straight: () => PAD.curveStraight,
};

/** In play: from sticks and buttons to what the hands ask for. */
export class PadPlay {
  private readonly way: MoveOut = { x: 0, y: 0, push: 0 };
  private readonly look: LookOut = { yaw: 0, pitch: 0 };
  private readonly moveNumbers: Writable<MoveNumbers> = { inner: 0, full: 0, from: 0 };
  private readonly lookNumbers: Writable<LookNumbers> = { inner: 0, outer: 0, power: 1, turn: 0, upDown: 1 };
  private readonly fresh = new FreshDirection(PAD);
  private readonly sprint = new SprintLatch(PAD);
  /** Since when the button for the other gun is held; null: not, or it has emptied the hands already. */
  private otherGunSince: number | null = null;
  /** The same for the bot level, whose button held long enough is the help. */
  private botLevelSince: number | null = null;
  private readonly jobs = new Map<PadButton, PadAction>();
  private jobsOf: PadSettings | null = null;

  constructor(private readonly hands: Hands) {}

  actionOf(button: PadButton): HandAction | null {
    if (button === PAUSE_BUTTON) return "pause";
    const { pad } = handSettings;
    if (this.jobsOf !== pad) {
      this.jobsOf = pad;
      const layout = getPadLayout(pad);
      this.jobs.clear();
      for (const action of PAD_ACTIONS) this.jobs.set(layout[action], action);
    }
    return this.jobs.get(button) ?? null;
  }

  /** First in a reading: where the left stick stands. A press of the sprint goes by it. */
  walk({ leftX, leftY, rightX, rightY }: PadState) {
    const { swapSticks, deadLeft, deadRight } = handSettings.pad;
    const numbers = this.moveNumbers;
    numbers.inner = swapSticks ? deadRight : deadLeft;
    numbers.full = PAD.moveFull;
    numbers.from = PAD.movePushFrom;
    shapeMove(swapSticks ? rightX : leftX, swapSticks ? rightY : leftY, numbers, this.way);
  }

  button(button: PadButton, down: boolean, nowMs: number, atMs: number) {
    const action = this.actionOf(button);
    if (!action) return;
    // The stick cannot be held pressed and steered: a press switches the sprint on and off.
    if (action === "sprint") {
      if (down) this.sprint.press(this.way.x, this.way.y, this.way.push);
      return;
    }
    // A tap must not step the level of somebody who wants the help, so it counts as it is let go.
    if (action === "botLevel") {
      if (down) {
        this.botLevelSince = nowMs;
      } else if (this.botLevelSince !== null) {
        const isHeld = nowMs - this.botLevelSince >= PAD.helpHoldMs;
        this.botLevelSince = null;
        this.tap(isHeld ? "help" : "botLevel", atMs);
      }
      return;
    }
    if (action === "otherGun") this.otherGunSince = down ? nowMs : null;
    if (down) this.hands.press("pad", action, atMs);
    else this.hands.release("pad", action, atMs);
  }

  /** Last in a reading, after the buttons. */
  sticks({ leftX, leftY, rightX, rightY }: PadState, nowMs: number, atMs: number) {
    const { hands, way, look } = this;
    const { swapSticks, deadLeft, deadRight, turn, upDown, invert, feel, sprint } = handSettings.pad;

    const fresh = this.fresh.step(way.x, way.y, way.push > 0, nowMs);
    // With empty hands and in a reload a held sight aims at nothing, and he sprints on, as with the mouse.
    const aims = hands.held("aim") && hands.seen.aims;
    const sprints = this.sprint.step(way.x, way.y, way.push, aims, sprint === "push", nowMs);
    if (sprints) {
      holdInSprint(way, PAD);
      hands.press("pad", "sprint", atMs);
    } else {
      hands.release("pad", "sprint", atMs);
    }
    hands.stick(way.x, way.y, way.push, fresh);

    const numbers = this.lookNumbers;
    numbers.inner = swapSticks ? deadLeft : deadRight;
    numbers.outer = PAD.lookOuter;
    numbers.power = POWER[feel]();
    numbers.turn = turn * RADIANS;
    numbers.upDown = invert ? -upDown : upDown;
    shapeLook(swapSticks ? leftX : rightX, swapSticks ? leftY : rightY, numbers, look);
    hands.turn(look.yaw, look.pitch);

    if (this.otherGunSince !== null && nowMs - this.otherGunSince >= PAD.unarmHoldMs) {
      this.otherGunSince = null;
      this.tap("unarm", atMs);
    }
    if (this.botLevelSince !== null && nowMs - this.botLevelSince >= PAD.helpHoldMs) {
      this.botLevelSince = null;
      this.tap("help", atMs);
    }
  }

  /** Everything was let go: the sprint is over, and a stick still held is no new direction. */
  stop() {
    this.sprint.stop();
    this.otherGunSince = null;
    this.botLevelSince = null;
    this.fresh.take(this.way.x, this.way.y, this.way.push > 0);
  }

  private tap(action: HandAction, atMs: number) {
    this.hands.press("pad", action, atMs);
    this.hands.release("pad", action, atMs);
  }
}
