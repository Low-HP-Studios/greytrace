import type * as THREE from "three";
import type { PerfMetrics } from "../../types";

const SAMPLE_INTERVAL_SECONDS = 0.2;
const FRAME_MS_EMA_ALPHA = 0.12;
const FRAME_BUDGET_MS = 1000 / 60;

/** Accumulates frame timings and emits PerfMetrics roughly every 200 ms. */
export class PerfSampler {
  private accumulator = 0;
  private frameMsEma = 0;
  private frameCount = 0;
  private elapsed = 0;

  sample(delta: number, gl: THREE.WebGLRenderer): PerfMetrics | null {
    this.accumulator += delta;
    this.elapsed += delta;
    this.frameCount += 1;

    const frameMs = delta * 1000;
    this.frameMsEma = this.frameMsEma === 0
      ? frameMs
      : this.frameMsEma * (1 - FRAME_MS_EMA_ALPHA) +
        frameMs * FRAME_MS_EMA_ALPHA;

    if (this.accumulator < SAMPLE_INTERVAL_SECONDS) {
      return null;
    }

    const fps = this.elapsed > 0 ? this.frameCount / this.elapsed : 0;
    const cpuUtilPercent = Math.min(
      100,
      Math.round((this.frameMsEma / FRAME_BUDGET_MS) * 100),
    );
    const draws = gl.info.render.calls;
    const tris = gl.info.render.triangles;
    const gpuUtilPercent = Math.min(
      100,
      Math.round(Math.min(100, (draws / 4000) * 42 + (tris / 2_500_000) * 58)),
    );
    this.accumulator = 0;
    this.elapsed = 0;
    this.frameCount = 0;
    return {
      fps,
      frameMs,
      cpuUtilPercent,
      gpuUtilPercent,
      drawCalls: draws,
      triangles: tris,
      geometries: gl.info.memory.geometries,
      textures: gl.info.memory.textures,
    };
  }
}
