import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { playCleanly, roundSplits } from "../scripts/moves/clean-run.mjs";

const { MOVEMENT_MAPS, getMovementMap, getNextMap } = await loadModule("/src/sim/maps/moves/index.ts");
const { medalFor } = await loadModule("/src/sim/maps/moves/movement-map.ts");
const { MOVES_RULES } = await loadModule("/src/sim/maps/moves/moves-run.ts");
const { createPathSample, LONGEST_PATH_S, PATH_HZ, PATH_TICKS, RunPath } = await loadModule("/src/sim/maps/moves/run-path.ts");
const { getCleanRun, getGhostPath } = await loadModule("/src/game/moves/ghost-choice.ts");
const { emptyMoves, withRun } = await loadModule("/src/game/moves/moves-data.ts");
const { LEG_TIPS, tipParts, wantsTip } = await loadModule("/src/game/moves/leg-tips.ts");
const { worstLeg } = await loadModule("/src/game/moves/work-on.ts");
const cleanRuns = (await import("../src/sim/maps/moves/clean-runs.json", { with: { type: "json" } })).default;

const state = (x, y, z, mode = "ground", crouched = false) => ({ x, y, z, mode, crouched });
const INLET = getMovementMap("inlet");

/** One sample for every row, as the ticks of a run write them. */
function pathOf(rows) {
  const path = new RunPath();
  for (const { at, yaw = 0, placed = false } of rows) {
    if (placed) path.place();
    for (let tick = 0; tick < PATH_TICKS; tick += 1) path.record(at, yaw);
  }
  return path;
}

describe("the way of a run", () => {
  test("twenty places a second, and the text gives them back to the centimeter", () => {
    const rows = Array.from({ length: 60 }, (_, i) => ({
      at: state(i * 0.31 - 4, Math.sin(i / 5), -i * 0.27, ["ground", "slide", "air", "wall", "over"][i % 5], i % 3 === 0), yaw: i / 7, placed: i === 30,
    }));
    const path = pathOf(rows);
    assert.equal(path.count, 60);
    assert.equal(path.seconds, 59 / PATH_HZ);
    const text = path.encode();
    assert.match(text, /^[\w-]+$/);
    const again = RunPath.decode(text);
    assert.equal(again.encode(), text);
    const out = createPathSample();
    rows.forEach(({ at, yaw }, i) => {
      // At a sample itself, not on the way to the one he was put to.
      if (i === rows.length - 1) return;
      assert.ok(again.at(i / PATH_HZ, out));
      assert.ok(Math.hypot(out.x - at.x, out.y - at.y, out.z - at.z) < 0.01, `${i}`);
      assert.ok(Math.abs(Math.sin(out.yaw - yaw)) < 0.01);
      assert.equal(out.mode, at.mode);
      assert.equal(out.crouched, at.crouched);
    });
    assert.equal(again.at(-0.01, out), false);
    assert.equal(again.at(3, out), false);
  });

  test("put back to a checkpoint he does not fly there", () => {
    const path = pathOf([{ at: state(0, 0, 0) }, { at: state(1, 0, 0) }, { at: state(-20, 0, 0), placed: true }, { at: state(-20, 0, 0) }]);
    const out = createPathSample();
    path.at(1.5 / PATH_HZ, out);
    assert.equal(out.x, 1);
    assert.equal(out.vx, 0);
    path.at(2 / PATH_HZ, out);
    assert.equal(out.x, -20);
    assert.ok(out.placed);
  });

  test("what is no way is none", () => {
    for (const text of [null, 7, "", "A", "AAAAA", "AAAAA?", "AAAAAAAAA", "gggg"]) assert.equal(RunPath.decode(text), null, `${text}`);
  });

  test("a very long run is cut and then has no ghost", () => {
    const path = new RunPath();
    for (let tick = 0; tick <= (LONGEST_PATH_S + 1) * PATH_HZ * PATH_TICKS; tick += 1) path.record(state(0, 0, 0), 0);
    assert.ok(path.isCut);
    assert.ok(path.encode().length < 30_000);
  });
});

describe("the clean run of every map", () => {
  for (const map of MOVEMENT_MAPS) {
    test(`${map.name}: it is of this map, and played again it is the same (else: node scripts/moves/make-clean-runs.mjs)`, () => {
      const kept = cleanRuns[map.id];
      assert.ok(getCleanRun(map), "of this version of the map and the rules");
      const run = playCleanly(map, kept.seed);
      assert.ok(run.done && run.falls === 0);
      assert.deepEqual(roundSplits(run.splits), kept.splitsS);
      assert.equal(run.path.encode(), kept.path);
    });

    test(`${map.name}: it goes from the start to the finish and is good for gold`, () => {
      const { splitsS, path } = getCleanRun(map);
      assert.equal(splitsS.length, map.gates.length - 1);
      assert.equal(medalFor(map, splitsS.at(-1)), "gold");
      const way = RunPath.decode(path);
      assert.ok(Math.abs(way.seconds - splitsS.at(-1)) < 0.1);
      const out = createPathSample();
      splitsS.forEach((s, i) => {
        way.at(Math.min(s, way.seconds), out);
        const gate = map.gates[i + 1];
        const beside = Math.max(gate.minX - out.x, out.x - gate.maxX, gate.minZ - out.z, out.z - gate.maxZ);
        assert.ok(beside < 0.8, `${gate.name}: ${beside.toFixed(2)} m beside it`);
      });
    });
  }

  test("a map that has changed has none", () => {
    assert.equal(getCleanRun({ ...INLET, version: INLET.version + 1 }), null);
  });

  test("whom he races: nobody, his own best run, or the clean one", () => {
    const own = pathOf([{ at: state(0, 0, 0) }, { at: state(1, 0, 0) }]).encode();
    const data = withRun(emptyMoves(), INLET, { map: "inlet", splitsS: [5, 9, 13, 18, 22], falls: 0, at: 1, path: own });
    assert.equal(getGhostPath("off", INLET, data), null);
    assert.equal(getGhostPath("best", INLET, emptyMoves()), null);
    assert.equal(getGhostPath("best", INLET, data).encode(), own);
    assert.equal(getGhostPath("maker", INLET, data).encode(), cleanRuns.inlet.path);
    assert.equal(cleanRuns.inlet.rules, MOVES_RULES);
  });
});

describe("what one is told on a movement map", () => {
  test("every leg has its move, and names only keys there are", () => {
    for (const map of MOVEMENT_MAPS) {
      const tips = LEG_TIPS[map.id];
      assert.equal(tips.length, map.gates.length - 1, map.name);
      for (const { text, stick, touch } of tips) {
        for (const line of [text, stick, touch]) {
          if (!line) continue;
          assert.ok(line.length <= 110, line);
          for (const part of tipParts(line)) if (typeof part !== "string") assert.ok(["sprint", "jump", "crouch", "moveForward"].includes(part.action), line);
        }
        // A thumb on a stick has no key for it.
        assert.ok(!text.includes("[moveForward]") || stick, text);
        assert.ok(![stick, touch].some((line) => line?.includes("[moveForward]")));
      }
    }
    assert.deepEqual(tipParts("Hold [sprint] now"), ["Hold ", { action: "sprint" }, " now"]);
  });

  test("on the easy map until he has been to the end, elsewhere after two falls", () => {
    assert.ok(wantsTip(true, false, 0));
    assert.ok(!wantsTip(true, true, 1));
    assert.ok(!wantsTip(false, false, 1));
    assert.ok(wantsTip(false, true, 2));
  });

  test("the leg with the most to give, only when it is worth a word", () => {
    assert.deepEqual(worstLeg([4, 10, 12], [3.5, 7, 9]), { leg: 1, lostS: 2.5 });
    assert.equal(worstLeg([3.6, 7.2], [3.5, 7]), null);
    assert.equal(worstLeg([3, 7], undefined), null);
    assert.equal(worstLeg([3, 7], [3]), null);
  });

  test("the next map: one after the other, and round again", () => {
    const seen = new Set();
    let map = MOVEMENT_MAPS[0];
    for (let i = 0; i < MOVEMENT_MAPS.length; i += 1) { seen.add(map.id); map = getNextMap(map.id); }
    assert.equal(seen.size, MOVEMENT_MAPS.length);
    assert.equal(map.id, MOVEMENT_MAPS[0].id);
  });
});
