import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { isPhone } from "../../phone/phone-profile";
import { getDisplayHz, useDisplayHz } from "./display-rate";
import { DYNAMIC_RESOLUTION_MIN_SCALE, DynamicResolutionController } from "./dynamic-resolution";
import { LEAST_FAST_SCALE, type PhonePace, phonePace, START_FPS } from "./phone-pace";

/** Lets a frame start this early (ms) so a cap equal to the refresh rate never skips frames. */
const PACER_SLACK_MS = 2;

/**
 * Drives the r3f loop (frameloop="never") at most `fps` times per second.
 * Frame times are scheduled on a fixed grid, so a 60 fps cap on a 144 Hz
 * screen averages 60 instead of dropping to 48.
 */
export function SceneFramePacer({
  enabled,
  fps,
  pace = null,
  drawNowRef,
}: {
  enabled: boolean;
  fps: number;
  /** A phone in play: it says at which refreshes of the screen a picture is drawn, and `fps` counts for nothing. */
  pace?: PhonePace | null;
  /** Holds the way to draw a frame out of turn (`PictureSizeRedraw`), while the pacer runs. */
  drawNowRef: RefObject<(() => void) | null>;
}) {
  const advance = useThree((state) => state.advance);
  const clock = useThree((state) => state.clock);

  // It ends in the commit itself: a frame drawn after that would show the menu's settings, no sun shadow for one,
  // and three would build every shader of the range again for it.
  useLayoutEffect(() => {
    if (!enabled || (fps <= 0 && !pace)) return;
    pace?.restart(getDisplayHz());
    // `fps` can be 0 there: no limit.
    const intervalMs = 1000 / (pace ? pace.fps : fps);
    let rafId = 0;
    let nextTime = 0;
    let lastAdvance = 0;
    const draw = (time: number) => {
      // With frameloop="never", r3f sets clock.elapsedTime to the value
      // given here (seconds) and passes the difference as useFrame's delta,
      // so continue the clock's own timeline instead of passing rAF time.
      const deltaS = lastAdvance === 0 ? intervalMs / 1000 : Math.max(0, time - lastAdvance) / 1000;
      lastAdvance = Math.max(lastAdvance, time);
      advance(clock.elapsedTime + deltaS);
    };
    drawNowRef.current = () => draw(performance.now());
    const paced = (time: number) => {
      if (pace?.frame(time)) {
        const from = performance.now();
        draw(time);
        pace.drawn(performance.now() - from);
      }
      rafId = window.requestAnimationFrame(paced);
    };
    const loop = (time: number) => {
      if (nextTime === 0 || time - nextTime > intervalMs * 2) {
        // First frame, or we fell far behind: resync instead of bursting.
        nextTime = time;
      }
      if (time >= nextTime - PACER_SLACK_MS) {
        nextTime += intervalMs;
        draw(time);
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(pace ? paced : loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      drawNowRef.current = null;
      // r3f left clock.oldTime in seconds; frameloop="always" reads it as a
      // performance.now() time (ms). Re-base it so the next delta is a frame.
      clock.oldTime = performance.now();
    };
  }, [advance, clock, drawNowRef, enabled, fps, pace]);

  return null;
}

/**
 * A new size empties the canvas. The pacer's next frame can be some display
 * frames away (30 a second behind the pause menu), and until then there would
 * be no picture at all, so one is drawn at once. Last in the canvas: what else
 * goes by the size has heard of it by then.
 */
export function PictureSizeRedraw({ drawNowRef }: { drawNowRef: RefObject<(() => void) | null> }) {
  const size = useThree((state) => state.size);
  const pixelRatio = useThree((state) => state.viewport.dpr);
  const drawnRef = useRef("");
  useEffect(() => {
    const picture = `${size.width} ${size.height} ${pixelRatio}`;
    const first = drawnRef.current === "";
    if (picture === drawnRef.current) return;
    drawnRef.current = picture;
    if (!first) drawNowRef.current?.();
  }, [drawNowRef, pixelRatio, size]);
  return null;
}

/**
 * While the scene is paused (frameloop "never", nothing advancing it), the
 * clock stands still in r3f's eyes but not in wall time. On resume, re-base
 * it so the first frame's delta is one frame, not the whole pause.
 */
export function PausedClockRebase({ paused }: { paused: boolean }) {
  const clock = useThree((state) => state.clock);
  useEffect(() => {
    if (!paused) {
      clock.oldTime = performance.now();
    }
  }, [clock, paused]);
  return null;
}

/**
 * Dynamic resolution (see dynamic-resolution.ts). Reports the render scale
 * through `onScaleChange` (a few times at most per second; the canvas pixel
 * ratio is base × scale). Inactive: reports 1.
 */
export function DynamicResolution({
  playing,
  active,
  fpsCap,
  onScaleChange,
}: {
  /** From Play to the menu: a new target starts with it. */
  playing: boolean;
  active: boolean;
  fpsCap: number;
  onScaleChange: (scale: number) => void;
}) {
  const controllerRef = useRef<DynamicResolutionController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new DynamicResolutionController(isPhone);
  }
  const onScaleChangeRef = useRef(onScaleChange);
  useEffect(() => {
    onScaleChangeRef.current = onScaleChange;
  }, [onScaleChange]);

  const displayHz = useDisplayHz();
  /** On a phone the target is the pace's, which goes with the screen's rate (phone-pace.ts). */
  const paceTargetRef = useRef(0);
  const reportedRef = useRef(1);
  useEffect(() => {
    if (isPhone) paceTargetRef.current = 0;
    else controllerRef.current?.setTarget(fpsCap, displayHz);
  }, [fpsCap, displayHz, playing]);
  useEffect(() => {
    if (!isPhone || !active) return;
    const own = controllerRef.current;
    phonePace.sharpness = own;
    return () => {
      // A rebuilt canvas may have put its own there already.
      if (phonePace.sharpness === own) phonePace.sharpness = null;
    };
  }, [active]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || active) return;
    if (controller.scale !== 1) {
      controller.reset();
      reportedRef.current = 1;
      onScaleChangeRef.current(1);
    } else {
      controller.reset();
    }
  }, [active]);

  useFrame((_, delta) => {
    const controller = controllerRef.current;
    if (!active || !controller || document.hidden) return;
    if (isPhone) {
      const target = phonePace.targetFps;
      if (Math.abs(target - paceTargetRef.current) > target * 0.03) {
        paceTargetRef.current = target;
        controller.setTarget(target, target);
        controller.leastScale = target > START_FPS ? LEAST_FAST_SCALE : DYNAMIC_RESOLUTION_MIN_SCALE;
      }
      if (!phonePace.isResting) controller.update(delta);
      if (controller.scale === reportedRef.current) return;
      reportedRef.current = controller.scale;
      onScaleChangeRef.current(controller.scale);
      return;
    }
    if (controller.update(delta)) {
      onScaleChangeRef.current(controller.scale);
    }
  });

  return null;
}
