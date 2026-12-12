import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  DynamicResolutionController,
  measureDisplayRefreshHz,
} from "./dynamic-resolution";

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
}: {
  enabled: boolean;
  fps: number;
}) {
  const advance = useThree((state) => state.advance);
  const clock = useThree((state) => state.clock);

  useEffect(() => {
    if (!enabled || fps <= 0) return;
    const intervalMs = 1000 / fps;
    let rafId = 0;
    let nextTime = 0;
    let lastAdvance = 0;
    const loop = (time: number) => {
      if (nextTime === 0 || time - nextTime > intervalMs * 2) {
        // First frame, or we fell far behind: resync instead of bursting.
        nextTime = time;
      }
      if (time >= nextTime - PACER_SLACK_MS) {
        nextTime += intervalMs;
        // With frameloop="never", r3f sets clock.elapsedTime to the value
        // given here (seconds) and passes the difference as useFrame's delta,
        // so continue the clock's own timeline instead of passing rAF time.
        const deltaS = lastAdvance === 0 ? intervalMs / 1000 : (time - lastAdvance) / 1000;
        lastAdvance = time;
        advance(clock.elapsedTime + deltaS);
      }
      rafId = window.requestAnimationFrame(loop);
    };
    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      // r3f left clock.oldTime in seconds; frameloop="always" reads it as a
      // performance.now() time (ms). Re-base it so the next delta is a frame.
      clock.oldTime = performance.now();
    };
  }, [advance, clock, enabled, fps]);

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

let displayRefreshHz = 0;
let displayRefreshPromise: Promise<number> | null = null;

function getDisplayRefreshHz() {
  if (!displayRefreshPromise) {
    displayRefreshPromise = measureDisplayRefreshHz().then((hz) => {
      displayRefreshHz = hz;
      return hz;
    });
  }
  return displayRefreshPromise;
}

/**
 * Dynamic resolution (see dynamic-resolution.ts). Reports the render scale
 * through `onScaleChange` (a few times at most per second; the canvas pixel
 * ratio is base × scale). Inactive: reports 1.
 */
export function DynamicResolution({
  active,
  fpsCap,
  onScaleChange,
}: {
  active: boolean;
  fpsCap: number;
  onScaleChange: (scale: number) => void;
}) {
  const controllerRef = useRef<DynamicResolutionController | null>(null);
  if (controllerRef.current === null) {
    controllerRef.current = new DynamicResolutionController();
  }
  const onScaleChangeRef = useRef(onScaleChange);
  useEffect(() => {
    onScaleChangeRef.current = onScaleChange;
  }, [onScaleChange]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller) return;
    controller.setTarget(fpsCap, displayRefreshHz);
    let cancelled = false;
    void getDisplayRefreshHz().then((hz) => {
      if (!cancelled) controller.setTarget(fpsCap, hz);
    });
    return () => {
      cancelled = true;
    };
  }, [fpsCap]);

  useEffect(() => {
    const controller = controllerRef.current;
    if (!controller || active) return;
    if (controller.scale !== 1) {
      controller.reset();
      onScaleChangeRef.current(1);
    } else {
      controller.reset();
    }
  }, [active]);

  useFrame((_, delta) => {
    const controller = controllerRef.current;
    if (!active || !controller || document.hidden) return;
    if (controller.update(delta)) {
      onScaleChangeRef.current(controller.scale);
    }
  });

  return null;
}
