// The camera behind the shoulder, over runs of the real movement on the live maps.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { LIVE_WORLD, MOVEMENT_WORLD, SALTERN_WORLD } from "./live-maps-sweeps.mjs";

const { ThirdCamera, createThirdView, cameraRoomFor } = await loadModule("/src/game/scene/runtime/third-camera.ts");
const { createPeekRoom, createPeekView, eyeRoomFor, findPeekRoom } = await loadModule("/src/game/scene/runtime/peek-room.ts");
const { play } = await loadModule("/src/sim/movement/lab-run.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");
const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });
const { PRACTICE_MAPS } = await loadModule("/src/game/scene/practice-maps.ts");
const { createMoveWorld, isFree } = await loadModule("/src/sim/movement/world.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");

const DEG = Math.PI / 180;
const volumesOf = (world) => world.boxes.filter(({ maxY }) => maxY < 50).map((b) => ({
  center: [(b.minX + b.maxX) / 2, (b.minY + b.maxY) / 2, (b.minZ + b.maxZ) / 2],
  size: [b.maxX - b.minX, b.maxY - b.minY, b.maxZ - b.minZ],
}));
const VOLUMES = volumesOf(LIVE_WORLD);
const lens = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 100);
const ROOM = cameraRoomFor(lens);
const STANDING = 1.75;

/** Metres between a point and the nearest block; negative inside. */
const gapTo = (p, volumes = VOLUMES) => Math.min(...volumes.map(({ center, size }) => {
  const d = center.map((c, i) => Math.abs([p.x, p.y, p.z][i] - c) - size[i] / 2);
  return Math.hypot(...d.map((v) => Math.max(0, v))) + Math.min(0, Math.max(...d));
}));

/** One run of the player, with the camera behind him: the biggest step it makes of its own, and the least air round it. */
function follow({ start, maxS, drive, pitch = () => 0 }, camera = new ThirdCamera(), world = LIVE_WORLD, volumes = VOLUMES) {
  const keys = [];
  const { rows } = play(world, { start: { y: 0, ...start }, maxS, drive: (state, t, memory) => {
    const next = { yaw: start.yaw, ...drive(t, state, memory) };
    keys.push(next);
    return next;
  } }, { hz: 60 });
  const view = createThirdView();
  const out = new THREE.Vector3();
  const last = new THREE.Vector3();
  const seen = { step: 0, gap: Infinity, at: null, places: [] };
  let height = STANDING;
  rows.forEach((row, i) => {
    const key = keys[i];
    const yaw = key.yaw * DEG;
    const before = rows[i - 1] ?? row;
    height = THREE.MathUtils.damp(height, row.mode === "slide" ? STANDING - 0.42 : row.crouched ? STANDING - 0.3 : STANDING, 12, 1 / 60);
    const speed = key.shift && key.w ? 6.6 : 5;
    const [side, ahead] = [(key.d ? 1 : 0) - (key.a ? 1 : 0), (key.w ? 1 : 0) - (key.s ? 1 : 0)];
    const share = speed / (Math.hypot(side, ahead) || 1);
    Object.assign(view, {
      x: row.x, y: row.y, z: row.z, pivotY: row.y + height, yaw, pitch: pitch(row.t) * DEG, arm: 2.25, shoulder: 0.2, room: ROOM,
      velocityX: (row.x - before.x) * 60, velocityZ: (row.z - before.z) * 60,
      wishX: (side * Math.cos(yaw) - ahead * Math.sin(yaw)) * share, wishZ: (-side * Math.sin(yaw) - ahead * Math.cos(yaw)) * share,
      // No way down is worked out here: a flat bit of air is enough for the lookahead.
      landsS: row.mode === "ground" || row.mode === "slide" ? 0 : 0.3,
    });
    camera.place(view, volumes, 1 / 60, out);
    seen.gap = Math.min(seen.gap, gapTo(out, volumes));
    if (i > 0) {
      const turned = keys[i - 1].yaw === key.yaw ? 0 : 2.3 * Math.abs(key.yaw - keys[i - 1].yaw) * DEG;
      const own = Math.hypot(out.x - last.x - (row.x - before.x), out.y - last.y - (row.y - before.y), out.z - last.z - (row.z - before.z)) - turned;
      if (own > seen.step) {
        seen.step = own;
        seen.at = { t: row.t, x: row.x, z: row.z, y: row.y, yaw: key.yaw };
      }
    }
    last.copy(out);
    seen.places.push(out.clone().sub(new THREE.Vector3(row.x, row.y, row.z)).length());
  });
  seen.camera = last;
  return seen;
}

/** A jump or drop with the game's own driver, and what the camera does in every frame of it. */
function drop({ map, world, at: [x, y, z, yawDeg], keys, jumpAt, pitch = 0, hz, seconds = 1.6 }) {
  const driver = new MovementDriver(world);
  const yaw = yawDeg * DEG;
  let now = 50_000;
  driver.place(x, y, z, yaw, false);
  driver.advance(now, yaw);
  const key = (code, down) => driver.key(code, down, KEYS, {}, now, now);
  for (const code of keys) key(code, true);
  const camera = new ThirdCamera();
  const view = createThirdView();
  const out = new THREE.Vector3();
  const seen = { jerk: 0, back: 0, near: Infinity, last: 0, gap: Infinity, ownFall: 0, bump: 0 };
  let feet = y;
  let height = null;
  const steps = [];
  const heights = [];
  let before = null;
  let jumped = 0;
  for (let i = 0; i < seconds * hz; i += 1) {
    if (jumped === 0 && i / hz >= jumpAt) jumped = i, key("Space", true);
    if (jumped > 0 && i - jumped === Math.round(hz * 0.12)) key("Space", false);
    now += 1000 / hz;
    const me = driver.advance(now, yaw);
    const { footing } = driver;
    camera.place(Object.assign(view, {
      x: me.x, y: me.y, z: me.z, pivotY: me.y + footing.camera + STANDING, floorY: me.y + footing.floor,
      yaw, pitch: pitch * DEG, arm: 2.25, shoulder: 0.2, room: ROOM,
      velocityX: me.vx, velocityZ: me.vz, wishX: me.vx, wishZ: me.vz,
      away: footing.away, fall: footing.fall, landsS: footing.landsS,
    }), map.blockingVolumes, 1 / hz, out);
    seen.gap = Math.min(seen.gap, gapTo(out, map.blockingVolumes));
    // How much further down it goes in one frame of his fall than he does.
    if (height !== null && me.y < feet && !me.grounded) seen.ownFall = Math.max(seen.ownFall, height - out.y - (feet - me.y));
    feet = me.y;
    height = out.y;
    heights.push(height - view.pivotY);
    seen.last = (out.x - me.x) * Math.sin(yaw) + (out.z - me.z) * Math.cos(yaw);
    seen.back = Math.max(seen.back, seen.last);
    seen.near = Math.min(seen.near, seen.last);
    if (before !== null) steps.push(seen.last - before);
    before = seen.last;
  }
  // One frame that is unlike the one before it and the one after it.
  const oddOne = (list) => list.reduce((most, step, i) => (i === 0 || i === list.length - 1 ? most
    : Math.max(most, Math.min(Math.abs(step - list[i - 1]), Math.abs(step - list[i + 1])))), 0);
  seen.jerk = oddOne(steps);
  // The same for its height over the point it turns about.
  seen.bump = oddOne(heights.slice(1).map((at, i) => at - heights[i]));
  return seen;
}

const WALL_X = 33.5; // between the target range and the bot arena; he stands on its left
const beside = (more) => ({ start: { x: WALL_X - MOVE.radius - 0.001, z: -20, yaw: 0 }, maxS: 2, ...more });

describe("the camera behind the shoulder", () => {
  test("beside a wall the picture never opens it, whichever way he looks", () => {
    for (let yaw = -180; yaw < 180; yaw += 2) {
      for (const pitch of [-20, 0, 20]) {
        const { gap } = follow({ start: { ...beside().start, yaw }, maxS: 0.05, drive: () => ({}), pitch: () => pitch });
        assert.ok(gap >= ROOM - 1e-3, `${yaw}, ${pitch}: ${gap}`);
      }
    }
  });

  test("a peek toward a wall beside him never opens it, in the widest picture either", () => {
    const wall = { center: [0.35 + 0.25, 1.5, 0], size: [0.5, 3, 30] };
    const wide = new THREE.PerspectiveCamera(77.55, 21 / 9, 0.1, 100);
    for (const camera of [lens, wide]) {
      const peek = Object.assign(createPeekView(0.45), { nextHeight: STANDING, out: 0.45, eyeRoom: eyeRoomFor(camera, 1) });
      peek.centre.set(0, STANDING, 0);
      for (let yaw = -60; yaw <= 60; yaw += 2) {
        const room = createPeekRoom(0.45);
        findPeekRoom(Object.assign(peek, { yaw: yaw * DEG }), [wall], room);
        const place = new THREE.Vector3();
        new ThirdCamera().place(Object.assign(createThirdView(), {
          pivotY: STANDING, yaw: yaw * DEG, arm: 2.25, shoulder: 0.2, side: room.right, room: cameraRoomFor(camera),
        }), [wall], 1 / 60, place);
        const up = camera.near * Math.tan((camera.fov * DEG) / 2);
        for (const side of [-1, 1]) {
          const corner = place.x - Math.sin(yaw * DEG) * camera.near + Math.cos(yaw * DEG) * side * up * camera.aspect;
          assert.ok(corner < 0.35, `${camera.fov}, ${yaw}: ${corner - 0.35} m in the wall`);
        }
      }
    }
    // With the default picture the peek goes as far as ever.
    assert.equal(eyeRoomFor(lens, 1), eyeRoomFor(lens));
  });

  test("turning beside a wall it moves in and out evenly", () => {
    for (const speed of [30, 90, 180]) {
      for (const side of [1, -1]) {
        const { step, at } = follow(beside({ maxS: 400 / speed, drive: (t) => ({ yaw: (t < 0.2 ? t * t * 2.5 : t - 0.1) * speed * side }) }));
        assert.ok(step < 0.25, `${speed * side} degrees a second: ${step} m in one frame, ${JSON.stringify(at)}`);
      }
    }
  });

  test("a flick of the mouse seldom brings it in for a wall the turn never gets to", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const out = new THREE.Vector3();
    let flicks = 0;
    let tooNear = 0;
    while (flicks < 600) {
      const x = -77 + 154 * random();
      const z = -50 + 58 * random();
      const away = gapTo({ x, y: 1, z });
      if (away < MOVE.radius || away > 3) continue;
      flicks += 1;
      const seconds = 0.1 + 0.25 * random();
      const turn = (random() - 0.5) * 220 * DEG;
      const from = random() * 360 * DEG;
      const camera = new ThirdCamera();
      let nearest = Infinity;
      let needed = Infinity;
      for (let t = -0.1; t < 0.8; t += 1 / 60) {
        const yaw = from + turn * THREE.MathUtils.smoothstep(t, 0, seconds);
        const view = Object.assign(createThirdView(), { x, z, pivotY: STANDING, yaw, arm: 2.25, shoulder: 0.2, room: ROOM });
        camera.place(view, VOLUMES, 1 / 60, out);
        nearest = Math.min(nearest, out.distanceTo(new THREE.Vector3(x, STANDING, z)));
        // What this moment alone would need.
        new ThirdCamera().place(view, VOLUMES, 1 / 60, out);
        needed = Math.min(needed, out.distanceTo(new THREE.Vector3(x, STANDING, z)));
      }
      if (needed - nearest > 0.3) tooNear += 1;
    }
    assert.ok(tooNear <= 24, `${tooNear} of ${flicks}`);
  });

  test("sprinting past a high cover and in behind it, it does not jump", () => {
    const cover = VOLUMES.find(({ center, size }) => size[1] > 2 && size[0] > 2 && Math.abs(center[0] - 48) < 1);
    assert.ok(cover, "a high cover");
    const [x, , z] = cover.center;
    const [w, , d] = cover.size;
    for (const side of [1, -1]) {
      for (let away = 0.5; away < 1; away += 0.1) {
        const { step, gap } = follow({
          start: { x: x + side * (w / 2 + away), z: z + d / 2 + 4, yaw: 0 }, maxS: 2.5,
          drive: (_, state) => ({ w: true, shift: true, [side > 0 ? "a" : "d"]: state.z < z - d / 2 - 0.4 }),
        });
        assert.ok(step < 0.35, `${away * side}: ${step} m in one frame`);
        assert.ok(gap >= ROOM - 1e-3, `${away * side}: ${gap}`);
      }
    }
  });

  test("ducked at a low wall he is never hidden while he looks up", () => {
    // As the walkway of the range had one until it got a roof.
    const wall = { center: [0, 0.55, 9.25], size: [150, 1.1, 0.5], material: "wall" };
    const world = createMoveWorld({ walkableSurfaces: [{ kind: "slab", minX: -80, maxX: 80, minZ: -80, maxZ: 20, y: 0 }], blockingVolumes: [wall] });
    const top = wall.center[1] + wall.size[1] / 2;
    const z = wall.center[2] - wall.size[2] / 2 - MOVE.radius - 0.001;
    const seen = follow({ start: { x: 5, z, yaw: 0 }, maxS: 4, drive: () => ({ crouch: true }), pitch: (t) => Math.max(0, t - 1) * 16 }, new ThirdCamera(), world, [wall]);
    assert.ok(seen.step < 0.2, `${seen.step} m in one frame`);
    // The line from the lens to the head goes over the wall.
    const head = STANDING - 0.3 - 0.15;
    const back = seen.camera.z - z;
    const edge = wall.size[2] + MOVE.radius;
    if (back > edge) assert.ok(head + ((seen.camera.y - head) * edge) / back > top);
  });

  test("on the open range nothing moves it", () => {
    const { places } = follow({ start: { x: 0, z: 0, yaw: 0 }, maxS: 1, drive: () => ({ w: true }) });
    assert.ok(places.every((far) => Math.abs(far - Math.hypot(2.25, 0.2, STANDING)) < 1e-6));
  });

  test("a jump or drop off a block that is then behind him: no frame of its own", () => {
    const saltern = { map: PRACTICE_MAPS.saltern, world: SALTERN_WORLD };
    const lab = { map: PRACTICE_MAPS.lab, world: MOVEMENT_WORLD };
    const places = {
      "the pump deck": { ...saltern, at: [-5, 2.4, 2.9, 180], keys: ["KeyW"], jumpAt: 0.08 },
      "the pump deck, no jump": { ...saltern, at: [-5, 2.4, 3.3, 180], keys: ["KeyW"], jumpAt: Infinity },
      "the pump deck, sprinting": { ...saltern, at: [-5, 2.4, 1, 180], keys: ["ShiftLeft", "KeyW"], jumpAt: 0.35 },
      "the court table": { ...saltern, at: [0, 1.3, 15.9, 0], keys: ["KeyW"], jumpAt: 0.08 },
      "the court table, no jump": { ...saltern, at: [0, 1.3, 15.6, 0], keys: ["KeyW"], jumpAt: Infinity },
      "a deck of the movement map": { ...lab, at: [51.5, 2.4, 46, 0], keys: ["KeyW"], jumpAt: Infinity },
      "steps of the movement map": { ...lab, at: [15, 2, 18.6, 180], keys: ["ShiftLeft", "KeyW"], jumpAt: 0.3 },
    };
    for (const [name, place] of Object.entries(places)) {
      for (const hz of [60, 144, 200]) {
        const { jerk, gap } = drop({ ...place, hz });
        assert.ok(jerk < 0.09, `${name}, ${hz} frames a second: ${(jerk * 100).toFixed(1)} cm`);
        assert.ok(gap >= ROOM - 0.02, `${name}, ${hz}: ${gap}`);
      }
    }
  });

  test("off the deck over the tunnel it falls with him: the tunnel's ceiling is no roof for what comes from above", () => {
    const places = [
      ["north", [0, 2.4, -3, 0]], ["south", [0, 2.4, 3, 180]], ["on a slant", [-3, 2.4, -2, -30]], ["on the other slant", [3, 2.4, -2, 30]],
    ];
    for (const [name, at] of places) {
      for (const keys of [["KeyW"], ["ShiftLeft", "KeyW"]]) {
        for (const pitch of [-12, 0, 12]) {
          for (const hz of [60, 144, 200]) {
            const { ownFall, gap } = drop({ map: PRACTICE_MAPS.saltern, world: SALTERN_WORLD, at, keys, jumpAt: Infinity, pitch, hz });
            const place = `${name}, ${keys}, ${pitch} degrees, ${hz} frames a second`;
            assert.ok(ownFall < 0.02, `${place}: ${(ownFall * 100).toFixed(1)} cm further down than he fell`);
            assert.ok(gap >= ROOM - 0.02, `${place}: ${gap}`);
          }
        }
      }
    }
  });

  test("walking backward or sideways under the deck while he looks down, it goes lower evenly", () => {
    const saltern = { map: PRACTICE_MAPS.saltern, world: SALTERN_WORLD, jumpAt: Infinity };
    const lab = { map: PRACTICE_MAPS.lab, world: MOVEMENT_WORLD, jumpAt: Infinity };
    const places = {
      "back into the north mouth": { ...saltern, at: [0, 0, -7.5, 0], keys: ["KeyS"] },
      "back into the north mouth on a slant": { ...saltern, at: [-2, 0, -7.5, 10], keys: ["KeyS"] },
      "back into the south mouth": { ...saltern, at: [1, 0, 7.5, 170], keys: ["KeyS"] },
      "to the right into the north mouth": { ...saltern, at: [-1, 0, -7.5, -30], keys: ["KeyD"] },
      "to the left into the north mouth": { ...saltern, at: [0, 0, -7.5, 30], keys: ["KeyA"] },
      "back under the low roof": { ...lab, at: [-10, 0, 62.5, 0], keys: ["KeyS"] },
    };
    for (const [name, place] of Object.entries(places)) {
      for (const pitch of [-8, -15, -22]) {
        for (const hz of [60, 144, 240]) {
          const { bump, gap } = drop({ ...place, pitch, hz });
          const where = `${name}, ${-pitch} degrees down, ${hz} frames a second`;
          assert.ok(bump < 0.04, `${where}: ${(bump * 100).toFixed(1)} cm in one frame`);
          assert.ok(gap >= ROOM - 0.02, `${where}: ${gap}`);
        }
      }
    }
  });

  test("looking down in the fall off the deck, it does not drop when he lands either", () => {
    const places = [[0, 2.4, -3, 0], [0, 2.4, 3, 180], [-3, 2.4, -2, -30], [3, 2.4, -2, 30]];
    for (const at of places) {
      for (const pitch of [-8, -15, -22]) {
        for (const hz of [60, 144, 240]) {
          const { bump } = drop({ map: PRACTICE_MAPS.saltern, world: SALTERN_WORLD, at, keys: ["KeyW"], jumpAt: Infinity, pitch, hz });
          assert.ok(bump < 0.04, `${at}, ${-pitch} degrees down, ${hz} frames a second: ${(bump * 100).toFixed(1)} cm in one frame`);
        }
      }
    }
  });

  test("backing up so that it comes under a low roof before he does, it does not jump along the ground either", () => {
    const saltern = { map: PRACTICE_MAPS.saltern, world: SALTERN_WORLD, keys: ["KeyS"], jumpAt: Infinity, seconds: 2 };
    const places = {
      "past the table": { ...saltern, at: [-1.988, 0, 19.042, 163.9] },
      "along the table": { ...saltern, at: [0.646, 0, 18.541, 121.3] },
      "beside the tunnel, looking up": { ...saltern, at: [2.598, 0, 7.132, -24.1], pitch: 4 },
    };
    for (const [name, place] of Object.entries(places)) {
      for (const hz of [60, 144, 240]) {
        const { jerk, gap } = drop({ ...place, hz });
        assert.ok(jerk < 0.08, `${name}, ${hz} frames a second: ${(jerk * 100).toFixed(1)} cm in one frame`);
        assert.ok(gap >= ROOM - 0.02, `${name}, ${hz} frames a second: ${gap}`);
      }
    }
  });

  test("backing up to a table it looks over, it goes in to him first and down past the edge then", () => {
    const saltern = { map: PRACTICE_MAPS.saltern, world: SALTERN_WORLD, keys: ["KeyS"], jumpAt: Infinity, seconds: 1.2 };
    for (const [at, pitch] of [[[2.42, 0, 18.2, 178], -20], [[0, 0, 12, 0], -8], [[-3, 0, 12, 15], -14]]) {
      for (const hz of [60, 144, 240]) {
        const { jerk, bump, gap } = drop({ ...saltern, at, pitch, hz });
        const where = `${at}, ${-pitch} degrees down, ${hz} frames a second`;
        // Going in at its fastest it makes 22 cm in a frame of 60: that start is no jump to him. It was 57 to 77 cm.
        assert.ok(jerk < 0.25, `${where}: ${(jerk * 100).toFixed(1)} cm in one frame`);
        assert.ok(bump < 0.1, `${where}: ${(bump * 100).toFixed(1)} cm of its height in one frame`);
        assert.ok(gap >= ROOM - 0.02, `${where}: ${gap}`);
      }
    }
  });

  test("a jump on open ground takes it back softly, and it comes home again", () => {
    const open = { map: PRACTICE_MAPS.lab, world: MOVEMENT_WORLD, at: [0, 0, 5, 0], keys: [], jumpAt: 0.1 };
    for (const hz of [60, 144, 200]) {
      const { back, jerk, last } = drop({ ...open, hz, seconds: 3 });
      // Not more: the further it goes, the more he shrinks and grows with every jump.
      assert.ok(back > 2.6 && back <= 2.75, `${back}`);
      assert.ok(jerk < 0.03, `${jerk}`);
      assert.ok(Math.abs(last - 2.25) < 0.005, `${last}`);
    }
  });

  test("a jump under a roof leaves it behind him", () => {
    // Looking a little down the camera is higher than he is: it once came in to his back in one frame.
    for (const pitch of [0, -6, -12]) {
      for (const hz of [60, 144, 200]) {
        for (const z of [71.2, 69.8, 67.3]) {
          const { jerk, near } = drop({ map: PRACTICE_MAPS.lab, world: MOVEMENT_WORLD, at: [-10, 0, z, 0], keys: ["KeyW"], jumpAt: 0.2, pitch, hz, seconds: 1.2 });
          assert.ok(jerk < 0.1, `${pitch} degrees, z ${z}, ${hz}: ${jerk}`);
          assert.ok(near > 1.4, `${pitch} degrees, z ${z}, ${hz}: ${near}`);
        }
      }
    }
  });

  test("standing up in front of a low roof he slid under does not bring it in to his back", () => {
    const roof = { center: [0, 1.45, 0], size: [3, 0.3, 4] };
    for (const hz of [60, 144, 200]) {
      const camera = new ThirdCamera();
      const view = createThirdView();
      const out = new THREE.Vector3();
      for (let i = 0; i < hz * 0.9; i += 1) {
        const z = 4 - (10 * i) / hz;
        // Up again once he is out from under it.
        const up = THREE.MathUtils.smoothstep(-2.2 - z, 0, 1.5);
        Object.assign(view, { z, pivotY: 1.05 + (STANDING - 1.05) * up, arm: 2.25, shoulder: 0.2, velocityZ: -10, wishZ: -10, room: ROOM });
        camera.place(view, [roof], 1 / hz, out);
        assert.ok(out.z - z > 1.9, `${hz}: ${out.z - z} behind him at ${z}`);
        assert.ok(gapTo(out, [roof]) > ROOM - 0.02, `${hz}: ${gapTo(out, [roof])}`);
      }
    }
  });

  test("under a low roof it stays between the floor and the roof, and in sight of him", () => {
    const roof = { center: [0, 2.05, -5], size: [4, 1.5, 4] };
    const camera = new ThirdCamera();
    const view = createThirdView();
    const out = new THREE.Vector3();
    let last = null;
    for (let z = 0; z > -11; z -= 0.1) {
      Object.assign(view, { x: 0, y: 0, z, pivotY: 1.33, arm: 2.25, shoulder: 0.2, room: ROOM, velocityZ: -6, wishZ: -6 });
      camera.place(view, [roof], 1 / 60, out);
      const inside = Math.max(Math.abs(out.x) - 2, Math.abs(out.z + 5) - 2, Math.abs(out.y - 2.05) - 0.75);
      assert.ok(inside > 0.1, `z ${z}: ${inside}`);
      assert.ok(Math.abs(out.z - z) > 1.5, `z ${z}: only ${out.z - z} m behind him`);
      if (last) assert.ok(out.distanceTo(last) < 0.25, `z ${z}: ${out.distanceTo(last)}`);
      last = out.clone();
    }
  });

  test("random runs: never in a block, and rarely a jump", () => {
    let seed = 7;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    let jumps = 0;
    let runs = 0;
    while (runs < 150) {
      const start = { x: 36 + 34 * random(), z: -36 + 45 * random(), yaw: random() * 360 };
      if (!isFree(LIVE_WORLD, start.x, start.z, 0, MOVE.stand, -1)) continue;
      runs += 1;
      const parts = [];
      let yaw = start.yaw;
      for (let t = 0; t < 3; t += 0.5) {
        const mouse = random() < 0.5 ? 0 : (random() - 0.5) * 160;
        parts.push({ t, yaw, mouse, keys: { w: random() < 0.7, a: random() < 0.3, d: random() < 0.3, shift: random() < 0.6, jump: random() < 0.15 } });
        yaw += mouse * 0.5;
      }
      const drive = (t) => {
        const part = parts[Math.min(parts.length - 1, Math.floor(t / 0.5))];
        return { ...part.keys, yaw: part.yaw + part.mouse * (t - part.t) };
      };
      const { step, gap } = follow({ start, maxS: 3, drive });
      assert.ok(gap >= ROOM - 2e-3, `run ${runs}: ${gap}`);
      if (step > 0.3) jumps += 1;
    }
    assert.ok(jumps <= 4, `${jumps} of ${runs} runs with a jump`);
  });
});
