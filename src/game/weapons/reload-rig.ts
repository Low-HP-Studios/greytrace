import * as THREE from "three";
import type { WeaponId } from "./catalog";
import { GUN_RELOADS } from "./reloads";
import type { FingerShape } from "./reloads/finger-shapes";
import type { PalmStyle, StationSpec } from "./reloads/gun-reload";
import { type BodyStation, isPouch, MAG, SPARE } from "./reloads/plan";

/**
 * Where a gun's stations (reloads/<gun>.ts) are on its model: found once per
 * gun, read every frame by the arms (scene/runtime/weapon-stance.ts).
 *
 * Gun points are in the gun's GLB frame (scripts/blender/make_review_guns.py):
 * metres, origin on the grip, +X the gun's left, +Y up, +Z along the barrel.
 */

export type Station = {
  /** The node it rides on (null: the gun root). */
  node: THREE.Object3D | null;
  /** Position in that node's local frame (gun frame for the root). */
  local: THREE.Vector3;
  /** The same point in the gun's frame, every part at rest. */
  rest: THREE.Vector3;
  /** The node's rest rotation in the gun, inverted: what a hand that turns with it is turned by. Null: it does not. */
  restTurnInverse: THREE.Quaternion | null;
  palm: PalmStyle;
  fingers: FingerShape;
  /** Added while the player aims in first person, in the gun's frame. */
  aimed: THREE.Vector3 | null;
  /** Added while the gun wears an optic, in the gun's frame. */
  withOptic: THREE.Vector3 | null;
};

export type GunReloadRig = {
  stations: Readonly<Record<string, Station>>;
  /** How far down the magazine is clear of the well, metres. */
  magDropM: number;
  /** How far the crane swings the cylinder out (radians, about the barrel; + to the gun's left). */
  craneSwing: number;
  /** Top cover opening angle (radians, rear edge up). */
  coverOpen: number;
  /** Bolt handle lift (radians about the barrel; + raises a handle on the right). */
  boltLift: number;
};

/** The pouches, from the chest (Spine2): +X the body's left, +Y up, +Z forward, metres before the character scale. */
export const POUCHES: Record<BodyStation, { offset: THREE.Vector3; palm: PalmStyle; fingers: FingerShape }> = {
  // Magazine pouch on the chest rig, a little left of centre.
  chest: { offset: new THREE.Vector3(0.06, -0.02, 0.17), palm: "chest", fingers: "carry" },
  // Belt pouch, front left.
  belt: { offset: new THREE.Vector3(0.13, -0.2, 0.12), palm: "belt", fingers: "carry" },
  // Hip pouch on the left side (the Grinder's spare box).
  hip: { offset: new THREE.Vector3(0.19, -0.22, 0.03), palm: "hip", fingers: "carry" },
};

const DEFAULT_MAG_GRAB_DEPTH_M = 0.09;
/** Clear of every well (the deepest holds 5 cm of its magazine), and still within the arm's reach. */
const DEFAULT_MAG_DROP_M = 0.1;
const CRANE_SWING_DEG = 80;
const COVER_OPEN_DEG = 70;

const _local = new THREE.Matrix4();
const HIDDEN_BELOW = 0.01;
const FULL_SIZE = new THREE.Vector3(1, 1, 1);

/** The node's transform relative to `root` from the rest pose (local matrices up the chain). */
function restMatrixToRoot(node: THREE.Object3D, root: THREE.Object3D) {
  const out = new THREE.Matrix4();
  for (let n: THREE.Object3D | null = node; n && n !== root; n = n.parent) {
    // The models hide a part that only a reload shows by its scale.
    _local.compose(n.position, n.quaternion, n.scale.x < HIDDEN_BELOW ? FULL_SIZE : n.scale);
    out.premultiply(_local);
  }
  return out;
}

/** Every vertex under `node`, in `frame`'s own frame. */
function verticesIn(node: THREE.Object3D, frame: THREE.Object3D): THREE.Vector3[] {
  frame.updateWorldMatrix(true, true);
  const toFrame = new THREE.Matrix4().copy(frame.matrixWorld).invert();
  const toLocal = new THREE.Matrix4();
  const points: THREE.Vector3[] = [];
  node.traverse((child) => {
    const mesh = child as THREE.Mesh;
    const position = mesh.isMesh ? mesh.geometry.getAttribute("position") : null;
    if (!position) return;
    toLocal.multiplyMatrices(toFrame, mesh.matrixWorld);
    for (let i = 0; i < position.count; i += 1) {
      points.push(new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(toLocal));
    }
  });
  return points;
}

/** The middle of the points that are within `band` of the furthest one by `measure`. */
function furthest(points: readonly THREE.Vector3[], measure: (p: THREE.Vector3) => number, band: number): THREE.Vector3 | null {
  if (points.length === 0) return null;
  let most = -Infinity;
  for (const p of points) most = Math.max(most, measure(p));
  const sum = new THREE.Vector3();
  let count = 0;
  for (const p of points) {
    if (measure(p) < most - band) continue;
    sum.add(p);
    count += 1;
  }
  return sum.divideScalar(count);
}

const TIP_BAND = 0.012;
const FLOOR_BAND = 0.004;

/** Middle of a part's bottom face in `root`'s frame at rest: there the palm cups it, so it is never inside the part. */
const floorPoint = (node: THREE.Object3D, root: THREE.Object3D) =>
  furthest(verticesIn(node, root), (p) => -p.y, FLOOR_BAND);

function place(root: THREE.Object3D, spec: StationSpec): Station | null {
  const node = spec.node ? root.getObjectByName(spec.node) ?? null : null;
  if (spec.node && !node) return null;
  const toRoot = node ? restMatrixToRoot(node, root) : null;
  let local: THREE.Vector3 | null;
  if ("inNode" in spec) {
    local = new THREE.Vector3(...spec.inNode);
  } else if ("tip" in spec) {
    const { tip, beside } = spec;
    local = node ? furthest(verticesIn(node, node), (p) => p.x * tip, TIP_BAND) : null;
    if (beside) local?.add(new THREE.Vector3(...beside));
  } else {
    local = new THREE.Vector3(...spec.at);
    if (toRoot) local.applyMatrix4(toRoot.clone().invert());
  }
  if (!local) return null;
  const rest = local.clone();
  if (toRoot) rest.applyMatrix4(toRoot);
  let restTurnInverse: THREE.Quaternion | null = null;
  if (toRoot && spec.turns) {
    restTurnInverse = new THREE.Quaternion();
    toRoot.decompose(new THREE.Vector3(), restTurnInverse, new THREE.Vector3());
    restTurnInverse.invert();
  }
  return {
    node, local, rest, restTurnInverse,
    palm: spec.palm,
    fingers: spec.fingers ?? "open",
    aimed: spec.aimed ? new THREE.Vector3(...spec.aimed) : null,
    withOptic: spec.withOptic ? new THREE.Vector3(...spec.withOptic) : null,
  };
}

/** Finds a gun's stations on its model instance (run once per gun). */
export function createGunReloadRig(root: THREE.Object3D, id: WeaponId): GunReloadRig {
  const gun = GUN_RELOADS[id];
  const stations: Record<string, Station> = {};
  const add = (name: string, spec: StationSpec) => {
    if (isPouch(name)) throw new Error(`[Reload] ${id}: "${name}" is a pouch, not a station`);
    const station = place(root, spec);
    if (station) stations[name] = station;
    else console.warn(`[Reload] ${id}: no ${spec.node} for the ${name} station`);
  };
  // The magazine is cupped under its floor; without a model of it, under socket_mag.
  for (const [name, node] of [["mag", MAG], ["spare", SPARE]] as const) {
    const part = root.getObjectByName(node);
    const floor = part ? floorPoint(part, root) : name === "mag" ? socketFloor(root, gun.magGrabDepth) : null;
    if (floor) add(name, { node: part ? node : undefined, at: floor.toArray(), palm: "under", fingers: "carry" });
  }
  for (const [name, spec] of Object.entries(gun.stations)) add(name, spec);
  const rad = THREE.MathUtils.degToRad;
  return {
    stations,
    magDropM: gun.magDropM ?? DEFAULT_MAG_DROP_M,
    craneSwing: rad(gun.craneDeg ?? CRANE_SWING_DEG),
    coverOpen: rad(gun.coverDeg ?? COVER_OPEN_DEG),
    boltLift: rad(gun.boltLiftDeg ?? 0),
  };
}

function socketFloor(root: THREE.Object3D, depth = DEFAULT_MAG_GRAB_DEPTH_M): THREE.Vector3 | null {
  const socket = root.getObjectByName("socket_mag");
  if (!socket) return null;
  const point = new THREE.Vector3().applyMatrix4(restMatrixToRoot(socket, root));
  point.y -= depth;
  return point;
}
