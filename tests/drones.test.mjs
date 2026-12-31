// The drones of the range: where they are, how they fly, and that a shot meets what is drawn.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const flight = await loadModule("/src/game/scene/playground/drone-flight.ts");
const { DRONE_FIELD, DRONE_PAD, PLAYGROUND_DRONES, createPlaygroundTargets } = await loadModule("/src/game/scene/playground/layout.ts");
const shape = await loadModule("/src/game/scene/playground/drone-shape.ts");
const { DRONE_SHADE } = await loadModule("/src/game/scene/playground/drone-shade.ts");
const { createRandom, hashSeed } = await loadModule("/src/sim/random.ts");

const DEG = 180 / Math.PI;
const EYE = 1.62;

function lookAt(x, y, z) {
  const flat = Math.hypot(x - DRONE_PAD[0], z - DRONE_PAD[1]);
  return { metres: flat, side: Math.atan2(x - DRONE_PAD[0], -(z - DRONE_PAD[1])) * DEG, up: Math.atan2(y - EYE, flat) * DEG };
}

/** Every drone in many lives, in steps of `dt`. */
function* fly(lives = 12, seconds = 6, dt = 1 / 60) {
  for (let life = 0; life < lives; life += 1) {
    const sims = PLAYGROUND_DRONES.map((spec, index) => flight.createDroneSim(spec, DRONE_PAD, createRandom(hashSeed(3, index, life))));
    for (let t = 0; t < seconds; t += dt) {
      for (const sim of sims) flight.stepDroneSim(sim, dt);
      yield sims;
    }
  }
}

describe("the drones of the range", () => {
  test("four hang and four glide, all with the health of everybody else", () => {
    assert.equal(PLAYGROUND_DRONES.filter(({ way }) => way === "hang").length, 4);
    assert.equal(PLAYGROUND_DRONES.filter(({ way }) => way === "glide").length, 4);
    const drones = createPlaygroundTargets().filter(({ kind }) => kind === "drone");
    const bot = createPlaygroundTargets().find(({ kind }) => kind === "bot");
    assert.equal(drones.length, 8);
    for (const { hp, maxHp, respawnMs } of drones) assert.deepEqual([hp, maxHp, respawnMs], [bot.maxHp, bot.maxHp, 900]);
  });

  test("12 to 24 m out, 1.6 to 3.2 m up, 2 to 11 degrees from one to the next", () => {
    const sides = PLAYGROUND_DRONES.map(({ place }) => lookAt(...place).side).sort((a, b) => a - b);
    for (let i = 1; i < sides.length; i += 1) {
      const gap = sides[i] - sides[i - 1];
      assert.ok(gap >= 2 && gap <= 11, `${gap}`);
    }
    const { minX, maxX, minZ, maxZ } = DRONE_FIELD.flight;
    for (const sims of fly()) {
      for (const { x, y, z } of sims) {
        const { metres } = lookAt(x, y, z);
        assert.ok(metres > 11.8 && metres < 24.3, `${metres} m`);
        assert.ok(y > 1.6 && y < 3.2, `${y} m up`);
        assert.ok(x > minX && x < maxX && z > minZ && z < maxZ);
      }
    }
  });

  test("none passes in front of another, seen from the pad", () => {
    const { width, height } = shape.DRONE_HALF_SIZE;
    for (const sims of fly(12, 6, 1 / 20)) {
      const seen = sims.map(({ x, y, z }) => {
        const at = lookAt(x, y, z);
        return { ...at, wide: (width / at.metres) * DEG, high: (height / at.metres) * DEG };
      });
      for (let i = 0; i < seen.length; i += 1) {
        for (let k = 0; k < i; k += 1) {
          const [a, b] = [seen[i], seen[k]];
          assert.ok(
            Math.abs(a.side - b.side) > a.wide + b.wide || Math.abs(a.up - b.up) > a.high + b.high,
            `${PLAYGROUND_DRONES[i].id} and ${PLAYGROUND_DRONES[k].id}`,
          );
        }
      }
    }
  });

  test("a glide is steady, turns round softly and is the same at any frame rate", () => {
    const spec = PLAYGROUND_DRONES.find(({ way }) => way === "glide");
    const at = (fps) => {
      const sim = flight.createDroneSim(spec, DRONE_PAD, createRandom(4));
      let last = null;
      let steady = 0;
      for (let i = 0; i < fps * 8; i += 1) {
        flight.stepDroneSim(sim, 1 / fps);
        const now = [sim.x, sim.z];
        if (last) {
          const speed = Math.hypot(now[0] - last[0], now[1] - last[1]) * fps;
          assert.ok(speed <= flight.GLIDE_SPEED + 1e-6);
          if (speed > flight.GLIDE_SPEED - 1e-6) steady += 1;
        }
        last = now;
      }
      assert.ok(steady / (fps * 8) > 0.5, "at full speed most of the time");
      return [sim.x, sim.y, sim.z];
    };
    const slow = at(30);
    for (const fps of [60, 144]) at(fps).forEach((value, axis) => assert.ok(Math.abs(value - slow[axis]) < 1e-6));
  });

  test("the four that hang stay where they are, and all look at the shooter", () => {
    for (const sims of fly(3)) {
      sims.forEach((sim, index) => {
        if (!sim.glides) assert.ok(Math.hypot(sim.vx, sim.vz) === 0);
        // The model looks down -Z.
        const ahead = [-Math.sin(sim.yaw), -Math.cos(sim.yaw)];
        const way = [DRONE_PAD[0] - sim.x, DRONE_PAD[1] - sim.z];
        const share = (ahead[0] * way[0] + ahead[1] * way[1]) / Math.hypot(...way);
        assert.ok(share > 0.98, `${PLAYGROUND_DRONES[index].id} ${share}`);
      });
    }
  });
});

describe("the shape of a drone", () => {
  const geometry = shape.createDroneGeometry();
  const body = new shape.DroneBody(geometry);
  const hit = { distance: 0, zone: "body", normal: new THREE.Vector3() };
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ side: THREE.DoubleSide }));

  test("a shot meets the triangle that is drawn there, from every side", () => {
    const random = createRandom(9);
    const caster = new THREE.Raycaster();
    const part = geometry.getAttribute("dronePart");
    let hits = 0;
    for (let i = 0; i < 1500; i += 1) {
      const from = new THREE.Vector3(random() - 0.5, random() - 0.5, random() - 0.5).setLength(9);
      const to = new THREE.Vector3((random() - 0.5) * 1.3, (random() - 0.5) * 0.7, (random() - 0.5) * 0.5);
      caster.set(from, to.sub(from).normalize());
      // The blades turn and are left out.
      const drawn = caster.intersectObject(mesh).find(({ face }) => part.getX(face.a) !== shape.DRONE_PART.blade);
      const met = body.raycast(from, caster.ray.direction, 100, hit);
      assert.equal(met, Boolean(drawn));
      if (!drawn) continue;
      hits += 1;
      assert.ok(Math.abs(hit.distance - drawn.distance) < 1e-4);
      assert.equal(hit.zone, part.getX(drawn.face.a) === shape.DRONE_PART.ball ? "head" : "body");
      assert.ok(hit.normal.dot(caster.ray.direction) <= 0);
    }
    assert.ok(hits > 500, `${hits}`);
  });

  test("the ball is open to the shooter and covered from behind", () => {
    const { z, radius } = shape.DRONE_BALL;
    const at = (x, y, from) => {
      const way = new THREE.Vector3(0, 0, -Math.sign(from));
      return body.raycast(new THREE.Vector3(x, y, from), way, 100, hit) && hit.zone;
    };
    for (let turn = 0; turn < 6; turn += 1) {
      const out = radius * 0.85;
      assert.equal(at(Math.cos(turn) * out, Math.sin(turn) * out, -5), "head");
    }
    assert.equal(at(0, 0, 5), "body");
    assert.ok(z < 0);
  });

  test("nothing of it lies outside its reach, and its faces look outward", () => {
    const at = geometry.getAttribute("position");
    const v = new THREE.Vector3();
    for (let i = 0; i < at.count; i += 1) assert.ok(v.fromBufferAttribute(at, i).length() < shape.DRONE_REACH);
    // Seen from in front, the first surface of a drawn (front side) mesh is the first there is.
    const front = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
    const caster = new THREE.Raycaster();
    const random = createRandom(2);
    let wrong = 0;
    let all = 0;
    for (let i = 0; i < 600; i += 1) {
      const from = new THREE.Vector3((random() - 0.5) * 4, (random() - 0.5) * 3, -8);
      caster.set(from, new THREE.Vector3((random() - 0.5) * 1.1, (random() - 0.5) * 0.55, 0).sub(from).normalize());
      const [seen] = caster.intersectObject(front);
      const [there] = caster.intersectObject(mesh);
      if (!there) continue;
      all += 1;
      if (!seen || seen.distance - there.distance > 0.01) wrong += 1;
    }
    assert.ok(wrong / all < 0.01, `${wrong} of ${all}`);
  });

  test("its shade is of this shape (node scripts/drones/bake-shade.mjs)", () => {
    assert.equal(Buffer.from(DRONE_SHADE, "base64").length, shape.shadePlaces(geometry).count);
  });

  test("the pieces are cut out of it", () => {
    for (const piece of ["bracket", "fan"]) {
      const { geometry: cut, middle } = shape.createPieceGeometry(geometry, piece);
      assert.ok(cut.getAttribute("position").count > 300);
      assert.ok(middle.x > 0.1);
      assert.ok(cut.getAttribute("droneShade"));
    }
    assert.ok(shape.createPieceGeometry(geometry, "chip").geometry.getAttribute("position").count < 200);
  });
});
