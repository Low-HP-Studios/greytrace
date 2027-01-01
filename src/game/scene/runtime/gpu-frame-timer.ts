import type * as THREE from "three";

/** The parts of EXT_disjoint_timer_query_webgl2 used here. */
type TimerQueryExtension = {
  TIME_ELAPSED_EXT: number;
  GPU_DISJOINT_EXT: number;
};

/** A sample is this many frames in a row, each timed in up to this many pieces. */
const FRAMES = 3;
const PIECES = 64;
const SAMPLE_INTERVAL_MS = 500;
/** The view changed within a sample: try again soon. */
const RETRY_MS = 100;
/** The extension exists but gives no times: treat it as missing. */
const GIVE_UP_AFTER = 10;
const GIVE_UP_AFTER_MS = 5000;

/**
 * Measures how long the GPU really works on a frame's draws (shadows and
 * scene), about twice a second.
 *
 * A timer query runs from its first to its last command and counts the time
 * the GPU stands idle in between, waiting for the browser to send the next
 * draws. On a fast GPU that is most of it: one query around the whole frame
 * read 2.5 ms for 0.25 ms of work. So a sampled frame is timed in short
 * pieces, a few draws each. The waits hit other pieces in every frame, so the
 * shortest time of each piece over three frames in a row, added up, is the
 * work alone.
 *
 * A result arrives a few frames later and is only read once the browser says
 * it is there, so nothing waits for the GPU.
 */
export class GpuFrameTimer {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly gl: WebGL2RenderingContext;
  private readonly ext: TimerQueryExtension | null;
  private readonly originalDraw: THREE.WebGLRenderer["renderBufferDirect"];
  /** In place of the original only while a sample runs: every other frame costs nothing. */
  private readonly timedDraw: THREE.WebGLRenderer["renderBufferDirect"];
  private readonly queries: WebGLQuery[] = [];

  private sampling = false;
  /** Between `beginFrame` and `endFrame`. What is drawn unseen between two frames must open no query: nothing would end it. */
  private inFrame = false;
  private waiting = false;
  /** The sample's timed frame, or -1 for the frame before them that only counts draws. */
  private frame = 0;
  private piece = 0;
  private draws = 0;
  private sampleDraws = 0;
  private samplePieces = 0;
  private drawsPerPiece = 1;
  private nextSampleMs = 0;
  private startedMs = 0;
  private failures = 0;

  constructor(renderer: THREE.WebGLRenderer) {
    this.renderer = renderer;
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    this.ext = this.gl.getExtension(
      "EXT_disjoint_timer_query_webgl2",
    ) as TimerQueryExtension | null;
    const draw = renderer.renderBufferDirect;
    this.originalDraw = draw;
    this.timedDraw = (camera, scene, geometry, material, object, group) => {
      this.beforeDraw();
      draw.call(renderer, camera, scene, geometry, material, object, group);
    };
  }

  get supported() {
    return this.ext !== null && this.failures < GIVE_UP_AFTER;
  }

  beginFrame(nowMs: number) {
    if (!this.supported) return;
    if (this.waiting) {
      if (nowMs - this.startedMs > GIVE_UP_AFTER_MS) this.failures = GIVE_UP_AFTER;
      return;
    }
    if (!this.sampling) {
      if (nowMs < this.nextSampleMs) return;
      this.sampling = true;
      this.startedMs = nowMs;
      this.frame = -1;
      // Every draw of three goes through here, the shadow pass included.
      this.renderer.renderBufferDirect = this.timedDraw;
    }
    this.draws = 0;
    this.piece = 0;
    this.inFrame = true;
  }

  private beforeDraw() {
    if (!this.inFrame) return;
    if (this.frame >= 0 && this.ext && this.draws % this.drawsPerPiece === 0 && this.piece < PIECES) {
      if (this.piece > 0) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
      this.gl.beginQuery(this.ext.TIME_ELAPSED_EXT, this.query(this.frame, this.piece));
      this.piece += 1;
    }
    this.draws += 1;
  }

  private query(frame: number, piece: number) {
    const index = frame * PIECES + piece;
    return this.queries[index] ??= this.gl.createQuery();
  }

  endFrame() {
    this.inFrame = false;
    if (!this.sampling || !this.ext) return;
    if (this.piece > 0) this.gl.endQuery(this.ext.TIME_ELAPSED_EXT);
    if (this.frame < 0) {
      this.sampleDraws = this.draws;
      this.drawsPerPiece = Math.max(1, Math.ceil(this.draws / PIECES));
    }
    // Other draws than in the frame before: the pieces are not the same any more.
    if (this.draws !== this.sampleDraws || this.draws === 0) {
      this.stopSample();
      this.nextSampleMs = this.startedMs + RETRY_MS;
      return;
    }
    this.samplePieces = this.piece;
    this.frame += 1;
    if (this.frame === FRAMES) {
      this.stopSample();
      this.waiting = true;
      this.nextSampleMs = this.startedMs + SAMPLE_INTERVAL_MS;
    }
  }

  private stopSample() {
    this.sampling = false;
    this.renderer.renderBufferDirect = this.originalDraw;
  }

  /** GPU time (ms) of a finished sample, or -1 when none is ready. */
  read(): number {
    if (!this.waiting || !this.ext) return -1;
    const { gl, ext } = this;
    const last = this.query(FRAMES - 1, this.samplePieces - 1);
    if (!gl.getQueryParameter(last, gl.QUERY_RESULT_AVAILABLE)) return -1;
    this.waiting = false;
    let totalNs = 0;
    for (let piece = 0; piece < this.samplePieces; piece += 1) {
      let shortestNs = Infinity;
      for (let frame = 0; frame < FRAMES; frame += 1) {
        shortestNs = Math.min(
          shortestNs,
          gl.getQueryParameter(this.query(frame, piece), gl.QUERY_RESULT) as number,
        );
      }
      totalNs += shortestNs;
    }
    // Disjoint: the GPU changed its clock meanwhile, the times mean nothing.
    if (gl.getParameter(ext.GPU_DISJOINT_EXT) || !(totalNs > 0)) {
      this.failures += 1;
      return -1;
    }
    this.failures = 0;
    return totalNs / 1e6;
  }

  /** Drops a sample that has begun: no more frames are reported for now. */
  cancel() {
    if (this.sampling) this.stopSample();
  }

  dispose() {
    this.cancel();
    for (const query of this.queries) if (query) this.gl.deleteQuery(query);
    this.queries.length = 0;
    this.waiting = false;
  }
}
