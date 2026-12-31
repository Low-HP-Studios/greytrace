import * as THREE from "three";
import { PunchBeat } from "../../anim/punch";
import type { MeleeView } from "../../melee/melee";
import { MELEE, type MeleeBlow } from "../../melee/melee-data";
import type { MeleeModel } from "./melee-model";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth, viewModelKnife } from "./view-model";

const { clamp, lerp } = THREE.MathUtils;

/** Gone after this time (ms), and drawn from this share of the way out until this long after the landing. */
const TRAIL_MS = 105;
const TRAIL_FROM = 0.12;
const TRAIL_UNTIL_MS: Record<MeleeBlow, number> = { slash: 90, back: 90, stab: 90, kick: 0, flying: 130, hook: 190, talon: 210 };
/** It stands: no new place of it (metres). */
const TRAIL_STANDS = 0.012;
/** Of the edge, from its end on: this much of it. */
const TRAIL_WIDE = 0.7;
/** Drawn places of the edge that are kept, and pieces the ribbon is made of. */
const KEPT = 32;
const PIECES = 56;
/** Nearer than this to the camera it is seen by himself (metres). */
const OWN_NEAR = 1.3;
/** One frame further apart than this is another place. */
const FAR = 0.8;

const vertexShader = /* glsl */ `
  attribute vec2 trail; // from the end of the edge to its inside, and how much of it is left
  uniform float gtViewModelScale;
  uniform float gtViewModelDepth;
  varying vec2 vTrail;
  void main() {
    vTrail = trail;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    gl_Position.xy *= gtViewModelScale;
    ${VIEW_MODEL_DEPTH_VERTEX}
  }
`;
const fragmentShader = /* glsl */ `
  varying vec2 vTrail;
  void main() {
    // A pale line where the end of the edge went, in the green of its bars: seen on sand by its edge, on the sky by its core.
    float line = 1.0 - smoothstep(0.05, 0.2, vTrail.x);
    vec3 color = mix(vec3(0.01, 0.2, 0.17), vec3(0.62, 1.0, 0.86), line);
    float alpha = mix(0.5 * (1.0 - vTrail.x) * (1.0 - vTrail.x), 0.85, line) * smoothstep(0.0, 0.03, vTrail.x) * vTrail.y;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const _heel = new THREE.Vector3();
const _end = new THREE.Vector3();
const _camera = new THREE.Matrix4();
const _was = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * The trail of the edge: one ribbon through the places where the edge was drawn. Made with the model and built, drawn once
 * unseen and thrown away with it; its size never changes. It lies in the world, but goes along
 * with him, or in a run it would fly into his face.
 */
export class KnifeTrail {
  readonly root = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.ShaderMaterial({
    // Drawn as large as the knife is, and before the walls with it.
    uniforms: { gtViewModelScale: viewModelKnife, gtViewModelDepth: viewModelDepth },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
  });
  private readonly position = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly trail = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage);
  /** The oldest first: the end of the edge, its inside, and when (ms). */
  private readonly places = new Float32Array(KEPT * 6);
  private readonly times = new Float64Array(KEPT);
  private count = 0;
  private readonly beat = new PunchBeat();
  private camera: THREE.Camera | null = null;
  /** From the world to where that was in the frame before. */
  private readonly stood = new THREE.Matrix4();

  constructor() {
    const index: number[] = [];
    for (let i = 0; i < PIECES; i += 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geometry.setAttribute("position", this.position);
    this.geometry.setAttribute("trail", this.trail);
    this.geometry.setIndex(index);
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    // Whose picture it is. Asked for in every frame, also with nothing to draw.
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.camera = camera;
    };
    this.root.add(mesh);
  }

  /**
   * Once per frame, last of all: the knife is where it is drawn in this frame and its matrices are up to date
   * (`sockets.edgeHeel`, `edgeEnd` and `tip` of the model). `shown` false: it is not drawn. `nowMs` stands in a pause.
   */
  step(view: MeleeView, model: MeleeModel, shown: boolean, nowMs: number): void {
    const { beat, times, places } = this;
    const strikes = shown && view.active && view.item !== "fists";
    if (this.count === 0 && !strikes) return;
    const last = this.count > 0 ? times[this.count - 1] : Number.NEGATIVE_INFINITY;
    if (nowMs < last) this.clear();
    if (this.camera) {
      _camera.compose(this.camera.position, this.camera.quaternion, ONE);
      if (this.count > 0) this.follow(model, this.camera);
      this.stood.copy(_camera).invert();
    }
    if (strikes && nowMs !== last) {
      beat.read(view, MELEE[view.row]);
      if (view.share === 1 && beat.out > TRAIL_FROM && beat.since < TRAIL_UNTIL_MS[view.blow]) this.add(model, nowMs);
    }
    // The oldest ones are over; one of them stays as the end of what is still seen.
    let over = 0;
    while (over < this.count - 1 && nowMs - times[over + 1] >= TRAIL_MS) over += 1;
    if (this.count > 0 && nowMs - times[this.count - 1] >= TRAIL_MS) over = this.count;
    if (over > 0) {
      places.copyWithin(0, over * 6, this.count * 6);
      times.copyWithin(0, over, this.count);
      this.count -= over;
    }
    this.write(nowMs);
  }

  /** Before his own eyes all of it stays where it is in the picture, and from outside it goes on with him. */
  private follow(model: MeleeModel, camera: THREE.Camera): void {
    const { places, stood } = this;
    // V in one frame is another picture.
    if (_heel.copy(camera.position).applyMatrix4(stood).length() > FAR) return;
    if (_end.setFromMatrixPosition(model.root.matrixWorld).distanceTo(camera.position) < OWN_NEAR) stood.premultiply(_camera);
    else {
      _end.setFromMatrixPosition(_was.copy(stood).invert());
      _heel.subVectors(camera.position, _end);
      stood.makeTranslation(_heel);
    }
    for (let i = 0; i < this.count * 2; i += 1) _end.fromArray(places, i * 3).applyMatrix4(stood).toArray(places, i * 3);
  }

  private add({ sockets }: MeleeModel, nowMs: number): void {
    const { places, times } = this;
    _heel.setFromMatrixPosition(sockets.edgeHeel.matrixWorld);
    _end.setFromMatrixPosition(sockets.edgeEnd.matrixWorld);
    _heel.lerpVectors(_end, _heel, TRAIL_WIDE);
    if (this.count > 0) {
      const i = (this.count - 1) * 6;
      const far = Math.hypot(_end.x - places[i], _end.y - places[i + 1], _end.z - places[i + 2]);
      if (far > FAR) this.count = 0;
      else if (far < TRAIL_STANDS) return;
    }
    if (this.count === KEPT) {
      places.copyWithin(0, 6);
      times.copyWithin(0, 1);
      this.count -= 1;
    }
    _end.toArray(places, this.count * 6);
    _heel.toArray(places, this.count * 6 + 3);
    times[this.count] = nowMs;
    this.count += 1;
  }

  /** The ribbon through them. */
  private write(nowMs: number): void {
    const { count, places, times, position, trail } = this;
    if (count < 2) {
      if (this.geometry.drawRange.count !== 0) this.geometry.setDrawRange(0, 0);
      return;
    }
    for (let piece = 0; piece <= PIECES; piece += 1) {
      const along = (piece / PIECES) * (count - 1);
      const i = Math.min(Math.floor(along), count - 2);
      const t = along - i;
      const left = clamp(1 - (nowMs - lerp(times[i], times[i + 1], t)) / TRAIL_MS, 0, 1);
      for (let side = 0; side < 2; side += 1) {
        const to = piece * 2 + side;
        for (let axis = 0; axis < 3; axis += 1) {
          const at = side * 3 + axis;
          position.array[to * 3 + axis] = through(
            places[Math.max(i - 1, 0) * 6 + at], places[i * 6 + at], places[(i + 1) * 6 + at], places[Math.min(i + 2, count - 1) * 6 + at], t,
          );
        }
        trail.array[to * 2] = side;
        trail.array[to * 2 + 1] = left * left;
      }
    }
    position.needsUpdate = trail.needsUpdate = true;
    this.geometry.setDrawRange(0, PIECES * 6);
  }

  /** Another place or another run: nothing may be left of it. */
  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** Geometry and materials that are its own. */
  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A smooth way through four places, between the middle two. */
function through(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
