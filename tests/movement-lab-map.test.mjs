import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { LAB_STATIONS, LAB_WORLD, runStation } = await loadModule("/src/sim/movement/lab.ts");
const { play } = await loadModule("/src/sim/movement/lab-run.ts");
const { LAB_BLOCKS } = await loadModule("/src/sim/movement/lab-blocks.ts");
const { CourseClock, LAB_COURSE } = await loadModule("/src/sim/movement/lab-course.ts");
const { LabMeter, newestMove, NO_READOUT } = await loadModule("/src/game/scene/lab/lab-meter.ts");
const layout = await loadModule("/src/game/scene/lab/lab-layout.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");

const inside = ({ minX, maxX, minZ, maxZ }, x, z) => x >= minX && x <= maxX && z >= minZ && z <= maxZ;

describe("the movement map", () => {
  test("a player runs on the very blocks of the Node lab", () => {
    const { playerBounds: bounds, ...map } = PRACTICE_MAPS.lab;
    const world = createMoveWorld({ ...map, bounds });
    const key = (box) => [box.minX, box.maxX, box.minY, box.maxY, box.minZ, box.maxZ].map((n) => n.toFixed(4)).join() + !!box.noClimb;
    assert.deepEqual(world.boxes.map(key).sort(), LAB_WORLD.boxes.map(key).sort());
    for (const station of LAB_STATIONS) {
      const result = runStation(station, undefined, world);
      assert.ok(result.pass, `${station.id}: ${result.text}`);
    }
  });

  test("every station has a sign, and its players start in its zone", () => {
    const played = new Set();
    for (const { id, start } of LAB_STATIONS) {
      const stop = layout.stopAt(start.x, start.z);
      assert.ok(stop, id);
      played.add(stop.number);
    }
    layout.LAB_STOPS.forEach(({ number, sign }, i) => {
      assert.equal(number, i + 1);
      assert.equal(layout.stopAt(...sign)?.number, number);
      assert.ok(played.has(number), `nothing is played at ${number}`);
    });
  });

  test("signs and the start stand free of blocks, and all of it is on the land", () => {
    const open = (x, z, room) => !LAB_BLOCKS.some((block) =>
      block.minY < 2.4 && x > block.minX - room && x < block.maxX + room && z > block.minZ - room && z < block.maxZ + room);
    for (const { position: [x, , z], width, yaw } of layout.LAB_BOARDS) {
      for (const side of [-0.5, 0, 0.5]) {
        assert.ok(open(x + Math.cos(yaw) * width * side, z - Math.sin(yaw) * width * side, 0.1), `sign at ${x}, ${z}`);
      }
    }
    assert.ok(open(layout.LAB_SPAWN[0], layout.LAB_SPAWN[2], 2));
    const { land } = PRACTICE_MAPS.lab;
    for (const { minX, maxX, minZ, maxZ } of [...LAB_BLOCKS, ...layout.LAB_MARKINGS]) {
      assert.ok(minX >= land.minX && maxX <= land.maxX && minZ >= land.minZ && maxZ <= land.maxZ, `${minX}, ${minZ}`);
    }
  });

  test("floor marks of one layer never lie in each other", () => {
    const { LAB_MARKINGS } = layout;
    LAB_MARKINGS.forEach((a, i) => LAB_MARKINGS.slice(i + 1).forEach((b) => {
      if (a.layer !== b.layer || (a.y ?? 0) !== (b.y ?? 0)) return;
      const apart = a.maxX <= b.minX + 1e-9 || b.maxX <= a.minX + 1e-9 || a.maxZ <= b.minZ + 1e-9 || b.maxZ <= a.minZ + 1e-9;
      assert.ok(apart, `${JSON.stringify(a)} and ${JSON.stringify(b)}`);
    }));
  });

  test("a label lies on its floor or on the face of a block", () => {
    for (const { text, position: [x, y, z], flat, look } of layout.LAB_LABELS) {
      if (flat) {
        const under = LAB_BLOCKS.filter((block) => inside(block, x, z) && block.minY <= y);
        const floor = Math.max(0, ...under.map((block) => block.maxY));
        const ramp = layout.LAB_SURFACES.some((surface) => inside(surface, x, z));
        assert.ok(ramp || Math.abs(floor - y) < 1e-6, `${text} at ${x}, ${z}: floor ${floor}, label ${y}`);
      } else {
        const behind = [x - Math.sin(look) * 0.05, z - Math.cos(look) * 0.05];
        const before = [x + Math.sin(look) * 0.05, z + Math.cos(look) * 0.05];
        const at = ([px, pz]) => LAB_BLOCKS.some((block) => inside(block, px, pz) && y > block.minY && y < block.maxY);
        assert.ok(at(behind) && !at(before), `${text} at ${x}, ${y}, ${z}`);
      }
    }
  });
});

describe("the arches of the course", () => {
  test("one stands at every gate, round the whole way through it", () => {
    const { gates } = LAB_COURSE;
    assert.equal(layout.LAB_ARCHES.length, gates.length);
    assert.equal(layout.LAB_ARCH_BOXES.length, gates.length * 3);
    gates.forEach((gate, i) => {
      const { x, z, y, width } = layout.LAB_ARCHES[i];
      assert.ok(z >= gate.minZ - 0.5 && z <= gate.maxZ + 0.5, gate.label);
      assert.ok(x - width / 2 <= gate.minX + 0.21 && x + width / 2 >= gate.maxX - 0.21, gate.label);
      assert.ok(y <= Math.max(0, gate.minY) + 0.11, gate.label);
    });
  });

  test("nothing of an arch is in the way of a clean run or stands in a block", () => {
    const course = LAB_STATIONS.find(({ id }) => id === "C1");
    const { rows } = play(LAB_WORLD, course.tries[0]);
    for (const { center: [x, y, z], size: [w, h, d] } of layout.LAB_ARCH_BOXES) {
      const hit = rows.find((row) => Math.abs(row.x - x) < w / 2 + 0.3 && Math.abs(row.z - z) < d / 2 + 0.3 &&
        row.y < y + h / 2 && row.y + 1.8 > y - h / 2);
      assert.equal(hit, undefined, `at ${x}, ${y}, ${z}`);
      const inBlock = LAB_BLOCKS.some((block) => block.minX < x + w / 2 - 0.01 && block.maxX > x - w / 2 + 0.01 &&
        block.minZ < z + d / 2 - 0.01 && block.maxZ > z - d / 2 + 0.01 && block.minY < y + h / 2 - 0.01 && block.maxY > y - h / 2 + 0.01);
      assert.ok(!inBlock, `in a block at ${x}, ${y}, ${z}`);
    }
  });
});

describe("the clock of the course", () => {
  const { start, finish, gates } = LAB_COURSE;
  const middle = (rect) => [(rect.minX + rect.maxX) / 2, (rect.minZ + rect.maxZ) / 2];
  const [x, z] = middle(start);

  test("starts at the line, wants every gate, and counts between two frames", () => {
    for (const frame of [4, 16, 40]) {
      const clock = new CourseClock();
      assert.equal(clock.step(x, 0, z, 0), "ready");
      let now = 0;
      let news = null;
      let at = z;
      while (news !== "started") {
        now += frame;
        at -= 0.0086 * frame;
        news = clock.step(x, 0, at, now);
      }
      const crossed = (z - start.minZ) / 0.0086;
      assert.ok(Math.abs(clock.startMs - crossed) < 0.5, `${clock.startMs} for ${crossed}`);
    }
    const clock = new CourseClock();
    clock.step(x, 0, z, 0);
    clock.step(x, 0, start.minZ - 1, 100);
    const [endX, endZ] = middle(finish);
    clock.step(endX, 0, finish.minZ - 0.5, 200);
    assert.equal(clock.step(endX, 0, endZ, 300), "missed");
    assert.ok(gates.length >= 5);
  });

  test("the pause menu costs no time", () => {
    const clock = new CourseClock();
    clock.step(x, 0, z, 0);
    clock.step(x, 0, start.minZ - 1, 100);
    const from = clock.startMs;
    clock.skip(5000);
    assert.equal(clock.startMs, from + 5000);
    assert.equal(clock.status, "running");
  });
});

describe("the readout of the movement map", () => {
  const read = (meter, y, ...items) => meter.read({ y }, { items, count: items.length });

  test("a jump with a bounce", () => {
    const meter = new LabMeter();
    assert.equal(read(meter, 0), null);
    read(meter, 0.1, { type: "jumped", x: 0, y: 0, z: 0 });
    assert.equal(read(meter, 0.8), null);
    const { bounce } = read(meter, 0.9, { type: "kicked", quality: 0.7, late: 0.1, crouched: true });
    assert.deepEqual(bounce, { quality: 0.7, lateS: 0.1, high: true });
    read(meter, 1.4);
    const { jump } = read(meter, 0, { type: "landed", x: 3, y: 0, z: 4 });
    assert.ok(Math.abs(jump.metres - 1.4) < 1e-9);
    assert.deepEqual([jump.far, jump.bounces], [5, 1]);
  });

  test("a slide ends in a stand or in a jump", () => {
    const meter = new LabMeter();
    read(meter, 0, { type: "slideStarted", x: 0, z: 0, pushed: true });
    read(meter, 0, { type: "slideStarted", x: 0, z: 4, pushed: false, goesOn: true });
    assert.deepEqual(read(meter, 0, { type: "slideEnded", x: 0, z: 9 }).slide, { metres: 9, pushed: true });
    read(meter, 0, { type: "slideStarted", x: 0, z: 0, pushed: false });
    assert.deepEqual(read(meter, 0, { type: "jumped", x: 3, y: 0, z: 4 }).slide, { metres: 5, pushed: false });
  });

  test("the newest move is told, and a jump off a wall is told as the bounce", () => {
    const jump = { metres: 1.2, far: 5, bounces: 0 };
    assert.equal(newestMove(NO_READOUT, NO_READOUT), null);
    assert.equal(newestMove(NO_READOUT, { ...NO_READOUT, jump }), "jump");
    assert.equal(newestMove(NO_READOUT, { ...NO_READOUT, jump: { ...jump, bounces: 1 } }), "bounce");
    assert.equal(newestMove({ ...NO_READOUT, jump }, { ...NO_READOUT, jump, slide: { metres: 9, pushed: true } }), "slide");
  });
});
