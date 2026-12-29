import { useEffect, useState } from "react";
import { addAfterEffect, addEffect, useThree } from "@react-three/fiber";
import { isPhone } from "../../phone/phone-profile";
import { getPerfMeterMode, perfReadout } from "../../hud/perf-metrics-store";
import { useDisplayHz, watchDisplayRate } from "./display-rate";
import { FrameMeter } from "./frame-meter";
import { phonePace } from "./phone-pace";
import { GpuFrameTimer } from "./gpu-frame-timer";

type FrameMeterDriverProps = {
  /** The canvas draws no frames (menu). */
  paused: boolean;
  /** Upper frame rate limit, 0: none. */
  fpsCap: number;
  /** Drawn resolution relative to the chosen one. */
  renderScale: number;
  /** Off while r3f-perf runs its own timer queries: only one may be open at a time. */
  gpuTiming: boolean;
};

/**
 * Feeds the frame meter for the stats bar. Works only while a bar is mounted
 * and measures only what it shows.
 */
export function FrameMeterDriver({ paused, fpsCap, renderScale, gpuTiming }: FrameMeterDriverProps) {
  const gl = useThree((state) => state.gl);
  const [meter] = useState(() => new FrameMeter());
  const displayHz = useDisplayHz();

  useEffect(() => {
    meter.restart();
    return watchDisplayRate(paused);
  }, [meter, paused]);

  useEffect(() => {
    meter.targetFps = fpsCap > 0 && displayHz > 0 ? Math.min(fpsCap, displayHz) : fpsCap || displayHz;
  }, [displayHz, fpsCap, meter]);

  useEffect(() => {
    perfReadout.renderScale = renderScale;
  }, [renderScale]);

  useEffect(() => {
    let running = false;
    let workStartMs = 0;
    let gpu: GpuFrameTimer | null = null;
    if (!gpuTiming) perfReadout.gpuTiming = false;
    // Around everything the frame does: useFrame callbacks, shadows and draws.
    const stopStart = addEffect(() => {
      const mode = getPerfMeterMode();
      if (mode !== "full" && meter.gpu) {
        meter.gpu.cancel();
        meter.gpu = null;
      }
      if (mode === "off") {
        running = false;
        return;
      }
      if (!running) meter.restart();
      running = true;
      // The screen's rate goes up and down there, and the game's with it.
      if (isPhone) meter.targetFps = phonePace.fps;
      workStartMs = performance.now();
      if (mode === "full" && gpuTiming && !gpu) {
        gpu = new GpuFrameTimer(gl);
        perfReadout.gpuTiming = gpu.supported;
      }
      if (mode === "full") meter.gpu = gpu;
      // The browser's own frame time has no jitter from late callbacks.
      const frameMs = document.timeline.currentTime;
      meter.startFrame(typeof frameMs === "number" ? frameMs : workStartMs);
      meter.gpu?.beginFrame(workStartMs);
    });
    const stopEnd = addAfterEffect(() => {
      if (!running) return;
      meter.gpu?.endFrame();
      meter.addWork(performance.now() - workStartMs);
    });
    return () => {
      stopStart();
      stopEnd();
      meter.gpu = null;
      gpu?.dispose();
    };
  }, [gl, gpuTiming, meter]);

  return null;
}
