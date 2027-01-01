// The strikes of the karambit on both bodies: which one comes when, that the claw is there at the rules' own time, and that
// nothing in his arms ever jumps, whatever takes over from whatever.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BLOWS, createClawFencer, FIGHTERS } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";

const { getMeleeRow, MELEE, rowIdOf } = await loadModule("/src/game/melee/melee-data.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { CLAW_BLOWS, viewTear } = await loadModule("/src/game/scene/runtime/claw-strikes.ts");
/** Two frame rates may be this far apart in time (seconds), and where the hand is slow in place (metres). */
const APART = { seconds: 0.013, slow: 0.055 };
/** The place of the claw that meets him, on the knife. */
const CLAW = [0, -0.0688, 0.1115];
const DEG = 180 / Math.PI;
/** The numbers a blow goes by. */
const rowOf = (weight, air) => getMeleeRow(rowIdOf(air ? "flying" : "punch", weight, "fantail"));
const { nextMs } = MELEE.knife;
const heavyMs = MELEE.knifeHeavy.nextMs;

async function ready(id, own, rate, before = 0, air = false, meets = "target") {
  const he = await createClawFencer(id, own);
  he.meets = meets;
  let now = he.draw(rate);
  if (air) he.input.grounded = false;
  for (let i = 0; i < before; i += 1) now = he.strike("light", now, rate, nextMs);
  return { he, now };
}
const all = Object.keys(FIGHTERS).flatMap((id) => [1, 0].flatMap((own) => BLOWS.map((blow) => [id, own, ...blow])));

/** In the air at 60 frames a second, as the owner played and liked it on 31 December 2026: so many frames after the press, the right hand and the left one (metres from his eye). */
const LIKED = [
  ["light", "m-noedge", 1, [[3, [0.137, -0.28, -0.324], [-0.24, -0.3, -0.321]], [5, [0.127, -0.288, -0.337], [-0.247, -0.303, -0.317]], [8, [0.084, -0.252, -0.447], [-0.329, -0.334, -0.284]], [15, [0.074, -0.207, -0.485], [-0.319, -0.35, -0.283]], [28, [0.162, -0.396, -0.356], [-0.264, -0.306, -0.34]], [40, [0.205, -0.153, -0.306], [-0.21, -0.221, -0.4]]]],
  ["light", "m-noedge", 0, [[3, [0.135, -0.281, 0.115], [-0.321, -0.1, -0.299]], [5, [0.236, -0.311, -0.123], [-0.334, -0.092, -0.285]], [8, [0.137, -0.33, -0.678], [-0.48, -0.011, -0.122]], [15, [0.131, -0.157, -0.676], [-0.491, -0.028, -0.109]], [28, [0.24, -0.27, -0.348], [-0.456, -0.101, -0.128]], [40, [0.335, -0.156, -0.141], [-0.42, -0.162, -0.14]]]],
  ["light", "f-swat", 1, [[3, [0.135, -0.282, -0.326], [-0.24, -0.3, -0.321]], [5, [0.125, -0.29, -0.341], [-0.247, -0.303, -0.317]], [8, [0.084, -0.262, -0.471], [-0.329, -0.334, -0.284]], [15, [0.073, -0.22, -0.511], [-0.319, -0.351, -0.285]], [28, [0.16, -0.407, -0.374], [-0.264, -0.306, -0.34]], [40, [0.199, -0.16, -0.308], [-0.21, -0.221, -0.4]]]],
  ["light", "f-swat", 0, [[3, [0.132, -0.264, 0.071], [-0.321, -0.1, -0.299]], [5, [0.21, -0.287, -0.16], [-0.334, -0.092, -0.285]], [8, [0.146, -0.327, -0.701], [-0.48, -0.011, -0.122]], [15, [0.144, -0.167, -0.699], [-0.491, -0.028, -0.109]], [28, [0.248, -0.28, -0.364], [-0.456, -0.101, -0.128]], [40, [0.328, -0.163, -0.143], [-0.42, -0.162, -0.14]]]],
  ["heavy", "m-noedge", 1, [[3, [0.168, -0.027, -0.316], [-0.151, -0.121, -0.4]], [5, [0.131, 0.097, -0.326], [-0.14, -0.1, -0.4]], [8, [0.117, 0.141, -0.329], [-0.113, -0.086, -0.454]], [15, [0.076, 0.003, -0.37], [-0.311, -0.288, -0.287]], [28, [0.004, -0.311, -0.279], [-0.301, -0.34, -0.279]], [40, [0.063, -0.233, -0.289], [-0.099, -0.149, -0.38]]]],
  ["heavy", "m-noedge", 0, [[3, [0.324, 0.038, -0.025], [-0.203, -0.077, -0.373]], [5, [0.279, 0.229, 0.103], [-0.16, -0.06, -0.42]], [8, [0.275, 0.296, 0.128], [-0.133, -0.06, -0.487]], [15, [0.118, -0.087, -0.653], [-0.384, -0.183, -0.169]], [28, [-0.016, -0.673, -0.409], [-0.401, -0.2, -0.139]], [40, [0.03, -0.549, -0.407], [-0.2, -0.3, -0.3]]]],
  ["heavy", "f-swat", 1, [[3, [0.165, -0.03, -0.319], [-0.151, -0.121, -0.4]], [5, [0.131, 0.097, -0.328], [-0.14, -0.1, -0.4]], [8, [0.119, 0.141, -0.332], [-0.113, -0.086, -0.454]], [15, [0.102, -0.002, -0.378], [-0.311, -0.288, -0.287]], [28, [0.031, -0.316, -0.288], [-0.301, -0.34, -0.279]], [40, [0.089, -0.235, -0.295], [-0.099, -0.149, -0.38]]]],
  ["heavy", "f-swat", 0, [[3, [0.311, 0.046, -0.045], [-0.203, -0.077, -0.373]], [5, [0.268, 0.249, 0.064], [-0.16, -0.06, -0.42]], [8, [0.262, 0.321, 0.083], [-0.133, -0.06, -0.487]], [15, [0.141, -0.081, -0.669], [-0.384, -0.183, -0.169]], [28, [0.007, -0.676, -0.423], [-0.401, -0.2, -0.139]], [40, [0.054, -0.55, -0.421], [-0.2, -0.3, -0.3]]]],
];

describe("the strikes of the karambit", () => {
  test("three light ones in turn, one heavy, and two of their own in the air", async () => {
    const { he, now } = await ready("m-noedge", 1, 200);
    const seen = [];
    let at = now;
    for (const [weight, ms] of [["light", nextMs], ["light", nextMs], ["light", nextMs], ["light", nextMs], ["heavy", MELEE.knifeHeavy.nextMs]]) {
      at = he.strike(weight, at, 200, ms, () => { if (he.melee.view.active && seen.at(-1) !== he.melee.view.blow) seen.push(he.melee.view.blow); });
    }
    assert.deepEqual(seen, ["slash", "back", "stab", "slash", "hook"]);
    he.input.grounded = false;
    at = he.strike("light", at, 200, MELEE.flying.nextMs + 20);
    assert.equal(he.melee.view.blow, "flying");
    // (One for each jump.)
    he.input.grounded = true;
    for (const to = at + 100; at < to; at += 5) he.step(at, 0.005);
    he.input.grounded = false;
    he.strike("heavy", at, 200, 100);
    assert.equal(he.melee.view.blow, "talon");
  });

  test("every heavy one on the ground is the big slash, and never twice the same", async () => {
    for (const own of [1, 0]) {
      const { he, now } = await ready("m-noedge", own, 200);
      he.meets = "none";
      const ways = [];
      let at = now;
      for (let i = 0; i < 4; i += 1) {
        const way = [];
        at = he.strike("heavy", at, 200, MELEE.knifeHeavy.nextMs, () => way.push(he.tip()));
        assert.equal(he.melee.view.blow, "hook");
        ways.push(way);
      }
      for (let i = 1; i < 4; i += 1) {
        const off = Math.max(...ways[i].map((tip, n) => (ways[i - 1][n] ? tip.distanceTo(ways[i - 1][n]) : 0)));
        assert.ok(off > 0.06, `own ${own}, ${i}: only ${(off * 100).toFixed(1)} cm from the one before`);
      }
    }
  });

  test("one that waited out there for him goes on once it has struck him", () => {
    const melee = new Melee();
    melee.inEmptyHand = "fantail";
    melee.press(1000, "heavy");
    let landedAt = 0;
    let phase = 0;
    for (let now = 1000; now < 1900; now += 5) {
      melee.step({ armed: false, free: true, inAir: true }, now, () => now >= 1380, () => now < 1380);
      if (melee.view.landed && !landedAt) [landedAt, phase] = [now, melee.view.phase];
    }
    assert.ok(landedAt >= 1380 && landedAt < 1400, `struck at ${landedAt}`);
    assert.ok(melee.view.phase > phase + 0.4, `${phase.toFixed(2)} to ${melee.view.phase.toFixed(2)}`);
  });

  test("the claw is there when the rules say so, for every pair of eyes, and a changed time takes it along", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      for (const landMs of [0, 40]) {
        const row = MELEE[rowIdOf(air ? "flying" : "punch", weight, "fantail")];
        const was = row.landMs;
        const { he, now } = await ready(id, own, 200, before, air);
        try {
          row.landMs += landMs;
          const what = `${id}, own ${own}, ${blow}`;
          he.strike(weight, now, 200, row.landMs + 1);
          assert.equal(he.melee.view.blow, blow);
          const claw = he.on(CLAW);
          const aim = he.aim.clone().sub(he.body.eye);
          // (As he sees it, it is nearer than what it meets, but before the same place of the picture.)
          if (own) assert.ok(claw.angleTo(aim) * DEG < 3.5, `${what}: ${(claw.angleTo(aim) * DEG).toFixed(1)} degrees beside it`);
          else assert.ok(claw.distanceTo(aim.clampLength(0, 0.88)) < 0.07, `${what}: ${claw.distanceTo(aim).toFixed(3)} m from it`);
        } finally {
          row.landMs = was;
        }
      }
    }
  });

  test("it stands in what it struck, longer in a heavy one, and goes on through the air", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      const ways = {};
      for (const meets of ["target", "none"]) {
        const { he, now } = await ready(id, own, 200, before, air, meets);
        const { landMs } = rowOf(weight, air);
        let from = null;
        he.strike(weight, now, 200, landMs + 60, (ms) => { if (ms >= landMs && !from) from = he.joint("hand"); });
        ways[meets] = he.joint("hand").distanceTo(from);
      }
      // (The arm of the light one in the air is out as far as it goes, and stands there on purpose.)
      if (blow === "flying") {
        assert.ok(ways.none < 0.12 && ways.target < 0.12, `${id}, own ${own}: ${ways.target.toFixed(3)} and ${ways.none.toFixed(3)} m on`);
        continue;
      }
      assert.ok(ways.none > 0.1, `${id}, own ${own}, ${blow}: ${ways.none.toFixed(3)} m on through the air`);
      assert.ok(ways.target < ways.none * (weight === "heavy" ? 0.45 : 0.85), `${id}, own ${own}, ${blow}: ${ways.target.toFixed(3)} m in him, ${ways.none.toFixed(3)} through the air`);
    }
  });

  test("the two in the air go the ways the owner likes, for him and for the others", async () => {
    for (const [weight, id, own, places] of LIKED) {
      const { he } = await ready(id, own, 120, 0, false, "none");
      let speed = 0;
      for (let frame = 0; frame <= 58; frame += 1) {
        speed += (3 - speed) * (1 - Math.exp(-1 / 60 / 0.08));
        Object.assign(he.input, { grounded: false, verticalSpeed: 2, velocityForward: speed });
        if (frame === 18) he.melee.press(1200 + 1000 + (frame * 1000) / 60, weight);
        he.step(1200 + 1000 + (frame * 1000) / 60, 1 / 60);
        for (const [, ...hands] of places.filter(([at]) => at === frame - 18)) {
          hands.forEach((at, i) => {
            const off = he.joint("hand", ["right", "left"][i]).distanceTo({ x: at[0], y: at[1], z: at[2] });
            assert.ok(off < 0.01, `${id}, own ${own}, ${weight}: the ${["right", "left"][i]} hand after ${frame - 18} frames is ${(off * 100).toFixed(1)} cm off`);
          });
        }
      }
    }
  });

  test("the elbow stays out of his picture, and no wrist breaks", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      for (const meets of ["target", "none"]) {
        const { he, now } = await ready(id, own, 200, before, air, meets);
        he.strike(weight, now, 200, 1100, (ms) => {
          const what = `${id}, own ${own}, ${blow}, ${meets}, after ${Math.round(ms)} ms`;
          const bend = he.bend();
          // (The hold at rest has the most of it; a hand bends by about 75.)
          assert.ok(bend < (own ? 60 : 71), `${what}: the wrist bent by ${bend.toFixed(0)} degrees`);
          // Between two places the arm comes in or goes out: there it is on its way past the edge.
          const { x, y, z } = he.joint("fore");
          if (own && z < -0.1) assert.ok(Math.max(Math.abs(x / z) / 0.83, Math.abs(y / z) / 0.466) > 0.9, `${what}: the elbow is in the picture`);
        });
      }
    }
  });

  test("the boards open for it, all the way for a heavy one, and clap shut once", async () => {
    for (const [, , blow, weight, before, air] of all.filter(([id, own]) => id === "m-noedge" && own)) {
      const { he, now } = await ready("m-noedge", 1, 200, before, air);
      he.sounds.length = 0;
      let most = 0;
      he.strike(weight, now, 200, 1200, () => { most = Math.max(most, he.hand.out.opens); });
      assert.ok(Math.abs(most - CLAW_BLOWS[blow].opens) < 0.03, `${blow}: open by ${most.toFixed(2)}`);
      assert.equal(he.sounds.filter((sound) => sound === "clap").length, 1, blow);
    }
  });

  test("only a heavy one that struck tears the view along, and gives it back", async () => {
    for (const [weight, meets, tears] of [["heavy", "target", true], ["heavy", "none", false], ["light", "target", false]]) {
      const { he, now } = await ready("m-noedge", 1, 200, 0, false, meets);
      let most = 0;
      let last = 0;
      he.strike(weight, now, 200, 840, () => {
        last = viewTear(he.melee.view, he.melee.row);
        most = Math.max(most, last);
      });
      assert.equal(most > 0.9, tears, `${weight} at ${meets}: ${most.toFixed(2)}`);
      assert.ok(last < 0.05);
    }
  });
});

describe("he can follow the hand", () => {
  const { landMs } = MELEE.knife;
  /** Where on his picture, from its left and upper edge (0-1). */
  const onPicture = ({ x, y, z }) => (z > -0.02 ? [9, 9] : [0.5 - x / z / 0.83 / 2, 0.5 + y / z / 0.466 / 2]);
  const isIn = (at, over = 0) => onPicture(at).every((share) => share > -over && share < 1 + over);
  /** Speed ahead, sprint, crouch, slides. */
  const GOES = { stands: [0, 0, 0], runs: [8.5, 1, 0], crouches: [0, 0, 1], slides: [8, 0, 1, true] };
  const THREE_IN_A_ROW = (from) => [[from, "light"], [from + nextMs, "light"], [from + nextMs * 2, "light"], [from + nextMs * 3, "heavy"]];
  /** What he does before it, and which look comes first. */
  const CUTS = {
    "from rest": [THREE_IN_A_ROW(0)],
    "clicked early": [[[0, "light"], [nextMs - 130, "light"], [nextMs * 2 - 160, "light"], [nextMs * 3 - 140, "heavy"], [nextMs * 3 + heavyMs - 100, "light"]]],
    "out of the first look": [[[0, "look"], ...THREE_IN_A_ROW(900)], 0],
    "out of the second look": [[[0, "look"], ...THREE_IN_A_ROW(900)], 1],
    "out of the third look": [[[0, "look"], ...THREE_IN_A_ROW(900)], 2],
    "late in a look": [[[0, "look"], ...THREE_IN_A_ROW(2500)], 2],
    "out of a draw": [[[0, "gun"], [500, "knife"], ...THREE_IN_A_ROW(750)]],
    "out of a crouch": [[[0, "crouches"], ...THREE_IN_A_ROW(700)]],
    "out of a slide": [[[0, "slides"], ...THREE_IN_A_ROW(700)]],
    "out of a run": [[[0, "runs"], ...THREE_IN_A_ROW(900)]],
    "in the air": [[[0, "jump"], [100, "light"]]],
    "the heavy one in the air": [[[0, "jump"], [100, "heavy"]]],
  };

  for (const [name, [does, looks = 0]] of Object.entries(CUTS)) {
    test(`${name}: outside the cut the right hand goes no further than about 10 cm in a frame`, async () => {
      for (const id of Object.keys(FIGHTERS)) {
        for (const rate of [60, 144]) {
          for (const meets of ["none", "target"]) {
            const { he, now: from } = await ready(id, 1, rate, 0, false, meets);
            he.state.row.looks = looks;
            const todo = [...does];
            let [way, speed, last, cuts] = [GOES.stands, 0, null, 0];
            for (let ms = 0; ms < does.at(-1)[0] + 1000; ms += 1000 / rate) {
              while (todo.length > 0 && ms >= todo[0][0] - 1e-6) {
                const [, what] = todo.shift();
                if (GOES[what]) way = GOES[what];
                else ({ look: () => he.state.ask(), ...DOES })[what](he, from + ms);
              }
              const share = 1 - Math.exp(-1 / rate / 0.08);
              speed += (way[0] - speed) * share;
              he.input.velocityForward = speed;
              he.input.sprint += (way[1] - he.input.sprint) * share;
              he.input.crouch += (way[2] - he.input.crouch) * share;
              he.input.sliding = way[3] ?? false;
              he.step(from + ms, 1 / rate);
              const at = he.joint("hand");
              const { active, blow } = he.melee.view;
              if (active) {
                const { row } = he.melee;
                const since = from + ms - he.melee.startedAt;
                // From where it sets off until it has passed him, with its stop in him.
                const through = CLAW_BLOWS[blow].after[0].ms + (meets === "none" ? 12 : 100);
                const isCut = since > row.landMs * (blow === "hook" ? 0.78 : 0.66) && since < row.landMs + through;
                const step = last ? (last.distanceTo(at) * 100 * rate) / 60 : 0;
                cuts += isCut ? 1 : 0;
                // (The light one in the air is as he likes it: it comes home a little faster.)
                const most = isCut ? 16 : blow === "flying" ? 14 : 10;
                assert.ok(step < most, `${id}, ${rate} fps, ${meets}: ${blow} after ${Math.round(since)} ms, ${step.toFixed(1)} cm`);
              }
              last = at;
            }
            assert.ok(cuts > 0);
          }
        }
      }
    });
  }

  test("a light one: back inside the picture, a short stop, the cut in five places, and it stands there big before it goes home", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const [blow, before] of [["slash", 0], ["back", 1], ["stab", 2]]) {
        const { he, now } = await ready(id, 1, 60, before, false, "none");
        const seen = [];
        // Straight ahead, at nobody.
        he.aim.y = he.body.eye.y;
        he.strike("light", now, 60, MELEE.knife.wholeMs, (ms) => seen.push({ ms, hand: he.joint("hand"), fist: he.joint("hand").lerp(he.on([0, 0, 0]), 0.6), left: he.joint("hand", "left"), tip: he.tip() }));
        assert.equal(he.melee.view.blow, blow);
        const what = `${id}, ${blow}`;
        const paces = seen.map(({ hand }, i) => (i ? hand.distanceTo(seen[i - 1].hand) * 100 : 0));
        const during = (from, to) => seen.map((at, i) => ({ ...at, pace: paces[i] })).filter(({ ms }) => ms >= from && ms <= to);
        // Knife or hand is in the picture in every frame of it.
        for (const { ms, hand, tip } of seen) assert.ok(isIn(tip) || isIn(hand, 0.05), `${what}: neither hand nor knife after ${Math.round(ms)} ms`);
        // Back over several frames, slower at both ends, and nearly still before the cut.
        const wind = during(1, landMs * 0.62);
        assert.ok(wind.filter(({ pace }) => pace > 1).length >= 5, `${what}: ${wind.map(({ pace }) => pace.toFixed(1))}`);
        assert.ok(wind[0].pace < 4, `${what}: it sets off with ${wind[0].pace.toFixed(1)} cm`);
        assert.ok(Math.min(...during(landMs * 0.55, landMs * 0.75).map(({ pace }) => pace)) < 2.6, `${what}: no stop before the cut`);
        // The cut: at least five places of the picture, all apart.
        const cut = during(landMs * 0.66, landMs + 60).filter(({ pace }) => pace > 2.5);
        assert.ok(cut.length >= 5, `${what}: the cut has ${cut.length} places`);
        // Seen, not only measured: outside the cut the fist never goes further than its own width in a frame, and the open hand little more (shares of the picture's width).
        const goes = (key, i) => Math.hypot(...onPicture(seen[i][key]).map((at, n) => (at - onPicture(seen[i - 1][key])[n]) * (n ? 9 / 16 : 1)));
        for (let i = 1; i < seen.length; i += 1) {
          const { ms } = seen[i];
          if (ms > landMs * 0.75 && ms < landMs + CLAW_BLOWS[blow].after[0].ms + 20) continue;
          assert.ok(goes("fist", i) < 0.11, `${what}: the fist goes ${(goes("fist", i) * 100).toFixed(1)}% of the picture after ${Math.round(ms)} ms`);
          if (ms < landMs * 0.75) assert.ok(goes("left", i) < 0.13, `${what}: the left hand goes ${(goes("left", i) * 100).toFixed(1)}% of the picture after ${Math.round(ms)} ms`);
        }
        // It stands for 80 ms or more, and is in the picture there.
        const stands = during(landMs + 30, landMs + CLAW_BLOWS[blow].home[0] + 20).filter(({ pace }) => pace < 1.6);
        assert.ok(stands.length >= 5, `${what}: it stands for ${stands.length} frames`);
        assert.ok(stands.every(({ tip }) => isIn(tip)), `${what}: it stands outside the picture`);
      }
    }
  });

  test("both hands go a long way over the picture, and the big slash the furthest", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const went = {};
      for (const [blow, before, weight] of [["slash", 0, "light"], ["back", 1, "light"], ["stab", 2, "light"], ["hook", 0, "heavy"]]) {
        const { he, now } = await ready(id, 1, 60, before, false, "none");
        he.aim.y = he.body.eye.y;
        const way = { right: 0, left: 0, xs: [] };
        let last = null;
        he.strike(weight, now, 60, weight === "heavy" ? MELEE.knifeHeavy.wholeMs : MELEE.knife.wholeMs, () => {
          const at = { right: he.joint("hand").lerp(he.on([0, 0, 0]), 0.6), left: he.joint("hand", "left") };
          for (const side of ["right", "left"]) if (last) way[side] += at[side].distanceTo(last[side]);
          way.xs.push(onPicture(at.right)[0]);
          last = at;
        });
        went[blow] = { ...way, across: Math.max(...way.xs) - Math.min(...way.xs) };
        const what = `${id}, ${blow}: ${way.right.toFixed(2)} m, the left hand ${way.left.toFixed(2)} m, ${Math.round(went[blow].across * 100)}% of the picture`;
        assert.ok(way.right > 1.1 && way.left > 0.55, what);
        assert.ok(went[blow].across > (blow === "stab" ? 0.55 : 0.7), what);
      }
      for (const blow of ["slash", "back", "stab"]) assert.ok(went.hook.right > went[blow].right + 0.05, `${id}: the big one ${went.hook.right.toFixed(2)} m, ${blow} ${went[blow].right.toFixed(2)} m`);
    }
  });

  test("pressed again, the next one goes on from where the hand is: it never rests in between", async () => {
    const { he, now } = await ready("m-noedge", 1, 60, 0, false, "none");
    const rest = he.joint("hand");
    let [at, least] = [now, Infinity];
    const out = () => { least = Math.min(least, he.joint("hand").distanceTo(rest)); };
    for (let i = 0; i < 4; i += 1) {
      // Clicked 180 ms before it can: from there until the next one is on its way the hand goes half the way home at most.
      at = he.strike("light", at, 60, nextMs - 180, (ms) => { if (i > 0 && ms < 210) out(); });
      if (i < 3) {
        he.melee.press(at);
        for (const to = at + 180; at < to - 1e-6; at += 1000 / 60) {
          he.step(at, 1 / 60);
          out();
        }
      }
    }
    assert.ok(least > 0.06, `${(least * 100).toFixed(1)} cm from its rest`);
  });

  test("the view leans by at most 5 degrees, comes back, and both feet stay where they are, also when it is cut", async () => {
    const legs = (he) => ["LeftFoot", "RightFoot", "LeftToeBase", "RightToeBase", "RightLeg", "LeftLeg"].map((name) => he.bone(name));
    for (const own of [1, 0]) {
      for (const [weight, cutAt] of [["light", 0], ["heavy", 0], ["heavy", 300], ["heavy", 420], ["light", 210]]) {
        const { he, now } = await ready("m-noedge", own, 500);
        const stood = legs(he);
        let [last, most] = [null, 0];
        he.strike(weight, now, 500, 1300, (ms) => {
          if (cutAt && ms >= cutAt) he.has = false;
          most = Math.max(most, Math.abs(he.trunk.cue.view));
          const at = legs(he);
          at.forEach((place, i) => {
            const step = last ? place.distanceTo(last[i]) : 0;
            assert.ok(step < 0.02, `own ${own}, ${weight} cut at ${cutAt}: a leg went ${(step * 100).toFixed(1)} cm in 2 ms after ${Math.round(ms)} ms`);
          });
          // Nobody kicks: no foot comes up to him any more.
          assert.ok(at[1].y - stood[1].y < 0.12, `own ${own}, ${weight}: the right foot is up by ${(at[1].y - stood[1].y).toFixed(2)} m`);
          last = at;
        });
        assert.ok(most <= 5 / DEG && Math.abs(he.trunk.cue.view) < 1e-3, `${weight}: ${(most * DEG).toFixed(1)} degrees`);
      }
    }
  });
});

/** What happens at what time (ms). */
const JOINS = {
  "light after light": [[0, "light"], [nextMs, "light"], [nextMs * 2, "light"], [nextMs * 3, "light"]],
  "light into heavy and back": [[0, "light"], [nextMs, "heavy"], [nextMs + heavyMs, "light"], [nextMs * 2 + heavyMs, "heavy"]],
  "pressed early": [[0, "light"], [nextMs - 200, "light"], [nextMs * 2 - 160, "heavy"]],
  "heavy after heavy, and light ones": [[0, "heavy"], [heavyMs, "heavy"], [heavyMs * 2, "light"]],
  "a gun drawn just before the heavy one lands": [[0, "heavy"], [400, "gun"]],
  "out of a trick": [[0, "trick"], [333, "light"], [1100, "trick"], [1250, "heavy"]],
  "into a trick": [[0, "light"], [nextMs + 5, "trick"]],
  "a gun drawn at 60 ms": [[0, "light"], [60, "gun"]],
  "a gun drawn in the cut": [[0, "light"], [240, "gun"]],
  "a gun drawn as it stands": [[0, "light"], [430, "gun"]],
  "a gun drawn at the ear": [[0, "heavy"], [90, "gun"]],
  "a gun drawn out of him": [[0, "heavy"], [560, "gun"]],
  "a landing": [[0, "jump"], [50, "light"], [220, "land"]],
  "a landing with both knees up": [[0, "jump"], [50, "heavy"], [330, "land"]],
  "a climb": [[0, "heavy"], [250, "busy"], [700, "free"], [900, "light"]],
};
const DOES = {
  light: (he, now) => he.melee.press(now, "light"), heavy: (he, now) => he.melee.press(now, "heavy"), trick: (he) => he.state.ask(),
  gun: (he) => { he.has = false; }, jump: (he) => { he.input.grounded = false; }, land: (he) => { he.input.grounded = true; },
  knife: (he) => { he.has = true; },
  busy: (he) => { he.free = false; }, free: (he) => { he.free = true; },
};
/** Plays it, and gives every joint in every frame. */
async function play(id, own, meets, rate, does, ms, each) {
  const { he, now: from } = await ready(id, own, rate, 0, false, meets);
  const todo = [...does];
  for (let now = from; now < from + ms; now += 1000 / rate) {
    while (todo.length > 0 && now - from >= todo[0][0] - 1e-6) DOES[todo.shift()[1]](he, now);
    he.step(now, 1 / rate);
    each(he, now - from);
  }
}

describe("one strike of the karambit into the next", () => {
  for (const [name, does] of Object.entries(JOINS)) {
    test(`${name}: neither hand, elbow nor claw jumps`, async () => {
      for (const own of [1, 0]) {
        for (const meets of ["target", "none"]) {
          // In steps of 2 ms a jump cannot pass for speed.
          let last = null;
          await play("m-noedge", own, meets, 500, does, Math.max(2100, does.at(-1)[0] + 900), (he, ms) => {
            const now = { hand: he.joint("hand"), elbow: he.joint("fore") };
            if (he.has) {
              now.claw = he.tip();
              now.left = he.joint("hand", "left");
            }
            for (const key of Object.keys(now)) {
              const way = last?.[key] && now[key].distanceTo(last[key]);
              // (His own elbow swings round 20 cm under the edge of the picture while the hand crosses all of it.)
              assert.ok(!(way > (own ? (key === "elbow" ? 0.049 : 0.037) : 0.056)), `own ${own}, ${meets}, ${key} after ${Math.round(ms)} ms: ${(way * 100).toFixed(1)} cm in 2 ms`);
            }
            last = now;
          });
        }
      }
    });
  }

  test("wherever it meets him, no elbow flips and no hand jumps to another place", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      for (const [x, y, z] of [[-0.15, 0.35, -0.45], [-0.15, 0.15, -1], [0.15, 0.15, -0.8], [0.12, -0.3, -0.45]]) {
        const { he, now } = await ready(id, own, 500, before, air);
        he.aim.set(x, he.body.eye.y + y, z);
        let last = null;
        let was = null;
        he.strike(weight, now, 500, 1100, (ms) => {
          const at = { hand: he.joint("hand"), elbow: he.joint("fore") };
          const ways = {};
          for (const key of Object.keys(at)) {
            ways[key] = last && at[key].clone().sub(last[key]);
            const more = was?.[key] && ways[key].distanceTo(was[key]);
            assert.ok(!(more > 0.026), `${id}, own ${own}, ${blow} at ${x}, ${y}, ${z}: the ${key} after ${Math.round(ms)} ms, ${(more * 100).toFixed(1)} cm more in 2 ms`);
          }
          [last, was] = [at, ways];
        });
      }
    }
  });

  test("after a hit at the throat the elbow goes down out of his picture", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const { he, now } = await ready(id, 1, 200);
      he.aim.set(0, he.body.eye.y, -0.75);
      he.strike("light", now, 200, MELEE.knife.wholeMs, (ms) => {
        const { x, y, z } = he.joint("fore");
        if (ms > MELEE.knife.landMs + 98 && ms < MELEE.knife.landMs + 220) assert.ok(Math.max(Math.abs(x / z) / 0.83, -y / Math.abs(z) / 0.466) > 0.9, `${id} after ${Math.round(ms)} ms: the elbow is in the picture`);
      });
    }
  });

  test("a knife the hand lets go of for a gun spins on the way it set off, whenever that comes", async () => {
    for (const does of [[[0, "light"], [253, "gun"]], [[0, "light"], [207, "gun"]], [[0, "light"], [365, "gun"]], [[0, "light"], [440, "gun"]], [[0, "light"], [620, "gun"]], [[0, "heavy"], [92, "gun"]], [[0, "jump"], [0, "light"], [345, "gun"]]]) {
      let last = null;
      await play("m-noedge", 1, "none", 500, does, 900, (he, ms) => {
        const tip = he.knife.model.root.visible ? he.tip() : null;
        const way = last && tip && tip.distanceTo(last);
        assert.ok(!(way > 0.034), `${JSON.stringify(does)}: ${(way * 100).toFixed(1)} cm in 2 ms after ${Math.round(ms)} ms`);
        last = tip;
      });
    }
  });

  test("it is the same strike at 60 and at 200 frames a second", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        const ways = {};
        for (const rate of [60, 200]) {
          ways[rate] = [];
          let last = null;
          // (Every 50 ms both have a frame.)
          await play(id, own, "target", rate, [[0, "light"], [nextMs, "light"], [nextMs * 2, "heavy"]], 2900, (he, ms) => {
            const at = he.joint("hand");
            if (Math.abs(ms / 50 - Math.round(ms / 50)) < 1e-4) ways[rate].push(Object.assign(at.clone(), { speed: last ? at.distanceTo(last) * rate : 0 }));
            last = at;
          });
        }
        assert.ok(ways[200].length > 30);
        ways[60].slice(0, ways[200].length).forEach((at, i) => {
          const off = at.distanceTo(ways[200][i]);
          assert.ok(off < Math.max(APART.slow, APART.seconds * Math.max(at.speed, ways[200][i].speed)), `${id}, own ${own}, after ${i * 50} ms: ${(off * 100).toFixed(1)} cm apart`);
        });
      }
    }
  });
});
