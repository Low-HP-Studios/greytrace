import type { FingerBends } from "./finger-shapes";
import type { GunReload, PalmStyle } from "./gun-reload";
import { backToGrip } from "./pieces";
import { atArmsLength } from "./pistol-pieces";
import { held, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";
import { hit } from "./touch";

/**
 * The Anvil: heavy and deliberate. The cylinder falls out into the left hand,
 * the muzzle goes up, a finger round the rod squeezes the cases out. Then the
 * muzzle goes down, so that the chambers look at the player, and a loader brings
 * the rounds: all six, or with rounds left just as many as were shot. The hand
 * holds it by its rim, meets the chambers, drives it home, turns it off the
 * rounds and drops it. The wrist rolls the gun over against the palm, and the
 * cylinder snaps in between the two.
 */

const WRITTEN_FOR_MS = 2200;
/** What `empty` has left after the seat: a stopped reload never costs more time. */
const ACTION_MS = 870;
const INSPECT_MS = 3400;
const CHAMBERS = [1, 2, 3, 4, 5, 6] as const;
const LOADER = "part_loader";
const EJECTOR = "part_ejector";
/** The way of the ejector. */
const PUSHED: Vec3 = [0, 0, -0.014];
/** The new rounds behind the open cylinder, in line with it; then with their tips in the chambers. */
const BEHIND: Vec3 = [0, 0, -0.056];
const TIPS_IN: Vec3 = [0, 0, -0.036];

/** Open round the cylinder; then the first finger pulls the rod back and the others hold on. */
const CUP: FingerBends = {
  Thumb: [16, 0, 0, 8, 8], Index: [0, 12, 34, 22], Middle: [0, 24, 40, 26], Ring: [-2, 30, 38, 26], Pinky: [-4, 36, 38, 24],
};
const SQUEEZE: FingerBends = {
  Thumb: [20, 0, 0, 10, 10], Index: [0, 20, 60, 40], Middle: [0, 34, 60, 40], Ring: [-2, 40, 50, 34], Pinky: [-4, 44, 48, 30],
};
/**
 * Round the loader's rim from the left: the thumb under it, the first two fingers over it, the others curled away.
 * Solved on both bodies at once with scripts/blender/grips, like the holds of the guns.
 */
const RIM: FingerBends = {
  Thumb: [72, -20, -10, 16, 0], Index: [4, 41, 31, 17], Middle: [2, 25, 32, 19], Ring: [-1, 58, 64, 37], Pinky: [-4, 58, 55, 33],
};
const FLAT: FingerBends = {
  Thumb: [16, 0, 0, 8, 8], Index: [2, 12, 16, 8], Middle: [0, 14, 18, 8], Ring: [-3, 18, 22, 10], Pinky: [-7, 24, 26, 12],
};
const UNDER_LEFT: PalmStyle = { fingers: [-0.4, 0.35, 0.85], palm: [-0.6, 0.75, -0.1] };
/** A little lower, or the thumb lies on the optic's foot. */
const UNDER_THE_OPTIC: Vec3 = [0.003, -0.01, 0];
const ON_THE_LEFT: PalmStyle = { fingers: [-0.5, 0.6, 0.6], palm: [-1, 0.1, -0.1] };
/**
 * A station goes with its node, and this one rides on the cylinder, which swings out by 80 degrees: what is said
 * for the open cylinder (a way, or a place from the loader's own middle) as it is with the cylinder in.
 */
const swungIn = ([x, y, z]: Vec3): Vec3 => {
  const swing = (80 * Math.PI) / 180;
  return [x * Math.cos(swing) - y * Math.sin(swing), x * Math.sin(swing) + y * Math.cos(swing), z];
};
/** The loader's middle with the cylinder in. */
const LOADER_AT: Vec3 = [0, 0.078, 0.0353];
const fromLoader = (by: Vec3): Vec3 => {
  const [x, y, z] = swungIn(by);
  return [LOADER_AT[0] + x, LOADER_AT[1] + y, LOADER_AT[2] + z];
};
const ROUND_THE_RIM: PalmStyle = { fingers: swungIn([-0.428, 0.84, 0.335]), palm: swungIn([-0.901, -0.427, -0.08]) };

const OPENS = held(24, 11, 12, 0.046, 0.036, 0.016);
const MUZZLE_UP = held(30, 38, 8, 0.04, 0.052, 0.012);
/** The chambers look at the player; then the gun comes a little towards the loader. */
const LOADS = held(6, -9, 23, 0.054, 0.05, 0.014);
const MEETS = held(4, -11, 21, 0.048, 0.054, 0.016);
const SHUTS = held(17, 8, 12, 0.05, 0.03, 0.018);
/** The wrist goes over to the right with the cylinder still out, and rolls back under it. */
const WINDS_UP = held(27, 0, 20, 0.048, 0.044, 0.012);
const ROLLED_IN = held(7, 7, 11, 0.044, 0.026, 0.02);
const BODY_OPEN = held(18, 10, 26, -0.05, 0.1, -0.05);
const BODY_UP = held(20, 34, 22, -0.05, 0.12, -0.05);
const BODY_LOADS = held(18, -8, 28, -0.05, 0.1, -0.05);
/** What the gun feels of it. */
const FALLS_OPEN = held(4, 0, 2, -0.004, -0.004, 0);
const SQUEEZED = held(0, 5, 0, 0, 0.007, 0.006);
/** The tips find the chambers. */
const TOUCHED = held(-1, -1, 0, 0, -0.002, -0.002);
const LOADED = held(0, -4, 0, 0, -0.008, -0.006);
const SHUT = held(-6, -1, -2, 0.01, 0, 0);

const CASES_FALL: readonly { by: Vec3; spin: Vec3 }[] = [
  { by: [0.12, 0.1, -0.9], spin: [120, 40, 0] }, { by: [-0.08, 0.06, -0.8], spin: [-90, 60, 0] },
  { by: [0.02, -0.12, -1], spin: [150, -30, 0] }, { by: [0.16, -0.1, -0.76], spin: [-60, -80, 0] },
  { by: [0.3, 0.02, -0.86], spin: [80, 90, 0] }, { by: [0.24, 0.12, -0.96], spin: [-130, 20, 0] },
];

/** The gun turned over, and its muzzle up until `until` (ms). */
function opened(b: PlanBuilder, until: number) {
  b.view(0, NO_POSE).view(b.at(75), held(-3, -2, 0, 0, -0.006, 0), 0.08).view(b.at(290), OPENS).view(b.at(340), OPENS)
    .view(b.at(560), MUZZLE_UP).view(b.at(until), MUZZLE_UP)
    .body(0, NO_POSE).body(b.at(290), BODY_OPEN).body(b.at(340), BODY_OPEN).body(b.at(560), BODY_UP).body(b.at(until), BODY_UP);
}

/** Cylinder out, muzzle up, the rod. `used`: how many chambers hold an empty case; the first ones. */
function emptyIt(b: PlanBuilder, used: number, push: number) {
  b.left(b.at(70), b.at(330), "cup", [0.03, -0.03, 0])
    .part("crane", 0, 0, b.at(190), 0, b.at(310), 1)
    .push(b.at(305), FALLS_OPEN, 34, 200);
  hit(b, 305, "cylinderOpen");
  const pushed = push + 65;
  b.left(b.at(push - 90), b.at(push - 25), "squeeze").left(b.at(push), b.at(pushed), "squeezed")
    .thing(EJECTOR, 0, "track").thing(EJECTOR, b.at(push), "track").thing(EJECTOR, b.at(pushed), "track", { at: PUSHED, fall: true })
    .thing(EJECTOR, b.at(pushed + 110), "track", { at: PUSHED }).thing(EJECTOR, b.at(pushed + 170), "track")
    .push(b.at(pushed - 5), SQUEEZED, 34, 170);
  hit(b, pushed, "shellsEject", used < 4 ? { gain: 0.75, rate: 1.06 } : {});
  for (const i of CHAMBERS) {
    const isUsed = i <= used;
    const falls = CASES_FALL[i - 1];
    b.thing(`part_case_${i}`, 0, isUsed ? "track" : "hidden").thing(`part_round_${i}`, 0, isUsed ? "hidden" : "track");
    const node = isUsed ? `part_case_${i}` : `part_round_${i}`;
    b.thing(node, b.at(push), "track").thing(node, b.at(pushed), "track", { at: PUSHED, fall: true });
    if (isUsed) b.thing(node, b.at(pushed + 5), "thrown", { throwBy: falls.by, spin: falls.spin }).thing(node, b.at(pushed + 430), "hidden");
    // One that was not fired falls back in behind the ejector.
    else b.thing(node, b.at(pushed + 110), "track", { at: PUSHED }).thing(node, b.at(pushed + 170), "track");
  }
}

/** By hand and firmly, from the first touch to the click. */
function shutIt(b: PlanBuilder, from: number) {
  b.left(b.at(from), b.at(from + 90), "shut")
    .part("crane", b.at(from + 5), 1, b.at(from + 90), 0)
    .push(b.at(from + 86), SHUT, 36, 190);
  hit(b, from + 90, "cylinderClose");
}

/** How far the loader is turned to let the rounds go, degrees. */
const TURNED: Vec3 = [0, 0, -20];

/**
 * From the empty cylinder to the shut one, with `used` rounds in the loader, home at `seat` (ms). The hand comes from
 * the left, so that the chambers can be seen all the way.
 */
function loadIt(b: PlanBuilder, used: number, seat: number) {
  const at = (ms: number) => b.at(seat + ms);
  b.left(b.at(755), at(-405), "belt").cue(at(-440), "magPouch", used < 6 ? { gain: 0.8 } : {})
    .left(at(-390), at(-125), "loader", [0.075, -0.015, -0.03]);
  const bring = (node: string) => {
    b.thing(node, at(-404), "hand", { at: BEHIND, station: "loader" })
      .thing(node, at(-125), "track", { at: BEHIND }).thing(node, at(-84), "track", { at: TIPS_IN }).thing(node, at(-60), "track", { at: TIPS_IN })
      .thing(node, at(0), "track", { fall: true });
  };
  b.thing(LOADER, 0, "hidden");
  bring(LOADER);
  b.thing(LOADER, at(20), "track").thing(LOADER, at(68), "track", { turn: TURNED })
    .thing(LOADER, at(112), "track", { at: [0.004, -0.004, -0.032], turn: TURNED })
    .thing(LOADER, at(114), "thrown", { throwBy: [0.25, -0.7, -0.75], spin: [160, 0, -120] }).thing(LOADER, at(500), "hidden")
    .push(at(-86), TOUCHED, 26, 90).push(at(-6), LOADED, 34, 210).seated(at(0));
  if (used === CHAMBERS.length) {
    b.thing("part_loader_rounds", 0, "track").thing("part_loader_rounds", at(1), "hidden").thing("part_loader_rounds", at(520), "track");
    for (const i of CHAMBERS) b.thing(`part_round_${i}`, at(1), "track");
  } else {
    b.thing("part_loader_rounds", 0, "hidden").thing("part_loader_rounds", at(520), "track");
    for (let i = 1; i <= used; i += 1) bring(`part_round_${i}`);
  }
  hit(b, seat - 2, "speedloaderIn", used < 4 ? { gain: 0.8, rate: 1.08 } : {});

  // The palm comes round the outside of the cylinder and does not stop there.
  b.left(at(118), at(290), "open", [0.045, 0.01, -0.01]);
  shutIt(b, seat + 300);
  b.view(at(-255), LOADS).view(at(-100), MEETS).view(at(30), LOADS).view(at(105), LOADS).view(at(275), WINDS_UP).view(at(400), ROLLED_IN).view(at(455), ROLLED_IN)
    .view(b.at(2170), NO_POSE)
    .body(at(-255), BODY_LOADS).body(at(105), BODY_LOADS).body(at(290), BODY_OPEN).body(at(455), BODY_OPEN).body(b.at(2170), NO_POSE);
  return atArmsLength(backToGrip(b, at(465), b.at(2065)).done(b.at(2170)));
}

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  opened(b, 760);
  emptyIt(b, 6, 580);
  return loadIt(b, 6, 1330);
}

function tactical({ ms, rounds }: PlanNeed): Plan {
  const used = Math.min(5, Math.max(1, rounds));
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  opened(b, 730);
  emptyIt(b, used, 570);
  return loadIt(b, used, 1365);
}

/** Stopped with the new rounds in: the cylinder is still out, the hand shuts it. */
function action({ ms: whole }: PlanNeed): Plan {
  const b = new PlanBuilder("action", whole * (ACTION_MS / WRITTEN_FOR_MS), ACTION_MS);
  b.view(0, NO_POSE).view(b.at(290), SHUTS).view(b.at(440), SHUTS).view(b.at(840), NO_POSE)
    .body(0, NO_POSE).body(b.at(290), BODY_OPEN).body(b.at(440), BODY_OPEN).body(b.at(840), NO_POSE)
    .left(b.at(30), b.at(290), "open", [0.04, -0.02, 0]).part("crane", 0, 1);
  shutIt(b, 340);
  return atArmsLength(backToGrip(b, b.at(500), b.at(730)).done(b.at(840)));
}

/** The cylinder out, turned slowly under the fingers, and shut again by hand; then the side of the heavy barrel. */
function inspect({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("inspect", ms, INSPECT_MS);
  const LOOKS = held(30, 20, 20, 0.04, 0.045, 0.004);
  const BARREL = held(-16, 7, 40, -0.07, 0.002, 0.004);
  b.view(0, NO_POSE).view(b.at(400), LOOKS).view(b.at(1500), held(32, 22, 21, 0.04, 0.047, 0.004)).view(b.at(1880), SHUTS).view(b.at(2010), SHUTS)
    .view(b.at(2215), held(0, 5, 24, 0, -0.018, 0.01)).view(b.at(2420), BARREL).view(b.at(2850), held(-18, 8, 43, -0.072, 0.006, 0.004)).view(b.at(3340), NO_POSE)
    .body(0, NO_POSE).body(b.at(400), held(16, 12, 24, -0.05, 0.1, -0.05)).body(b.at(1500), held(16, 12, 24, -0.05, 0.1, -0.05))
    .body(b.at(1950), held(10, 8, 18, -0.04, 0.07, -0.03)).body(b.at(2850), held(-10, 6, 28, -0.04, 0.05, -0.02)).body(b.at(3340), NO_POSE)
    .left(b.at(70), b.at(420), "cup", [0.03, -0.03, 0])
    .part("crane", 0, 0, b.at(260), 0, b.at(400), 1)
    .push(b.at(395), FALLS_OPEN, 34, 200)
    // Three chambers on; shut, nobody can tell it from where it began.
    .left(b.at(560), b.at(760), "turns").left(b.at(1350), b.at(1560), "open")
    .part("spin", 0, 0, b.at(620), 0, b.at(1420), 3, b.at(2000), 3, b.at(2001), 0);
  hit(b, 395, "cylinderOpen");
  for (const [at, gain] of [[790, 0.3], [960, 0.34], [1130, 0.3], [1330, 0.24]]) hit(b, at, "speedloaderIn", { gain, rate: 1.7 });
  shutIt(b, 1890);
  return atArmsLength(backToGrip(b, b.at(2040), b.at(2330)).done(b.at(3340)));
}

export const anvil: GunReload = {
  stations: {
    cup: { at: [0.047, 0.048, 0.045], palm: UNDER_LEFT, fingers: CUP },
    squeeze: { at: [0.044, 0.05, 0.046], palm: UNDER_LEFT, fingers: SQUEEZE },
    squeezed: { at: [0.044, 0.05, 0.034], palm: UNDER_LEFT, fingers: SQUEEZE },
    turns: { at: [0.045, 0.052, 0.04], palm: UNDER_LEFT, fingers: FLAT },
    // Round the loader's rim, wherever it is; the hand turns with it.
    loader: { node: LOADER, at: fromLoader([0.0559, 0.0014, 0.0043]), palm: ROUND_THE_RIM, fingers: RIM, turns: true },
    // The flat hand on the outer side of the open cylinder, and where that is when it is shut.
    open: { at: [0.05, 0.064, 0.056], palm: ON_THE_LEFT, fingers: FLAT, withOptic: UNDER_THE_OPTIC },
    shut: { at: [0.026, 0.072, 0.056], palm: ON_THE_LEFT, fingers: FLAT, withOptic: UNDER_THE_OPTIC },
  },
  empty,
  tactical,
  action,
  inspect,
  inspectMs: INSPECT_MS,
};
