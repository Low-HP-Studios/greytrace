// What a shot meets on the two real bodies: the drawn triangles, no more and no less. Before 31 December 2026 the
// corners of the hitboxes stood out, and a shot 5 cm beside the chest of a near dummy hit it.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { standTarget } from "./flinch-body.mjs";
import { BODIES, loadBody } from "./real-body.mjs";

const { raycastTarget } = await loadModule("/src/game/target-logic.ts");
const { DrawnBody } = await loadModule("/src/game/scene/runtime/drawn-body.ts");
const { joinBody } = await loadModule("/src/game/scene/runtime/joined-body.ts");
const { HITBOX_PART_ZONE, HitboxRig, createHitboxHit } = await loadModule("/src/game/hitboxes.ts");
const { BulletPool } = await loadModule("/src/game/scene/runtime/bullets.ts");

const WHO = { male: { file: BODIES.male, id: "m-noedge" }, female: { file: BODIES.female, id: "f-swat" } };
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);
const createHit = () => ({ id: "", zone: "body", part: null, point: v3(0, 0, 0), normal: v3(0, 1, 0), distance: 0 });

/** Every triangle where three itself draws it, 9 numbers each. */
function drawTriangles(model) {
  const out = [];
  const v = v3(0, 0, 0);
  model.traverse((mesh) => {
    if (!mesh.isSkinnedMesh) return;
    const { count } = mesh.geometry.attributes.position;
    const points = Array.from({ length: count }, (_, i) => mesh.localToWorld(mesh.getVertexPosition(i, v)).toArray());
    for (const corner of mesh.geometry.index.array) out.push(...points[corner]);
  });
  return Float64Array.from(out);
}

/** The picture of a body in cells: how deep each one is, infinite where nothing is drawn. */
function drawPicture(triangles, eye, middle, half, cell) {
  const ahead = middle.clone().sub(eye);
  const scale = ahead.length() / cell;
  ahead.normalize();
  const right = v3(0, 0, 0).crossVectors(ahead, v3(0, 1, 0)).normalize();
  const up = v3(0, 0, 0).crossVectors(right, ahead);
  const size = half * 2;
  const depth = new Float64Array(size * size).fill(Infinity);
  const [sx, sy, iz] = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
  const p = v3(0, 0, 0);
  for (let t = 0; t < triangles.length; t += 9) {
    for (let k = 0; k < 3; k += 1) {
      p.fromArray(triangles, t + k * 3).sub(eye);
      const z = p.dot(ahead);
      sx[k] = (p.dot(right) / z) * scale + half;
      sy[k] = (p.dot(up) / z) * scale + half;
      iz[k] = 1 / z;
    }
    const area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
    if (Math.abs(area) < 1e-12 || Math.min(...iz) <= 0) continue;
    for (let y = Math.max(0, Math.floor(Math.min(...sy))); y <= Math.min(size - 1, Math.max(...sy)); y += 1) {
      for (let x = Math.max(0, Math.floor(Math.min(...sx))); x <= Math.min(size - 1, Math.max(...sx)); x += 1) {
        const a = ((sx[1] - x - 0.5) * (sy[2] - y - 0.5) - (sx[2] - x - 0.5) * (sy[1] - y - 0.5)) / area;
        const b = ((sx[2] - x - 0.5) * (sy[0] - y - 0.5) - (sx[0] - x - 0.5) * (sy[2] - y - 0.5)) / area;
        if (a < 0 || b < 0 || a + b > 1) continue;
        const z = 1 / (a * iz[0] + b * iz[1] + (1 - a - b) * iz[2]);
        depth[y * size + x] = Math.min(depth[y * size + x], z);
      }
    }
  }
  const rayAt = (x, y) => new THREE.Ray(eye.clone(), ahead.clone().addScaledVector(right, (x + 0.5 - half) / scale)
    .addScaledVector(up, (y + 0.5 - half) / scale).normalize());
  return { depth, size, ahead, rayAt };
}

/** Compares `test(ray)` (metres or -1) with what is drawn. */
function compare(triangles, eye, middle, test, cell = 0.018) {
  const { depth, size, ahead, rayAt } = drawPicture(triangles, eye, middle, Math.ceil(1.15 / cell), cell);
  const out = { drawn: 0, unseen: 0, through: 0, furthest: 0 };
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const ray = rayAt(x, y);
      const hit = test(ray);
      const seen = depth[y * size + x];
      if (seen < Infinity) out.drawn += 1;
      if (hit >= 0 && seen === Infinity) out.unseen += 1;
      if (hit < 0 && seen < Infinity) out.through += 1;
      if (hit >= 0 && seen < Infinity) out.furthest = Math.max(out.furthest, Math.abs(hit * ray.direction.dot(ahead) - seen));
    }
  }
  return out;
}

const _hit = createHit();
const shotAt = (handle) => (ray) => (raycastTarget(handle, ray, Infinity, _hit) ? _hit.distance : -1);

/** Rays from all sides, from close up to far away, against what is drawn. */
function checkAllSides(one, name, distances = [0.9, 25]) {
  const triangles = drawTriangles(one.model);
  const middle = v3(0, 0.85, 0).add(one.root.position);
  for (const metres of distances) {
    for (const around of [0, 50, 130, 235]) {
      const angle = (around * Math.PI) / 180;
      const eye = v3(Math.sin(angle) * metres, metres < 2 ? 0.6 : 0.4, Math.cos(angle) * metres).add(middle);
      const { drawn, unseen, through, furthest } = compare(triangles, eye, middle, shotAt(one.handle));
      const place = `${name}, ${metres} m, from ${around}`;
      assert.ok(drawn > 700, `${place}: only ${drawn} cells drawn`);
      // A cell on the very rim of a triangle may fall to either side.
      assert.ok(unseen <= 2, `${place}: ${unseen} shots hit where nothing is drawn`);
      assert.ok(through <= 2, `${place}: ${through} shots went through what is drawn`);
      assert.ok(furthest < 0.002, `${place}: hit ${furthest} m off the drawn surface`);
    }
  }
}

describe("a shot meets what is drawn", () => {
  for (const [name, who] of Object.entries(WHO)) {
    test(`a dummy at ease, ${name}`, async () => {
      const one = await standTarget("dummy", who, { yaw: 0.4 });
      for (let i = 0; i < 20; i += 1) one.frame(16);
      checkAllSides(one, `${name} dummy`);
    });

    for (const [how, options] of Object.entries({ aims: {}, runs: { vx: 4 }, crouches: { crouch: true, vx: 1.5 } })) {
      test(`a bot that ${how}, ${name}`, async () => {
        const one = await standTarget("bot", who, options);
        for (let i = 0; i < 45; i += 1) one.frame(16);
        checkAllSides(one, `${name} bot that ${how}`, [2.5]);
      });
    }

    test(`2 to 5 cm beside the chest and over the shoulder is a miss, ${name}`, async () => {
      const one = await standTarget("dummy", who);
      for (let i = 0; i < 20; i += 1) one.frame(16);
      const triangles = drawTriangles(one.model);
      const { root, handle } = one;
      const rig = createHitboxHit();
      let old = 0;
      // The owner's place: a metre before it, a little to one side; the crosshair goes past it at the height of chest and shoulder.
      for (const around of [35, 50, 130, 145, 215, 230, 310, 325]) {
        const angle = (around * Math.PI) / 180;
        const eye = v3(Math.sin(angle), 1.46, Math.cos(angle)).add(root.position);
        const middle = v3(0, 1.25, 0).add(root.position);
        const { depth, size, rayAt } = drawPicture(triangles, eye, middle, 60, 0.01);
        for (let y = 30; y < 90; y += 1) {
          for (let x = 5; x < size - 5; x += 1) {
            // Nothing drawn within 2 cm.
            let nearest = Infinity;
            for (let dy = -2; dy <= 2; dy += 1) for (let dx = -2; dx <= 2; dx += 1) nearest = Math.min(nearest, depth[(y + dy) * size + x + dx]);
            if (nearest < Infinity) continue;
            const ray = rayAt(x, y);
            if (handle.hitboxes.raycast(ray, 10, rig) && rig.part === "chest") old += 1;
            assert.ok(!raycastTarget(handle, ray, 10, _hit), `from ${around}: ${_hit.part} hit beside the body`);
          }
        }
      }
      assert.ok(old > 30, `the box of the chest no longer stands out (${old}): this test looks at the wrong places`);
    });
  }

  test("head, body and leg are the ones that are drawn there", async () => {
    for (const [name, who] of Object.entries(WHO)) {
      const { frame, bones, handle } = await standTarget("dummy", who);
      for (let i = 0; i < 20; i += 1) frame(16);
      const at = (bone, up = 0) => bones[bone].getWorldPosition(v3(0, 0, 0)).add(v3(0, up, 0));
      for (const [place, zone] of [
        [at("Head", 0.08), "head"], [at("Spine2"), "body"], [at("Hips"), "body"], [at("LeftArm", -0.08), "body"],
        [at("LeftUpLeg", -0.25), "leg"], [at("RightLeg", -0.15), "leg"], [at("RightFoot"), "leg"],
      ]) {
        const from = place.clone().add(v3(0.2, 0.1, -4));
        assert.ok(raycastTarget(handle, new THREE.Ray(from, place.clone().sub(from).normalize()), 10, _hit), `${name} ${zone}`);
        assert.equal(_hit.zone, zone, `${name}: ${_hit.part}`);
        assert.equal(HITBOX_PART_ZONE[_hit.part], zone);
        assert.ok(_hit.normal.dot(place.clone().sub(from)) < 0, "the surface looks at the shooter");
      }
    }
  });

  test("bones moved after the picture change nothing; a pose nobody has drawn yet counts at once", async () => {
    const one = await standTarget("dummy", WHO.female);
    for (let i = 0; i < 20; i += 1) one.frame(16);
    const { handle, bones, model } = one;
    const chest = bones.Spine2.getWorldPosition(v3(0, 0, 0));
    const ray = new THREE.Ray(chest.clone().add(v3(0, 0, -3)), v3(0, 0, 1));
    assert.ok(raycastTarget(handle, ray, 10, _hit));
    const { distance } = _hit;
    // Drawn now. Then code in the frame loop brings the bones up to date, as with the clips.
    bones.Spine2.position.y += 0.15;
    bones.Spine2.updateWorldMatrix(false, true);
    const over = new THREE.Ray(bones.Head.getWorldPosition(v3(0, 0, 0)).add(v3(0, 0.12, -3)), v3(0, 0, 1));
    assert.ok(!raycastTarget(handle, over, 10, _hit), "hit where the head is not drawn yet");
    assert.ok(raycastTarget(handle, ray, 10, _hit));
    assert.equal(_hit.distance, distance);
    // The next picture has it.
    model.updateMatrixWorld(true);
    assert.ok(raycastTarget(handle, over, 10, _hit));
    assert.equal(_hit.zone, "head");
  });

  test("a far body is tested as the far mesh that is drawn, and one joined for a phone like its parts", async () => {
    const far = await loadBody(BODIES.female.replace(".glb", "_lod2.glb"));
    const farMeshes = [];
    far.traverse((mesh) => { if (mesh.isSkinnedMesh) farMeshes.push(mesh); });
    const { model, root, handle, frame } = await standTarget("dummy", WHO.female);
    for (let i = 0; i < 20; i += 1) frame(16);
    const meshes = handle.meshLod.meshes;
    assert.equal(meshes.length, farMeshes.length);
    const full = meshes.map(({ geometry }) => geometry);
    const drawn = new DrawnBody(meshes, handle.hitboxes, meshes.map(({ geometry }, i) => [geometry, farMeshes[i].geometry]));
    const hit = createHitboxHit();
    const test = (ray) => (drawn.raycast(ray, Infinity, hit) ? hit.distance : -1);
    const middle = v3(0, 0.85, 0).add(root.position);
    const eye = v3(4, 0.5, 5).add(middle);
    for (const geometries of [farMeshes.map(({ geometry }) => geometry), full]) {
      meshes.forEach((mesh, i) => { mesh.geometry = geometries[i]; });
      const { unseen, through, furthest } = compare(drawTriangles(model), eye, middle, test);
      assert.ok(unseen <= 2 && through <= 2 && furthest < 0.002, JSON.stringify({ unseen, through, furthest }));
    }

    const joinedModel = await loadBody(BODIES.female);
    const joined = joinBody(joinedModel, new THREE.MeshStandardMaterial());
    assert.ok(joined);
    joinedModel.updateMatrixWorld(true);
    const one = new DrawnBody([joined], HitboxRig.fromObject(joinedModel), [[joined.geometry]]);
    const size = new THREE.Box3().setFromObject(joinedModel);
    const centre = size.getCenter(v3(0, 0, 0));
    const { drawn: cells, unseen, through } = compare(drawTriangles(joinedModel), v3(1, 0.3, 4).add(centre), centre,
      (ray) => (one.raycast(ray, Infinity, hit) ? hit.distance : -1));
    assert.ok(cells > 700 && unseen <= 2 && through <= 2, JSON.stringify({ cells, unseen, through }));
  });
});

describe("a shot from outside, past other bodies", () => {
  /** A range with real bodies that stand still, and boxes for walls. */
  async function createRange(places, walls = []) {
    const targets = [];
    const handles = new Map();
    for (const [id, at] of Object.entries(places)) {
      const one = await standTarget("dummy", WHO.female);
      one.root.position.set(...at);
      for (let i = 0; i < 3; i += 1) one.frame(16);
      one.handle.aliveFrom = 0;
      targets.push({ id, disabled: false });
      handles.set(id, Object.assign(one.handle, { targetId: id }));
    }
    const range = { hits: [], stops: [] };
    const pool = new BulletPool({
      getTargets: () => targets,
      getHandle: (id) => handles.get(id),
      castWorld(origin, direction, max) {
        let best = null;
        for (const box of walls) {
          const point = new THREE.Ray(origin, direction).intersectBox(box, v3(0, 0, 0));
          const distance = point ? point.distanceTo(origin) : Infinity;
          if (distance > 0 && distance <= max && distance < (best?.distance ?? Infinity)) best = { point, normal: v3(0, 0, 1), distance, object: box, face: null };
        }
        return best;
      },
      onTarget: (_, hit) => range.hits.push(hit.id),
      onStop: (bullet) => range.stops.push(bullet.hasWorld ? bullet.world.point.clone() : null),
      onMiss() {},
      onMissTakenBack() {},
    });
    for (let ms = 0; ms < 5; ms += 1) pool.step(1000 + ms * 16);
    range.shoot = (camera, at, eye, muzzle) => {
      pool.launch({ weaponId: "forge", pelletIndex: 0, firedAtMs: 1100, origin: camera, direction: at.clone().sub(camera).normalize() }, 480, eye, muzzle);
      for (let ms = 0; ms < 20; ms += 1) pool.step(1100 + ms * 16);
      return range;
    };
    return range;
  }

  // Behind the player's right shoulder, his eye, and his gun to the right of it.
  const camera = v3(0.2, 1.95, 2.2);
  const eye = v3(0, 1.45, 0);
  const muzzle = v3(0.15, 1.3, -0.7);
  const farHead = v3(0, 1.5, -25);

  test("one who stands before the gun, but not under the crosshair, is not hit", async () => {
    // His right side is in the way from the muzzle to the far head; the crosshair goes past above his shoulder.
    const near = [0.12, -0.3, -2.4];
    const range = await createRange({ near, far: [0, 0, -25] });
    const line = new THREE.Ray(muzzle.clone(), farHead.clone().sub(muzzle).normalize());
    const alone = await createRange({ near });
    alone.shoot(line.origin, farHead, line.origin, null);
    assert.deepEqual(alone.hits, ["near"], "the near one is not in the muzzle's way: the scene is wrong");
    assert.deepEqual(range.shoot(camera, farHead, eye, muzzle).hits, ["far"]);
  });

  test("a wall in the muzzle's way still stops it", async () => {
    const low = new THREE.Box3(v3(-1, 0, -2.1), v3(1, 1.42, -2));
    const range = await createRange({ far: [0, 0, -25] }, [low]);
    range.shoot(camera, farHead, eye, muzzle);
    assert.deepEqual(range.hits, []);
    assert.ok(range.stops[0].z > -2.2);
  });

  test("one between the camera and the player is behind the gun: the shot goes on to what is ahead", async () => {
    const range = await createRange({ between: [0.15, 0.4, 1.1], far: [0, 0, -25] });
    const alone = await createRange({ between: [0.15, 0.4, 1.1] });
    alone.shoot(camera, farHead, camera, null);
    assert.deepEqual(alone.hits, ["between"], "he does not stand before the camera: the scene is wrong");
    assert.deepEqual(range.shoot(camera, farHead, eye, muzzle).hits, ["far"]);
  });
});
