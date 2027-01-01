// What others see of him, on both real bodies: no bone ever gets longer, hops take turns, and the hands fetch what they hold.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { BODIES, loadBody } from "./real-body.mjs";

const { HumanBody } = await loadModule("/src/game/anim/human-body.ts");
const { HumanMotion } = await loadModule("/src/game/anim/human-motion.ts");
const { StanceEasing } = await loadModule("/src/game/anim/stance-easing.ts");
const { MovementDriver } = await loadModule("/src/game/movement-driver.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");
const { HAND_ALONE } = await loadModule("/src/game/Weapon.ts");
const { solveArmIK } = await loadModule("/src/game/scene/runtime/arm-ik.ts");
const { GunDraw, LATE_MS, gunAway } = await loadModule("/src/game/scene/runtime/gun-draw.ts");
const { ViewChange } = await loadModule("/src/game/scene/runtime/view-change.ts");
const { SheathDraw } = await loadModule("/src/game/scene/runtime/sheath-draw.ts");
const { createKnifeSheath } = await loadModule("/src/game/scene/runtime/knife-sheath.ts");
const { createGunHandTargets, createStanceSkeleton, getChestFrame } = await loadModule("/src/game/scene/runtime/weapon-stance.ts");
const { getBodyGrips } = await loadModule("/src/game/weapons/grips/index.ts");
const { getMeleeLook } = await loadModule("/src/game/weapons/melee-looks/index.ts");

const KEYS = getActionKeys({ keybinds: DEFAULT_CONTROL_BINDINGS, secondKeys: DEFAULT_SECOND_KEYS });
const RATES = [60, 144, 240];
const WHO = [["m-noedge", BODIES.male], ["f-swat", BODIES.female]];
const wide = { minX: -200, maxX: 200, minZ: -200, maxZ: 200 };
const world = createMoveWorld({ walkableSurfaces: [{ kind: "slab", ...wide, y: 0 }], blockingVolumes: [], bounds: wide });
const at = (bone) => new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld);

async function createSomebody([id, file]) {
  const model = await loadBody(file);
  const root = new THREE.Group();
  root.add(model);
  root.updateMatrixWorld(true);
  const bones = [];
  model.traverse((object) => {
    // (Only the hips go about; every other one turns where it is.)
    if (object.isBone && !/Hips$/.test(object.name)) bones.push({ bone: object, long: object.position.length(), scale: object.scale.clone() });
  });
  const body = new HumanBody(model, null);
  const get = (name) => bones.find(({ bone }) => bone.name.endsWith(name)).bone;
  return {
    id, model, root, motion: new HumanMotion(body), skeleton: createStanceSkeleton(model, id), get,
    whole(when) {
      for (const { bone, long, scale } of bones) {
        assert.ok(Math.abs(bone.position.length() - long) < 1e-4, `${id}, ${when}: ${bone.name} is ${((bone.position.length() / long - 1) * 100).toFixed(1)}% longer`);
        assert.ok(bone.scale.distanceTo(scale) < 1e-4, `${id}, ${when}: ${bone.name} has another size`);
      }
    },
  };
}

/** He goes by these keys: `[ms, code, down]`. `see` gets every frame. */
function play(he, hz, keys, endMs, see) {
  const driver = new MovementDriver(world);
  const easing = new StanceEasing();
  let now = 50_000;
  const start = now;
  driver.place(0, 0, 0, 0, false);
  driver.advance(now, 0);
  he.motion.reset();
  const waits = [...keys].sort((a, b) => a[0] - b[0]);
  const held = {};
  while (now - start < endMs) {
    now += 1000 / hz;
    while (waits[0] && start + waits[0][0] <= now) {
      const [ms, code, down] = waits.shift();
      held[code] = down;
      driver.key(code, down, KEYS, held, start + ms, now);
    }
    const view = driver.advance(now, 0);
    const sliding = view.slide.active;
    easing.step({ crouch: view.crouched || sliding ? 1 : 0, lean: 0, sprint: view.tier === "run" && !view.crouched ? 1 : 0, aim: 0 }, 1 / hz);
    he.motion.update({
      velocityRight: view.vx, velocityForward: -view.vz, verticalSpeed: view.vy, grounded: view.grounded, sliding,
      crouch: easing.crouch, lean: 0, sprint: easing.sprint, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 0, pistol: 0, empty: 0,
    }, 1 / hz);
    he.root.updateMatrixWorld(true);
    see?.({ ms: now - start, grounded: view.grounded, sliding, vy: view.vy });
  }
}
const press = (ms, code, forMs = 40) => [[ms, code, true], [ms + forMs, code, false]];
/** Space again and again, so that every landing is a hop. */
const hops = (from, to) => Array.from({ length: Math.ceil((to - from) / 70) }, (_, i) => press(from + i * 70, "Space", 30)).flat();
const SCENES = {
  "a run with hops": [...press(0, "KeyW", 4000), ...press(50, "ShiftLeft", 3900), ...hops(700, 2800)],
  "hops with crouch held": [...press(0, "KeyW", 4000), ...press(50, "ShiftLeft", 3900), ...press(900, "KeyC", 2000), ...hops(700, 2800)],
  "a slide, a jump and hops": [...press(0, "KeyW", 4000), ...press(50, "ShiftLeft", 3900), ...press(800, "KeyC", 500), ...hops(1100, 2800)],
  "hops to the side and back": [...press(0, "KeyD", 1400), ...press(1400, "KeyS", 1400), ...hops(300, 2800)],
};

describe("his limbs", () => {
  test("stay as long as they are, whatever he does and wherever a hand is sent", async () => {
    const pole = new THREE.Vector3();
    const wrist = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    for (const who of WHO) {
      const he = await createSomebody(who);
      for (const [name, keys] of Object.entries(SCENES)) {
        let i = 0;
        play(he, 60, keys, 3200, ({ ms }) => {
          i += 1;
          for (const chain of [he.skeleton.left, he.skeleton.right]) {
            // From much too near to far out of reach, all round him.
            const far = 0.05 + (i % 17) * 0.07;
            wrist.set(Math.sin(i * 0.7) * far, Math.cos(i * 1.3) * far * 0.6, Math.cos(i * 0.7) * far).add(at(chain.upper));
            solveArmIK(chain, wrist, turn.setFromAxisAngle(pole.set(0, 1, 0), i), pole.set(0.3, -1, 0.1).normalize(), 1);
          }
          he.root.updateMatrixWorld(true);
          he.whole(`${name}, ${ms.toFixed(0)} ms`);
        });
      }
    }
  });
});

describe("hops", () => {
  /** In every frame the feet from the hips, and which one is ahead at each landing. */
  const hop = (he, hz, keys) => {
    const rows = [];
    const ahead = [];
    let was = true;
    play(he, hz, keys, 2900, ({ ms, grounded }) => {
      const hips = at(he.skeleton.hips ?? he.get("LeftUpLeg").parent);
      const [left, right] = ["LeftFoot", "RightFoot"].map((name) => at(he.get(name)).sub(hips));
      rows.push({ ms, left, right, grounded });
      if (grounded && !was && ms > 1000) ahead.push(Math.sign(right.z - left.z));
      was = grounded;
    });
    return { rows, ahead };
  };

  test("the legs take turns, with crouch held too", async () => {
    for (const who of WHO) {
      const he = await createSomebody(who);
      for (const name of ["a run with hops", "hops with crouch held"]) {
        for (const hz of RATES) {
          const { ahead } = hop(he, hz, SCENES[name]);
          assert.ok(ahead.length >= 2, `${name}, ${hz}: ${ahead.length} landings`);
          for (let i = 1; i < ahead.length; i += 1) assert.notEqual(ahead[i], ahead[i - 1], `${he.id}, ${name}, ${hz}: twice the same leg (${ahead})`);
        }
      }
    }
  });

  test("no foot jumps from one frame to the next", async () => {
    for (const who of WHO) {
      const he = await createSomebody(who);
      for (const [name, keys] of Object.entries(SCENES)) {
        const { rows } = hop(he, 240, keys);
        for (let i = 1; i < rows.length; i += 1) {
          for (const foot of ["left", "right"]) {
            const pace = rows[i][foot].distanceTo(rows[i - 1][foot]) * 240;
            assert.ok(pace < 22, `${he.id}, ${name}, ${rows[i].ms.toFixed(0)} ms: the ${foot} foot at ${pace.toFixed(1)} m/s`);
          }
        }
      }
    }
  });
});

describe("a gun from the back or the thigh", () => {
  /** From the gun's own frame to the one of the group that carries it. */
  const TO_GROUP = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
  const RAISE = 540;
  const LOWER = 240;

  /** Away and up again, with the gun where a hold before the chest has it. */
  async function swing(who, place, hz, ownView = () => false) {
    const he = await createSomebody(who);
    he.motion.reset();
    play(he, 60, [], 100);
    const chest = new THREE.Vector3();
    const turn = new THREE.Quaternion();
    getChestFrame(he.skeleton, chest, turn);
    const grip = getBodyGrips(he.id).guns[place === "back" ? "forge" : "lancer"];
    const own = {
      place, quaternion: turn.clone().multiply(new THREE.Quaternion().setFromEuler(new THREE.Euler(0.2, 0.4, place === "back" ? 2 : -1.4))),
      position: new THREE.Vector3(...(place === "back" ? [-0.1, 0.12, -0.2] : [-0.22, -0.5, 0])).applyQuaternion(turn).add(chest),
    };
    const draw = new GunDraw();
    const change = new ViewChange();
    const feet = new THREE.Vector3();
    const gun = new THREE.Object3D();
    const targets = createGunHandTargets();
    const rows = [];
    const dt = 1000 / hz;
    const pole = new THREE.Vector3(0.3, -1, 0);
    for (let ms = 0; ms <= LOWER + RAISE + 100; ms += dt) {
      const comes = ms > LOWER;
      const lowered = comes ? Math.max(0, 1 - (ms - LOWER) / RAISE) : ms / LOWER;
      // The hold of this frame, as the code before it leaves it.
      const inside = ownView(ms);
      // (Before his own eyes it goes down in front of him.)
      gun.position.set(-0.08, (inside ? 0.05 - 0.4 * lowered : -0.05), inside ? 0.34 : 0.3).applyQuaternion(turn).add(chest);
      gun.quaternion.copy(turn);
      gun.quaternion.copy(turn).multiply(TO_GROUP.clone().invert());
      for (const side of ["right", "left"]) {
        targets[`${side}Wrist`].copy(grip[side].wrist).applyQuaternion(TO_GROUP).applyQuaternion(gun.quaternion).add(gun.position);
        targets[`${side}Quat`].copy(gun.quaternion).multiply(TO_GROUP).multiply(grip[side].turn);
      }
      targets.hasLeft = true;
      const leftMs = comes ? (lowered - 1 + HAND_ALONE) * RAISE : (1 - lowered) * LOWER;
      const { right } = he.skeleton;
      const step = (group, anew) => change.step(group, own, inside, feet, 0, 0, dt / 1000, right, targets.rightWrist, anew);
      if (inside) {
        draw.rest();
        const was = gun.position.clone();
        const wasTurn = gun.quaternion.clone().invert();
        if (step(gun, false)) {
          const by = gun.quaternion.clone().multiply(wasTurn);
          for (const side of ["right", "left"]) {
            targets[`${side}Wrist`].sub(was).applyQuaternion(by).add(gun.position);
            targets[`${side}Quat`].premultiply(by);
          }
        }
      } else {
        draw.carry(gun, targets, lowered, comes, own, grip, null, null, change.isOnWay(false) ? Math.max(LATE_MS, leftMs) : leftMs, right, he.skeleton.left, chest, turn, dt / 1000);
        if (step(draw.inHand, draw.anew)) draw.goAlong(gun, targets);
      }
      solveArmIK(he.skeleton.right, targets.rightWrist, targets.rightQuat, pole, 1);
      solveArmIK(he.skeleton.left, targets.leftWrist, targets.leftQuat, pole, 1);
      he.root.updateMatrixWorld(true);
      he.whole(`${place}, ${ms.toFixed(0)} ms`);
      draw.remember(he.skeleton.right.hand, he.skeleton.left.hand, chest, turn);
      rows.push({
        ms, lowered, away: gunAway(lowered), holds: draw.rightHolds, gun: gun.position.clone(), turn: gun.quaternion.clone(),
        right: at(he.skeleton.right.hand), left: at(he.skeleton.left.hand),
        grip: targets.rightWrist.clone().sub(gun.position).applyQuaternion(gun.quaternion.clone().invert()),
      });
    }
    return { rows, own };
  }

  test("V in the middle of it: the right hand goes on from where it is, in both directions", async () => {
    for (const place of ["back", "thigh"]) {
      for (const at of [60, 140, 230, 300, 420, 600]) {
        for (const first of [true, false]) {
          const { rows } = await swing(WHO[0], place, 60, (ms) => (ms < at) === first);
          for (let i = 1; i < rows.length; i += 1) {
            const pace = rows[i].right.distanceTo(rows[i - 1].right);
            assert.ok(pace < 0.17, `${place}, V at ${at} ${first ? "out" : "in"}, ${rows[i].ms.toFixed(0)} ms: ${(pace * 100).toFixed(0)} cm in one frame`);
          }
        }
      }
    }
  });

  test("moves only with the hand round it, and is in both hands before it can fire", async () => {
    for (const who of WHO) {
      for (const place of ["back", "thigh"]) {
        const { rows, own } = await swing(who, place, 144);
        for (let i = 1; i < rows.length; i += 1) {
          const [a, b] = [rows[i - 1], rows[i]];
          const moved = a.gun.distanceTo(b.gun);
          if (moved < 1e-4) continue;
          assert.ok(b.lowered < 1 - HAND_ALONE || a.lowered < 1 - HAND_ALONE, `${who[0]}, ${place}, ${b.ms.toFixed(0)} ms: the gun goes without a hand`);
          if (b.lowered < 1 - HAND_ALONE && a.lowered < 1 - HAND_ALONE) assert.ok(a.grip.distanceTo(b.grip) < 2e-3, `${who[0]}, ${place}, ${b.ms.toFixed(0)} ms: the hand slips on the gun`);
        }
        const rests = rows.filter(({ lowered }) => lowered >= 1 - HAND_ALONE);
        for (const { gun } of rests) assert.ok(gun.distanceTo(own.position) < 1e-6, "in its place while no hand is on it");
        const end = rows.at(-1);
        assert.equal(end.away, 0);
        assert.equal(end.holds, 1);
      }
    }
  });

  test("goes the same way at every frame rate, without a jump", async () => {
    for (const place of ["back", "thigh"]) {
      const runs = [];
      for (const hz of RATES) {
        const { rows } = await swing(WHO[0], place, hz);
        for (let i = 1; i < rows.length; i += 1) {
          for (const key of ["gun", "right", "left"]) {
            const pace = (rows[i][key].distanceTo(rows[i - 1][key]) * hz);
            assert.ok(pace < 13, `${place}, ${hz}, ${rows[i].ms.toFixed(0)} ms: ${key} at ${pace.toFixed(1)} m/s`);
          }
        }
        runs.push(rows);
      }
      for (const ms of [100, 200, 400, 500, 600, 700]) {
        const [first, ...others] = runs.map((rows) => {
          const i = rows.findIndex((row) => row.ms >= ms);
          const [a, b] = [rows[i - 1], rows[i]];
          return a.right.clone().lerp(b.right, (ms - a.ms) / (b.ms - a.ms));
        });
        for (const other of others) assert.ok(first.distanceTo(other) < 0.045, `${place}, ${ms} ms: ${(first.distanceTo(other) * 100).toFixed(1)} cm apart`);
      }
    }
  });
});

describe("the knife from its sheath", () => {
  const run = (hz, wants, ms, draw = new SheathDraw(), hurry = () => false) => {
    const rows = [];
    for (let i = 1; i <= Math.round(ms * hz / 1000); i += 1) {
      const now = i * 1000 / hz;
      draw.step(wants(now), false, hurry(now), 1 / hz);
      rows.push({ now, reach: draw.reach, out: draw.out, over: draw.over, inSheath: draw.inSheath, on: draw.on });
    }
    return rows;
  };

  test("takes the same time at every frame rate, out and back in", () => {
    const ends = RATES.map((hz) => {
      const rows = run(hz, (now) => now < 700, 1400);
      const there = rows.find(({ over }) => over >= 1).now;
      const back = rows.find(({ now, inSheath }) => now > 700 && inSheath).now - 700;
      assert.equal(rows.at(-1).on, false);
      return [there, back];
    });
    for (const [there, back] of ends) {
      assert.ok(Math.abs(there - 390) < 18, `in the hand after ${there.toFixed(0)} ms`);
      assert.ok(Math.abs(back - 260) < 18, `in the sheath after ${back.toFixed(0)} ms`);
    }
  });

  test("turned back at any moment nothing jumps, and a blow has it at once", () => {
    for (let turns = 20; turns < 700; turns += 20) {
      const draw = new SheathDraw();
      const rows = [...run(144, () => true, turns, draw), ...run(144, () => false, 200, draw), ...run(144, () => true, 700, draw)];
      for (let i = 1; i < rows.length; i += 1) {
        // (With the hand off it `out` says nothing.)
        for (const key of ["reach", "over"]) assert.ok(Math.abs(rows[i][key] - rows[i - 1][key]) < 0.16, `turned at ${turns}: ${key}`);
        if (rows[i].reach > 0 && rows[i - 1].reach > 0) assert.ok(Math.abs(rows[i].out - rows[i - 1].out) < 0.1, `turned at ${turns}: out`);
      }
      assert.equal(rows.at(-1).over, 1);
      const hurried = new SheathDraw();
      run(144, () => true, turns, hurried);
      const blow = run(144, () => true, 60, hurried, () => true);
      assert.equal(blow.at(-1).over, 1, `a blow at ${turns}`);
      assert.equal(blow.at(-1).inSheath, false);
    }
  });

  test("the sheath lies outside on the left thigh of both bodies, and the bands go round it", async () => {
    const look = getMeleeLook("fantail");
    const source = new THREE.Group();
    for (const name of [...Object.values(look.sockets).map(({ node }) => node), ...look.light.bars, look.light.slot, ...look.fan.boards.map(({ node }) => node)]) {
      if (source.getObjectByName(name)) continue;
      const mesh = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.01, 0.01), new THREE.MeshStandardMaterial());
      mesh.name = name;
      source.add(mesh);
    }
    for (const who of WHO) {
      const he = await createSomebody(who);
      const sheath = createKnifeSheath(look, source);
      assert.ok(sheath.fit(he.model), "there is a leg");
      play(he, 60, SCENES["a run with hops"], 1500, () => {
        sheath.place(true, true);
        const leg = new THREE.Line3(at(he.get("LeftUpLeg")), at(he.get("LeftLeg")));
        const near = leg.closestPointToPoint(sheath.at, true, new THREE.Vector3());
        const out = near.distanceTo(sheath.at);
        assert.ok(out > 0.06 && out < 0.17, `${he.id}: ${(out * 100).toFixed(1)} cm from the bone`);
        // On his left, never between the legs.
        const other = new THREE.Line3(at(he.get("RightUpLeg")), at(he.get("RightLeg")));
        assert.ok(other.closestPointToPoint(sheath.at, true, new THREE.Vector3()).distanceTo(sheath.at) > out, `${he.id}: on the wrong side`);
      });
      sheath.place(true, false);
      assert.equal(sheath.knife.visible, false, "it is in the hand");
      sheath.dispose();
    }
  });
});
