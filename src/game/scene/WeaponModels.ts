import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { keepIfLoaded, loadGlbAsset } from "../AssetLoader";
import { readJson } from "../phone/files";
import { isPhone } from "../phone/phone-profile";
import { afterPicture } from "../phone/picture-first";
import type { WeaponKind } from "../Weapon";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "../weapons/catalog";
import { compileForStage, readyPickedGun } from "./gun-readiness";
import { GunLookMotion } from "./runtime/gun-look";
import { addSightGlass, type SightGlass } from "./runtime/sight-glass";
import { addSightMark } from "./runtime/sight-mark";
import { holdStillSteps, requestStillStep } from "./runtime/range-frame";
import { makeViewModel, ownMaterials } from "./runtime/view-model";
import { buildGunRig, findOptic, type GunRig, showSight } from "../weapons/gun-rig";
import { createGunParts, type GunParts } from "../weapons/gun-parts";
import { IRON_SIGHTS } from "../weapons/iron-sights";
import { opticUrl } from "../weapons/optics";
import { getOpticPlace } from "../weapons/optic-places";
import { getDefaultSight, getLoadoutSight, getOpticsOf, type SightId } from "../weapons/sight-choice";
import { getGunLook, getModelKey, type GunLook } from "../weapons/collections";
import { DEFAULT_FINISH_ID, type FinishId } from "../weapons/finishes/catalog";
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
  /** The collection it is a model of, with its plates and its light (weapons/collections/); null: the normal gun. */
  look: GunLook | null;
  lookMotion: GunLookMotion | null;
};

let manifestRequest: Promise<Partial<Record<WeaponId, WeaponModelEntry>>> | null = null;

function loadWeaponModelManifest() {
  manifestRequest ??= readJson<Partial<Record<WeaponId, WeaponModelEntry>>>(WEAPON_MODEL_MANIFEST_URL).then((manifest) => {
    if (!manifest) console.warn("[Weapons] Could not read the weapon model manifest");
    return manifest ?? {};
  });
  return manifestRequest;
}

function toWeaponGroupFrame(point: THREE.Vector3): THREE.Vector3 {
  return point.clone().applyEuler(GUN_TO_WEAPON_GROUP);
}

async function createLoadedGun(id: WeaponId, look: GunLook | null): Promise<LoadedGun | null> {
  const manifest = look ? {} : await loadWeaponModelManifest();
  const modelUrl = look?.model ?? manifest[id]?.model ?? `/assets/weapons/gt_wpn_${id}.glb`;
  const [gun, gunFinishData, ...loaded] = await Promise.all([
    loadGlbAsset(modelUrl),
    // A finish of the normal gun does not fit the shape of a collection: only the optic is painted.
    look ? null : loadModelFinishData(modelUrl),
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
  const worn = optics.findIndex((optic) => optic.id === getDefaultSight(id));
  const rig = buildGunRig(
    gun,
    optics.map((optic) => ({ scene: optic.scene, at: getOpticPlace(id, optic.id) })),
    { worn: worn < 0 ? null : worn, eyeRelief: IRON_SIGHTS[id].eyeRelief },
  );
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
  // On a phone the ten parts of a gun on the thigh are not drawn while they are out of the picture.
  if (isPhone) backRoot.traverse((child) => { child.frustumCulled = true; });
  // The held gun keeps its size on screen while the sights zoom the world in.
  makeViewModel(rig.root);
  const lookMotion = look && new GunLookMotion(look, rig.root, backRoot);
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
  const sight = sights.has(getDefaultSight(id)) ? getDefaultSight(id) : "irons";
  const { eye, glass } = sights.get(sight)!;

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
    look,
    lookMotion,
  };
  showSights(loadedGun);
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

/** So long a gun picked in play waits for its sounds once its model is there; they come side by side. */
const MOST_WAIT_FOR_SOUNDS_MS = 2500;

/** A phone asks for a gun that did not come again after this long (real time). */
const TRY_AGAIN_MS = 4000;

const gunRequests = new Map<string, Promise<LoadedGun | null>>();

/**
 * Loads a gun (model + optics) and builds its rig once; later calls share it. A finish that is a
 * collection has a model of its own, every other one is paint on the normal gun.
 */
export function loadGun(id: WeaponId, finish: FinishId = DEFAULT_FINISH_ID): Promise<LoadedGun | null> {
  const look = getGunLook(id, finish);
  const key = getModelKey(id, finish);
  return gunRequests.get(key) ?? keepIfLoaded(gunRequests, key, createLoadedGun(id, look).catch((error: unknown) => {
    console.warn(`[Weapons] Building the ${key} model failed`, error);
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
 * `loadSounds` gets what the gun is heard with: it comes into the picture together with that.
 * `shadows`: whether the sun casts in play. While the range is `standing`, the guns before stay in the picture until the new ones are there.
 */
export function useLoadoutGuns(
  loadout: WeaponLoadout,
  playing: boolean,
  standing: boolean,
  shadows: boolean,
  loadSounds: (id: WeaponId, look: GunLook | null) => Promise<unknown>,
): LoadoutGuns {
  const { primary, sidearm } = loadout;
  const primaryFinish = getLoadoutFinish(loadout, primary);
  const sidearmFinish = getLoadoutFinish(loadout, sidearm);
  // The finish only as far as it is another model: other paint must not load anything.
  const primaryLook = getGunLook(primary, primaryFinish)?.finish ?? DEFAULT_FINISH_ID;
  const sidearmLook = getGunLook(sidearm, sidearmFinish)?.finish ?? DEFAULT_FINISH_ID;
  const primaryKey = getModelKey(primary, primaryLook);
  const sidearmKey = getModelKey(sidearm, sidearmLook);
  /** What the two guns were loaded for, by getModelKey. */
  const [loaded, setLoaded] = useState<{
    primary: string;
    sidearm: string;
    slotA: LoadedGun | null;
    slotB: LoadedGun | null;
  } | null>(null);
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const stageRef = useRef({ gl, camera, scene, shadows, playing, loadSounds });
  useEffect(() => {
    stageRef.current = { gl, camera, scene, shadows, playing, loadSounds };
  }, [gl, camera, scene, shadows, playing, loadSounds]);

  /** The guns on screen need no check; empty until the first two have loaded. */
  const shownRef = useRef<(LoadedGun | null)[]>([]);
  useEffect(() => {
    shownRef.current = loaded ? [loaded.slotA, loaded.slotB] : [];
  }, [loaded]);

  useEffect(() => {
    let disposed = false;
    let again = 0;
    const load = async (id: WeaponId, look: FinishId) => {
      // Behind the menu play waits for them instead (GameplayRuntime.tsx).
      const sounds = stageRef.current.playing ? stageRef.current.loadSounds(id, getGunLook(id, look)).catch(() => undefined) : null;
      if (!stageRef.current.playing) await afterPicture();
      // A collection whose file is missing: the normal gun.
      const gun = await loadGun(id, look) ?? (look === DEFAULT_FINISH_ID ? null : await loadGun(id));
      const { current: stage } = stageRef;
      const { current: shown } = shownRef;
      // The first two belong to the loading screen, which compiles the whole scene.
      if (gun && stage.playing && shown.length > 0 && !shown.includes(gun)) {
        await readyPickedGun(stage, gun);
      }
      if (gun && sounds) {
        await Promise.race([sounds, new Promise((resolve) => { window.setTimeout(resolve, MOST_WAIT_FOR_SOUNDS_MS); })]);
      }
      return gun;
    };
    const loadBoth = async () => {
      const [slotA, slotB] = await Promise.all([load(primary, primaryLook), load(sidearm, sidearmLook)]);
      if (disposed) return;
      // On a phone the line can be gone for a while: in play the gun stays down ("Loading" on its plate) until it is there.
      const misses = isPhone && !(slotA && slotB);
      if (misses) again = window.setTimeout(loadBoth, TRY_AGAIN_MS);
      if (misses && stageRef.current.playing && shownRef.current.length > 0) return;
      setLoaded({ primary: getModelKey(primary, primaryLook), sidearm: getModelKey(sidearm, sidearmLook), slotA, slotB });
    };
    void loadBoth();
    return () => {
      disposed = true;
      window.clearTimeout(again);
    };
  }, [primary, sidearm, primaryLook, sidearmLook]);

  const primarySight = getLoadoutSight(loadout, primary);
  const sidearmSight = getLoadoutSight(loadout, sidearm);
  // Before paint, like the finish.
  useLayoutEffect(() => {
    if (loaded?.slotA?.id === primary) wearSight(loaded.slotA, primarySight);
    if (loaded?.slotB?.id === sidearm) wearSight(loaded.slotB, sidearmSight);
    // For a sight that comes with an imported profile while the range stands.
    requestStillStep();
  }, [loaded, primary, sidearm, primarySight, sidearmSight]);

  // Before paint: a finish whose shader is ready is on in the gun's first frame.
  useLayoutEffect(() => {
    const wear = (gun: LoadedGun | null | undefined, finish: FinishId) => {
      void gun?.finish.wear(finish, [gun.hand, gun.back], (objects) => compileForStage({ gl, camera, scene, shadows }, objects));
    };
    // Not on the gun that waits for its new model.
    if (loaded?.primary === primaryKey) wear(loaded.slotA, primaryFinish);
    if (loaded?.sidearm === sidearmKey) wear(loaded.slotB, sidearmFinish);
  }, [loaded, primaryKey, sidearmKey, primaryFinish, sidearmFinish, gl, camera, scene, shadows]);

  const ready = loaded?.primary === primaryKey && loaded.sidearm === sidearmKey;
  const waits = standing && loaded !== null && !ready;
  useLayoutEffect(() => {
    holdStillSteps(waits);
    return () => holdStillSteps(false);
  }, [waits]);
  if (waits) return { slotA: loaded.slotA, slotB: loaded.slotB, ready };
  // The same gun waits for its other model as it is.
  return {
    slotA: loaded?.slotA?.id === primary ? loaded.slotA : null,
    slotB: loaded?.slotB?.id === sidearm ? loaded.slotB : null,
    ready,
  };
}
