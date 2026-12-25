import * as THREE from "three";
import { smoothstep } from "./ease";
import { throwArms } from "./free-arms";
import { footDepth, type HumanBody } from "./human-body";
import type { FootPose, HumanPose } from "./human-pose";

/**
 * What the trunk and the legs do over low cover, up a ledge, off it and at a wall. It is
 * laid over the finished pose by eased shares, so it comes in and goes out from
 * whatever the body is doing. The caller works the shares out from the real block
 * (scene/runtime/parkour.ts); the left hand on the edge is solved there too.
 * Body frame, metres and radians.
 */
export type ParkourCue = {
  /** 0-1: drawn up over an edge. `onto`: a foot goes on the top (1) or both pass over it (0). */
  tuck: number;
  onto: number;
  /** The head is this much lower than it would be over these feet (metres). */
  drop: number;
  /** The way the body goes, a unit vector. */
  wayX: number;
  wayZ: number;
  /** The edge along that way (behind the body: -), and its top over the feet (metres). */
  ahead: number;
  above: number;
  /** 0-1: running up a wall. `stride`: its steps, one per foot and whole number. */
  climb: number;
  stride: number;
  /** 0-1: this foot is held on a wall, there. */
  wallFoot: number;
  foot: 0 | 1;
  footX: number;
  footY: number;
  footZ: number;
  /** Into the wall the feet are on (yaw), and its distance from the middle of the body. */
  wallYaw: number;
  wallGap: number;
  /** Out of the wall he leans off, a unit vector (shorter while it turns to another wall), and 0-1: leaning. */
  awayX: number;
  awayZ: number;
  away: number;
  /** 0-1: the muzzle is up beside the shoulder, out of the way of the block. */
  gunUp: number;
  /** 0-1: he throws himself off a ledge: the leg on it drives out straight, the other knee and the arms go ahead. */
  thrown: number;
};

export const createParkourCue = (): ParkourCue => ({
  tuck: 0, onto: 0, drop: 0, wayX: 0, wayZ: 1, ahead: 0, above: 0, climb: 0, stride: 0,
  wallFoot: 0, foot: 0, footX: 0, footY: 0, footZ: 0, wallYaw: 0, wallGap: 1, awayX: 0, awayZ: 0, away: 0, gunUp: 0, thrown: 0,
});

const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

/** The gun is heaved along: down and in to him at the push (metres). The barrel stays on the aim. */
export const GUN_HEAVE = { down: 0.045, back: 0.03 };
/** Over an edge the chest goes ahead of the hips and down on the side of the planted hand. */
const TUCK = { hips: 20 * DEG, chest: 44 * DEG, side: 29 * DEG, reach: 14 * DEG };
/** A lower body than this many metres is all of it. */
const FULL_DROP = 0.7;
/** The hips stay this far over the feet, or the knees would fold through the chest. */
const LEAST_HIPS = 0.17;

/**
 * Ankles from the hips along the way, soles over the feet: in the leap at the block,
 * drawn up over its edge, and reaching for the ground behind it.
 */
type LegPlace = { along: number; up: number; pitch: number };
type LegPlaces = { leap: LegPlace; over: LegPlace; past: LegPlace };
const LEAD: LegPlaces = {
  leap: { along: 0.42, up: 0.28, pitch: 14 * DEG },
  over: { along: 0.36, up: 0.17, pitch: 4 * DEG },
  past: { along: 0.56, up: 0.06, pitch: -12 * DEG },
};
const TRAIL: LegPlaces = {
  leap: { along: -0.5, up: 0.06, pitch: 64 * DEG },
  over: { along: -0.14, up: 0.07, pitch: 56 * DEG },
  past: { along: 0.02, up: 0.13, pitch: 44 * DEG },
};
/** The edge is this far ahead when the legs begin to draw up, and when they are (metres, - behind). */
const DRAW_UP = [1.25, 0.45] as const;
const REACH_OUT = [0.05, -0.5] as const;
/** The foot that goes on the top is put this far behind its edge, and lifted no higher than this for it. */
const TOP_STEP = 0.16;
const HIGHEST_STEP = 0.42;
/** Farther ahead than this the top is out of the leg's reach. */
const STEP_REACH = 1.1;
/** A foot lower than the top stays this far in front of the face. */
const TOE = 0.17;
const KNEE_OUT = 16 * DEG;

/** Up a wall: a foot meets it this high over the feet and leaves it this much lower. */
export const WALL_STEP = { top: 0.52, length: 0.46, contact: 0.55 };
/** On the wall the sole is against it, toes up; between the steps the foot comes this far off it. */
const SOLE_PITCH = -62 * DEG;
const SOLE_GAP = 0.1;
const STEP_OUT = 0.13;
const AWAY = { hips: 10 * DEG, chest: 23 * DEG };

/** Off a ledge: the trunk goes with it, and the legs as above. */
const THROWN = { hips: 13 * DEG, chest: 15 * DEG, up: 0.03 };
const THROWN_LEGS: readonly [LegPlace, LegPlace] = [
  { along: 0.36, up: 0.42, pitch: 14 * DEG },
  { along: -0.62, up: -0.04, pitch: 68 * DEG },
];

const GUN_UP = { front: -58 * DEG, yaw: -6 * DEG, down: 0.05, back: 0.03 };

/** Hips and chest; before `body.placeTrunk`. */
function trunk(body: HumanBody, pose: HumanPose, cue: ParkourCue, pistol: number, firstPerson: number): void {
  const { tuck, drop, climb, away, awayX, awayZ, wayX, wayZ, gunUp, thrown } = cue;
  const { hips, chest, gun } = pose;
  body.placeTrunk(pose);
  const stood = body.head.y;
  const low = tuck * smoothstep(drop / FULL_DROP);
  // Under his own eyes the shoulders stay up with the gun, which hangs from the view.
  const fold = lerp(1, 0.6, pistol) * lerp(1, 0.4, firstPerson);
  hips.side += TUCK.hips * low * wayX;
  hips.front += TUCK.hips * low * wayZ;
  chest.side += (TUCK.chest * wayX * fold + TUCK.side) * low;
  chest.front += TUCK.chest * wayZ * low * fold;
  // The left shoulder leads to the edge, and is left behind with the hand.
  chest.yaw += TUCK.reach * low * fold * clamp(-cue.ahead / 0.5, -1, 1);
  const lean = Math.max(away, climb * 0.35);
  if (lean > 0) {
    const x = awayX * lean;
    const z = awayZ * lean;
    hips.side += AWAY.hips * x;
    hips.front += AWAY.hips * z;
    chest.side += AWAY.chest * x * fold;
    chest.front += AWAY.chest * z * fold;
  }
  if (thrown > 0) {
    hips.side += THROWN.hips * thrown * wayX;
    hips.front += THROWN.hips * thrown * wayZ;
    chest.side += THROWN.chest * thrown * wayX * lerp(1, 0.5, pistol);
    chest.front += THROWN.chest * thrown * wayZ * lerp(1, 0.5, pistol);
    pose.hipHeight += THROWN.up * thrown;
    throwArms(pose, thrown, firstPerson);
    gun.pocket[1] -= GUN_HEAVE.down * thrown;
    gun.pocket[2] -= GUN_HEAVE.back * thrown;
  }
  if (gunUp > 0) {
    gun.turn.front = lerp(gun.turn.front, GUN_UP.front, gunUp);
    gun.turn.yaw = lerp(gun.turn.yaw, GUN_UP.yaw, gunUp);
    gun.pocket[1] -= GUN_UP.down * gunUp;
    gun.pocket[2] -= GUN_UP.back * gunUp;
  }
  if (drop > 0) {
    body.placeTrunk(pose);
    pose.hipHeight = Math.max(Math.min(LEAST_HIPS, pose.hipHeight), pose.hipHeight - (body.head.y - stood + drop));
  }
}

const mix = (foot: FootPose, share: number, x: number, y: number, z: number, yaw: number, pitch: number, knee: number) => {
  foot.x = lerp(foot.x, x, share);
  foot.y = lerp(foot.y, y, share);
  foot.z = lerp(foot.z, z, share);
  foot.yaw = lerp(foot.yaw, yaw, share);
  foot.pitch = lerp(foot.pitch, pitch, share);
  foot.toePitch = lerp(foot.toePitch, pitch > 0 ? pitch * 0.75 : pitch, share);
  foot.kneeYaw = lerp(foot.kneeYaw, knee, share);
};

const legPart = ({ leap, over, past }: LegPlaces, part: keyof LegPlace, drawn: number, gone: number) =>
  lerp(lerp(leap[part], over[part], drawn), past[part], gone);

function overEdge(body: HumanBody, i: number, cue: ParkourCue, foot: FootPose): void {
  const leg = body.legs[i];
  const { wayX, wayZ, ahead, above, onto } = cue;
  const lead = i === cue.foot;
  // From the hips, which are behind the middle of the bent body.
  const hips = body.hips.x * wayX + body.hips.z * wayZ;
  const drawn = smoothstep((DRAW_UP[0] - ahead) / (DRAW_UP[0] - DRAW_UP[1]));
  const past = smoothstep((REACH_OUT[0] - ahead) / (REACH_OUT[0] - REACH_OUT[1]));
  const place = lead ? LEAD : TRAIL;
  let along = hips + legPart(place, "along", drawn, past);
  let up = legPart(place, "up", drawn, past);
  let pitch = legPart(place, "pitch", drawn, past);
  if (lead && onto > 0) {
    // On the top as soon as the knee gets it there, and then the body comes up over it.
    const there = onto * smoothstep((HIGHEST_STEP + 0.1 - above) / 0.25) * smoothstep((STEP_REACH - ahead) / 0.5);
    along = lerp(along, clamp(ahead + TOP_STEP, hips - 0.1, hips + STEP_REACH * 0.7), there);
    up = lerp(up, Math.max(0, above), there);
    pitch = lerp(pitch, 0, there);
  }
  // Below the top there is the block, until he is over it.
  const under = smoothstep((above - up) / 0.12) * smoothstep(ahead / 0.15);
  along = Math.min(along, lerp(along, ahead - TOE, under));
  const line = leg.side * 0.085;
  const yaw = Math.atan2(wayX, wayZ);
  // Only the legs of a body that goes ahead turn with it.
  const turn = clamp(yaw, -1, 1);
  mix(foot, cue.tuck, wayX * along + wayZ * line, footDepth(leg, pitch) + up, wayZ * along - wayX * line,
    turn + leg.side * 6 * DEG, pitch, turn + leg.side * KNEE_OUT);
}

function offLedge(body: HumanBody, i: number, cue: ParkourCue, foot: FootPose): void {
  const leg = body.legs[i];
  const { wayX, wayZ, thrown } = cue;
  const { along, up, pitch } = THROWN_LEGS[i === cue.foot ? 0 : 1];
  const yaw = clamp(Math.atan2(wayX, wayZ), -1, 1);
  const line = leg.side * 0.07;
  mix(foot, thrown, body.hips.x + wayX * along + wayZ * line, footDepth(leg, pitch) + up,
    body.hips.z + wayZ * along - wayX * line, yaw + leg.side * 5 * DEG, pitch, yaw + leg.side * 8 * DEG);
}

function onWall(body: HumanBody, i: number, share: number, cue: ParkourCue, foot: FootPose, x: number, y: number, z: number, off: number): void {
  const leg = body.legs[i];
  const sin = Math.sin(cue.wallYaw);
  const cos = Math.cos(cue.wallYaw);
  const gap = SOLE_GAP + off;
  // Beside or behind him the wall is met by the edge of the shoe, not with a leg turned about.
  const yaw = clamp(cue.wallYaw, -70 * DEG, 70 * DEG);
  mix(foot, share, x - sin * gap, y - 0.08, z - cos * gap, yaw, SOLE_PITCH + off * 2, yaw * 0.7 + leg.side * KNEE_OUT);
}

/** Lays the move over `pose`, before it goes on the bones. */
export function applyParkour(body: HumanBody, pose: HumanPose, cue: ParkourCue, pistol: number, firstPerson: number): void {
  body.kneesUp = Math.max(cue.tuck, cue.climb, cue.wallFoot);
  if (cue.tuck + cue.climb + cue.wallFoot + cue.away + cue.gunUp + cue.drop + cue.thrown < 1e-4) return;
  trunk(body, pose, cue, pistol, firstPerson);
  body.placeTrunk(pose);
  for (let i = 0; i < 2; i += 1) {
    const foot = pose.feet[i];
    if (cue.climb > 0) {
      const at = cue.stride + (i === cue.foot ? 0 : 0.5);
      const step = at - Math.floor(at);
      const { top, length, contact } = WALL_STEP;
      const down = step < contact;
      const swing = down ? 0 : (step - contact) / (1 - contact);
      const y = down ? top - length * (step / contact) : top - length * (1 - smoothstep(swing));
      const line = body.legs[i].side * 0.1;
      const x = Math.sin(cue.wallYaw) * cue.wallGap + Math.cos(cue.wallYaw) * line;
      const z = Math.cos(cue.wallYaw) * cue.wallGap - Math.sin(cue.wallYaw) * line;
      onWall(body, i, cue.climb, cue, foot, x, y, z, STEP_OUT * Math.sin(Math.PI * swing));
    }
    if (cue.wallFoot > 0 && i === cue.foot) onWall(body, i, cue.wallFoot, cue, foot, cue.footX, cue.footY, cue.footZ, 0);
    if (cue.tuck > 0) overEdge(body, i, cue, foot);
    if (cue.thrown > 0) offLedge(body, i, cue, foot);
  }
}
