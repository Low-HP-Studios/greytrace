import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import { isPhone } from "../../phone/phone-profile";
import { PHONE_FPS } from "../../settings/graphics-presets";
import { useDisplayHz } from "./display-rate";
import { DynamicResolutionController } from "./dynamic-resolution";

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
  drawNowRef,
}: {
  enabled: boolean;
  fps: number;
  /** Holds the way to draw a frame out of turn (`PictureSizeRedraw`), while the pacer runs. */
  drawNowRef: RefObject<(() => void) | null>;
}) {
  const advance = useThree((state) => state.advance);
  const clock = useThree((state) => state.clock);

  // It ends in the commit itself: a frame drawn after that would show the menu's settings, no sun shadow for one,
  // and three would build every shader of the range again for it.
  useLayoutEffect(() => {
    if (!enabled || fps <= 0) return;
    const intervalMs = 1000 / fps;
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
    rafId = window.requestAnimationFrame(loop);
    return () => {
      window.cancelAnimationFrame(rafId);
      drawNowRef.current = null;
      // r3f left clock.oldTime in seconds; frameloop="always" reads it as a
      // performance.now() time (ms). Re-base it so the next delta is a frame.
      clock.oldTime = performance.now();
    };
  }, [advance, clock, drawNowRef, enabled, fps]);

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
  // Never the screen of a phone, which changes its rate while a finger moves.
  const [cap, hz] = isPhone ? [PHONE_FPS, PHONE_FPS] : [fpsCap, displayHz];
  useEffect(() => {
    controllerRef.current?.setTarget(cap, hz);
  }, [cap, hz, playing]);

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
