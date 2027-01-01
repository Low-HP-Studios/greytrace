// What a fist meets, with the hitboxes of the two real bodies and the loop of the game: at every frame rate the same.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES, loadBody } from "./real-body.mjs";

const { HitboxRig } = await loadModule("/src/game/hitboxes.ts");
const { normalizeBoneName } = await loadModule("/src/game/scene/CharacterModel.ts");
const { MeleeHit } = await loadModule("/src/game/scene/runtime/melee-hit.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { MOVE } = await loadModule("/src/sim/movement/tuning.ts");
const { TARGET_COLLISION_RADIUS } = await loadModule("/src/game/target-logic.ts");

const DEG = Math.PI / 180;
const HEIGHT = 1.8;
const EYE = 1.62;
/** The nearest he gets to somebody who stands: the two round bodies touch. */
const TOUCHING = MOVE.radius + TARGET_COLLISION_RADIUS;
const v3 = (x, y, z) => new THREE.Vector3(x, y, z);

/** A real body with its arms down, as high as in the game, looking at +Z, where the player comes from. */
async function createBody(file) {
  const body = await loadBody(file);
  const root = new THREE.Group();
  root.add(body);
  root.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(body);
  body.scale.setScalar(HEIGHT / (box.max.y - box.min.y));
  root.updateMatrixWorld(true);
  body.position.y = -new THREE.Box3().setFromObject(body).min.y;
  body.traverse((bone) => {
    const side = /^(Left|Right)Arm$/.exec(normalizeBoneName(bone.name))?.[1];
    if (!bone.isBone || !side) return;
    // Down beside the body, turned about the way it looks.
    const turn = new THREE.Quaternion().setFromAxisAngle(v3(0, 0, 1), (side === "Left" ? -1 : 1) * 40 * DEG);
    const parent = bone.parent.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.premultiply(parent.clone().invert().multiply(turn).multiply(parent));
  });
  root.updateMatrixWorld(true);
  return root;
}

/** Targets and walls as the game has them: bones are drawn at the end of a frame, `moved` is written before the punch. */
async function createRange({ file = BODIES.male, walls = [] } = {}) {
  const targets = [];
  const handles = new Map();
  const add = (id, handle) => {
    targets.push({ id, disabled: false });
    handles.set(id, { targetId: id, ...handle });
    return handles.get(id);
  };
  const hit = new MeleeHit({
    getTargets: () => targets,
    getStanding: ({ id }) => handles.get(id),
    castWorld(origin, direction, max) {
      let best = null;
      for (const box of walls) {
        const point = new THREE.Ray(origin, direction).intersectBox(box, v3(0, 0, 0));
        const distance = point ? point.distanceTo(origin) : Infinity;
        if (distance > 0 && distance <= max && distance < (best?.distance ?? Infinity)) {
          best = { point, normal: v3(0, 0, 1), distance, object: box, face: null };
        }
      }
      return best;
    },
  });
  return {
    hit, targets,
    async addBody(id, at, path = null) {
      const root = await createBody(file);
      root.position.copy(at);
      root.updateMatrixWorld(true);
      return add(id, { root, hitboxes: HitboxRig.fromObject(root), shootableMeshes: [], path, moved: path ? v3(0, 0, 0) : undefined });
    },
    /** A ball, as a drone tests itself. */
    addDrone(id, at, radius) {
      const root = new THREE.Group();
      return add(id, {
        root, hitboxes: null, shootableMeshes: [],
        raycast(ray, max, out) {
          const point = ray.intersectSphere(new THREE.Sphere(at, radius), v3(0, 0, 0));
          const distance = point?.distanceTo(ray.origin);
          if (!point || distance > max) return false;
          Object.assign(out, { id, zone: "body", part: null, distance });
          out.point.copy(point);
          out.normal.subVectors(point, at).normalize();
          return true;
        },
      });
    },
    handles,
  };
}
const towards = (from, to) => to.clone().sub(from).normalize();
const partOf = (range, id, part) => {
  const out = v3(0, 0, 0);
  assert.ok(range.handles.get(id).hitboxes.getPartCenter(part, out));
  return out;
};
const { punch, flying } = MELEE;

describe("what a fist meets", () => {
  test("nobody further away than the reach is asked a single ray, and those who can be hit all are", async () => {
    const range = await createRange();
    const near = await range.addBody("near", v3(0, 0, -TOUCHING));
    range.addDrone("ball", v3(0.1, EYE, -0.9), 0.1);
    const rays = [];
    const add = (id, z) => {
      const handle = range.addDrone(id, v3(0, EYE, z), 0.5);
      const { raycast } = handle;
      return Object.assign(handle, {
        middle: v3(0, EYE, z), halfSize: { width: 0.7, height: 0.35 },
        raycast: (...args) => { rays.push(id); return raycast(...args); },
      });
    };
    add("far", -6);
    const body = await range.addBody("far body", v3(3, 0, -6));
    body.hitboxes.raycast = () => { rays.push("far body"); return false; };
    const find = () => range.hit.find(v3(0, EYE, 0), v3(0, 0, -1), 1, punch.reach, 1) && { ...range.hit.target, point: range.hit.target.point.toArray() };
    const seen = find();
    assert.ok(seen);
    range.hit.aimFromEye(v3(0.4, EYE + 0.2, 2), v3(0, 0, -1), v3(0, EYE, 0), punch.reach, 1);
    assert.deepEqual(rays, []);
    // One that moves fast enough to be there by now counts as near.
    range.handles.get("far").moved = v3(0, 0, 5);
    find();
    assert.ok(rays.includes("far"));
    assert.ok(near);
  });

  for (const [name, file] of Object.entries(BODIES)) {
    test(`right in front of somebody the look says where he is hit, with room to spare, ${name} body`, async () => {
      const range = await createRange({ file });
      await range.addBody("t", v3(0, 0, -TOUCHING));
      const rows = [["head", "head", 0.3], ["chest", "body", 0.2], ["stomach", "body", 0.05], ["pelvis", "body", 0], ["upperLegL", "leg", 0], ["upperLegR", "leg", 0]];
      // On the same ground, and with the player a stair or two above or below him.
      for (const up of [0, 0.2, 0.4, -0.2, -0.4]) {
        const eye = v3(0, EYE + up, 0);
        for (const [part, zone, least] of rows) {
          // Right from above his hips are before his legs, for a bullet too.
          if (zone === "leg" && up > 0) continue;
          for (const side of [-1, 1]) {
            const place = `${part} from ${up} m up`;
            assert.equal(range.hit.find(eye, towards(eye, partOf(range, "t", part)), side, punch.reach, 1), "target", place);
            assert.equal(range.hit.target.zone, zone, place);
            const spare = punch.reach - range.hit.target.distance;
            assert.ok(spare > least, `${place}: ${spare.toFixed(3)} m to spare`);
          }
        }
      }
    });

    test(`a blade that goes across also takes who stands a little beside the aim, and a fist does not, ${name} body`, async () => {
      const range = await createRange({ file });
      await range.addBody("t", v3(0, 0, -0.75));
      const eye = v3(0, EYE, 0);
      const sweep = (MELEE.sweep * Math.PI) / 180;
      for (const side of [-1, 1]) {
        const beside = (degrees) => v3(0, 0, -1).applyAxisAngle(v3(0, 1, 0), (side * degrees * Math.PI) / 180);
        const clear = [...Array(80).keys()].find((degrees) => range.hit.find(eye, beside(degrees), 1, punch.reach, 1) === null);
        assert.equal(range.hit.find(eye, beside(clear), 1, punch.reach, 1, true, 0, sweep), "target", `${clear} degrees`);
        assert.equal(range.hit.find(eye, beside(clear + MELEE.sweep + 4), 1, punch.reach, 1, true, 0, sweep), null);
        // For a challenge it looks for walls only.
        assert.equal(range.hit.find(eye, beside(clear), 1, punch.reach, 1, false, 0, sweep), null);
      }
    });

    test(`just inside the reach it hits, just outside it does not, ${name} body`, async () => {
      for (const { reach } of [punch, flying]) {
        const range = await createRange({ file });
        const body = await range.addBody("t", v3(0, 0, -3));
        const eye = v3(0, partOf(range, "t", "chest").y, 0);
        const way = v3(0, 0, -1);
        // Where his front is, seen along the aim.
        assert.equal(range.hit.find(eye, way, 1, 3, 1), "target");
        const front = 3 - range.hit.target.distance;
        for (const [far, meets] of [[reach - 0.01, "target"], [reach + 0.01, null]]) {
          body.root.position.z = -(far + front);
          body.root.updateMatrixWorld(true);
          assert.equal(range.hit.find(eye, way, 1, reach, 1), meets, `${far} m of ${reach}`);
        }
      }
    });
  }

  test("beside him: the width of a fist and what is forgiven, no more", async () => {
    const range = await createRange();
    range.addDrone("ball", v3(0, EYE, -0.8), 0.1);
    const eye = v3(0, EYE, 0);
    const at = (side) => {
      const way = towards(eye, v3(side, EYE, -0.8));
      return range.hit.find(eye, way, side < 0 ? -1 : 1, punch.reach, 1);
    };
    const wide = 0.1 + MELEE.fist + MELEE.forgives;
    for (const sign of [-1, 1]) {
      assert.equal(at(sign * (wide - 0.05)), "target");
      assert.equal(at(sign * (wide + 0.05)), null);
    }
  });

  test("the nearest of two, whichever is first in the list", async () => {
    const range = await createRange();
    range.addDrone("far", v3(0.02, EYE, -1), 0.1);
    range.addDrone("near", v3(-0.08, EYE, -0.7), 0.1);
    for (let i = 0; i < 2; i += 1) {
      assert.equal(range.hit.find(v3(0, EYE, 0), v3(0, 0, -1), 1, punch.reach, 1), "target");
      assert.equal(range.hit.target.id, "near");
      range.targets.reverse();
    }
  });

  test("never through a wall, over low cover only as far as it is open, never round a closed corner", async () => {
    const eye = v3(0, EYE, 0);
    const wall = new THREE.Box3(v3(-1, 0, -0.45), v3(1, 3, -0.35));
    const walled = await createRange({ walls: [wall] });
    await walled.addBody("t", v3(0, 0, -TOUCHING - 0.05));
    assert.equal(walled.hit.find(eye, v3(0, 0, -1), 1, flying.reach, 1), "wall");
    assert.ok(Math.abs(walled.hit.wall.distance - 0.35) < 1e-6);

    const low = await createRange({ walls: [new THREE.Box3(v3(-1, 0, -0.45), v3(1, 1.3, -0.35))] });
    await low.addBody("t", v3(0, 0, -TOUCHING - 0.05));
    assert.equal(low.hit.find(eye, towards(eye, partOf(low, "t", "head")), 1, punch.reach, 1), "target");
    assert.equal(low.hit.target.zone, "head");
    assert.equal(low.hit.find(eye, towards(eye, partOf(low, "t", "pelvis")), 1, punch.reach, 1), "wall");

    // He stands behind the end of a wall; the look goes just past the end, or onto it.
    const corner = await createRange({ walls: [new THREE.Box3(v3(0.05, 0, -0.6), v3(2, 3, -0.4))] });
    await corner.addBody("t", v3(0.45, 0, -0.95));
    for (let yaw = -30; yaw <= 60; yaw += 1) {
      const way = v3(Math.sin(yaw * DEG), 0, -Math.cos(yaw * DEG));
      if (corner.hit.find(eye, way, 1, flying.reach, 1) !== "target") continue;
      const { point } = corner.hit.target;
      const seen = new THREE.Ray(eye, towards(eye, point));
      const block = seen.intersectBox(new THREE.Box3(v3(0.05, 0, -0.6), v3(2, 3, -0.4)), v3(0, 0, 0));
      assert.ok(!block || block.distanceTo(eye) > point.distanceTo(eye) - 0.03, `round the corner at ${yaw} degrees`);
    }
  });

  test("seen from outside, the fist goes from his own eye to what the crosshair is on", async () => {
    const range = await createRange();
    await range.addBody("t", v3(0, 0, -TOUCHING - 0.1));
    const eye = v3(0, EYE, 0);
    const camera = v3(0.45, EYE + 0.1, 2.2);
    const way = towards(camera, partOf(range, "t", "head"));
    range.hit.aimFromEye(camera, way, eye, punch.reach, 1);
    assert.ok(Math.abs(way.length() - 1) < 1e-9);
    assert.equal(range.hit.find(eye, way, 1, punch.reach, 1), "target");
    assert.equal(range.hit.target.zone, "head");
    assert.ok(range.hit.target.distance < punch.reach);
  });

  test("a ball of rays makes no objects", async () => {
    const range = await createRange();
    await range.addBody("t", v3(0, 0, -TOUCHING));
    const eye = v3(0, EYE, 0);
    const way = v3(0, 0, -1);
    const { target } = range.hit;
    const { point, normal } = target;
    for (let i = 0; i < 50; i += 1) range.hit.find(eye, way, 1, punch.reach, 1);
    assert.ok(range.hit.target === target && target.point === point && target.normal === normal);
  });
});

/** The loop of the game: targets and player step, the punch looks, the bones are drawn. */
function fly(range, rate, { pressMs, eyeAt, wayAt, inAir, until }) {
  const melee = new Melee();
  const step = 1000 / rate;
  let lastMs = 0;
  let pressed = false;
  const hits = [];
  const [eye, way, from, to] = [v3(0, 0, 0), v3(0, 0, 0), v3(0, 0, 0), v3(0, 0, 0)];
  for (let now = step * 0.37; now < until; now += step) {
    for (const handle of range.handles.values()) if (handle.path) handle.moved.copy(handle.path(now / 1000)).sub(handle.root.position);
    if (!pressed && pressMs <= now) {
      melee.press(pressMs);
      pressed = true;
    }
    from.copy(eyeAt(lastMs / 1000));
    to.copy(eyeAt(now / 1000));
    melee.step({ armed: false, free: true, inAir }, now, (atMs, last) => {
      const share = Math.min(1, Math.max(0, (atMs - lastMs) / (now - lastMs)));
      eye.lerpVectors(from, to, share);
      way.copy(wayAt(atMs / 1000));
      const met = range.hit.find(eye, way, 1, melee.row.reach, share);
      if (met !== "target") return false;
      hits.push({ atMs, zone: range.hit.target.zone, distance: range.hit.target.distance, x: range.hit.target.point.x });
      return true;
    });
    for (const handle of range.handles.values()) {
      if (!handle.path) continue;
      handle.root.position.add(handle.moved);
      handle.root.updateMatrixWorld(true);
    }
    lastMs = now;
  }
  assert.ok(hits.length <= 1, "one target a punch");
  return hits[0] ?? null;
}

describe("a fist and somebody on the move", () => {
  /** The same answer at all rates, up to a hair at the edges: the way between two frames is taken as straight. */
  const compare = async (scene, setUp) => {
    const answers = [];
    for (const rate of [30, 60, 144, 200]) {
      const range = await createRange();
      await setUp(range);
      answers.push(fly(range, rate, scene));
    }
    return answers;
  };

  test("a strafing bot is hit where he is as the fist lands, not where he was drawn", async () => {
    const speed = 5;
    for (const pressMs of [200, 230, 260, 290]) {
      const landS = (pressMs + punch.landMs) / 1000;
      // Right in front of the fist just as it lands.
      const answers = await compare({
        pressMs, inAir: false, until: 700, eyeAt: () => v3(0, EYE, 0), wayAt: () => v3(0, -0.2, -1).normalize(),
      }, (range) => range.addBody("bot", v3(-landS * speed, 0, -0.75), (s) => v3((s - landS) * speed, 0, -0.75)));
      for (const hit of answers) {
        assert.ok(hit, `pressed at ${pressMs}`);
        assert.equal(hit.atMs, pressMs + punch.landMs);
        assert.equal(hit.zone, "body");
        assert.ok(Math.abs(hit.distance - answers[0].distance) < 0.01, `${hit.distance} and ${answers[0].distance}`);
      }
    }
  });

  test("a bot who has gone by as the fist lands is not hit", async () => {
    const speed = 5;
    const landS = (200 + punch.landMs) / 1000;
    const answers = await compare({
      pressMs: 200, inAir: false, until: 700, eyeAt: () => v3(0, EYE, 0), wayAt: () => v3(0, -0.2, -1).normalize(),
    }, (range) => range.addBody("bot", v3(0, 0, -0.75), (s) => v3((s - landS) * speed + 0.75, 0, -0.75)));
    assert.deepEqual(answers, [null, null, null, null]);
  });

  test("flying past somebody at the full speed of a jump, 30 and 200 frames a second alike", async () => {
    const speed = 11;
    for (const [early, meets] of [[0, true], [0.03, true], [0.2, false], [-0.2, false]]) {
      const landS = (200 + flying.landMs) / 1000;
      // He flies along -Z past a man who stands 0.9 m to the right of his way, and looks at him at the landing.
      const answers = await compare({
        pressMs: 200, inAir: true, until: 900,
        eyeAt: (s) => v3(0, 2.1, (landS - s) * speed),
        wayAt: () => towards(v3(0, 2.1, 0), v3(0.9, 1.3, 0)),
      }, (range) => range.addBody("t", v3(0.9, 0, -early * speed)));
      for (const hit of answers) {
        assert.equal(hit !== null, meets, `${early} s early`);
        if (!hit) continue;
        assert.equal(hit.atMs, answers[0].atMs);
        assert.equal(hit.zone, answers[0].zone);
        assert.ok(Math.abs(hit.distance - answers[0].distance) < 0.01);
      }
    }
  });
});
