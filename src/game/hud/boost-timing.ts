import { BoostAhead } from "../../sim/movement/boost-ahead";
import type { MovementSim } from "../../sim/movement/movement-sim";
import { NEVER } from "../../sim/movement/state";
import { MOVE } from "../../sim/movement/tuning";

/**
 * When to press jump again for the boost off a ledge, as the sign round the
 * crosshair shows it (BoostMark.tsx draws it, boost-sign.ts writes it). No
 * browser in here: one `step` per live frame, all by the game's clock, so a
 * pause and slow frames change nothing of when the arcs meet.
 */

export const BOOST_SIGN = {
  /** The arcs set out at most this long before they meet: always at the same pace, so that it can be learned. */
  leadMs: 500,
  /** On foot its marks show once a jump in this moment would bring him onto the top within this. */
  readyMs: 450,
  /** They meet this much before the middle of the perfect moment: a picture is seen later than it is made. */
  screenMs: 12,
  /** In a free jump it has to be known for so long before anything shows. */
  sureMs: 25,
  fadeInMs: 50,
  fadeOutMs: 110,
  /** A press that missed stays to be read for this long, one that threw him a moment after he is thrown. */
  missedMs: 260,
  thrownMs: 60,
  /** A press no later than this after the last good moment was meant for it. */
  lateMs: 130,
  /** So long after a press that missed there is no new sign: it may be the same top. */
  restMs: 200,
} as const;

/** `ready`: marks alone. `coming`: the arcs close in. `perfect`: press now. `pressed`: they stand where he pressed. */
export type BoostStage = "off" | "ready" | "coming" | "perfect" | "pressed";
export type BoostGrade = "early" | "good" | "perfect" | "late";

/** From when the arcs meet to when he comes up. */
const MEET_BEFORE_MS = BOOST_SIGN.screenMs + ((MOVE.ledgePerfectS - MOVE.ledgePerfectLateS) * 1000) / 2;

export class BoostTiming {
  stage: BoostStage = "off";
  /** How far out the arcs are: 1 at `leadMs`, 0 as they meet, under 0 past it. */
  near = 1;
  /** 0 to 1. */
  shown = 0;
  /** What came of a press, while it is `pressed`. */
  grade: BoostGrade | null = null;
  /** In this step: a press missed, for the word. And the perfect moment began. */
  missed: "early" | "late" | null = null;
  struck = false;
  private readonly ahead = new BoostAhead();
  /** When he comes onto the top, as last known (ms of the game), and since when that is known. */
  private upMs = NaN;
  private knownMs = NaN;
  /** A sign that was never pressed for ended with this top. */
  private passedUpMs = NaN;
  private seenPress = NEVER;
  private holdUntilMs = -Infinity;
  private restUntilMs = -Infinity;
  private lastMs = NaN;

  /** `may`: false takes it away at once (aiming, the gun menu, switched off). */
  step(nowMs: number, sim: MovementSim, may: boolean) {
    const dt = Number.isNaN(this.lastMs) ? 0 : Math.max(0, nowMs - this.lastMs);
    this.lastMs = nowMs;
    this.missed = null;
    this.struck = false;
    const { jumpPressedAt, jumpFresh } = sim.state;
    const isPress = jumpPressedAt !== this.seenPress && jumpPressedAt !== NEVER;
    this.seenPress = jumpPressedAt;
    if (!may) {
      this.forget();
      return;
    }
    const pressMs = sim.timeOf(jumpPressedAt);
    const before = this.stage;
    const wasUpMs = this.upMs;
    if (this.stage !== "pressed") this.read(nowMs, sim, pressMs);
    if (isPress && jumpFresh && this.stage !== "pressed") this.answer(nowMs, sim, pressMs, before, wasUpMs);
    if (this.stage === "pressed" && nowMs >= this.holdUntilMs) this.stage = "off";
    this.struck = this.stage === "perfect" && before !== "perfect";
    const isOn = this.stage !== "off";
    this.shown = isOn
      ? Math.min(1, this.shown + dt / BOOST_SIGN.fadeInMs)
      : Math.max(0, this.shown - dt / BOOST_SIGN.fadeOutMs);
    if (this.shown === 0) this.grade = null;
  }

  private forget() {
    this.stage = "off";
    this.shown = 0;
    this.grade = null;
    this.upMs = this.knownMs = this.passedUpMs = NaN;
    this.holdUntilMs = this.restUntilMs = -Infinity;
  }

  private read(nowMs: number, sim: MovementSim, pressMs: number) {
    const { ahead } = this;
    const { mode } = sim.state;
    const upMs = nowMs < this.restUntilMs ? NaN : sim.boostAhead(ahead, BOOST_SIGN.leadMs / 1000);
    // A press just before it would not count: he hammers.
    if (Number.isNaN(upMs) || (!ahead.pressed && upMs - pressMs < MOVE.ledgeFreshS * 1000)) {
      if (this.stage === "coming" || this.stage === "perfect") this.passedUpMs = nowMs > this.upMs ? this.upMs : NaN;
      this.upMs = this.knownMs = NaN;
      const isNear = nowMs >= this.restUntilMs && (mode === "ground" || mode === "slide") &&
        !Number.isNaN(sim.boostAhead(ahead, BOOST_SIGN.readyMs / 1000, true));
      this.stage = isNear ? "ready" : "off";
      if (isNear) this.grade = null;
      return;
    }
    if (Number.isNaN(this.knownMs)) this.knownMs = this.stage === "ready" || mode === "over" ? -Infinity : nowMs;
    this.upMs = upMs;
    this.passedUpMs = NaN;
    if (mode !== "over" && nowMs - this.knownMs < BOOST_SIGN.sureMs && nowMs < upMs) return;
    this.grade = null;
    this.near = this.nearAt(nowMs, upMs);
    this.stage = this.isPerfect(nowMs, upMs) ? "perfect" : "coming";
  }

  private answer(nowMs: number, sim: MovementSim, pressMs: number, before: BoostStage, wasUpMs: number) {
    const { items, count } = sim.events;
    let upMs = this.ahead.pressed ? this.upMs : NaN;
    for (let i = 0; i < count; i += 1) {
      const event = items[i];
      if (event.type === "kicked") return;
      if (event.type === "jumped" && event.boosted) upMs = pressMs - event.late * 1000;
    }
    if (!Number.isNaN(upMs)) {
      this.press(pressMs, upMs, this.isPerfect(pressMs, upMs) ? "perfect" : "good");
      this.holdUntilMs = Math.max(pressMs, upMs) + BOOST_SIGN.thrownMs;
      return;
    }
    const wasShown = before === "coming" || before === "perfect";
    if (wasShown && Number.isNaN(this.upMs) && pressMs < wasUpMs - MOVE.ledgeS * 1000) {
      this.press(pressMs, wasUpMs, "early");
    } else if (pressMs - this.passedUpMs <= MOVE.ledgeLateS * 1000 + BOOST_SIGN.lateMs) {
      this.press(pressMs, this.passedUpMs, "late");
    } else return;
    this.missed = this.grade as "early" | "late";
    this.holdUntilMs = nowMs + BOOST_SIGN.missedMs;
    this.restUntilMs = Math.max(this.holdUntilMs, wasUpMs || 0) + BOOST_SIGN.restMs;
  }

  private press(pressMs: number, upMs: number, grade: BoostGrade) {
    this.stage = "pressed";
    this.grade = grade;
    this.near = this.nearAt(pressMs, upMs);
    this.upMs = this.knownMs = this.passedUpMs = NaN;
  }

  private nearAt = (atMs: number, upMs: number) =>
    Math.max(-0.28, Math.min(1, (upMs - MEET_BEFORE_MS - atMs) / BOOST_SIGN.leadMs));

  private isPerfect = (atMs: number, upMs: number) =>
    atMs >= upMs - MOVE.ledgePerfectS * 1000 - 1e-3 && atMs <= upMs + MOVE.ledgePerfectLateS * 1000 + 1e-3;
}
