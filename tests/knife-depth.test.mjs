import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";
import { createClawFencer } from "./claw-fencer.mjs";
import { createHandSkin } from "./hand-skin.mjs";
import { knifeSurface } from "./trick-player.mjs";

const { nextLook } = await loadModule("/src/game/melee/knife-state.ts");
const { TRICKS } = await loadModule("/src/game/melee/knife-tricks.ts");
const { TRICK_MOVES } = await loadModule("/src/game/scene/runtime/trick-moves.ts");

/** As deep as skin gives way, in millimetres: the drawn knife in a drawn hand, its ring round a finger, and a hand in the other one. */
const MOST = { knife: 7, ring: 11.5, hands: 7 };
const RING_ENDS = -0.03;
const BODIES = ["m-noedge", "f-swat"];

async function createMeasure(id) {
  const he = await createClawFencer(id, 1, 1.65);
  he.fingers = true;
  const skin = createHandSkin(he);
  const points = await knifeSurface(0.004);
  const ring = points.map((point) => point[2] <= RING_ENDS);
  return {
    he,
    look(what, both) {
      skin.read();
      const places = points.map(he.on);
      const grip = places.filter((_, i) => !ring[i]);
      for (const [name, { deep, bone }, most] of [
        ["the knife in the right hand", skin.depth("right", grip), MOST.knife],
        ["the knife in the left hand", skin.depth("left", places), MOST.knife],
        ["the ring in the right hand", skin.depth("right", places.filter((_, i) => ring[i])), MOST.ring],
        ...(both ? [["a hand in the other one", skin.depth("right", [...new Set(skin.triangles("left").flatMap((face) => [face.a, face.b, face.c]))]), MOST.hands]] : []),
      ]) assert.ok(deep * 1000 <= most, `${id}, ${what}: ${name} by ${(deep * 1000).toFixed(1)} mm at ${bone}`);
    },
  };
}

describe("the knife goes through no hand", () => {
  const TAKES = TRICK_MOVES.bothHands.left.takes;

  test("the open hand comes first, closes, and only then the other one lets go, both ways", () => {
    assert.ok(TAKES.nears < TAKES.touches && TAKES.touches < TAKES.has && TAKES.has < TAKES.frees && TAKES.frees < TAKES.off);
    assert.ok(TAKES.meets < TAKES.through && TAKES.through < TAKES.lets && TAKES.lets < TAKES.opens && TAKES.opens < TAKES.gone);
  });

  for (const id of BODIES) {
    for (const [name, from, to] of [["into the left hand", 5300, 6300], ["and back", 7900, 9000]]) {
      test(`${name}, ${id}`, async () => {
        const { he, look } = await createMeasure(id);
        let now = he.draw(60);
        nextLook.trick = "bothHands";
        he.state.ask();
        for (const start = now; now < start + to; now += 1000 / 60) {
          he.step(now, 1 / 60);
          if (now - start > from) look(`bothHands at ${Math.round(now - start)}`, true);
        }
      });
    }

    test(`pressed while the left hand has it, it comes back first, ${id}`, async () => {
      const { he, look } = await createMeasure(id);
      let now = he.draw(60);
      nextLook.trick = "bothHands";
      he.state.ask();
      const start = now;
      let pressed = false;
      let other = 0;
      for (; now < start + 7800; now += 1000 / 60) {
        if (!pressed && now - start >= 6600) {
          pressed = true;
          he.state.ask();
        }
        he.step(now, 1 / 60);
        const { doing, trick } = he.state.view;
        if (pressed && !other && (doing !== "looking" || trick !== "bothHands")) other = now - start;
        if (now - start > 6550) look(`${trick}, pressed at 6600, at ${Math.round(now - start)}`, true);
      }
      assert.ok(other > 6600 + 300 && other < 6600 + 750, `another trick at ${other}`);
    });

    for (const tricks of [["swing", "wheel", "snap"], ["toss", "back", "roll"], ["dip", "sail"]]) {
      test(`${tricks.join(", ")}, ${id}`, async () => {
        const { he, look } = await createMeasure(id);
        let now = he.draw(45);
        for (const trick of tricks) {
          nextLook.trick = trick;
          he.state.ask();
          for (const start = now; now < start + TRICKS[trick].ms + 900; now += 1000 / 45) {
            he.step(now, 1 / 45);
            if (now - start < TRICKS[trick].ms + 150) look(`${trick} at ${Math.round(now - start)}`);
          }
        }
      });
    }
  }
});
