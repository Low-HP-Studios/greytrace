/**
 * What a reload, a look at the gun (inspect) and the bolt stroke after a shot
 * are made of: a plan, pure data over its own time from 0 to 1. A plan says
 *
 *  - how the gun is held, in first person (`view`) and in third person (`body`),
 *    with short pushes on top,
 *  - where each hand is: on its hold, at a station of the gun or at a pouch,
 *  - how the gun's parts stand (bolt, pump, crane, cover) and where loose
 *    things are: the magazine, a second one, a shell, a loader,
 *  - when each sound plays, and when the rounds count.
 *
 * Every gun has its plans in its own file next to this one; families.ts has the
 * plans that guns still share and pieces.ts the building blocks. Nothing here
 * knows three.js: the rules (Weapon.ts) read the same plans.
 *
 * The gun's frame, in metres: +X its left, +Y up, +Z along the barrel, the
 * middle of the grip at the origin.
 */

export const RELOAD_CUES = [
  "magRelease", "magOut", "magPouch", "magIn", "magSlap",
  "chargingBack", "chargingForward",
  "slideRelease",
  "boltUp", "boltBack", "boltForward", "boltDown",
  "shellInsert", "pumpBack", "pumpForward",
  "cylinderOpen", "shellsEject", "speedloaderIn", "cylinderClose",
  "coverOpen", "boxOut", "boxIn", "beltLay", "coverClose",
] as const;
export type ReloadCue = (typeof RELOAD_CUES)[number];

/**
 * What is played. `empty` and `tactical` (rounds left) are whole reloads,
 * `action` is what is left after a reload of an empty gun was stopped with the
 * new rounds in: only the bolt, handle or slide. `stroke` is the right hand on
 * the bolt after a normal shot.
 */
export type PlanKind = "empty" | "tactical" | "action" | "inspect" | "stroke";

/** What a plan is made for. */
export type PlanNeed = {
  /** How long it takes, so that a plan can hold a moment for a number of milliseconds. */
  ms: number;
  /** Rounds it loads. */
  rounds: number;
  /** An earlier reload was stopped after it had opened the bolt: it still stands open. */
  open: boolean;
};

// ── Hands ──

/** The hold of the hand itself: the grip, or the fore grip. */
export const GRIP = "grip";
/** Pouches on the body, for every gun. */
export type BodyStation = "chest" | "belt" | "hip";
/**
 * A place a hand goes to: "grip", a pouch, or a station of the gun by the name
 * its own file gives it ("mag" and "spare" are there on every gun with a magazine).
 */
export type HandStation = string;

export function isPouch(station: HandStation): station is BodyStation {
  return station === "chest" || station === "belt" || station === "hip";
}

export type Vec3 = readonly [number, number, number];

export type HandMove = {
  from: number;
  to: number;
  station: HandStation;
  /** How far the way bends out in its middle, in the gun's frame. Null: out to the gun's left on the way to and from a pouch. */
  bend: Vec3 | null;
};

/** Where a hand is now: `blend` of the way from one station to the next. */
export type HandState = { from: HandStation; to: HandStation; blend: number; bend: Vec3 | null };

// ── The gun ──

/**
 * How the gun is held, away from its normal carry. Radians: `roll` top to the
 * right, `pitch` muzzle up, `yaw` muzzle to the left. Metres, along the view
 * (first person) or the chest (third): `right`, `up`, `back` towards the player.
 */
export type GunPose = { roll: number; pitch: number; yaw: number; right: number; up: number; back: number };
type PoseKey = GunPose & {
  t: number;
  /** How much the player is at it, 0 to 1: the head looks down, the gun stays where the left hand reaches everything. */
  w: number;
};

export const NO_POSE: GunPose = Object.freeze({ roll: 0, pitch: 0, yaw: 0, right: 0, up: 0, back: 0 });
const DEG = Math.PI / 180;

/** A pose in degrees and metres. */
export function held(rollDeg: number, pitchDeg: number, yawDeg: number, right = 0, up = 0, back = 0): GunPose {
  return { roll: rollDeg * DEG, pitch: pitchDeg * DEG, yaw: yawDeg * DEG, right, up, back };
}

/** A push on the gun that has a reason (a magazine seats, a cover closes): in fast, out slowly. */
type Push = { t: number; pose: GunPose; attack: number; decay: number };

// ── Parts and loose things ──

export const PART_TRACKS = ["bolt", "boltLift", "pump", "crane", "cover"] as const;
/** Bolt, slide or handle back; the bolt's handle lifted; pump back; cylinder out; cover open. */
export type PartTrack = (typeof PART_TRACKS)[number];
/** How the parts stand, 0 to 1. */
export type PartPose = Record<PartTrack, number>;
export const PARTS_AT_REST: PartPose = Object.freeze({ bolt: 0, boltLift: 0, pump: 0, crane: 0, cover: 0 });

type ScalarKey = { t: number; v: number };

/** The magazine and its copy (`spareMag` in the gun's file); any other node of the model can be a thing too. */
export const MAG = "part_mag";
export const SPARE = "part_mag_spare";

/**
 * `track`: at `at` and `turn` from its rest in the gun, moving to the next key.
 * `hidden`: not there. `hand`: carried as the hand holds it at `station`, put
 * aside by `aside`. `thrown`: let go, it flies off by itself.
 */
export type ThingMode = "track" | "hidden" | "hand" | "thrown";
export type ThingKey = {
  t: number;
  mode: ThingMode;
  at: Vec3;
  /** Degrees about the gun's own axes. */
  turn: Vec3;
  /** On the way to this key it falls instead of being moved by a hand. */
  fall: boolean;
  hand: "left" | "right";
  station: HandStation;
  aside: Vec3;
  /** Metres a second in the gun's frame, and degrees a second. */
  throwBy: Vec3;
  spin: Vec3;
};
const ORIGIN: Vec3 = [0, 0, 0];

/** A thing as it is now. Belongs to its plan and is written over by every evaluation. */
export type ThingState = {
  readonly node: string;
  mode: ThingMode;
  x: number;
  y: number;
  z: number;
  /** Radians. */
  turnX: number;
  turnY: number;
  turnZ: number;
  key: ThingKey;
  /** Since its key, ms: how long it has been flying. */
  sinceMs: number;
};
type ThingTrack = { node: string; keys: ThingKey[]; state: ThingState };

// ── The plan ──

export type CueKey = {
  t: number;
  cue: ReloadCue;
  /** Loudness and speed against the gun's own sound: 1 is as it is. */
  gain: number;
  rate: number;
};

export type Plan = {
  kind: PlanKind;
  ms: number;
  view: PoseKey[];
  body: PoseKey[];
  pushes: Push[];
  left: HandMove[];
  right: HandMove[];
  parts: Record<PartTrack, ScalarKey[]>;
  things: ThingTrack[];
  cues: CueKey[];
  /** Everything is back at rest from here on. */
  settled: number;
  /** Stations of the gun the left hand goes to: the gun is held where it reaches them all. "grip" if it also keeps its hold. */
  reach: HandStation[];
  /** When the rounds count. More than one: a round each time (the Breach). */
  seats: number[];
  /** Stopped after this, the bolt stands open. Null: the parts go back by themselves. */
  opensAt: number | null;
  /** A click ends it early: from one of `after` (one per seat) it goes on at `to`, where everything stands the same. */
  stop: { after: number[]; to: number } | null;
  /** How the parts stand as it begins: so does a gun that needs this plan before it can fire. */
  start: PartPose;
};

const byTime = (a: { t: number }, b: { t: number }) => a.t - b.t;

/** Third person, of a plan that only says how the gun is held in first person: the same turns, held a little lower. */
const BODY_RIGHT = -0.05;
const BODY_UP = -0.08;
const BODY_BACK = 0.04;

/**
 * Builds a plan. Times are shares of the whole; `share(ms)` turns milliseconds
 * into one. The order of the calls does not matter.
 */
export class PlanBuilder {
  readonly plan: Plan;
  private bodyShare = 1;

  constructor(kind: PlanKind, readonly ms: number) {
    this.plan = {
      kind,
      ms,
      view: [],
      body: [],
      pushes: [],
      left: [],
      right: [],
      parts: { bolt: [], boltLift: [], pump: [], crane: [], cover: [] },
      things: [],
      cues: [],
      settled: 1,
      reach: [],
      seats: [],
      opensAt: null,
      stop: null,
      start: PARTS_AT_REST,
    };
  }

  share(ms: number) {
    return ms / this.ms;
  }

  /** First person: the gun gets to `pose` at `t`. Two keys with the same pose hold it. */
  view(t: number, pose: GunPose, w = pose === NO_POSE ? 0 : 1) {
    this.plan.view.push({ t, ...pose, w });
    return this;
  }

  /** Third person. A plan without any gets them from its `view` keys. */
  body(t: number, pose: GunPose, w = pose === NO_POSE ? 0 : 1) {
    this.plan.body.push({ t, ...pose, w });
    return this;
  }

  /** How much of the `view` turns shows in third person, for a plan without `body` keys. */
  inThirdPerson(share: number) {
    this.bodyShare = share;
    return this;
  }

  /** Pushes the gun by `pose` at `t`: there after `attackMs`, gone again `decayMs` later. */
  push(t: number, pose: GunPose, attackMs = 40, decayMs = 150) {
    this.plan.pushes.push({ t, pose, attack: this.share(attackMs), decay: this.share(decayMs) });
    return this;
  }

  /** The left hand goes to `station` between `from` and `to`, and stays there. */
  left(from: number, to: number, station: HandStation, bend: Vec3 | null = null) {
    this.plan.left.push({ from, to, station, bend });
    return this;
  }

  /** The right hand lets go of the grip; the left one carries the gun until it is back ("grip"). */
  right(from: number, to: number, station: HandStation, bend: Vec3 | null = null) {
    this.plan.right.push({ from, to, station, bend });
    return this;
  }

  cue(t: number, cue: ReloadCue, { gain = 1, rate = 1 }: { gain?: number; rate?: number } = {}) {
    this.plan.cues.push({ t, cue, gain, rate });
    return this;
  }

  /** Time and value pairs of one part: `part("bolt", 0.8, 0, 0.88, 1, 0.9, 0)`. */
  part(track: PartTrack, ...pairs: number[]) {
    for (let i = 0; i + 1 < pairs.length; i += 2) this.plan.parts[track].push({ t: pairs[i], v: pairs[i + 1] });
    return this;
  }

  /** A key of a loose thing: MAG, SPARE or another node of the model. */
  thing(node: string, t: number, mode: ThingMode, more: Partial<Omit<ThingKey, "t" | "mode">> = {}) {
    let track = this.plan.things.find((other) => other.node === node);
    if (!track) {
      const key = thingKey(0, "track", node, {});
      track = { node, keys: [], state: { node, mode: "track", x: 0, y: 0, z: 0, turnX: 0, turnY: 0, turnZ: 0, key, sinceMs: 0 } };
      this.plan.things.push(track);
    }
    track.keys.push(thingKey(t, mode, node, more));
    return this;
  }

  /** The rounds count now: the magazine is in. */
  seated(t: number) {
    this.plan.seats.push(t);
    return this;
  }

  opensAt(t: number) {
    this.plan.opensAt = t;
    return this;
  }

  stop(after: number[], to: number) {
    this.plan.stop = { after, to };
    return this;
  }

  done(settled = 1): Plan {
    const { plan } = this;
    plan.settled = settled;
    if (plan.view.length === 0) this.view(0, NO_POSE);
    // A thing is where it always is until its first key.
    for (const { node, keys } of plan.things) {
      if (!keys.some(({ t }) => t <= 0)) keys.push(thingKey(0, "track", node, {}));
    }
    if (plan.body.length === 0) {
      const share = this.bodyShare;
      for (const { t, w, roll, pitch, yaw } of plan.view) {
        plan.body.push({
          t, w,
          roll: roll * share, pitch: pitch * share, yaw: yaw * share,
          right: BODY_RIGHT * w * share, up: BODY_UP * w * share, back: BODY_BACK * w * share,
        });
      }
    }
    for (const keys of [plan.view, plan.body, plan.cues, ...Object.values(plan.parts), ...plan.things.map(({ keys }) => keys)]) {
      (keys as { t: number }[]).sort(byTime);
    }
    plan.left.sort((a, b) => a.from - b.from);
    plan.right.sort((a, b) => a.from - b.from);
    plan.seats.sort((a, b) => a - b);
    for (const { station } of plan.left) {
      if (station !== GRIP && !isPouch(station) && !plan.reach.includes(station)) plan.reach.push(station);
    }
    // Both hands stay on the gun for a while in the pose: it may not leave the fore grip's reach.
    const hand: HandState = { from: GRIP, to: GRIP, blend: 0, bend: null };
    const onGrip = plan.view.some(({ t, w }) => {
      evalHand(plan.left, t, hand);
      return w === 1 && hand.from === GRIP && hand.to === GRIP;
    });
    if (onGrip) plan.reach.push(GRIP);
    plan.start = partsAt(plan, 0, { ...PARTS_AT_REST });
    return plan;
  }
}

function thingKey(t: number, mode: ThingMode, node: string, more: Partial<ThingKey>): ThingKey {
  return {
    at: ORIGIN,
    turn: ORIGIN,
    fall: false,
    hand: "left",
    station: node === SPARE ? "spare" : "mag",
    aside: ORIGIN,
    throwBy: ORIGIN,
    spin: ORIGIN,
    ...more,
    t,
    mode,
  };
}

// ── Reading a plan ──

export const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
export const smooth = (t: number) => t * t * (3 - 2 * t);
const easeIn = (t: number) => t * t;
const shareOf = (t: number, from: number, to: number) => clamp01((t - from) / Math.max(1e-4, to - from));

export function evalScalar(keys: readonly ScalarKey[], t: number): number {
  if (keys.length === 0) return 0;
  if (t <= keys[0].t) return keys[0].v;
  for (let i = 1; i < keys.length; i += 1) {
    const b = keys[i];
    if (t < b.t) {
      const a = keys[i - 1];
      return a.v + (b.v - a.v) * smooth(shareOf(t, a.t, b.t));
    }
  }
  return keys[keys.length - 1].v;
}

export function partsAt(plan: Plan, t: number, out: PartPose): PartPose {
  for (const track of PART_TRACKS) out[track] = evalScalar(plan.parts[track], t);
  return out;
}

/** Writes the pose at `t` into `out` and returns its weight. */
export function evalPose(keys: readonly PoseKey[], t: number, out: GunPose): number {
  let a = keys[0];
  let b = keys[0];
  let s = 0;
  if (t >= keys[keys.length - 1].t) {
    a = b = keys[keys.length - 1];
  } else {
    for (let i = 1; i < keys.length; i += 1) {
      if (t < keys[i].t) {
        a = keys[i - 1];
        b = keys[i];
        s = smooth(shareOf(t, a.t, b.t));
        break;
      }
    }
  }
  out.roll = a.roll + (b.roll - a.roll) * s;
  out.pitch = a.pitch + (b.pitch - a.pitch) * s;
  out.yaw = a.yaw + (b.yaw - a.yaw) * s;
  out.right = a.right + (b.right - a.right) * s;
  out.up = a.up + (b.up - a.up) * s;
  out.back = a.back + (b.back - a.back) * s;
  return a.w + (b.w - a.w) * s;
}

export function addPose(out: GunPose, pose: GunPose, amount: number) {
  out.roll += pose.roll * amount;
  out.pitch += pose.pitch * amount;
  out.yaw += pose.yaw * amount;
  out.right += pose.right * amount;
  out.up += pose.up * amount;
  out.back += pose.back * amount;
}

/** How much of a push is on the gun, 0 to 1. */
export function pushAt(push: Push, t: number): number {
  const since = t - push.t;
  if (since <= 0 || since >= push.attack + push.decay) return 0;
  return since < push.attack ? smooth(since / push.attack) : 1 - smooth((since - push.attack) / push.decay);
}

export function evalHand(moves: readonly HandMove[], t: number, out: HandState) {
  let current: HandStation = GRIP;
  out.blend = 0;
  out.bend = null;
  for (const move of moves) {
    if (t >= move.to) {
      current = move.station;
      continue;
    }
    if (t > move.from) {
      out.from = current;
      out.to = move.station;
      out.blend = smooth(shareOf(t, move.from, move.to));
      out.bend = move.bend;
      return;
    }
    break;
  }
  out.from = current;
  out.to = current;
}

export function evalThing({ keys, state }: ThingTrack, t: number, ms: number) {
  let index = 0;
  while (index + 1 < keys.length && keys[index + 1].t <= t) index += 1;
  const a = keys[index];
  state.key = a;
  state.mode = a.mode;
  state.sinceMs = Math.max(0, t - a.t) * ms;
  const b = keys[index + 1];
  let s = 0;
  if (t > a.t && a.mode === "track" && b?.mode === "track") {
    s = b.t > a.t ? clamp01((t - a.t) / (b.t - a.t)) : 1;
    s = b.fall ? easeIn(s) : smooth(s);
  }
  const to = s > 0 ? b : a;
  state.x = a.at[0] + (to.at[0] - a.at[0]) * s;
  state.y = a.at[1] + (to.at[1] - a.at[1]) * s;
  state.z = a.at[2] + (to.at[2] - a.at[2]) * s;
  state.turnX = (a.turn[0] + (to.turn[0] - a.turn[0]) * s) * DEG;
  state.turnY = (a.turn[1] + (to.turn[1] - a.turn[1]) * s) * DEG;
  state.turnZ = (a.turn[2] + (to.turn[2] - a.turn[2]) * s) * DEG;
}

// ── What is left after a stopped reload ──

/** By then the gun is in its pose, or earlier if a part has to move before that. */
const ACTION_POSE_AT = 0.25;
const ACTION_HAND_FROM = 0.02;

/**
 * Only the bolt, handle or slide: the end of the `empty` reload from its last
 * seat on, begun from the normal carry.
 */
export function actionOnly(empty: Plan): Plan {
  const from = empty.seats[empty.seats.length - 1] ?? 0;
  const span = 1 - from;
  const at = (t: number) => (t - from) / span;
  const b = new PlanBuilder("action", empty.ms * span);
  const { plan } = b;

  let first = 1;
  const parts = partsAt(empty, from, { ...PARTS_AT_REST });
  for (const track of PART_TRACKS) {
    const keys = empty.parts[track];
    if (keys.length === 0) continue;
    const later = keys.filter(({ t }) => t > from).map(({ t, v }) => ({ t: at(t), v }));
    plan.parts[track] = [{ t: 0, v: parts[track] }, ...later];
    for (let i = 1; i < plan.parts[track].length; i += 1) {
      if (plan.parts[track][i].v !== plan.parts[track][i - 1].v) {
        first = Math.min(first, plan.parts[track][i - 1].t);
        break;
      }
    }
  }
  const posed = Math.min(ACTION_POSE_AT, Math.max(0.05, first));
  for (const name of ["view", "body"] as const) {
    const pose = { ...NO_POSE };
    const w = evalPose(empty[name], from + posed * span, pose);
    plan[name] = [
      { t: 0, ...NO_POSE, w: 0 },
      { t: posed, ...pose, w },
      ...empty[name].filter(({ t }) => at(t) > posed).map((key) => ({ ...key, t: at(key.t) })),
    ];
  }
  plan.pushes = empty.pushes.filter(({ t }) => at(t) >= posed)
    .map((push) => ({ ...push, t: at(push.t), attack: push.attack / span, decay: push.decay / span }));
  for (const side of ["left", "right"] as const) {
    const moves = empty[side].filter(({ to }) => to > from)
      .map((move) => ({ ...move, from: Math.max(0, at(move.from)), to: at(move.to) }));
    // A hand that is on its hold anyway has nothing to go back from.
    while (moves[0]?.station === GRIP) moves.shift();
    if (moves[0]) moves[0].from = Math.min(ACTION_HAND_FROM, moves[0].from);
    plan[side] = moves;
  }
  // The slap on the magazine belongs to the reload that was stopped.
  plan.cues = empty.cues.filter(({ t, cue }) => t > from && cue !== "magSlap").map((cue) => ({ ...cue, t: at(cue.t) }));
  return b.done(clamp01(at(empty.settled)));
}
