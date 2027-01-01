import * as THREE from "three";
import type { TargetVisualHandle } from "../../../target-logic";
import type { HitboxPart } from "../../../hitboxes";
import { BLOOD, bloodSize } from "./blood";
import { dripFrom, layPuddle } from "./impact-particles";

/**
 * A target that was brought down leaks from the place of the last hit: drops fall
 * from there while the body does, and where it comes to lie a small puddle grows. It
 * is gone before the target is back. Both are larger the harder the hit was. The place goes along with the bone it is on, as
 * that was last drawn: nothing here brings a bone up to date.
 */

/** So many bodies leak at once; the oldest one stops. */
const MOST = 6;
const DRIP_FROM_MS = 40;
const DRIP_TO_MS = 750;
/** After the hardest hit; slower and slower. */
const DRIP_EVERY_MS = 30;
const DRIP_SLOWS = 1.14;
/** By now the body lies. */
const PUDDLE_AFTER_MS = 680;
const PUDDLE_MOST_MS = 1900;
const PUDDLE_LEAST_MS = 350;
/** It has to be gone this long before the target comes back. */
const GONE_BEFORE_MS = 120;
/** After the hardest hit. */
const PUDDLE_RADIUS: readonly [number, number] = [0.25, 0.33];
/** It runs out from under the body to the side the shot came from, where it is seen. */
const PUDDLE_ASIDE = 0.24;

type Leak = {
  handle: TargetVisualHandle | null;
  bone: THREE.Object3D | null;
  /** On the bone. */
  place: THREE.Vector3;
  /** Along the ground, to where the shot came from. */
  aside: THREE.Vector3;
  startMs: number;
  nextMs: number;
  gapMs: number;
  backMs: number;
  /** Of the hardest hit there is: how large this one was. */
  share: number;
  isPuddleLaid: boolean;
};

const leaks: Leak[] = Array.from({ length: MOST }, () => ({
  handle: null, bone: null, place: new THREE.Vector3(), aside: new THREE.Vector3(), startMs: 0, nextMs: 0, gapMs: 0, backMs: 0, share: 1, isPuddleLaid: false,
}));
let next = 0;

const _at = new THREE.Vector3();
const _toBone = new THREE.Matrix4();

/** `amount`: of the hit that brought it down (blood.ts). `backMs`: how long until the target stands again, or null: it stays down. */
export function startLeak(handle: TargetVisualHandle, part: HitboxPart | null, point: THREE.Vector3, normal: THREE.Vector3, amount: number, backMs: number | null, nowMs: number): void {
  if (amount <= 0) return;
  const bone = part && handle.hitboxes?.getBone(part);
  if (!bone) return;
  const leak = leaks[next];
  next = (next + 1) % MOST;
  leak.handle = handle;
  leak.bone = bone;
  leak.place.copy(point).applyMatrix4(_toBone.copy(bone.matrixWorld).invert());
  leak.aside.set(normal.x, 0, normal.z).normalize().multiplyScalar(PUDDLE_ASIDE);
  leak.startMs = nowMs;
  leak.nextMs = nowMs + DRIP_FROM_MS;
  leak.share = amount / BLOOD.most;
  leak.gapMs = DRIP_EVERY_MS / leak.share;
  leak.backMs = backMs ?? Number.POSITIVE_INFINITY;
  leak.isPuddleLaid = false;
}

/** Once per frame. */
export function stepLeaks(nowMs: number): void {
  for (let i = 0; i < MOST; i += 1) {
    const leak = leaks[i];
    const { handle, bone } = leak;
    if (!handle || !bone) continue;
    const since = nowMs - leak.startMs;
    if (!handle.root.visible || since >= leak.backMs - GONE_BEFORE_MS || (leak.isPuddleLaid && since > DRIP_TO_MS)) {
      leak.handle = leak.bone = null;
      continue;
    }
    _at.copy(leak.place).applyMatrix4(bone.matrixWorld);
    // After a long frame only the newest drop is let go: the others would hang where it is now.
    if (nowMs >= leak.nextMs && since < DRIP_TO_MS) {
      dripFrom(_at, handle.root.matrixWorld.elements[13], nowMs);
      while (leak.nextMs <= nowMs) {
        leak.nextMs += leak.gapMs;
        leak.gapMs *= DRIP_SLOWS;
      }
    }
    if (leak.isPuddleLaid || since < PUDDLE_AFTER_MS) continue;
    leak.isPuddleLaid = true;
    const lasts = Math.min(PUDDLE_MOST_MS, leak.backMs - GONE_BEFORE_MS - since);
    if (lasts < PUDDLE_LEAST_MS) continue;
    const radius = (PUDDLE_RADIUS[0] + Math.random() * (PUDDLE_RADIUS[1] - PUDDLE_RADIUS[0])) * bloodSize(leak.share);
    layPuddle(_at.x + leak.aside.x, handle.root.matrixWorld.elements[13], _at.z + leak.aside.z, radius, lasts, nowMs);
  }
}

export function clearLeaks(): void {
  for (const leak of leaks) leak.handle = leak.bone = null;
}
