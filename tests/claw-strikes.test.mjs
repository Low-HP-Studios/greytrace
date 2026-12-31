// The strikes of the karambit on both bodies: which one comes when, that the claw is there at the rules' own time, and that
// nothing in his arms ever jumps, whatever takes over from whatever.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { BLOWS, createClawFencer, FIGHTERS } from "./claw-fencer.mjs";
import { loadModule } from "../scripts/load-module.mjs";

const { MELEE } = await loadModule("/src/game/melee/melee-data.ts");
const { Melee } = await loadModule("/src/game/melee/melee.ts");
const { CLAW_BLOWS, viewTear } = await loadModule("/src/game/scene/runtime/claw-strikes.ts");
/** On its way at 10 m/s two frame rates may be this far apart (metres). */
const APART = 0.13;
/** The place of the claw that meets him, on the knife. */
const CLAW = [0, -0.0688, 0.1115];
const DEG = 180 / Math.PI;

async function ready(id, own, rate, before = 0, air = false, meets = "target") {
  const he = await createClawFencer(id, own);
  he.meets = meets;
  let now = he.draw(rate);
  if (air) he.input.grounded = false;
  for (let i = 0; i < before; i += 1) now = he.strike("light", now, rate, MELEE.punch.nextMs);
  return { he, now };
}
const all = Object.keys(FIGHTERS).flatMap((id) => [1, 0].flatMap((own) => BLOWS.map((blow) => [id, own, ...blow])));

describe("the strikes of the karambit", () => {
  test("three light ones in turn, one heavy, and two of their own in the air", async () => {
    const { he, now } = await ready("m-noedge", 1, 200);
    const seen = [];
    let at = now;
    for (const [weight, ms] of [["light", 400], ["light", 400], ["light", 400], ["light", 400], ["heavy", 900]]) {
      at = he.strike(weight, at, 200, ms, () => { if (he.melee.view.active && seen.at(-1) !== he.melee.view.blow) seen.push(he.melee.view.blow); });
    }
    assert.deepEqual(seen, ["slash", "back", "stab", "slash", "hook"]);
    he.input.grounded = false;
    at = he.strike("light", at, 200, 620);
    assert.equal(he.melee.view.blow, "flying");
    // (One for each jump.)
    he.input.grounded = true;
    for (const to = at + 100; at < to; at += 5) he.step(at, 0.005);
    he.input.grounded = false;
    he.strike("heavy", at, 200, 100);
    assert.equal(he.melee.view.blow, "talon");
  });

  test("where he stands well enough the heavy ones take turns, the kick first, and anywhere else it is the hook", async () => {
    const { he, now } = await ready("m-noedge", 1, 200);
    let at = now;
    const next = (ms = 900) => {
      at = he.strike("heavy", at, 200, ms);
      return he.melee.view.blow;
    };
    he.kicks = true;
    assert.deepEqual([next(), next(), next()], ["kick", "hook", "kick"]);
    // Crouched, in a slide or at a sprint; and up again it is the kick's turn.
    he.kicks = false;
    assert.deepEqual([next(), next()], ["hook", "hook"]);
    he.kicks = true;
    assert.deepEqual([next(), next(1700)], ["kick", "hook"]);
    // After a rest he begins again.
    assert.equal(next(1700), "kick");
    assert.equal(next(100), "kick");
  });

  test("one that waited out there for him goes on once it has struck him", () => {
    const melee = new Melee();
    melee.inEmptyHand = "fantail";
    melee.press(1000, "heavy");
    let landedAt = 0;
    let phase = 0;
    for (let now = 1000; now < 1900; now += 5) {
      melee.step({ armed: false, free: true, inAir: true }, now, () => now >= 1380, () => now < 1380);
      if (melee.view.landed && !landedAt) [landedAt, phase] = [now, melee.view.phase];
    }
    assert.ok(landedAt >= 1380 && landedAt < 1400, `struck at ${landedAt}`);
    assert.ok(melee.view.phase > phase + 0.4, `${phase.toFixed(2)} to ${melee.view.phase.toFixed(2)}`);
  });

  test("the claw is there when the rules say so, for every pair of eyes, and a changed time takes it along", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      for (const landMs of [0, 40]) {
        const row = MELEE[air ? (weight === "heavy" ? "flyingHeavy" : "flying") : weight === "heavy" ? "heavy" : "punch"];
        const was = row.landMs;
        const { he, now } = await ready(id, own, 200, before, air);
        try {
          row.landMs += landMs;
          const what = `${id}, own ${own}, ${blow}`;
          he.strike(weight, now, 200, row.landMs + 1);
          assert.equal(he.melee.view.blow, blow);
          const claw = he.on(CLAW);
          const aim = he.aim.clone().sub(he.body.eye);
          // (As he sees it, it is nearer than what it meets, but before the same place of the picture.)
          if (own) assert.ok(claw.angleTo(aim) * DEG < 3.5, `${what}: ${(claw.angleTo(aim) * DEG).toFixed(1)} degrees beside it`);
          else assert.ok(claw.distanceTo(aim.clampLength(0, 0.88)) < 0.07, `${what}: ${claw.distanceTo(aim).toFixed(3)} m from it`);
        } finally {
          row.landMs = was;
        }
      }
    }
  });

  test("it stands in what it struck, longer in a heavy one, and goes on through the air", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      const ways = {};
      for (const meets of ["target", "none"]) {
        const { he, now } = await ready(id, own, 200, before, air, meets);
        const { landMs } = MELEE[air ? (weight === "heavy" ? "flyingHeavy" : "flying") : weight === "heavy" ? "heavy" : "punch"];
        let from = null;
        he.strike(weight, now, 200, landMs + 60, (ms) => { if (ms >= landMs && !from) from = he.joint("hand"); });
        ways[meets] = he.joint("hand").distanceTo(from);
      }
      // (The arm of the light one in the air is out as far as it goes, and stands there on purpose.)
      if (blow === "flying") {
        assert.ok(ways.none < 0.12 && ways.target < 0.12, `${id}, own ${own}: ${ways.target.toFixed(3)} and ${ways.none.toFixed(3)} m on`);
        continue;
      }
      assert.ok(ways.none > 0.1, `${id}, own ${own}, ${blow}: ${ways.none.toFixed(3)} m on through the air`);
      assert.ok(ways.target < ways.none * (weight === "heavy" ? 0.45 : 0.85), `${id}, own ${own}, ${blow}: ${ways.target.toFixed(3)} m in him, ${ways.none.toFixed(3)} through the air`);
    }
  });

  test("the elbow stays out of his picture, and no wrist breaks", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      for (const meets of ["target", "none"]) {
        const { he, now } = await ready(id, own, 200, before, air, meets);
        he.strike(weight, now, 200, 1100, (ms) => {
          const what = `${id}, own ${own}, ${blow}, ${meets}, after ${Math.round(ms)} ms`;
          const bend = he.bend();
          // (The hold at rest has the most of it; a hand bends by about 75.)
          assert.ok(bend < (own ? 60 : 71), `${what}: the wrist bent by ${bend.toFixed(0)} degrees`);
          // Between two places the arm comes in or goes out: there it is on its way past the edge.
          const { x, y, z } = he.joint("fore");
          if (own && z < -0.1) assert.ok(Math.max(Math.abs(x / z) / 0.83, Math.abs(y / z) / 0.466) > 0.9, `${what}: the elbow is in the picture`);
        });
      }
    }
  });

  test("the boards open for it, all the way for a heavy one, and clap shut once", async () => {
    for (const [, , blow, weight, before, air] of all.filter(([id, own]) => id === "m-noedge" && own)) {
      const { he, now } = await ready("m-noedge", 1, 200, before, air);
      he.sounds.length = 0;
      let most = 0;
      he.strike(weight, now, 200, 1200, () => { most = Math.max(most, he.hand.out.opens); });
      assert.ok(Math.abs(most - CLAW_BLOWS[blow].opens) < 0.03, `${blow}: open by ${most.toFixed(2)}`);
      assert.equal(he.sounds.filter((sound) => sound === "clap").length, 1, blow);
    }
  });

  test("only a heavy one that struck tears the view along, and gives it back", async () => {
    for (const [weight, meets, tears] of [["heavy", "target", true], ["heavy", "none", false], ["light", "target", false]]) {
      const { he, now } = await ready("m-noedge", 1, 200, 0, false, meets);
      let most = 0;
      let last = 0;
      he.strike(weight, now, 200, 840, () => {
        last = viewTear(he.melee.view, he.melee.row);
        most = Math.max(most, last);
      });
      assert.equal(most > 0.9, tears, `${weight} at ${meets}: ${most.toFixed(2)}`);
      assert.ok(last < 0.05);
    }
  });
});

describe("the kick", () => {
  const { landMs, wholeMs } = MELEE.heavy;
  const legs = (he) => Object.fromEntries(["LeftFoot", "RightFoot", "RightToeBase", "LeftToeBase", "RightLeg"].map((name) => [name, he.bone(name)]));
  async function kicker(id, own, rate, far = 0.95, meets = "target") {
    const { he, now } = await ready(id, own, rate, 0, false, meets);
    he.kicks = true;
    he.aim.set(0, he.body.eye.y - 0.12, -far);
    return { he, now };
  }

  test("the sole is on him at the rules' own time, however near he stands, and the other foot stays where it is", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        for (const far of [0.75, 0.9, 1.05]) {
          const { he, now } = await kicker(id, own, 200, far);
          const stood = legs(he).LeftFoot;
          let least = Infinity;
          he.strike("heavy", now, 200, wholeMs, (ms) => {
            const { LeftFoot, RightFoot, RightToeBase } = legs(he);
            const what = `${id}, own ${own}, at ${far}, after ${Math.round(ms)} ms`;
            assert.ok(LeftFoot.distanceTo(stood) < 0.05, `${what}: the left foot went ${LeftFoot.distanceTo(stood).toFixed(3)} m`);
            if (ms < landMs || ms > landMs + 120) return;
            least = Math.min(least, RightToeBase.y);
            // (The sole is 2 to 4 cm before the bones of the foot.)
            const ahead = -Math.min(RightFoot.z, RightToeBase.z);
            assert.ok(Math.abs(ahead - far) < 0.13, `${what}: the foot is ${ahead.toFixed(2)} m ahead`);
            assert.ok(Math.abs(RightToeBase.x) < 0.16, `${what}: ${RightToeBase.x.toFixed(2)} beside him`);
          });
          assert.ok(least > -0.6, `${id}, own ${own}: only ${least.toFixed(2)} from his eye`);
        }
      }
    }
  });

  test("both hands are out of his picture for it, the view leans by at most 5 degrees and comes back", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const { he, now } = await kicker(id, 1, 200);
      let most = 0;
      he.strike("heavy", now, 200, wholeMs + 200, (ms) => {
        most = Math.max(most, Math.abs(he.trunk.cue.view));
        if (ms < 240 || ms > 540) return;
        for (const side of ["left", "right"]) {
          const { x, y, z } = he.joint("hand", side);
          assert.ok(z > -0.05 || Math.max(Math.abs(x / z) / 0.83, Math.abs(y / z) / 0.466) > 1, `${id}: the ${side} hand after ${Math.round(ms)} ms`);
        }
      });
      assert.ok(most > 3 / DEG && most <= 5 / DEG, `${(most * DEG).toFixed(1)} degrees`);
      assert.ok(Math.abs(he.trunk.cue.view) < 1e-3 && he.trunk.cue.kick < 1e-3);
    }
  });

  test("no foot and no knee jumps, also when it is cut or he leaves the ground in it", async () => {
    const LEAVES = { "to its end": null, "a gun": (he) => { he.has = false; }, "off the ground": (he) => { he.input.grounded = false; } };
    for (const [name, leaves] of Object.entries(LEAVES)) {
      for (const own of [1, 0]) {
        for (const atMs of leaves ? [150, 300, 420, 600] : [0]) {
          const { he, now } = await kicker("m-noedge", own, 500);
          let last = null;
          he.strike("heavy", now, 500, wholeMs + 300, (ms) => {
            if (leaves && ms >= atMs) leaves(he);
            const at = legs(he);
            for (const key of last ? Object.keys(at) : []) {
              const way = at[key].distanceTo(last[key]);
              assert.ok(way < 0.045, `${name} at ${atMs}, own ${own}: ${key} after ${Math.round(ms)} ms, ${(way * 100).toFixed(1)} cm in 2 ms`);
            }
            last = at;
          });
        }
      }
    }
  });

  test("it is the same one at 60, 144 and 240 frames a second", async () => {
    for (const own of [1, 0]) {
      const ways = {};
      for (const rate of [60, 144, 240]) {
        const { he, now } = await kicker("m-noedge", own, rate);
        ways[rate] = [];
        let next = 0;
        let last = null;
        he.strike("heavy", now, rate, wholeMs, (shown) => {
          const at = he.bone("RightFoot");
          // (In the game the body steps before the rules do, here after them: it is one frame ahead.)
          const ms = shown + 1000 / rate;
          // (Between two frames, where the other rates have none.)
          while (last && next <= ms) {
            ways[rate].push(last.at.clone().lerp(at, (next - last.ms) / (ms - last.ms)));
            next += 25;
          }
          last = { at, ms };
        });
      }
      for (const rate of [60, 144]) {
        ways[rate].slice(0, ways[240].length).forEach((at, i) => {
          const off = at.distanceTo(ways[240][i]);
          assert.ok(off < 0.09, `own ${own}, ${rate} a second, after ${i * 25} ms: ${(off * 100).toFixed(1)} cm apart`);
        });
      }
    }
  });
});

/** What happens at what time (ms). */
const JOINS = {
  "light after light": [[0, "light"], [400, "light"], [800, "light"], [1200, "light"]],
  "light into heavy and back": [[0, "light"], [400, "heavy"], [1300, "light"], [1700, "heavy"]],
  "pressed early": [[0, "light"], [300, "light"], [700, "heavy"]],
  "a kick into the light ones": [[0, "kicks"], [0, "heavy"], [900, "light"], [1300, "heavy"]],
  "a gun drawn in the kick": [[0, "kicks"], [0, "heavy"], [300, "gun"]],
  "out of a trick": [[0, "trick"], [333, "light"], [900, "trick"], [1050, "heavy"]],
  "into a trick": [[0, "light"], [395, "trick"]],
  "a gun drawn at 60 ms": [[0, "light"], [60, "gun"]],
  "a gun drawn at 180 ms": [[0, "light"], [180, "gun"]],
  "a gun drawn at the ear": [[0, "heavy"], [90, "gun"]],
  "a gun drawn out of him": [[0, "heavy"], [420, "gun"]],
  "a landing": [[0, "jump"], [50, "light"], [220, "land"]],
  "a landing with both knees up": [[0, "jump"], [50, "heavy"], [330, "land"]],
  "a climb": [[0, "heavy"], [250, "busy"], [700, "free"], [900, "light"]],
};
const DOES = {
  light: (he, now) => he.melee.press(now, "light"), heavy: (he, now) => he.melee.press(now, "heavy"), trick: (he) => he.state.ask(),
  gun: (he) => { he.has = false; }, jump: (he) => { he.input.grounded = false; }, land: (he) => { he.input.grounded = true; },
  kicks: (he) => { he.kicks = true; },
  busy: (he) => { he.free = false; }, free: (he) => { he.free = true; },
};
/** Plays it, and gives every joint in every frame. */
async function play(id, own, meets, rate, does, ms, each) {
  const { he, now: from } = await ready(id, own, rate, 0, false, meets);
  const todo = [...does];
  for (let now = from; now < from + ms; now += 1000 / rate) {
    while (todo.length > 0 && now - from >= todo[0][0] - 1e-6) DOES[todo.shift()[1]](he, now);
    he.step(now, 1 / rate);
    each(he, now - from);
  }
}

describe("one strike of the karambit into the next", () => {
  for (const [name, does] of Object.entries(JOINS)) {
    test(`${name}: neither hand, elbow nor claw jumps`, async () => {
      for (const own of [1, 0]) {
        for (const meets of ["target", "none"]) {
          // In steps of 2 ms a jump cannot pass for speed.
          let last = null;
          await play("m-noedge", own, meets, 500, does, 2100, (he, ms) => {
            const now = { hand: he.joint("hand"), elbow: he.joint("fore") };
            if (he.has) {
              now.claw = he.tip();
              now.left = he.joint("hand", "left");
            }
            for (const key of Object.keys(now)) {
              const way = last?.[key] && now[key].distanceTo(last[key]);
              // (His own elbow swings round 20 cm under the edge of the picture while the hand crosses all of it.)
              assert.ok(!(way > (own ? (key === "elbow" ? 0.049 : 0.037) : 0.056)), `own ${own}, ${meets}, ${key} after ${Math.round(ms)} ms: ${(way * 100).toFixed(1)} cm in 2 ms`);
            }
            last = now;
          });
        }
      }
    });
  }

  test("wherever it meets him, no elbow flips and no hand jumps to another place", async () => {
    for (const [id, own, blow, weight, before, air] of all) {
      for (const [x, y, z] of [[-0.15, 0.35, -0.45], [-0.15, 0.15, -1], [0.15, 0.15, -0.8], [0.12, -0.3, -0.45]]) {
        const { he, now } = await ready(id, own, 500, before, air);
        he.aim.set(x, he.body.eye.y + y, z);
        let last = null;
        let was = null;
        he.strike(weight, now, 500, 1100, (ms) => {
          const at = { hand: he.joint("hand"), elbow: he.joint("fore") };
          const ways = {};
          for (const key of Object.keys(at)) {
            ways[key] = last && at[key].clone().sub(last[key]);
            const more = was?.[key] && ways[key].distanceTo(was[key]);
            assert.ok(!(more > 0.026), `${id}, own ${own}, ${blow} at ${x}, ${y}, ${z}: the ${key} after ${Math.round(ms)} ms, ${(more * 100).toFixed(1)} cm more in 2 ms`);
          }
          [last, was] = [at, ways];
        });
      }
    }
  });

  test("after a hit at the throat the elbow goes down out of his picture", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      const { he, now } = await ready(id, 1, 200);
      he.aim.set(0, he.body.eye.y, -0.75);
      he.strike("light", now, 200, 390, (ms) => {
        const { x, y, z } = he.joint("fore");
        if (ms > 208 && ms < 330) assert.ok(Math.max(Math.abs(x / z) / 0.83, -y / Math.abs(z) / 0.466) > 0.9, `${id} after ${Math.round(ms)} ms: the elbow is in the picture`);
      });
    }
  });

  test("a knife the hand lets go of for a gun spins on the way it set off, whenever that comes", async () => {
    for (const does of [[[0, "light"], [253, "gun"]], [[0, "light"], [207, "gun"]], [[0, "heavy"], [92, "gun"]], [[0, "jump"], [0, "light"], [345, "gun"]]]) {
      let last = null;
      await play("m-noedge", 1, "none", 500, does, 900, (he, ms) => {
        const tip = he.knife.model.root.visible ? he.tip() : null;
        const way = last && tip && tip.distanceTo(last);
        assert.ok(!(way > 0.034), `${JSON.stringify(does)}: ${(way * 100).toFixed(1)} cm in 2 ms after ${Math.round(ms)} ms`);
        last = tip;
      });
    }
  });

  test("it is the same strike at 60 and at 200 frames a second", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        const ways = {};
        for (const rate of [60, 200]) {
          ways[rate] = [];
          // (Every 50 ms both have a frame.)
          await play(id, own, "target", rate, [[0, "light"], [400, "light"], [800, "heavy"]], 1700, (he, ms) => {
            if (Math.abs(ms / 50 - Math.round(ms / 50)) < 1e-4) ways[rate].push(he.joint("hand"));
          });
        }
        assert.ok(ways[200].length > 30);
        ways[60].slice(0, ways[200].length).forEach((at, i) => {
          const off = at.distanceTo(ways[200][i]);
          assert.ok(off < APART, `${id}, own ${own}, after ${i * 50} ms: ${(off * 100).toFixed(1)} cm apart`);
        });
      }
    }
  });

  test("the knee of the kick bends the way a knee does, however near he is and however high it goes", async () => {
    for (const id of Object.keys(FIGHTERS)) {
      for (const own of [1, 0]) {
        for (const [far, low] of [[0.45, 0], [0.45, 0.3], [0.7, 0], [0.95, 0.12], [1.1, 0], [1.1, 0.5]]) {
          const he = await createClawFencer(id, own);
          he.kicks = true;
          he.aim.set(0, he.body.eye.y - low, -far);
          let last = null;
          he.strike("heavy", he.draw(144), 144, 1000, (ms) => {
            const [hip, knee, ankle] = ["RightUpLeg", "RightLeg", "RightFoot"].map((name) => he.bone(name));
            const [along, out] = [ankle.clone().sub(hip).normalize(), knee.clone().sub(hip)];
            // To the front of a leg that hangs down, and to the top of one held out: he looks along -Z.
            const over = -out.y * along.z + out.z * along.y;
            assert.ok(over > -0.02, `${id}, own ${own}, ${far} m away and ${low} m down: the knee ${(over * 100).toFixed(1)} cm on the wrong side after ${Math.round(ms)} ms`);
            if (last) assert.ok(knee.distanceTo(last) * 144 < 22, `${id}, own ${own}, ${far}: the knee at ${(knee.distanceTo(last) * 144).toFixed(1)} m/s after ${Math.round(ms)} ms`);
            last = knee;
          });
        }
      }
    }
  });
});
