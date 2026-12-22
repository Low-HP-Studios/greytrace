import * as THREE from "three";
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
  /** Times the bones got new world matrices (tells whether a skeleton has uploaded the last ones). */
  poses: number;
  attached: THREE.Object3D | null;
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
    poses: 0,
    attached: null,
  };
}

/** After the pose was replaced outright (a respawn): draw no frame of the old one. */
export function forceTargetAnimStep(lod: TargetAnimLod) {
  lod.skipped = STEP_NEXT;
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
  character.updateMatrixWorld = function updateMatrixWorldUnlessFrozen(force?: boolean) {
    // A moved parent passes force=true, which always updates.
    if (lod.frozen && !force) return;
    lod.poses += 1;
    baseUpdateMatrixWorld.call(this, force);
  };
  const uploadedPose = new Map<THREE.Skeleton, number>();
  for (const skeleton of skeletons) {
    const baseUpdate = skeleton.update;
    skeleton.update = function updateUnlessUploaded() {
      if (lod.frozen && uploadedPose.get(skeleton) === lod.poses) return;
      uploadedPose.set(skeleton, lod.poses);
      baseUpdate.call(this);
    };
  }
  // three skips the skeleton of a character it draws when the shadow pass of
  // the frame before updated it, and counts on the next shadow pass to do it.
  // A fast flick can leave the character out of that one (the shadow box
  // follows the view), and it would be drawn in its old pose for a frame.
  character.traverse((child) => {
    const mesh = child as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    mesh.onBeforeRender = () => {
      if (uploadedPose.get(mesh.skeleton) !== lod.poses) mesh.skeleton.update();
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
    lod.skipped = 1_000_000;
    lod.pending = 0;
    lod.frozen = false;
    lod.phase = index + 1;
  });
  lodFrame = 0;
  frustumFrame = -1;
  frustumCamera = null;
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
    root.getWorldPosition(_center);
    const distance = _center.distanceTo(camera.position);
    _center.y += TARGET_CENTER_Y_M * root.scale.y;
    _sphere.set(_center, TARGET_RADIUS_M * root.scale.y);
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
