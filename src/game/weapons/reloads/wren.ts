import type { FingerBends } from "./finger-shapes";
import type { GunReload, PalmStyle } from "./gun-reload";
import { backToGrip, throwOut } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, SPARE, type Vec3 } from "./plan";
import { atArmsLength } from "./pistol-pieces";
import { hit } from "./touch";

/**
 * The Wren: calm and exact, three even beats. Empty, the magazine falls free
 * out of the raised gun, the new one goes in with one push, the thumb lets the
 * slide go. With rounds left the hand waits below and catches the old one.
 */

const WRITTEN_FOR_MS = 1300;
/** What `empty` has left after the seat: a stopped reload never costs more time. */
const ACTION_MS = 575;
const INSPECT_MS = 3000;
/** Clear of the well; the magazine leans with the grip. */
const DROP_M = 0.09;
const LEAN = 0.3125;
const down = (metres: number): Vec3 => [0, -metres, -metres * LEAN];
/** The lips in the mouth of the well. */
const MOUTH = down(0.071);

/** Held from its front: the index finger along it, the thumb on its left, two fingers under the floor. */
const HOLD_MAG: FingerBends = {
  Thumb: [24, 14, 0, 16, 13], Index: [0, 4, 6, 4], Middle: [0, 8, 10, 6], Ring: [-2, 50, 62, 30], Pinky: [-6, 62, 60, 30],
};
const PALM: FingerBends = {
  Thumb: [14, 0, 0, 6, 8], Index: [2, 24, 34, 14], Middle: [0, 26, 38, 16], Ring: [-1, 28, 40, 18], Pinky: [-3, 30, 42, 18],
};
/** Round the strong hand, the thumb over the lever; then pressing it. */
const OVER_STOP: FingerBends = {
  Thumb: [16, -10, 0, 2, 4], Index: [2, 22, 28, 22], Middle: [0, 40, 46, 30], Ring: [-2, 44, 50, 30], Pinky: [-4, 48, 52, 30],
};
const ON_STOP: FingerBends = { ...OVER_STOP, Thumb: [6, 0, 0, 10, 12] };
const ON_SLIDE: FingerBends = {
  Thumb: [34, 26, 0, 16, 14], Index: [2, 32, 22, 16], Middle: [0, 34, 26, 14], Ring: [-2, 46, 40, 18], Pinky: [-6, 60, 52, 24],
};
const ON_THE_LEFT: PalmStyle = { fingers: [-0.37, 0.08, 0.92], palm: [-0.92, 0.22, -0.32] };
const holdMag = (node: string) => ({
  node, at: [0.008, -0.055, 0.004] as Vec3, palm: { fingers: [-0.2, 0.9, 0.6] as Vec3, palm: [-0.6, 0, -0.8] as Vec3 }, fingers: HOLD_MAG,
});
const underMag = (node: string) => ({
  node, at: [0, -0.052, -0.017] as Vec3, palm: { fingers: [-0.55, 0.1, 0.8] as Vec3, palm: [-0.1, 0.95, -0.28] as Vec3 }, fingers: PALM,
});

const FALLS = held(34, 20, 11, 0.022, 0.106, -0.006);
const WELL = held(66, 27, 7, 0.036, 0.095, -0.002);
const WELL_LATE = held(64, 26, 6, 0.035, 0.092, 0);
const STOP = held(38, 20, 14, 0.018, 0.068, 0);
// From outside the gun is held up in front of the chest, where both hands meet.
const BODY_WELL = held(62, 10, 34, -0.05, 0.12, -0.08);
const BODY_STOP = held(20, 14, 22, -0.05, 0.09, -0.06);
const SEATS = held(0, 2, 0, 0, 0.012, 0);
const SHUTS = held(0, -2, 0, 0, -0.003, -0.006);

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(45), held(-2, -2, 0, 0, -0.004, 0), 0.05)
    .view(b.at(235), FALLS).view(b.at(290), FALLS)
    .view(b.at(490), WELL).view(b.at(730), WELL_LATE)
    .view(b.at(930), STOP).view(b.at(1000), STOP).view(b.at(1285), NO_POSE);

  b.body(0, NO_POSE).body(b.at(240), held(24, 14, 16, -0.05, 0.1, -0.07)).body(b.at(300), held(26, 14, 17, -0.05, 0.1, -0.07))
    .body(b.at(490), BODY_WELL).body(b.at(740), BODY_WELL).body(b.at(935), BODY_STOP).body(b.at(1010), BODY_STOP).body(b.at(1290), NO_POSE);

  // One: it falls out by its own weight.
  b.thing("part_mag_rounds", 0, "hidden").thing("part_mag_rounds", b.at(725), "track")
    .thing(MAG, b.at(145), "track").thing(MAG, b.at(240), "track", { at: down(DROP_M), fall: true });
  throwOut(b, b.at(240), { by: [0, -1.6, -0.5], spin: [40, 0, 0], ms: 330 });
  hit(b, 130, "magRelease");
  hit(b, 155, "magOut");

  // Two: the new one, a moment at the mouth of the well, one push of the palm.
  b.left(b.at(45), b.at(300), "belt")
    .thing(SPARE, 0, "hidden").thing(SPARE, b.at(310), "hand", { at: down(DROP_M) }).cue(b.at(270), "magPouch")
    .left(b.at(320), b.at(560), "spare")
    .thing(SPARE, b.at(560), "track", { at: down(DROP_M) }).thing(SPARE, b.at(610), "track", { at: MOUTH })
    .thing(SPARE, b.at(655), "track", { at: MOUTH })
    .thing(SPARE, b.at(725), "track", { fall: true }).thing(SPARE, b.at(726), "hidden").thing(MAG, b.at(726), "track")
    .left(b.at(635), b.at(705), "push")
    .seated(b.at(725)).push(b.at(720), SEATS, 40, 170);
  hit(b, 725, "magIn");

  // Three: the thumb on the slide stop.
  b.left(b.at(790), b.at(935), "stop").left(b.at(940), b.at(972), "press")
    .part("bolt", 0, 1, b.at(965), 1, b.at(990), 0)
    .push(b.at(985), SHUTS, 30, 150);
  hit(b, 988, "slideRelease");
  return atArmsLength(backToGrip(b, b.at(1040), b.at(1180)).done(b.at(1285)));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(230), held(50, 24, 7, 0.028, 0.088, -0.002)).view(b.at(350), held(52, 25, 7, 0.028, 0.09, -0.002))
    .view(b.at(780), WELL).view(b.at(935), WELL_LATE).view(b.at(1290), NO_POSE);
  b.body(0, NO_POSE).body(b.at(230), held(34, 12, 24, -0.05, 0.11, -0.07)).body(b.at(350), held(36, 12, 25, -0.05, 0.11, -0.07))
    .body(b.at(760), BODY_WELL).body(b.at(950), BODY_WELL).body(b.at(1290), NO_POSE);
  // The palm is under it before the catch is pressed.
  b.left(b.at(30), b.at(210), "under")
    .thing(MAG, b.at(235), "track").thing(MAG, b.at(350), "track", { at: down(DROP_M) }).thing(MAG, b.at(355), "hand", { at: down(DROP_M) })
    .left(b.at(360), b.at(550), "belt").thing(MAG, b.at(555), "hidden").cue(b.at(500), "magPouch", { gain: 0.8 });
  hit(b, 225, "magRelease", { gain: 0.8 });
  hit(b, 250, "magOut", { gain: 0.8 });
  b.thing(MAG, b.at(590), "hand", { at: down(DROP_M) })
    .left(b.at(595), b.at(800), "mag")
    .thing(MAG, b.at(800), "track", { at: down(DROP_M) }).thing(MAG, b.at(835), "track", { at: MOUTH }).thing(MAG, b.at(880), "track", { at: MOUTH })
    .thing(MAG, b.at(950), "track", { fall: true })
    .left(b.at(860), b.at(930), "under")
    .seated(b.at(950)).push(b.at(945), SEATS, 40, 180);
  hit(b, 950, "magIn", { gain: 0.9 });
  return atArmsLength(backToGrip(b, b.at(1010), b.at(1190)).done(b.at(1290)));
}

/** Stopped with the magazine in: up into the same pose, the thumb, and back. */
function action({ ms: whole }: PlanNeed): Plan {
  const ms = whole * (ACTION_MS / WRITTEN_FOR_MS);
  const b = new PlanBuilder("action", ms, ACTION_MS);
  b.view(0, NO_POSE).view(b.at(225), STOP).view(b.at(300), STOP).view(b.at(565), NO_POSE)
    .body(0, NO_POSE).body(b.at(225), BODY_STOP).body(b.at(300), BODY_STOP).body(b.at(565), NO_POSE)
    .left(b.at(15), b.at(205), "stop").left(b.at(225), b.at(255), "press")
    .part("bolt", 0, 1, b.at(248), 1, b.at(273), 0)
    .push(b.at(268), SHUTS, 30, 150);
  hit(b, 271, "slideRelease");
  return atArmsLength(backToGrip(b, b.at(315), b.at(460)).done(b.at(565)));
}

const SIDE = held(-10, 8, 55, -0.06, 0.02, 0);
const SIDE_LATE = held(-7, 11, 58, -0.062, 0.026, 0);
const PORT = held(-76, 28, 24, -0.082, 0.07, -0.008);
const PORT_NEAR = held(-84, 31, 27, -0.082, 0.075, -0.004);
/** Over the front of the gun, on its left. */
const OVER_THE_TOP: Vec3 = [0.07, 0.05, 0.02];

/** The left side; then a press check: two fingers draw the slide back far enough to see the round. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS);
  b.body(0, NO_POSE).body(b.at(430), held(-4, 6, 32, -0.04, 0.05, -0.02)).body(b.at(1080), held(-3, 7, 34, -0.04, 0.05, -0.02))
    .body(b.at(1580), held(-34, 10, 42, -0.05, 0.08, -0.05)).body(b.at(2400), held(-38, 11, 44, -0.05, 0.08, -0.05)).body(b.at(2950), NO_POSE);
  b.view(0, NO_POSE).view(b.at(430), SIDE).view(b.at(1080), SIDE_LATE)
    .view(b.at(1580), PORT).view(b.at(2150), PORT_NEAR).view(b.at(2400), PORT).view(b.at(2950), NO_POSE)
    .left(b.at(1080), b.at(1520), "check", OVER_THE_TOP)
    .thing("part_round", 0, "hidden").thing("part_round", b.at(1560), "track").thing("part_round", b.at(2420), "hidden")
    .part("bolt", 0, 0, b.at(1600), 0, b.at(1800), 0.8, b.at(2240), 0.8, b.at(2370), 0)
    .push(b.at(2365), held(0, -1.2, 0, 0, -0.002, -0.004), 30, 140)
    .left(b.at(2410), b.at(2780), "grip", OVER_THE_TOP);
  hit(b, 1640, "magOut", { gain: 0.6, rate: 0.8 });
  hit(b, 2365, "slideRelease", { gain: 0.45, rate: 1.1 });
  return atArmsLength(b.done(b.at(2950)));
}

export const wren: GunReload = {
  stations: {
    mag: holdMag(MAG),
    spare: holdMag(SPARE),
    under: underMag(MAG),
    push: underMag(SPARE),
    // The support hold a little higher, with the thumb on the lever.
    stop: { at: [0.027, 0.012, 0.026], palm: ON_THE_LEFT, fingers: OVER_STOP },
    press: { at: [0.026, 0.004, 0.026], palm: ON_THE_LEFT, fingers: ON_STOP },
    // From above at the front of the slide, thumb and two fingers on its sides.
    check: {
      node: "part_bolt", at: [0.014, 0.112, 0.124], palm: { fingers: [-0.15, -0.4, 0.9], palm: [-0.35, -0.9, -0.35] }, fingers: ON_SLIDE,
    },
  },
  empty,
  tactical,
  action,
  inspect,
  inspectMs: INSPECT_MS,
  spareMag: true,
};
