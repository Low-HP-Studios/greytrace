// The echo of the range's halls: what the rooms sound like, and who is heard in which.
import assert from "node:assert/strict";
import { beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { ECHO, echoAt, HallEcho, makeEcho } = await loadModule("/src/game/audio/hall-echo.ts");
const { PLAYGROUND_AREAS } = await loadModule("/src/game/scene/playground/layout.ts");

const HALLS = ["range", "bots", "drones"];

/** Loudness of a stretch in dB. */
function loud(data, rate, from, to) {
  let sum = 0;
  for (let i = Math.floor(from * rate); i < to * rate; i += 1) sum += data[i] ** 2;
  return 10 * Math.log10(sum / ((to - from) * rate));
}

describe("the rooms", () => {
  test("they fall off, end in silence and hold no broken number", () => {
    for (const id of HALLS) {
      for (const short of [false, true]) {
        for (const data of makeEcho(id, 48_000, short)) {
          assert.ok(data.every((value) => Number.isFinite(value) && Math.abs(value) < 0.6));
          assert.ok(Math.abs(data.at(-1)) < 1e-4);
          const end = data.length / 48_000;
          assert.ok(loud(data, 48_000, 0.06, 0.12) - loud(data, 48_000, end - 0.06, end) > 15, id);
        }
      }
    }
  });

  test("the large hall rings longest, and its far wall answers last", () => {
    const late = (id) => loud(makeEcho(id, 48_000, false)[0], 48_000, 0.6, 0.7);
    assert.ok(late("range") > late("drones") && late("drones") > late("bots"));
    // 152 m there and back.
    const [range] = makeEcho("range", 48_000, false);
    assert.ok(loud(range, 48_000, 0.443, 0.445) > loud(range, 48_000, 0.42, 0.44) + 10);
  });

  test("a phone gets a short one in mono", () => {
    const short = makeEcho("range", 48_000, true);
    assert.equal(short.length, 1);
    assert.equal(short[0].length, 14_400);
    assert.equal(makeEcho("range", 48_000, false).length, 2);
  });

  test("a sound is as loud in it at any rate of the device", () => {
    // What comes out of a room for a steady noise goes by the sum of its squares.
    const out = (rate) => 10 * Math.log10(makeEcho("range", rate, false)[0].reduce((sum, value) => sum + value ** 2, 0));
    assert.ok(Math.abs(out(44_100) - out(48_000)) < 1, `${out(44_100)} ${out(48_000)}`);
    // The dull part holds nothing in the upper half of what 96 kHz can carry, so its sum is smaller there for the same sound.
    assert.ok(Math.abs(out(96_000) - out(48_000)) < 3, `${out(96_000)} ${out(48_000)}`);
  });

  test("each area of the range has its own", () => {
    for (const { id, spawn } of PLAYGROUND_AREAS) assert.equal(echoAt(spawn.position[0]), id);
  });
});

describe("the way through a room", () => {
  let context, out, echo;

  /** Nodes that know where they lead; a gain is at once where it was told to go. */
  function node(kind) {
    const made = {
      kind, to: new Set(),
      connect(next) { made.to.add(next); return next; },
      disconnect(next) { if (next) made.to.delete(next); else made.to.clear(); },
    };
    const set = (value) => { made.gain.value = value; };
    if (kind === "gain") {
      made.gain = { value: 1, cancelScheduledValues() {}, setValueAtTime: set, linearRampToValueAtTime: set, setTargetAtTime: set };
    }
    return made;
  }
  /** How much of a sound that goes into `from` comes out, and through how many rooms. */
  function heard(from, share = 1, rooms = 0) {
    if (from === out) return [{ share, rooms }];
    const next = from.kind === "gain" ? share * from.gain.value : share;
    if (next === 0) return [];
    return [...from.to].flatMap((to) => heard(to, next, rooms + (from.kind === "room" ? 1 : 0)));
  }
  const total = (from) => heard(from).reduce((sum, { share }) => sum + share, 0);

  beforeEach(async () => {
    context = {
      sampleRate: 8000, currentTime: 1,
      createGain: () => node("gain"),
      createConvolver: () => node("room"),
      createBuffer: () => ({ copyToChannel() {} }),
    };
    out = node("out");
    echo = new HallEcho(context, out, false);
    await echo.build();
  });

  const near = (value, wanted) => assert.ok(Math.abs(value - wanted) < 1e-9, `${value}, not ${wanted}`);

  test("nothing outdoors, one room inside, never two", () => {
    const gun = node("gain");
    echo.listen({ gun });
    assert.deepEqual(heard(gun), []);
    for (const id of [...HALLS, "range"]) {
      echo.enter(id);
      const ways = heard(gun);
      assert.equal(ways.length, 1);
      assert.equal(ways[0].rooms, 1);
      near(ways[0].share, ECHO.shots);
    }
    echo.enter(null);
    assert.deepEqual(heard(gun), []);
  });

  test("less of each shot of a spray, all of the first one after it", () => {
    const gun = node("gain");
    echo.listen({ gun });
    echo.enter("range");
    const shoot = (after) => {
      context.currentTime += after;
      echo.shot();
      return total(gun);
    };
    near(shoot(0), ECHO.shots);
    for (let i = 0; i < 40; i += 1) near(shoot(0.07), ECHO.shots * ECHO.sprayShare);
    near(shoot(0.6), ECHO.shots);
  });

  test("a hit far away is more of the room than one at arm's length", () => {
    const hits = node("gain");
    echo.listen({ hits: [hits] });
    echo.enter("range");
    const at = (metres) => {
      echo.hitAt(metres);
      return total(hits);
    };
    near(at(0), ECHO.hitNear);
    assert.ok(at(10) < at(30));
    near(at(400), ECHO.hitFar);
  });

  test("only the room he is in and the last one are kept", () => {
    const gun = node("gain");
    echo.listen({ gun });
    const doors = () => [...[...gun.to][0].to].flatMap((input) => [...input.to]).length;
    for (const id of ["range", "bots", "range", "drones", "range", null, "bots"]) {
      echo.enter(id);
      assert.ok(doors() <= 2, `${doors()} rooms`);
      assert.equal(heard(gun).length, id ? 1 : 0);
    }
    // The one he left goes with the first shot after it has rung out, also outdoors.
    context.currentTime += 3;
    echo.shot();
    assert.equal(doors(), 1);
    echo.enter(null);
    context.currentTime += 3;
    echo.shot();
    assert.equal(doors(), 0);
  });

  test("on the way to the menu the rooms are emptied, and the next play has them again", () => {
    const gun = node("gain");
    echo.listen({ gun });
    echo.enter("bots");
    const rooms = () => {
      const found = new Set();
      const walk = (from) => { for (const to of from.to) { if (to.kind === "room") found.add(to); walk(to); } };
      walk(gun);
      return [...found];
    };
    const before = rooms();
    echo.cut();
    // Whatever still rang in the old ones leads nowhere.
    for (const room of before) assert.equal(room.to.size, 0);
    const after = rooms();
    assert.equal(after.length, 1);
    assert.ok(!before.includes(after[0]) && after[0].buffer);
    near(total(gun), ECHO.shots);
  });
});
