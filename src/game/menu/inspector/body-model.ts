/**
 * The player's body of the menu's 3D view: his clothes, our own motion, and nothing or a carried gun in
 * his hands, held by the same code as in play. Holds and motion are the game's; only the stance is chosen here.
 */
import type { KnifeCue } from "../../audio/knife-sounds";
import * as THREE from "three";
import { HumanBody } from "../../anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../anim/human-motion";
import { PunchMotion } from "../../anim/punch";
import { loadGlbAsset } from "../../AssetLoader";
import { FistShow, type FistShowSituation } from "../../melee/fist-show";
import { KnifeCount, type KnifeSituation, KnifeState } from "../../melee/knife-state";
import { Melee } from "../../melee/melee";
import { getCharacterById } from "../../characters";
import { loadCharacterClipSet } from "../../scene/character-clip-set";
import { createHurry, uploadTextures } from "../../scene/gun-readiness";
import { compileAhead } from "../../scene/runtime/compile-ahead";
import { createFirstPersonBody, disposeFirstPersonBody } from "../../scene/runtime/fp-body";
import { GripFingers } from "../../scene/runtime/grip-fingers";
import { FistWays } from "../../scene/runtime/fist-ways";
import { createGuardBody, GuardHands } from "../../scene/runtime/guard-hands";
import { gunSide } from "../../scene/runtime/gun-side";
import { createKnifeBody, KnifeHand } from "../../scene/runtime/knife-hand";
import { firstFrameTurns } from "../../scene/runtime/kept-pose";
import { shareCharacterSkeletons } from "../../scene/runtime/skeleton-share";
import {
  applyStanceArmIK,
  beginStanceFrame,
  computeGunHandTargets,
  computePistolPose,
  createGunHandTargets,
  createStanceSkeleton,
  fitGunToReach,
  getChestFrame,
  SHOULDERED_ELBOW_OUT,
  swingGunToReach,
} from "../../scene/runtime/weapon-stance";
import {
  createWeaponHandAttach,
  type LoadoutGunModels,
  updateCharacterWeaponMesh,
  type WeaponStancePlacement,
} from "../../scene/runtime/weapon-visuals";
import { DEFAULT_GAME_SETTINGS } from "../../settings/settings-storage";
import type { SuitChoice } from "../../suits/catalog";
import { WeaponSystem } from "../../Weapon";
import { getMeleeHolds } from "../../weapons/melee-looks/holds";
import { isShoulderedStance } from "../../weapons/stances";
import type { MenuGun } from "./gun-model";
import type { MenuKnife } from "./knife-model";
import type { LiveView, Subject } from "./live-view";
import { createGround, createOwnCopies } from "./menu-scene";

/** How the player looks: all that the big view and the small cards go by. */
export type BodyLook = { characterId: string; suit: SuitChoice };

export type Held = MenuGun | MenuKnife | "fists" | null;

export type MenuBody = {
  subject: Subject;
  /** The same one from near by, for his fists. */
  fists: Subject;
  /** Resolves once the clothes are on. The old look stays until the new one can be drawn; hair that takes long comes by itself. */
  wear: (look: BodyLook) => Promise<void>;
  /** Puts a gun in his hands, a knife in the right one, or both fists up. `aims`: the gun is up and level, as in play. */
  hold: (thing: Held, aims?: boolean) => void;
  /** Straps the sheath of this knife to his thigh, over what he wears now; the knife is in it unless he holds it. */
  strap: (knife: MenuKnife | null) => void;
  readonly strapped: MenuKnife | null;
  readonly held: Held;
  /** What the key for a look does in play: a round of boxing or the next move of it, or the next trick of a knife, whose sounds go to `onCue`. `rested`: he has stopped. */
  play: (rested?: () => void, onCue?: (cue: KnifeCue) => void) => void;
  dispose: () => void;
};

const OPEN = [0, 0] as const;
const FINGERS = /Hand(Thumb|Index|Middle|Ring|Pinky)\d/;
/** The gun points down this far (radians), or it hides his face. A sidearm is held out, or his forearm is in his clothes. */
const LOWERED = { long: -0.3, sidearm: -0.12 };
/** He faces the camera at this turn, and stands beside it by so much: with a gun it is seen from its side. */
const FACES_CAMERA = -Math.PI / 2;
const ASIDE = { empty: 0.45, armed: 0.95 };
/** As in GameplayRuntime's third person: how far and how much a gun gives way to reach the hands. */
const REACH = { long: { pull: 0.3, share: 0.98 }, heavy: { pull: 0.25, share: undefined }, swing: THREE.MathUtils.degToRad(50) };
/** Long enough for the smoothing of the hand code to arrive in one step (seconds). */
const SETTLE_S = 10;

/** His eye is so far under the joint of his head (metres), and the hands are where they stay after so many steps. */
const EYE_UNDER_HEAD = 0.085;
const KNIFE_SETTLES = 90;
/** He has done nothing with his knife for so long (ms): whoever asked for a trick has seen it. */
const RESTS_MS = 2500;
/** No streak here: it is drawn by the camera of play. */
const NO_TRAIL = { step: () => undefined, clear: () => undefined };

/** Nobody is here, and nothing else to do. */
const ALONE: FistShowSituation = { bare: true, empty: true, busy: false, strike: { active: false } };

/** Hair whose file is slow keeps nobody waiting longer than this after the clothes: until it comes the head is painted. */
const HAIR_WAIT_MS = 250;

/** Null: a file is missing, or nobody wants it any more. */
export async function createMenuBody(look: BodyLook, view: LiveView, stopped: () => boolean): Promise<MenuBody | null> {
  const definition = getCharacterById(look.characterId);
  const [source, clips, { clone }] = await Promise.all([
    loadGlbAsset(definition.modelUrl),
    definition.animationUrl ? loadCharacterClipSet(definition.animationUrl) : null,
    import("three/examples/jsm/utils/SkeletonUtils.js"),
  ]);
  if (!source || !definition.weaponAttach || stopped()) return null;
  const model = clone(source) as THREE.Group;
  shareCharacterSkeletons(model);
  const own = createOwnCopies();
  own.adopt(model);
  const clothes = createFirstPersonBody(model);
  const handBone = model.getObjectByName("RightHand");
  if (!clothes || !handBone) {
    own.dispose();
    return null;
  }
  model.traverse((object) => {
    object.frustumCulled = false;
    object.castShadow = object.receiveShadow = (object as THREE.Mesh).isMesh === true;
  });
  const root = new THREE.Group();
  const ground = createGround(2.4, 0.6);
  const gunGroup = new THREE.Group();
  root.add(model, ground, gunGroup);

  const attach = createWeaponHandAttach(definition.weaponAttach);
  const human = new HumanBody(model, attach, firstFrameTurns(clips?.get("rifleIdle"), FINGERS));
  const motion = new HumanMotion(human);
  const input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
    sprint: 0, aim: 0, aimPitch: 0, aimYaw: Math.PI, firstPerson: 0, pistol: 0, empty: 1,
  };
  const skeleton = createStanceSkeleton(model, look.characterId);
  const fingers = new GripFingers(model, skeleton.grips);
  const targets = createGunHandTargets();
  const weapon = new WeaponSystem();
  const guns: LoadoutGunModels = { slotA: null, slotB: null };
  const anchor = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const chest = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const pistol = { position: new THREE.Vector3(), quaternion: new THREE.Quaternion() };
  const placement: WeaponStancePlacement = {
    pistolPose: null, chestQuaternion: null, holster: null, firstPersonSprint: 0, step: new THREE.Vector3(),
  };
  const forward = new THREE.Vector3();
  let held: Held = null;
  let isAiming = false;
  /** Of what he holds, the gun; and the knife. */
  let armed: MenuGun | null = null;
  let knife: MenuKnife | null = null;
  let strapped: MenuKnife | null = null;
  const guard = new PunchMotion().cue;
  guard.guard = guard.fists = 1;
  const guardHands = new GuardHands();
  const show = new FistShow();
  const ways = guardHands.show = new FistWays();
  guard.show = ways.trunk;
  let lastNow = 0;
  // As in play, seen from outside.
  const stance = Object.assign(createGuardBody(), { yaw: input.aimYaw, own: 0, scale: model.scale.x });
  /** With a knife both hands are where the game has them, as others see him. */
  /** What he does with it: he draws it once, and then only what is asked for. */
  const tricks = new KnifeState();
  const knifeHand = new KnifeHand();
  const knifeGuard = new PunchMotion().cue;
  const { view: nothing, row } = new Melee();
  const knifeBody = Object.assign(createKnifeBody(), {
    doing: tricks.view, strike: nothing, row, count: new KnifeCount(), firstPerson: false, own: 0, scale: stance.scale,
  });
  knifeBody.turn.setFromAxisAngle(new THREE.Vector3(0, 1, 0), input.aimYaw);
  stance.turn.copy(knifeBody.turn);
  let knifeMs = 0;
  const doing: KnifeSituation = { model: "there", empty: true, busy: false, strike: nothing };
  let onRest: (() => void) | null = null;
  let onCue: ((cue: KnifeCue) => void) | null = null;

  const raiseKnife = ({ look: worn }: MenuKnife, dt: number) => {
    const holds = getMeleeHolds(worn.id, look.characterId);
    const rest = worn.rest[look.characterId];
    if (!holds || !rest) return;
    knifeMs += dt * 1000;
    tricks.step(doing, knifeMs);
    const { view: now } = tricks;
    if (onRest && now.doing === "held" && now.ms > RESTS_MS) {
      onRest();
      onRest = null;
    }
    Object.assign(knifeBody, { doing: now, holds, rest, dt, nowMs: knifeMs });
    stance.dt = dt;
    stance.nowMs = knifeMs;
    const { head } = human;
    knifeBody.eye.set(head.x, head.y - EYE_UNDER_HEAD, 0).multiplyScalar(stance.scale);
    stance.eye.copy(knifeBody.eye);
    knifeBody.stance.step(dt);
    model.updateMatrixWorld(true);
    guardHands.show = knifeHand.left;
    knifeHand.pose({ look: worn }, knifeBody, skeleton);
    guardHands.place(skeleton, knifeGuard, stance, 1, 0);
    knifeHand.reach(knifeBody, null);
  };

  /** The knife goes where the hand has it, or where it turns round a finger. */
  const carryKnife = (carried: MenuKnife) => {
    knifeHand.draw({ look: carried.look, model: carried.model, trail: NO_TRAIL }, knifeBody, true);
    if (onCue) for (const cue of knifeHand.out.sounds) onCue(cue);
  };

  /** The hand the views below are for. */
  let side = gunSide.value;
  /** One step of him, standing unturned in the world. `handDt`: seconds for the smoothing of the hand code. */
  const stand = (dt: number, now: number, handDt = dt) => {
    if (side !== gunSide.value) {
      placeViews();
      placeNearViews();
    }
    pose(dt, now, handDt);
    strapped?.sheath?.place(true, knife !== strapped);
  };

  const pose = (dt: number, now: number, handDt = dt) => {
    knifeHand.undo();
    guardHands.undo();
    guardHands.show = ways;
    lastNow = now;
    if (held === "fists") {
      show.step(ALONE, now);
      ways.step(show.view, false, dt);
    }
    motion.update(input, dt);
    if (held === "fists") {
      stance.dt = dt;
      stance.nowMs = now;
      model.updateMatrixWorld(true);
      guardHands.place(skeleton, guard, stance);
    }
    if (knife) raiseKnife(knife, dt);
    if (!armed) {
      const [left, right] = held === "fists" ? guardHands.closed : OPEN;
      fingers.setFists(left, right, handDt);
      fingers.loose(0, 0, 1, handDt, knife ? knifeHand.fingers : null);
      if (knife) carryKnife(knife);
      return;
    }
    const gun = armed.loaded;
    const scale = model.scale.x;
    const long = isShoulderedStance(gun.stance);
    model.updateMatrixWorld(true);
    handBone.getWorldPosition(anchor.position);
    handBone.getWorldQuaternion(anchor.quaternion);
    placement.chestQuaternion = getChestFrame(skeleton, chest.position, chest.quaternion) ? chest.quaternion : null;
    placement.pistolPose = !long && computePistolPose(skeleton, null, 1, 0, scale, pistol.position, pistol.quaternion)
      ? pistol
      : null;
    updateCharacterWeaponMesh(
      gunGroup, guns, null, weapon.getSwitchState(now), anchor, DEFAULT_GAME_SETTINGS.weaponAlignment,
      false, 0, view.camera, "slotA", false, attach, scale, placement,
    );
    beginStanceFrame(handDt);
    gunGroup.updateMatrixWorld(true);
    computeGunHandTargets(skeleton, gun, gunGroup, attach, scale, null, targets);
    forward.set(1, 0, 0).applyQuaternion(gunGroup.quaternion);
    const { pull, share } = gun.stance === "heavy" ? REACH.heavy : REACH.long;
    fitGunToReach(skeleton, gun, gunGroup, attach, scale, null, forward, 1, targets, pull, share);
    if (long) swingGunToReach(skeleton, gun, gunGroup, attach, scale, null, targets, REACH.swing);
    applyStanceArmIK(skeleton, gun.stance, targets, 1, 1, 0, long ? SHOULDERED_ELBOW_OUT : undefined);
    const grip = fingers.get(gun.id);
    if (grip) fingers.apply(grip, 1, 1, false, null, gun.parts.reload, handDt);
  };
  stand(0, 0);
  root.updateMatrixWorld(true);
  const handAt = handBone.getWorldPosition(new THREE.Vector3());
  const headAt = (model.getObjectByName("Head") ?? model).getWorldPosition(new THREE.Vector3());

  const views: Subject["views"] = {};
  const placeViews = () => {
    side = gunSide.value;
    const sidearm = armed !== null && !isShoulderedStance(armed.loaded.stance);
    const front = FACES_CAMERA + (armed ? ASIDE.armed : ASIDE.empty) * gunSide.value;
    Object.assign(views, {
      front: { yaw: front, tilt: 0.04, zoom: 1 },
      back: { yaw: front + Math.PI, tilt: 0.04, zoom: 1 },
      head: { yaw: FACES_CAMERA + 0.4, tilt: 0.03, zoom: 3.9, focus: [0, headAt.y + 0.05, headAt.z] },
      hands: armed
        ? sidearm
          ? { yaw: FACES_CAMERA + 0.9 * gunSide.value, tilt: 0.1, zoom: 3.4, focus: [0, headAt.y - 0.16, 0.42] }
          : { yaw: FACES_CAMERA + 0.6 * gunSide.value, tilt: 0.14, zoom: 2.9, focus: [0, headAt.y - 0.3, 0.14] }
        : knife
          ? { yaw: FACES_CAMERA + 0.55 * gunSide.value, tilt: 0.12, zoom: 3, focus: [0, headAt.y - 0.3, 0.3] }
        : held === "fists"
          ? { yaw: FACES_CAMERA + 0.75 * gunSide.value, tilt: 0.1, zoom: 3.6, focus: [0, headAt.y - 0.12, 0.24] }
        // The one that has the gun, from its own side.
        : { yaw: FACES_CAMERA + 1.05 * gunSide.value, tilt: 0.1, zoom: 5, focus: [handAt.x * gunSide.value, handAt.y - 0.03, handAt.z] },
    });
  };
  placeViews();
  const nearViews: Subject["views"] = {};
  /** From near by: his fists, or a knife and both hands that play with it. */
  const placeNearViews = () => Object.assign(nearViews, {
    front: knife
      ? { yaw: FACES_CAMERA + 0.5 * gunSide.value, tilt: 0.08, zoom: 1.75, focus: [0, headAt.y - 0.2, 0.2] }
      : { yaw: FACES_CAMERA + 0.5, tilt: 0.05, zoom: 1 },
    back: { yaw: FACES_CAMERA + Math.PI + 0.5, tilt: 0.05, zoom: 1 },
  });
  placeNearViews();

  const wear = async ({ suit }: BodyLook) => {
    const { clothes: dressed, hair } = clothes.suit.wearApart(suit, view.renderer);
    await dressed;
    await Promise.race([hair, new Promise((resolve) => window.setTimeout(resolve, HAIR_WAIT_MS))]);
  };

  const free = () => {
    disposeFirstPersonBody(clothes);
    own.dispose();
    clothes.meshes[0].skeleton.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
  };
  const pause = createHurry();
  await uploadTextures(view.renderer, root, pause, stopped);
  // If this fails the shaders are built at the first draw instead.
  if (!stopped()) await compileAhead(view.renderer, root, view.camera, view.scene).catch(() => undefined);
  if (!stopped()) await wear(look);
  if (!stopped()) await view.drawOnceUnseen(root, pause, stopped);
  if (stopped()) {
    free();
    return null;
  }

  return {
    subject: {
      key: `body|${look.characterId}`,
      root,
      box: new THREE.Box3(new THREE.Vector3(-0.4, 0, -0.75), new THREE.Vector3(0.4, 1.74, 0.75)),
      ground,
      width: 1.1,
      height: 1.92,
      tilt: [-0.12, 0.7],
      maxZoom: 6,
      sway: 0,
      start: "front",
      handed: true,
      views,
      step: stand,
    },
    fists: {
      key: `fists|${look.characterId}`,
      root,
      box: new THREE.Box3(new THREE.Vector3(-0.4, 0.96, -0.5), new THREE.Vector3(0.4, 1.86, 0.5)),
      width: 1,
      height: 1,
      tilt: [-0.12, 0.7],
      maxZoom: 4,
      sway: 0,
      start: "front",
      handed: true,
      views: nearViews,
      step: stand,
    },
    wear,
    get held() {
      return held;
    },
    hold: (thing, aims = false) => {
      if (held === thing && isAiming === aims) return;
      isAiming = aims;
      gunGroup.clear();
      held = thing;
      knife = thing && thing !== "fists" && "look" in thing ? thing : null;
      const gun = armed = thing && thing !== "fists" && "loaded" in thing ? thing : null;
      guns.slotA = gun?.loaded ?? null;
      placeViews();
      placeNearViews();
      onRest = onCue = null;
      input.empty = gun ? 0 : 1;
      input.pistol = input.aim = input.aimPitch = 0;
      input.punch = thing === "fists" ? guard : null;
      motion.reset();
      show.reset();
      ways.reset();
      knifeHand.reset();
      guardHands.reset();
      fingers.release();
      if (!gun) {
        if (!thing) return;
        gunGroup.visible = true;
        gunGroup.position.set(0, 0, 0);
        gunGroup.quaternion.identity();
        if (knife) gunGroup.add(knife.takeUp());
        // His fists are shut in the first picture.
        const { parent } = root;
        parent?.remove(root);
        stand(0, 0, SETTLE_S);
        if (knife) for (let i = 0; i < KNIFE_SETTLES; i += 1) stand(1 / 60, 0);
        parent?.add(root);
        return;
      }
      gunGroup.add(gun.takeUp());
      const long = isShoulderedStance(gun.loaded.stance);
      input.pistol = input.aim = long ? 0 : 1;
      input.aimPitch = aims ? 0 : long ? LOWERED.long : LOWERED.sidearm;
      // He holds it right in the first picture: the hand code eases a few small turns.
      const { parent } = root;
      parent?.remove(root);
      stand(0, 0, SETTLE_S);
      stand(0, 0, SETTLE_S);
      parent?.add(root);
    },
    get strapped() {
      return strapped;
    },
    strap: (next) => {
      if (strapped !== next) strapped?.sheath?.root.removeFromParent();
      strapped = next;
      const sheath = next?.sheath;
      if (!sheath) return;
      root.add(sheath.root);
      const { parent } = root;
      parent?.remove(root);
      root.updateMatrixWorld(true);
      sheath.fit(model);
      sheath.place(true, knife !== next);
      parent?.add(root);
    },
    play: (rested, cue) => {
      if (held === "fists") show.ask(lastNow);
      else if (knife) {
        tricks.ask();
        onRest = rested ?? null;
        onCue = cue ?? null;
      }
    },
    dispose: free,
  };
}
