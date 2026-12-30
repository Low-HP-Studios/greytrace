// The store of what the hands do (src/game/input/hands.ts) and the sums that go with it.
import assert from "node:assert/strict";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { GO_KEEPS, Hands } = await loadModule("/src/game/input/hands.ts");
const { LetGoGuard } = await loadModule("/src/sim/input/press.ts");
const { getLookShare, getTiltRaise, getTiltShare, handSettings, setHandSettings } =
  await loadModule("/src/game/input/hand-settings.ts");
const { readPadSettings } = await loadModule("/src/game/input/pad/pad-settings.ts");
const { readTouchSettings } = await loadModule("/src/game/settings/touch/touch-settings.ts");
const { looksLikePhone } = await loadModule("/src/game/phone/phone-profile.ts");

function heard(hands) {
  const events = [];
  hands.onAction((action, down, atMs) => events.push(`${action} ${down ? "down" : "up"} ${atMs}`));
  return events;
}

test("hands: a press is heard at once and once, a release only when nobody holds any more", () => {
  const hands = new Hands();
  const events = heard(hands);
  hands.press("pad", "fire", 10);
  hands.press("pad", "fire", 11);
  assert.equal(hands.triggerBy, "pad");
  hands.press("touch", "fire", 12);
  assert.equal(hands.triggerBy, "touch");
  hands.release("pad", "fire", 13);
  assert.equal(hands.held("fire"), true);
  hands.release("touch", "fire", 14);
  hands.release("touch", "fire", 15);
  assert.deepEqual(events, ["fire down 10", "fire up 14"]);
});

test("hands: letting go leaves nothing, and who writes hears of it by the count", () => {
  const hands = new Hands();
  hands.press("pad", "jump", 1);
  hands.press("touch", "aim", 1);
  hands.stick(1, 0, 1, true);
  hands.turn(2, 1);
  hands.drag(0.1, 0.1);
  hands.tilt(0.2, 0);
  const events = heard(hands);
  const before = hands.letGoes;
  hands.letGo(5);
  assert.deepEqual(events.sort(), ["aim up 5", "jump up 5"]);
  assert.deepEqual([hands.held("jump"), hands.held("aim"), hands.turns, hands.frame.push, hands.frame.fresh], [false, false, false, 0, false]);
  assert.equal(hands.letGoes, before + 1);
  hands.letGo(6);
  assert.equal(events.length, 2);
});

test("hands: at Go the sight stays up and he walks on; the trigger does not", () => {
  const hands = new Hands();
  hands.press("pad", "aim", 1);
  hands.press("pad", "fire", 1);
  hands.stick(0, 1, 1, false);
  hands.letGo(2, GO_KEEPS, true);
  assert.deepEqual([hands.held("aim"), hands.held("fire"), hands.frame.push], [true, false, 1]);
  assert.deepEqual(hands.lastKept, ["aim", "lookAround"]);
});

test("hands: a finger's way adds up, a new direction survives a second reading, the end of a frame clears both", () => {
  const hands = new Hands();
  hands.drag(0.1, 0);
  hands.drag(0.2, -0.1);
  hands.stick(1, 0, 0.5, true);
  hands.stick(1, 0, 0.6, false);
  assert.ok(Math.abs(hands.frame.dragYaw - 0.3) < 1e-12 && hands.frame.fresh && hands.frame.push === 0.6);
  hands.turn(1, 0);
  hands.endFrame();
  assert.deepEqual([hands.frame.dragYaw, hands.frame.dragPitch, hands.frame.fresh, hands.frame.turnYaw], [0, 0, false, 1]);
  hands.stick(1, 0, 0.5, true);
  hands.stick(0, 0, 0, false);
  assert.equal(hands.frame.fresh, false);
});

test("hands: the device in use changes on events, and only then somebody is told", () => {
  const hands = new Hands();
  let told = 0;
  const stop = hands.onDevice(() => { told += 1; });
  for (const device of ["mouse", "pad", "pad", "touch", "mouse"]) hands.used(device);
  assert.equal(told, 3);
  stop();
  hands.used("pad");
  assert.equal(told, 3);
});

test("hands: an armed place counts again once it was really up", () => {
  const guard = new LetGoGuard(2);
  assert.equal(guard.step(0, true), true);
  guard.arm(0);
  assert.equal(guard.step(0, true), false);
  assert.equal(guard.step(1, true), true);
  assert.equal(guard.step(0, false), false);
  assert.equal(guard.step(0, true), true);
});

test("look shares: a controller's two numbers, a thumb's and a tilt's six", () => {
  const { pad, touch, fpsCap } = handSettings;
  const speeds = { hip: 0.5, low: 0.4, x2: 0.3, x3: 0.2, x4: 0.1, x8: 0.25 };
  setHandSettings({ pad: readPadSettings({ aimed: 0.5, scoped: 0.8 }), touch: readTouchSettings({ thumbBy: speeds, tiltBy: { hip: 2, x8: 1 } }), fpsCap: 0 });
  const near = (actual, expected) => assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} instead of ${expected}`);
  for (const [zoom, share] of [[1, 0.5], [1.5, 0.5], [2, 0.4], [8, 0.4]]) near(getLookShare("pad", zoom), share);
  for (const [zoom, speed] of [[1.25, 0.4], [2, 0.3], [2.5, 0.3], [3, 0.2], [4, 0.1], [6, 0.1], [8, 0.25], [12, 0.25]]) {
    near(getLookShare("touch", zoom), speed / 0.5);
  }
  near(getTiltShare(8), 0.5);
  near(getTiltShare(1), 0.5);
  setHandSettings({ pad, touch: readTouchSettings({ tilt: "aiming" }), fpsCap });
  assert.deepEqual([getTiltRaise(0), getTiltRaise(0.4), getTiltRaise(1)], [0, 0.4, 1]);
  setHandSettings({ pad, touch: readTouchSettings({ tilt: "always" }), fpsCap });
  assert.equal(getTiltRaise(0.4), 1);
  setHandSettings({ pad, touch, fpsCap });
});

test("phone: known by what the browser says, never by the pointer, and overruled by the address", () => {
  const iPhone = { userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)", maxTouchPoints: 5 };
  const iPad = { userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", maxTouchPoints: 5 };
  const mac = { ...iPad, maxTouchPoints: 0 };
  const laptop = { userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/159.0", maxTouchPoints: 10, mobile: false };
  const android = { userAgent: "Mozilla/5.0 (Linux; Android 15; K) Chrome/159.0", maxTouchPoints: 5, mobile: true };
  assert.deepEqual([iPhone, iPad, android].map((says) => looksLikePhone(says, "")), [true, true, true]);
  assert.deepEqual([mac, laptop].map((says) => looksLikePhone(says, "?movedebug")), [false, false]);
  assert.equal(looksLikePhone(laptop, "?phone"), true);
  assert.equal(looksLikePhone(iPhone, "?phone=0"), false);
});
