/**
 * The live 3D picture of Customize: one canvas, one renderer and one scene in the
 * light of the range. A page gives it a place (`attach`), the inspector a model to show (`show`).
 *
 * - The canvas lies under the whole page and `setRoom` says what its panels cover; the model stands in
 *   the middle of the rest, so a close up has space and the panels never change its size.
 * - The model turns and the camera only tilts, so light and shadow stay where they are.
 * - The sun always casts, for a gun too: shadows are part of every shader, which would be built twice.
 * - Frames are drawn only while a page shows the canvas.
 */
import { isPhone } from "../../phone/phone-profile";
import * as THREE from "three";
import { DAY_ENVIRONMENT } from "../../scene/day-environment";
import { gunSide } from "../../scene/runtime/gun-side";
import { viewModelArms, viewModelDepth, viewModelScale } from "../../scene/runtime/view-model";
import { createSkyEnvironment } from "../../scene/sky-environment";
import { lightPictureScene } from "./menu-scene";
import type { PlayPlace } from "../play/play-places";
import { PlaceView } from "./place-view";
import { findLookup, letGoOfLookup } from "./shared-lookup";
import { type ViewLimits, ViewPoint, type ViewPose } from "./view-point";

const FOV = 18;
const MAX_PIXELS = 3_200_000;
const MAX_PIXEL_RATIO = 2;
/** At rest a frame is left out if the last one is younger: about 60 a second on a fast display. */
const REST_FRAME_MS = 12;
/** Radians a pixel. Closer up the model turns slower, or a detail is gone at once. */
const TURN_PER_PIXEL = 0.0085;
const TILT_PER_PIXEL = 0.006;
const ZOOM_PER_WHEEL = 0.0014;
/** Longest time (ms) between the last move and letting go that still counts as a flick. */
const FLICK_MS = 60;
/** Radians a second. */
const MAX_SPIN = 12;
/** Seconds of one slow swing to both sides at rest, and how fast it starts and stops (1/s). */
const SWAY_SECONDS = 15;
const SWAY_EASE = 2;
/** A new model swings in from here, radians. */
const SWING_IN = -0.3;
/** Zoomed in further than this, the page takes back what it writes over the picture. */
const CLOSE_FROM = 1.3;

export type Subject = ViewLimits & {
  key: string;
  root: THREE.Object3D;
  /** What takes his shadow, in `root`; a place has its own. */
  ground?: THREE.Object3D;
  /** Metres that have to fit at zoom 1. */
  width: number;
  height: number;
  /** Radians to each side at rest; 0 for one that moves by itself. */
  sway: number;
  /** A body: with the gun in the left hand it is drawn turned round, as in play (`gun-side.ts`). */
  handed?: boolean;
  views: Record<string, ViewPose>;
  /** The view it is shown in first, and that puts everything back. */
  start: string;
  /** Before every frame; the model stands in the world unturned for it. */
  step?: (dt: number, nowMs: number) => void;
};

/** CSS pixels at each side of the canvas that are under the page's own panels. */
export type Room = { left: number; right: number; top: number; bottom: number };

const prefersStill = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

export class LiveView {
  readonly canvas = document.createElement("canvas");
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly camera = new THREE.PerspectiveCamera(FOV, 1, 0.05, 40);
  readonly skyLight: THREE.Texture;
  /** Told the name of the view that was asked for, null once it was turned or zoomed by hand, and whether it is close. */
  onView: ((view: string | null, close: boolean) => void) | null = null;
  /** Told when the driver has taken the canvas away: nothing here can be drawn any more. */
  onLost: (() => void) | null = null;
  private readonly sky: THREE.WebGLRenderTarget;
  private readonly sun: THREE.DirectionalLight;
  /** The picture of a place he stands in, on the Play page. */
  readonly place: PlaceView;
  /** Turns the model; `shift` puts the point looked at into the middle. */
  private readonly turn = new THREE.Group();
  private readonly shift = new THREE.Group();
  private readonly view = new ViewPoint();
  /** Shared with the game's renderer; known from the first model that is drawn. */
  private lookup: THREE.Texture | null = null;
  private subject: Subject | null = null;
  private room: Room = { left: 0, right: 0, top: 0, bottom: 0 };
  private width = 1;
  private height = 1;
  private viewName: string | null = null;
  /** Where a glance goes back to. */
  private before: { name: string | null; pose: ViewPose } | null = null;
  /** Views it still goes to by itself, and how long it has been under way (ms). */
  private stops: readonly (readonly [atMs: number, view: string])[] = [];
  private tourMs = 0;
  private swaying = false;
  private swayShare = 0;
  private swayTime = 0;
  private moving = false;
  private last = 0;
  private frame = 0;
  private host: HTMLElement | null = null;
  private readonly watch = new ResizeObserver(() => this.resize());
  private readonly stop = new AbortController();

  /** Throws where there is no WebGL. */
  constructor() {
    this.renderer = new THREE.WebGLRenderer({ canvas: this.canvas, alpha: true, antialias: true });
    const { renderer, scene } = this;
    renderer.setClearColor(0x000000, 0);
    renderer.toneMapping = THREE.NeutralToneMapping;
    renderer.toneMappingExposure = DAY_ENVIRONMENT.lighting.exposure;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    this.sky = createSkyEnvironment(renderer);
    this.skyLight = this.sky.texture;
    const lights = lightPictureScene(scene, this.skyLight);
    this.place = new PlaceView(renderer, scene, lights);
    this.sun = lights.sun;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    this.sun.shadow.normalBias = 0.01;
    this.turn.add(this.shift);
    scene.add(this.turn);
    this.canvas.className = "gt-live-canvas";
    this.listen();
  }

  get current() {
    return this.subject;
  }

  /** The page's place for it, where every visit starts in the first view; null takes it out of the page and stops the frames. */
  attach(host: HTMLElement | null) {
    if (this.stop.signal.aborted) return;
    if (this.host === host) {
      // It rested.
      if (host && this.frame === 0) this.frame = requestAnimationFrame(this.tick);
      return;
    }
    this.watch.disconnect();
    cancelAnimationFrame(this.frame);
    this.canvas.remove();
    this.host = host;
    this.view.dragging = false;
    if (!host) return;
    host.append(this.canvas);
    this.watch.observe(host);
    this.startOver();
    this.resize();
    this.last = performance.now(); // eslint-disable-line no-restricted-properties -- real time: the menu, the range is not running
    this.frame = requestAnimationFrame(this.tick);
  }

  /** No more frames until the next `attach`: what is seen stays, and a new size is still drawn. */
  rest() {
    cancelAnimationFrame(this.frame);
    this.frame = 0;
  }

  setRoom(room: Room) {
    this.room = room;
    this.placeCamera();
  }

  /** `keepView`: what is shown now is seen from where the one before was. `place`: in whose picture he stands. */
  show(subject: Subject, keepView = false, place: PlayPlace | null = null) {
    this.stand(place);
    if (this.subject === subject) return;
    this.shift.clear();
    this.subject = subject;
    this.shift.add(subject.root);
    this.view.setLimits(subject);
    this.view.still = prefersStill();
    const half = Math.max(subject.width, subject.height) * 0.75;
    const { camera } = this.sun.shadow;
    Object.assign(camera, { left: -half, right: half, top: half, bottom: -half * 1.4, near: 0.1, far: 12 });
    camera.updateProjectionMatrix();
    if (!keepView) this.startOver();
    this.placeCamera();
  }

  private stand(place: PlayPlace | null) {
    if (place === null && !this.place.active) return;
    this.place.set(place);
    this.placeCamera();
  }

  /** What is shown swings into its first view, wherever it was looked at from. */
  private startOver() {
    if (!this.subject) return;
    this.view.still = prefersStill();
    this.swayTime = 0;
    this.swayShare = 0;
    this.lookFrom(this.subject.start, SWING_IN);
  }

  /** Takes the model away, for one that is still on its way. */
  clear() {
    this.shift.clear();
    this.subject = null;
    this.stand(null);
  }

  look(view: string) {
    this.view.still = prefersStill();
    this.lookFrom(view, null);
  }

  /** One view after the other, each so long after the start. Whoever turns it, or picks another view, ends that. */
  tour(stops: readonly (readonly [atMs: number, view: string])[]) {
    this.tourMs = 0;
    this.stops = stops;
  }

  private goOn(dt: number) {
    if (this.stops.length === 0) return;
    this.tourMs += dt * 1000;
    const [[atMs, view], ...rest] = this.stops;
    if (this.tourMs < atMs) return;
    this.look(view);
    this.stops = rest;
  }

  /** The view it is in, once more: what it looks at has moved. Nothing after a turn or a zoom by hand. */
  lookAgain() {
    if (this.viewName) this.look(this.viewName);
  }

  private lookFrom(name: string, from: number | null) {
    const pose = this.subject?.views[name];
    if (pose) this.lookAt(name, pose, from);
  }

  private lookAt(name: string | null, pose: ViewPose, from: number | null) {
    this.before = null;
    this.stops = [];
    this.view.look(pose, from);
    this.viewName = name;
    this.swaying = name === this.subject!.start;
    this.onView?.(name, pose.zoom > CLOSE_FROM);
  }

  /**
   * A view for as long as the page is about something in it. Nothing moves if one sees it already, from
   * whatever side. `glanceBack` ends it; turning, zooming or picking a view keeps what one sees then.
   */
  glance(name: string) {
    const pose = this.subject?.views[name];
    if (!pose || this.before || this.view.sees(pose)) return;
    const before = { name: this.viewName, pose: this.view.save() };
    this.look(name);
    this.before = before;
  }

  glanceBack() {
    if (!this.before) return;
    this.view.still = prefersStill();
    this.lookAt(this.before.name, this.before.pose, null);
  }

  turnBy(yaw: number, tilt: number) {
    if (!this.subject) return;
    this.view.turnBy(yaw, tilt);
    this.byHand();
  }

  /** `x`, `y`: CSS pixels from the middle of the free room. What is there stays there. */
  zoomBy(factor: number, x = 0, y = 0) {
    if (!this.subject) return;
    this.view.zoomBy(factor, x, y, this.scale());
    this.byHand();
  }

  private byHand() {
    this.before = null;
    this.stops = [];
    this.viewName = null;
    this.swaying = false;
    this.onView?.(null, this.view.to.zoom > CLOSE_FROM);
  }

  /** Pixels a metre at zoom 1. */
  private scale() {
    const { subject, room, width, height } = this;
    if (!subject) return 1;
    return Math.max(1, Math.min((width - room.left - room.right) / subject.width, (height - room.top - room.bottom) / subject.height));
  }

  private resize() {
    if (!this.host) return;
    const { clientWidth, clientHeight } = this.host;
    if (clientWidth === 0 || clientHeight === 0) return;
    this.width = clientWidth;
    this.height = clientHeight;
    const ratio = Math.min(window.devicePixelRatio, MAX_PIXEL_RATIO, Math.sqrt(MAX_PIXELS / (clientWidth * clientHeight)));
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.placeCamera();
    this.draw();
  }

  private placeCamera() {
    const { camera, width, height, room, place } = this;
    // It cuts the picture itself, in each frame.
    if (place.active) return;
    camera.fov = FOV;
    camera.aspect = width / height;
    camera.setViewOffset(width, height, (room.right - room.left) / 2, (room.bottom - room.top) / 2, width, height);
  }

  private readonly tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    if (!this.moving && now - this.last < REST_FRAME_MS) return;
    const dt = Math.min(0.05, Math.max(0, now - this.last) / 1000);
    this.last = now;
    this.step(dt, now);
    this.draw();
  };

  private step(dt: number, now: number) {
    const { subject, view, turn, shift } = this;
    if (!subject) return;
    this.goOn(dt);
    this.moving = view.step(dt);
    this.swayShare += ((this.swaying && !view.still ? 1 : 0) - this.swayShare) * (1 - Math.exp(-SWAY_EASE * dt));
    this.swayTime += dt;
    if (!subject.step) return;
    // The hand code works in the world: the model stands there for it as the game's own does.
    turn.rotation.y = 0;
    shift.position.set(0, 0, 0);
    turn.updateMatrixWorld(true);
    subject.step(dt, now);
  }

  draw() {
    const { subject, view: { at }, camera, turn, shift, renderer, place } = this;
    // Only play changes these, for a gun and arms before his own eyes, and sets them before each of its frames.
    viewModelScale.value = 1;
    viewModelArms.value.set(1, 1);
    viewModelDepth.value = 1;
    if (!subject) {
      renderer.clear();
      return;
    }
    if (subject.ground) subject.ground.visible = !place.active;
    if (place.active) {
      turn.rotation.y = place.turn;
      shift.position.set(0, 0, 0);
      place.aim(camera);
      this.renderHanded(subject);
      return;
    }
    turn.rotation.y = at.yaw + Math.sin((this.swayTime * Math.PI * 2) / SWAY_SECONDS) * subject.sway * this.swayShare;
    shift.position.copy(at.focus).negate();
    const distance = this.height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2)) / (this.scale() * at.zoom);
    camera.position.set(-Math.cos(at.tilt) * distance, Math.sin(at.tilt) * distance, 0);
    camera.lookAt(0, 0, 0);
    camera.near = Math.max(0.02, distance - 2.2);
    camera.far = distance + 3;
    camera.updateProjectionMatrix();
    this.renderHanded(subject);
  }

  private renderHanded({ root, handed }: Subject) {
    const { camera } = this;
    if (!handed || gunSide.value === 1) {
      this.render(this.scene, camera);
      return;
    }
    root.scale.x = -1;
    this.render(this.scene, camera);
    // Whoever works on his bones finds them as they are.
    root.scale.x = 1;
    root.updateMatrixWorld(true);
  }

  private render(scene: THREE.Scene, camera: THREE.Camera) {
    this.renderer.render(scene, camera);
    this.lookup ??= findLookup(this.renderer, scene);
  }

  /**
   * Draws another scene small into the corner of the canvas, copies it to a flat one at `x` and draws the live
   * picture again. All in one task, so the browser never shows the corner. Sizes in real pixels.
   */
  stamp(scene: THREE.Scene, camera: THREE.Camera, to: CanvasRenderingContext2D, x: number, width: number, height: number) {
    const { canvas } = this;
    // With the bars of a phone's browser the canvas can be lower than the picture: then it is drawn smaller.
    const share = Math.min(1, canvas.width / width, canvas.height / height);
    const [wide, high] = [Math.floor(width * share), Math.floor(height * share)];
    this.drawInCorner(scene, camera, wide, high);
    to.drawImage(canvas, 0, canvas.height - high, wide, high, x, 0, width, height);
    this.draw();
  }

  private drawInCorner(scene: THREE.Scene, camera: THREE.Camera, width: number, height: number) {
    const { renderer } = this;
    const ratio = renderer.getPixelRatio();
    renderer.setViewport(0, 0, width / ratio, height / ratio);
    renderer.setScissor(0, 0, width / ratio, height / ratio);
    renderer.setScissorTest(true);
    this.render(scene, camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, this.width, this.height);
  }

  /**
   * Draws a model once unseen, a frame for each mesh and one for its shadow. The driver finishes a shader at
   * its first draw, and all of a body's at once would hold up a frame for 0.2 s.
   */
  async drawOnceUnseen(root: THREE.Object3D, pause: () => Promise<void>, stopped: () => boolean) {
    const { scene } = this;
    const meshes: THREE.Mesh[] = [];
    root.traverse((object) => (object as THREE.Mesh).isMesh && meshes.push(object as THREE.Mesh));
    const layers = meshes.map((mesh) => mesh.layers.mask);
    for (const one of meshes) {
      const casts = one.castShadow;
      for (const shadow of casts ? [false, true] : [false]) {
        await pause();
        if (stopped()) return;
        meshes.forEach((mesh, i) => (mesh.layers.mask = mesh === one ? layers[i] : 0));
        one.castShadow = shadow;
        this.turn.visible = false;
        scene.add(root);
        this.drawInCorner(scene, this.camera, 1, 1);
        scene.remove(root);
        this.turn.visible = true;
        meshes.forEach((mesh, i) => (mesh.layers.mask = layers[i]));
        one.castShadow = casts;
        this.draw();
      }
    }
  }

  /** Two fingers zoom at the middle between them; one of them alone turns. */
  private listenToPinch() {
    const { canvas, view } = this;
    const { signal } = this.stop;
    const fingers = new Map<number, readonly [x: number, y: number]>();
    let apart = 0;
    canvas.addEventListener("pointerdown", (event) => {
      if (event.pointerType !== "touch") return;
      if (event.isPrimary) fingers.clear();
      if (fingers.size === 2) return;
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      canvas.setPointerCapture(event.pointerId);
      apart = 0;
      if (fingers.size < 2) return;
      view.dragging = false;
      view.spin = 0;
    }, { signal });
    canvas.addEventListener("pointermove", (event) => {
      if (!fingers.has(event.pointerId)) return;
      fingers.set(event.pointerId, [event.clientX, event.clientY]);
      if (fingers.size < 2) return;
      const [[ax, ay], [bx, by]] = [...fingers.values()];
      const now = Math.max(1, Math.hypot(ax - bx, ay - by));
      if (apart > 0) this.zoomAt(now / apart, (ax + bx) / 2, (ay + by) / 2);
      apart = now;
    }, { signal });
    const lift = ({ pointerId }: PointerEvent) => void fingers.delete(pointerId);
    canvas.addEventListener("pointerup", lift, { signal });
    canvas.addEventListener("pointercancel", lift, { signal });
  }

  /** A point of the page stays where it is. */
  private zoomAt(by: number, clientX: number, clientY: number) {
    const { room, width, height } = this;
    const { left, top } = this.canvas.getBoundingClientRect();
    this.zoomBy(by, clientX - left - (width + room.left - room.right) / 2, clientY - top - (height + room.top - room.bottom) / 2);
  }

  private listen() {
    const { canvas, view } = this;
    const { signal } = this.stop;
    if (isPhone) this.listenToPinch();
    let x = 0;
    let y = 0;
    let at = 0;
    canvas.addEventListener("pointerdown", (event) => {
      if (event.button !== 0 || !event.isPrimary) return;
      canvas.setPointerCapture(event.pointerId);
      view.still = prefersStill();
      view.dragging = true;
      this.moving = true;
      view.spin = 0;
      [x, y, at] = [event.clientX, event.clientY, event.timeStamp];
    }, { signal });
    canvas.addEventListener("pointermove", (event) => {
      if (!view.dragging || !event.isPrimary) return;
      const slower = 1 / Math.sqrt(view.to.zoom);
      const yaw = (event.clientX - x) * TURN_PER_PIXEL * slower;
      this.turnBy(yaw, (event.clientY - y) * TILT_PER_PIXEL * slower);
      const speed = yaw / Math.max(0.004, (event.timeStamp - at) / 1000);
      view.spin = THREE.MathUtils.clamp(THREE.MathUtils.lerp(view.spin, speed, 0.4), -MAX_SPIN, MAX_SPIN);
      [x, y, at] = [event.clientX, event.clientY, event.timeStamp];
    }, { signal });
    const release = (event: PointerEvent) => {
      if (!view.dragging || !event.isPrimary) return;
      view.dragging = false;
      if (event.timeStamp - at > FLICK_MS) view.spin = 0;
    };
    canvas.addEventListener("pointerup", release, { signal });
    canvas.addEventListener("pointercancel", release, { signal });
    canvas.addEventListener("wheel", (event) => {
      event.preventDefault();
      // A mouse that counts in lines or pages instead of pixels.
      const pixels = event.deltaY * (event.deltaMode === 1 ? 33 : event.deltaMode === 2 ? 400 : 1);
      this.zoomAt(Math.exp(-pixels * ZOOM_PER_WHEEL), event.clientX, event.clientY);
    }, { signal, passive: false });
    canvas.addEventListener("dblclick", () => this.subject && this.look(this.subject.start), { signal });
    canvas.addEventListener("webglcontextlost", () => this.onLost?.(), { signal });
  }

  /** Gives everything back, the canvas too. Nothing may still be compiling. */
  dispose() {
    this.attach(null);
    this.stop.abort();
    this.clear();
    this.place.dispose();
    this.sky.dispose();
    this.sun.dispose();
    if (this.lookup) letGoOfLookup(this.renderer, this.lookup);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}
