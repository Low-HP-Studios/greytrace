import * as THREE from "three";
import type { HandGrip } from "../../weapons/grips";
import { FAN_OPEN, type MeleeLook, type MeleeRest, readFan } from "../../weapons/melee-looks";
import { type LightUniforms, lightUp, newUniforms } from "./gun-look";
import { makeViewModel, ownMaterials } from "./view-model";

/** A knife made ready for the hand: its own copy of the model, and what the game moves or lights on it. */
export type MeleeModel = {
  root: THREE.Object3D;
  /** The shackle: turn it about its own Y. Where the ring is one piece with the grip this turns nothing in the picture. */
  ring: THREE.Object3D;
  sockets: Record<keyof MeleeLook["sockets"], THREE.Object3D>;
  /** How bright each bar and, last, the slot is: what `readLights` gives. */
  light(levels: readonly number[]): void;
  /** How far its boards are open (`FAN_OPEN`), with the light between them; nothing on a knife without. A new one stands open as at rest. */
  fan(opening: number): void;
};

/**
 * `source`: the loaded model, which stays as it is. `held`: before the player's own eyes, with the view model's scale and
 * depth, like a held gun. Each bar has numbers of its own, but all are drawn with the shader of the Strake guns' line.
 * Null: a part is missing.
 */
export function createMeleeModel(look: MeleeLook, source: THREE.Object3D, held: boolean): MeleeModel | null {
  const root = source.clone(true);
  const ring = root.getObjectByName(look.ring.node);
  const sockets = Object.entries(look.sockets).map(([name, { node }]) => [name, root.getObjectByName(node)] as const);
  const bars = [...look.light.bars, look.light.slot].map((name) => root.getObjectByName(name));
  const boards = (look.fan?.boards ?? []).map(({ node }) => root.getObjectByName(node));
  if (!ring || [...sockets.map(([, node]) => node), ...bars, ...boards].some((node) => !node)) return null;
  if (held) makeViewModel(root);
  else ownMaterials(root);
  const uniforms = bars.map((bar): LightUniforms => {
    // The bars came with one material between them.
    ownMaterials(bar!);
    const own = newUniforms({ from: 0, to: 1, round: false, gap: 0, steps: 0, stepPerShot: false, level: 1 });
    lightUp(bar!, own, held);
    return own;
  });
  // The slot is as bright as the hits or the open boards have it, whichever is more.
  const slot = uniforms[uniforms.length - 1].uLevel;
  let counted = 0;
  let shines = 0;
  const light = (levels: readonly number[]) => {
    for (let i = 0; i < uniforms.length; i += 1) uniforms[i].uLevel.value = levels[i];
    counted = slot.value;
    slot.value = Math.max(counted, shines);
  };
  const turns: number[] = [];
  const fan = (opening: number) => {
    if (!look.fan) return;
    shines = readFan(look.fan, opening, turns);
    for (let i = 0; i < boards.length; i += 1) boards[i]!.rotation.x = turns[i];
    slot.value = Math.max(counted, shines);
  };
  light([...look.light.bars.map(() => look.light.rest), 0]);
  fan(FAN_OPEN.rest);
  return { root, ring: look.ring.turns > 0 ? ring : new THREE.Object3D(), sockets: Object.fromEntries(sockets) as MeleeModel["sockets"], light, fan };
}

const _x = new THREE.Vector3();
const _y = new THREE.Vector3();
const _z = new THREE.Vector3();
const _basis = new THREE.Matrix4();

/** The place of a knife at rest before a camera, in the world. */
export function placeAtRest({ at, blade, spine }: MeleeRest, camera: THREE.Object3D, position: THREE.Vector3, turn: THREE.Quaternion): void {
  _z.fromArray(blade).normalize();
  _y.fromArray(spine);
  _y.addScaledVector(_z, -_y.dot(_z)).normalize();
  _x.crossVectors(_y, _z);
  turn.setFromRotationMatrix(_basis.makeBasis(_x, _y, _z)).premultiply(camera.quaternion);
  position.fromArray(at).applyQuaternion(camera.quaternion).add(camera.position);
}

/** Where the hand bone has to be, in the world, for a knife in this place: the target of the arm. */
export function handOnKnife(hold: HandGrip, position: THREE.Vector3, turn: THREE.Quaternion, wrist: THREE.Vector3, hand: THREE.Quaternion): void {
  wrist.copy(hold.wrist).applyQuaternion(turn).add(position);
  hand.copy(turn).multiply(hold.turn);
}
