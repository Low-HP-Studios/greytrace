import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { throwOut } from "./pieces";
import { atArmsLength } from "./pistol-pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE, type Vec3 } from "./plan";
import { hit } from "./touch";

/**
 * The Hornet: in a hurry. A flick of the wrist throws the long magazine out to
 * the side, the new one knocks against the edge of the well before it goes in,
 * one slap, and the slide shuts almost with it. The left hand never goes near
 * the slide: the thumb of the strong hand lets it go.
 */

const WRITTEN_FOR_MS = 1600;
/** What `empty` has left after the seat: a stopped reload never costs more time. */
const ACTION_MS = 670;
const INSPECT_MS = 2900;
const LEAN = 0.146;
const down = (metres: number, forward = 0): Vec3 => [0, -metres, -metres * LEAN + forward];
/** Clear of the well, a hand's breadth away from it. */
const AWAY = down(0.1, 0.012);
/** The lips against the front edge of the well, then in its mouth. */
const KNOCKS = down(0.082, 0.009);
const MOUTH = down(0.068);
const ASKEW: Vec3 = [-9, 0, 0];

const HOLD_MAG: FingerBends = {
  Thumb: [24, 14, 0, 16, 13], Index: [0, 6, 10, 6], Middle: [0, 14, 18, 10], Ring: [-2, 40, 48, 24], Pinky: [-6, 54, 56, 28],
};
const PALM: FingerBends = {
  Thumb: [14, 0, 0, 6, 8], Index: [2, 24, 34, 14], Middle: [0, 26, 38, 16], Ring: [-1, 28, 40, 18], Pinky: [-3, 30, 42, 18],
};
const holdMag = (node: string) => ({
  node, at: [0.008, -0.08, 0.006] as Vec3, palm: { fingers: [-0.4, 0.8, 0.7] as Vec3, palm: [-0.6, 0, -0.8] as Vec3 }, fingers: HOLD_MAG,
});
const underMag = (node: string) => ({
  node, at: [0, -0.118, -0.016] as Vec3, palm: { fingers: [-0.55, 0.1, 0.8] as Vec3, palm: [-0.1, 0.95, -0.28] as Vec3 }, fingers: PALM,
});

/**
 * At rest the front grip keeps this gun some 8 cm nearer than the others; the
 * poses close to the rest say so too (`back`), or it would swim out and in again.
 */
/** Wound up the wrong way first, then thrown over: the magazine leaves at the end of the swing. */
const WINDS_UP = held(-10, -4, -3, 0.004, 0.012, 0.076);
const THROWS = held(66, 21, 12, 0.026, 0.085, 0.052);
const WAITS = held(58, 20, 13, 0.024, 0.08, 0.052);
const WELL = held(68, 23, 12, 0.026, 0.084, 0.052);
const BODY_WELL = held(62, 10, 34, -0.05, 0.12, -0.05);
const SLAPS = held(-3, 5, 0, 0, 0.022, 0);
const SHUTS = held(0, -3, 0, 0, -0.004, -0.004);
/** The gun swings back past its rest and settles. */
const PAST_REST = held(-6, -2, 0, 0, -0.004, 0.084);

/** The new magazine from the belt to the slap: the same for both reloads. */
function slapIn(b: PlanBuilder, from: number) {
  const at = (ms: number) => b.at(from + ms);
  b.thing(SPARE, 0, "hidden").thing(SPARE, at(0), "hand", { at: AWAY, turn: ASKEW })
    .left(at(10), at(265), "spare")
    // It knocks against the edge, a short way back, and in.
    .thing(SPARE, at(265), "track", { at: AWAY, turn: ASKEW }).thing(SPARE, at(310), "track", { at: KNOCKS, turn: ASKEW, fall: true })
    .thing(SPARE, at(330), "track", { at: KNOCKS, turn: ASKEW })
    .thing(SPARE, at(370), "track", { at: MOUTH }).thing(SPARE, at(425), "track", { at: down(0.05) })
    .left(at(385), at(465), "push")
    .thing(SPARE, at(470), "track", { at: down(0.05) }).thing(SPARE, at(520), "track", { fall: true })
    .thing(SPARE, at(521), "hidden").thing(MAG, at(521), "track")
    .seated(at(520)).push(at(516), SLAPS, 34, 200)
    .push(at(308), held(2, -1, 2, 0.002, 0.003, 0), 30, 110);
  hit(b, from + 310, "magOut", { gain: 0.7, rate: 1.25 });
  hit(b, from + 520, "magIn", { gain: 0.8 });
  hit(b, from + 524, "magSlap", { gain: 0.9 });
}

function throwsItOut(b: PlanBuilder) {
  b.view(0, NO_POSE).view(b.at(95), WINDS_UP).view(b.at(330), THROWS).view(b.at(450), WAITS)
    .body(0, NO_POSE).body(b.at(80), held(-6, 0, 0, 0, 0.01, 0)).body(b.at(360), held(64, 9, 32, -0.05, 0.12, -0.05)).body(b.at(460), BODY_WELL)
    .thing(MAG, b.at(190), "track").thing(MAG, b.at(280), "track", { at: AWAY, fall: true });
  throwOut(b, b.at(280), { by: [0.2, -1.5, 0.5], spin: [260, 0, 60], ms: 400 });
  hit(b, 170, "magRelease");
  hit(b, 205, "magOut");
  b.left(b.at(40), b.at(370), "belt").cue(b.at(290), "magPouch", { rate: 1.15 });
}

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  throwsItOut(b);
  b.thing("part_mag_rounds", 0, "hidden").thing("part_mag_rounds", b.at(930), "track");
  slapIn(b, 410);
  b.view(b.at(700), WELL).view(b.at(1010), WELL).view(b.at(1420), PAST_REST).view(b.at(1575), NO_POSE)
    .body(b.at(1010), BODY_WELL).body(b.at(1560), NO_POSE)
    .part("bolt", 0, 1, b.at(1000), 1, b.at(1026), 0).push(b.at(1020), SHUTS, 30, 150)
    .left(b.at(1060), b.at(1290), "grip");
  hit(b, 1024, "slideRelease");
  return atArmsLength(b.done(b.at(1575)));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  throwsItOut(b);
  slapIn(b, 440);
  b.view(b.at(730), WELL).view(b.at(1000), WELL).view(b.at(1410), PAST_REST).view(b.at(1575), NO_POSE)
    .body(b.at(1000), BODY_WELL).body(b.at(1560), NO_POSE)
    .left(b.at(1050), b.at(1290), "grip");
  return atArmsLength(b.done(b.at(1575)));
}

/** Stopped with the magazine in: over once more, the slide shuts, and back. */
function action({ ms: whole }: PlanNeed): Plan {
  const b = new PlanBuilder("action", whole * (ACTION_MS / WRITTEN_FOR_MS), ACTION_MS);
  const OVER = held(38, 16, 10, 0.012, 0.045, 0.066);
  b.body(0, NO_POSE).body(b.at(250), held(26, 10, 14, -0.03, 0.06, -0.02)).body(b.at(320), held(26, 10, 14, -0.03, 0.06, -0.02)).body(b.at(650), NO_POSE);
  return atArmsLength(hit(b, 292, "slideRelease")
    .view(0, NO_POSE).view(b.at(80), held(-6, -2, 0, 0, 0.004, 0.08)).view(b.at(250), OVER).view(b.at(320), OVER)
    .view(b.at(560), PAST_REST, 0.7).view(b.at(655), NO_POSE)
    .part("bolt", 0, 1, b.at(268), 1, b.at(294), 0).push(b.at(288), SHUTS, 30, 150)
    .done(b.at(655)));
}

/** Over to the left and the right, as quick as everything it does, then the long magazine with the hand along it. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS);
  const LEFT = held(-6, 6, 50, -0.05, 0.015, 0.062), RIGHT = held(-62, 20, 14, -0.075, 0.035, 0.05), MAGAZINE = held(62, 22, 14, 0.02, 0.07, 0.04);
  const TURNED = held(-30, 8, 18, -0.04, 0.07, -0.03), MAGAZINE_OUT = held(42, 8, 22, -0.04, 0.1, -0.04);
  b.body(0, NO_POSE).body(b.at(330), held(-4, 6, 30, -0.04, 0.05, 0)).body(b.at(720), held(-4, 6, 31, -0.04, 0.05, 0))
    .body(b.at(1080), TURNED).body(b.at(1480), TURNED).body(b.at(1860), MAGAZINE_OUT).body(b.at(2330), MAGAZINE_OUT).body(b.at(2850), NO_POSE);
  b.view(0, NO_POSE).view(b.at(330), LEFT).view(b.at(720), held(-5, 7, 52, -0.052, 0.018, 0.062))
    .view(b.at(1080), RIGHT).view(b.at(1480), held(-65, 21, 15, -0.075, 0.037, 0.05))
    .view(b.at(1660), held(2, 8, 14, -0.03, -0.012, 0.065)).view(b.at(1840), MAGAZINE).view(b.at(2330), held(65, 23, 15, 0.02, 0.073, 0.04)).view(b.at(2700), PAST_REST, 0.8).view(b.at(2850), NO_POSE)
    .left(b.at(1500), b.at(1840), "mag").left(b.at(1900), b.at(2260), "low").left(b.at(2340), b.at(2680), "grip");
  return atArmsLength(b.done(b.at(2850)));
}

export const hornet: GunReload = {
  stations: {
    mag: holdMag(MAG),
    spare: holdMag(SPARE),
    push: underMag(SPARE),
    low: { ...holdMag(MAG), at: [0.008, -0.115, 0.002] },
  },
  empty,
  tactical,
  action,
  inspect,
  inspectMs: INSPECT_MS,
  spareMag: true,
};
