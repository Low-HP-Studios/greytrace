// How a movement map is drawn: what he sees is what he can touch, the way is marked, the light and the water are right.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { MOVEMENT_MAPS } = await loadModule("/src/sim/maps/moves/index.ts");
const { arrowsOf, framesOf, isIn, isShaft, platesOf, solidsOf, WALL_GAP } = await loadModule("/src/game/scene/moves/moves-shape.ts");
const { buildMoves, MOVES_LOOK, textsOf } = await loadModule("/src/game/scene/moves/moves-pieces.ts");
const { createMovesState, MOST_GATES } = await loadModule("/src/game/scene/moves/moves-shader.ts");
const { MovesMirror } = await loadModule("/src/game/scene/moves/moves-mirror.ts");
const { splashes } = await loadModule("/src/game/scene/moves/moves-splash.ts");
const { sharedAudioManager } = await loadModule("/src/game/Audio.ts");
const { bulletSurfaceOf } = await loadModule("/src/game/scene/runtime/shot-fx/bullet-surface.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");

/** Half his width, and how high he is when he stands. */
const RADIUS = MOVE.radius;
const TALL = 1.85;
const LOOKS = Object.keys(MOVES_LOOK);

function build(map) {
  const asked = [];
  const work = buildMoves(map, (text) => {
    asked.push(text);
    return [0, 0, 1, 1];
  }, 0.4);
  for (let steps = 0; ; steps += 1) {
    const { done, value } = work.next();
    if (done) return { ...value, steps, asked };
  }
}
const made = new Map(MOVEMENT_MAPS.map((map) => [map.id, build(map)]));

/** Every drawn triangle's middle and corners, with what it is made of. */
function* drawn({ geometry }) {
  const position = geometry.getAttribute("position");
  const tint = geometry.getAttribute("tint");
  for (let i = 0; i < position.count; i += 1) yield { look: LOOKS[Math.round(tint.getW(i))], at: [position.getX(i), position.getY(i), position.getZ(i)] };
}

describe("how a movement map is drawn", () => {
  for (const map of MOVEMENT_MAPS) {
    const solids = solidsOf(map);
    const own = made.get(map.id);

    test(`${map.name}: every top he can stand on is drawn whole`, () => {
      const tops = platesOf(map, solids).filter(({ face }) => face === "y+");
      for (const block of map.blocks) {
        for (const [sx, sz] of [[0.5, 0.5], [0.05, 0.05], [0.95, 0.05], [0.05, 0.95], [0.95, 0.95]]) {
          const x = block.minX + (block.maxX - block.minX) * sx;
          const z = block.minZ + (block.maxZ - block.minZ) * sz;
          // Under another one nobody sees it.
          if (solids.some((solid) => solid.block !== block && isIn(solid, x, block.maxY + 0.01, z))) continue;
          const over = tops.filter(({ at, w, h }) => Math.abs(at[1] - block.maxY) < 1e-3 && Math.abs(at[0] - x) <= w / 2 + 1e-3 && Math.abs(at[2] - z) <= h / 2 + 1e-3);
          assert.ok(over.length >= 1, `${x} ${block.maxY} ${z}`);
        }
      }
    });

    test(`${map.name}: nothing stands in his way that is only drawn`, () => {
      const { minX, maxX, minZ, maxZ } = map.hall;
      for (const { look, at: [x, y, z] } of drawn(own)) {
        // Thin things on the walls are behind the edge he can get to.
        if (x < minX + 0.01 || x > maxX - 0.01 || z < minZ + 0.01 || z > maxZ - 0.01) continue;
        for (const { min, max, ramp } of solids) {
          if (ramp || x < min[0] - RADIUS || x > max[0] + RADIUS || z < min[2] - RADIUS || z > max[2] + RADIUS) continue;
          if (y < max[1] + 0.02 || y > max[1] + TALL) continue;
          // It is the corner of something he does touch.
          const isReal = solids.some((solid) => [-0.02, 0.02].some((dx) => [-0.02, 0.02].some((dy) => [-0.02, 0.02].some((dz) => isIn(solid, x + dx, y + dy, z + dz)))))
            || map.pipes.some((pipe) => Math.hypot(x - pipe.x, z - pipe.z) < pipe.radius + 0.05);
          // The line of a frame that ends at a wall is flat on it.
          const isFlat = Math.min(x - minX, maxX - x, z - minZ, maxZ - z) < 0.1 || solids.some((solid) => isIn(solid, Math.min(Math.max(x, solid.min[0] + 0.01), solid.max[0] - 0.01), y, Math.min(Math.max(z, solid.min[2] + 0.01), solid.max[2] - 0.01))
            && Math.hypot(Math.max(solid.min[0] - x, x - solid.max[0], 0), Math.max(solid.min[2] - z, z - solid.max[2], 0)) < 0.1);
          assert.ok(isReal || isFlat, `${look} at ${[x, y, z].map((value) => value.toFixed(2))} over the block up to ${max[1]}`);
        }
      }
    });

    test(`${map.name}: a fist meets the same slabs, walls and pipe as he does`, () => {
      const hits = new THREE.Mesh(own.hits, new THREE.MeshBasicMaterial());
      const ray = new THREE.Raycaster();
      const down = new THREE.Vector3(0, -1, 0);
      for (const { min, max, block } of solids) {
        if (!block) continue;
        const [x, z] = [(min[0] + max[0]) / 2, (min[2] + max[2]) / 2];
        ray.set(new THREE.Vector3(x, max[1] + 0.02, z), down);
        ray.far = 0.1;
        const isCovered = solids.some((other) => other.block !== block && isIn(other, x, max[1] + 0.02, z));
        assert.ok(isCovered || ray.intersectObject(hits).length > 0, `${x} ${max[1]} ${z}`);
      }
      const { minX, maxX, minZ, maxZ } = map.hall;
      const y = map.waterY + 0.5;
      for (const [x, z, dx, dz] of [[minX + 1, maxZ - 1, -1, 0], [maxX - 1, maxZ - 1, 1, 0], [minX + 1, minZ + 1, 0, -1], [maxX - 1, maxZ - 1, 0, 1]]) {
        ray.set(new THREE.Vector3(x, y, z), new THREE.Vector3(dx, 0, dz));
        ray.far = 1 + WALL_GAP + 0.05;
        assert.ok(ray.intersectObject(hits).length > 0);
      }
    });

    test(`${map.name}: every checkpoint has its frame, and one goes through all of them`, () => {
      const frames = framesOf(map, solids);
      assert.ok(map.gates.length <= MOST_GATES);
      assert.deepEqual(frames.map(({ gate }) => gate), map.gates.map((_, i) => i));
      for (const { gate, from, to, floorY, topY } of frames) {
        assert.ok(to - from > 2, map.gates[gate].name);
        if (gate > 0) assert.ok(topY - floorY > TALL + 1.3, "he jumps through it");
      }
    });

    test(`${map.name}: its name, every leg and the finish are on a wall, and only what was painted`, () => {
      const texts = textsOf(map);
      for (const text of [map.name.toUpperCase(), "FINISH", ...map.gates.slice(1).map((_, i) => String(i + 1))]) assert.ok(own.asked.includes(text), text);
      for (const text of own.asked) assert.ok(texts.includes(text), text);
    });

    test(`${map.name}: bright where he starts a leg, darker under the slabs, and the page is let go in between`, () => {
      for (const { name, back: { x, y, z } } of map.gates) {
        const [lamps] = own.source.at([x, y + 0.01, z], [0, 1, 0]);
        assert.ok(lamps > 0.45 && lamps < 1.6, `${name} ${lamps}`);
      }
      const { min, max } = solids.find(({ block }) => block && block.use !== "wall" && block.minY > map.waterY + 1 && block.maxX - block.minX > 3 && block.maxZ - block.minZ > 3);
      const [over] = own.source.at([(min[0] + max[0]) / 2, max[1] + 0.01, (min[2] + max[2]) / 2], [0, 1, 0]);
      const [under] = own.source.at([(min[0] + max[0]) / 2, min[1] - 0.01, (min[2] + max[2]) / 2], [0, -1, 0]);
      assert.ok(under < over * 0.6, `${under} ${over}`);
      assert.ok(own.steps > 20);
    });
  }

  test("one map is a hall, the other a shaft, by their measures alone", () => {
    assert.deepEqual(MOVEMENT_MAPS.map((map) => [map.id, isShaft(map)]), [["inlet", false], ["standpipe", true]]);
  });

  test("where he looks at a wall, an arrow says which way round it", () => {
    const arrows = Object.fromEntries(MOVEMENT_MAPS.map((map) => [map.id, arrowsOf(map, solidsOf(map)).map(({ text }) => text)]));
    assert.deepEqual(arrows, { inlet: [], standpipe: [">"] });
  });
});

describe("the water of a movement map", () => {
  const flat = new THREE.BufferGeometry();

  test("what shows in it stands where it belongs, also right after a quick turn", () => {
    const state = createMovesState();
    const pictures = [];
    const gl = {
      autoClear: true, getRenderTarget: () => null, setRenderTarget: () => undefined, getDrawingBufferSize: (out) => out.set(1600, 900),
      render: (_, camera) => pictures.push(camera.projectionMatrix.clone()),
    };
    const material = new THREE.ShaderMaterial({ uniforms: { uPicture: { value: new THREE.Vector2() } } });
    const mirror = new MovesMirror(state, flat, material, -3, 0.5);
    const camera = new THREE.PerspectiveCamera(50, 16 / 9, 0.1, 300);
    const over = new THREE.Vector4();
    const seen = new THREE.Vector3();
    for (const [x, y, z, yaw, pitch] of [[0, 1.6, 6, 0, -0.1], [20, 3, -60, 2.5, -0.4], [-8, 5, 2, -1.2, 0.2]]) {
      camera.position.set(x, y, z);
      camera.rotation.set(pitch, yaw, 0, "YXZ");
      camera.updateMatrixWorld();
      mirror.draw(gl, camera);
      // A place on the water has its picture where that place is on the screen.
      for (const [ahead, side] of [[6, 0], [14, 3], [25, -6]]) {
        const at = new THREE.Vector3(x - Math.sin(yaw) * ahead + Math.cos(yaw) * side, -3, z - Math.cos(yaw) * ahead - Math.sin(yaw) * side);
        over.set(at.x, at.y, at.z, 1).applyMatrix4(state.mirrorView.value);
        seen.copy(at).project(camera);
        assert.ok(Math.abs(Math.abs(over.x / over.w * 2 - 1) - Math.abs(seen.x)) < 1e-4, `${over.x / over.w * 2 - 1} ${seen.x}`);
        assert.ok(Math.abs(Math.abs(over.y / over.w * 2 - 1) - Math.abs(seen.y)) < 1e-4);
      }
    }
    assert.equal(pictures.length, 3);
    assert.deepEqual(material.uniforms.uPicture.value.toArray(), [800, 450]);
    // From under the water there is none to draw.
    camera.position.y = -3.2;
    camera.updateMatrixWorld();
    mirror.draw(gl, camera);
    assert.equal(pictures.length, 3);
    mirror.dispose();
    assert.equal(state.hasMirror.value, 0);
  });

  test("he splashes where and when he would have gone in, once", () => {
    const { playLanding } = sharedAudioManager;
    const heard = [];
    sharedAudioManager.playLanding = (surface) => heard.push(surface);
    try {
      const rings = new THREE.Vector4(0, 0, 0, -1e3);
      splashes.step(10, rings);
      splashes.fell({ x: 1, y: -1, z: 2, vx: 4, vz: -2 }, 5, -3);
      const lasts = (Math.sqrt(25 + 2 * 25 * 2) - 5) / 25;
      splashes.step(10 + lasts - 0.01, rings);
      assert.equal(heard.length, 0);
      splashes.step(10 + lasts + 0.001, rings);
      splashes.step(11, rings);
      assert.deepEqual(heard, ["water"]);
      for (const [i, value] of [1 + 4 * lasts, -3, 2 - 2 * lasts, 10 + lasts + 0.001].entries()) assert.ok(Math.abs(rings.getComponent(i) - value) < 1e-6);
      splashes.fell({ x: 0, y: 0, z: 0, vx: 0, vz: 0 }, 0, -3);
      splashes.clear();
      splashes.step(20, rings);
      assert.equal(heard.length, 1);
    } finally {
      sharedAudioManager.playLanding = playLanding;
    }
  });

  test("its own height decides what is under water", () => {
    const at = (y, userData) => bulletSurfaceOf({ point: new THREE.Vector3(0, y, 0), object: { userData }, face: null });
    assert.equal(at(-1, { waterY: -3 }), "concrete");
    assert.equal(at(-3.1, { waterY: -3 }), "water");
    assert.equal(at(-1, {}), "water");
  });
});
