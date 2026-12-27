// The bytes for a PS5 controller's motors and triggers.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { BLUETOOTH, CABLE, crc32, writeReport, writeTrigger } = await loadModule("/src/game/feel/ps5-report.ts");
const { LOOSE } = await loadModule("/src/game/feel/feel-data.ts");

const feel = (kind, more) => ({ ...LOOSE, kind, ...more });
/** One trigger's 11 bytes, and proof that the ones beside them stay as they were. */
function bytesOf(trigger) {
  const bytes = new Uint8Array(13).fill(9);
  writeTrigger(bytes, 1, trigger);
  assert.equal(bytes[0], 9);
  assert.equal(bytes[12], 9);
  return [...bytes.slice(1, 12)];
}
function report(way, state, count) {
  // Whatever stood in the array before must not matter.
  const out = new Uint8Array(way.length).fill(77);
  writeReport(out, way, { strong: 0, weak: 0, motors: true, newMotors: false, right: null, left: null, ...state }, count);
  return out;
}

test("the checksum gives the usual check value, and that of two PS4 messages from the browser's own tests", () => {
  assert.equal(crc32(new TextEncoder().encode("123456789")), 0xcbf43926);
  for (const [weak, strong, want] of [[0, 0, [0x30, 0x50, 0xad, 0x07]], [0x80, 0xff, [0x1e, 0x67, 0x45, 0xb4]]]) {
    const message = new Uint8Array(78);
    message.set([0x11, 0xc0, 0x20, 0xf1, 0x04, 0, weak, strong]);
    message.set([0x43, 0x43, 0, 0x4d, 0x85], 21);
    const crc = crc32(message, 74, 0xa2);
    assert.deepEqual([crc & 255, (crc >>> 8) & 255, (crc >>> 16) & 255, crc >>> 24], want);
  }
});

test("each trigger effect has its bytes", () => {
  assert.deepEqual(bytesOf(LOOSE), [5, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(bytesOf(feel("wall", { from: 2, to: 4, strength: 6 })), [0x25, 0x14, 0, 5, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(bytesOf(feel("wall", { from: 7, to: 99, strength: 8 })), [0x25, 0x80, 1, 7, 0, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual(bytesOf(feel("push", { from: 0, strength: 8 })), [0x21, 0xff, 3, 0xff, 0xff, 0xff, 0x3f, 0, 0, 0, 0]);
  assert.equal(bytesOf(feel("beat", { from: 3, strength: 5, hz: 9 }))[9], 9);
});

test("every zone and strength reads back as it was asked for", () => {
  for (let from = 0; from < 10; from += 1) {
    for (let strength = 1; strength <= 8; strength += 1) {
      const bytes = bytesOf(feel("beat", { from, strength, hz: 20 }));
      const zones = bytes[1] + bytes[2] * 256;
      const strengths = bytes[3] + bytes[4] * 2 ** 8 + bytes[5] * 2 ** 16 + bytes[6] * 2 ** 24;
      for (let zone = 0; zone < 10; zone += 1) {
        assert.equal((zones >> zone) & 1, zone < from ? 0 : 1);
        assert.equal(Math.floor(strengths / 8 ** zone) % 8, zone < from ? 0 : strength - 1);
      }
    }
  }
});

test("no nonsense number gets out", () => {
  for (const kind of ["off", "wall", "push", "beat"]) {
    for (const from of [NaN, -3, 44, Infinity]) {
      for (const other of [NaN, -5, 99, undefined]) {
        const bytes = bytesOf({ kind, from, to: other, strength: other, hz: other });
        assert.ok([0x05, 0x21, 0x25, 0x26].includes(bytes[0]), `${kind} ${from} ${other}: ${bytes}`);
      }
    }
  }
});

test("by cable: motors and triggers at their places, and nothing else is touched", () => {
  const wall = feel("wall", { from: 2, to: 4, strength: 6 });
  const all = report(CABLE, { strong: 1, weak: 0.5, right: wall, left: LOOSE });
  assert.deepEqual([...all.slice(0, 4)], [0x0f, 0, 0x80, 0xff]);
  assert.equal(all[10], 0x25);
  assert.equal(all[21], 0x05);
  assert.ok(all.slice(32).every((byte) => byte === 0));

  const motorsOnly = report(CABLE, { strong: 1 });
  assert.equal(motorsOnly[0], 0x03);
  assert.ok(motorsOnly.slice(4).every((byte) => byte === 0));

  const newWay = report(CABLE, { strong: 1, right: wall, left: LOOSE, newMotors: true });
  assert.equal(newWay[0], 0x0e);
  assert.equal(newWay[38], 0x04);

  const triggerOnly = report(CABLE, { strong: 1, weak: 1, motors: false, right: wall });
  assert.deepEqual([...triggerOnly.slice(0, 4)], [0x04, 0, 0, 0]);
});

test("by Bluetooth: the same message inside, a running number and the checksum", () => {
  const state = { strong: 1, weak: 0.5, right: feel("beat", { from: 2, strength: 5, hz: 12 }), left: LOOSE };
  const bytes = report(BLUETOOTH, state, 17);
  assert.deepEqual([...bytes.slice(0, 2)], [0x10, 0x10]);
  assert.deepEqual([...bytes.slice(2, 49)], [...report(CABLE, state)]);
  const sentAs = new Uint8Array(78);
  sentAs[0] = 0x31;
  sentAs.set(bytes, 1);
  assert.equal(new DataView(bytes.buffer).getUint32(73, true), crc32(sentAs, 74, 0xa2));
});
