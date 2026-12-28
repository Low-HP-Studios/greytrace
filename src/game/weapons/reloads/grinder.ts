import type { FingerBends } from "./finger-shapes";
import type { GunReload } from "./gun-reload";
import { PALM_TO_GUN } from "./pieces";
import { held, MAG, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";

/**
 * The Grinder: a machine that is served. Shot empty, the right hand pulls its
 * handle once, right at the start. Then the cover goes up, the box comes off,
 * a full one is hung on, its belt laid into the tray, and the flat hand hits the
 * cover shut: the last thing to be heard. With rounds left it is the same
 * without the handle.
 */

/** The times in the plans below are milliseconds of a reload this long. */
const WRITTEN_FOR_MS = 4000;
const ACTION_MS = 1000;
const INSPECT_MS = 4000;
const DROP_M = 0.1;

const HOOKED: FingerBends = {
  Thumb: [30, 20, 0, 24, 20], Index: [2, 28, 40, 22], Middle: [0, 42, 58, 40], Ring: [-2, 56, 72, 42], Pinky: [-4, 66, 76, 40],
};
/** Finger tips under the edge of the cover. */
const LIFTING: FingerBends = {
  Thumb: [36, 8, 0, 10, 14], Index: [3, 26, 40, 24], Middle: [0, 28, 42, 26], Ring: [-2, 34, 44, 26], Pinky: [-6, 44, 48, 26],
};
/** Round the drum from its side, the thumb on top. */
const ROUND_BOX: FingerBends = {
  Thumb: [24, 0, 0, 10, 12], Index: [4, 16, 34, 24], Middle: [0, 20, 38, 26], Ring: [-3, 24, 40, 26], Pinky: [-8, 30, 40, 26],
};
const POINTING: FingerBends = {
  Thumb: [30, 10, 0, 30, 30], Index: [2, 10, 8, 5], Middle: [0, 52, 66, 40], Ring: [-2, 60, 72, 42], Pinky: [-4, 66, 74, 40],
};
/** Finger tips on the belt. */
const ON_BELT: FingerBends = {
  Thumb: [34, 6, 0, 10, 12], Index: [3, 20, 24, 12], Middle: [0, 20, 26, 14], Ring: [-2, 30, 36, 20], Pinky: [-6, 36, 38, 22],
};

const BELT = "part_belt";
/** The last rounds of the belt: laid into the tray, or lifted out of it. */
const END = "part_belt_end";
/** An optic rides on the rear end of the cover: the hand lifts and shuts it further ahead. */
const AHEAD_OF_THE_OPTIC: Vec3 = [0, 0, 0.04];
const LIFTED: Vec3 = [0, 0, -105];
const HANGING: Vec3 = [0, 0, -150];

/** Down and to the left, clear of the gun. */
const OFF = { at: [0.05, -DROP_M, 0], turn: [0, 0, -10] } as const;
const UNHOOKED = { at: [0.012, -0.03, 0] } as const;
const IN_HAND = { station: "box" } as const;

const HANDLE = held(-28, 7, 22, -0.075, 0.02, 0);
/** A hair under 1: the hand on the fore grip then does not pull the gun in. */
const HANDLE_W = 0.98;
/** Low and nearly level: the arm that works the cover stays under the crosshair. */
const COVER = held(20, 2, 8, -0.03, 0, -0.03);
/** Rolled over: the open cover leans out to the right, box, belt and tray look at the player. */
const BOX = held(41, 17, 0, -0.02, 0.08, -0.03);
const BOX_AWAY = held(37, 14, 1, -0.022, 0.07, -0.028);
const FEED = held(35, 13, 1, -0.024, 0.055, -0.03);
const SHUT = held(20, 2, 8, -0.03, -0.04, -0.03);

/** Out to the gun's right on the way between the grip and the handle. */
const ROUND_THE_STOCK: Vec3 = [-0.045, 0.01, -0.02];

/** Out to the gun's left on the way from the cover down under the barrel. */
const ROUND_THE_GUN: Vec3 = [0.06, 0, 0];
/** From the shut cover to the fore grip: off to the left, the palm always to the gun, then under it. */
const fromCoverToGrip = (b: PlanBuilder, from: number, to: number) => b.left(from, to, "grip", ROUND_THE_GUN, "palmToGun");

/** Cover, box, belt, cover: from `from` ms of the plan on to its end. */
function serve(b: PlanBuilder, from: number, belted: boolean): Plan {
  const at = (ms: number) => b.at(from + (ms * (WRITTEN_FOR_MS - 20 - from)) / 3420);
  b.view(at(270), COVER).view(at(430), COVER).view(at(860), BOX).view(at(1040), BOX).view(at(1420), BOX_AWAY).view(at(1800), BOX).view(at(1980), BOX)
    .view(at(2190), FEED).view(at(2360), FEED).view(at(2590), SHUT).view(at(2790), SHUT).view(at(3390), NO_POSE);

  // The cover is thrown open: the hand lets go of it half way up.
  b.left(at(0), at(260), "lift").part("cover", 0, 0, at(290), 0, at(560), 1, at(2430), 1, at(2620), 0.25, at(2680), 0)
    .cue(at(310), "coverOpen").push(at(550), held(0, 1.5, 0, 0, 0.006, 0), 50, 200);

  // The box off, and gone.
  b.left(at(410), at(800), "box");
  if (belted) b.thing(END, at(500), "track").thing(END, at(800), "track", { turn: LIFTED }).thing(END, at(1020), "track", { turn: HANGING });
  else b.thing(BELT, 0, "hidden").thing(END, 0, "track", { turn: HANGING });
  b.thing(MAG, at(850), "track").thing(MAG, at(920), "track", UNHOOKED).thing(MAG, at(1060), "track", OFF).thing(MAG, at(1080), "hand", { ...OFF, ...IN_HAND })
    .cue(at(870), "boxOut").push(at(900), held(-1.5, 0, 0, 0, 0.008, 0), 60, 220)
    .left(at(1070), at(1370), "hip").thing(MAG, at(1375), "hidden").cue(at(1370), "magPouch", { gain: 0.8, rate: 0.85 });

  // A full one, its weight on the gun, and the belt over into the tray.
  b.thing(MAG, at(1430), "hand", { ...OFF, ...IN_HAND }).thing(BELT, at(1430), "track").thing(END, at(1430), "track", { turn: HANGING })
    .left(at(1450), at(1790), "box")
    .thing(MAG, at(1790), "track", OFF).thing(MAG, at(1900), "track", UNHOOKED).thing(MAG, at(1980), "track", { fall: true })
    .cue(at(1965), "boxIn").push(at(1970), held(2.5, -1.5, 0, 0.002, -0.014, 0), 50, 260)
    .left(at(2020), at(2170), "tray")
    .thing(END, at(2180), "track", { turn: HANGING }).thing(END, at(2350), "track")
    .cue(at(2325), "beltLay").seated(at(2340));

  // The gun dips, the cover falls, and the flat hand hits it home.
  b.left(at(2390), at(2610), "slam")
    .cue(at(2682), "coverClose", { gain: 1.1 }).worked(at(2690)).push(at(2685), held(1, -3.5, 0, 0, -0.018, 0.004), 40, 260);
  return fromCoverToGrip(b, at(2790), at(3130)).done(at(3390));
}

/** The handle, back and forward once: done at 530, the right hand back at 760. */
function pullHandle(b: PlanBuilder): PlanBuilder {
  return b.view(0, NO_POSE).view(b.at(330), HANDLE, HANDLE_W).view(b.at(530), HANDLE, HANDLE_W)
    .left(b.at(10), b.at(250), "carry")
    .right(b.at(15), b.at(290), "charge", ROUND_THE_STOCK)
    .part("bolt", 0, 0, b.at(315), 0, b.at(415), 1, b.at(465), 1, b.at(520), 0)
    .cue(b.at(370), "chargingBack").cue(b.at(502), "chargingForward")
    .push(b.at(405), held(0, 1.5, 0, 0, 0.002, 0.01), 40, 120).push(b.at(515), held(0, -1.5, 0, 0, -0.003, -0.01), 40, 160)
    .right(b.at(540), b.at(760), "grip", ROUND_THE_STOCK);
}

/** The left hand carries the gun in the pose for the handle only: in the others the gun need not stay in reach of that hold. */
function carriedByHand(plan: Plan): Plan {
  plan.reach = plan.reach.filter((station) => station !== "carry");
  return plan;
}

function empty({ ms }: PlanNeed): Plan {
  const b = pullHandle(new PlanBuilder("empty", ms, WRITTEN_FOR_MS));
  return carriedByHand(serve(b, 625, false));
}

/** What is left of a reload that was stopped before the cover was shut: the handle alone. */
function action(): Plan {
  const b = pullHandle(new PlanBuilder("action", ACTION_MS, ACTION_MS));
  return carriedByHand(b.left(b.at(600), b.at(830), "grip").view(b.at(980), NO_POSE).done(b.at(980)));
}

function tactical({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  return serve(b.view(0, NO_POSE), 40, true);
}

/** Cover up, a finger along the belt, cover down. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS).inThirdPerson(0.55);
  b.view(0, NO_POSE).view(b.at(480), COVER).view(b.at(800), COVER).view(b.at(1200), FEED).view(b.at(2450), FEED).view(b.at(2850), SHUT).view(b.at(3150), SHUT).view(b.at(3900), NO_POSE)
    .left(b.at(60), b.at(450), "lift").part("cover", 0, 0, b.at(500), 0, b.at(830), 1, b.at(2650), 1, b.at(2910), 0.25, b.at(2980), 0)
    .cue(b.at(530), "coverOpen", { gain: 0.8 })
    .left(b.at(660), b.at(1200), "finger").left(b.at(1350), b.at(2200), "fingerDown").cue(b.at(1450), "beltLay", { gain: 0.4, rate: 0.9 })
    .left(b.at(2430), b.at(2850), "slam").cue(b.at(2990), "coverClose", { gain: 0.95 }).push(b.at(2990), held(1, -3, 0, 0, -0.014, 0.003), 40, 260);
  return fromCoverToGrip(b, b.at(3120), b.at(3600)).done(b.at(3900));
}

export const grinder: GunReload = {
  stations: {
    // Finger tips under the cover's left edge, the palm up: from the fore grip it is one short way.
    lift: { node: "part_cover", at: [0.032, 0.135, 0.05], palm: { fingers: [-0.75, 0.2, 0.6], palm: [-0.2, 0.9, -0.2] }, fingers: LIFTING, withOptic: AHEAD_OF_THE_OPTIC },
    slam: { node: "part_cover", at: [0.006, 0.165, 0.06], palm: { fingers: [-0.75, 0.1, 0.65], palm: [0, -1, 0.1] }, fingers: "flat", withOptic: AHEAD_OF_THE_OPTIC },
    palmToGun: PALM_TO_GUN,
    // Not called "mag": the gun would be held where the arm reaches it at its lowest in every pose.
    box: { node: MAG, at: [0.044, -0.01, 0.112], turns: true, palm: { fingers: [-0.25, -0.35, 0.9], palm: [-0.93, 0.3, -0.15] }, fingers: ROUND_BOX },
    tray: { node: END, at: [0.032, 0.138, 0.092], palm: { fingers: [-0.3, 0.45, 0.85], palm: [-0.95, -0.1, -0.2] }, fingers: ON_BELT },
    // The inspect's finger, from the tray down to the box.
    finger: { at: [0.1, 0.035, 0.09], palm: { fingers: [-0.55, 0.8, 0.2], palm: [-0.8, -0.55, -0.2] }, fingers: POINTING },
    fingerDown: { at: [0.125, 0.0, 0.085], palm: { fingers: [-0.7, 0.68, 0.2], palm: [-0.68, -0.7, -0.2] }, fingers: POINTING },
    // The left hand further back on the handguard, so that it can hold the gun turned away for the handle.
    carry: { at: [0, 0.062, 0.312], palm: { fingers: [-0.6, 0.25, 0.75], palm: [0.1, 0.98, -0.1] }, fingers: "carry" },
    // The handle on the right, from above, in the bent fingers.
    charge: { node: "part_bolt", at: [-0.044, 0.091, 0.144], palm: { fingers: [0.2, 0.3, 0.93], palm: [0.54, -0.83, 0.15] }, fingers: HOOKED },
  },
  empty,
  tactical,
  action,
  inspect,
  inspectMs: INSPECT_MS,
  magDropM: DROP_M,
  magGrabDepth: 0.105,
};
