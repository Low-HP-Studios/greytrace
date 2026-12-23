import {
  findEvent, highest, last, LAB_AT_START as at, meanSpeed, play, slowest, type LabDrive, type LabKeys, type LabRow,
  type LabRun, type LabStart, type LabTry, type RunOptions,
} from "./lab-run";
import type { MoveEvent } from "./state";
import { MOVE } from "./tuning";
import type { MoveBox, MoveRamp, MoveWorld } from "./world";

/**
 * The movement lab as data: the blocks, and for every station a script that
 * plays it and a check that judges the run. `pnpm lab` plays it in Node; the
 * game draws the same blocks and can play the same scripts. Everything runs
 * toward -Z. Ids and places are a promise to scripts: never move or use one
 * again, only add. "Face" is the z of the side a player runs at.
 */

export type LabBlock = MoveBox & { look: "wall" | "cover" };

const block = (
  minX: number, maxX: number, minZ: number, maxZ: number, height: number,
  { base = 0, look = "cover", noClimb = false }: { base?: number; look?: LabBlock["look"]; noClimb?: boolean } = {},
): LabBlock => ({ minX, maxX, minZ, maxZ, minY: base, maxY: base + height, look, noClimb });

const THIN = 0.45;
const DEEP = 3;
/** 3 m wide, its face at `face`. */
const hurdle = (x: number, face: number, height: number, depth = THIN) =>
  block(x - 1.5, x + 1.5, face - depth, face, height);
const wall = { look: "wall" } as const;

const GAPS = [{ x: 48, gap: 4.4 }, { x: 53, gap: 6 }, { x: 58, gap: 8.2 }];

export const LAB_BLOCKS: readonly LabBlock[] = [
  // Hills: up, a flat top, down again (H1 to H3).
  block(-37, -32, 44, 50, 3), block(-30, -25, 42, 48, 2),
  // Row 1, faces at z 48 (O1 to O7).
  hurdle(-20, 48, 0.3), hurdle(-15, 48, 0.5), hurdle(-10, 48, 0.8), hurdle(-5, 48, 1.1), hurdle(0, 48, 1.3),
  hurdle(5, 48, 1, DEEP), hurdle(10, 48, 1.6, DEEP),
  // The low roof with its sides (O8).
  block(13.5, 16.5, 44, 48, 0.3, { base: 1.3 }), block(13.2, 13.5, 44, 48, 1.6), block(16.5, 16.8, 44, 48, 1.6),
  // Row 2, faces at z 24 (T1 to T7), and the stairs (T8).
  hurdle(-20, 24, 1.8), hurdle(-15, 24, 2.2), hurdle(-10, 24, 2, DEEP), hurdle(-5, 24, 2.5, DEEP),
  hurdle(0, 24, 3, DEEP), hurdle(5, 24, 3.5, DEEP), hurdle(10, 24, 4, DEEP),
  ...Array.from({ length: 10 }, (_, i) => block(13.5, 16.5, 18, 24 - i * 0.4, (i + 1) * 0.2)),
  // Bounce wall (W), the pair (P1), the gate (P2 to P4), and the one nobody climbs (T9).
  block(22, 44, 43, 44, 6, wall),
  block(24, 24.4, 16, 30, 6, wall), block(27.8, 28.2, 16, 30, 6, wall),
  block(33, 33.4, 16, 30, 6, wall), block(36.6, 40.6, 16, 30, 3.85, wall),
  block(43.2, 45.8, 21, 24, 2.3, { noClimb: true }),
  // Gaps between platforms 2.4 high (G).
  ...GAPS.flatMap(({ x, gap }) => [block(x, x + 3, 48, 62, 2.4), block(x, x + 3, 40 - gap, 48 - gap, 2.4)]),
  // The flow line (F1).
  block(65, 69, 53.55, 54, 0.8), block(65, 69, 42, 46, 0.3, { base: 1.3 }), block(65, 69, 30, 34, 1),
  block(65, 69, 23.55, 24, 1.1),
  // A roof 2.2 up: room to run, none to jump (E4).
  block(-11.5, -8.5, 65, 69, 0.3, { base: 2.2 }), block(-11.8, -11.5, 65, 69, 2.5), block(-8.5, -8.2, 65, 69, 2.5),
];

export const LAB_RAMPS: readonly MoveRamp[] = [
  { minX: -37, maxX: -32, minZ: 50, maxZ: 62, startY: 3, endY: 0, axis: "z" },
  { minX: -37, maxX: -32, minZ: 32, maxZ: 44, startY: 0, endY: 3, axis: "z" },
  { minX: -30, maxX: -25, minZ: 48, maxZ: 62, startY: 2, endY: 0, axis: "z" },
  { minX: -30, maxX: -25, minZ: 28, maxZ: 42, startY: 0, endY: 2, axis: "z" },
  ...GAPS.map(({ x }) => ({ minX: x, maxX: x + 3, minZ: 62, maxZ: 72, startY: 2.4, endY: 0, axis: "z" as const })),
];

/** The lab alone on an endless floor, for Node. In the game it is a part of the range. */
export const LAB_WORLD: MoveWorld = {
  boxes: LAB_BLOCKS,
  ramps: LAB_RAMPS,
  floors: [{ minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity, y: 0 }],
  pads: [], circles: [], bounds: null, lowest: 0,
};

export type LabResult = { pass: boolean; text: string };

export type LabStation = {
  id: string;
  label: string;
  /** One short line for the sign. */
  rule: string;
  /** Where the player stands to begin. */
  start: LabStart;
  tries: readonly LabTry[];
  check: (runs: readonly LabRun[]) => LabResult;
  /** Judges one run by hand where `check` wants many. */
  checkOne: (run: LabRun) => LabResult;
};

export const LAB_STATIONS: LabStation[] = [];

function add(
  id: string, label: string, rule: string, start: LabStart, maxS: number, drive: LabDrive,
  check: (run: LabRun) => LabResult,
) {
  LAB_STATIONS.push({
    id, label, rule, start, tries: [{ start, maxS, drive }], check: ([run]) => check(run), checkOne: check,
  });
}

export const getLabStation = (id: string) => LAB_STATIONS.find((station) => station.id === id);

export const runStation = (station: LabStation, options?: RunOptions, world = LAB_WORLD): LabResult =>
  station.check(station.tries.map((entry) => play(world, entry, options)));

// ---- words for the checks ----

const RUN: LabKeys = { w: true, shift: true };
/** From the middle of the body to its front. */
const BODY = MOVE.radius;
const between = (value: number, least: number, most: number) => value >= least && value <= most;
const fixed = (value: number | undefined, digits = 2) => (value === undefined ? "-" : value.toFixed(digits));
const rowAt = ({ rows }: LabRun, t: number): LabRow => rows.find((row) => row.t >= t - 1e-6) ?? last(rows);
const lastSlide = ({ rows }: LabRun): LabRow => last(rows.filter((row) => row.mode === "slide"));
/** Time lost against a clean sprint between two z; NaN when the run never got there. */
function lostTime({ rows }: LabRun, fromZ: number, toZ: number): number {
  const a = rows.find((row) => row.z <= fromZ);
  const b = rows.find((row) => row.z <= toZ);
  return a && b ? b.t - a.t - (fromZ - toZ) / MOVE.sprint : NaN;
}
const pushes = ({ events }: LabRun) =>
  events.filter((event) => event.type === "slideStarted" && event.pushed && !event.goesOn).length;

// ---- R: running, sliding, jumping on the flat ----

const LANE = at(-43, 62);
/** A lane without end: near the wall the player goes back 40 m with all his speed. */
const endless = (drive: LabDrive): LabDrive => (state, t, memory) => {
  const keys = drive(state, t, memory);
  return keys && state.z < 18 ? { ...keys, shiftZ: 40 } : keys;
};
/** Slides every `every` seconds, with or without a jump out of it. */
export const rhythm = (every: number, jump: boolean): LabDrive => endless((_, t) => ({
  ...RUN,
  crouch: t > 1.2 && (t - 1.2) % every < 0.2,
  jump: jump && t > 1.4 && (t - 1.4) % every < 0.1,
}));
const notFaster = (run: LabRun, from: number): LabResult => {
  const average = meanSpeed(run, from);
  const top = run.rows.reduce((most, row) => (row.t > 3 ? Math.max(most, row.v) : most), 0);
  return {
    pass: average <= MOVE.sprint && top <= MOVE.sprint + 0.05,
    text: `average ${fixed(average)}, fastest after 3 s ${fixed(top, 1)}`,
  };
};

add("R1", "sprint build-up", "Full sprint after about two steps", LANE, 2, () => RUN, ({ rows }) => {
  const t = rows.find((row) => row.v >= 0.99 * MOVE.sprint)?.t ?? Infinity;
  return { pass: between(t, 0.55, 0.67), text: `full sprint after ${fixed(t)} s` };
});
add("R2", "stop", "Let go: you stand within a metre", LANE, 3, (_, t) => (t < 1.5 ? RUN : {}), (run) => {
  const a = rowAt(run, 1.5);
  const b = run.rows.find((row) => row.t > 1.5 && row.v < 0.05) ?? last(run.rows);
  return { pass: b.t - a.t < 0.2 && a.z - b.z < 0.8, text: `${fixed(b.t - a.t)} s, ${fixed(a.z - b.z)} m` };
});
add("R3", "slide with the push", "Crouch in a full sprint", LANE, 6, (_, t) => ({ ...RUN, crouch: t > 1.2 }), (run) => {
  const a = findEvent(run, "slideStarted", (event) => event.pushed);
  const b = findEvent(run, "slideEnded");
  if (!a || !b) return { pass: false, text: "no pushed slide" };
  const way = rowAt(run, a.t).z - rowAt(run, b.t).z;
  return {
    pass: between(way, 14, 16) && a.speed > 11.5,
    text: `${fixed(way, 1)} m in ${fixed(b.t - a.t)} s from ${fixed(a.speed, 1)}`,
  };
});
add("R4", "second slide too soon", "A slide after 1 s gets no push", LANE, 6,
  (_, t) => ({ ...RUN, crouch: between(t, 1.2, 1.5) || between(t, 2.2, 2.6) }), (run) => {
    const plain = findEvent(run, "slideStarted", (event) => !event.pushed);
    return {
      pass: !!plain && plain.speed <= MOVE.sprint + 0.05, text: `second slide starts at ${fixed(plain?.speed)}`,
    };
  });
add("R5", "old trick: crouch held, Space tapped", "Must not be faster than a sprint", LANE, 12,
  endless((_, t) => ({ ...RUN, crouch: t > 1, jump: t > 1 && t % 0.1 < 0.05 })), (run) => notFaster(run, 1));
add("R7", "old trick: crouch held, a jump in each slide", "Must not be faster than a sprint", LANE, 12,
  endless((state, t) => ({
    ...RUN, crouch: t > 1.2, jump: state.mode === "slide" && state.t - state.slide.at > 0.11,
  })), (run) => notFaster(run, 1.2));

const TOO_SOON = [0.5, 0.6, 0.7, 0.8, 0.9, 1, 1.1, 1.2, 1.3, 1.4];
LAB_STATIONS.push({
  id: "R8", label: "slides every 0.5 to 1.4 s, with and without a jump", rule: "Sooner than 1.5 s is slower than running",
  start: LANE,
  tries: [true, false].flatMap((jump) => TOO_SOON.map((every) => ({ start: LANE, maxS: 31.2, drive: rhythm(every, jump) }))),
  check: (runs) => {
    const means = runs.map((run) => meanSpeed(run, 1.2));
    const top = Math.max(...means);
    return {
      pass: top <= MOVE.sprint,
      text: `best average ${fixed(top)} (every ${TOO_SOON[means.indexOf(top) % TOO_SOON.length]} s), slowest ${fixed(Math.min(...means))}`,
    };
  },
  checkOne: (run) => notFaster(run, 1.2),
});
add("R9", "a little early, every 1.7 s", "Still faster than running", LANE, 31.2, rhythm(1.7, true), (run) => {
  const average = meanSpeed(run, 1.2);
  return {
    pass: average > MOVE.sprint && average < 9.6 && pushes(run) >= 6,
    text: `average ${fixed(average)}, ${pushes(run)} pushes in 30 s`,
  };
});
add("R10", "on time, every 2.0 s", "The best rhythm", LANE, 31.2, rhythm(2, true), (run) => {
  const average = meanSpeed(run, 1.2);
  return { pass: between(average, 9.6, 10.1), text: `average ${fixed(average)}, ${pushes(run)} pushes in 30 s` };
});
add("R6", "jump again and again", "The second jump is a low one", LANE, 2, (_, t) => ({ jump: t % 0.1 < 0.05 }), ({ rows }) => {
  const jumps: number[] = [];
  let top = 0;
  for (const row of rows) {
    if (row.mode !== "ground") top = Math.max(top, row.y);
    else if (top > 0) {
      jumps.push(top);
      top = 0;
    }
  }
  return {
    pass: between(jumps[0], 1.08, 1.14) && jumps[1] < 0.65, text: jumps.slice(0, 3).map((height) => fixed(height)).join(", "),
  };
});

// ---- H: hills ----

const slideDown = (id: string, label: string, start: LabStart, crouchZ: number, footZ: number, least: number) =>
  add(id, label, "Slide down: it carries on after the foot", start, 6, (state) => ({ ...RUN, crouch: state.z < crouchZ }), (run) => {
    const foot = run.rows.find((row) => row.z < footZ);
    return {
      pass: !!foot && foot.v > least && foot.v <= MOVE.slideTop + 1e-6,
      text: `${fixed(foot?.v, 1)} at the foot, stops ${fixed(footZ - lastSlide(run).z, 1)} m on`,
    };
  });
slideDown("H1", "slide down 14 degrees", at(-34.5, 49, 3), 44.6, 32, 11);
slideDown("H2", "slide down 8 degrees", at(-27.5, 47.5, 2), 42.6, 28, 7);
add("H3", "slide up 14 degrees", "Uphill a slide is short", at(-34.5, 70), 4, (state) => ({ ...RUN, crouch: state.z < 62.3 }), (run) => {
  const way = 62.3 - lastSlide(run).z;
  return { pass: between(way, 5, 11), text: `${fixed(way, 1)} m` };
});

// ---- O and T: over things ----

/** Sprints at a face; with `jumpAt` a jump that far before it. */
const runAt = (face: number, jumpAt?: number): LabDrive => (state) => {
  const left = state.z - BODY - face;
  return { ...RUN, jump: jumpAt !== undefined && left <= jumpAt && left > jumpAt - 0.4 };
};
for (const [id, x, height] of [["O1", -20, 0.3], ["O2", -15, 0.5], ["O3", -10, 0.8], ["O4", -5, 1.1], ["O6", 5, 1]] as const) {
  add(id, `${height} m, no key`, "Sprint at it: you go over by yourself", at(x, 62), 4, runAt(48), (run) => {
    const lost = lostTime(run, 50, 44);
    const least = slowest(run, 50, 44);
    return { pass: lost <= 0.12 && least > 6, text: `lost ${fixed(lost)} s, slowest ${fixed(least, 1)}` };
  });
}

export const JUMP_DISTANCES = [0.1, 0.3, 0.5, 0.7, 0.9, 1.1, 1.3, 1.5, 1.9, 2.3, 2.7, 3.1, 3.5, 3.9];
type Way = "s" | "j" | "c" | "h";
const WAY_NAMES: Record<Way, string> = {
  s: "sprint + Space", j: "jog + Space", c: "slide-jump", h: "slide-jump, crouch held",
};
/** The ways in: sprint, jog, slide-jump with crouch let go, slide-jump with crouch held. */
const comeIn = (face: number, distance: number, way: Way): LabDrive => (state, t, memory) => {
  const left = state.z - BODY - face;
  if (left <= distance) memory.jumped ??= t;
  const { jumped } = memory;
  const slide = way === "c" || way === "h";
  return {
    w: true, shift: way !== "j",
    crouch: slide && left <= distance + 2.3 && (jumped === undefined || (way === "h" && t < jumped + 1)),
    jump: jumped !== undefined && t < jumped + 0.06,
  };
};
type Entry = { id: string; x: number; height: number; depth: number; ways: Way[]; fairFrom: number };
/** Never slower than 1 m/s at the face when the jump comes `fairFrom` metres before it or earlier. */
const ENTRIES: Entry[] = [
  { id: "O2", x: -15, height: 0.5, depth: THIN, ways: ["s", "j", "c", "h"], fairFrom: 0.1 },
  { id: "O3", x: -10, height: 0.8, depth: THIN, ways: ["s", "j", "c", "h"], fairFrom: 0.1 },
  { id: "O4", x: -5, height: 1.1, depth: THIN, ways: ["s", "j", "c", "h"], fairFrom: 0.1 },
  { id: "O5", x: 0, height: 1.3, depth: THIN, ways: ["c"], fairFrom: 0.3 },
  { id: "O5", x: 0, height: 1.3, depth: THIN, ways: ["h"], fairFrom: 0.5 },
  { id: "O6", x: 5, height: 1, depth: DEEP, ways: ["s", "j", "c", "h"], fairFrom: 0.1 },
  { id: "O7", x: 10, height: 1.6, depth: DEEP, ways: ["c"], fairFrom: 0.3 },
  { id: "O7", x: 10, height: 1.6, depth: DEEP, ways: ["h"], fairFrom: 0.9 },
];
for (const { id, x, height, depth, ways, fairFrom } of ENTRIES) {
  const isOver = (run: LabRun) => last(run.rows).z < 48 - depth;
  const least = (run: LabRun) => slowest(run, 49.2, 48 - depth - 0.4);
  for (const way of ways) {
    LAB_STATIONS.push({
      id: id + way, label: `${height} m, ${WAY_NAMES[way]}, 14 distances`, rule: "Jump at it, keep W held",
      start: at(x, 62),
      tries: JUMP_DISTANCES.map((distance) => ({ start: at(x, 62), maxS: 5, drive: comeIn(48, distance, way) })),
      check: (runs) => {
        const lows = runs.map(least);
        const fair = Math.min(...lows.filter((_, i) => JUMP_DISTANCES[i] >= fairFrom));
        const over = runs.filter(isOver).length;
        return {
          pass: over === runs.length && fair >= 1,
          text: `over ${over} of ${runs.length}, slowest ${fixed(Math.min(...lows), 1)}` +
            (fairFrom > 0.1 ? `, from ${fairFrom} m on ${fixed(fair, 1)}` : ""),
        };
      },
      checkOne: (run) => ({ pass: isOver(run), text: `slowest ${fixed(least(run), 1)}` }),
    });
  }
}
for (const [id, x, face, height, most] of [
  ["O5", 0, 48, 1.3, 0.45], ["O7", 10, 48, 1.6, 0.47], ["T1", -20, 24, 1.8, 0.65], ["T2", -15, 24, 2.2, 0.7], ["T3", -10, 24, 2, 0.5],
] as const) {
  const lost = (run: LabRun) => lostTime(run, face + 2, face - 4);
  const least = (run: LabRun) => slowest(run, face + 1.2, face - 0.85);
  LAB_STATIONS.push({
    id, label: `${height} m, Space at 14 distances`, rule: "Jump 2 to 4 m before it, keep W held",
    start: at(x, face + 14),
    tries: JUMP_DISTANCES.map((distance) => ({ start: at(x, face + 14), maxS: 4, drive: runAt(face, distance) })),
    check: (runs) => {
      const times = runs.map(lost);
      const never = times.filter(Number.isNaN).length;
      return {
        pass: times.every((time) => time <= most),
        text: `lost ${fixed(Math.min(...times))} to ${fixed(Math.max(...times))} s, ` +
          `slowest ${fixed(Math.min(...runs.map(least)), 1)}, never got over ${never} times`,
      };
    },
    checkOne: (run) => ({ pass: lost(run) <= most, text: `lost ${fixed(lost(run))} s, slowest ${fixed(least(run), 1)}` }),
  });
}
for (const [id, x, height, possible] of [["T4", -5, 2.5, true], ["T5", 0, 3, true], ["T6", 5, 3.5, true], ["T7", 10, 4, false]] as const) {
  add(id, `climb ${height} m`, possible ? "Jump at it and hold W" : "Too high: must not work", at(x, 38), 5, runAt(24, 1.2), (run) => {
    const top = run.rows.find((row) => row.mode === "ground" && row.y > height - 0.05);
    const jumped = findEvent(run, "jumped");
    return {
      pass: !!top === possible,
      text: top && jumped
        ? `on top ${fixed(top.t - jumped.t)} s after the jump, leaves at ${fixed(top.v, 1)}`
        : `not possible, feet reach ${fixed(highest(run.rows))}`,
    };
  });
}
add("T9", "2.3 m, not to be climbed", "Must not work", at(44.5, 38), 5, runAt(24, 1.2), ({ rows }) => ({
  pass: !rows.some((row) => row.mode === "ground" && row.y > 2), text: `not up, feet to ${fixed(highest(rows))} m`,
}));
add("O9", "0.8 m, W and D (45 degrees), no key", "Sprint at it slanted", at(-22, 60), 3, () => ({ ...RUN, d: true }), (run) => {
  const over = findEvent(run, "overStarted");
  const least = slowest(run, 49.2, 47.1);
  return { pass: !!over && least > 6, text: `${over ? "goes over" : "no over"}, slowest ${fixed(least, 1)}` };
});
add("O10", "0.8 m at 60 degrees, no key", "Must not go over", at(-10 - 8 * Math.tan(Math.PI / 3), 56, 0, -60), 2.2,
  () => ({ ...RUN, yaw: -60 }), (run) => {
    const over = findEvent(run, "overStarted");
    return { pass: !over, text: over ? "went over" : "slides along the face" };
  });
const stairs = (id: string, label: string, drive: LabDrive, least: number) =>
  add(id, label, "Run up without stopping", at(15, 38), 4, drive, (run) => {
    const speed = slowest(run, 24.3, 19.5);
    const top = highest(run.rows);
    return { pass: speed > least && top > 1.95, text: `slowest ${fixed(speed, 1)}, top ${fixed(top, 1)} m` };
  });
stairs("T8", "stairs", () => RUN, 7.5);
stairs("T8j", "stairs, jumping", (state) => ({ ...RUN, jump: state.z < 24.6 && state.z > 23.8 }), 5);
add("O8", "slide under 1.3 m", "Slide through", at(15, 62), 4, (state) => ({ ...RUN, crouch: between(state.z, 43, 51) }), (run) => {
  const least = slowest(run, 48, 44);
  return { pass: last(run.rows).z < 43 && least > 6, text: `slowest ${fixed(least, 1)}` };
});
add("O8b", "stand up under the roof", "Let go of crouch inside: you stay low until you are out", at(15, 62), 6, (state, t, memory) => {
  if (state.z < 46.5) memory.inside ??= t;
  const waited = memory.inside === undefined ? 0 : t - memory.inside;
  return waited === 0
    ? { ...RUN, crouch: state.z < 51 }
    : { w: waited > 1.2, jump: between(waited, 0.6, 0.65) };
}, ({ rows }) => {
  const under = rows.filter((row) => between(row.z, 44 - BODY + 0.02, 48 + BODY - 0.02));
  const low = under.every((row) => row.crouched && row.y < 0.01);
  const end = last(rows);
  return {
    pass: low && end.z < 43 && !end.crouched,
    text: `${low ? "low all the way" : "stood up or jumped inside"}, ${end.crouched ? "still low outside" : "stands outside"}`,
  };
});

// ---- W and P: walls ----

type KickPlan = { yaw?: number; slide?: boolean; early?: number; late?: number; w?: boolean; crouch?: boolean };
const WALL_Z = 44;
/** Jumps at the bounce wall and presses Space again: `early` or `late` seconds from the touch. */
const kickAt = (plan: KickPlan): LabDrive => (state, t, memory) => {
  const left = state.z - WALL_Z - BODY;
  const keys: LabKeys = { ...RUN, yaw: -(plan.yaw ?? 0) };
  if (plan.slide && left < 4.2 && memory.air === undefined) keys.crouch = true;
  if (left < 2.2) memory.air ??= t;
  const { air } = memory;
  if (air === undefined) return keys;
  if (state.mode === "wall") memory.touch ??= t;
  const now = plan.early !== undefined
    ? left < plan.early * MOVE.sprint && t > air + 0.06
    : memory.touch !== undefined && t >= memory.touch + (plan.late ?? 0) - 1e-6;
  if (now) memory.kick ??= t;
  const { kick } = memory;
  keys.jump = t < air + 0.05;
  if (kick !== undefined) {
    keys.jump = t < kick + 0.05;
    keys.shift = false;
    keys.w = plan.w ?? true;
  }
  keys.crouch = plan.crouch === true && t > air + 0.1 && t < (kick ?? 9) + 0.1;
  return keys;
};
/** Highest feet after the kick. */
const kickHeight = (run: LabRun): number | null => {
  const kicked = findEvent(run, "kicked");
  return kicked ? highest(run.rows.filter((row) => row.t >= kicked.t)) : null;
};
const bounce = (
  id: string, label: string, rule: string, plan: KickPlan,
  good: (kicked: MoveEvent, height: number, out: number) => boolean,
) => add(id, label, rule, at(plan.yaw ? 26 : 33, 58, 0, -(plan.yaw ?? 0)), 5, kickAt(plan), (run) => {
  const kicked = findEvent(run, "kicked");
  const height = kickHeight(run);
  if (!kicked || height === null) return { pass: false, text: "no kick" };
  const landed = findEvent(run, "landed", (event) => event.t > kicked.t);
  const out = (landed ? rowAt(run, landed.t) : last(run.rows)).z - WALL_Z - BODY;
  return {
    pass: good(kicked, height, out),
    text: `quality ${fixed(kicked.quality)}, leaves at ${fixed(kicked.speed)}, feet to ${fixed(height)} m, lands ${fixed(out, 1)} m out`,
  };
});
bounce("W1", "bounce on touching", "Jump at it, Space again at the touch", {}, (kicked, _, out) => kicked.speed >= 8.4 && out > 4.5);
bounce("W2", "bounce, W let go", "The same without W", { w: false }, (_, __, out) => out > 4.5);
bounce("W3", "press 0.1 s early", "Early is still perfect", { early: 0.1 }, (kicked) => kicked.quality === 1);
bounce("W4", "press 0.1 s late", "Late is still perfect", { late: 0.1 }, (kicked) => kicked.quality === 1);
bounce("W5", "press 0.25 s late", "Too late: you leave slower", { late: 0.25 }, (kicked) => between(kicked.quality, 0.5, 0.8));
bounce("W6", "crouch bounce", "Hold crouch as well: higher", { crouch: true }, (_, height) => height > 2.3);
bounce("W7", "from a slide-jump", "Speed in is speed out", { slide: true, crouch: true }, (kicked) => kicked.speed > 8.8);
bounce("W8", "45 degrees", "Slanted: speed along the wall stays", { yaw: 45 }, (kicked) => kicked.speed >= 8.4);

const LATES = [0, 0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.35, 0.4];
LAB_STATIONS.push({
  id: "W10", label: "late is never higher, 0 to 0.4 s", rule: "Waiting on the wall gains nothing", start: at(33, 58),
  tries: [false, true].flatMap((crouch) =>
    LATES.map((late) => ({ start: at(33, 58), maxS: 5, drive: kickAt({ late, crouch }) }))),
  check: (runs) => {
    const heights = runs.map(kickHeight);
    let gain = 0;
    for (const row of [heights.slice(0, LATES.length), heights.slice(LATES.length)]) {
      let least = Infinity;
      for (const height of row) {
        if (height === null) continue;
        gain = Math.max(gain, height - least);
        least = Math.min(least, height);
      }
    }
    const crouched = heights.slice(LATES.length);
    return {
      pass: gain <= 0.02 && heights[0] !== null && crouched[0] !== null,
      text: `feet: plain ${fixed(heights[0] ?? undefined)} on time, ${fixed(heights[8] ?? undefined)} at 0.4 late; ` +
        `crouch ${fixed(crouched[0] ?? undefined)}, ${fixed(crouched[5] ?? undefined)} at 0.25 late`,
    };
  },
  checkOne: (run) => {
    const height = kickHeight(run);
    return { pass: height !== null, text: height === null ? "no kick" : `feet to ${fixed(height)} m` };
  },
});
add("W9", "past a wall, Space twice", "Running along a wall is no bounce", at(25.2, 38), 3,
  (_, t) => ({ ...RUN, jump: between(t, 1, 1.05) || between(t, 1.25, 1.3) }), (run) => {
    const aside = last(run.rows).x - 25.2;
    return { pass: !findEvent(run, "kicked") && Math.abs(aside) < 0.05, text: `no kick, sideways ${fixed(aside)} m` };
  });
add("P1", "two walls, two bounces", "Bounce from one to the other", at(26.1, 38), 4, (state, t, memory) => {
  const keys: LabKeys = { ...RUN, yaw: 0 };
  if (state.z < 29.5) memory.turn ??= t;
  if (memory.turn === undefined) return keys;
  keys.yaw = 50;
  if (t > memory.turn + 0.1) memory.air ??= t;
  if (memory.air === undefined) return keys;
  const kicks = memory.kicks ?? 0;
  keys.yaw = kicks === 0 ? 50 : kicks === 1 ? -60 : 60;
  keys.jump = t < memory.air + 0.05;
  if (state.mode === "wall") memory.touch ??= t;
  if (memory.touch !== undefined && t > memory.touch + 0.03 && memory.kick === undefined) {
    memory.kick = t;
    memory.kicks = kicks + 1;
  }
  if (memory.kick !== undefined) {
    keys.jump = t < memory.kick + 0.05;
    if (t > memory.kick + 0.08) memory.kick = memory.touch = undefined;
  }
  keys.crouch = t > memory.air + 0.1;
  return keys;
}, (run) => {
  const kicks = run.events.filter((event) => event.type === "kicked").length;
  const top = highest(run.rows);
  return { pass: kicks >= 2 && top > 2.8, text: `${kicks} kicks, feet to ${fixed(top)} m` };
});
const throughGate = (crouch: boolean): LabDrive => (state, t, memory) => {
  const keys: LabKeys = { ...RUN, yaw: 0 };
  if (state.z < 29.5) memory.turn ??= t;
  if (memory.turn === undefined) return keys;
  keys.yaw = 45;
  if (t > memory.turn + 0.1) memory.air ??= t;
  if (memory.air === undefined) return keys;
  if (state.mode === "wall") memory.touch ??= t;
  if (memory.touch !== undefined && t > memory.touch + 0.03) memory.kick ??= t;
  const { kick } = memory;
  keys.jump = t < (kick ?? memory.air) + 0.05;
  if (kick !== undefined) keys.yaw = -75;
  keys.crouch = crouch && t > memory.air + 0.1 && !(kick !== undefined && t > kick + 0.1);
  return keys;
};
const onGate = (possible: boolean) => ({ rows }: LabRun): LabResult => {
  const up = rows.some((row) => row.mode === "ground" && row.y > 3.8);
  return { pass: up === possible, text: `${up ? "on top" : "not up"}, feet to ${fixed(highest(rows))} m` };
};
add("P2", "gate 3.85 m, crouch bounce", "Crouch bounce off the left wall", at(35, 38), 4, throughGate(true), onGate(true));
add("P3", "gate without crouch", "Must not work", at(35, 38), 4, throughGate(false), onGate(false));
add("P4", "gate by climbing", "Must not work", at(38.6, 38), 4, runAt(30, 1.2), onGate(false));

// ---- G: gaps ----

type GapEnd = "clean" | "caught the edge" | "fell";
const gap = (id: string, x: number, metres: number, slide: boolean, want: GapEnd) =>
  add(id, `gap ${metres} m, ${slide ? "slide-jump" : "sprint jump"}`, slide ? "Slide, then jump at the line" : "Jump at the line",
    at(x, 61, 2.4), 4, (state) => ({
      ...RUN,
      crouch: slide && state.z < 50.5 && state.z > 48.1 && state.mode !== "air",
      jump: state.z < 48.3 && state.z > 47,
    }), (run) => {
      const jumped = findEvent(run, "jumped");
      const next = jumped && run.events.find((event) => event.t > jumped.t && (event.type === "landed" || event.type === "overStarted"));
      const end: GapEnd = next?.type === "overStarted" ? "caught the edge" : next && next.y > 2.3 ? "clean" : "fell";
      return { pass: end === want, text: end };
    });
gap("G1", 49.5, 4.4, false, "clean");
gap("G2", 54.5, 6, true, "clean");
gap("G2n", 54.5, 6, false, "caught the edge");
gap("G3", 59.5, 8.2, true, "caught the edge");
gap("G3n", 59.5, 8.2, false, "fell");

// ---- E: edges and ceilings ----

add("E1", "walk off an edge", "Nobody is thrown", at(5, 46.6, 1), 3, () => ({ w: true, walk: true }), ({ rows }) => {
  let most = 0;
  for (let i = 1; i < rows.length; i += 1) {
    most = Math.max(most, Math.hypot(rows[i].x - rows[i - 1].x, rows[i].z - rows[i - 1].z) / (rows[i].t - rows[i - 1].t));
  }
  return { pass: most < 3, text: `never moves faster than ${fixed(most, 1)} m/s (walk is 1.0)` };
});
add("E2", "brush past a corner", "A corner is no obstacle", at(6.8, 62), 4, () => RUN, (run) => ({
  pass: !findEvent(run, "overStarted") && last(run.rows).z < 40, text: `no climb, slowest ${fixed(slowest(run, 50, 44), 1)}`,
}));
add("E3", "drop from 3.5 m", "A landing takes no speed", at(5, 23, 3.5), 3, () => RUN, (run) => {
  const landed = findEvent(run, "landed");
  const left = findEvent(run, "leftGround");
  return {
    pass: !!landed && !!left && landed.speed > left.speed - 0.1,
    text: `hits at ${fixed(landed?.impact, 1)} m/s, runs on at ${fixed(landed?.speed)}`,
  };
});
add("E4", "jump under a roof", "The head stops, the run goes on", at(-10, 72), 4,
  (state) => ({ ...RUN, jump: between(state.z, 66.2, 66.8) }), (run) => {
    const under = run.rows.filter((row) => between(row.z, 65 - BODY + 0.02, 69 + BODY - 0.02));
    const head = highest(under) + MOVE.stand;
    const aside = Math.max(...run.rows.map((row) => Math.abs(row.x + 10)));
    return {
      pass: !!findEvent(run, "headHit") && head <= 2.2 + 1e-6 && aside < 0.01 && slowest(run, 67, 60) > 7.5,
      text: `head to ${fixed(head)} m under 2.2, slowest ${fixed(slowest(run, 67, 60), 1)}, sideways ${fixed(aside)} m`,
    };
  });

// ---- F: all in one ----

add("F1", "flow line", "Over, under, onto, over: without a stop", at(67, 62), 9, (state) => ({
  ...RUN, crouch: between(state.z, 41.3, 48.5), jump: between(state.z, 24.2, 24.6),
}), (run) => {
  const end = run.rows.find((row) => row.z < 16);
  return {
    pass: !!end && end.t < 6.2,
    text: end ? `${fixed(end.t)} s, slowest ${fixed(slowest(run, 57, 16), 1)}` : `stuck at z ${fixed(last(run.rows).z, 1)}`,
  };
});
