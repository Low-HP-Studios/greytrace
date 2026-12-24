import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { loadGlbAsset } from "../AssetLoader";
import type { WeaponKind } from "../Weapon";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "../weapons/catalog";
import { readyPickedGun } from "./gun-readiness";
import { addSightGlass, type SightGlass } from "./runtime/sight-glass";
import { addSightMark } from "./runtime/sight-mark";
import { makeViewModel, ownMaterials } from "./runtime/view-model";
import { buildGunRig, type GunRig } from "../weapons/gun-rig";
import { createGunParts, type GunParts } from "../weapons/gun-parts";
import { IRON_SIGHTS, IRONS_ONLY } from "../weapons/iron-sights";
import { opticOfModel } from "../weapons/optics";
import type { FinishId } from "../weapons/finishes/catalog";
import { GunFinish, loadModelFinishData } from "../weapons/finishes/gun-finish";
import {
  getWeaponStance,
  getWeaponStanceTweak,
  type StanceTweak,
  type WeaponStance,
} from "../weapons/stances";

/** Per-gun model, optic and sound files, written by scripts/weapons. */
const WEAPON_MODEL_MANIFEST_URL = "/assets/weapons/weapons.json";

type WeaponModelEntry = {
  model: string;
  optic: string | null;
  opticMagnification: number | null;
};

/**
 * The gun GLBs point the barrel along +Z with the origin on the grip. The hand
 * and back attach poses (runtime/weapon-visuals.ts) work in the weapon group
 * frame: barrel +X, top +Y. A quarter turn about Y maps one onto the other.
 */
const GUN_TO_WEAPON_GROUP = new THREE.Euler(0, Math.PI / 2, 0);


export type LoadedGun = {
  id: WeaponId;
  /** Handling class from the catalog (sniper camera, audio). */
  handling: WeaponKind;
  /** How the character holds it (weapons/stances.ts). */
  stance: WeaponStance;
  stanceTweak: StanceTweak | undefined;
  rig: GunRig;
  /** The gun in the weapon group frame, grip at the origin: goes in the hand. */
  hand: THREE.Group;
  /** Moving parts of the hand instance (the back instance stays at rest). */
  parts: GunParts;
  /** A second instance in the weapon group frame, centred: slung on the back. */
  back: THREE.Group;
  /** Where `back` puts the grip: the gun's centre in the weapon group frame. */
  centre: THREE.Vector3;
  /** Eye point when aiming, in the weapon group frame. */
  eye: THREE.Vector3;
  /** socket_muzzle in the weapon group frame. */
  muzzle: THREE.Vector3;
  /** socket_eject in the weapon group frame (null if the model has none). */
  eject: THREE.Vector3 | null;
  /** A magnified optic (2x and up) is mounted. */
  magnified: boolean;
  /** What one looks through while aiming (runtime/sight-glass.ts); null with irons. */
  glass: SightGlass | null;
  /** The finish on both instances (weapons/finishes/). */
  finish: GunFinish;
};

let manifestRequest: Promise<Partial<Record<WeaponId, WeaponModelEntry>>> | null = null;

function loadWeaponModelManifest() {
  manifestRequest ??= fetch(WEAPON_MODEL_MANIFEST_URL)
    .then((response) => (response.ok ? response.json() : {}))
    .catch((error: unknown) => {
      console.warn("[Weapons] Could not read the weapon model manifest", error);
      return {};
    }) as Promise<Partial<Record<WeaponId, WeaponModelEntry>>>;
  return manifestRequest;
}

function toWeaponGroupFrame(point: THREE.Vector3): THREE.Vector3 {
  return point.clone().applyEuler(GUN_TO_WEAPON_GROUP);
}

async function createLoadedGun(id: WeaponId): Promise<LoadedGun | null> {
  const manifest = await loadWeaponModelManifest();
  const listed = manifest[id];
  const entry = listed && IRONS_ONLY ? { ...listed, optic: null, opticMagnification: null } : listed;
  const modelUrl = entry?.model ?? `/assets/weapons/gt_wpn_${id}.glb`;
  const [gun, optic, gunFinishData, opticFinishData] = await Promise.all([
    loadGlbAsset(modelUrl),
    entry?.optic ? loadGlbAsset(entry.optic) : Promise.resolve(null),
    loadModelFinishData(modelUrl),
    entry?.optic ? loadModelFinishData(entry.optic) : Promise.resolve(null),
  ]);
  if (!gun) {
    console.warn(`[Weapons] Could not load the ${id} model (${modelUrl})`);
    return null;
  }
  if (entry?.optic && !optic) {
    console.warn(`[Weapons] Could not load the ${id} optic (${entry.optic})`);
  }

  const rig = buildGunRig(gun, optic, IRON_SIGHTS[id].eyeRelief);
  const finish = new GunFinish(id, rig, [
    { scene: gun, data: gunFinishData },
    ...(optic ? [{ scene: optic, data: opticFinishData }] : []),
  ]);
  for (const note of rig.notes) console.warn(`[Weapons] ${id}: ${note}`);
  if (rig.eyeNote) console.warn(`[Weapons] ${id}: ${rig.eyeNote}`);
  rig.root.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh) return;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    // Held right in front of the camera: never let a stale bound cull it.
    mesh.frustumCulled = false;
  });
  rig.root.rotation.copy(GUN_TO_WEAPON_GROUP);

  const hand = new THREE.Group();
  hand.name = `gun-${id}-hand`;
  hand.add(rig.root);

  const centre = toWeaponGroupFrame(rig.center);
  const backRoot = rig.root.clone(true);
  backRoot.position.copy(centre).negate();
  const back = new THREE.Group();
  back.name = `gun-${id}-back`;
  back.add(backRoot);
  // The loaded model's own materials are on the bots' guns too, and the glass
  // of a sight must never cut those (runtime/sight-glass.ts).
  ownMaterials(backRoot);
  // The held gun keeps its size on screen while the sights zoom the world in.
  makeViewModel(rig.root);
  // Under an optic the irons are away, and so is their mark.
  if (!optic) addSightMark(rig.root, id);
  const opticId = optic && entry?.optic ? opticOfModel(entry.optic) : null;
  const glass = opticId ? addSightGlass(rig.root, rig.eye, id, opticId) : null;
  if (optic && !glass) console.warn(`[Weapons] ${id}: the optic has no glass to look through`);

  const muzzle = rig.muzzle ??
    new THREE.Vector3(rig.center.x, rig.center.y, rig.center.z + rig.length / 2);
  return {
    id,
    handling: getWeapon(id).model,
    stance: getWeaponStance(id),
    stanceTweak: getWeaponStanceTweak(id),
    rig,
    hand,
    parts: createGunParts(rig.root, id),
    back,
    centre,
    eye: toWeaponGroupFrame(rig.eye),
    muzzle: toWeaponGroupFrame(muzzle),
    eject: rig.eject ? toWeaponGroupFrame(rig.eject) : null,
    glass,
    magnified: (entry?.opticMagnification ?? 1) > 1 && optic !== null,
    finish,
  };
}

const gunRequests = new Map<WeaponId, Promise<LoadedGun | null>>();

/** Loads a gun (model + optic) and builds its rig once; later calls share it. */
export function loadGun(id: WeaponId): Promise<LoadedGun | null> {
  let request = gunRequests.get(id);
  if (!request) {
    request = createLoadedGun(id).catch((error: unknown) => {
      console.warn(`[Weapons] Building the ${id} model failed`, error);
      return null;
    });
    gunRequests.set(id, request);
  }
  return request;
}

export type LoadoutGuns = {
  /** Primary (weapon slot A). */
  slotA: LoadedGun | null;
  /** Sidearm (weapon slot B). */
  slotB: LoadedGun | null;
  /** Both guns of the current loadout have loaded (or failed to). */
  ready: boolean;
};

/**
 * The models of the loadout's primary and sidearm, each in its chosen finish.
 * While `playing`, a new gun counts as loaded only when it can be drawn without
 * stopping the picture.
 */
export function useLoadoutGuns(loadout: WeaponLoadout, playing: boolean): LoadoutGuns {
  const { primary, sidearm } = loadout;
  const [loaded, setLoaded] = useState<{
    primary: WeaponId;
    sidearm: WeaponId;
    slotA: LoadedGun | null;
    slotB: LoadedGun | null;
  } | null>(null);
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const stageRef = useRef({ gl, camera, scene, playing });
  useEffect(() => {
    stageRef.current = { gl, camera, scene, playing };
  }, [gl, camera, scene, playing]);

  /** The guns on screen need no check; empty until the first two have loaded. */
  const shownRef = useRef<(LoadedGun | null)[]>([]);
  useEffect(() => {
    shownRef.current = loaded ? [loaded.slotA, loaded.slotB] : [];
  }, [loaded]);

  useEffect(() => {
    let disposed = false;
    const load = async (id: WeaponId) => {
      const gun = await loadGun(id);
      const { current: stage } = stageRef;
      const { current: shown } = shownRef;
      // The first two belong to the loading screen, which compiles the whole scene.
      if (gun && stage.playing && shown.length > 0 && !shown.includes(gun)) {
        await readyPickedGun(stage, gun);
      }
      return gun;
    };
    void Promise.all([load(primary), load(sidearm)]).then(([slotA, slotB]) => {
      if (!disposed) setLoaded({ primary, sidearm, slotA, slotB });
    });
    return () => {
      disposed = true;
    };
  }, [primary, sidearm]);

  const primaryFinish = getLoadoutFinish(loadout, primary);
  const sidearmFinish = getLoadoutFinish(loadout, sidearm);
  // Before paint: a finish whose shader is ready is on in the gun's first frame.
  useLayoutEffect(() => {
    const wear = (gun: LoadedGun | null | undefined, finish: FinishId) => {
      void gun?.finish.wear(finish, [gun.hand, gun.back], (objects) => gl.compileAsync(objects, camera, scene));
    };
    if (loaded?.primary === primary) wear(loaded.slotA, primaryFinish);
    if (loaded?.sidearm === sidearm) wear(loaded.slotB, sidearmFinish);
  }, [loaded, primary, sidearm, primaryFinish, sidearmFinish, gl, camera, scene]);

  const ready = loaded?.primary === primary && loaded.sidearm === sidearm;
  return {
    slotA: loaded?.primary === primary ? loaded.slotA : null,
    slotB: loaded?.sidearm === sidearm ? loaded.slotB : null,
    ready,
  };
}
