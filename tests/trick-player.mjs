// The tricks of a karambit without a body or a picture: a hand, a knife and a key that is pressed.
import { readFileSync } from "node:fs";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { KnifeState, nextLook } = await loadModule("/src/game/melee/knife-state.ts");
const { KnifeStance } = await loadModule("/src/game/melee/knife-stance.ts");
const { TrickShow } = await loadModule("/src/game/scene/runtime/trick-show.ts");
const { createKnifePose, turnTo } = await loadModule("/src/game/scene/runtime/knife-pose.ts");
const { restLeft } = await loadModule("/src/game/scene/runtime/knife-left.ts");
const { handOnKnife } = await loadModule("/src/game/scene/runtime/melee-model.ts");
const { getMeleeLook, readLights } = await loadModule("/src/game/weapons/melee-looks/index.ts");
const { getMeleeHolds } = await loadModule("/src/game/weapons/melee-looks/holds.ts");

export { THREE };
export const TRICK_LOOK = getMeleeLook("fantail");
export const TRICK_BODIES = ["m-noedge", "f-swat"];

/** `random` counts up in even steps, unless one is given. */
export function createTrickPlayer({ id = "m-noedge", random = evenly() } = {}) {
  const state = new KnifeState(random);
  const show = new TrickShow();
  const out = createKnifePose();
  const holds = getMeleeHolds("fantail", id);
  const rest = TRICK_LOOK.rest[id];
  const situation = { model: "there", empty: true, busy: false, strike: { active: false, item: "fists", serial: 0 } };
  const frame = {
    look: TRICK_LOOK, rest, holds, own: 1, speed: 0, dt: 0, aim: new THREE.Vector3(), meets: "none", shoulder: new THREE.Vector3(), arm: 0.5,
    down: new THREE.Vector3(0, -1, 0), stance: new KnifeStance(), moving: { at: new THREE.Vector3(), roll: 0, tip: 0, goes: "stand" },
  };
  situation.stance = frame.stance;
  const he = {
    state, show, out, holds, rest, situation, frame,
    knife: { at: new THREE.Vector3(), turn: new THREE.Quaternion() },
    hand: { at: new THREE.Vector3(), turn: new THREE.Quaternion() },
    press: () => state.ask(),
    /** The next one is this trick. */
    trick: (trick) => { nextLook.trick = trick; state.ask(); },
    step(now, dt) {
      state.step(situation, now);
      frame.dt = dt;
      Object.assign(out, { hold: "reverse", toHold: "reverse", toShare: 0, hand: 1, shown: true, free: false, bends: false, spins: 0, arm: 0, elbowShare: 0, flat: 0, grown: 0, claps: false, softened: false });
      out.sounds.length = 0;
      restLeft(out.left);
      readLights(TRICK_LOOK.light, 0, null, out.lights);
      out.at.fromArray(rest.reverse.at);
      turnTo(rest.reverse.blade, rest.reverse.spine, out.turn);
      const { doing } = state.view;
      if (doing !== "away" && doing !== "striking") show.pose(state.view, frame, out);
      he.knife.at.copy(out.at);
      he.knife.turn.copy(out.turn);
      if (out.free) {
        he.hand.at.copy(out.wrist);
        he.hand.turn.copy(out.palm);
      } else handOnKnife(holds.reverse, out.at, out.turn, he.hand.at, he.hand.turn);
    },
    /** A place on the knife, in the frame of his aim. */
    on: (at) => new THREE.Vector3(...at).applyQuaternion(he.knife.turn).add(he.knife.at),
    inHand: (at) => new THREE.Vector3(...at).applyQuaternion(he.hand.turn).add(he.hand.at),
  };
  return he;
}

function evenly() {
  let n = 0;
  return () => (n = (n + 0.618034) % 1);
}

/** Places all over the knife, in its own frame, with its boards as wide open as they go: every so many of its real points. */
export async function readKnifePoints(every = 23) {
  const glb = readFileSync(new URL(`../public${TRICK_LOOK.model}`, import.meta.url));
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString("utf8", 20, 20 + length));
  const bytes = glb.subarray(28 + length);
  const boards = new Map(TRICK_LOOK.fan.boards.map(({ node, wide }) => [node, wide]));
  const points = [];
  const visit = (index, above) => {
    const { name, translation = [0, 0, 0], children = [], mesh } = json.nodes[index];
    const own = new THREE.Matrix4().makeRotationX(-(boards.get(name) ?? 0) * Math.PI / 180).setPosition(...translation).premultiply(above);
    for (const { attributes } of mesh === undefined ? [] : json.meshes[mesh].primitives) {
      const { bufferView, byteOffset = 0, count } = json.accessors[attributes.POSITION];
      const { byteOffset: from = 0, byteStride = 12 } = json.bufferViews[bufferView];
      for (let i = 0; i < count; i += every) {
        const at = from + byteOffset + i * byteStride;
        points.push(new THREE.Vector3(bytes.readFloatLE(at), bytes.readFloatLE(at + 4), bytes.readFloatLE(at + 8)).applyMatrix4(own).toArray());
      }
    }
    for (const child of children) visit(child, own);
  };
  for (const root of json.scenes[0].nodes) visit(root, new THREE.Matrix4());
  return points;
}
