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
  /** The mounted optic's meshes other than its reticle. */
  opticBody: THREE.Object3D[];
  /** Every visible mesh except reticles: hidden when looking through a magnified optic. */
  scopeHidden: THREE.Object3D[];
  /** Whether setGunRigScoped currently hides scopeHidden. */
  scoped: boolean;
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
/**
 * Pistols are held at arm's length, so their sight_iron (which sits just
 * behind the rear blade) puts the slide across the screen. Guns shorter than
 * this are treated as pistols and the eye moves back along the sight line.
 */
const PISTOL_MAX_LENGTH = 0.35;
const PISTOL_EXTRA_EYE_BACK = 0.1;

/** Reticle dot radius: matches the dot baked into the red dot's lens texture. */
const RETICLE_RADIUS_M = 0.00036;
const RETICLE_COLOR = 0xff2418;
/** Name of the dot added to optics without a reticle mesh (the red dot). */
const ADDED_RETICLE_NAME = "reticle_dot";

/** True for reticle meshes (and anything under one): they stay visible through a scope. */
export function isReticleObject(object: THREE.Object3D): boolean {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (/^reticle/i.test(node.name)) return true;
  }
  return false;
}

/**
 * The red dot's reticle is an emissive map on a nearly clear lens. With alpha
 * blending the lens's low opacity dims it to a faint smudge, and additive
 * blending turns it pink-white against the sky. So a solid dot is drawn on the
 * lens plane, on the line from sight_eye, and the lens's own emissive is
 * dropped so it isn't doubled. Materials are cloned so the cached GLB stays
 * untouched.
 */
function addReticleDot(optic: THREE.Object3D): void {
  optic.updateMatrixWorld(true);
  const sightEye = optic.getObjectByName("sight_eye");
  let lens: THREE.Mesh | null = null;
  optic.traverse((object) => {
    const mesh = object as THREE.Mesh;
    const material = mesh.isMesh ? (mesh.material as THREE.MeshStandardMaterial) : null;
    if (material?.emissiveMap) lens = mesh;
  });
  if (!sightEye || !lens) return;
  const lensMesh = lens as THREE.Mesh;
  const lensMaterial = (lensMesh.material as THREE.MeshStandardMaterial).clone();
  lensMaterial.emissiveIntensity = 0;
  lensMesh.material = lensMaterial;

  const eye = sightEye.getWorldPosition(new THREE.Vector3());
  const lensCenter = new THREE.Box3().setFromObject(lensMesh).getCenter(new THREE.Vector3());
  optic.worldToLocal(eye);
  optic.worldToLocal(lensCenter);
  const dot = new THREE.Mesh(
    new THREE.CircleGeometry(RETICLE_RADIUS_M, 20),
    new THREE.MeshBasicMaterial({ color: RETICLE_COLOR, toneMapped: false, side: THREE.DoubleSide }),
  );
  dot.name = ADDED_RETICLE_NAME;
  dot.renderOrder = 10;
  // The barrel points +Z: the dot sits on the lens plane, straight ahead of the eye.
  dot.position.set(eye.x, eye.y, lensCenter.z);
  optic.add(dot);
}

/**
 * Scopes carry their reticle as a mesh named "reticle". It is drawn unlit and
 * outside tone mapping so it stays crisp. Returns false if there is none.
 */
function makeReticleUnlit(optic: THREE.Object3D): boolean {
  let found = false;
  optic.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !/^reticle/i.test(mesh.name)) return;
    found = true;
    const source = (Array.isArray(mesh.material) ? mesh.material[0] : mesh.material) as
      THREE.MeshStandardMaterial;
    // A glowing reticle (the holo's red ring) carries its colour as emission
    // over a black base; a scope's black crosshair has no emission.
    const glows = source.emissive !== undefined && source.emissive.getHex() !== 0;
    mesh.material = new THREE.MeshBasicMaterial({
      color: glows ? source.emissive.clone() : source.color?.clone() ?? new THREE.Color(0x000000),
      map: glows ? source.emissiveMap ?? null : source.map ?? null,
      alphaMap: source.alphaMap ?? null,
      opacity: source.opacity,
      transparent: source.transparent,
      alphaTest: source.alphaTest,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    mesh.renderOrder = 10;
  });
  return found;
}

/**
 * Clones `gun`, mounts a clone of `optic` (if any) on socket_optic, hides the
 * folding iron sights under it, and works out the eye point, muzzle and
 * ejection port. The cached GLB scenes are left untouched.
 */
export function buildGunRig(gun: THREE.Group, optic: THREE.Group | null): GunRig {
  const root = gun.clone(true);
  const notes: string[] = [];
  const socket = root.getObjectByName("socket_optic") ?? null;

  let mountedOptic: THREE.Object3D | null = null;
  if (optic) {
    if (socket) {
      mountedOptic = optic.clone(true);
      socket.add(mountedOptic);
      // Optics without a reticle mesh (the red dot) get a drawn dot.
      if (!makeReticleUnlit(mountedOptic)) addReticleDot(mountedOptic);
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
  const sightIron = root.getObjectByName("sight_iron");
  if (sightEye) {
    sightEye.getWorldPosition(eye);
  } else if (!mountedOptic && sightIron) {
    sightIron.getWorldPosition(eye);
    // The barrel points +Z, so "back along the sight line" is -Z.
    if (size.z < PISTOL_MAX_LENGTH) eye.z -= PISTOL_EXTRA_EYE_BACK;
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
      : "No sight_iron empty: eye position estimated";
  }

  const socketPosition = (name: string) => {
    const node = root.getObjectByName(name);
    return node ? node.getWorldPosition(new THREE.Vector3()) : null;
  };

  const opticBody: THREE.Object3D[] = [];
  mountedOptic?.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && !isReticleObject(object)) opticBody.push(object);
  });
  const scopeHidden: THREE.Object3D[] = [];
  root.traverse((object) => {
    if ((object as THREE.Mesh).isMesh && object.visible && !isReticleObject(object)) {
      scopeHidden.push(object);
    }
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
    scopeHidden,
    scoped: false,
    notes,
    eyeNote,
  };
}

/**
 * Looking through a magnified optic: only its reticle (and the world) is
 * drawn, a circular mask covers the rest. The barrel below the line of sight
 * would otherwise poke into the bottom of the lens. Cheap to call every frame.
 */
export function setGunRigScoped(rig: GunRig, scoped: boolean): void {
  if (rig.scoped === scoped) return;
  rig.scoped = scoped;
  for (const object of rig.scopeHidden) object.visible = !scoped;
}
