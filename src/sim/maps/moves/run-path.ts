import type { MoveMode, MoveState } from "../../movement/state";

/**
 * The way of a run, kept small: where he was twenty times a second. It is
 * written in the ticks of the movement, so it is the same at any frame rate,
 * and read again by the ghost. Without three or React.
 */

/** Every sixth tick of 120 a second. */
export const PATH_TICKS = 6;
export const PATH_HZ = 20;
/** A longer run has no ghost: nobody races it, and it would fill the browser's storage. */
export const LONGEST_PATH_S = 240;
const MOST = LONGEST_PATH_S * PATH_HZ;

const MODES: readonly MoveMode[] = ["ground", "slide", "air", "wall", "over"];
/** Bits of a sample beside the mode (0 to 4). */
const CROUCHED = 8;
/** He was put here: no way leads from the sample before. */
const PLACED = 16;

/** x, y, z in centimetres, yaw in degrees, what he did. */
const STRIDE = 5;

export type PathSample = {
  x: number; y: number; z: number;
  /** Over the ground and up, metres a second. */
  vx: number; vy: number; vz: number;
  /** Radians. */
  yaw: number;
  mode: MoveMode;
  crouched: boolean;
  /** Put back to a checkpoint just before. */
  placed: boolean;
};

export const createPathSample = (): PathSample =>
  ({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, yaw: 0, mode: "ground", crouched: false, placed: false });

export class RunPath {
  /** STRIDE numbers a sample. */
  private readonly samples: number[];
  private ticks = 0;
  private placed = false;

  constructor(samples: number[] = []) {
    this.samples = samples;
  }

  get count(): number {
    return this.samples.length / STRIDE;
  }

  get seconds(): number {
    return Math.max(0, this.count - 1) / PATH_HZ;
  }

  clear() {
    this.samples.length = this.ticks = 0;
    this.placed = false;
  }

  /** He stands somewhere else from now on. */
  place() {
    this.placed = true;
  }

  /** Once after every tick of a run. */
  record(state: MoveState, yaw: number) {
    const due = this.ticks % PATH_TICKS === 0;
    this.ticks += 1;
    if (!due || this.count >= MOST) return;
    this.samples.push(
      Math.round(state.x * 100), Math.round(state.y * 100), Math.round(state.z * 100), Math.round((yaw * 180) / Math.PI),
      MODES.indexOf(state.mode) + (state.crouched ? CROUCHED : 0) + (this.placed ? PLACED : 0),
    );
    this.placed = false;
  }

  /** The run was longer than what is kept. */
  get isCut(): boolean {
    return this.count >= MOST;
  }

  /** Where he was `timeS` after the start; false before it and after the end. */
  at(timeS: number, out: PathSample): boolean {
    const { samples, count } = this;
    if (timeS < 0 || count < 2) return false;
    const spot = timeS * PATH_HZ;
    const i = Math.min(count - 2, Math.floor(spot));
    const t = spot - i;
    if (t > 1) return false;
    const a = i * STRIDE;
    const b = a + STRIDE;
    const placed = (samples[b + 4] & PLACED) !== 0;
    const flags = samples[a + 4];
    out.mode = MODES[flags & 7] ?? "ground";
    out.crouched = (flags & CROUCHED) !== 0;
    out.placed = (flags & PLACED) !== 0;
    if (placed) {
      // No picture on the way there: he stays until he is there.
      this.stand(a, out);
      return true;
    }
    this.blend(a, b, i, t, out);
    return true;
  }

  private stand(a: number, out: PathSample) {
    const { samples } = this;
    out.x = samples[a] / 100;
    out.y = samples[a + 1] / 100;
    out.z = samples[a + 2] / 100;
    out.vx = out.vy = out.vz = 0;
    out.yaw = (samples[a + 3] * Math.PI) / 180;
  }

  /** A curve through the samples: with straight lines he would kink twenty times a second. */
  private blend(a: number, b: number, i: number, t: number, out: PathSample) {
    const { samples } = this;
    const before = i > 0 && !(samples[a + 4] & PLACED) ? a - STRIDE : a;
    const last = i + 2 < this.count && !(samples[b + STRIDE + 4] & PLACED) ? b + STRIDE : b;
    for (let axis = 0; axis < 3; axis += 1) {
      const p0 = samples[a + axis] / 100;
      const p1 = samples[b + axis] / 100;
      let m0 = (p1 - samples[before + axis] / 100) * (before === a ? 1 : 0.5);
      let m1 = (samples[last + axis] / 100 - p0) * (last === b ? 1 : 0.5);
      // On the ground the curve never goes under or over what he walked on.
      if (axis === 1 && MODES[samples[b + 4] & 7] !== "air" && MODES[samples[a + 4] & 7] !== "air") m0 = m1 = p1 - p0;
      const t2 = t * t;
      const t3 = t2 * t;
      const at = (2 * t3 - 3 * t2 + 1) * p0 + (t3 - 2 * t2 + t) * m0 + (3 * t2 - 2 * t3) * p1 + (t3 - t2) * m1;
      const speed = ((6 * t2 - 6 * t) * (p0 - p1) + (3 * t2 - 4 * t + 1) * m0 + (3 * t2 - 2 * t) * m1) * PATH_HZ;
      if (axis === 0) { out.x = at; out.vx = speed; }
      else if (axis === 1) { out.y = at; out.vy = speed; }
      else { out.z = at; out.vz = speed; }
    }
    const from = samples[a + 3];
    const turn = ((((samples[b + 3] - from) % 360) + 540) % 360) - 180;
    out.yaw = ((from + turn * t) * Math.PI) / 180;
  }

  /** As text for the browser's storage: the steps from sample to sample, most of them in one or two letters. */
  encode(): string {
    const { samples } = this;
    let text = "";
    for (let i = 0; i < samples.length; i += 1) {
      const isFlag = i % STRIDE === 4;
      const value = isFlag ? samples[i] : samples[i] - (i >= STRIDE ? samples[i - STRIDE] : 0);
      // Small numbers of both signs become small ones without a sign.
      let left = value < 0 ? -value * 2 - 1 : value * 2;
      while (left >= 32) {
        text += LETTERS[32 + (left % 32)];
        left = Math.floor(left / 32);
      }
      text += LETTERS[left];
    }
    return text;
  }

  /** Null when it is no way. */
  static decode(text: unknown): RunPath | null {
    if (typeof text !== "string" || text === "" || text.length > MOST * STRIDE * 5) return null;
    const samples: number[] = [];
    let value = 0;
    let scale = 1;
    for (let i = 0; i < text.length; i += 1) {
      const letter = LETTERS.indexOf(text[i]);
      if (letter < 0) return null;
      value += (letter % 32) * scale;
      if (letter >= 32) {
        scale *= 32;
        continue;
      }
      const step = value % 2 ? -(value + 1) / 2 : value / 2;
      const at = samples.length;
      samples.push(at % STRIDE === 4 || at < STRIDE ? step : samples[at - STRIDE] + step);
      value = 0;
      scale = 1;
    }
    return scale === 1 && samples.length % STRIDE === 0 && samples.length >= 2 * STRIDE ? new RunPath(samples) : null;
  }
}

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
