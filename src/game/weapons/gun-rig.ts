import * as THREE from "three";
import type { OpticPlace } from "./optic-places";

/**
 * A gun ready to place, in the Greytrace GLB convention: origin on the grip,
 * barrel along +Z, top along +Y, metres (Blender: barrel -Y, Z up).
 *
 * Shared by the game (scene/WeaponModels.tsx) and the dev review page.
 */
export type GunRig = {
  root: THREE.Group;
  /** Centre and radius of the meshes, in the gun's frame. */
  center: THREE.Vector3;
  radius: number;
  /** Length along the barrel axis, metres. */
  length: number;
  /** Where the eye sits when aiming, in the gun's frame. */
  eye: THREE.Vector3;
  /** socket_muzzle in the gun's frame (null if the model has none). */
  muzzle: THREE.Vector3 | null;
  /** socket_eject in the gun's frame (null if the model has none). */
  eject: THREE.Vector3 | null;
  /** socket_hand_l, the left palm contact, in the gun's frame (null if none). */
  handL: THREE.Vector3 | null;
  /** socket_mag, the top of the magazine well, in the gun's frame (null if none). */
  mag: THREE.Vector3 | null;
  /** How far the gun reaches behind the grip (to the butt), metres. */
  stockBack: number;
  /** Where the eye sits with each of its sights: the irons under null, the optics by their place in the list. */
  eyes: Map<number | null, THREE.Vector3>;
  /** The meshes of the optic it wears at first. */
  opticBody: THREE.Object3D[];
  /** Problems with the mount, shown in every review view. */
  notes: string[];
  /** Set when the eye position is a guess; shown in the review sight view. */
  eyeNote: string | null;
};

/** Eye relief used when the model has no sight empty: behind and above the mount. */
const ESTIMATED_EYE_BACK = 0.14;
const ESTIMATED_EYE_UP = 0.035;
/** Iron-sight parts that fold away (here: hide) when an optic is mounted, and the mark on them. */
const FOLDING_SIGHT_PARTS = ["part_sight_rear", "part_sight_front", "sight-mark"];
/** What carries an optic on a gun without a rail for it: there only with an optic on. */
const OPTIC_MOUNT_PART = "part_optic_mount";
/** From the eye to the rear iron sight, for a rig built without saying which gun it is. */
const DEFAULT_EYE_RELIEF = 0.077;

/** An optic to put on a gun, and where, if not right on its `socket_optic` (weapons/optic-places.ts). */
export type RigOptic = { scene: THREE.Group; at?: OpticPlace | null };

export type RigOptions = {
  /** The optic it wears at first, by its place in the list; null: its irons. Left out: the first one, if there is one. */
  worn?: number | null;
  /** From the eye to the rear iron sight (weapons/iron-sights.ts), metres. */
  eyeRelief?: number;
};

/**
 * Shows one of the optics a rig was built with, by its place in the list, or
 * with null the iron sights. `root` is the rig's or a clone of it.
 */
export function showSight(root: THREE.Object3D, optic: number | null) {
  root.traverse((object) => {
    const place = object.userData.opticPlace as number | undefined;
    if (place !== undefined) object.visible = place === optic;
    else if (FOLDING_SIGHT_PARTS.includes(object.name)) object.visible = optic === null;
    else if (object.name === OPTIC_MOUNT_PART) object.visible = optic !== null;
  });
}

/** An optic that was mounted, by its place in the list. */
export function findOptic(root: THREE.Object3D, place: number): THREE.Object3D | null {
  const found: THREE.Object3D[] = [];
  root.traverse((object) => {
    if (object.userData.opticPlace === place) found.push(object);
  });
  return found[0] ?? null;
}

/**
 * Clones `gun`, mounts clones of the `optics` on it, and works out the eye
 * points, muzzle and ejection port. It shows one sight, `showSight` changes to
 * another one: under an optic the iron sights are hidden. The cached GLB scenes
 * are left untouched.
 */
export function buildGunRig(
  gun: THREE.Group,
  optics: readonly RigOptic[] = [],
  { worn = optics.length > 0 ? 0 : null, eyeRelief = DEFAULT_EYE_RELIEF }: RigOptions = {},
): GunRig {
  const root = gun.clone(true);
  const notes: string[] = [];
  const socket = root.getObjectByName("socket_optic") ?? null;
  if (optics.length > 0 && !socket) notes.push("No socket_optic empty: optic not mounted");
  root.updateMatrixWorld(true);

  const mount = (place: number) => {
    const { scene, at } = optics[place];
    const mounted = scene.clone(true);
    mounted.userData.opticPlace = place;
    mounted.position.z += at?.forward ?? 0;
    socket!.add(mounted);
    mounted.updateMatrixWorld(true);
    // On a part that moves it goes along.
    if (at?.on) root.getObjectByName(at.on)?.attach(mounted);
    return mounted;
  };
  const mounted: (THREE.Object3D | undefined)[] = [];
  if (socket && worn !== null) mounted[worn] = mount(worn);

  // The place on the back goes by the gun as it ships, without the mount and the optics it only can wear.
  const carrier = root.getObjectByName(OPTIC_MOUNT_PART);
  const carrierParent = carrier?.parent;
  if (worn === null) carrier?.removeFromParent();
  const box = new THREE.Box3().setFromObject(root);
  if (carrier) carrierParent?.add(carrier);
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.05, -0.05, -0.05), new THREE.Vector3(0.05, 0.05, 0.05));
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = size.length() / 2;
  if (socket) optics.forEach((_, place) => (mounted[place] ??= mount(place)));
  showSight(root, socket ? worn : null);

  const eyes: GunRig["eyes"] = new Map();
  const rearSight = root.getObjectByName("sight_eye_iron");
  if (rearSight) {
    const behind = rearSight.getWorldPosition(new THREE.Vector3());
    // The barrel points +Z, so "back along the sight line" is -Z.
    behind.z -= eyeRelief;
    eyes.set(null, behind);
  }
  mounted.forEach((optic, place) => {
    const sightEye = optic?.getObjectByName("sight_eye")?.getWorldPosition(new THREE.Vector3());
    if (!sightEye) return;
    if (optics[place].at?.eyeAsWithIrons) sightEye.z = eyes.get(null)?.z ?? sightEye.z;
    eyes.set(place, sightEye);
  });
  const wornOptic = socket && worn !== null ? mounted[worn] : undefined;
  const eye = new THREE.Vector3();
  let eyeNote: string | null = null;
  const found = eyes.get(wornOptic ? worn : null);
  if (found) {
    eye.copy(found);
  } else {
    if (socket) {
      socket.getWorldPosition(eye);
    } else {
      eye.set(center.x, box.max.y, box.min.z + ESTIMATED_EYE_BACK);
    }
    eye.y += ESTIMATED_EYE_UP;
    eye.z -= ESTIMATED_EYE_BACK;
    eyeNote = wornOptic
      ? "Optic has no sight_eye empty: eye position estimated"
      : "No sight_eye_iron empty: eye position estimated";
  }

  const socketPosition = (name: string) => {
    const node = root.getObjectByName(name);
    return node ? node.getWorldPosition(new THREE.Vector3()) : null;
  };

  const opticBody: THREE.Object3D[] = [];
  wornOptic?.traverse((object) => {
    if ((object as THREE.Mesh).isMesh) opticBody.push(object);
  });

  return {
    root,
    center,
    radius,
    length: size.z,
    eye,
    eyes,
    muzzle: socketPosition("socket_muzzle"),
    eject: socketPosition("socket_eject"),
    handL: socketPosition("socket_hand_l"),
    mag: socketPosition("socket_mag"),
    stockBack: Math.max(0, -box.min.z),
    opticBody,
    notes,
    eyeNote,
  };
}
