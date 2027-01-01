// Thousands of runs that ask one question each. Used by `pnpm lab --all` and
// by movement-lab-sweeps.test.mjs. Each one says pass and what it counted.
import { loadModule } from "../scripts/load-module.mjs";

const { createRandom } = await loadModule("/src/sim/random.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { LAB_WORLD, rhythm } = await loadModule("/src/sim/movement/lab.ts");
const { findEvent, highest, last, meanSpeed, play } = await loadModule("/src/sim/movement/lab-run.ts");

const RUN = { w: true, shift: true };
const FLOOR = { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity, y: 0 };
export const worldOf = (boxes = [], more = {}) => ({
  boxes, ramps: [], floors: [FLOOR], pads: [], circles: [], bounds: null, lowest: 0, ...more,
});
export const box = (minX, maxX, minZ, maxZ, maxY, minY = 0) => ({ minX, maxX, minZ, maxZ, minY, maxY });
export const at = (x, z, y = 0, more = {}) => ({ x, y, z, yaw: 0, ...more });
const tan = (degrees) => Math.tan((degrees * Math.PI) / 180);
const cos = (degrees) => Math.cos((degrees * Math.PI) / 180);

const OBSTACLES = [
  [0.3, 0.45], [0.5, 0.45], [0.8, 0.45], [1.1, 0.45], [1.3, 0.45], [1.8, 0.45], [2.2, 0.45],
  [0.5, 3], [1, 3], [1.6, 3], [2, 3], [2.2, 3],
];

/** Does a run ever end dead at something it should get over? */
function deadStops(tries, options) {
  const random = createRandom(7);
  const lines = [];
  let faults = 0;
  let slow = 0;
  let low = 0;
  for (const way of ["sprint", "jog", "slide", "slide, crouch held", "slide, crouch let go at the face"]) {
    for (const [height, depth] of OBSTACLES) {
      const world = worldOf([box(-14, 14, -depth, 0, height)]);
      const slides = way.startsWith("slide");
      let runs = 0;
      let stops = 0;
      let never = 0;
      for (let i = 0; i < tries; i += 1) {
        const yaw = random() * 70 - 35;
        const from = 14 + random() * 2;
        const early = random() * (way === "jog" ? 3 : slides ? 5.5 : 5);
        const lead = 1.2 + random() * 2.3;
        const run = play(world, {
          start: at(from * tan(yaw), from), maxS: 5.5,
          drive: (state, t, memory) => {
            const left = (state.z - MOVE.radius) / cos(yaw);
            if (left <= early) memory.jumped ??= t;
            if (state.z < MOVE.radius + 0.4) memory.near ??= t;
            const { jumped, near } = memory;
            const held = way.endsWith("held") ? t < jumped + 1.2
              : way.endsWith("face") ? near === undefined : t < jumped + 0.02;
            return {
              w: true, shift: way !== "jog", yaw,
              crouch: slides && left <= early + lead && (jumped === undefined || held),
              jump: jumped !== undefined && t < jumped + 0.06,
            };
          },
        }, options);
        if (slides && !findEvent(run, "jumped")?.flag) continue;
        runs += 1;
        // Toes that catch the edge get their speed back within two ticks: that is no stop.
        let slowTicks = 0;
        for (const row of run.rows) if (row.z <= 1.2 && row.z >= -depth - 0.4 && row.v < 1) slowTicks += 1;
        const stopped = slowTicks > 2;
        const over = last(run.rows).z <= -depth;
        if (!over) never += 1;
        if (stopped) stops += 1;
        if (height <= 1.1) {
          low += 1;
          if (stopped) slow += 1;
          // Pressed in the last 20 cm he has to go up first.
          if (stopped && early > 0.2) faults += 1;
        }
        // Crouch held says "do not climb": only what is up to 2.0 m must work with it.
        if (!over && (height <= 2 || !way.endsWith("held"))) faults += 1;
      }
      lines.push(`${way}, ${height} m, ${depth === 3 ? "box" : "thin"}: ${stops} stops and ${never} not over in ${runs} runs`);
    }
  }
  lines.push(`up to 1.1 m: ${slow} of ${low} runs under 1 m/s at the face; ${faults} real faults`);
  return { pass: faults === 0, lines };
}

const HIGH_WALL = worldOf([box(-60, 60, -1, 0, 6)]);

function bounce({ from = 2.2, late = 0, crouch = "no", w = true, slide = false, yaw = 0 }, options) {
  return play(HIGH_WALL, {
    start: at(14 * tan(yaw), 14), maxS: 4,
    drive: (state, t, memory) => {
      const left = (state.z - MOVE.radius) / cos(yaw);
      if (left < from) memory.air ??= t;
      if (state.mode === "wall") memory.touch ??= t;
      if (memory.touch !== undefined && t >= memory.touch + late - 1e-6) memory.kick ??= t;
      const { air, kick } = memory;
      const flies = air !== undefined;
      const kicked = kick !== undefined;
      return {
        w: w || !flies, shift: !kicked, yaw,
        crouch: (slide && !flies && left < from + 2) ||
          (crouch === "held" && flies && t > air + 0.1 && (!kicked || t < kick + 0.1)) ||
          (crouch === "with the kick" && kicked && t < kick + 0.1),
        jump: (flies && t < air + 0.05) || (kicked && t < kick + 0.05),
      };
    },
  }, options);
}
function kickOf(run) {
  const kicked = findEvent(run, "kicked");
  if (!kicked) return null;
  const landed = findEvent(run, "landed", ({ t }) => t > kicked.t);
  return { kicked, top: highest(run.rows.filter(({ t }) => t >= kicked.t && (!landed || t <= landed.t))) };
}

/** Does waiting on the wall ever lift the player higher? */
function lateBounces(tries, options) {
  const lines = [];
  let bad = 0;
  for (const plan of [{}, { w: false }, { crouch: "held" }, { crouch: "with the kick" }, { slide: true }, { slide: true, crouch: "held" }]) {
    let least = Infinity;
    let gain = 0;
    const tops = [];
    for (let late = 0; late < 0.46; late += 0.05) {
      const result = kickOf(bounce({ ...plan, late }, options));
      tops.push(result ? result.top.toFixed(2) : "-");
      // Up there by climbing, not by the kick: a climb is as high without one.
      if (!result || result.top <= result.kicked.y + 0.02) continue;
      gain = Math.max(gain, result.top - least);
      least = Math.min(least, result.top);
    }
    if (gain > 0.01 || tops[0] === "-") bad += 1;
    lines.push(`${JSON.stringify(plan)}: feet to ${tops.join(" ")}`);
  }
  const random = createRandom(11);
  let kicks = 0;
  let higher = 0;
  for (let i = 0; i < tries; i += 1) {
    const run = bounce({
      from: random() * 4, late: random() * 0.5, crouch: ["no", "held", "with the kick"][i % 3],
      w: random() > 0.3, slide: random() > 0.6, yaw: random() * 50,
    }, options);
    const result = kickOf(run);
    if (!result) continue;
    kicks += 1;
    const lift = result.kicked.crouched ? MOVE.liftCrouch : MOVE.liftPlain;
    if (result.top > Math.max(result.kicked.y, findEvent(run, "wallTouched").y + lift) + 0.02) higher += 1;
  }
  lines.push(`${higher} of ${kicks} random bounces went higher than a perfect one from the same touch`);
  return { pass: bad === 0 && higher === 0 && kicks > tries / 4, lines };
}

/** Random play at the gate (P2 to P4) without crouch: nobody may get up. */
function gateWithoutCrouch(tries, options) {
  const random = createRandom(23);
  let up = 0;
  let top = 0;
  for (let i = 0; i < tries; i += 1) {
    const wait = random() * 0.3;
    const yaws = [20 + random() * 60, -(30 + random() * 90), 20 + random() * 100];
    const lates = [random() * 0.5, random() * 0.5];
    const turnZ = 24 + random() * 5.5;
    const slide = random() > 0.7;
    const run = play(LAB_WORLD, {
      start: at(34 + random() * 2, 38), maxS: 4,
      drive: (state, t, memory) => {
        const keys = { ...RUN, yaw: 0 };
        if (state.z < turnZ) memory.turn ??= t;
        if (memory.turn === undefined) {
          keys.crouch = slide && state.z < turnZ + 2;
          return keys;
        }
        const kicks = memory.kicks ?? 0;
        keys.yaw = yaws[Math.min(kicks, 2)];
        const jumpAt = memory.turn + wait;
        keys.jump = t > jumpAt && t < jumpAt + 0.05;
        if (state.mode === "wall") {
          memory.touch ??= t;
          if (t > memory.touch + lates[Math.min(kicks, 1)]) memory.kick ??= t;
        }
        if (memory.kick !== undefined) {
          keys.jump = t < memory.kick + 0.05;
          if (t > memory.kick + 0.08) {
            memory.kick = memory.touch = undefined;
            memory.kicks = kicks + 1;
          }
        }
        return keys;
      },
    }, options);
    if (run.rows.some(({ mode, y }) => mode === "ground" && y > 3.8)) up += 1;
    top = Math.max(top, highest(run.rows));
  }
  return { pass: up === 0, lines: [`${up} of ${tries} random tries got up, highest feet ${top.toFixed(2)} m`] };
}

/** Sliding again and again: every how many seconds is it faster than running? */
function rhythms(_, options) {
  const lines = [];
  let bad = 0;
  for (const every of [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4, 1.5, 1.6, 1.7, 1.8, 1.9, 2, 2.2]) {
    const text = [true, false].map((jump) => {
      const run = play(worldOf(), { start: at(0, 62), maxS: 31.2, drive: rhythm(every, jump) }, options);
      const average = meanSpeed(run, 1.2);
      if (!jump && every <= 1 && average > 0.95 * MOVE.sprint) bad += 1;
      if (every <= 1.4 ? average >= MOVE.sprint : average > 10.1 || (jump && average <= MOVE.sprint)) bad += 1;
      const pushes = run.events.filter(({ type, pushed, goesOn }) => type === "slideStarted" && pushed && !goesOn).length;
      return `${jump ? "with" : "without"} a jump ${average.toFixed(2)} m/s, ${pushes} pushes`;
    });
    lines.push(`every ${every.toFixed(1)} s: ${text.join("; ")}`);
  }
  return { pass: bad === 0, lines };
}

/** Jumping off the edges of a block at every place: nobody is thrown or stuck. */
function hopOffs(tries, options) {
  const world = worldOf([box(-1.5, 1.5, 45, 48, 1)]);
  const lines = [];
  let bad = 0;
  for (const [name, keys, speed] of [["walk", { w: true, walk: true }, 1], ["jog", { w: true }, 5.6], ["sprint", RUN, 8.6]]) {
    let worst = 0;
    let stuck = 0;
    for (let i = 0; i <= tries; i += 1) {
      const jumpZ = 47 - (i / tries) * 2.2;
      const run = play(world, {
        start: at(0, 47.8, 1, { vz: -speed, run: name === "sprint" ? 1 : 0 }), maxS: name === "walk" ? 5 : 2,
        drive: (state, t, memory) => {
          if (state.z <= jumpZ) memory.jumped ??= t;
          return { ...keys, jump: memory.jumped !== undefined && t < memory.jumped + 0.05 };
        },
      }, options);
      for (let row = 1; row < run.rows.length; row += 1) {
        const a = run.rows[row - 1];
        const b = run.rows[row];
        worst = Math.max(worst, Math.hypot(b.x - a.x, b.z - a.z) - Math.max(a.v, b.v, speed) * (b.t - a.t));
      }
      const end = last(run.rows);
      if (end.z > 44.6 && end.y < 0.99) stuck += 1;
    }
    if (worst > 0.05 || stuck > 0) bad += 1;
    lines.push(`${name}: ${tries + 1} places, largest throw ${(worst * 100).toFixed(1)} cm, ${stuck} stuck`);
  }
  return { pass: bad === 0, lines };
}

/** The same moves with old saved speeds and with empty hands. */
function otherSpeeds(_, options) {
  const lines = [];
  let bad = 0;
  for (const [name, input] of [
    ["as tuned", {}], ["empty hands", { freeHands: true }], ["sprint 20% slower", { sprintScale: 0.8 }],
    ["both 30% slower", { sprintScale: 0.7, jogScale: 0.7 }], ["sprint half", { sprintScale: 0.5 }],
    ["sprint 20% faster", { sprintScale: 1.2 }], ["both 40% faster", { sprintScale: 1.4, jogScale: 1.4 }],
  ]) {
    const hands = input.freeHands ? MOVE.handsFree : 1;
    const jog = MOVE.jog * hands * (input.jogScale ?? 1);
    const top = Math.max(jog, MOVE.sprint * hands * (input.sprintScale ?? 1));
    const go = (world, z, maxS, drive) => play(world, { start: at(0, z), maxS, drive }, { ...options, input });
    const full = go(worldOf(), 0, 3, () => RUN).rows.find(({ v }) => v >= 0.99 * top)?.t ?? Infinity;
    const over = go(worldOf([box(-3, 3, -0.45, 0, 0.8)]), 14, 6, (state) => ({ ...RUN, jump: state.z < 1 && state.z > 0.4 }));
    const wentOver = findEvent(over, "overStarted")?.cause === "jump" && last(over.rows).z < -2;
    const slide = findEvent(go(worldOf(), 0, 5, (_state, t) => ({ ...RUN, crouch: t > 1.5 })), "slideStarted");
    const hops = meanSpeed(go(worldOf(), 0, 8, (_state, t) => ({ ...RUN, jump: t > 1.5 && t % 0.1 < 0.05 })), 2);
    const spam = meanSpeed(go(worldOf(), 0, 12, (_state, t) => ({ ...RUN, crouch: t > 1, jump: t > 1 && t % 0.1 < 0.05 })), 1);
    const good = full < 0.8 && wentOver && slide?.pushed && Math.abs(slide.speed - top - MOVE.boost) < 0.05 &&
      Math.abs(hops - top) < 0.03 && spam <= top;
    if (!good) bad += 1;
    lines.push(`${name}: sprint ${top.toFixed(2)} after ${full.toFixed(2)} s, over 0.8 m ${wentOver ? "yes" : "NOT"}, ` +
      `slide from ${slide?.speed.toFixed(2)}, hopping ${hops.toFixed(2)}, crouch and Space ${spam.toFixed(2)}`);
  }
  return { pass: bad === 0, lines };
}

export const SWEEPS = [
  { name: "No run ends dead at something it should get over", run: (share = 1, options) => deadStops(Math.ceil(400 * share), options) },
  { name: "Waiting on a wall never lifts higher", run: (share = 1, options) => lateBounces(Math.ceil(3000 * share), options) },
  { name: "The gate stays shut without crouch", run: (share = 1, options) => gateWithoutCrouch(Math.ceil(6000 * share), options) },
  { name: "Sliding sooner than every 1.5 s is slower than running", run: rhythms },
  { name: "Hopping off a block throws nobody", run: (share = 1, options) => hopOffs(Math.ceil(250 * share), options) },
  { name: "Every move works at other speeds", run: otherSpeeds },
];
