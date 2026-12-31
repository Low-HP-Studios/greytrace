import * as THREE from "three";

/**
 * Seconds on the effects' own clock, shared by every effect shader. An effect
 * is written once when it starts (a trail again when its bullet hits somebody, and
 * for two or three frames while its tail hangs on the muzzle); from then on the vertex shader works out where it is from its age,
 * so nothing is computed or uploaded per frame.
 */
export const fxTime = { value: 0 };
/** How far the gun is raised to the eye (0 to 1): effects keep off the middle of the view then. */
export const fxAim = { value: 0 };
/** The radius of the scope's glass on the screen while one looks through it, 1 being half its height; 0: none. */
export const fxGlass = { value: 0 };
let epochMs = 0;

export function setFxTime(nowMs: number): void {
  fxTime.value = (nowMs - epochMs) / 1000;
}

/** Start time of an effect that begins at `nowMs`. */
export function fxSeconds(nowMs: number): number {
  return (nowMs - epochMs) / 1000;
}

/** Starts the clock again, so a shader float keeps its precision in a long session. */
export function restartFxClock(nowMs: number): void {
  epochMs = nowMs;
  fxTime.value = 0;
}

const FLOATS = 4;
/** Long before any clock time: an instance with this start time is dead. */
const NEVER = -1e6;

/**
 * A fixed number of instanced pieces (quads; the cases have a shape), written in turn: the newest effect takes
 * the place of the oldest. Every instance is `vectors` vec4 attributes in one
 * interleaved buffer; the first vec4 must end with the start time, and dead
 * instances are the shader's job (it collapses them to a point). Writing
 * allocates nothing, and only the part written since the last frame is sent
 * to the GPU, in one piece.
 */
export class InstanceRing {
  readonly geometry = new THREE.InstancedBufferGeometry();
  readonly array: Float32Array;
  readonly stride: number;
  private readonly buffer: THREE.InstancedInterleavedBuffer;
  private readonly dirty = { start: 0, count: 0 };
  private readonly capacity: number;
  private next = 0;
  private aliveUntilMs = Number.NEGATIVE_INFINITY;

  constructor(quad: THREE.BufferGeometry, capacity: number, attributes: readonly string[]) {
    this.capacity = capacity;
    this.stride = attributes.length * FLOATS;
    this.array = new Float32Array(capacity * this.stride);
    this.buffer = new THREE.InstancedInterleavedBuffer(this.array, this.stride);
    this.buffer.setUsage(THREE.DynamicDrawUsage);
    this.geometry.setIndex(quad.getIndex());
    this.geometry.setAttribute("position", quad.getAttribute("position"));
    attributes.forEach((name, i) => {
      this.geometry.setAttribute(name, new THREE.InterleavedBufferAttribute(this.buffer, FLOATS, i * FLOATS));
    });
    this.clear();
  }

  /** Index in `array` of the instance to write; it lives until `untilMs`. */
  claim(untilMs: number): number {
    if (untilMs > this.aliveUntilMs) this.aliveUntilMs = untilMs;
    const start = this.next * this.stride;
    this.next = (this.next + 1) % this.capacity;
    this.geometry.instanceCount = Math.max(this.geometry.instanceCount, start / this.stride + 1);

    this.send(start);
    return start;
  }

  /** Whether an effect that started at `startS` still has its place in the buffer. */
  holds(start: number, startS: number): boolean {
    return this.array[start + FLOATS - 1] === Math.fround(startS);
  }

  /** Changes one value of a living instance. */
  set(start: number, offset: number, value: number): void {
    this.array[start + offset] = value;
    this.send(start);
  }

  /** Moves one point of a living instance. */
  setPoint(start: number, offset: number, point: THREE.Vector3): void {
    point.toArray(this.array, start + offset);
    this.send(start);
  }

  /** Ends an effect before its time. */
  end(start: number): void {
    this.set(start, FLOATS - 1, NEVER);
  }

  /** The instance goes to the GPU with this frame. */
  private send(start: number): void {
    const { buffer, dirty } = this;
    buffer.needsUpdate = true;
    if (buffer.updateRanges.length === 0) {
      dirty.start = start;
      dirty.count = this.stride;
      buffer.updateRanges.push(dirty);
      return;
    }
    const end = Math.max(dirty.start + dirty.count, start + this.stride);
    dirty.start = Math.min(dirty.start, start);
    dirty.count = end - dirty.start;
  }

  /**
   * Once everything has died, the next effect starts at the front again and
   * only one (dead) instance is drawn: it keeps the shader in use, so the first
   * shot has nothing left to build.
   */
  rest(nowMs: number): void {
    if (this.next === 0 && this.geometry.instanceCount === 1) return;
    if (nowMs > this.aliveUntilMs) this.clear();
  }

  /** Dev (behaviour probe): the values of the last instance written. */
  newest(): Float32Array {
    const last = (this.next + this.capacity - 1) % this.capacity;
    return this.array.subarray(last * this.stride, (last + 1) * this.stride);
  }

  clear(): void {
    for (let i = FLOATS - 1; i < this.array.length; i += this.stride) this.array[i] = NEVER;
    this.next = 0;
    this.aliveUntilMs = Number.NEGATIVE_INFINITY;
    this.geometry.instanceCount = 1;
    this.dirty.start = 0;
    this.dirty.count = this.array.length;
    if (this.buffer.updateRanges.length === 0) this.buffer.updateRanges.push(this.dirty);
    this.buffer.needsUpdate = true;
  }
}

/** Corners at -1 and 1; most effects are a flat piece placed by its own shader. */
export const fxQuad = new THREE.PlaneGeometry(2, 2);
