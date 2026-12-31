import * as THREE from "three";
import { clone } from "three/examples/jsm/utils/SkeletonUtils.js";
import { HumanBody } from "../../src/game/anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../src/game/anim/human-motion";
import { loadGlbAsset } from "../../src/game/AssetLoader";
import { getCharacterById } from "../../src/game/characters";
import { CHARACTER_YAW_OFFSET } from "../../src/game/scene/scene-constants";
import { createFirstPersonBody, placeFirstPersonBody, updateFirstPersonBodyMaterials, updateFirstPersonHeadPivot } from "../../src/game/scene/runtime/fp-body";
import { lightUp, newUniforms } from "../../src/game/scene/runtime/gun-look";
import { ikCorrections } from "../../src/game/scene/runtime/ik-corrections";
import { createMeleeModel, handOnKnife, placeAtRest } from "../../src/game/scene/runtime/melee-model";
import { registerShadowCaster } from "../../src/game/scene/runtime/shadow-casters";
import { updateViewModelDepth, updateViewModelScale } from "../../src/game/scene/runtime/view-model";
import {
  applyStanceArmIK, beginStanceFrame, createGunHandTargets, createStanceSkeleton, resetStanceArmStretch,
} from "../../src/game/scene/runtime/weapon-stance";
import { createWeaponHandAttach } from "../../src/game/scene/runtime/weapon-visuals";
import { DEFAULT_SUIT } from "../../src/game/suits/catalog";
import { getGunLook } from "../../src/game/weapons/collections";
import { GRIP_FINGERS } from "../../src/game/weapons/grips";
import { getMeleeLook, MELEE_LOOKS, type MeleeHold, type MeleeRest, readLights } from "../../src/game/weapons/melee-looks";
import { getMeleeHolds } from "../../src/game/weapons/melee-looks/holds";

export type StageView = {
  body: "m-noedge" | "f-swat";
  /** `hand`: before his own eyes. `pair`: the knife over the Wren of its collection, side on. `alone` and `gun`: only one of them there. */
  mode: "hand" | "pair" | "alone" | "gun";
  hold: MeleeHold;
  /** In place of the look's own place before the eye. */
  rest: MeleeRest | null;
  /** The knife turned about the ring, degrees, and the shackle about its pin. */
  spin: number;
  ring: number;
  /** How far the boards of a fan are open (`FAN_OPEN`). */
  open: number;
  /** `hand`: the hand and the knife from around it, degrees about the vertical and up, and how far away. Null: from his own eyes. */
  around: { turn: number; tilt: number; far: number } | null;
  hits: number;
  sinceKillMs: number | null;
  /** Where he stands, which way he looks and how far up, degrees. */
  at: readonly [x: number, z: number];
  yaw: number;
  pitch: number;
  /** Of the whole picture; `zoom` cuts out a part of it: [x, y, width] as shares. */
  fov: number;
  zoom: readonly [x: number, y: number, width: number] | null;
  /** `pair` and `alone`: turned about the vertical and tilted, degrees, and how far away. */
  turn: number;
  tilt: number;
  far: number;
};

export const START: StageView = {
  body: "m-noedge", mode: "hand", hold: "fist", rest: null, spin: 0, ring: 0, open: 1, around: null, hits: 0, sinceKillMs: null,
  at: [0, 0], yaw: 0, pitch: 0, fov: 50, zoom: null, turn: 0, tilt: 0, far: 0.6,
};

/** Above the feet and ahead of the head joint, as the game has it (PlayerController.ts). */
const EYE_BELOW_HEAD = 0.085;
const EYE_FORWARD = 0.06;
/** Long enough for the smoothing of the hand code to arrive in one step (seconds). */
const SETTLE_S = 10;
const DEG = THREE.MathUtils.DEG2RAD;
/** Which one: /review/knife/?knife=fantail. */
const look = getMeleeLook(new URLSearchParams(location.search).get("knife")) ?? MELEE_LOOKS[0];

export type KnifeShow = Awaited<ReturnType<typeof createKnifeShow>>;

export async function createKnifeShow(body: StageView["body"], renderer: THREE.WebGLRenderer) {
  const definition = getCharacterById(body);
  const [source, knifeSource, wrenSource] = await Promise.all([
    loadGlbAsset(definition.modelUrl), loadGlbAsset(look.model), loadGlbAsset(getGunLook("wren", "strake")!.model),
  ]);
  if (!source || !knifeSource || !wrenSource) throw new Error("a model is missing");
  const root = new THREE.Group();
  const player = new THREE.Group();
  const model = clone(source) as THREE.Group;
  player.add(model);
  const clothes = createFirstPersonBody(model)!;
  await clothes.suit.wear(DEFAULT_SUIT, renderer);
  const skeleton = createStanceSkeleton(model, body);
  const motion = new HumanMotion(new HumanBody(model, createWeaponHandAttach(definition.weaponAttach!)));
  const input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
    sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 1, pistol: 0, empty: 1,
  };
  registerShadowCaster(player);
  const held = createMeleeModel(look, knifeSource, true)!;
  const shown = createMeleeModel(look, knifeSource, false)!;
  const wren = wrenSource.clone(true);
  const { from, to } = getGunLook("wren", "strake")!.light;
  lightUp(wren, newUniforms({ from, to, round: false, gap: 0, steps: 0, stepPerShot: false, level: 1 }), false);
  for (const thing of [player, held.root, shown.root, wren]) {
    thing.traverse((object) => {
      const mesh = object as THREE.Mesh;
      object.frustumCulled = false;
      if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = true;
    });
  }
  root.add(player, held.root, shown.root, wren);
  const fingers = GRIP_FINGERS.flatMap((finger) => [1, 2, 3].map((joint) => model.getObjectByName(`RightHand${finger}${joint}`)!));
  const targets = createGunHandTargets();
  const holds = getMeleeHolds(look.id, body)!;
  const levels: number[] = [];
  const ringAt = new THREE.Vector3().fromArray(look.sockets.ring.at);
  const v = new THREE.Vector3();
  const w = new THREE.Vector3();
  const q = new THREE.Quaternion();
  const place = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  let measured: Record<string, unknown> = {};

  const pose = (view: StageView, camera: THREE.PerspectiveCamera) => {
    const { mode } = view;
    const inHand = mode === "hand";
    player.visible = held.root.visible = inHand;
    shown.root.visible = !inHand && mode !== "gun";
    wren.visible = mode === "pair" || mode === "gun";
    camera.fov = view.fov;
    const size = renderer.getSize(new THREE.Vector2());
    if (view.zoom) {
      const [x, y, width] = view.zoom;
      camera.setViewOffset(size.x, size.y, x * size.x, y * size.y, width * size.x, width * size.y);
    } else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    input.aimYaw = view.yaw * DEG;
    input.aimPitch = view.pitch * DEG;
    resetStanceArmStretch(skeleton);
    motion.reset();
    motion.update(input, 0);
    player.position.set(view.at[0], 0, view.at[1]);
    player.rotation.set(0, input.aimYaw + CHARACTER_YAW_OFFSET, 0);
    player.updateMatrixWorld(true);
    model.getObjectByName("Head")!.getWorldPosition(v);
    camera.rotation.set(input.aimPitch, input.aimYaw, 0, "YXZ");
    camera.position.set(view.at[0], v.y - EYE_BELOW_HEAD, view.at[1]).addScaledVector(camera.getWorldDirection(w), EYE_FORWARD);
    camera.updateMatrixWorld(true);
    readLights(look.light, view.hits, view.sinceKillMs, levels);
    held.light(levels);
    shown.light(levels);
    held.ring.rotation.y = shown.ring.rotation.y = view.ring * DEG;
    held.fan(view.open);
    shown.fan(view.open);
    updateViewModelScale(view.fov, 1, view.fov, 0);
    updateViewModelDepth(inHand);
    if (!inHand) {
      q.setFromEuler(new THREE.Euler(view.tilt * DEG, view.turn * DEG, 0, "YXZ")).premultiply(camera.quaternion);
      for (const [thing, up] of [[shown.root, mode === "pair" ? 0.062 : 0], [wren, mode === "pair" ? -0.075 : -0.05]] as const) {
        // Its left side to the eye, the tip to the left.
        thing.quaternion.setFromAxisAngle(v.set(0, 1, 0), -Math.PI / 2).premultiply(q);
        thing.position.set(0.035, up, -view.far).applyQuaternion(camera.quaternion).add(camera.position);
      }
      return;
    }
    placeFirstPersonBody(clothes, player, camera, input.aimPitch, 1);
    updateFirstPersonBodyMaterials(clothes, 1, true, 0);
    updateFirstPersonHeadPivot(clothes);
    const hold = holds[view.hold];
    placeAtRest(view.rest ?? look.rest[body][view.hold], camera, place, turn);
    handOnKnife(hold, place, turn, targets.rightWrist, targets.rightQuat);
    // The hand stays, the knife turns about the ring.
    v.copy(ringAt).applyQuaternion(turn).add(place);
    held.root.quaternion.setFromAxisAngle(w.set(1, 0, 0), view.spin * DEG).premultiply(turn);
    held.root.position.copy(ringAt).applyQuaternion(held.root.quaternion).negate().add(v);
    beginStanceFrame(SETTLE_S);
    v.copy(targets.rightWrist);
    applyStanceArmIK(skeleton, "pistol", targets, 1, 0, 0);
    fingers.forEach((bone, i) => bone.quaternion.copy(hold.fingers[i]));
    player.updateMatrixWorld(true);
    held.root.updateMatrixWorld(true);
    const { right } = skeleton;
    if (!right) return;
    const hand = right.hand.getWorldPosition(new THREE.Vector3());
    const arm = new THREE.Line3(right.fore.getWorldPosition(new THREE.Vector3()), hand);
    // How near the middle line of the knife comes to that of the forearm.
    const nearArm = Math.min(...[0, 0.05, 0.1, 0.152].map((z) => {
      const point = held.root.localToWorld(new THREE.Vector3(0, 0, z));
      return arm.closestPointToPoint(point, true, new THREE.Vector3()).distanceTo(point);
    }));
    const elbow = arm.start.clone().negate().add(hand).normalize();
    right.hand.getWorldQuaternion(q);
    const along = (axis: THREE.Vector3) => elbow.dot(axis.clone().applyQuaternion(q));
    const tip = held.sockets.tip.getWorldPosition(new THREE.Vector3()).project(camera);
    measured = {
      body, hold: view.hold, offTargetMm: Math.round(hand.distanceTo(v) * 1e4) / 10,
      // Which way the hand is bent against the forearm.
      bentToPalm: Math.round(-Math.atan2(along(right.palmN), along(right.palmD)) / DEG),
      bentToThumb: Math.round(-Math.atan2(along(right.palmL), along(right.palmD)) / DEG),
      twist: Math.round(right.twist.last / DEG), stretch: ikCorrections.stretchRight, nearArmMm: Math.round(nearArm * 1000), tip: [tip.x, tip.y].map((n) => Math.round(n * 1000) / 1000),
    };
    if (!view.around) return;
    updateViewModelDepth(false);
    const { turn: about, tilt, far } = view.around;
    held.root.localToWorld(v.set(0, -0.012, 0.012));
    camera.position.set(0, 0, far).applyEuler(new THREE.Euler(-tilt * DEG, about * DEG, 0, "YXZ")).add(v);
    camera.lookAt(v);
    camera.updateMatrixWorld(true);
  };
  return { body, root, pose, read: () => measured };
}
