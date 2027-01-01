// How often a click lands: the game's own movement, rules and hit test on a real body, and a made-up player who aims
// a little late and not quite right. `node scripts/melee/how-often.mjs [tries] [frames a second] [before|knife]`; `before` plays
// the fists of 30 December 2026, `knife` has the Fantail in the empty hand. Every row starts from the same random numbers, so two runs can be compared.
import * as THREE from "three";
import { closeLoader, loadModule } from "../load-module.mjs";
import { BODIES, loadBody } from "../../tests/real-body.mjs";

const { HitboxRig } = await loadModule("/src/game/hitboxes.ts");
const { normalizeBoneName } = await loadModule("/src/game/scene/CharacterModel.ts");
const { Punches } = await loadModule("/src/game/scene/runtime/punches.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");

const TRIES = Number(process.argv[2]) || 400;
const RATE = Number(process.argv[3]) || 60;
const IS_BEFORE = process.argv[4] === "before";
const HAS_KNIFE = process.argv[4] === "knife";
const DEG = Math.PI / 180;
const HEIGHT = 1.55;
/** His eye over his feet, and what he looks at (metres), as measured in the game. */
const EYE = 1.38;
const CHEST = 1.12;
/** The front of the chest is this far ahead of the middle of the body. */
const FRONT = 0.07;
const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });
const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };

const model = await loadBody(BODIES.male);
const root = new THREE.Group();
root.add(model);
root.updateMatrixWorld(true);
const box = new THREE.Box3().setFromObject(model);
model.scale.setScalar(HEIGHT / (box.max.y - box.min.y));
root.updateMatrixWorld(true);
model.position.y = -new THREE.Box3().setFromObject(model).min.y;
model.traverse((bone) => {
  const side = /^(Left|Right)Arm$/.exec(normalizeBoneName(bone.name))?.[1];
  if (!bone.isBone || !side) return;
  const turn = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), (side === "Left" ? -1 : 1) * 40 * DEG);
  const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
  bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
});
root.updateMatrixWorld(true);
const handle = {
  targetId: "t", root, hitboxes: HitboxRig.fromObject(root), shootableMeshes: [], path: null, moved: new THREE.Vector3(),
};
const quiet = new Proxy({}, { get: () => () => {} });
const target = { id: "t", disabled: false };

let seed = 1;
const chance = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
const gauss = () => Math.sqrt(-2 * Math.log(1 - chance())) * Math.cos(2 * Math.PI * chance());

/** One run at somebody and one click, `clickAt` metres before the front of his chest. True: it landed on him. */
function once({ sprint, armed, botSpeed, jump, hand, lag = 0.15 }, clickAt) {
  const err = 2.5;
  const dt = 1 / RATE;
  const driver = new MovementDriver(createMoveWorld({ walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], bounds: wide }));
  // A dummy is in his way, a bot of the range is not.
  if (!botSpeed) driver.sim.world.circles = [{ x: 0, z: 0, radius: 0.35 }];
  driver.sim.settings.freeHands = !armed;
  const punches = new Punches({
    bullets: { handleOf: () => handle }, getTargets: () => [target], castWorld: () => null, getHandle: () => undefined,
    game: { getAudio: () => quiet, getStore: () => ({ hit: () => null }) },
  });
  if (HAS_KNIFE) punches.melee.inEmptyHand = "fantail";
  const bot = { x: 0, z: 0, dir: botSpeed ? (chance() < 0.5 ? 1 : -1) : 0, turn: 0.3 + chance() * 0.6, v: 0 };
  root.position.set(0, 0, 0);
  root.updateMatrixWorld(true);
  let now = 10_000;
  const from = { x: (chance() - 0.5) * 2, z: 9 };
  driver.place(from.x, 0, from.z, 0, false);
  driver.advance(now, 0);
  const seen = [];
  let [nx, ny] = [gauss() * err, gauss() * err];
  const wanted = Math.max(0.3, clickAt + gauss() * 0.4);
  driver.key("KeyW", true, KEYS, {}, now, now);
  if (sprint) driver.key("ShiftLeft", true, KEYS, {}, now, now);
  const look = { eye: new THREE.Vector3(), from: new THREE.Vector3(), way: new THREE.Vector3(), firstPerson: true };
  let clicked = null;
  let jumped = false;
  for (let t = 0; t < 4; t += dt) {
    now += dt * 1000;
    bot.turn -= dt;
    if (bot.turn < 0) {
      bot.dir = -bot.dir;
      bot.turn = 0.3 + chance() * 0.6;
    }
    seen.push(bot.x);
    const at = seen[Math.max(0, seen.length - 1 - Math.round(lag / dt))];
    nx += -nx * 3 * dt + gauss() * err * Math.sqrt(6 * dt);
    ny += -ny * 3 * dt + gauss() * err * Math.sqrt(6 * dt);
    const { view } = driver;
    const [dx, dz] = [at - view.x, bot.z - view.z];
    const yaw = Math.atan2(-dx, -dz) + nx * DEG;
    const pitch = jump ? ny * DEG : Math.atan2(CHEST - EYE - view.y, Math.max(0.5, Math.hypot(dx, dz))) + ny * DEG;
    driver.advance(now, yaw);
    const wantedV = bot.dir * botSpeed;
    bot.v += Math.max(-40 * dt, Math.min(40 * dt, wantedV - bot.v));
    handle.moved.set(bot.v * dt, 0, 0);
    bot.x += bot.v * dt;
    const away = Math.hypot(driver.view.x - bot.x, driver.view.z - bot.z) - FRONT;
    if (jump && !jumped && away <= wanted + jump) {
      jumped = true;
      driver.key("Space", true, KEYS, {}, now, now);
    }
    look.eye.set(driver.view.x, driver.view.y + EYE, driver.view.z);
    look.from.copy(look.eye);
    look.way.set(-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch));
    if (clicked === null && away <= wanted) {
      clicked = now;
      punches.press(now, hand);
    }
    const inAir = !driver.view.grounded && driver.footing.away;
    punches.step({ armed, free: true, inAir, body: driver.sim }, look, now);
    root.position.add(handle.moved);
    root.updateMatrixWorld(true);
    if (clicked === null) continue;
    if (punches.melee.landed) return punches.view.strike.kind === "target";
    if (now - clicked > 900) return false;
  }
  return false;
}

const AT = [1, 1.5, 2, 2.5, 3, 3.5, 4];
const SCENES = [
  ["standing dummy, sprint", { sprint: true, botSpeed: 0 }],
  ["bot strafes 4.5, sprint", { sprint: true, botSpeed: 4.5 }],
  ["bot strafes 4.5, sprint with a gun", { sprint: true, armed: true, botSpeed: 4.5 }],
  ["bot strafes 4.5, jog", { sprint: false, botSpeed: 4.5 }],
  ["bot strafes 4.5, sprint, he aims 0.08 s late and not 0.15", { sprint: true, botSpeed: 4.5, lag: 0.08 }],
  ["bot strafes 4.5, jog, 0.08 s late", { sprint: false, botSpeed: 4.5, lag: 0.08 }],
  ["standing dummy, sprint, a jump 1.6 m before the click, view level", { sprint: true, botSpeed: 0, jump: 1.6 }],
  ["standing dummy, sprint, a jump 3.5 m before the click, view level", { sprint: true, botSpeed: 0, jump: 3.5 }],
];
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
if (IS_BEFORE) {
  Object.assign(MELEE, { forgives: 0.04, below: 0, waitMs: 0, stepIn: 0, heavyStepIn: 0 });
  Object.assign(MELEE.punch, { landMs: 120, openMs: 30, nextMs: 550 });
  Object.assign(MELEE.flying, { landMs: 170, openMs: 60, nextMs: 750 });
}
for (const [name, scene] of SCENES) {
  console.log(`\n${name}\nclick at (m)  ${AT.map((far) => String(far).padStart(6)).join("")}`);
  for (const hand of IS_BEFORE || scene.armed ? ["light"] : ["light", "heavy"]) {
    const row = AT.map((far) => {
      seed = 77;
      let hits = 0;
      for (let i = 0; i < TRIES; i += 1) if (once({ armed: false, hand, ...scene }, far)) hits += 1;
      return `${Math.round((100 * hits) / TRIES)}%`.padStart(6);
    });
    console.log(hand.padEnd(14) + row.join(""));
  }
}
await closeLoader();
