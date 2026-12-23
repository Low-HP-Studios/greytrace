import {
  notifyPerfReadout,
  PERF_GRAPH_COLUMNS,
  PERF_TICK_MS,
  perfReadout,
} from "../../hud/perf-metrics-store";
import type { GpuFrameTimer } from "./gpu-frame-timer";

/** FPS, CPU and GPU are averages over this many ticks (one second). */
const AVERAGE_TICKS = 4;
const TEXT_EVERY_TICKS = 2;
/** While the view changes too fast for a GPU sample, the last one stands this long. */
const GPU_HOLD_TICKS = 12;
/** The 1% low looks this far back ... */
const LOW_WINDOW_MS = 10_000;
/** ... and needs this many frames to have a slowest 1% at all. */
const LOW_MIN_FRAMES = 100;
/** Enough for ten seconds at 400 fps; faster than that it looks back less far. */
const FRAME_RING = 4096;
/** After a start the first shaders and uploads land here: not a sign of steady play. */
const WARM_UP_MS = 1000;
/** No frame for this long: the page or the canvas stood still, which is not a slow frame. */
const BREAK_MS = 1000;

/** Below this share of the reachable rate the frame rate is a problem ... */
const SLOW_SHARE = 0.85;
/** ... until it is back above this one. */
const SLOW_OVER_SHARE = 0.92;
/** The slowest 1% take over twice the usual time, and long enough to see. */
const UNEVEN_SHARE = 0.45;
const UNEVEN_FPS = 60;
/** With a low frame rate, a side that fills this much of the frame is the reason. */
const LIMIT_PERCENT = 80;
/** Text updates a problem must last before it shows (and be gone before it clears). */
const ALARM_STEPS = 3;

/** Turns on after `ALARM_STEPS` bad checks in a row, more or less, and off the same way. */
class Alarm {
  on = false;
  private level = 0;

  update(bad: boolean) {
    this.level = Math.min(ALARM_STEPS, Math.max(0, this.level + (bad ? 1 : -1)));
    if (this.level === ALARM_STEPS) this.on = true;
    if (this.level === 0) this.on = false;
    return this.on;
  }

  clear() {
    this.on = false;
    this.level = 0;
  }
}

/**
 * Measures the frames the game really draws and fills `perfReadout`:
 *
 * - FPS and frame time: frames started over the time they took;
 * - 1% low: the average of the slowest 1% of the last ten seconds' frames;
 * - CPU: the main thread's work per frame against the time between frames;
 * - GPU: timer queries (GpuFrameTimer) against the same time.
 *
 * All are the game's own load, not the PC's. Times come in as parameters;
 * nothing is allocated per frame.
 */
export class FrameMeter {
  gpu: GpuFrameTimer | null = null;
  /** Frame rate the player can get: the FPS cap or the display's rate; 0: unknown. */
  targetFps = 0;

  private lastFrameMs = -1;
  /** Work of the frame that `lastFrameMs` started. */
  private lastWorkMs = 0;
  private sinceStartMs = 0;

  private readonly frames = new Float32Array(FRAME_RING);
  private readonly sorted = new Float32Array(FRAME_RING);
  private frameHead = 0;
  private frameCount = 0;

  private tickFrames = 0;
  private tickMs = 0;
  private tickWorkMs = 0;
  private tickLongestMs = 0;
  private tickGpuMs = 0;
  private tickGpuSamples = 0;
  private ticks = 0;
  private lastGpuMs = 0;
  private gpuHoldTicks = 0;
  private readonly framesPerTick = new Float32Array(AVERAGE_TICKS);
  private readonly msPerTick = new Float32Array(AVERAGE_TICKS);
  private readonly workPerTick = new Float32Array(AVERAGE_TICKS);
  private readonly gpuMsPerTick = new Float32Array(AVERAGE_TICKS);
  private readonly gpuSamplesPerTick = new Float32Array(AVERAGE_TICKS);

  private readonly slow = new Alarm();
  private readonly uneven = new Alarm();
  private readonly cpuLimits = new Alarm();
  private readonly gpuLimits = new Alarm();

  /** Forgets everything: a new range, or the page stood still. */
  restart() {
    this.lastFrameMs = -1;
    this.lastWorkMs = 0;
    this.sinceStartMs = 0;
    this.frameHead = 0;
    this.frameCount = 0;
    this.ticks = 0;
    this.gpuHoldTicks = 0;
    this.clearTick();
    this.framesPerTick.fill(0);
    this.msPerTick.fill(0);
    this.workPerTick.fill(0);
    this.gpuMsPerTick.fill(0);
    this.gpuSamplesPerTick.fill(0);
    this.slow.clear();
    this.uneven.clear();
    this.cpuLimits.clear();
    this.gpuLimits.clear();
    perfReadout.ready = false;
    perfReadout.graph.fill(0);
    perfReadout.graphHitch.fill(0);
    perfReadout.graphHead = 0;
  }

  /** A frame starts at `frameMs`; the work reported since belongs to the one before. */
  startFrame(frameMs: number) {
    const gpuMs = this.gpu ? this.gpu.read() : -1;
    if (gpuMs >= 0) {
      this.tickGpuMs += gpuMs;
      this.tickGpuSamples += 1;
    }
    const intervalMs = frameMs - this.lastFrameMs;
    if (this.lastFrameMs < 0 || intervalMs > BREAK_MS) {
      this.restart();
      this.lastFrameMs = frameMs;
      return;
    }
    if (intervalMs <= 0) return;
    this.lastFrameMs = frameMs;
    this.sinceStartMs += intervalMs;
    this.tickFrames += 1;
    this.tickMs += intervalMs;
    this.tickWorkMs += this.lastWorkMs;
    this.lastWorkMs = 0;
    if (this.sinceStartMs > WARM_UP_MS) {
      this.tickLongestMs = Math.max(this.tickLongestMs, intervalMs);
      this.frames[this.frameHead] = intervalMs;
      this.frameHead = (this.frameHead + 1) % FRAME_RING;
      this.frameCount = Math.min(FRAME_RING, this.frameCount + 1);
    }
    if (this.tickMs >= PERF_TICK_MS) this.closeTick();
  }

  /** Main-thread work (ms) that belongs to the frame started last. */
  addWork(ms: number) {
    this.lastWorkMs += ms;
  }

  private clearTick() {
    this.tickFrames = 0;
    this.tickMs = 0;
    this.tickWorkMs = 0;
    this.tickLongestMs = 0;
    this.tickGpuMs = 0;
    this.tickGpuSamples = 0;
  }

  private closeTick() {
    const slot = this.ticks % AVERAGE_TICKS;
    this.framesPerTick[slot] = this.tickFrames;
    this.msPerTick[slot] = this.tickMs;
    this.workPerTick[slot] = this.tickWorkMs;
    this.gpuMsPerTick[slot] = this.tickGpuMs;
    this.gpuSamplesPerTick[slot] = this.tickGpuSamples;
    this.ticks += 1;

    const budgetMs = 1000 / (this.targetFps || 60);
    const head = perfReadout.graphHead;
    perfReadout.graph[head] = this.tickLongestMs / budgetMs;
    perfReadout.graphHitch[head] =
      this.tickLongestMs > Math.max(budgetMs / UNEVEN_SHARE, 1000 / UNEVEN_FPS) ? 1 : 0;
    perfReadout.graphHead = (head + 1) % PERF_GRAPH_COLUMNS;
    this.clearTick();

    if (this.ticks % TEXT_EVERY_TICKS === 0) this.updateNumbers();
    notifyPerfReadout();
  }

  private updateNumbers() {
    let frames = 0;
    let ms = 0;
    let workMs = 0;
    let gpuMs = 0;
    let gpuSamples = 0;
    for (let slot = 0; slot < AVERAGE_TICKS; slot += 1) {
      frames += this.framesPerTick[slot];
      ms += this.msPerTick[slot];
      workMs += this.workPerTick[slot];
      gpuMs += this.gpuMsPerTick[slot];
      gpuSamples += this.gpuSamplesPerTick[slot];
    }
    const frameMs = ms / frames;
    const fps = 1000 / frameMs;
    const cpuPercent = Math.min(100, (workMs / ms) * 100);
    if (gpuSamples > 0) {
      this.lastGpuMs = gpuMs / gpuSamples;
      this.gpuHoldTicks = GPU_HOLD_TICKS;
    } else {
      this.gpuHoldTicks -= TEXT_EVERY_TICKS;
    }
    const gpuPercent = this.gpuHoldTicks > 0
      ? Math.min(100, (this.lastGpuMs / frameMs) * 100)
      : -1;
    const lowFps = this.onePercentLow();

    const slow = fps < this.targetFps * (this.slow.on ? SLOW_OVER_SHARE : SLOW_SHARE);
    perfReadout.ready = true;
    perfReadout.fps = fps;
    perfReadout.frameMs = frameMs;
    perfReadout.lowFps = lowFps;
    perfReadout.cpuPercent = cpuPercent;
    perfReadout.gpuPercent = gpuPercent;
    if (this.gpu) perfReadout.gpuTiming = this.gpu.supported;
    perfReadout.slow = this.slow.update(slow);
    perfReadout.uneven = this.uneven.update(
      lowFps > 0 && lowFps < UNEVEN_FPS && lowFps < fps * UNEVEN_SHARE,
    );
    perfReadout.cpuLimits = this.cpuLimits.update(slow && cpuPercent >= LIMIT_PERCENT);
    perfReadout.gpuLimits = this.gpuLimits.update(slow && gpuPercent >= LIMIT_PERCENT);
    perfReadout.textVersion += 1;
  }

  private onePercentLow() {
    let count = 0;
    let ms = 0;
    while (count < this.frameCount && ms < LOW_WINDOW_MS) {
      const frame = this.frames[(this.frameHead - 1 - count + FRAME_RING) % FRAME_RING];
      this.sorted[count] = frame;
      ms += frame;
      count += 1;
    }
    if (count < LOW_MIN_FRAMES) return 0;
    const slowest = Math.floor(count / 100);
    const sorted = this.sorted.subarray(0, count).sort();
    let slowestMs = 0;
    for (let index = count - slowest; index < count; index += 1) slowestMs += sorted[index];
    return (1000 * slowest) / slowestMs;
  }
}
