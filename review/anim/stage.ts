import * as THREE from "three";
import { CANVAS_GL } from "../../src/game/scene/scene-constants";
import type { LabRig } from "./rig";

export type ViewName = "firstPerson" | "front" | "side" | "threeQuarter" | "back";
export const VIEW_LABELS: Record<ViewName, string> = {
  firstPerson: "First person",
  front: "Front",
  side: "Side",
  threeQuarter: "Three-quarter",
  back: "Back",
};
export const VIEW_NAMES = Object.keys(VIEW_LABELS) as ViewName[];

/** Outside cameras: direction from the character (the player looks along -Z). */
const OUTSIDE: Record<Exclude<ViewName, "firstPerson">, readonly [number, number, number]> = {
  front: [0, 0.05, -1],
  side: [1, 0.05, 0],
  threeQuarter: [0.7, 0.28, -0.7],
  back: [0, 0.05, 1],
};
const OUTSIDE_FOV = 24;
const OUTSIDE_TARGET = new THREE.Vector3(0, 0.84, 0);
/** What an outside view must hold: a standing body, and a peek's reach to both sides. */
const OUTSIDE_HEIGHT = 1.95;
const OUTSIDE_WIDTH = 1.5;

const BACKGROUND = "#8d959c";
const FLOOR_SIZE = 80;
/** The floor pattern repeats after this many metres. */
const FLOOR_REPEAT = 2;
const MAX_MARKS = 400;

/** One rectangle of the picture, in pixels from its top left. */
export type Tile = {
  x: number;
  y: number;
  width: number;
  height: number;
  view: ViewName;
  rig: LabRig;
  marks: ContactMarks | null;
};

/** Where the sole touched the ground, from where the player started; one cycle. */
export type ContactMark = { time: number; x: number; y: number; z: number; side: "Left" | "Right"; slip: number };
export type ContactMarks = { period: number; loops: boolean; marks: ContactMark[] };

/** 1 m checks with 10 cm lines: a sliding foot is easy to read off against it. */
function floorTexture(): THREE.CanvasTexture {
  const size = 1024;
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const context = canvas.getContext("2d")!;
  const metre = size / FLOOR_REPEAT;
  for (let x = 0; x < FLOOR_REPEAT; x += 1) {
    for (let y = 0; y < FLOOR_REPEAT; y += 1) {
      context.fillStyle = (x + y) % 2 === 0 ? "#767d84" : "#6a7178";
      context.fillRect(x * metre, y * metre, metre, metre);
    }
  }
  for (let i = 0; i < FLOOR_REPEAT * 10; i += 1) {
    const at = (i * size) / (FLOOR_REPEAT * 10);
    context.fillStyle = i % 10 === 0 ? "#dfe4e8" : "rgba(255,255,255,0.16)";
    const width = i % 10 === 0 ? 5 : 2;
    context.fillRect(at - width / 2, 0, width, size);
    context.fillRect(0, at - width / 2, size, width);
    // The line across the seam of the texture.
    if (i === 0) {
      context.fillRect(size - width / 2, 0, width, size);
      context.fillRect(0, size - width / 2, size, width);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.setScalar(FLOOR_SIZE / FLOOR_REPEAT);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}

const LEFT_COLOR = new THREE.Color("#5ad1ff");
const RIGHT_COLOR = new THREE.Color("#ffc04d");
const SLIP_COLOR = new THREE.Color("#ff3344");
/** Marks turn red from this slip speed (m/s) ... */
const SLIP_VISIBLE = 0.15;
/** ... and are fully red here. */
const SLIP_FULL = 1;

/** The lab's picture: one floor, one light, and as many cameras as there are tiles. */
export class LabStage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  private readonly floor: THREE.Mesh;
  private readonly marks: THREE.InstancedMesh;
  private readonly outside = new THREE.PerspectiveCamera(OUTSIDE_FOV, 1, 0.1, 120);
  private readonly matrix = new THREE.Matrix4();
  private readonly color = new THREE.Color();
  private readonly rigs: LabRig[] = [];

  constructor(canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
    this.renderer.toneMapping = CANVAS_GL.toneMapping;
    this.renderer.toneMappingExposure = CANVAS_GL.toneMappingExposure;
    this.renderer.shadowMap.enabled = true;
    this.renderer.setScissorTest(true);
    const { scene } = this;
    scene.background = new THREE.Color(BACKGROUND);
    scene.fog = new THREE.Fog(BACKGROUND, 9, 34);
    scene.add(new THREE.HemisphereLight("#f4f8ff", "#8b8174", 1.7));
    const key = new THREE.DirectionalLight("#fff4e4", 2.6);
    key.position.set(-1.6, 4, -2.4);
    key.castShadow = true;
    key.shadow.mapSize.setScalar(1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -1.7;
    key.shadow.camera.right = key.shadow.camera.top = 1.7;
    key.shadow.normalBias = 0.01;
    const rim = new THREE.DirectionalLight("#dfeaff", 1);
    rim.position.set(2.4, 2.4, 2.6);
    this.floor = new THREE.Mesh(
      new THREE.PlaneGeometry(FLOOR_SIZE, FLOOR_SIZE),
      new THREE.MeshStandardMaterial({ map: floorTexture(), roughness: 1 }),
    );
    this.floor.rotation.x = -Math.PI / 2;
    this.floor.receiveShadow = true;
    this.marks = new THREE.InstancedMesh(
      new THREE.CircleGeometry(0.014, 12).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ toneMapped: false, fog: false }),
      MAX_MARKS,
    );
    this.marks.frustumCulled = false;
    scene.add(key, rim, this.floor, this.marks);
  }

  add(rig: LabRig): void {
    this.rigs.push(rig);
    rig.group.visible = false;
    this.scene.add(rig.group);
  }

  setSize(width: number, height: number, pixelRatio: number): void {
    this.renderer.setPixelRatio(pixelRatio);
    this.renderer.setSize(width, height, false);
  }

  /** Draws the tiles as the rigs stand now. `height` is the picture's, in the tiles' pixels. */
  render(tiles: readonly Tile[], height: number, clear = true): void {
    const { renderer } = this;
    if (clear) {
      const size = renderer.getSize(new THREE.Vector2());
      renderer.setViewport(0, 0, size.x, size.y);
      renderer.setScissor(0, 0, size.x, size.y);
      renderer.setClearColor("#14181c");
      renderer.clear();
    }
    for (const tile of tiles) {
      for (const rig of this.rigs) rig.group.visible = rig === tile.rig;
      const first = tile.view === "firstPerson";
      tile.rig.setHeadHidden(first && tile.rig.firstPerson);
      const { travelled } = tile.rig;
      this.floor.position.x = -(travelled.x % FLOOR_REPEAT);
      this.floor.position.z = -(travelled.z % FLOOR_REPEAT);
      this.floor.position.y = tile.rig.ground;
      this.layMarks(first ? null : tile.marks, tile.rig);
      const camera = first ? tile.rig.camera : this.outside;
      const aspect = tile.width / tile.height;
      camera.aspect = aspect;
      camera.updateProjectionMatrix();
      if (!first) this.placeOutside(tile.view as keyof typeof OUTSIDE, aspect, travelled.y);
      renderer.setViewport(tile.x, height - tile.y - tile.height, tile.width, tile.height);
      renderer.setScissor(tile.x, height - tile.y - tile.height, tile.width, tile.height);
      renderer.render(this.scene, camera);
    }
    for (const rig of this.rigs) rig.group.visible = false;
  }

  /** The outside cameras go up and down with the player: the ground falls away under a jump. */
  private placeOutside(view: keyof typeof OUTSIDE, aspect: number, height: number): void {
    const span = Math.max(OUTSIDE_HEIGHT, OUTSIDE_WIDTH / aspect);
    const distance = span / 2 / Math.tan(THREE.MathUtils.degToRad(OUTSIDE_FOV / 2));
    this.outside.position.fromArray(OUTSIDE[view]).normalize().multiplyScalar(distance).add(OUTSIDE_TARGET);
    this.outside.position.y += height;
    this.outside.lookAt(OUTSIDE_TARGET.x, OUTSIDE_TARGET.y + height, OUTSIDE_TARGET.z);
  }

  /** Footprints stay where the foot touched, so a smear is a slide. */
  private layMarks(source: ContactMarks | null, rig: LabRig): void {
    let count = 0;
    if (source) {
      const { velocity, time, travelled } = rig;
      const cycle = source.loops ? Math.floor(time / source.period) : 0;
      for (let back = 0; back <= (source.loops ? 1 : 0); back += 1) {
        for (const mark of source.marks) {
          const at = mark.time + (cycle - back) * source.period;
          if (at > time || count >= MAX_MARKS) continue;
          // Rounds before this one lie behind, at the loop's steady speed.
          const behind = (cycle - back) * source.period;
          this.matrix.makeTranslation(
            mark.x + velocity.x * behind - travelled.x, mark.y + 0.004, mark.z + velocity.z * behind - travelled.z,
          );
          this.marks.setMatrixAt(count, this.matrix);
          const slip = THREE.MathUtils.smoothstep(mark.slip, SLIP_VISIBLE, SLIP_FULL);
          this.color.copy(mark.side === "Left" ? LEFT_COLOR : RIGHT_COLOR).lerp(SLIP_COLOR, slip);
          this.marks.setColorAt(count, this.color);
          count += 1;
        }
      }
      this.marks.instanceMatrix.needsUpdate = true;
      if (this.marks.instanceColor) this.marks.instanceColor.needsUpdate = true;
    }
    this.marks.count = count;
    this.marks.visible = count > 0;
  }
}
