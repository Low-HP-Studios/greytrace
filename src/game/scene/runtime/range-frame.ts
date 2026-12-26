import { useEffect, useLayoutEffect, useRef } from "react";
import { addAfterEffect, type RootState, useFrame } from "@react-three/fiber";
import { gameNow, holdGameTime, isGameFrozen } from "../../game-clock";
import { pollHands } from "../../input/poll";

/**
 * The frames of the range. Everything on it that moves steps in
 * `useRangeFrame` instead of `useFrame`, and `RangeFrameDriver`, first in every
 * drawn frame, says what kind of frame it is:
 *
 * - live: as `useFrame`. The first one after a pause steps by the game time
 *   that has passed, not by the time since the last frame drawn behind the menu.
 * - standing (session.ts has frozen the clock): nobody steps. The picture is
 *   drawn again as it is, so settings that are only a colour or a material
 *   show by themselves.
 * - a still step, asked for with `requestStillStep`: something new has to be
 *   put in its place while the range stands (another field of view, a gun from
 *   the tuning menu, a rebuilt canvas). The player and actors that were never
 *   posed step by 0 seconds, at the time of the last live frame.
 *
 * All of them see one game time for the whole frame.
 */

type Kind = "live" | "standing" | "still";

let kind: Kind = "live";
let deltaS = 0;
/** Game time of the last live frame. */
let lastLiveMs = Number.NaN;
let wasFrozen = false;
let stillAsked = false;
let settleFrames = 0;
let settlePlayer = false;
let stillHeld = false;

/** A new gun is brought into the hands, or a new body into its pose, in so many still steps of so long. */
const SETTLE_FRAMES = 24;
const SETTLE_STEP_S = 1 / 30;
/** An actor that is new while the range stands takes its first step with this, but does not go anywhere. */
const FIRST_POSE_S = 1 / 60;

/** Draws the player again from what holds now, if the range stands; in play that happens anyway. */
export function requestStillStep() {
  stillAsked = true;
}

/**
 * The same with time for the hands and the pose to get there. `player`: also
 * the body and the camera, for a player who has just been put on the range.
 */
export function settleStanding(player: boolean) {
  if (!isGameFrozen()) return;
  settleFrames = SETTLE_FRAMES;
  settlePlayer ||= player;
}

/**
 * While on, the picture stays as it is and still steps wait: something they
 * need is on its way (the model of a gun from an imported profile), and without
 * it the player would be drawn with the new zoom and nothing in his hands.
 */
export function holdStillSteps(held: boolean) {
  stillHeld = held;
}

/** The still step that is running: how long it is for the gun and the hands, and for the body and the camera. */
export const stillStep = { hands: 0, player: 0 };

/** What the next frame is; `rawDeltaS` is what the renderer measured. Exported for the tests. */
export function beginRangeFrame(rawDeltaS: number): Kind {
  holdGameTime(null);
  if (isGameFrozen()) {
    wasFrozen = true;
    if (stillHeld) {
      deltaS = stillStep.hands = stillStep.player = 0;
      kind = "standing";
      return kind;
    }
    const settling = settleFrames > 0;
    kind = (settling || stillAsked) && !Number.isNaN(lastLiveMs) ? "still" : "standing";
    stillAsked = false;
    deltaS = 0;
    stillStep.hands = settling ? SETTLE_STEP_S : 0;
    stillStep.player = settling && settlePlayer ? SETTLE_STEP_S : 0;
    if (settling) settleFrames -= 1;
    if (settleFrames === 0) settlePlayer = false;
    if (kind === "still") holdGameTime(lastLiveMs);
    return kind;
  }
  const nowMs = gameNow();
  holdGameTime(nowMs);
  // (After a quit from the pause menu the last live frame may be minutes ago.)
  deltaS = wasFrozen && !Number.isNaN(lastLiveMs)
    ? Math.min((nowMs - lastLiveMs) / 1000, Math.max(rawDeltaS, 1 / 20))
    : rawDeltaS;
  lastLiveMs = nowMs;
  wasFrozen = false;
  stillAsked = false;
  settleFrames = 0;
  settlePlayer = false;
  stillStep.hands = stillStep.player = 0;
  kind = "live";
  return kind;
}

/** Seconds of this frame, as every `useRangeFrame` gets them. Exported for the tests. */
export const rangeDelta = () => deltaS;

export const endRangeFrame = () => holdGameTime(null);

/** Before everything else in a frame; the perf probe alone is earlier. */
const DRIVER_PRIORITY = -5000;

/** One per canvas, anywhere in it. */
export function RangeFrameDriver() {
  useFrame((_, delta) => {
    // What controller and fingers do counts in this very frame.
    pollHands();
    beginRangeFrame(delta);
  }, DRIVER_PRIORITY);
  useEffect(() => {
    // Drawn: from here on a key press has its own time again.
    const remove = addAfterEffect(endRangeFrame);
    return () => {
      remove();
      endRangeFrame();
    };
  }, []);
  return null;
}

type RangeFrameCallback = (state: RootState, delta: number, live: boolean) => void;
/** Returns false when a part was not there yet: then it is asked again in the next frame. */
type ActorFrameCallback = (state: RootState, delta: number, live: boolean) => boolean | void;

/** `useFrame` for what moves on the range: not called while it stands. */
export function useRangeFrame(callback: RangeFrameCallback) {
  useFrame((state) => {
    if (kind === "live") callback(state, deltaS, true);
  });
}

/** For the player: also in every still step, with 0 seconds and `live` false. */
export function usePlayerFrame(callback: RangeFrameCallback) {
  useFrame((state) => {
    if (kind !== "standing") callback(state, deltaS, kind === "live");
  });
}

/**
 * For a target: once in a still step after one of `parts` (its model, its way
 * to move) is new, so that it does not stand there unposed. Then `live` is
 * false, and `delta` is for the pose only.
 */
export function useActorFrame(callback: ActorFrameCallback, parts: readonly unknown[]) {
  const posedRef = useRef(false);
  useLayoutEffect(() => {
    posedRef.current = false;
    requestStillStep();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the caller names what is new
  }, parts);
  useFrame((state) => {
    if (kind === "standing" || (kind === "still" && posedRef.current)) return;
    const live = kind === "live";
    posedRef.current = callback(state, live ? deltaS : FIRST_POSE_S, live) !== false;
    if (!live && !posedRef.current) requestStillStep();
  });
}
