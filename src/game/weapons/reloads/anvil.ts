import type { FingerBends } from "./finger-shapes";
import type { GunReload, PalmStyle } from "./gun-reload";
import { backToGrip } from "./pieces";
import { atArmsLength } from "./pistol-pieces";
import { held, NO_POSE, type Plan, PlanBuilder, type PlanNeed, type Vec3 } from "./plan";
import { hit } from "./touch";

/**
 * The Anvil: heavy and deliberate. The cylinder falls out into the left hand,
 * the muzzle goes up, a finger round the rod squeezes the cases out. Empty, a
 * loader brings six at once; with rounds left only the used cases fall, and the
 * hand brings just as many loose rounds. The hand shuts the cylinder firmly: it
 * is never thrown shut.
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
/** From below: the knob between the thumb and the first finger, the others under it. */
const PINCH: FingerBends = {
  Thumb: [30, 10, 0, 14, 12], Index: [2, 32, 34, 18], Middle: [0, 54, 60, 32], Ring: [-2, 62, 66, 34], Pinky: [-4, 68, 64, 34],
};
const FLAT: FingerBends = {
  Thumb: [16, 0, 0, 8, 8], Index: [2, 12, 16, 8], Middle: [0, 14, 18, 8], Ring: [-3, 18, 22, 10], Pinky: [-7, 24, 26, 12],
};
const UNDER_LEFT: PalmStyle = { fingers: [-0.4, 0.35, 0.85], palm: [-0.6, 0.75, -0.1] };
/** A little lower, or the thumb lies on the optic's foot. */
const UNDER_THE_OPTIC: Vec3 = [0.003, -0.01, 0];
const ON_THE_LEFT: PalmStyle = { fingers: [-0.5, 0.6, 0.6], palm: [-1, 0.1, -0.1] };
const FROM_BELOW: PalmStyle = { fingers: [-0.5, 0.5, 0.7], palm: [-0.6, 0.7, -0.1] };
/**
 * A place beside the loader with the cylinder out, given as it is with the
 * cylinder in: a station goes with its node, and that one swings by 80 degrees.
 */
const besideLoader = ([x, y, z]: Vec3): Vec3 => {
  const swing = (80 * Math.PI) / 180;
  return [x * Math.cos(swing) - y * Math.sin(swing), 0.078 + x * Math.sin(swing) + y * Math.cos(swing), 0.035 + z];
};

const OPENS = held(24, 11, 12, 0.046, 0.036, 0.016);
const MUZZLE_UP = held(30, 38, 8, 0.04, 0.052, 0.012);
const LOADS = held(28, 7, 21, 0.05, 0.036, 0.016);
const SHUTS = held(17, 8, 12, 0.05, 0.03, 0.018);
const BODY_OPEN = held(18, 10, 26, -0.05, 0.1, -0.05);
const BODY_UP = held(20, 34, 22, -0.05, 0.12, -0.05);
/** What the gun feels of it. */
const FALLS_OPEN = held(4, 0, 2, -0.004, -0.004, 0);
const SQUEEZED = held(0, 3, 0, 0, 0.004, 0.004);
const LOADED = held(0, -4, 0, 0, -0.008, -0.006);
const SHUT = held(-6, -1, -2, 0.01, 0, 0);

const CASES_FALL: readonly { by: Vec3; spin: Vec3 }[] = [
  { by: [0.12, 0.1, -0.9], spin: [120, 40, 0] }, { by: [-0.08, 0.06, -0.8], spin: [-90, 60, 0] },
  { by: [0.02, -0.12, -1], spin: [150, -30, 0] }, { by: [0.16, -0.1, -0.76], spin: [-60, -80, 0] },
  { by: [0.3, 0.02, -0.86], spin: [80, 90, 0] }, { by: [0.24, 0.12, -0.96], spin: [-130, 20, 0] },
];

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

function empty({ ms }: PlanNeed): Plan {
  const b = new PlanBuilder("empty", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(75), held(-3, -2, 0, 0, -0.006, 0), 0.08).view(b.at(290), OPENS).view(b.at(340), OPENS)
    .view(b.at(560), MUZZLE_UP).view(b.at(760), MUZZLE_UP).view(b.at(1080), LOADS).view(b.at(1400), LOADS)
    .view(b.at(1660), SHUTS).view(b.at(1800), SHUTS).view(b.at(2170), NO_POSE)
    .body(0, NO_POSE).body(b.at(290), BODY_OPEN).body(b.at(340), BODY_OPEN).body(b.at(560), BODY_UP).body(b.at(760), BODY_UP)
    .body(b.at(1090), BODY_OPEN).body(b.at(1800), BODY_OPEN).body(b.at(2170), NO_POSE);
  emptyIt(b, 6, 580);

  // Six at once: behind the cylinder, the tips in, home; the empty loader is dropped.
  b.left(b.at(755), b.at(1000), "belt").cue(b.at(930), "magPouch")
    .thing(LOADER, 0, "hidden").thing(LOADER, b.at(1001), "hand", { at: BEHIND, station: "loader" })
    .left(b.at(1005), b.at(1225), "loader")
    .thing(LOADER, b.at(1225), "track", { at: BEHIND }).thing(LOADER, b.at(1255), "track", { at: TIPS_IN }).thing(LOADER, b.at(1285), "track", { at: TIPS_IN })
    .thing(LOADER, b.at(1330), "track", { fall: true }).thing(LOADER, b.at(1375), "track")
    .thing(LOADER, b.at(1420), "track", { at: [0, 0, -0.03] })
    .thing(LOADER, b.at(1425), "thrown", { throwBy: [0.5, -0.4, -0.5], spin: [200, 0, 120] }).thing(LOADER, b.at(1850), "hidden")
    .thing("part_loader_rounds", 0, "track").thing("part_loader_rounds", b.at(1331), "hidden").thing("part_loader_rounds", b.at(1900), "track")
    .seated(b.at(1330)).push(b.at(1325), LOADED, 38, 210);
  for (const i of CHAMBERS) b.thing(`part_round_${i}`, b.at(1331), "track");
  hit(b, 1328, "speedloaderIn");

  b.left(b.at(1425), b.at(1645), "open", [0.03, 0, 0]);
  shutIt(b, 1690);
  return atArmsLength(backToGrip(b, b.at(1850), b.at(2070)).done(b.at(2170)));
}

function tactical({ ms, rounds }: PlanNeed): Plan {
  const used = Math.min(5, Math.max(1, rounds));
  const b = new PlanBuilder("tactical", ms, WRITTEN_FOR_MS);
  b.view(0, NO_POSE).view(b.at(75), held(-3, -2, 0, 0, -0.006, 0), 0.08).view(b.at(290), OPENS).view(b.at(340), OPENS)
    .view(b.at(560), MUZZLE_UP).view(b.at(720), MUZZLE_UP).view(b.at(1060), LOADS).view(b.at(1420), LOADS)
    .view(b.at(1650), SHUTS).view(b.at(1790), SHUTS).view(b.at(2170), NO_POSE)
    .body(0, NO_POSE).body(b.at(290), BODY_OPEN).body(b.at(340), BODY_OPEN).body(b.at(560), BODY_UP).body(b.at(720), BODY_UP)
    .body(b.at(1060), BODY_OPEN).body(b.at(1790), BODY_OPEN).body(b.at(2170), NO_POSE);
  emptyIt(b, used, 570);
  b.thing(LOADER, 0, "hidden").thing("part_loader_rounds", 0, "track");

  // Loose ones between the finger tips, held as they go in.
  b.left(b.at(745), b.at(990), "belt").cue(b.at(925), "magPouch", { gain: 0.7 })
    .left(b.at(1000), b.at(1230), "loader").left(b.at(1345), b.at(1420), "loader");
  for (let i = 1; i <= used; i += 1) {
    b.thing(`part_round_${i}`, b.at(995), "hand", { at: BEHIND, station: "loader" })
      .thing(`part_round_${i}`, b.at(1230), "track", { at: BEHIND }).thing(`part_round_${i}`, b.at(1280), "track", { at: TIPS_IN })
      .thing(`part_round_${i}`, b.at(1315), "track", { at: TIPS_IN }).thing(`part_round_${i}`, b.at(1365), "track", { fall: true });
  }
  b.seated(b.at(1365)).push(b.at(1360), LOADED, 38, 200);
  hit(b, 1363, "speedloaderIn", { gain: 0.6, rate: 1.25 });

  b.left(b.at(1425), b.at(1640), "open", [0.03, 0, 0]);
  shutIt(b, 1685);
  return atArmsLength(backToGrip(b, b.at(1845), b.at(2070)).done(b.at(2170)));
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
    // Behind the new rounds, wherever they are.
    loader: { node: LOADER, at: besideLoader([0.046, -0.048, -0.056]), palm: FROM_BELOW, fingers: PINCH },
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
