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
/** Iron-sight parts that fold away (here: hide) when an optic is mounted. */
const FOLDING_SIGHT_PARTS = ["part_sight_rear", "part_sight_front"];
/** From the eye to the rear iron sight, for a rig built without saying which gun it is. */
const DEFAULT_EYE_RELIEF = 0.077;

/**
 * Clones `gun`, mounts a clone of `optic` (if any) on socket_optic, hides the
 * folding iron sights under it, and works out the eye point, muzzle and
 * ejection port. The cached GLB scenes are left untouched.
 */
export function buildGunRig(
  gun: THREE.Group,
  optic: THREE.Group | null,
  /** From the eye to the rear iron sight (weapons/iron-sights.ts), metres. */
  eyeRelief = DEFAULT_EYE_RELIEF,
): GunRig {
  const root = gun.clone(true);
  const notes: string[] = [];
  const socket = root.getObjectByName("socket_optic") ?? null;

  let mountedOptic: THREE.Object3D | null = null;
  if (optic) {
    if (socket) {
      mountedOptic = optic.clone(true);
      socket.add(mountedOptic);
      for (const name of FOLDING_SIGHT_PARTS) {
        const part = root.getObjectByName(name);
        if (part) part.visible = false;
      }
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

  const eye = new THREE.Vector3();
  let eyeNote: string | null = null;
  const sightEye = mountedOptic?.getObjectByName("sight_eye");
  const rearSight = root.getObjectByName("sight_eye_iron");
  if (sightEye) {
    sightEye.getWorldPosition(eye);
  } else if (!mountedOptic && rearSight) {
    rearSight.getWorldPosition(eye);
    // The barrel points +Z, so "back along the sight line" is -Z.
    eye.z -= eyeRelief;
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
