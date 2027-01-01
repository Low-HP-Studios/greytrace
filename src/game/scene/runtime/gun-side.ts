import * as THREE from "three";
import type { MovementView } from "../../../sim/movement/movement-sim";
import type { BlockingVolume } from "../../map-layout";
import type { GunHand } from "../../types";
import type { PlayerControllerApi } from "../../PlayerController";

/**
 * The gun in the left hand (`GameSettings.gunHand`): one mirror, and nothing is worked out twice.
 *
 * Body, arms, gun, knife and fists are made for a right-handed player. For a left-handed one they
 * are worked out for his twin: the same player in a world whose x is turned round, who looks, goes
 * and leans the other way. Then `GunMirror` draws all of the twin through one group that turns x
 * back. So every pose, reload, strike and sight is the right-handed one seen in a mirror, in both
 * views, and no shader, pose or number knows of it. (three turns the winding of the faces by itself
 * for a mirrored matrix, and light and shadow go by the matrix too.)
 *
 * Whatever is real stays so: where he is, what he looks at, his keys, walls, shots and hits. Code of
 * the player's frame that hands something of the drawn gun to the real world, or takes something
 * from it, sends it through `mirrorPoint` or `mirrorWay`. With the gun in the right hand all of
 * this does nothing, to the last digit.
 */

/** 1: the gun is in the right hand; -1: in the left one. For shaders, and read by everything here. */
export const gunSide = { value: 1 };

/** Turns x round: numbers such as a yaw, a lean or a sideways speed change their sign with it. */
export const mirrored = (sideways: number): number => (gunSide.value === 1 ? sideways : -sideways);

/** From the twin's world to the real one, or back. */
export function mirrorPoint(point: THREE.Vector3): THREE.Vector3 {
  if (gunSide.value !== 1) point.x = -point.x;
  return point;
}

/** The same for a direction. */
export const mirrorWay = mirrorPoint;

/** The same for a turn: what it does to a thing that is its own mirror picture, as a camera or an eye. */
export function mirrorTurn(turn: THREE.Quaternion): THREE.Quaternion {
  return gunSide.value === 1 ? turn : turn.set(turn.x, -turn.y, -turn.z, turn.w);
}

const real = new THREE.PerspectiveCamera();
let isSwapped = false;

/**
 * While the player's picture is worked out the camera is the twin's: everything in that frame goes
 * by it, and what a reload or a strike adds to the view comes out mirrored. `eye`: the place of his
 * eye, which goes along. Call it again with the same things to go back.
 */
export function swapCamera(camera: THREE.Camera, eye: THREE.Vector3): void {
  if (gunSide.value === 1 && !isSwapped) return;
  isSwapped = !isSwapped;
  camera.position.x = -camera.position.x;
  const { x, y, z, w } = camera.quaternion;
  camera.quaternion.set(x, -y, -z, w);
  camera.updateMatrixWorld(true);
  eye.x = -eye.x;
}

/** The camera that draws the picture, for shots and what flies through the real world. Read it at once, it is used again. */
export function realCamera(camera: THREE.Camera): THREE.Camera {
  if (!isSwapped) return camera;
  real.position.copy(camera.position);
  real.quaternion.copy(camera.quaternion);
  mirrorPoint(real.position);
  mirrorTurn(real.quaternion);
  const { fov, aspect, near, far, view } = camera as THREE.PerspectiveCamera;
  Object.assign(real, { fov, aspect, near, far, view });
  real.projectionMatrix.copy(camera.projectionMatrix);
  real.projectionMatrixInverse.copy(camera.projectionMatrixInverse);
  real.updateMatrixWorld(true);
  return real;
}

/** What the player's frame asks the controller, as his twin would answer. */
export function twinOf(controller: PlayerControllerApi): PlayerControllerApi {
  const position = new THREE.Vector3();
  const velocity = new THREE.Vector2();
  const input = new THREE.Vector2();
  const turned = ({ x, y }: THREE.Vector2, out: THREE.Vector2) => out.set(-x, y);
  return {
    ...controller,
    getPosition: () => {
      position.copy(controller.getPosition());
      position.x = -position.x;
      return position;
    },
    getYaw: () => -controller.getYaw(),
    getAimYaw: () => -controller.getAimYaw(),
    getBodyYaw: () => -controller.getBodyYaw(),
    getHeadYawOffset: () => -controller.getHeadYawOffset(),
    getLeanValue: () => -controller.getLeanValue(),
    getPlanarVelocity: () => turned(controller.getPlanarVelocity(), velocity),
    getMoveInput: () => turned(controller.getMoveInput(), input),
    setRunFacing: (phase, yaw) => controller.setRunFacing(phase, yaw === undefined ? undefined : -yaw),
  };
}

let twinMoves: MovementView | null = null;

/** Where the twin is and what he does on blocks and walls. The same object again in every frame. */
export function mirrorMoves(moves: MovementView): MovementView {
  if (gunSide.value === 1) return moves;
  const to = twinMoves ??= structuredClone(moves);
  const { slide, slideReady, wall, kick, over } = to;
  const edges = [wall.edge, over.edge] as const;
  Object.assign(to, moves);
  to.slide = Object.assign(slide, moves.slide);
  to.slideReady = Object.assign(slideReady, moves.slideReady);
  to.wall = Object.assign(wall, moves.wall);
  to.kick = Object.assign(kick, moves.kick);
  to.over = Object.assign(over, moves.over);
  [wall.edge, over.edge] = edges;
  turnEdge(moves.wall.edge, wall.edge);
  turnEdge(moves.over.edge, over.edge);
  to.x = -to.x;
  to.vx = -to.vx;
  to.drawnVx = -to.drawnVx;
  to.yaw = -to.yaw;
  slide.yaw = -slide.yaw;
  wall.x = -wall.x;
  wall.nx = -wall.nx;
  kick.x = -kick.x;
  kick.nx = -kick.nx;
  over.yaw = -over.yaw;
  over.handX = -over.handX;
  over.nx = -over.nx;
  return to;
}

function turnEdge({ left, right, depth }: MovementView["wall"]["edge"], to: MovementView["wall"]["edge"]): void {
  to.left = right;
  to.right = left;
  to.depth = depth;
}

const turnedVolumes = new WeakMap<readonly BlockingVolume[], readonly BlockingVolume[]>();

/** The blocks of a map as the twin meets them: worked out once for each list. */
export function mirrorVolumes(volumes: readonly BlockingVolume[]): readonly BlockingVolume[] {
  if (gunSide.value === 1) return volumes;
  let turned = turnedVolumes.get(volumes);
  if (!turned) {
    turned = volumes.map((volume) => ({ ...volume, center: [-volume.center[0], volume.center[1], volume.center[2]] }));
    turnedVolumes.set(volumes, turned);
  }
  return turned;
}

const TURNED = new THREE.Matrix4().makeScale(-1, 1, 1);

/**
 * The group that holds all of the player's own picture. Only while it is drawn, and for what looks
 * for the player's place in between (`BlobShadows`), does it turn x round: whatever works on his
 * bones at any other time finds them as they are for a right-handed one.
 */
export class GunMirror {
  private isOn = false;
  private scene: THREE.Scene | null = null;

  constructor(private readonly group: THREE.Object3D) {
    group.matrixAutoUpdate = false;
  }

  /** `hand` from now on. True if it was the other one: then nothing of the picture before may be carried on. */
  take(hand: GunHand, scene: THREE.Scene): boolean {
    this.letGo();
    const value = hand === "left" ? -1 : 1;
    const isNew = gunSide.value !== value;
    gunSide.value = value;
    if (value === -1) {
      this.scene = scene;
      scene.onBeforeRender = this.beforeDrawing;
      scene.onAfterRender = this.off;
    }
    return isNew;
  }

  /** The canvas goes. */
  letGo(): void {
    this.off();
    const { scene } = this;
    if (!scene) return;
    scene.onBeforeRender = scene.onAfterRender = NOTHING;
    this.scene = null;
  }

  /** At the end of the player's work in a frame, and in every frame in which the range stands. */
  readonly on = (): void => {
    if (this.isOn || !this.scene) return;
    this.isOn = true;
    this.group.matrix.copy(TURNED);
    this.group.matrixWorldNeedsUpdate = true;
  };

  /** Before anybody works on the player's bones again. */
  readonly off = (): void => {
    if (!this.isOn) return;
    this.isOn = false;
    this.group.matrix.identity();
    this.group.updateMatrixWorld(true);
  };

  /** (A second picture in one frame: the first one has switched it off.) */
  private readonly beforeDrawing = (): void => {
    if (this.isOn) return;
    this.on();
    this.group.updateMatrixWorld(true);
  };
}

const NOTHING = () => {};
