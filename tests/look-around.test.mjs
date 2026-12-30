// Looking round while the aim stays: the rule, the finger on the eye button, its places, and the camera (src/sim/input/look-around.ts).
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { LIVE_WORLD, SALTERN_WORLD } from "./live-maps-sweeps.mjs";
import { makeGlass, MM } from "./made-glass.mjs";

const { LOOK_AROUND, LookAround } = await loadModule("/src/sim/input/look-around.ts");
const { TurnedView } = await loadModule("/src/game/scene/runtime/turned-view.ts");
const { cameraRoomFor, createThirdView, ThirdCamera } = await loadModule("/src/game/scene/runtime/third-camera.ts");
const { getTouchLayout } = await loadModule("/src/game/input/touch/layouts.ts");
const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { GO_KEEPS } = await loadModule("/src/game/input/hands.ts");
const { handSettings } = await loadModule("/src/game/input/hand-settings.ts");
const { placeSpot } = await loadModule("/src/sim/input/touch/layout.ts");
const { PAD_ACTIONS } = await loadModule("/src/game/input/pad/pad-settings.ts");
const { HAND_ACTIONS } = await loadModule("/src/game/input/actions.ts");

const DEG = Math.PI / 180;
const MIN = -1.5;
const MAX = 0.85;
const asked = (more) => ({
  dt: 1 / 60, held: true, free: true, turnYaw: 0, turnPitch: 0, aimPitch: 0, minPitch: MIN, maxPitch: MAX, own: false, ...more,
});
const closeTo = (a, b, by = 1e-9) => assert.ok(Math.abs(a - b) <= by, `${a} and ${b}`);

describe("looking round, the rule", () => {
  test("let go, the view is exactly on the aim after 0.2 s, comes nearer in every frame and never past it", () => {
    for (const hz of [30, 60, 144, 240]) {
      const look = new LookAround();
      look.step(asked({ turnYaw: 2.4, turnPitch: -0.6 }));
      let frames = 0;
      let last = look.away;
      while (look.active) {
        look.step(asked({ dt: 1 / hz, held: false }));
        frames += 1;
        assert.ok(look.away < last + 1e-12 && look.yaw >= 0 && look.pitch <= 0, `${hz}: ${look.yaw}`);
        last = look.away;
      }
      assert.deepEqual([look.yaw, look.pitch, look.share, look.away], [0, 0, 0, 0]);
      assert.ok(Math.abs(frames / hz - LOOK_AROUND.backS) <= 1 / hz + 1e-9, `${hz}: ${frames / hz} s`);
    }
  });

  test("from outside he looks all the way round, and comes back the short way", () => {
    const look = new LookAround();
    for (let i = 0; i < 60; i += 1) look.step(asked({ turnYaw: 10 * DEG }));
    closeTo(look.yaw, 600 * DEG, 1e-9);
    look.step(asked({ held: false, dt: 0 }));
    closeTo(look.yaw, -120 * DEG, 1e-9);
  });

  test("a new press on the way back goes on from there", () => {
    const look = new LookAround();
    look.step(asked({ turnYaw: 1 }));
    for (let i = 0; i < 6; i += 1) look.step(asked({ held: false }));
    const { yaw } = look;
    assert.ok(yaw > 0.1 && yaw < 0.9);
    look.step(asked({ turnYaw: 0.2 }));
    closeTo(look.yaw, yaw + 0.2);
    assert.ok(look.held);
  });

  test("the sight or the other camera takes it from him, sooner back, and it counts again only after he let go", () => {
    const look = new LookAround();
    look.step(asked({ turnYaw: 1 }));
    for (let i = 0; i < Math.ceil(LOOK_AROUND.quickBackS * 60) + 1; i += 1) look.step(asked({ free: false, turnYaw: 1 }));
    assert.ok(!look.active);
    look.step(asked({ turnYaw: 1 }));
    assert.ok(!look.active && look.needs(false));
    look.step(asked({ held: false }));
    assert.ok(!look.needs(false));
    look.step(asked({ turnYaw: 1 }));
    assert.ok(look.held && look.yaw === 1);
  });

  test("the picture that stands stays as it is", () => {
    const look = new LookAround();
    look.step(asked({ turnYaw: 1, turnPitch: 0.3 }));
    for (let i = 0; i < 24; i += 1) look.step(asked({ held: false, dt: 0 }));
    assert.deepEqual([look.yaw, look.pitch, look.active], [1, 0.3, true]);
  });

  test("whatever the hands do, no view is outside what is allowed; before his own eyes it is less", () => {
    let seed = 11;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (const own of [false, true]) {
      const look = new LookAround();
      let aimPitch = 0;
      for (let i = 0; i < 20_000; i += 1) {
        aimPitch = Math.max(MIN, Math.min(MAX, aimPitch + (random() - 0.5) * 0.1));
        look.step(asked({ own, aimPitch, held: random() > 0.02, turnYaw: random() - 0.5, turnPitch: (random() - 0.5) * 0.6 }));
        assert.ok(Number.isFinite(look.yaw) && Number.isFinite(look.pitch));
        if (!look.held) continue;
        const pitch = aimPitch + look.pitch;
        assert.ok(pitch >= MIN - 1e-9 && pitch <= MAX + 1e-9, `${pitch}`);
        if (own) {
          assert.ok(Math.abs(look.yaw) <= LOOK_AROUND.ownSide * DEG + 1e-9);
          if (Math.abs(look.yaw) >= LOOK_AROUND.ownAsideAt * DEG) assert.ok(pitch >= -LOOK_AROUND.ownDownAside * DEG - 1e-9, `${pitch / DEG}`);
        }
      }
    }
  });

  test("no button of a controller and no key has it", () => {
    assert.ok(!PAD_ACTIONS.includes("lookAround"));
    assert.deepEqual([HAND_ACTIONS.lookAround.key, HAND_ACTIONS.lookAround.fixedKey, HAND_ACTIONS.lookAround.mouse], [undefined, undefined, undefined]);
  });
});

/** What the finger on the eye asked for, frame by frame. */
const watched = (made) => {
  const round = [0, 0];
  return { round, pass: (ms) => made.pass(ms, () => { round[0] += made.hands.frame.aroundYaw; round[1] += made.hands.frame.aroundPitch; }) };
};

describe("looking round, the eye button", () => {
  test("its finger turns the view by the player's own speed, and never the aim", () => {
    const made = makeGlass();
    const { round, pass } = watched(made);
    made.press(1, "lookAround");
    const [x, y] = made.at("lookAround");
    made.move(1, x - 20, y);
    pass(40);
    round.fill(0);
    made.move(1, x - 60, y + 10);
    pass(40);
    const each = handSettings.touch.thumb * handSettings.touch.thumbBy.hip * DEG;
    closeTo(round[0], 40 * each * TOUCH.aroundTimes, 1e-6);
    closeTo(round[1], -10 * each * TOUCH.aroundUpTimes, 1e-6);
    assert.deepEqual(made.turned, [0, 0]);
    made.up(1);
    assert.deepEqual(made.heard, ["lookAround down", "lookAround up"]);
  });

  test("he runs on meanwhile, and another finger fires", () => {
    const made = makeGlass();
    made.down(1, 150, 270);
    made.move(1, 150, 270 - 8 * MM);
    made.pass(400);
    made.press(2, "lookAround");
    made.move(2, 500, 100);
    made.press(3, "fire");
    made.pass(400);
    assert.ok(made.sim.view.vz < -5.5 && Math.abs(made.sim.view.vx) < 1e-6, `${made.sim.view.vz}`);
    assert.ok(made.hands.held("fire") && made.hands.held("lookAround"));
  });

  test("with the sight up its finger does nothing until it was lifted, and its place is free glass", () => {
    const made = makeGlass();
    made.press(1, "lookAround");
    made.pass(50);
    made.hands.seen.aims = true;
    made.pass(50);
    assert.ok(!made.hands.held("lookAround"));
    const [x, y] = made.at("lookAround");
    made.move(1, x - 5, y);
    made.move(1, x - 50, y);
    made.pass(50);
    assert.deepEqual(made.turned, [0, 0]);
    made.press(2, "lookAround");
    made.move(2, x - 5, y);
    made.move(2, x - 35, y);
    made.pass(50);
    assert.ok(made.turned[0] > 0.1 && !made.hands.held("lookAround"));
    made.hands.seen.aims = false;
    made.pass(50);
    assert.ok(!made.hands.held("lookAround"));
  });

  test("a lost finger, a call and a pause end it", () => {
    for (const end of [(made) => made.keep(), (made) => made.setOpen(false), (made) => made.hands.letGo(made.ms)]) {
      const made = makeGlass();
      made.press(1, "lookAround");
      made.pass(50);
      assert.ok(made.hands.held("lookAround"));
      end(made);
      made.pass(50);
      assert.ok(!made.hands.held("lookAround"));
      assert.deepEqual([made.hands.frame.aroundYaw, made.hands.frame.aroundPitch], [0, 0]);
    }
  });

  test("at Go he looks on, and lifting that finger ends it", () => {
    const made = makeGlass();
    const { round, pass } = watched(made);
    made.press(1, "lookAround");
    pass(50);
    made.hands.letGo(made.ms, GO_KEEPS, true);
    pass(50);
    assert.ok(made.hands.held("lookAround"));
    const [x, y] = made.at("lookAround");
    made.move(1, x - 5, y);
    made.move(1, x - 45, y);
    pass(50);
    assert.ok(round[0] > 0.1);
    made.up(1);
    assert.ok(!made.hands.held("lookAround"));
  });

  test("on every phone it lies on no other button, on the glass, with 15 mm for the thumb to the right", () => {
    const glasses = {
      "933x420": { left: 54, top: 0, right: 913, bottom: 420 }, "879x257": { left: 20, top: 0, right: 859, bottom: 242 },
      "844x390": { left: 47, top: 0, right: 797, bottom: 369 }, "844x331": { left: 47, top: 0, right: 797, bottom: 310 },
      "932x430": { left: 59, top: 0, right: 873, bottom: 409 }, "812x375": { left: 50, top: 0, right: 762, bottom: 354 },
      "740x360": { left: 20, top: 0, right: 720, bottom: 360 }, "667x331": { left: 20, top: 0, right: 647, bottom: 331 },
    };
    const wide = { "844x": 844, "933x": 933, "879x": 879, "932x": 932, "812x": 812, "740x": 740, "667x": 667, "700x": 700 };
    for (const layout of ["two", "three", "four"]) {
      // Every height in between, too: a browser's bar can be of any size.
      const heights = Array.from({ length: 60 }, (_, i) => [`700x${242 + i * 4}`, { left: 20, top: 0, right: 680, bottom: 242 + i * 4 }]);
      for (const [size, area] of [...Object.entries(glasses), ...heights]) {
        const buttons = Object.entries(getTouchLayout({ ...handSettings.touch, layout }, (area.bottom - area.top) / MM));
        const placed = buttons.map(([place, spot]) => placeSpot(place, spot, area, MM, false));
        const eye = placed.find(({ place }) => place === "lookAround");
        assert.ok(eye.x - eye.halfW >= area.left && eye.x + eye.halfW <= area.right && eye.y - eye.halfH >= area.top - 1e-6 && eye.y + eye.halfH <= area.bottom, `${layout} ${size}`);
        for (const other of placed) {
          // The zoom is there only with the sight up, the eye only without.
          if (other === eye || other.place === "zoom") continue;
          const apart = Math.max(Math.abs(eye.x - other.x) - eye.halfW - other.halfW, Math.abs(eye.y - other.y) - eye.halfH - other.halfH);
          assert.ok(apart > 0, `${layout} ${size}, ${other.place}: ${apart.toFixed(1)}`);
        }
        const room = (wide[`${size.split("x")[0]}x`] - eye.x) / MM;
        assert.ok(room > 15, `${layout} ${size}: ${room.toFixed(1)} mm`);
      }
    }
  });
});

const volumesOf = (world) => world.boxes.filter(({ maxY }) => maxY < 50).map((b) => ({
  center: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2],
  size: [b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ],
}));
const gapTo = (p, volumes) => Math.min(...volumes.map(({ center, size }) => {
  const d = center.map((c, i) => Math.abs([p.x, p.y, p.z][i] - c) - size[i] / 2);
  return Math.hypot(...d.map((v) => Math.max(0, v))) + Math.min(0, Math.max(...d));
}));
const lens = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
const ROOM = cameraRoomFor(lens);
const STANDING = 1.75;

/**
 * He stands or walks, looks round and lets go. `own` 1: in the eye. The most the turned camera moves in one frame
 * beyond what the turn itself explains, the least air round it, and how far from the aim's camera it ends.
 */
function lookRound({ volumes, x, z, y = 0, yaw, own = 0, hz = 60, speed = 240, pitchTo = 0, aimPitch = 0, vx = 0, vz = 0 }) {
  const aim = new ThirdCamera();
  // The same turn made by the aim itself: what the camera behind the shoulder does then.
  const plain = new ThirdCamera();
  const plainPlace = new THREE.Vector3();
  const plainLast = new THREE.Vector3();
  const turned = new TurnedView();
  const camera = lens.clone();
  const view = createThirdView();
  const [aimPlace, eye, last, was] = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  const seen = { plain: 0, step: 0, gap: Infinity, end: Infinity, most: 0, floor: Infinity };
  const dt = 1 / hz;
  let before = 0;
  for (let i = 0; i < 2.6 * hz; i += 1) {
    const t = i * dt;
    const held = t > 0.3 && t < 1.9;
    x += vx * dt;
    z += vz * dt;
    turned.look.step(asked({ dt, held, own: own === 1, aimPitch, turnYaw: held ? speed * DEG * dt : 0, turnPitch: held ? pitchTo * DEG * dt : 0 }));
    Object.assign(view, { x, y, z, floorY: y, pivotY: y + STANDING, yaw, pitch: aimPitch, arm: 2.25, shoulder: 0.2, side: 0, room: ROOM, velocityX: vx, velocityZ: vz, wishX: vx, wishZ: vz });
    view.yaw = yaw + turned.look.yaw;
    view.pitch = aimPitch + turned.look.pitch;
    plain.place(view, volumes, dt, plainPlace);
    view.yaw = yaw;
    view.pitch = aimPitch;
    aim.place(view, volumes, dt, aimPlace);
    eye.set(x, y + STANDING - 0.07, z);
    camera.position.copy(own ? eye : aimPlace);
    camera.quaternion.setFromEuler(new THREE.Euler(aimPitch, yaw, 0, "YXZ"));
    was.copy(camera.position);
    turned.place(yaw, aimPitch, own ? null : view, aim, aimPlace, eye, own, camera, volumes, dt);
    turned.turn(camera);
    if (turned.look.active) {
      const gap = gapTo(camera.position, volumes);
      if (gap < seen.gap) Object.assign(seen, { gap, t });
      seen.floor = Math.min(seen.floor, camera.position.y - y);
      const facing = new THREE.Vector3(0, 0, -1).applyQuaternion(camera.quaternion);
      const [toYaw, toPitch] = [yaw + turned.look.yaw, aimPitch + turned.look.pitch];
      closeTo(facing.x, -Math.sin(toYaw) * Math.cos(toPitch), 1e-6);
      closeTo(facing.y, Math.sin(toPitch), 1e-6);
      seen.most = Math.max(seen.most, Math.abs(turned.look.yaw));
    }
    if (i > 0) {
      const turn = Math.hypot(turned.look.yaw - before, 0) * 2.3;
      const step = Math.hypot(camera.position.x - last.x - vx * dt, camera.position.y - last.y, camera.position.z - last.z - vz * dt) - (Math.abs(turned.look.yaw - before) > 3 ? 6 : turn);
      seen.plain = Math.max(seen.plain, plainPlace.distanceTo(plainLast) - (Math.abs(turned.look.yaw - before) > 3 ? 6 : turn));
      if (step > seen.step) Object.assign(seen, { step, stepAt: t });
    }
    before = turned.look.yaw;
    last.copy(camera.position);
    plainLast.copy(plainPlace);
    seen.end = camera.position.distanceTo(was);
  }
  return seen;
}

describe("looking round, the camera", () => {
  const VOLUMES = volumesOf(LIVE_WORLD);

  test("in the open it goes round him, and ends in the very place of the aim's camera", () => {
    const seen = lookRound({ volumes: [], x: 0, z: 0, yaw: 0.4, aimPitch: -0.1 });
    assert.ok(seen.most > 5.5, `${seen.most / DEG}`);
    assert.equal(seen.end, 0);
    assert.ok(seen.step < 0.12, `${seen.step}`);
  });

  test("beside the walls and covers of the maps it opens none, goes under no floor, and does not jump", () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let worst = 0;
    for (const volumes of [VOLUMES, volumesOf(SALTERN_WORLD)]) {
      let rounds = 0;
      while (rounds < 200) {
        const wall = volumes[Math.floor(random() * volumes.length)];
        const x = wall.center[0] + (random() - 0.5) * (wall.size[0] + 3);
        const z = wall.center[2] + (random() - 0.5) * (wall.size[2] + 3);
        if (gapTo({ x, y: 0.4, z }, volumes) < 0.36 || gapTo({ x, y: STANDING, z }, volumes) < 0.36 || gapTo({ x, y: 1.1, z }, volumes) < 0.36) continue;
        rounds += 1;
        const seen = lookRound({ volumes, x, z, yaw: random() * 6.28, speed: (random() - 0.5) * 500, pitchTo: (random() - 0.5) * 40, aimPitch: (random() - 0.5) * 0.4 });
        const text = `${x.toFixed(2)}, ${z.toFixed(2)}: ${JSON.stringify(seen)}`;
        assert.ok(seen.gap >= ROOM - 2e-3, text);
        assert.ok(seen.floor > 0.1, text);
        assert.equal(seen.end, 0, text);
        worst = Math.max(worst, seen.step - seen.plain);
      }
    }
    // Out from a wall and home within 0.2 s: more than the same turn of the aim, but no more than the way back is quick.
    assert.ok(worst < 0.4, `${worst} m in one frame`);
  });

  test("in the eye it stays beside the head, off the wall he stands at, and ends exactly on the aim", () => {
    const wall = { center: [0.35 + 0.25, 1.5, 0], size: [0.5, 3, 30] };
    const own = lens.clone();
    own.near = 0.05;
    for (const yaw of [0, 90, 180, 270]) {
      for (const speed of [240, -240]) {
        const seen = lookRound({ volumes: [wall], x: 0, z: 0, yaw: yaw * DEG, own: 1, speed, pitchTo: -60 });
        assert.ok(seen.most <= LOOK_AROUND.ownSide * DEG + 1e-9 && seen.most > 1.7);
        assert.ok(seen.gap >= cameraRoomFor(own), `${yaw}: ${seen.gap}`);
        assert.equal(seen.end, 0);
        assert.ok(seen.step < 0.05, `${seen.step}`);
      }
    }
  });
});
