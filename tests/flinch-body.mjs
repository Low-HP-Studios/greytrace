import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { loadBody } from "./real-body.mjs";

const { TargetFlinch, FlinchBones, flinchTarget } = await loadModule("/src/game/scene/runtime/target-flinch.ts");
const { BotMotion, DummyMotion } = await loadModule("/src/game/scene/runtime/target-motion.ts");
const { TargetFall } = await loadModule("/src/game/scene/runtime/target-fall.ts");
const { attachTargetAnimLod, createTargetAnimLod } = await loadModule("/src/game/scene/runtime/target-anim-lod.ts");
const { resolveTargetVisualHandle } = await loadModule("/src/game/target-logic.ts");
const { createWeaponHandAttach } = await loadModule("/src/game/scene/runtime/weapon-visuals.ts");
const { getCharacterById } = await loadModule("/src/game/characters.ts");
const { getBodyGrips } = await loadModule("/src/game/weapons/grips/index.ts");
const { holdGameTime } = await loadModule("/src/game/game-clock.ts");

const EMPTY = new THREE.AnimationClip("none", 1, []);
const HEIGHT = 1.65;

/** A dummy or a bot as the game builds it, without React: `frame(ms)` is one drawn frame. */
export async function standTarget(kind, { file, id }, { yaw = 0, clips = false, crouch = false, vx = 0 } = {}) {
  const model = await loadBody(file);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  model.scale.setScalar(HEIGHT / size.y);
  model.rotation.y = Math.PI;
  const root = new THREE.Group();
  root.add(model);
  root.rotation.y = yaw;
  root.position.set(3, 0, -7);
  const bones = {};
  model.traverse((node) => { if (node.isBone) bones[node.name] = node; });
  const handle = resolveTargetVisualHandle("made", root, model);
  const lod = createTargetAnimLod();
  attachTargetAnimLod(lod, model);
  const flinch = new TargetFlinch();
  handle.flinch = flinch;
  handle.fall = new TargetFall(model, lod);
  const sim = { x: root.position.x, z: root.position.z, yaw, speed: Math.abs(vx), crouch, faceMove: false };
  const mixer = new THREE.AnimationMixer(model);
  const laid = clips ? new FlinchBones(model, flinch) : null;
  const motion = clips ? null : kind === "bot"
    ? new BotMotion(model, createWeaponHandAttach(getCharacterById(id).weaponAttach), EMPTY, getBodyGrips(id).guns.forge, lod, flinch)
    : new DummyMotion(model, EMPTY, 0.2, lod, flinch);
  if (kind === "bot") motion?.start(sim);
  const target = {
    root, model, bones, handle, flinch, fall: handle.fall, lod, motion, mixer, now: 50_000,
    frame(ms) {
      target.now += ms;
      holdGameTime(target.now);
      if (target.fall.down) target.fall.step(ms / 1000);
      else if (clips) laid.step(mixer, ms / 1000, target.now);
      else if (kind === "bot") {
        sim.x += (vx * ms) / 1000;
        root.position.x = sim.x;
        motion.step(sim, ms / 1000);
      } else motion.step(ms / 1000);
      root.updateMatrixWorld();
      holdGameTime(null);
    },
    /** A fist at this place of the body (metres: to its left, up), coming from the front unless `way` says so. */
    strike(zone, left, up, { hand = "left", power = 1, way = [0, 0, -1] } = {}) {
      const turn = (v) => v.applyAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
      // The body looks along -z of its group, so its left is -x.
      const point = turn(new THREE.Vector3(-left, up, -0.12)).add(root.position);
      flinchTarget(handle, { zone, point }, turn(new THREE.Vector3(way[0], way[1], -way[2])), hand, power, target.now);
    },
    /** Of a bone, seen from the body: to its left, up, ahead. */
    at(name) {
      const place = bones[name].getWorldPosition(new THREE.Vector3()).sub(root.position)
        .applyAxisAngle(new THREE.Vector3(0, 1, 0), -yaw);
      return [-place.x, place.y, -place.z];
    },
    pose: () => Object.values(bones).flatMap(({ quaternion, position }) => [...quaternion.toArray(), ...position.toArray()]),
  };
  target.frame(16);
  target.frame(16);
  return target;
}
export { flinchTarget };
