// A player who presses random keys on the movement map, for `movement-stick.test.mjs`.
// `node tests/movement-keys-run.mjs` prints the numbers of tests/settled/movement-keys.json. They are
// those of the movement before it knew a stick: make new ones only when a number of MOVE was changed on purpose.
import { closeLoader, loadModule } from "../scripts/load-module.mjs";

export const RUNS = 50;
export const FRAMES = 2000;
const RATES = [30, 60, 75, 144, 240];
const KEYS = ["forward", "back", "left", "right", "sprint", "crouch", "jump"];

const { createRandom } = await loadModule("/src/sim/random.ts");
const { LAB_WORLD } = await loadModule("/src/sim/movement/lab.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");

const bytes = new Float64Array(1);
const words = new Uint32Array(bytes.buffer);
function mix(hash, value) {
  bytes[0] = value + 0;
  let next = Math.imul(hash ^ words[0], 0x01000193);
  next = Math.imul(next ^ words[1], 0x01000193);
  return next ^ (next >>> 15);
}

/** One run: every number of every frame as one hash, and what he did on the way. */
export function playKeys(run, { onFrame } = {}) {
  const random = createRandom(9100 + run);
  const sim = new MovementSim(LAB_WORLD);
  const fps = RATES[run % RATES.length];
  const place = () => {
    const box = LAB_WORLD.boxes[Math.floor(random() * LAB_WORLD.boxes.length)];
    sim.reset((box.minX + box.maxX) / 2 + (random() - 0.5) * 8, 0, box.maxZ + 0.5 + random() * 6, 0);
  };
  place();
  let now = 50000;
  let yaw = 0;
  let hash = 0x811c9dc5;
  const seen = {};
  sim.advance(now, yaw);
  for (let frame = 0; frame < FRAMES; frame += 1) {
    const before = now;
    now += (1000 / fps) * (0.7 + 0.6 * random());
    if (random() < 0.004) place();
    if (random() < 0.002) sim.releaseButtons();
    for (const key of KEYS) {
      // Forward most of the time, or he only trembles.
      const held = sim.isHeld(key);
      const chance = (key === "forward" ? (held ? 0.4 : 4) : key === "back" ? (held ? 6 : 0.2) : held ? 3 : 1.4) / fps;
      if (random() < chance) sim.button(key, !held, before + random() * (now - before), now, random() < 0.9);
    }
    const { settings } = sim;
    if (random() < 0.01) settings.aim = !settings.aim;
    if (random() < 0.01) settings.walk = random() < 0.2;
    if (random() < 0.01) settings.peek = random() < 0.2;
    if (random() < 0.01) settings.freeHands = random() < 0.4;
    if (random() < 0.003) settings.crouchToggle = !settings.crouchToggle;
    settings.fire = random() < 0.05;
    yaw += (random() - 0.5) * 0.2;
    onFrame?.(sim, now, random);
    const view = sim.advance(now, yaw);
    for (const value of [view.x, view.y, view.z, view.vx, view.vy, view.vz, view.runUp, view.eyeSoft, view.airS]) hash = mix(hash, value);
    seen[view.mode] = (seen[view.mode] ?? 0) + 1;
  }
  return { hash: hash >>> 0, seen, x: sim.view.x, z: sim.view.z };
}

if (process.argv[1]?.endsWith("movement-keys-run.mjs")) {
  const hashes = [];
  const seen = {};
  for (let run = 0; run < RUNS; run += 1) {
    const result = playKeys(run);
    hashes.push(result.hash);
    for (const mode in result.seen) seen[mode] = (seen[mode] ?? 0) + result.seen[mode];
  }
  console.error(seen);
  console.log(JSON.stringify(hashes));
  await closeLoader();
}
