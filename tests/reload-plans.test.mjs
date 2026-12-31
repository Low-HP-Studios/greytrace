import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { GUN_RELOADS, getPlan } = await loadModule("/src/game/weapons/reloads/index.ts");
const { getWeapon, WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const plans = await loadModule("/src/game/weapons/reloads/plan.ts");
const { tipped } = await loadModule("/src/game/weapons/reloads/pieces.ts");
const { GRIP, MAG, SPARE, NO_POSE, PARTS_AT_REST, PlanBuilder, held, evalPose, evalHand, evalScalar, evalThing, partsAt, isPouch } = plans;

const wholeMs = (gun, rounds) => gun.reloadMs + (gun.reloadRoundMs ?? 0) * rounds;

/** Every plan of every gun: [name, plan, gun, its reloads]. */
function* all() {
  for (const id of WEAPON_IDS) {
    const gun = getWeapon(id);
    const own = GUN_RELOADS[id];
    const loads = gun.reloadRoundMs ? [1, 2, 3, 4, 5] : [gun.magazine];
    for (const rounds of loads) {
      const need = { ms: wholeMs(gun, rounds), rounds, open: false };
      yield [`${id} empty ${rounds}`, getPlan(id, "empty", need), gun, own];
      if (loads.length === 1 || rounds < gun.magazine) yield [`${id} tactical ${rounds}`, getPlan(id, "tactical", need), gun, own];
    }
    const whole = { ms: wholeMs(gun, gun.magazine), rounds: gun.magazine, open: false };
    yield [`${id} empty, open`, getPlan(id, "empty", { ...whole, open: true }), gun, own];
    yield [`${id} action`, getPlan(id, "action", whole), gun, own];
    yield [`${id} inspect`, getPlan(id, "inspect", { ms: own.inspectMs, rounds: 0, open: false }), gun, own];
    if (own.stroke) yield [`${id} stroke`, getPlan(id, "stroke", { ms: gun.fireIntervalMs, rounds: 0, open: false }), gun, own];
  }
}

const pose = () => ({ ...NO_POSE });
/** Where a hand is at `t`. */
function handAt(moves, t) {
  const out = { from: GRIP, to: GRIP, blend: 0, bend: null, turnBy: null, way: null };
  evalHand(moves, t, out);
  return out;
}
/** How often a track sets off from its rest or from being open. */
function pulls(keys) {
  let count = 0;
  for (let i = 1; i < keys.length; i += 1) if (keys[i].v > keys[i - 1].v && keys[i - 1].v === 0) count += 1;
  return count;
}

test("every plan starts and ends with both hands on the gun and the gun at rest", () => {
  for (const [name, plan] of all()) {
    for (const keys of [plan.view, plan.body]) {
      if (keys.length === 0) continue;
      const end = pose();
      assert.ok(Math.abs(evalPose(keys, 1, end)) < 1e-9, name);
      for (const key of Object.keys(NO_POSE)) assert.ok(Math.abs(end[key]) < 1e-9, `${name}: ${key} at the end`);
      if (plan.kind !== "action") {
        evalPose(keys, 0, end);
        for (const key of Object.keys(NO_POSE)) assert.ok(Math.abs(end[key]) < 1e-9, `${name}: ${key} at the start`);
      }
    }
    for (const moves of [plan.left, plan.right]) {
      const last = handAt(moves, 1);
      assert.equal(last.to, GRIP, `${name}: a hand ends at ${last.to}`);
      assert.ok(last.from === GRIP || last.blend === 1, name);
    }
    for (const [part, keys] of Object.entries(plan.parts)) assert.equal(evalScalar(keys, 1), 0, `${name}: ${part} is not closed`);
    for (const track of plan.things) {
      const { node, state } = track;
      evalThing(track, 1, plan.ms);
      if (node === MAG) assert.ok(state.mode === "track" && Math.hypot(state.x, state.y, state.z) < 1e-9, `${name}: ${node} is not in its place`);
      if (node === SPARE) assert.equal(state.mode, "hidden", `${name}: the copy is left over`);
    }
    assert.ok(plan.settled > 0 && plan.settled <= 1, name);
  }
});

test("the hands only go to stations the gun has", () => {
  for (const [name, plan, , own] of all()) {
    // "mag" and "spare" are found on the model (weapons/reload-rig.ts).
    const known = new Set([GRIP, "mag", ...(own.spareMag ? ["spare"] : []), ...Object.keys(own.stations)]);
    // A gun with such a station could not be built at all.
    for (const station of Object.keys(own.stations)) assert.ok(!isPouch(station), `${name}: "${station}" is a pouch on the body`);
    const used = [...plan.left, ...plan.right].map(({ station }) => station);
    for (const { keys } of plan.things) for (const key of keys) if (key.mode === "hand") used.push(key.station);
    for (const { turnBy } of [...plan.left, ...plan.right]) {
      if (turnBy === null) continue;
      assert.ok(own.stations[turnBy], `${name}: no station "${turnBy}" to turn by`);
      assert.ok(!plan.reach.includes(turnBy), `${name}: the gun is not held for "${turnBy}", no hand goes there`);
    }
    for (const station of used) assert.ok(known.has(station) || isPouch(station), `${name}: no station "${station}"`);
  }
});

test("the Tally's magazine is in the fist from the well to the pouch and back", () => {
  const { stations } = GUN_RELOADS.tally;
  // From the side: a palm under the floor plate leaves the fingers beside or in the short magazine.
  assert.ok(stations.mag.palm.palm[0] < -0.9 && Math.abs(stations.mag.palm.palm[1]) < 0.3);
  for (const [name, plan] of all()) {
    if (name.startsWith("tally ") && (plan.kind === "empty" || plan.kind === "tactical")) {
      const magazine = plan.things.find(({ node }) => node === MAG);
      let carried = 0;
      for (let i = 0; i <= 1000; i += 1) {
        const t = i / 1000;
        evalThing(magazine, t, plan.ms);
        const { state } = magazine;
        const hand = handAt(plan.left, t);
        const holds = hand.from === hand.to && hand.to === "mag";
        const moved = state.mode === "track" && Math.hypot(state.x, state.y, state.z) > 1e-6;
        if (moved) assert.ok(holds, `${name}: the magazine moves without the hand at ${t}`);
        if (state.mode !== "hand") continue;
        carried += 1;
        assert.ok(holds || hand.way?.fingers === stations.mag.fingers, `${name}: the fingers let go of the magazine at ${t}`);
      }
      assert.ok(carried > 100, name);
    }
    for (const { way } of [...plan.left, ...plan.right]) if (way) assert.ok(way.until > 0 && way.until <= 1, name);
  }
});

test("hand moves follow one another and every time is in the plan", () => {
  for (const [name, plan] of all()) {
    for (const moves of [plan.left, plan.right]) {
      moves.forEach(({ from, to }, i) => {
        assert.ok(from <= to + 1e-9 && to <= 1 + 1e-9, `${name}: move ${i}`);
        if (i > 0) assert.ok(moves[i - 1].to <= from + 1e-9, `${name}: move ${i} begins before the last one is done`);
      });
    }
    for (const { t } of plan.cues) assert.ok(t >= 0 && t <= 1, `${name}: a sound at ${t}`);
  }
});

test("every sound of a plan has a file", () => {
  const SOUNDS = new URL("../public/assets/audio/weapons/", import.meta.url);
  const read = (folder) => JSON.parse(readFileSync(new URL("reload.json", folder), "utf8"));
  const filesOf = (id) => {
    const own = new URL(`${id}/`, SOUNDS);
    const family = new URL(`reload/${read(own).family}/`, SOUNDS);
    const cues = {};
    for (const folder of [family, own]) {
      for (const [cue, { files }] of Object.entries(read(folder).cues ?? {})) cues[cue] = files.map((file) => new URL(file, folder));
    }
    return cues;
  };
  const files = Object.fromEntries(WEAPON_IDS.map((id) => [id, filesOf(id)]));
  for (const [name, plan] of all()) {
    for (const { cue } of plan.cues) {
      const found = files[name.split(" ")[0]][cue];
      assert.ok(found?.length > 0 && found.every((file) => existsSync(file)), `${name}: ${cue}`);
    }
  }
});

test("the rounds count at 50 to 75% of a reload with one magazine", () => {
  for (const [name, plan, gun] of all()) {
    if (plan.kind !== "empty" && plan.kind !== "tactical") {
      assert.equal(plan.seats.length, 0, name);
      continue;
    }
    if (gun.reloadRoundMs) continue;
    assert.equal(plan.seats.length, 1, name);
    assert.ok(plan.seats[0] >= 0.5 && plan.seats[0] <= 0.75, `${name}: ${plan.seats[0]}`);
  }
});

test("bolt, handle, slide and pump are worked once at most, and only when the gun was empty", () => {
  for (const [name, plan] of all()) {
    for (const part of ["bolt", "pump"]) {
      const keys = plan.parts[part];
      const count = pulls(keys);
      if (plan.kind === "tactical") assert.equal(keys.some(({ v }) => v > 0), false, `${name}: ${part}`);
      else assert.ok(count <= 1, `${name}: ${part} is worked ${count} times`);
    }
  }
});

test("what a stopped reload leaves to do is the end of the whole one", () => {
  for (const id of WEAPON_IDS) {
    const gun = getWeapon(id);
    const need = { ms: wholeMs(gun, gun.magazine), rounds: gun.magazine, open: false };
    const whole = getPlan(id, "empty", need);
    const rest = getPlan(id, "action", need);
    assert.ok(rest.ms > 0 && rest.ms < whole.ms / 2 + 1, `${id}: ${rest.ms} of ${whole.ms}`);
    // The parts begin as that plan leaves them, and it says so for a gun that stands and waits.
    const at = partsAt(rest, 0, { ...PARTS_AT_REST });
    for (const part of Object.keys(PARTS_AT_REST)) assert.ok(Math.abs(at[part] - rest.start[part]) < 1e-9, `${id}: ${part}`);
  }
});

test("a reload stopped by a click goes on from where everything stands the same", () => {
  let found = 0;
  for (const [name, plan] of all()) {
    if (!plan.stop) continue;
    found += 1;
    const { after, to: ends } = plan.stop;
    assert.equal(after.length, plan.seats.length, name);
    assert.equal(ends.length, after.length, name);
    for (const [i, from] of after.entries()) {
      const to = ends[i];
      if (from >= to) continue;
      const a = pose();
      const b = pose();
      const w = evalPose(plan.view, from, a) - evalPose(plan.view, to, b);
      assert.ok(Math.abs(w) < 1e-6, name);
      for (const key of Object.keys(NO_POSE)) assert.ok(Math.abs(a[key] - b[key]) < 1e-6, `${name}: ${key} at ${from}`);
      const placeOf = ({ from, to, blend }) => (blend >= 1 - 1e-6 ? to : blend <= 1e-6 ? from : `${from}>${to}`);
      assert.equal(placeOf(handAt(plan.left, from)), placeOf(handAt(plan.left, to)), `${name}: the left hand at ${from}`);
      for (const [part, keys] of Object.entries(plan.parts)) assert.ok(Math.abs(evalScalar(keys, from) - evalScalar(keys, to)) < 1e-6, `${name}: ${part}`);
    }
  }
  assert.ok(found > 0, "the Breach has one");
});

test("a third-person inspect is smaller", () => {
  const most = (keys) => Math.max(...keys.map(({ roll, pitch, yaw }) => Math.max(Math.abs(roll), Math.abs(pitch), Math.abs(yaw))));
  for (const [name, plan] of all()) if (plan.kind === "inspect") assert.ok(most(plan.body) < most(plan.view) * 0.7, name);
});

test("an old magazine flies away while a new one comes, and the right hand works the bolt (the Pike)", () => {
  const plan = GUN_RELOADS.pike.empty({ ms: 2300, rounds: 5, open: false });
  const modesOf = (node) => {
    const track = plan.things.find((other) => other.node === node);
    const modes = [];
    for (let t = 0; t <= 1; t += 0.005) {
      evalThing(track, t, plan.ms);
      if (track.state.mode !== modes.at(-1)) modes.push(track.state.mode);
    }
    return modes;
  };
  assert.deepEqual(modesOf(MAG), ["track", "thrown", "hidden", "track"]);
  assert.deepEqual(modesOf(SPARE), ["hidden", "hand", "track", "hidden"]);
  const [seat] = plan.seats;
  const open = plan.parts.bolt.find((key) => key.v === 1).t;
  assert.equal(handAt(plan.right, open).to, "handle");
  assert.equal(handAt(plan.right, seat).to, GRIP);
  assert.equal(evalScalar(plan.parts.bolt, seat), 1);
  assert.equal(evalScalar(plan.parts.bolt, 1), 0);
});

test("the gun moves through a key that is on its way, stops at one where it turns round, and never goes past one", () => {
  const keys = [0, 10, 30, 30, 5].map((deg, i) => ({ t: i / 4, w: 1, ...held(deg, 0, 0) }));
  const roll = (t) => {
    const out = pose();
    evalPose(keys, t, out);
    return out.roll;
  };
  const speed = (t) => (roll(t + 1e-4) - roll(t - 1e-4)) / 2e-4;
  keys.forEach(({ t, roll: at }) => assert.ok(Math.abs(roll(t) - at) < 1e-9));
  assert.ok(speed(0.25) > 0.5, "it goes on through the second key");
  assert.ok(Math.abs(speed(0.5)) < 0.01 && Math.abs(speed(0.75)) < 0.01, "it rests between two equal keys");
  for (let t = 0; t < 0.5; t += 0.01) assert.ok(roll(t + 0.01) >= roll(t) - 1e-9);
  for (let t = 0; t <= 1; t += 0.01) assert.ok(roll(t) >= -1e-9 && roll(t) <= keys[2].roll + 1e-9);
});

test("a thing that is let go leaves from where it was, and `at` stretches with the plan", () => {
  const out = { at: [0, -0.1, 0.02], turn: [-15, 0, 0] };
  const b = new PlanBuilder("empty", 1000, 2000);
  assert.equal(b.at(500), 0.25);
  assert.equal(b.share(500), 0.5);
  b.view(1, NO_POSE).thing(MAG, 0.2, "track").thing(MAG, 0.4, "track", out).thing(MAG, 0.4, "thrown", { throwBy: [1, 0, 0] }).thing(MAG, 0.6, "hidden");
  const [track] = b.done().things;
  for (const t of [0.4, 0.5, 0.7]) {
    evalThing(track, t, 1000);
    assert.ok(Math.abs(track.state.y + 0.1) < 1e-9, `at ${t}`);
    assert.ok(Math.abs(track.state.turnX + (15 * Math.PI) / 180) < 1e-9);
  }
});

test("a tipped thing turns about its point", () => {
  const rest = [0, 0.01, 0.12];
  const about = [0, 0.06, 0.15];
  const { at, turn } = tipped(-30, about, rest);
  const a = (turn[0] * Math.PI) / 180;
  // The point, seen from the thing, turned and moved with it, has not moved.
  const [y, z] = [about[1] - rest[1], about[2] - rest[2]];
  assert.ok(Math.abs(rest[1] + at[1] + y * Math.cos(a) - z * Math.sin(a) - about[1]) < 1e-9);
  assert.ok(Math.abs(rest[2] + at[2] + y * Math.sin(a) + z * Math.cos(a) - about[2]) < 1e-9);
});
