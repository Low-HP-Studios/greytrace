import assert from "node:assert/strict";
import { test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { BulletPool } = await loadModule("/src/game/scene/runtime/bullets.ts");
const { GUN_FAMILIES, GUN_RULES } = await loadModule("/src/game/weapons/gun-rules.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");

const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const near = (actual, expected, within, message) =>
  assert.ok(Math.abs(actual - expected) <= within, `${message}: ${actual}, expected ${expected} within ${within}`);

/** Entry of a ray into a ball, or -1. */
function rayBall(origin, direction, centre, radius) {
  const offset = origin.clone().sub(centre);
  const b = offset.dot(direction);
  const c = offset.lengthSq() - radius * radius;
  const h = b * b - c;
  if (h < 0) return -1;
  const t = -b - Math.sqrt(h);
  return t >= 0 ? t : c <= 0 ? 0 : -1;
}

/**
 * A range without a picture. Targets are balls ("head") that are drawn at the
 * end of each frame, as in the game: the bullets fly after the targets have
 * stepped and before they are drawn. `path(seconds)` gives a moving one's place.
 */
function createRange({ walls = [] } = {}) {
  const range = { ms: 1000, hits: [], stops: [], rings: [], takenBack: 0, targets: [], walls };
  const handles = new Map();
  range.add = (id, { at, path = null, radius = 0.12 }) => {
    const target = { id, disabled: false };
    const drawn = path ? path(range.ms / 1000) : at.clone();
    const handle = {
      targetId: id,
      root: { visible: true, matrixWorld: new THREE.Matrix4() },
      middle: drawn,
      drawn,
      path,
      // It has stood there for a while.
      aliveFrom: 0,
      raycast(ray, max, out) {
        const t = rayBall(ray.origin, ray.direction, drawn, radius);
        if (t < 0 || t > max) return false;
        out.id = id;
        out.zone = "head";
        out.distance = t;
        out.point.copy(ray.direction).multiplyScalar(t).add(ray.origin);
        return true;
      },
    };
    if (path) handle.moved = v3(0, 0, 0);
    range.targets.push(target);
    handles.set(id, handle);
    return { target, handle };
  };
  const pool = new BulletPool({
    getTargets: () => range.targets,
    getHandle: (id) => handles.get(id),
    castWorld(origin, direction, max) {
      let best = null;
      for (const wall of walls) {
        const t = new THREE.Ray(origin, direction).intersectBox(wall, v3(0, 0, 0));
        const distance = t ? t.distanceTo(origin) : Infinity;
        if (distance > 0 && distance <= max && distance < (best?.distance ?? Infinity)) {
          best = { point: t, normal: v3(0, 0, 1), distance, object: wall, face: null };
        }
      }
      return best;
    },
    onTarget(bullet, hit, metres, nowMs) {
      range.hits.push({ id: hit.id, shot: bullet.shot, pellet: bullet.pellet, distance: hit.distance, metres, nowMs, point: hit.point.clone() });
      range.onHit?.(hit.id);
    },
    onStop(bullet, nowMs) {
      range.stops.push({ shot: bullet.shot, pellet: bullet.pellet, point: bullet.hasWorld ? bullet.world.point.clone() : null, nowMs });
    },
    onMiss: (point, restart, nowMs) => range.rings.push({ point: point.clone(), restart, nowMs }),
    onMissTakenBack: () => { range.takenBack += 1; },
  });
  range.pool = pool;
  /** One frame; `shoot` runs where the game fires. */
  range.frame = (ms, shoot = () => {}) => {
    range.ms += ms;
    for (const handle of handles.values()) {
      if (handle.path) handle.moved.copy(handle.path(range.ms / 1000)).sub(handle.drawn);
    }
    shoot(range.ms);
    pool.step(range.ms);
    for (const handle of handles.values()) if (handle.path) handle.drawn.add(handle.moved);
  };
  range.shoot = (from, way, { speed = 340, ago = 0, eye = from, muzzle = null, pellet = 0, weaponId = "viper" } = {}) =>
    pool.launch(
      { weaponId, pelletIndex: pellet, firedAtMs: range.ms - ago, origin: from, direction: way.clone().normalize() },
      speed, eye, muzzle,
    );
  range.frame(16);
  return range;
}

const EYE = v3(0, 1.6, 0);
const AHEAD = v3(0, 0, -1);
const wallAt = (z) => new THREE.Box3(v3(-50, -1, z - 1), v3(50, 20, z));
const run = (range, frames, ms = 1000 / 60) => {
  for (let i = 0; i < frames; i += 1) range.frame(ms);
};

/** When and where a flying bullet meets a ball on its real path, in small steps; null: never. */
function truth(path, radius, firedS, way, speed, stop) {
  let last = v3(0, 0, 0).copy(EYE).addScaledVector(way, 5);
  const steps = Math.ceil((stop - 5) / speed / 0.0002);
  for (let i = 1; i <= steps; i += 1) {
    const age = i * 0.0002;
    const now = v3(0, 0, 0).copy(EYE).addScaledVector(way, Math.min(stop, 5 + speed * age));
    const centre = path(firedS + age);
    const piece = now.clone().sub(last);
    const length = piece.length();
    if (length > 0) {
      const t = rayBall(last, piece.multiplyScalar(1 / length), centre, radius);
      if (t >= 0 && t <= length) return age;
    }
    last = now;
  }
  return null;
}

test("a strafing head is hit or missed as it really is, at 30, 60 and 144 frames a second", () => {
  for (const [fps, allowed] of [[30, 0.02], [60, 0.01], [144, 0.005]]) {
    const random = createRandom(fps);
    let wrong = 0;
    let unmoved = 0;
    let hit = 0;
    const shots = 500;
    for (let i = 0; i < shots; i += 1) {
      const z = -(10 + random() * 50);
      const turn = random() * 6;
      const speed = [340, 480, 800, 240, 1100][i % 5];
      // Side to side at up to 5.5 m/s, with real turns.
      const path = (s) => v3(1.2 * Math.sin(4.58 * s + turn), 1.6, z);
      const range = createRange({ walls: [wallAt(z - 4)] });
      const { handle } = range.add("bot", { path });
      run(range, 2, 1000 / fps);
      range.frame(1000 / fps, (nowMs) => {
        const ago = (random() * 1000) / fps;
        const firedS = (nowMs - ago) / 1000;
        const arrives = firedS + (Math.hypot(z) - 5) / speed;
        // Spread over the head and just beside it: most aims are near its rim.
        const aim = path(arrives).add(v3((random() - 0.5) * 0.32, (random() - 0.5) * 0.2, 0));
        const way = aim.sub(EYE).normalize();
        range.expected = truth(path, 0.12, firedS, way, speed, (-z + 4) / -way.z) !== null;
        range.firedS = firedS;
        range.shoot(EYE, way, { speed, ago });
        const still = rayBall(EYE, way, handle.drawn, 0.12) >= 0;
        if (still !== range.expected) unmoved += 1;
      });
      run(range, Math.ceil(0.3 * fps), 1000 / fps);
      assert.equal(range.hits.length + range.stops.length, 1, "every shot ends once");
      if (range.expected) hit += 1;
      if ((range.hits.length === 1) !== range.expected) wrong += 1;
    }
    assert.ok(hit > shots * 0.3 && hit < shots * 0.9, `${hit} of ${shots} hit: a fair mix`);
    assert.ok(unmoved > shots * 0.2, "an instant shot would get many of these wrong");
    assert.ok(wrong <= shots * allowed, `${wrong} of ${shots} wrong at ${fps} fps`);
  }
});

test("a bullet arrives after the time of its speed, in the frame it is due", () => {
  const { close, middle, far } = GUN_FAMILIES;
  for (const [speed, ms] of [[close.bulletSpeed, 103], [middle.bulletSpeed, 73], [far.bulletSpeed, 44], [240, 146], [1100, 32]]) {
    for (const fps of [30, 60, 144]) {
      for (let i = 0; i < 20; i += 1) {
        const range = createRange({ walls: [wallAt(-60)] });
        range.add("dummy", { at: v3(0, 1.6, -40.12) });
        range.frame(1000 / fps);
        const ago = (i / 20) * (1000 / fps);
        let firedMs = 0;
        range.frame(1000 / fps, (nowMs) => {
          firedMs = nowMs - ago;
          range.shoot(EYE, AHEAD, { speed, ago });
        });
        run(range, fps / 4, 1000 / fps);
        assert.equal(range.hits.length, 1);
        const took = range.hits[0].nowMs - firedMs;
        assert.ok(took >= ms - 1 && took < ms + 1000 / fps + 1, `${speed} m/s at ${fps} fps: ${took} ms`);
      }
    }
  }
});

test("what stands still is hit where it was at the click, also when it breathes meanwhile", () => {
  const range = createRange({ walls: [wallAt(-60)] });
  const { handle } = range.add("dummy", { at: v3(0.115, 1.6, -40) });
  range.frame(16);
  range.frame(16, () => range.shoot(EYE, AHEAD));
  handle.drawn.x += 0.05;
  run(range, 20);
  assert.equal(range.hits[0]?.id, "dummy");
  near(range.hits[0].point.x, 0, 1e-9, "on the crosshair");
});

test("a dummy shot down meanwhile lets the bullet through to the next one, or to the wall", () => {
  for (const second of [true, false]) {
    const range = createRange({ walls: [wallAt(-60)] });
    const { target } = range.add("front", { at: v3(0, 1.6, -40) });
    if (second) range.add("behind", { at: v3(0, 1.6, -50) });
    range.frame(16);
    range.frame(16, () => range.shoot(EYE, AHEAD));
    target.disabled = true;
    run(range, 20);
    assert.deepEqual(range.hits.map((hit) => hit.id), second ? ["behind"] : []);
    assert.equal(range.stops.length, second ? 0 : 1);
  }
});

test("a wall covers what is behind it and not what is in front of it", () => {
  for (const [z, hit] of [[-20.2, true], [-30, false]]) {
    for (const path of [null, () => v3(0, 1.6, z)]) {
      const range = createRange({ walls: [wallAt(-20.4)] });
      range.add("target", { at: v3(0, 1.6, z), path });
      range.frame(16);
      range.frame(16, () => range.shoot(EYE, AHEAD));
      run(range, 20);
      assert.equal(range.hits.length, hit ? 1 : 0, `target at ${z}, ${path ? "a bot" : "a dummy"}`);
      assert.equal(range.stops.length, hit ? 0 : 1);
    }
  }
});

test("of two bodies that run past each other the front one is always hit", () => {
  for (const fps of [30, 60, 144]) {
    for (let i = 0; i < 40; i += 1) {
      const range = createRange({ walls: [wallAt(-60)] });
      // Both are on the line when the bullet gets there, 30 cm apart in depth.
      const meet = (range.ms + 100 + i) / 1000 + 25 / 340;
      range.add("behind", { path: (s) => v3(7 * (s - meet), 1.6, -30.4), radius: 0.3 });
      range.add("front", { path: (s) => v3(-7 * (s - meet), 1.6, -30.1), radius: 0.3 });
      let fired = false;
      while (range.hits.length + range.stops.length === 0) {
        range.frame(1000 / fps, (nowMs) => {
          const due = meet * 1000 - (25 / 340) * 1000;
          if (fired || nowMs < due) return;
          fired = true;
          range.shoot(EYE, AHEAD, { ago: nowMs - due });
        });
      }
      assert.deepEqual(range.hits.map((hit) => hit.id), ["front"], `${fps} fps, ${i}`);
    }
  }
});

test("a bot closer than the muzzle is hit in the frame of the shot", () => {
  const range = createRange({ walls: [wallAt(-60)] });
  range.add("bot", { path: () => v3(0, 1.6, -0.4) });
  range.frame(16);
  range.frame(16, () => range.shoot(EYE, AHEAD, { muzzle: v3(0.1, 1.5, -0.7) }));
  assert.equal(range.hits.length, 1);
  assert.equal(range.hits[0].nowMs, range.ms);
});

test("in third person nothing behind the player's eye is hit, and a touching bot is", () => {
  const camera = v3(0, 1.6, 3);
  for (const [z, hit] of [[1.5, false], [-0.4, true]]) {
    const range = createRange({ walls: [wallAt(-60)] });
    range.add("bot", { path: () => v3(0, 1.6, z) });
    range.frame(16);
    range.frame(16, () => range.shoot(camera, AHEAD, { eye: EYE, muzzle: v3(0.2, 1.4, -0.7) }));
    run(range, 30);
    assert.equal(range.hits.length, hit ? 1 : 0, `bot at ${z}`);
  }
});

test("something in front of the muzzle stops the bullet there", () => {
  // Right beside the crosshair's line, across the muzzle's.
  const corner = new THREE.Box3(v3(0.05, 0, -1.2), v3(1, 1.55, -1));
  const range = createRange({ walls: [corner, wallAt(-60)] });
  range.add("dummy", { at: v3(0, 1.6, -20) });
  range.frame(16);
  range.frame(16, () => range.shoot(EYE, AHEAD, { muzzle: v3(0.15, 1.45, -0.7) }));
  run(range, 20);
  assert.equal(range.hits.length, 0);
  assert.equal(range.stops.length, 1);
  near(range.stops[0].point.z, -1, 0.01, "on the corner");
});

test("the range for the damage counts from the muzzle", () => {
  const range = createRange();
  range.add("dummy", { at: v3(0, 1.6, -30.82) });
  range.frame(16);
  range.frame(16, () => range.shoot(EYE, AHEAD, { muzzle: v3(0, 1.6, -0.61) }));
  run(range, 20);
  near(range.hits[0].distance, 30, 0.001, "metres");
  near(range.hits[0].metres, 30, 0.001, "length of the flight");
});

test("a bullet waits while the clock stands still, and one long frame changes nothing", () => {
  const shoot = (frames) => {
    const range = createRange({ walls: [wallAt(-60)] });
    const from = range.ms;
    range.add("bot", { path: (s) => v3(4 * (s - from / 1000) - 0.6, 1.6, -40) });
    range.frame(16);
    range.frame(16, () => range.shoot(EYE, v3(0, 0, -1), { ago: 3 }));
    for (const ms of frames) range.frame(ms);
    return range;
  };
  const paused = shoot([16, ...Array(600).fill(0)]);
  assert.equal(paused.hits.length + paused.stops.length, 0);
  assert.equal(paused.pool.flying, 1);
  run(paused, 20);
  const plain = shoot([16, ...Array(20).fill(1000 / 60)]);
  const long = shoot([200]);
  for (const range of [paused, plain, long]) {
    assert.deepEqual(range.hits.map((hit) => hit.id), ["bot"]);
    assert.equal(range.pool.flying, 0);
  }
  near(paused.hits[0].metres, plain.hits[0].metres, 1e-6, "the same place on the way");
  near(long.hits[0].metres, plain.hits[0].metres, 1e-6, "also in one frame of 200 ms");
});

test("the Breach's pellets each land once, and none in a body that is already down", () => {
  const range = createRange({ walls: [wallAt(-60)] });
  const { target } = range.add("bot", { path: () => v3(0, 1.6, -20), radius: 0.5 });
  range.onHit = () => { target.disabled = range.hits.length >= 5; };
  range.frame(16);
  const { pellets } = GUN_RULES.breach;
  assert.ok(pellets.length > 5);
  range.frame(16, () => pellets.forEach((_, i) =>
    range.shoot(EYE, v3((i - 4) * 0.002, 0, -1), { pellet: i, weaponId: "breach" })));
  run(range, 30);
  assert.equal(range.hits.length, 5);
  assert.equal(range.stops.length, pellets.length - 5);
  assert.equal(new Set([...range.hits, ...range.stops].map((end) => end.pellet)).size, pellets.length);
  assert.equal(new Set(range.hits.map((hit) => hit.shot)).size, 1);
  assert.equal(range.rings.length, 0, "a shot that hit shows no miss");
});

const beside = (metres, z = -30) => ({ path: () => v3(metres, 1.6, z) });

test("a bullet that goes past somebody shows one ring before him, on its own line", () => {
  for (const [metres, rings] of [[0.6, 1], [1.2, 0]]) {
    const range = createRange({ walls: [wallAt(-60)] });
    range.add("bot", beside(metres));
    range.frame(16);
    range.frame(16, () => range.shoot(EYE, AHEAD));
    run(range, 30);
    assert.equal(range.rings.length, rings, `${metres} m beside`);
    if (!rings) continue;
    assert.ok(range.rings[0].point.distanceTo(v3(0, 1.6, -29.4)) < 1e-6);
    near(range.rings[0].nowMs, 1048 + (25 / 340) * 1000, 17.5, "as it goes past");
    assert.equal(range.stops.length, 1);
  }
});

test("no ring for the dead, for a bullet that hits the next one, or when it is switched off", () => {
  const cases = {
    dead: (range) => { range.add("bot", beside(0.5)).target.disabled = true; },
    dummyBehind: (range) => { range.add("bot", beside(0.5)); range.add("dummy", { at: v3(0, 1.6, -45) }); },
    botBehind: (range) => {
      range.add("bot", beside(0.5));
      const from = range.ms / 1000;
      // Not on the line yet when the bullet goes past the first one.
      const arrives = 0.048 + 40 / 340;
      range.add("runner", { path: (s) => v3(5 * (s - from - arrives), 1.6, -45) });
    },
    switchedOff: (range) => { range.add("bot", beside(0.5)); range.pool.missRing = false; },
  };
  for (const [name, prepare] of Object.entries(cases)) {
    const range = createRange({ walls: [wallAt(-60)] });
    prepare(range);
    range.frame(16);
    range.frame(16, () => range.shoot(EYE, AHEAD));
    run(range, 30);
    assert.equal(range.rings.length, 0, name);
    assert.equal(range.hits.length, name.endsWith("Behind") ? 1 : 0, name);
  }
});

test("whom a missed bullet went past is told with the ring on and off, also behind what stopped it", () => {
  const places = {
    ahead: [{ path: (s) => v3(4 * (s - 1.6) - 1, 1.6, -30) }, -60],
    low: [{ at: v3(0.1, 1.0, -30) }, -60],
    behindCover: [{ at: v3(0.5, 1.6, -30) }, -20],
    far: [{ at: v3(1.2, 1.6, -30) }, -60],
  };
  for (const [name, [place, wall]] of Object.entries(places)) {
    const [on, off] = [true, false].map((ring) => {
      const range = createRange({ walls: [wallAt(wall)] });
      range.add("bot", place);
      range.pool.missRing = ring;
      let passed = null;
      const { host } = range.pool;
      const { onStop } = host;
      host.onStop = (bullet, nowMs) => {
        passed = [bullet.passId, bullet.passAhead, bullet.passUp];
        onStop(bullet, nowMs);
      };
      run(range, 30);
      range.frame(16, () => range.shoot(EYE, AHEAD));
      run(range, 30);
      return { passed, rings: range.rings.length };
    });
    assert.deepEqual(on.passed, off.passed, name);
    assert.equal(on.passed[0], name === "far" ? "" : "bot", name);
    assert.equal(off.rings, 0, name);
    assert.equal(on.rings, name === "ahead" || name === "low" ? 1 : 0, `${name}: the ring as before`);
    if (name === "low") near(on.passed[2], 0.6, 1e-6, "above its middle");
    if (name === "ahead") assert.ok(Math.abs(on.passed[1]) > 0.05 && Math.abs(on.passed[1]) < 1, `along its way: ${on.passed[1]}`);
  }
});

test("where only who is in sight counts, a shot at a wall is at nobody hidden behind it, one into the sand before him still is", () => {
  const passed = (wall, onlyInSight) => {
    const range = createRange({ walls: [wall] });
    range.add("bot", { at: v3(0.5, 1.6, -30) });
    range.pool.onlyInSight = onlyInSight;
    let id = null;
    range.pool.host.onStop = (bullet) => { id = bullet.passId; };
    run(range, 3);
    range.frame(16, () => range.shoot(EYE, v3(0, -0.02, -1)));
    run(range, 30);
    return id;
  };
  const lowBlock = new THREE.Box3(v3(-50, -1, -21), v3(50, 1.3, -20));
  assert.equal(passed(wallAt(-20), false), "bot", "on the ranges cover counts");
  assert.equal(passed(wallAt(-20), true), "");
  assert.equal(passed(lowBlock, true), "bot", "he looks over it at him");
});

test("a spray beside a bot moves the ring at most every 150 ms", () => {
  const range = createRange({ walls: [wallAt(-60)] });
  range.add("bot", beside(0.5));
  range.frame(16);
  let next = range.ms + 16;
  for (let i = 0; i < 120; i += 1) {
    range.frame(1000 / 60, (nowMs) => {
      if (nowMs < next) return;
      range.shoot(EYE, AHEAD, { ago: nowMs - next });
      next += 60;
    });
  }
  const starts = range.rings.map((ring) => ring.nowMs);
  assert.ok(range.rings.every((ring) => ring.restart));
  assert.ok(starts.length >= 9 && starts.length <= 13, `${starts.length} rings in 2 s`);
  for (let i = 1; i < starts.length; i += 1) assert.ok(starts[i] - starts[i - 1] >= 150);
});

test("a target that is just back is not hit where it lay", () => {
  const range = createRange({ walls: [wallAt(-60)] });
  const { target } = range.add("bot", { path: () => v3(0, 1.6, -3) });
  target.disabled = true;
  run(range, 3);
  // The store brings it back within a frame, which React answers only after that one is drawn.
  range.frame(16, () => {
    target.disabled = false;
    range.shoot(EYE, AHEAD);
  });
  // A setting changed in the pause draws the range again without time.
  range.frame(0);
  range.frame(0);
  range.frame(16, () => range.shoot(EYE, AHEAD));
  assert.equal(range.hits.length, 0, "its bones are as last drawn: dead");
  range.frame(16, () => range.shoot(EYE, AHEAD));
  assert.equal(range.hits.length, 1);
});

test("nothing lands after the pool is cleared, or on a target whose area went off", () => {
  const range = createRange({ walls: [wallAt(-60)] });
  const { target } = range.add("bot", { path: () => v3(0, 1.6, -40) });
  range.frame(16);
  range.frame(16, () => range.shoot(EYE, AHEAD));
  range.pool.clear();
  run(range, 30);
  assert.equal(range.hits.length + range.stops.length, 0);
  range.frame(16, () => range.shoot(EYE, AHEAD));
  target.disabled = true;
  run(range, 30);
  assert.deepEqual([range.hits.length, range.stops.length], [0, 1]);
});

test("the pool takes any number of shots and lets go of the map", () => {
  const range = createRange({ walls: [wallAt(-160)] });
  for (let i = 0; i < 300; i += 1) range.frame(1, () => range.shoot(EYE, AHEAD));
  assert.equal(range.pool.flying, 64);
  assert.ok(range.pool.at(0).firedAtMs < range.pool.at(63).firedAtMs, "oldest first");
  run(range, 60);
  assert.equal(range.pool.flying, 0);
  assert.equal(range.pool.at(0), null);
});

test("a shot into the sky ends by itself", () => {
  const range = createRange();
  range.frame(16, () => range.shoot(EYE, v3(0, 1, -1)));
  run(range, 40);
  assert.equal(range.pool.flying, 0);
  assert.deepEqual(range.stops.map((stop) => stop.point), [null]);
});
