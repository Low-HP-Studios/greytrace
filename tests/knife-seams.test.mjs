// Where one motion of the knife cuts another: a strike, a look, a draw, each in a run, a crouch, a slide, a jump. No joint of either hand and no part of the knife may be somewhere else all at once.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { createClawFencer, FIGHTERS } from "./claw-fencer.mjs";

/** Speed ahead, sprint, crouch; slides, flies. */
const WAYS = {
  stands: [0, 0, 0], walks: [2.5, 0, 0], jogs: [5.5, 0, 0], runs: [8.5, 1, 0], crouches: [0, 0, 1], slides: [8, 0, 1, true], jumps: [3, 0, 0, false, true],
};
const DOES = {
  light: (he, now) => he.melee.press(now, "light"),
  heavy: (he, now) => he.melee.press(now, "heavy"),
  look: (he) => he.state.ask(),
  gun: (he) => { he.has = false; },
  knife: (he) => { he.has = true; },
};
/** What he does, and when (ms). */
const SEAMS = {
  "a crouch in a slash": [[0, "light"], [90, "crouches"], [600, "light"], [1190, "light"], [1500, "stands"]],
  "strikes in a crouch, and up in one": [[0, "crouches"], [500, "light"], [1090, "heavy"], [1700, "stands"], [2000, "light"]],
  "a heavy one in a crouch, then a light one": [[0, "crouches"], [500, "heavy"], [1410, "light"], [2000, "look"]],
  "strikes in a run": [[0, "runs"], [430, "light"], [1020, "light"], [1700, "heavy"]],
  "strikes in the middle of a spin": [[0, "runs"], [500, "look"], [640, "look"], [780, "look"], [1100, "light"], [1690, "heavy"], [2700, "look"]],
  "strikes out of the fastest spin": [[0, "look"], [110, "look"], [220, "look"], [330, "look"], [440, "look"], [550, "look"], [660, "look"], [770, "look"], [880, "look"], [990, "look"], [1000, "light"], [1250, "look"], [1700, "look"], [1810, "look"], [1920, "look"], [2030, "look"], [2140, "look"], [2250, "look"], [2360, "look"], [2470, "look"], [2580, "look"], [2630, "heavy"]],
  "a spin cut by a gun, and one in a crouch": [[0, "look"], [150, "look"], [290, "look"], [600, "gun"], [1000, "knife"], [1500, "crouches"], [2000, "look"], [2300, "look"], [2600, "stands"]],
  "a spin out of a look, from a run into a slide and up": [[0, "look"], [600, "runs"], [900, "look"], [1100, "look"], [1300, "look"], [1420, "slides"], [1500, "look"], [2000, "stands"]],
  "a look cut by a strike": [[0, "look"], [700, "light"], [1290, "light"]],
  "a look goes on in a run": [[0, "look"], [1300, "runs"], [2100, "look"]],
  "a look goes on in a jump": [[0, "look"], [1000, "jumps"], [1500, "stands"], [1900, "look"], [2100, "heavy"]],
  "a look goes on in a slide": [[0, "look"], [1500, "slides"], [2100, "crouches"], [2700, "runs"], [3500, "light"]],
  "a look goes on in a crouch": [[0, "look"], [600, "crouches"], [1300, "stands"]],
  "look after look": [[0, "look"], [900, "look"], [1200, "look"], [1500, "look"], [1700, "look"]],
  "a draw cut by a strike": [[0, "gun"], [500, "knife"], [640, "light"], [1230, "light"]],
  "a draw cut by a heavy one": [[0, "gun"], [500, "knife"], [900, "heavy"]],
  "a draw cut by a run": [[0, "gun"], [500, "knife"], [700, "runs"], [1300, "gun"], [1700, "knife"], [1800, "look"]],
  "a heavy one as he walks, and a light one": [[0, "walks"], [300, "heavy"], [1210, "light"], [1700, "stands"]],
  "a heavy one in a slide": [[0, "runs"], [500, "slides"], [700, "heavy"], [1500, "crouches"], [1620, "light"]],
  "a look right after a strike": [[0, "light"], [300, "look"], [900, "heavy"], [1500, "look"]],
  "a landing in a strike": [[0, "jumps"], [300, "light"], [420, "stands"], [900, "jumps"], [1200, "heavy"], [1500, "crouches"]],
  "a gun in the middle of a look": [[0, "look"], [800, "gun"], [1200, "knife"], [1700, "gun"], [1760, "knife"], [2000, "light"]],
  "a gun in a run": [[0, "runs"], [820, "gun"], [1100, "knife"], [1300, "light"], [1380, "gun"], [1700, "knife"]],
  "a run out of a strike": [[0, "light"], [150, "runs"], [700, "stands"], [800, "heavy"], [1300, "runs"]],
};
/** The most that is still a motion, before his own eyes and as the others see it (m/s): in steps of 2 ms a jump of 5 cm is over all of them. */
const MOST = { hand: [24, 28], left: [21, 22], elbow: [28, 28], claw: [20, 30] };

/** ... and over whole frames, whatever comes at whatever moment. (An elbow swings round under his picture as a gun takes the hand out of a strike in the air.) */
const ANY_TIME = 31;
const ANY_TIME_ELBOW = 33;

const { createRandom } = await loadModule("/src/sim/random.ts");

/** His feet go on toward one of the `WAYS`. */
function moves(he, [speed, sprint, crouch, slides = false, flies = false], dt) {
  const { input } = he;
  const share = 1 - Math.exp(-dt / 0.08);
  he.speed += (speed - he.speed) * share;
  input.velocityForward = he.speed;
  input.sprint += (sprint - input.sprint) * share;
  input.crouch += (crouch - input.crouch) * share;
  input.sliding = slides;
  input.grounded = !flies;
  input.verticalSpeed = flies ? 2 : 0;
}

describe("where one motion of the knife cuts another", () => {
  for (const [name, does] of Object.entries(SEAMS)) {
    test(`${name}: nothing jumps`, async () => {
      for (const id of Object.keys(FIGHTERS)) {
        for (const [own, look] of /a look (cut|goes)|look after look/.test(name) ? [[1, 0], [1, 1], [1, 2], [0, 0], [0, 1], [0, 2]] : [[1, 0], [0, 0]]) {
          const he = await createClawFencer(id, own);
          he.meets = "none";
          // (Which of the long looks comes first.)
          he.state.row.looks = look;
          const from = he.draw(120);
          let way = WAYS.stands;
          he.speed = 0;
          let last = null;
          const todo = [...does];
          for (let ms = 0; ms < does.at(-1)[0] + 900; ms += 2) {
            while (todo.length > 0 && ms >= todo[0][0]) {
              const [, what] = todo.shift();
              if (WAYS[what]) way = WAYS[what];
              else DOES[what](he, from + ms);
            }
            moves(he, way, 0.002);
            he.step(from + ms, 0.002);
            const { doing } = he.state.view;
            const now = { hand: he.joint("hand"), elbow: he.joint("fore"), left: he.joint("hand", "left") };
            if (he.has && he.knife.model.root.visible) now.claw = he.tip();
            if (!he.has) delete now.left;
            for (const key of Object.keys(now)) {
              assert.ok(Number.isFinite(now[key].x + now[key].y + now[key].z), `${key} after ${ms} ms`);
              if (!last?.[key]) continue;
              const pace = now[key].distanceTo(last[key]) / 0.002;
              assert.ok(pace < MOST[key][own ? 0 : 1], `${id}, own ${own}, look ${look}: the ${key} after ${ms} ms (${doing}) at ${pace.toFixed(1)} m/s`);
            }
            last = now;
          }
        }
      }
    });
  }

  test("whatever he does at any moment: nothing jumps, and all of it ends", async () => {
    const [ways, does] = [Object.keys(WAYS), ["light", "light", "light", "heavy", "heavy", "look", "look", "gun", "knife"]];
    for (const [i, id] of [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map((seed) => [seed, Object.keys(FIGHTERS)[seed % 2]])) {
      const random = createRandom(i + 1);
      const rate = [60, 144, 240][i % 3];
      // One motion after the other, most of them cut by the next.
      const todo = [];
      for (let ms = 0; todo.length < 26;) {
        ms += 30 + random() * 700;
        const from = random() < 0.7 ? does : ways;
        todo.push([ms, from[Math.floor(random() * from.length)]]);
      }
      const last = todo.at(-1)[0];
      todo.push([last + 700, "knife"], [last + 700, "stands"]);
      for (const own of [1, 0]) {
        const he = await createClawFencer(id, own);
        he.meets = ["none", "target", "wall"][i % 3];
        const start = he.draw(rate);
        const joints = () => ({ hand: he.joint("hand"), elbow: he.joint("fore"), left: he.joint("hand", "left"), otherElbow: he.joint("fore", "left"), ...(he.has && he.knife.model.root.visible ? { claw: he.tip() } : {}) });
        const rest = joints();
        const left = todo.slice();
        let way = WAYS.stands;
        let was = null;
        he.speed = 0;
        for (let ms = 0; ms < last + 14000 && !(ms > last + 1500 && he.state.view.doing === "held" && he.state.view.ms > 600); ms += 1000 / rate) {
          while (left.length > 0 && ms >= left[0][0]) {
            const [, what] = left.shift();
            if (WAYS[what]) way = WAYS[what];
            else DOES[what](he, start + ms);
          }
          moves(he, way, 1 / rate);
          he.step(start + ms, 1 / rate);
          const now = joints();
          for (const [key, at] of Object.entries(now)) {
            const pace = was?.[key] ? at.distanceTo(was[key]) * rate : 0;
            // (NaN is over it too.)
            assert.ok(pace < (key === "elbow" ? ANY_TIME_ELBOW : ANY_TIME) && Number.isFinite(at.x + at.y + at.z), `${id}, own ${own}, run ${i} at ${rate} fps: ${key} after ${Math.round(ms)} ms (${he.state.view.doing}) at ${pace.toFixed(1)} m/s`);
          }
          was = now;
        }
        for (const key of ["hand", "left", "claw"]) assert.ok(was[key].distanceTo(rest[key]) < 0.02, `${id}, own ${own}, run ${i}: ${key} is back: ${was[key].distanceTo(rest[key]).toFixed(3)} m, ${he.state.view.doing}`);
        const { cue } = he.trunk;
        assert.ok(Math.abs(cue.view) < 1e-3 && he.hand.crosses < 1e-3, `run ${i}: his picture is straight`);
      }
    }
  });
});
