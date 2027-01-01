/**
 * A gun of the menu's 3D view, for its page and for the body's hands: the game's rig, finish and moving
 * parts, on copies of its own. Its finish and sight are settings, so a change after the first costs nothing.
 */
import * as THREE from "three";
import { loadGlbAsset } from "../../AssetLoader";
import { compileGun, createHurry, uploadTextures } from "../../scene/gun-readiness";
import { compileAhead } from "../../scene/runtime/compile-ahead";
import { GunLookMotion } from "../../scene/runtime/gun-look";
import type { LoadedGun } from "../../scene/WeaponModels";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import { getGunLook, getModelKey } from "../../weapons/collections";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getFinishDetailTexture } from "../../weapons/finishes/detail-texture";
import { GunFinish, loadModelFinishData } from "../../weapons/finishes/gun-finish";
import { createGunParts, GunPartAnimator, type GunPartShot } from "../../weapons/gun-parts";
import { buildGunRig, showSight } from "../../weapons/gun-rig";
import { IRON_SIGHTS } from "../../weapons/iron-sights";
import { getOpticPlace } from "../../weapons/optic-places";
import { opticUrl } from "../../weapons/optics";
import { createReloadFrame, evaluatePlan } from "../../weapons/reload-choreography";
import { getPlan } from "../../weapons/reloads";
import { getDefaultSight, getOpticsOf, type SightId } from "../../weapons/sight-choice";
import { getWeaponStance, getWeaponStanceTweak } from "../../weapons/stances";
import type { LiveView, Subject } from "./live-view";
import { createOwnCopies } from "./menu-scene";

/** A gun as the player carries it. */
export type GunLook = { id: WeaponId; finish: FinishId; sight: SightId };

export type MenuGun = {
  /** What the hands need of it (weapon-stance.ts). */
  loaded: LoadedGun;
  subject: Subject;
  dress: (look: GunLook) => Promise<void>;
  /** So that the first paint shows at once. */
  readyFinishes: () => Promise<void>;
  /** One looks at it from all sides, while what it has opens and its bolt, slide, pump or cylinder moves once. */
  work: () => void;
  /** One pull of the trigger: so many shots, so far apart. */
  shoot: (shots: number, apartMs: number) => void;
  /** Lying in the page: seen from its right side, barrel to the right. */
  layDown: () => void;
  /** For the hands: barrel +X, as in the weapon group. The caller puts it there. */
  takeUp: () => THREE.Group;
  dispose: () => void;
};

/** The action is shown slower than it is worked in a fight. */
const WORK_SLOWER = 1.6;
const WORK_RELOAD_MS = 2600;
const WORK_LEAST_MS = 900;
/** Cylinder guns have no bolt: they are opened and looked at. */
const OPENS: readonly WeaponId[] = ["anvil"];
/** The way round it: its left side, where most guns open, near by, and back (ms). */
const LOOK_ROUND = [[0, "left"], [1500, "close"], [2900, "right"]] as const;
/** A shot pushes it back so far (metres) and its muzzle up by so much (radians), and it has settled again after about three of these (ms). */
const PUSH = { back: 0.022, up: 0.05, settleMs: 55 };
/** So long after the last shot bolt or pump are home again. */
const SHOT_ENDS_MS = 1400;

/** Null: a file is missing, or nobody wants it any more. */
export async function createMenuGun(look: GunLook, view: LiveView, stopped: () => boolean): Promise<MenuGun | null> {
  const { id } = look;
  // A collection has a model of its own, on which only the optic is painted.
  const collection = getGunLook(id, look.finish);
  const url = collection?.model ?? `/assets/weapons/gt_wpn_${id}.glb`;
  const [gun, data, ...loaded] = await Promise.all([
    loadGlbAsset(url),
    collection ? null : loadModelFinishData(url),
    ...getOpticsOf(id).map(async (optic) => {
      const [scene, opticData] = await Promise.all([loadGlbAsset(opticUrl(optic)), loadModelFinishData(opticUrl(optic))]);
      return scene && { id: optic, scene, data: opticData };
    }),
  ]);
  if (!gun || stopped()) return null;
  const optics = loaded.filter((optic) => optic !== null);
  const worn = optics.findIndex((optic) => optic.id === getDefaultSight(id));
  // buildGunRig clones the shared GLB, so the game's copy is left alone.
  const rig = buildGunRig(
    gun,
    optics.map((optic) => ({ scene: optic.scene, at: getOpticPlace(id, optic.id) })),
    { worn: worn < 0 ? null : worn, eyeRelief: IRON_SIGHTS[id].eyeRelief },
  );
  const own = createOwnCopies();
  own.adopt(rig.root);
  /** The finish finds the parts of the rig by their buffers: it gets the scenes with the same ones. */
  const withOwn = (scene: THREE.Object3D) => {
    const copy = scene.clone();
    own.adopt(copy);
    return copy;
  };
  const finish = new GunFinish(id, rig, [
    { scene: withOwn(gun), data: own.data(data) },
    ...optics.map((optic) => ({ scene: withOwn(optic.scene), data: own.data(optic.data) })),
  ]);
  rig.root.traverse((object) => {
    object.castShadow = object.receiveShadow = (object as THREE.Mesh).isMesh === true;
    object.frustumCulled = false;
  });

  const back = new THREE.Group();
  const lookMotion = collection && new GunLookMotion(collection, rig.root, back);
  lookMotion?.show();

  const parts = createGunParts(rig.root, id);
  const hand = new THREE.Group();
  hand.add(rig.root);
  const root = new THREE.Group();
  root.add(hand);

  const animator = new GunPartAnimator();
  const frame = createReloadFrame();
  // So is a gun whose plates go with its top cover: its bolt alone would not show them.
  const opens = OPENS.includes(id) || collection?.plates.some(({ follows }) => follows?.part === "part_cover") === true;
  const plan = getPlan(id, opens ? "inspect" : "action", { ms: WORK_RELOAD_MS, rounds: opens ? 6 : 1, open: false });
  const workMs = Math.max(WORK_LEAST_MS, plan.ms * WORK_SLOWER);
  /** null: at rest; NaN: from the next frame on. */
  let workFrom: number | null = null;
  let demoing = false;
  /** Of a trigger that was pulled; the first is NaN until the next frame. */
  let fired: { from: number; shots: number; apartMs: number; done: number } | null = null;
  const nobody = createReloadFrame();
  const rest = () => {
    workFrom = null;
    fired = null;
    animator.reset();
    lookMotion?.show();
    hand.position.z = hand.rotation.x = 0;
  };
  const fire = (now: number, shooting: NonNullable<typeof fired>) => {
    if (Number.isNaN(shooting.from)) shooting.from = now;
    const { from, shots, apartMs } = shooting;
    const due = Math.min(shots, Math.floor((now - from) / apartMs) + 1);
    const fresh: GunPartShot[] = [];
    for (; shooting.done < due; shooting.done += 1) fresh.push({ weaponId: id, pelletIndex: 0, timestamp: from + shooting.done * apartMs });
    const since = now - from - (due - 1) * apartMs;
    if (due === shots && since > SHOT_ENDS_MS) {
      rest();
      return;
    }
    animator.update(parts, now, fresh, due < shots, null);
    lookMotion?.step(now, nobody, 1 - due / getWeapon(id).magazine, fresh.length > 0, 0);
    const pushed = Math.exp(-since / PUSH.settleMs);
    hand.position.z = -PUSH.back * pushed;
    hand.rotation.x = -PUSH.up * pushed;
  };

  const box = new THREE.Box3().setFromObject(rig.root);
  const { y: height, z: length } = box.getSize(new THREE.Vector3());
  const receiver = collection ? new THREE.Box3() : finish.getReceiverBox();
  const middle = (receiver.isEmpty() ? box : receiver).getCenter(new THREE.Vector3());
  const subject: Subject = {
    key: `gun|${getModelKey(id, look.finish)}`,
    root,
    box,
    // A sidearm is not blown up to the size of a rifle.
    width: Math.max(length * 1.2, length * 0.75 + 0.24),
    height: Math.max(height * 1.5, 0.24),
    tilt: [-1.2, 1.35],
    maxZoom: 7,
    sway: THREE.MathUtils.degToRad(11),
    start: "right",
    views: {
      right: { yaw: -0.34, tilt: 0.14, zoom: 1 },
      left: { yaw: Math.PI + 0.34, tilt: 0.14, zoom: 1 },
      top: { yaw: -0.05, tilt: 1.25, zoom: 1 },
      close: { yaw: -0.5, tilt: 0.22, zoom: THREE.MathUtils.clamp(length / 0.3, 1.5, 4), focus: [middle.x, middle.y, middle.z] },
    },
    step: (_dt, now) => {
      if (fired) fire(now, fired);
      if (workFrom === null) return;
      if (Number.isNaN(workFrom)) workFrom = now;
      // First what the collection does, then the action.
      if (demoing) {
        demoing = lookMotion?.demo(now - workFrom) ?? false;
        if (demoing) return;
        workFrom = now;
      }
      const share = (now - workFrom) / workMs;
      if (share >= 1) {
        rest();
        return;
      }
      evaluatePlan(plan, share, frame);
      frame.active = true;
      frame.weaponId = id;
      animator.update(parts, now, [], false, frame);
      lookMotion?.followParts();
    },
  };

  const wearSight = (wanted: SightId) => {
    const place = optics.findIndex((optic) => optic.id === wanted);
    showSight(rig.root, place < 0 ? null : place);
  };
  // Only what the hand code reads; nothing here is aimed or slung on a back.
  const loadedGun = {
    id,
    handling: getWeapon(id).model,
    stance: getWeaponStance(id),
    stanceTweak: getWeaponStanceTweak(id),
    rig,
    hand,
    parts,
    back,
    centre: rig.center,
    sights: new Map(),
    sight: look.sight,
    eye: rig.eye,
    muzzle: rig.muzzle ?? rig.center,
    eject: null,
    glass: null,
    finish,
    look: collection,
    lookMotion,
  } satisfies LoadedGun;

  const compile = (objects: THREE.Object3D) => compileAhead(view.renderer, objects, view.camera, view.scene);
  const made: MenuGun = {
    loaded: loadedGun,
    subject,
    dress: async (wanted) => {
      await finish.wear(wanted.finish, [rig.root], compile, () => own.texture(getFinishDetailTexture()));
      wearSight(wanted.sight);
    },
    readyFinishes: () => finish.prepare([rig.root], compile, () => own.texture(getFinishDetailTexture())),
    work: () => {
      rest();
      workFrom = NaN;
      demoing = lookMotion !== null;
      view.tour(LOOK_ROUND);
    },
    shoot: (shots, apartMs) => {
      rest();
      fired = { from: NaN, shots, apartMs, done: 0 };
    },
    layDown: () => {
      rest();
      rig.root.rotation.set(0, 0, 0);
      hand.position.set(0, 0, 0);
      hand.quaternion.identity();
      root.add(hand);
    },
    takeUp: () => {
      rest();
      rig.root.rotation.set(0, Math.PI / 2, 0);
      hand.position.set(0, 0, 0);
      hand.quaternion.identity();
      return hand;
    },
    dispose: () => {
      finish.dispose();
      own.dispose();
    },
  };

  const pause = createHurry();
  await uploadTextures(view.renderer, rig.root, pause, stopped);
  if (!stopped()) await compileGun({ gl: view.renderer, camera: view.camera, scene: view.scene }, loadedGun, pause);
  if (!stopped()) await made.dress(look);
  if (stopped()) {
    made.dispose();
    return null;
  }
  return made;
}
