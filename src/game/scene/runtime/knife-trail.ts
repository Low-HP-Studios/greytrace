import * as THREE from "three";
import { PunchBeat } from "../../anim/punch";
import type { MeleeView } from "../../melee/melee";
import { MELEE, type MeleeBlow } from "../../melee/melee-data";
import type { MeleeModel } from "./melee-model";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth, viewModelKnife } from "./view-model";

const { clamp, lerp } = THREE.MathUtils;

/** Gone after this time (ms), and drawn from this share of the way out until this long after the landing. */
const TRAIL_MS = 150;
const TRAIL_FROM = 0.12;
const TRAIL_UNTIL_MS: Record<MeleeBlow, number> = { slash: 90, back: 90, stab: 90, kick: 0, flying: 130, hook: 190, talon: 150 };
/** It stands: no new place of it (metres). */
const TRAIL_STANDS = 0.012;
/** The veil behind the streak hangs on this much of the edge, from its end on, and less and less toward its old end. */
const VEIL = 0.75;
/** Half as wide is the streak of a strike at the knife (metres), the same in the picture from this far away on. */
const STREAK = 0.023;
const STREAK_NEAR = 0.9;
/** Nearer than this it gets thinner again, or an edge that turns past his eye leaves a stripe across the picture (metres). */
const STREAK_CLOSE = 0.42;
/** So much of the band is the bright line. */
const LINE = 0.5;
/** It is pointed at the knife too: this wide there, and whole so far from it (metres). Where the knife stands nothing broad is left of it. */
const POINT = 0.12;
const POINTED = 0.14;
/** Drawn places of the edge that are kept, and pieces the ribbon is made of. */
const KEPT = 32;
const PIECES = 56;
/** Nearer than this to the camera it is seen by himself (metres). */
const OWN_NEAR = 1.3;
/** Across one place: the streak from side to side, and the veil from the end of the edge to its inside. */
const ACROSS = 4;
/** One frame further apart than this is another place. */
const FAR = 0.8;

const vertexShader = /* glsl */ `
  attribute vec3 trail; // across it (the streak -1 to 1, the veil 0 to 1), how much of it is left, and 1 for the veil
  uniform float gtViewModelScale;
  uniform float gtViewModelDepth;
  varying vec3 vTrail;
  void main() {
    vTrail = trail;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    gl_Position.xy *= gtViewModelScale;
    ${VIEW_MODEL_DEPTH_VERTEX}
  }
`;
const fragmentShader = /* glsl */ `
  uniform float gtLine;
  varying vec3 vTrail;
  void main() {
    // A band where the end of the edge went: a thin line, almost white at the knife, in the green of its bars, which goes
    // over into the teal of its boards, with a dark rim for sand and sky; behind it hangs a veil in the same teal.
    float left = vTrail.y;
    float far = abs(vTrail.x);
    float line = 1.0 - smoothstep(gtLine * 0.1, gtLine * 0.6, far);
    float band = 1.0 - smoothstep(0.45, 0.8, far);
    vec3 bars = mix(vec3(0.02, 0.5, 0.42), vec3(0.45, 0.98, 0.3), smoothstep(0.2, 0.85, left) * (1.0 - 0.55 * far));
    vec3 streak = mix(mix(vec3(0.0, 0.1, 0.1), bars, band), vec3(0.97, 1.0, 0.93), line * smoothstep(0.3, 0.9, left));
    float streakAlpha = (1.0 - smoothstep(0.6, 1.0, far)) * smoothstep(0.0, 0.5, left) * mix(0.55, 0.95, band);
    float veil = (1.0 - vTrail.x) * (1.0 - vTrail.x) * left * left * 0.5;
    gl_FragColor = mix(vec4(streak, streakAlpha), vec4(mix(vec3(0.01, 0.24, 0.22), vec3(0.2, 0.75, 0.5), left * (1.0 - vTrail.x)), veil), step(0.5, vTrail.z));
    #include <colorspace_fragment>
  }
`;

const _heel = new THREE.Vector3();
const _end = new THREE.Vector3();
const _next = new THREE.Vector3();
const _front = new THREE.Vector3();
const _tail = new THREE.Vector3();
const _way = new THREE.Vector3();
const _side = new THREE.Vector3();
const _camera = new THREE.Matrix4();
const _was = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * The trail of the edge through the places where it was drawn: a streak that always turns its face to the camera, because the
 * claw often points along its way of looking, and a veil along the edge itself. Made with the model and built, drawn once
 * unseen and thrown away with it; its size never changes. It lies in the world, but goes along
 * with him, or in a run it would fly into his face.
 */
export class KnifeTrail {
  readonly root = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  /** The band, and how much of it the bright line is. */
  private readonly wide: number;
  private readonly material = new THREE.ShaderMaterial({
    // Drawn as large as the knife is, and before the walls with it.
    uniforms: { gtViewModelScale: viewModelKnife, gtViewModelDepth: viewModelDepth, gtLine: { value: 1 } },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
  });
  private readonly position = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * ACROSS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly trail = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * ACROSS * 3), 3).setUsage(THREE.DynamicDrawUsage);
  /** The oldest first: the end of the edge, its inside, and when (ms). */
  private readonly places = new Float32Array(KEPT * 6);
  private readonly times = new Float64Array(KEPT);
  private count = 0;
  private readonly beat = new PunchBeat();
  private camera: THREE.Camera | null = null;
  /** From the world to where that was in the frame before. */
  private readonly stood = new THREE.Matrix4();

  /** `share`: so much as wide as after a strike, with a line that is as wide as there. */
  constructor(share = 1) {
    this.wide = STREAK * share;
    this.material.uniforms.gtLine.value = LINE / share;
    const index: number[] = [];
    for (const at of [2, 0]) {
      for (let i = 0; i < PIECES; i += 1) {
        const [here, next] = [i * ACROSS + at, (i + 1) * ACROSS + at];
        index.push(here, here + 1, next, here + 1, next + 1, next);
      }
    }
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
      if (view.share === 1 && view.blow !== "kick" && beat.out > TRAIL_FROM && beat.since < TRAIL_UNTIL_MS[view.blow]) this.add(model, nowMs);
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
    _heel.lerpVectors(_end, _heel, VEIL);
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
    const { count, times, position, trail } = this;
    if (count < 2) {
      if (this.geometry.drawRange.count !== 0) this.geometry.setDrawRange(0, 0);
      return;
    }
    _front.fromArray(this.places, (count - 1) * 6);
    _tail.fromArray(this.places);
    for (let piece = 0; piece <= PIECES; piece += 1) {
      const along = (piece / PIECES) * (count - 1);
      const i = Math.min(Math.floor(along), count - 2);
      const t = along - i;
      const left = clamp(1 - (nowMs - lerp(times[i], times[i + 1], t)) / TRAIL_MS, 0, 1);
      this.read(i, t, 0, _end);
      this.read(i, t, 3, _heel);
      // (Its way at this place, from a little before it to a little after it.)
      this.read(i, Math.max(0, t - 0.05), 0, _way);
      this.read(i, Math.min(1, t + 0.05), 0, _next);
      _way.subVectors(_next, _way);
      _side.set(0, 0, 0);
      if (this.camera) {
        const far = _next.subVectors(this.camera.position, _end).length();
        _side.crossVectors(_way, _next);
        if (_side.lengthSq() > 1e-14) _side.setLength(this.wide * Math.max(Math.min(1, far / STREAK_CLOSE), far / STREAK_NEAR) * left * lerp(POINT, 1, Math.min(1, _front.distanceTo(_end) / POINTED)) * Math.min(1, _tail.distanceTo(_end) / POINTED));
      }
      const to = piece * ACROSS;
      for (let across = 0; across < ACROSS; across += 1) {
        const veil = across > 1;
        if (veil) _next.lerpVectors(_end, _heel, (across - 2) * left);
        else _next.copy(_end).addScaledVector(_side, across * 2 - 1);
        _next.toArray(position.array, (to + across) * 3);
        trail.setXYZ(to + across, veil ? across - 2 : across * 2 - 1, left, veil ? 1 : 0);
      }
    }
    position.needsUpdate = trail.needsUpdate = true;
    this.geometry.setDrawRange(0, PIECES * 12);
  }

  /** A place between two kept ones, of the end of the edge or (`at` 3) of its inside. */
  private read(i: number, t: number, at: number, out: THREE.Vector3): void {
    const { places, count } = this;
    for (let axis = 0; axis < 3; axis += 1) {
      const n = at + axis;
      out.setComponent(axis, through(
        places[Math.max(i - 1, 0) * 6 + n], places[i * 6 + n], places[(i + 1) * 6 + n], places[Math.min(i + 2, count - 1) * 6 + n], t,
      ));
    }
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
