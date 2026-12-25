import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { keepIfLoaded, loadGlbAsset } from "../AssetLoader";
import type { WeaponKind } from "../Weapon";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "../weapons/catalog";
import { compileAhead, readyPickedGun } from "./gun-readiness";
import { addSightGlass, type SightGlass } from "./runtime/sight-glass";
import { addSightMark } from "./runtime/sight-mark";
import { holdStillSteps, requestStillStep } from "./runtime/range-frame";
import { makeViewModel, ownMaterials } from "./runtime/view-model";
import { buildGunRig, findOptic, type GunRig, showSight } from "../weapons/gun-rig";
import { createGunParts, type GunParts } from "../weapons/gun-parts";
import { IRON_SIGHTS } from "../weapons/iron-sights";
import { opticUrl } from "../weapons/optics";
import { getLoadoutSight, getOpticsOf, type SightId } from "../weapons/sight-choice";
import type { FinishId } from "../weapons/finishes/catalog";
import { GunFinish, loadModelFinishData } from "../weapons/finishes/gun-finish";
import {
  getWeaponStance,
  getWeaponStanceTweak,
  type StanceTweak,
  type WeaponStance,
} from "../weapons/stances";

/** Per-gun model and sound files, written by scripts/weapons. Which optics fit is in weapons/sight-choice.ts. */
const WEAPON_MODEL_MANIFEST_URL = "/assets/weapons/weapons.json";

type WeaponModelEntry = { model: string };

/**
 * The gun GLBs point the barrel along +Z with the origin on the grip. The hand
 * and back attach poses (runtime/weapon-visuals.ts) work in the weapon group
 * frame: barrel +X, top +Y. A quarter turn about Y maps one onto the other.
 */
const GUN_TO_WEAPON_GROUP = new THREE.Euler(0, Math.PI / 2, 0);

/** One of a gun's sights. */
type GunSight = {
  /** Its place on the rig (weapons/gun-rig.ts). */
  place: number | null;
  /** Eye point when aiming, in the weapon group frame. */
  eye: THREE.Vector3;
  /** What one looks through while aiming (runtime/sight-glass.ts); null with irons. */
  glass: SightGlass | null;
};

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
  /** All sights it can wear: they are on the model from the start, and `wearSight` shows one of them. */
  sights: ReadonlyMap<SightId, GunSight>;
  /** The sight it wears now. */
  sight: SightId;
  /** Eye point when aiming with that, in the weapon group frame. */
  eye: THREE.Vector3;
  /** socket_muzzle in the weapon group frame. */
  muzzle: THREE.Vector3;
  /** socket_eject in the weapon group frame (null if the model has none). */
  eject: THREE.Vector3 | null;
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
  const modelUrl = manifest[id]?.model ?? `/assets/weapons/gt_wpn_${id}.glb`;
  const [gun, gunFinishData, ...loaded] = await Promise.all([
    loadGlbAsset(modelUrl),
    loadModelFinishData(modelUrl),
    ...getOpticsOf(id).map(async (optic) => {
      const [scene, data] = await Promise.all([loadGlbAsset(opticUrl(optic)), loadModelFinishData(opticUrl(optic))]);
      if (!scene) console.warn(`[Weapons] Could not load the ${id} optic (${opticUrl(optic)})`);
      return scene && { id: optic, scene, data };
    }),
  ]);
  if (!gun) {
    console.warn(`[Weapons] Could not load the ${id} model (${modelUrl})`);
    return null;
  }

  const optics = loaded.filter((optic) => optic !== null);
  const [main = null, ...spares] = optics.map(({ scene }) => scene);
  const rig = buildGunRig(gun, main, IRON_SIGHTS[id].eyeRelief, spares);
  const finish = new GunFinish(id, rig, [{ scene: gun, data: gunFinishData }, ...optics]);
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
  addSightMark(rig.root, id);
  const sights = new Map<SightId, GunSight>();
  optics.forEach((optic, place) => {
    const mounted = findOptic(rig.root, place);
    const eye = rig.eyes.get(place);
    if (!mounted || !eye) return;
    const glass = addSightGlass(rig.root, mounted, eye, id, optic.id);
    if (!glass) console.warn(`[Weapons] ${id}: the optic has no glass to look through`);
    sights.set(optic.id, { place, eye: toWeaponGroupFrame(eye), glass });
  });
  sights.set("irons", { place: null, eye: toWeaponGroupFrame(rig.eyes.get(null) ?? rig.eye), glass: null });
  const [[sight, { eye, glass }]] = sights;

  const muzzle = rig.muzzle ??
    new THREE.Vector3(rig.center.x, rig.center.y, rig.center.z + rig.length / 2);
  const loadedGun: LoadedGun = {
    id,
    handling: getWeapon(id).model,
    stance: getWeaponStance(id),
    stanceTweak: getWeaponStanceTweak(id),
    rig,
    hand,
    parts: createGunParts(rig.root, id),
    back,
    centre,
    sights,
    sight,
    eye,
    muzzle: toWeaponGroupFrame(muzzle),
    eject: rig.eject ? toWeaponGroupFrame(rig.eject) : null,
    glass,
    finish,
  };
  if (optics.length > 0) showSights(loadedGun);
  return loadedGun;
}

function showSights({ sights, sight, hand, back }: LoadedGun) {
  const { place } = sights.get(sight)!;
  showSight(hand, place);
  showSight(back, place);
}

/**
 * Changes the sight on both instances, in the hand and on the back, for the
 * next frame drawn. All of it is built already, so it costs next to nothing.
 */
export function wearSight(gun: LoadedGun, wanted: SightId) {
  const sight = gun.sights.has(wanted) ? wanted : "irons";
  if (gun.sight === sight) return;
  const { eye, glass } = gun.sights.get(sight)!;
  gun.sight = sight;
  gun.eye = eye;
  gun.glass = glass;
  showSights(gun);
}

const gunRequests = new Map<string, Promise<LoadedGun | null>>();

/** Loads a gun (model + optics) and builds its rig once; later calls share it. */
export function loadGun(id: WeaponId): Promise<LoadedGun | null> {
  return gunRequests.get(id) ?? keepIfLoaded(gunRequests, id, createLoadedGun(id).catch((error: unknown) => {
    console.warn(`[Weapons] Building the ${id} model failed`, error);
    return null;
  }));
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
 * The models of the loadout's primary and sidearm, each with its chosen sight and finish.
 * While `playing`, a new gun counts as loaded only when it can be drawn without
 * stopping the picture.
 * While the range is `standing`, the guns before stay in the picture until the new ones are there.
 */
export function useLoadoutGuns(loadout: WeaponLoadout, playing: boolean, standing: boolean): LoadoutGuns {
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

  const primarySight = getLoadoutSight(loadout, primary);
  const sidearmSight = getLoadoutSight(loadout, sidearm);
  // Before paint, like the finish.
  useLayoutEffect(() => {
    if (loaded?.primary === primary && loaded.slotA) wearSight(loaded.slotA, primarySight);
    if (loaded?.sidearm === sidearm && loaded.slotB) wearSight(loaded.slotB, sidearmSight);
    // For a sight that comes with an imported profile while the range stands.
    requestStillStep();
  }, [loaded, primary, sidearm, primarySight, sidearmSight]);

  const primaryFinish = getLoadoutFinish(loadout, primary);
  const sidearmFinish = getLoadoutFinish(loadout, sidearm);
  // Before paint: a finish whose shader is ready is on in the gun's first frame.
  useLayoutEffect(() => {
    const wear = (gun: LoadedGun | null | undefined, finish: FinishId) => {
      void gun?.finish.wear(finish, [gun.hand, gun.back], (objects) => compileAhead(gl, objects, camera, scene));
    };
    if (loaded?.primary === primary) wear(loaded.slotA, primaryFinish);
    if (loaded?.sidearm === sidearm) wear(loaded.slotB, sidearmFinish);
  }, [loaded, primary, sidearm, primaryFinish, sidearmFinish, gl, camera, scene]);

  const ready = loaded?.primary === primary && loaded.sidearm === sidearm;
  const waits = standing && loaded !== null && !ready;
  useLayoutEffect(() => {
    holdStillSteps(waits);
    return () => holdStillSteps(false);
  }, [waits]);
  if (waits) return { slotA: loaded.slotA, slotB: loaded.slotB, ready };
  return {
    slotA: loaded?.primary === primary ? loaded.slotA : null,
    slotB: loaded?.sidearm === sidearm ? loaded.slotB : null,
    ready,
  };
}
