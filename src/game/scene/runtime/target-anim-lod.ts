import * as THREE from "three";
import { isPhone } from "../../phone/phone-profile";
import { PRACTICE_TARGET_HEIGHT } from "../scene-constants";
import { shareCharacterSkeletons } from "./skeleton-share";

/**
 * Animation level of detail for the practice targets.
 *
 * Every target plays an idle clip on its own skinned character. Stepping all
 * of them every frame costs the mixer, the bone matrices and a bone texture
 * upload per target, for motion nobody can see at 40 m. Far or off-screen
 * targets step their mixer every few frames instead (with the summed delta,
 * so the clip keeps its speed); between steps the character's bones are
 * frozen: their world matrices and the skinning texture are left as they are.
 * Near, dying or fading targets always step every frame.
 *
 * The frozen pose is the drawn pose, so raycasts against the bones still match
 * what the player sees.
 *
 * With our own motion (target-motion.ts) the rate goes by the size on screen and
 * by time instead (`stepMotionLod`): a scope brings the full rate back, and a
 * fast screen does not pose what a slow one cannot show.
 */
export type TargetAnimLod = {
  /** Summed delta since the last mixer step. */
  pending: number;
  /** Frames since the last step. */
  skipped: number;
  /** Spreads the stepping of equal-distance targets over different frames. */
  phase: number;
  /** True between steps: bones keep their last world matrices. */
  frozen: boolean;
  /** He lies still for good: not even his root moves, so nothing is worked out again. */
  still: boolean;
  /** Times the bones got new world matrices (tells whether a skeleton has uploaded the last ones). */
  poses: number;
  attached: THREE.Object3D | null;
  /** Seconds until our own motion is due again. */
  wait: number;
  /** Puts a new pose on the bones just before they are drawn; taken once. */
  pose: (() => void) | null;
  /** Called whenever the bones got new world matrices: a gun follows its hand. */
  posed: (() => void) | null;
};

const NEAR_DISTANCE_M = 14;
const MID_DISTANCE_M = 32;
const FAR_DISTANCE_M = 55;
const OFFSCREEN_INTERVAL = 8;
/** Bounding radius used for the visibility test (a standing character). */
const TARGET_RADIUS_M = 1.4;
const TARGET_CENTER_Y_M = 0.9;

/** More frames than any interval: the next call steps. */
const STEP_NEXT = 1_000_000;

let lodPhaseCounter = 0;

export function createTargetAnimLod(): TargetAnimLod {
  lodPhaseCounter += 1;
  return {
    pending: 0,
    // The first call always steps (and uploads a real pose).
    skipped: STEP_NEXT,
    phase: lodPhaseCounter,
    frozen: false,
    still: false,
    poses: 0,
    attached: null,
    wait: 0,
    pose: null,
    posed: null,
  };
}

/** After the pose was replaced outright (a respawn): draw no frame of the old one. */
export function forceTargetAnimStep(lod: TargetAnimLod) {
  lod.skipped = STEP_NEXT;
}

function isShown(object: THREE.Object3D): boolean {
  for (let at: THREE.Object3D | null = object; at; at = at.parent) if (!at.visible) return false;
  return true;
}

/** Whether the graphics card has the bones of the last pose; its owner is asked per skeleton. */
const isUploaded = new WeakMap<THREE.Skeleton, () => boolean>();

/**
 * Brings `boneMatrices` up to the last pose, where that has not been drawn: a body
 * outside the picture, which a fast turn may put under the crosshair. A drawn one stays
 * as it was drawn.
 */
export function settleSkeleton(skeleton: THREE.Skeleton): void {
  if (!isUploaded.get(skeleton)?.()) skeleton.update();
}

/**
 * Shares the character's skeletons (see skeleton-share.ts) and lets `lod`
 * freeze its bones between steps. Call once per character instance.
 */
export function attachTargetAnimLod(lod: TargetAnimLod, character: THREE.Object3D) {
  if (lod.attached === character) return;
  lod.attached = character;
  const skeletons = shareCharacterSkeletons(character);
  const baseUpdateMatrixWorld = character.updateMatrixWorld;
  let missed = false;
  character.updateMatrixWorld = function updateMatrixWorldUnlessFrozen(force?: boolean) {
    // Three goes through hidden things too. On a phone the bones of 29 bodies nobody sees were a sixth of
    // all script on the drone range: they wait until the body is shown, and then all of them are due.
    if (isPhone && !isShown(this)) {
      missed = true;
      return;
    }
    // Everything over it asks for it in every frame.
    if (lod.still && !missed) return;
    force ||= missed;
    missed = false;
    // A moved parent passes force=true, which always updates.
    if (lod.frozen && !force) return;
    lod.poses += 1;
    const { pose } = lod;
    lod.pose = null;
    pose?.();
    baseUpdateMatrixWorld.call(this, force);
    lod.posed?.();
  };
  const uploadedPose = new Map<THREE.Skeleton, number>();
  for (const skeleton of skeletons) {
    const baseUpdate = skeleton.update;
    skeleton.update = function updateUnlessUploaded() {
      if (lod.frozen && uploadedPose.get(skeleton) === lod.poses) return;
      uploadedPose.set(skeleton, lod.poses);
      baseUpdate.call(this);
    };
    isUploaded.set(skeleton, () => uploadedPose.get(skeleton) === lod.poses);
  }
  // three skips the skeleton of a character it draws when the shadow pass of
  // the frame before updated it, and counts on the next shadow pass to do it.
  // A fast flick can leave the character out of that one (the shadow box
  // follows the view), and it would be drawn in its old pose for a frame.
  character.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.onBeforeRender = () => {
      settleSkeleton(mesh.skeleton);
    };
  });
}

const _center = new THREE.Vector3();
const _sphere = new THREE.Sphere();
const _frustum = new THREE.Frustum();
const _viewProjection = new THREE.Matrix4();
let frustumCamera: THREE.Camera | null = null;
let frustumFrame = -1;
let lodFrame = 0;

/** Call once per frame before the targets step (cheap; caches the frustum). */
export function beginTargetAnimLodFrame(camera: THREE.Camera, frame: number) {
  if (frustumCamera === camera && frustumFrame === frame) return;
  frustumCamera = camera;
  frustumFrame = frame;
  lodFrame += 1;
  _viewProjection.multiplyMatrices(
    camera.projectionMatrix,
    camera.matrixWorldInverse,
  );
  _frustum.setFromProjectionMatrix(_viewProjection);
}

/**
 * Dev (behaviour-probe.ts): puts every counter that ran while loading back to
 * a fixed start. Leaves `poses` and `attached`: they say what the bone texture holds.
 */
export function resetTargetAnimLods(entries: ReadonlyArray<{ id: string; lod: TargetAnimLod }>) {
  [...entries].sort((a, b) => (a.id < b.id ? -1 : 1)).forEach(({ lod }, index) => {
    lod.skipped = STEP_NEXT;
    lod.pending = 0;
    lod.frozen = false;
    lod.phase = index + 1;
  });
  lodFrame = 0;
  frustumFrame = -1;
  frustumCamera = null;
}

/** Moves the test sphere to the target; returns how far it is from the camera. */
function placeSphere(root: THREE.Object3D, camera: THREE.Camera): number {
  root.getWorldPosition(_center);
  const distance = _center.distanceTo(camera.position);
  _center.y += TARGET_CENTER_Y_M * root.scale.y;
  _sphere.set(_center, TARGET_RADIUS_M * root.scale.y);
  return distance;
}

function intervalFor(distance: number, onScreen: boolean) {
  if (!onScreen) return OFFSCREEN_INTERVAL;
  if (distance < NEAR_DISTANCE_M) return 1;
  if (distance < MID_DISTANCE_M) return 2;
  if (distance < FAR_DISTANCE_M) return 3;
  return 4;
}

/**
 * Returns the delta to step the mixer with this frame (0: skip and keep the
 * bones frozen). `full` forces a step every frame (dying, fading in).
 */
export function stepTargetAnimLod(
  lod: TargetAnimLod,
  root: THREE.Object3D,
  camera: THREE.Camera,
  delta: number,
  full: boolean,
): number {
  lod.pending += delta;
  let interval = 1;
  if (!full) {
    const distance = placeSphere(root, camera);
    interval = intervalFor(distance, _frustum.intersectsSphere(_sphere));
  }
  lod.skipped += 1;
  if (interval > 1 && lod.skipped < interval && (lodFrame + lod.phase) % interval !== 0) {
    lod.frozen = true;
    return 0;
  }
  const step = lod.pending;
  lod.pending = 0;
  lod.skipped = 0;
  lod.frozen = false;
  return step;
}

/**
 * Our own motion's rates: a share of the screen's height the body fills (without
 * a zoom about 16 m and 40 m away), and the seconds between two poses.
 */
const LARGE_SHARE = 0.12;
const SMALL_SHARE = 0.05;
const MIDDLE_SECONDS = 1 / 60;
const SMALL_SECONDS = 1 / 30;
const OFFSCREEN_SECONDS = 1 / 10;
/** Standing at ease moves so little that a small body needs half of that. */
const STILL_FACTOR = 2;
/** The bots take no longer steps than this either (bot-brain.ts). */
const LONGEST_FRAME_SECONDS = 0.1;
const GOLDEN = 0.618034;

/**
 * As `stepTargetAnimLod`, for our own motion: returns the seconds to step it by
 * in this frame, or 0. `still`: it only stands there.
 */
export function stepMotionLod(
  lod: TargetAnimLod,
  root: THREE.Object3D,
  camera: THREE.Camera,
  delta: number,
  still: boolean,
): number {
  const frame = Math.min(delta, LONGEST_FRAME_SECONDS);
  lod.pending += frame;
  const distance = placeSphere(root, camera);
  // projectionMatrix[5] is 1 / tan(half the vertical field of view).
  const share = (PRACTICE_TARGET_HEIGHT * root.scale.y * camera.projectionMatrix.elements[5]) / (2 * distance);
  let period = OFFSCREEN_SECONDS;
  if (_frustum.intersectsSphere(_sphere)) {
    // And at most every second or third frame: a slow screen is where time is short.
    period = share > LARGE_SHARE ? 0
      : share > SMALL_SHARE ? Math.max(MIDDLE_SECONDS, frame * 2) : Math.max(SMALL_SECONDS, frame * 3);
    if (still) period *= STILL_FACTOR;
  }
  const forced = lod.skipped >= STEP_NEXT;
  lod.wait = Math.min(lod.wait, period) - frame;
  // Half a frame early is nearer than half a frame late.
  if (!forced && lod.wait > frame / 2) {
    lod.frozen = true;
    return 0;
  }
  // Equal ones that start together do not stay together.
  lod.wait = forced ? period * ((lod.phase * GOLDEN) % 1) : Math.max(lod.wait, -period) + period;
  const step = lod.pending;
  lod.pending = 0;
  lod.skipped = 0;
  lod.frozen = false;
  return step;
}
