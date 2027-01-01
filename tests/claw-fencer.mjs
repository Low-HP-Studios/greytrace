// Somebody with a karambit on a real body, without a picture: he strikes, plays with it, and gives the hand to a gun.
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES as FILES, loadBody } from "./real-body.mjs";

const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { PunchMotion } = await loadModule("/src/game/anim/punch.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { KnifeCount, KnifeState } = await loadModule("/src/game/melee/knife-state.ts");
const { createKnifeBody, KnifeHand } = await loadModule("/src/game/scene/runtime/knife-hand.ts");
const { createGuardBody, GuardHands } = await loadModule("/src/game/scene/runtime/guard-hands.ts");
const { GripFingers } = await loadModule("/src/game/scene/runtime/grip-fingers.ts");
const { Parkour } = await loadModule("/src/game/scene/runtime/parkour.ts");
const { ViewChange } = await loadModule("/src/game/scene/runtime/view-change.ts");
const { solveArmIK } = await loadModule("/src/game/scene/runtime/arm-ik.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { createStanceSkeleton } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");
const { normalizeBoneName } = await loadModule("/src/game/scene/CharacterModel.ts");
const { getMeleeLook } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");

export { THREE };
export const LOOK = getMeleeLook("fantail");
export const FIGHTERS = { "m-noedge": FILES.male, "f-swat": FILES.female };
/** A gun comes into the hands for so long (ms). */
const DRAWS_MS = 250;
const EYE = 1.6;
const EYE_BELOW_HEAD = 0.085;
const loaded = new Map();

/** `height`: as tall as in the game (1.65 m), for what goes by the skin of his hands; without it he is as he was made. */
export async function createClawFencer(id, own, height = 0) {
  if (!loaded.has(id)) loaded.set(id, loadBody(FIGHTERS[id]));
  const { clone } = await import("three/addons/utils/SkeletonUtils.js");
  const model = clone(await loaded.get(id));
  const root = new THREE.Group();
  root.rotation.y = Math.PI;
  root.add(model);
  root.updateMatrixWorld(true);
  if (height > 0) {
    const box = new THREE.Box3().setFromObject(model, true);
    root.scale.setScalar(height / (box.max.y - box.min.y));
    root.updateMatrixWorld(true);
  }
  const motion = new HumanMotion(new HumanBody(model, null));
  const skeleton = createStanceSkeleton(model);
  const bones = new Map();
  model.traverse((child) => { if (child.isBone) bones.set(normalizeBoneName(child.name), child); });
  const melee = new Melee();
  melee.inEmptyHand = "fantail";
  const trunk = new PunchMotion();
  const hand = new KnifeHand();
  const guard = new GuardHands();
  guard.show = hand.left;
  const state = new KnifeState(() => he.chance);
  const opened = [];
  const knife = {
    look: LOOK, trail: { step() {}, clear() {} },
    model: { root: new THREE.Group(), light() {}, fan: (opening) => { he.opening = opening; } },
  };
  const body = Object.assign(createKnifeBody(), {
    holds: getMeleeHolds("fantail", id), rest: LOOK.rest[id], doing: state.view, strike: melee.view, count: new KnifeCount(), firstPerson: own === 1, own,
  });
  body.eye.set(0, EYE, 0);
  const fists = Object.assign(createGuardBody(), { own });
  fists.eye.copy(body.eye);
  const input = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false,
    crouch: 0, lean: 0, sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: own, pistol: 0, empty: 1,
  };
  const frame = { far: 0, low: 0, inAir: false, empty: true, carried: true, knife: true, dash: 0, sliding: false };
  const parkour = new Parkour();
  const elbows = new ViewChange();
  const fingers = new GripFingers(model, null);
  const sim = new MovementSim(LAB_WORLD);
  sim.reset(0, 0, 0, 0);
  const stands = sim.advance(1000, 0);
  const [gun, feet, hold, down] = [{}, new THREE.Vector3(), new THREE.Vector3(0.14, 1.36, -0.22), new THREE.Vector3(0.3, -1, 0)];
  const turn = new THREE.Quaternion();
  const he = {
    melee, hand, guard, trunk, state, knife, body, input, skeleton, motion, opened, opening: 1, chance: 0.5, has: true, had: true, drawsUntil: 0, /** As on Classic: the arms go over joint by joint. */ clips: false, free: true, meets: "target", waits: undefined, sounds: [], /** Both hands have their fingers as in the game: for what goes by their skin. */ fingers: false,
    aim: new THREE.Vector3(0, EYE - 0.12, -0.95),
    step(now, dt) {
      // (While a gun is drawn the hand is not free, as in the game.)
      if (he.had && !he.has) he.drawsUntil = now + DRAWS_MS;
      he.had = he.has;
      const { shown } = melee;
      shown.aim.copy(he.aim);
      shown.meets = he.meets;
      melee.step({ armed: !he.has, free: he.free && !(now < he.drawsUntil), inAir: !input.grounded }, now, () => {
        if (he.meets !== "none") melee.strike.kind = he.meets;
        return he.meets !== "none";
      }, he.waits);
      state.step({ model: "there", empty: he.has, busy: false, strike: melee.view, stance: body.stance }, now);
      hand.undo();
      guard.undo(!he.clips);
      frame.inAir = !input.grounded;
      frame.empty = he.has;
      const to = he.aim.clone().sub(body.eye);
      frame.far = melee.view.active ? Math.hypot(to.x, to.z) : 0;
      frame.low = melee.view.active ? -to.y : 0;
      trunk.step(melee.view, melee.row, frame, dt);
      input.punch = trunk.idle ? null : trunk.cue;
      motion.update(input, dt);
      root.updateMatrixWorld(true);
      const { head } = motion.body;
      root.position.set(head.x, EYE + EYE_BELOW_HEAD - head.y - (own ? 0 : motion.bow), own ? head.z : 0);
      root.updateMatrixWorld(true);
      Object.assign(body, { row: melee.row, nowMs: now, dt });
      Object.assign(body.stance, {
        inAir: !input.grounded, verticalSpeed: input.verticalSpeed, crouched: input.crouch > 0.5, sliding: input.sliding, sprinting: input.sprint > 0.5 && input.grounded && !input.sliding,
        speed: input.grounded && !input.sliding ? Math.hypot(input.velocityForward, input.velocityRight) : 0, stride: motion.phase,
      });
      body.stance.step(dt);
      Object.assign(fists, { nowMs: now, dt, inAir: !input.grounded, clears: melee.view.active ? hand.crosses : 0 });
      parkour.step(stands, feet, 0, 0, 0, false, dt);
      if (he.has) {
        if (state.view.doing !== "away") hand.pose(knife, body, skeleton);
        guard.place(skeleton, trunk.cue, fists, 1, 0);
        if (state.view.doing !== "away") hand.reach(body, null);
        if (he.clips) guard.keepRight(skeleton);
        skeleton.right.hand.getWorldQuaternion(turn);
      } else {
        hand.leave(skeleton, body);
        solveArmIK(skeleton.right, hold, turn, down, 1);
        if (he.clips) guard.giveToGun(skeleton, dt);
      }
      if (!he.clips) {
        parkour.keepHands(skeleton, he.has ? null : gun, own ? body.eye : null);
        elbows.keepElbows(skeleton, 0, dt, !he.has);
      }
      if (!he.has && state.view.doing !== "away") hand.pose(knife, body, skeleton);
      if (he.fingers && he.has) {
        fingers.setFists(guard.closed[0], 0, dt, melee.view.active ? 0.045 : undefined);
        fingers.loose(0, 0, 1, dt, state.view.doing !== "away" ? hand.fingers : null);
      }
      root.updateMatrixWorld(true);
      hand.draw(knife, body, state.view.doing !== "away");
      he.sounds.push(...hand.out.sounds.map(({ sound }) => sound));
      hand.out.sounds.length = 0;
    },
    /** On the knife, from his eye. */
    on: (at) => new THREE.Vector3(...at).applyQuaternion(knife.model.root.quaternion).add(knife.model.root.position).sub(body.eye),
    tip: () => he.on(LOOK.sockets.tip.at),
    joint: (name, side = "right") => new THREE.Vector3().setFromMatrixPosition(skeleton[side][name].matrixWorld).sub(body.eye),
    /** Any bone, from his eye. */
    bone(name) {
      const of = bones.get(name) ?? null;
      return new THREE.Vector3().setFromMatrixPosition(of.matrixWorld).sub(body.eye);
    },
    /** Between the forearm and the back of the hand (degrees). */
    bend() {
      const [elbow, wrist] = [he.joint("fore"), he.joint("hand")];
      const along = new THREE.Vector3(0, 1, 0).applyQuaternion(skeleton.right.hand.getWorldQuaternion(new THREE.Quaternion()));
      return THREE.MathUtils.radToDeg(along.angleTo(wrist.sub(elbow)));
    },
    /** Until it is drawn and rests. */
    draw(rate, from = 1000) {
      let now = from;
      for (; now < from + 1200; now += 1000 / rate) he.step(now, 1 / rate);
      return now;
    },
    /** Presses, and goes on for so many ms: `each(ms since the press)` after every frame. */
    strike(weight, now, rate, ms, each = () => {}) {
      melee.press(now, weight);
      const from = now;
      for (; now < from + ms - 1e-6; now += 1000 / rate) {
        he.step(now, 1 / rate);
        each(now - from);
      }
      return now;
    },
  };
  return he;
}
/** The blows of the claw with what brings them about. */
export const BLOWS = [
  ["slash", "light", 0], ["back", "light", 1], ["stab", "light", 2], ["hook", "heavy", 0], ["flying", "light", 0, true], ["talon", "heavy", 0, true],
];
