import * as THREE from "three";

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
  /** The mounted optic's meshes. */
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
/** From the eye to the rear iron sight, for a rig built without saying which gun it is. */
const DEFAULT_EYE_RELIEF = 0.077;

/**
 * Shows one of the optics a rig was built with, by its place in the list, or
 * with null the iron sights. `root` is the rig's or a clone of it.
 */
export function showSight(root: THREE.Object3D, optic: number | null) {
  root.traverse((object) => {
    const place = object.userData.opticPlace as number | undefined;
    if (place !== undefined) object.visible = place === optic;
    else if (FOLDING_SIGHT_PARTS.includes(object.name)) object.visible = optic === null;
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
 * Clones `gun`, mounts a clone of `optic` (if any) on socket_optic, hides the
 * folding iron sights under it, and works out the eye point, muzzle and
 * ejection port. The cached GLB scenes are left untouched. `spareOptics` are
 * mounted as well, but hidden: `showSight` changes to them, or to the irons.
 */
export function buildGunRig(
  gun: THREE.Group,
  optic: THREE.Group | null,
  /** From the eye to the rear iron sight (weapons/iron-sights.ts), metres. */
  eyeRelief = DEFAULT_EYE_RELIEF,
  spareOptics: readonly THREE.Group[] = [],
): GunRig {
  const root = gun.clone(true);
  const notes: string[] = [];
  const socket = root.getObjectByName("socket_optic") ?? null;

  let mountedOptic: THREE.Object3D | null = null;
  if (optic) {
    if (socket) {
      mountedOptic = optic.clone(true);
      mountedOptic.userData.opticPlace = 0;
      socket.add(mountedOptic);
      showSight(root, 0);
    } else {
      notes.push("No socket_optic empty: optic not mounted");
    }
  }

  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(root);
  if (box.isEmpty()) box.set(new THREE.Vector3(-0.05, -0.05, -0.05), new THREE.Vector3(0.05, 0.05, 0.05));
  const center = box.getCenter(new THREE.Vector3());
  const size = box.getSize(new THREE.Vector3());
  const radius = size.length() / 2;

  // Only now: the place on the back goes by the gun as it ships.
  const spares = mountedOptic
    ? spareOptics.map((spare, index) => {
      const mounted = spare.clone(true);
      mounted.userData.opticPlace = index + 1;
      mounted.visible = false;
      socket!.add(mounted);
      mounted.updateMatrixWorld(true);
      return mounted;
    })
    : [];

  const eyes: GunRig["eyes"] = new Map();
  const rearSight = root.getObjectByName("sight_eye_iron");
  if (rearSight) {
    const behind = rearSight.getWorldPosition(new THREE.Vector3());
    // The barrel points +Z, so "back along the sight line" is -Z.
    behind.z -= eyeRelief;
    eyes.set(null, behind);
  }
  [mountedOptic, ...spares].forEach((mounted, place) => {
    const sightEye = mounted?.getObjectByName("sight_eye");
    if (sightEye) eyes.set(place, sightEye.getWorldPosition(new THREE.Vector3()));
  });
  const eye = new THREE.Vector3();
  let eyeNote: string | null = null;
  const found = eyes.get(mountedOptic ? 0 : null);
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
    eyeNote = mountedOptic
      ? "Optic has no sight_eye empty: eye position estimated"
      : "No sight_eye_iron empty: eye position estimated";
  }

  const socketPosition = (name: string) => {
    const node = root.getObjectByName(name);
    return node ? node.getWorldPosition(new THREE.Vector3()) : null;
  };

  const opticBody: THREE.Object3D[] = [];
  mountedOptic?.traverse((object) => {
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
