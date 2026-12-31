// Where one motion of the knife cuts another: a strike, a look, a draw, a kick, each in a run, a crouch, a slide, a jump. No joint of either hand and no part of the knife may be somewhere else all at once.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { createClawFencer, FIGHTERS } from "./claw-fencer.mjs";

/** Speed ahead, sprint, crouch; slides, flies. */
const WAYS = {
  stands: [0, 0, 0], walks: [2.5, 0, 0], jogs: [5.5, 0, 0], runs: [8.5, 1, 0], crouches: [0, 0, 1], slides: [8, 0, 1, true], jumps: [3, 0, 0, false, true],
};
const DOES = {
  light: (he, now) => he.melee.press(now, "light"),
  heavy: (he, now) => { he.kicks = !he.input.sliding && he.speed < 3.2; he.melee.press(now, "heavy"); },
  look: (he) => he.state.ask(),
  gun: (he) => { he.has = false; },
  knife: (he) => { he.has = true; },
};
/** What he does, and when (ms). */
const SEAMS = {
  "a crouch in a slash": [[0, "light"], [90, "crouches"], [600, "light"], [1010, "light"], [1420, "stands"]],
  "strikes in a crouch, and up in one": [[0, "crouches"], [500, "light"], [910, "heavy"], [1500, "stands"], [1900, "light"]],
  "a kick in a crouch, then a light one": [[0, "crouches"], [500, "heavy"], [1410, "light"], [1820, "look"]],
  "strikes in a run": [[0, "runs"], [430, "light"], [840, "light"], [1500, "heavy"]],
  "strikes in the middle of a spin": [[0, "runs"], [900, "light"], [1310, "heavy"], [2300, "look"]],
  "a look cut by a strike": [[0, "look"], [700, "light"], [1110, "light"]],
  "a look cut by a run": [[0, "look"], [1300, "runs"], [2100, "look"]],
  "a look cut by a jump": [[0, "look"], [1000, "jumps"], [1500, "stands"], [1900, "look"], [2100, "heavy"]],
  "a look cut by a slide": [[0, "look"], [1500, "slides"], [2100, "light"]],
  "a look cut by a crouch": [[0, "look"], [600, "crouches"], [1300, "stands"]],
  "look after look": [[0, "look"], [900, "look"], [1200, "look"], [1500, "look"], [1700, "look"]],
  "a draw cut by a strike": [[0, "gun"], [500, "knife"], [640, "light"], [1050, "light"]],
  "a draw cut by a heavy one": [[0, "gun"], [500, "knife"], [900, "heavy"]],
  "a draw cut by a run": [[0, "gun"], [500, "knife"], [700, "runs"], [1300, "gun"], [1700, "knife"], [1800, "look"]],
  "a kick as he walks, and a light one": [[0, "walks"], [300, "heavy"], [1210, "light"], [1700, "stands"]],
  "a heavy one in a slide": [[0, "runs"], [500, "slides"], [700, "heavy"], [1500, "crouches"], [1620, "light"]],
  "a look right after a strike": [[0, "light"], [200, "look"], [900, "heavy"], [1500, "look"]],
  "a landing in a strike": [[0, "jumps"], [300, "light"], [420, "stands"], [900, "jumps"], [1200, "heavy"], [1500, "crouches"]],
  "a gun in the middle of a look": [[0, "look"], [800, "gun"], [1200, "knife"], [1700, "gun"], [1760, "knife"], [2000, "light"]],
  "a gun in a run": [[0, "runs"], [820, "gun"], [1100, "knife"], [1300, "light"], [1380, "gun"], [1700, "knife"]],
  "a run out of a strike": [[0, "light"], [150, "runs"], [700, "stands"], [800, "heavy"], [1300, "runs"]],
};
/** The most that is still a motion, before his own eyes and as the others see it (m/s): in steps of 2 ms a jump of 5 cm is over all of them. */
const MOST = { hand: [24, 28], left: [21, 22], elbow: [28, 28], claw: [20, 30] };

describe("where one motion of the knife cuts another", () => {
  for (const [name, does] of Object.entries(SEAMS)) {
    test(`${name}: nothing jumps`, async () => {
      for (const id of Object.keys(FIGHTERS)) {
        for (const [own, look] of name.includes("look cut") || name === "look after look" ? [[1, 0], [1, 1], [1, 2], [0, 0], [0, 1], [0, 2]] : [[1, 0], [0, 0]]) {
          const he = await createClawFencer(id, own);
          he.meets = "none";
          // (Which of the long looks comes first.)
          he.state.row.looks = look;
          const from = he.draw(120);
          const { input } = he;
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
            const [speed, sprint, crouch, slides = false, flies = false] = way;
            const share = 1 - Math.exp(-0.002 / 0.08);
            he.speed += (speed - he.speed) * share;
            input.velocityForward = he.speed;
            input.sprint += (sprint - input.sprint) * share;
            input.crouch += (crouch - input.crouch) * share;
            input.sliding = slides;
            input.grounded = !flies;
            input.verticalSpeed = flies ? 2 : 0;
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
});
