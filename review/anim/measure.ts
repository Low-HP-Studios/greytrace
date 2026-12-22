import * as THREE from "three";
import type { ContactMark, ContactMarks } from "./stage";
import type { LabState } from "./states";
import { type MotionTrack, type Side, SIDES, SOLE_POINTS } from "./track";

/**
 * Numbers for a written-down motion. They point at problems; they do not say a
 * motion looks good. Lengths in cm, angles in degrees.
 *
 * How a foot is judged. The sole's heel, ball and toe are followed. The foot is
 * low while its lowest point is within CONTACT_HEIGHT of the ground. A low foot
 * is planted while it travels back under the body at PLANT_SHARE of the ground
 * speed or more; a slower one is still being carried along, just before landing
 * or after lift-off, and skims. The slide is the distance the lowest point moves
 * over the ground while planted, added up for the step; the skim is the same
 * for the rest. A foot that rolls from heel to toe therefore slides 0, however
 * much its ankle moves, and a foot that never plants shows as skim.
 *
 * The first-person body hangs under the camera, so its feet may never reach the
 * ground: they are judged from the lowest height they do reach (`floatCm`).
 *
 * A kink is a value that changes its speed from one 120 Hz sample to the next:
 * how far the sample is off the straight line through its neighbours. A foot
 * pushed up by a rule, not by a leg, shows as a kink in the ankle's height, and
 * so does a knee that turns back for one sample.
 *
 * An eye step is how far the view goes up or down in one 60 Hz frame. Sliding in,
 * the fastest that is meant, takes 6 cm.
 *
 * A foot jump is the same for the whole ankle, in all three directions and over
 * the ground, from one 60 Hz frame to the next: what the eye sees as a foot
 * thrown aside. Running, a foot starts and stops hard enough for about 10 cm.
 */
const CONTACT_HEIGHT = 0.02;
const PLANT_SHARE = 0.5;
/** Shorter touches are a foot brushing past, not a step. */
const MIN_CONTACT_S = 0.03;
/** The knee counts as nearly straight below this bend: IK legs snap there. */
const STRAIGHT_KNEE = 20;
/** Two frames of 60 Hz: speed changes are read over this long, whatever the sample rate. */
const JUMP_SPAN_S = 1 / 60;
/** A foot that changes its way by more than this in one frame is thrown (metres). */
const THROWN = 0.15;

export type Contact = {
  side: Side;
  /** Seconds into the cycle, and seconds planted. */
  start: number;
  seconds: number;
  slideCm: number;
  /** Slide along the travel (+: the foot is dragged with the body) and across it. */
  alongCm: number;
  acrossCm: number;
  peakSlipMps: number;
  /** Moved over the ground while low but not planted. */
  skimCm: number;
  /** Deepest the sole goes below the ground (as a positive number). */
  sinkCm: number;
};

export type JointJump = { joint: string; at: number; value: number };

export type MotionReport = {
  state: string;
  cycleSeconds: number;
  speedMps: number;
  feet: {
    contacts: Contact[];
    /** Slide per step: mean and worst. */
    slideCm: number;
    worstSlideCm: number;
    /** Across the travel, mean size. */
    acrossCm: number;
    peakSlipMps: number;
    skimCm: number;
    sinkCm: number;
    /** How far above the ground the feet stay at their lowest. */
    floatCm: number;
    contactMs: number;
    /** Share of the cycle with no foot planted, percent. */
    flightPercent: number;
    stepsPerMinute: number;
  };
  knees: Record<Side, {
    minBend: number;
    maxBend: number;
    peakDegPerS: number;
    /** Largest change of the bending speed between two 60 Hz frames, nearly straight. */
    snapDegPerS: number;
    snapAt: number;
    /** Bend when the foot starts to carry; null standing. */
    landBend: number | null;
  }>;
  /** Largest one-sample kinks, both legs, at any bend. */
  kinks: { ankleCm: number; ankleAt: number; kneeDeg: number; kneeAt: number };
  /** The worst foot jump and when, and how often a foot is thrown. */
  footJump: { cm: number; at: number; thrown: number };
  /**
   * The view: how low the eye and the hips get over the player's feet, the eye's largest way up or
   * down in one 60 Hz frame, and the held gun's largest way
   * and turn in the aim frame; with when.
   */
  view: {
    eyeLowCm: number;
    hipsLowCm: number;
    eyeStepCm: number;
    eyeStepAt: number;
    gunStepCm: number;
    gunStepAt: number;
    barrelStepDeg: number;
    barrelStepAt: number;
  };
  /** Largest turn between the hips and the upper chest, and the mean height of the head joint and the eye. */
  trunk: { twistDeg: number; headCm: number; eyeCm: number };
  /** Barrel against the aim: mean (+ left, + up) and how far it wanders. */
  gun: { yawDeg: number; pitchDeg: number; yawRangeDeg: number; pitchRangeDeg: number };
  hips: {
    heightCm: number;
    bounceCm: number;
    swayCm: number;
    surgeCm: number;
    /** Highest points per cycle: 2 in a walk or run. */
    peaks: number;
    yawDeg: number;
    pitchDeg: number;
    rollDeg: number;
    chestYawDeg: number;
    /** Chest turning against the hips: -1 fully opposite, 1 together. */
    counterTurn: number | null;
  };
  /** Changes of turning speed between two 60 Hz frames, worst joints first (deg/s). */
  jumps: JointJump[];
  /** 95th percentile of the same, over all joints and frames. */
  typicalJump: number;
  seam: {
    /** Repeating states: how far the pose after one cycle is from the first one. */
    gapDeg: number;
    gapCm: number;
    /** Largest speed change at the seam, and the same joint's largest elsewhere: about equal in a clean loop. */
    jumpDegPerS: number;
    joint: string;
    elsewhereDegPerS: number;
  } | null;
  symmetry: Symmetry | null;
  peek: PeekReport | null;
};

export type Symmetry = {
  /** The other side: this state half a cycle later, or the mirrored state. */
  against: string;
  footCm: number;
  kneeCm: number;
  worstCm: number;
  /** Where the best match was found, as a share of the cycle (0.5 is even timing). */
  shift: number;
};

export type PeekReport = {
  /** Sideways travel at full peek. */
  headCm: number;
  eyeCm: number;
  chestCm: number;
  hipsCm: number;
  /** The larger of the two feet, any direction. */
  footCm: number;
  headRollDeg: number;
  chestRollDeg: number;
  /** Sideways bend taken by each joint: one large number is a fold. */
  bendDeg: Record<string, number>;
  /** Time from the key to 90 percent of the head travel. */
  reachMs: number;
};

const DEG = 180 / Math.PI;
const cm = (metres: number) => metres * 100;

function vec(data: Float32Array, i: number, out: THREE.Vector3): THREE.Vector3 {
  return out.fromArray(data, i * 3);
}

function range(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

function mean(values: number[]): number {
  return values.length === 0 ? 0 : values.reduce((sum, value) => sum + value, 0) / values.length;
}

function solePoint(track: MotionTrack, side: Side, i: number, k: number, out: THREE.Vector3): THREE.Vector3 {
  return out.fromArray(track.soles[side], i * 9 + k * 3);
}

/** Height the feet stand on: the ground, or their own lowest if they never reach it. */
function groundLevel(track: MotionTrack): number {
  let level = Infinity;
  for (let i = 0; i < track.frames; i += 1) {
    for (const side of SIDES) level = Math.min(level, lowest(track, side, i).height);
  }
  return Math.max(0, level);
}

/** Index and height over the ground of the lowest sole point of a sample. */
function lowest(track: MotionTrack, side: Side, i: number): { point: number; height: number } {
  let point = 0;
  let height = Infinity;
  for (let k = 0; k < SOLE_POINTS.length; k += 1) {
    const y = track.soles[side][i * 9 + k * 3 + 1];
    if (y < height) {
      height = y;
      point = k;
    }
  }
  return { point, height: height - track.ground[i] };
}

const UP = new THREE.Vector3(0, 1, 0);
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

/** Ground speed of the touching point from sample i to i + 1, m/s (x, z over the ground). */
function slipVelocity(track: MotionTrack, side: Side, i: number, out: THREE.Vector3): THREE.Vector3 {
  const { point } = lowest(track, side, i);
  solePoint(track, side, i, point, _a);
  solePoint(track, side, i + 1, point, out).sub(_a).divideScalar(track.dt);
  out.y = 0;
  return out.add(velocityAt(track, i, _v));
}

/** Ground velocity from sample i to i + 1. */
function velocityAt(track: MotionTrack, i: number, out: THREE.Vector3): THREE.Vector3 {
  return vec(track.travelled, i + 1, out).sub(vec(track.travelled, i, _w)).divideScalar(track.dt);
}

/** Whether a low foot goes back under the body, rather than along with it. */
function isPlanted(track: MotionTrack, side: Side, i: number): boolean {
  const speed = velocityAt(track, i, _v).length();
  // Too slow to tell a planted foot from a carried one.
  if (speed < 0.3) return true;
  const along = slipVelocity(track, side, i, _c).dot(velocityAt(track, i, _v));
  return along / speed < speed * (1 - PLANT_SHARE);
}

/** Runs of samples with the foot low, planted for a while in each. In a loop a run may go on over the seam. */
function contactRuns(track: MotionTrack, side: Side): number[][] {
  const { frames, loops } = track;
  const height = groundLevel(track) + CONTACT_HEIGHT;
  const down: boolean[] = [];
  for (let i = 0; i < frames; i += 1) down.push(lowest(track, side, i).height < height);
  if (down.every(Boolean)) return [down.map((_, i) => i)];
  const runs: number[][] = [];
  // Start in the air, so no run is cut in two.
  const first = loops ? down.indexOf(false) : 0;
  let run: number[] = [];
  for (let n = 0; n <= frames; n += 1) {
    const i = (first + n) % frames;
    if (n < frames && down[i]) {
      run.push(i);
    } else if (run.length > 0) {
      if (run.length * track.dt >= MIN_CONTACT_S) runs.push(run);
      run = [];
    }
  }
  return runs;
}

function measureContacts(track: MotionTrack): Contact[] {
  const slip = new THREE.Vector3();
  // Zero when standing.
  const direction = track.velocity.clone().normalize();
  const contacts: Contact[] = [];
  for (const side of SIDES) {
    for (const run of contactRuns(track, side)) {
      const contact: Contact = {
        side, start: run[0] * track.dt, seconds: 0, slideCm: 0, alongCm: 0, acrossCm: 0, peakSlipMps: 0, skimCm: 0,
        sinkCm: 0,
      };
      for (const i of run) {
        slipVelocity(track, side, i, slip);
        const moved = cm(slip.length() * track.dt);
        contact.sinkCm = Math.max(contact.sinkCm, -cm(lowest(track, side, i).height));
        if (!isPlanted(track, side, i)) {
          contact.skimCm += moved;
          continue;
        }
        contact.seconds += track.dt;
        contact.slideCm += moved;
        contact.alongCm += cm(slip.dot(direction) * track.dt);
        contact.acrossCm += cm((slip.x * -direction.z + slip.z * direction.x) * track.dt);
        contact.peakSlipMps = Math.max(contact.peakSlipMps, slip.length());
      }
      contacts.push(contact);
    }
  }
  return contacts;
}

/** The same contacts as dots on the ground, for the stage. */
export function contactMarks(track: MotionTrack): ContactMarks {
  const marks: ContactMark[] = [];
  const slip = new THREE.Vector3();
  if (track.velocity.lengthSq() > 0) {
    for (const side of SIDES) {
      for (const i of contactRuns(track, side).flat()) {
        if (!isPlanted(track, side, i)) continue;
        solePoint(track, side, i, lowest(track, side, i).point, _b);
        vec(track.travelled, i, _a).sub(vec(track.travelled, 0, _w));
        marks.push({
          time: i * track.dt, x: _b.x + _a.x, y: track.ground[i], z: _b.z + _a.z, side,
          slip: slipVelocity(track, side, i, slip).length(),
        });
      }
    }
  }
  return { period: track.frames * track.dt, loops: track.loops, marks };
}

function kneeBends(track: MotionTrack, side: Side): number[] {
  const { positions } = track;
  const bends: number[] = [];
  const count = positions.Hips.length / 3;
  for (let i = 0; i < count; i += 1) {
    vec(positions[`${side}Leg`], i, _b);
    const thigh = vec(positions[`${side}UpLeg`], i, _a).sub(_b).negate();
    const shin = vec(positions[`${side}Foot`], i, _c).sub(_b);
    bends.push(thigh.angleTo(shin) * DEG);
  }
  return bends;
}

/** Samples in one 60 Hz frame. */
const jumpStride = (track: MotionTrack) => Math.max(1, Math.round(JUMP_SPAN_S / track.dt));

function sampleIndex(track: MotionTrack, i: number): number {
  return track.loops
    ? THREE.MathUtils.euclideanModulo(i, track.frames)
    : THREE.MathUtils.clamp(i, 0, track.frames - 1);
}

/** How far a sample is off the middle of its neighbours, times two: its change of speed over one sample. */
function worstKink(track: MotionTrack, values: ArrayLike<number>): { value: number; at: number } {
  let worst = { value: 0, at: 0 };
  // The ends of a scene have no neighbour on one side.
  const end = track.loops ? track.frames : track.frames - 1;
  for (let i = track.loops ? 0 : 1; i < end; i += 1) {
    const value = Math.abs(values[sampleIndex(track, i - 1)] - 2 * values[i] + values[sampleIndex(track, i + 1)]);
    if (value > worst.value) worst = { value, at: i * track.dt };
  }
  return worst;
}

function measureKinks(track: MotionTrack): MotionReport["kinks"] {
  const larger = (a: { value: number; at: number }, b: { value: number; at: number }) => (b.value > a.value ? b : a);
  const [ankle, knee] = [
    (side: Side) => Array.from({ length: track.frames }, (_, i) => track.positions[`${side}Foot`][i * 3 + 1] - track.travelled[i * 3 + 1]),
    (side: Side) => kneeBends(track, side),
  ].map((of) => larger(worstKink(track, of("Left")), worstKink(track, of("Right"))));
  return { ankleCm: cm(ankle.value), ankleAt: ankle.at, kneeDeg: knee.value, kneeAt: knee.at };
}

/**
 * Change of an ankle's way over the ground from one 60 Hz frame to the next. Its
 * height counts from the player's own: a jump lifts the whole body at once.
 */
function footJumpAt(track: MotionTrack, side: Side, i: number): number {
  const stride = jumpStride(track);
  const ankle = track.positions[`${side}Foot`];
  const period = track.frames * track.dt;
  const at = (j: number, out: THREE.Vector3) => {
    const k = sampleIndex(track, j);
    // Over the seam of a loop the ground runs on.
    vec(ankle, k, out);
    out.x += track.travelled[k * 3] - track.travelled[0];
    out.y -= track.travelled[k * 3 + 1];
    out.z += track.travelled[k * 3 + 2] - track.travelled[2];
    return out.addScaledVector(track.velocity, track.loops ? Math.floor(j / track.frames) * period : 0);
  };
  return at(i - stride, _a).add(at(i + stride, _b)).addScaledVector(at(i, _c), -2).length();
}

function measureFootJumps(track: MotionTrack): MotionReport["footJump"] {
  const worst = { cm: 0, at: 0, thrown: 0 };
  const margin = track.loops ? 0 : jumpStride(track);
  for (const side of SIDES) {
    let thrown = false;
    for (let i = margin; i < track.frames - margin; i += 1) {
      const jump = footJumpAt(track, side, i);
      if (cm(jump) > worst.cm) Object.assign(worst, { cm: cm(jump), at: i * track.dt });
      // One throw lasts a few samples.
      if (jump > THROWN && !thrown) worst.thrown += 1;
      thrown = jump > THROWN;
    }
  }
  return worst;
}

function measureTrunk(track: MotionTrack, rest: RestRotations): MotionReport["trunk"] {
  const hipsInverse = rest.Hips.clone().invert();
  const chestInverse = rest.Spine2.clone().invert();
  let twist = 0;
  let head = 0;
  let eye = 0;
  for (let i = 0; i < track.frames; i += 1) {
    const hips = boneAngles(track, "Hips", hipsInverse, i).yaw;
    const chest = boneAngles(track, "Spine2", chestInverse, i).yaw;
    const turned = Math.abs(chest - hips);
    twist = Math.max(twist, Math.min(turned, 360 - turned));
    head += (track.positions.Head[i * 3 + 1] - track.travelled[i * 3 + 1]) / track.frames;
    eye += (track.eye[i * 3 + 1] - track.travelled[i * 3 + 1]) / track.frames;
  }
  return { twistDeg: twist, headCm: cm(head), eyeCm: cm(eye) };
}

function measureView(track: MotionTrack): MotionReport["view"] {
  const stride = jumpStride(track);
  const view = { eyeLowCm: Infinity, hipsLowCm: Infinity, eyeStepCm: 0, eyeStepAt: 0, gunStepCm: 0, gunStepAt: 0, barrelStepDeg: 0, barrelStepAt: 0 };
  const over = (data: Float32Array, i: number) => cm(data[i * 3 + 1] - track.travelled[i * 3 + 1]);
  for (let i = 0; i < track.frames; i += 1) {
    const eye = over(track.eye, i);
    view.eyeLowCm = Math.min(view.eyeLowCm, eye);
    view.hipsLowCm = Math.min(view.hipsLowCm, over(track.positions.Hips, i));
    const next = sampleIndex(track, i + stride);
    const eyeStep = Math.abs(over(track.eye, next) - eye);
    if (eyeStep > view.eyeStepCm) Object.assign(view, { eyeStepCm: eyeStep, eyeStepAt: i * track.dt });
    const gunStep = cm(vec(track.gun, next, _a).distanceTo(vec(track.gun, i, _b)));
    if (gunStep > view.gunStepCm) Object.assign(view, { gunStepCm: gunStep, gunStepAt: i * track.dt });
    const barrel = vec(track.barrel, next, _a).applyAxisAngle(UP, -track.aimYaw[next])
      .angleTo(vec(track.barrel, i, _b).applyAxisAngle(UP, -track.aimYaw[i])) * DEG;
    if (barrel > view.barrelStepDeg) Object.assign(view, { barrelStepDeg: barrel, barrelStepAt: i * track.dt });
  }
  return view;
}

function measureGun(track: MotionTrack): MotionReport["gun"] {
  const yaw: number[] = [];
  const pitch: number[] = [];
  for (let i = 0; i < track.frames; i += 1) {
    vec(track.barrel, i, _a);
    _a.applyAxisAngle(UP, -track.aimYaw[i]);
    yaw.push(Math.atan2(-_a.x, -_a.z) * DEG);
    pitch.push(Math.asin(THREE.MathUtils.clamp(_a.y, -1, 1)) * DEG);
  }
  return { yawDeg: mean(yaw), pitchDeg: mean(pitch), yawRangeDeg: range(yaw), pitchRangeDeg: range(pitch) };
}

function measureKnee(track: MotionTrack, side: Side, contacts: Contact[]) {
  const bends = kneeBends(track, side);
  const stride = jumpStride(track);
  const span = stride * track.dt;
  const cycle = bends.slice(0, track.frames);
  let peak = 0;
  let snap = 0;
  let snapAt = 0;
  for (let i = 0; i < track.frames; i += 1) {
    const before = bends[sampleIndex(track, i - stride)];
    const after = bends[sampleIndex(track, i + stride)];
    const speedIn = (bends[i] - before) / span;
    const speedOut = (after - bends[i]) / span;
    peak = Math.max(peak, Math.abs(speedOut));
    if (bends[i] < STRAIGHT_KNEE && Math.abs(speedOut - speedIn) > snap) {
      snap = Math.abs(speedOut - speedIn);
      snapAt = i * track.dt;
    }
  }
  const landing = track.velocity.lengthSq() > 0
    ? contacts.find((contact) => contact.side === side && contact.seconds >= MIN_CONTACT_S)
    : undefined;
  return {
    minBend: Math.min(...cycle), maxBend: Math.max(...cycle), peakDegPerS: peak, snapDegPerS: snap, snapAt,
    landBend: landing ? cycle[Math.round(landing.start / track.dt) % track.frames] : null,
  };
}

const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _forward = new THREE.Vector3();
const _left = new THREE.Vector3();

/** How a bone is turned from its rest pose, as yaw, pitch and roll in the player's frame. */
function boneAngles(track: MotionTrack, bone: string, restInverse: THREE.Quaternion, i: number) {
  _q.fromArray(track.worldRotations[bone], i * 4).multiply(restInverse);
  // The rest pose faces +Z with its left on +X; in the lab it stands turned round.
  _forward.set(0, 0, 1).applyQuaternion(_q);
  _left.set(1, 0, 0).applyQuaternion(_q);
  return {
    /** + turned left */
    yaw: Math.atan2(-_forward.x, -_forward.z) * DEG,
    /** + leaning forward (the bone's front points down) */
    pitch: -Math.asin(THREE.MathUtils.clamp(_forward.y, -1, 1)) * DEG,
    /** + leaning right (the left side is up) */
    roll: Math.asin(THREE.MathUtils.clamp(_left.y, -1, 1)) * DEG,
  };
}

/** Each bone's world rotation with the body in its rest pose, facing +Z. */
export type RestRotations = Record<string, THREE.Quaternion>;

function correlation(a: number[], b: number[]): number | null {
  const ma = mean(a);
  const mb = mean(b);
  let ab = 0;
  let aa = 0;
  let bb = 0;
  for (let i = 0; i < a.length; i += 1) {
    ab += (a[i] - ma) * (b[i] - mb);
    aa += (a[i] - ma) ** 2;
    bb += (b[i] - mb) ** 2;
  }
  // Under a quarter degree of movement there is nothing to compare.
  const still = 0.25 ** 2 * a.length;
  return aa < still || bb < still ? null : ab / Math.sqrt(aa * bb);
}

function measureHips(track: MotionTrack, rest: RestRotations): MotionReport["hips"] {
  const inverse = (bone: string) => rest[bone].clone().invert();
  const hipsInverse = inverse("Hips");
  const chestInverse = inverse("Spine2");
  const along = track.velocity.lengthSq() > 0
    ? track.velocity.clone().normalize()
    : new THREE.Vector3(0, 0, -1);
  const heights: number[] = [];
  const sideways: number[] = [];
  const surge: number[] = [];
  const yaw: number[] = [];
  const pitch: number[] = [];
  const roll: number[] = [];
  const chestYaw: number[] = [];
  for (let i = 0; i < track.frames; i += 1) {
    vec(track.positions.Hips, i, _a);
    heights.push(_a.y);
    surge.push(_a.dot(along));
    sideways.push(_a.x * -along.z + _a.z * along.x);
    const hips = boneAngles(track, "Hips", hipsInverse, i);
    yaw.push(hips.yaw);
    pitch.push(hips.pitch);
    roll.push(hips.roll);
    chestYaw.push(boneAngles(track, "Spine2", chestInverse, i).yaw);
  }
  let peaks = 0;
  if (track.loops && range(heights) > 0.002) {
    const at = (i: number) => heights[sampleIndex(track, i)];
    for (let i = 0; i < track.frames; i += 1) {
      if (at(i) > at(i - 1) && at(i) >= at(i + 1) && at(i) > Math.min(...heights) + range(heights) * 0.3) peaks += 1;
    }
  }
  return {
    heightCm: cm(mean(heights)), bounceCm: cm(range(heights)), swayCm: cm(range(sideways)), surgeCm: cm(range(surge)),
    peaks, yawDeg: range(yaw), pitchDeg: range(pitch), rollDeg: range(roll), chestYawDeg: range(chestYaw),
    counterTurn: correlation(yaw, chestYaw),
  };
}

/** Turning velocity (deg/s) of a bone from sample i over `stride` samples, in its parent's frame. */
function turnRate(data: Float32Array, i: number, j: number, span: number, out: THREE.Vector3): THREE.Vector3 {
  _p.fromArray(data, i * 4).invert().premultiply(_q.fromArray(data, j * 4));
  if (_p.w < 0) _p.set(-_p.x, -_p.y, -_p.z, -_p.w);
  const sine = Math.hypot(_p.x, _p.y, _p.z);
  const angle = 2 * Math.atan2(sine, _p.w);
  return out.set(_p.x, _p.y, _p.z).multiplyScalar(sine > 1e-9 ? (angle * DEG) / sine / span : 0);
}

function speedChange(track: MotionTrack, joint: string, i: number): number {
  const stride = jumpStride(track);
  const data = track.rotations[joint];
  const span = stride * track.dt;
  turnRate(data, sampleIndex(track, i - stride), i, span, _a);
  turnRate(data, i, sampleIndex(track, i + stride), span, _b);
  return _b.sub(_a).length();
}

function measureJumps(track: MotionTrack) {
  const worst: JointJump[] = [];
  const all: number[] = [];
  for (const joint of Object.keys(track.rotations)) {
    let top: JointJump = { joint, at: 0, value: 0 };
    for (let i = 0; i < track.frames; i += 1) {
      const value = speedChange(track, joint, i);
      all.push(value);
      if (value > top.value) top = { joint, at: i * track.dt, value };
    }
    worst.push(top);
  }
  worst.sort((a, b) => b.value - a.value);
  all.sort((a, b) => a - b);
  return { jumps: worst.slice(0, 5), typicalJump: all[Math.floor(all.length * 0.95)] ?? 0 };
}

/** Limbs may swap jobs at the seam, so a joint is held against the worst of its pair. */
const pairName = (joint: string) => joint.replace(/^(Left|Right)/, "");

function measureSeam(track: MotionTrack): MotionReport["seam"] {
  if (!track.loops) return null;
  const near = jumpStride(track) * 2;
  const atSeam = new Map<string, number>();
  const elsewhere = new Map<string, number>();
  let gapDeg = 0;
  let gapCm = 0;
  for (const [joint, data] of Object.entries(track.rotations)) {
    _q.fromArray(data, 0);
    gapDeg = Math.max(gapDeg, _q.angleTo(_p.fromArray(data, track.frames * 4)) * DEG);
    const pair = pairName(joint);
    for (let i = 0; i < track.frames; i += 1) {
      const map = i < near || i > track.frames - near ? atSeam : elsewhere;
      map.set(pair, Math.max(map.get(pair) ?? 0, speedChange(track, joint, i)));
    }
  }
  for (const data of Object.values(track.positions)) {
    gapCm = Math.max(gapCm, cm(vec(data, 0, _a).distanceTo(vec(data, track.frames, _b))));
  }
  let worst = { joint: "", excess: -Infinity };
  for (const [joint, value] of atSeam) {
    const excess = value - (elsewhere.get(joint) ?? 0);
    if (excess > worst.excess) worst = { joint, excess };
  }
  return {
    gapDeg, gapCm, joint: worst.joint, jumpDegPerS: atSeam.get(worst.joint) ?? 0,
    elsewhereDegPerS: elsewhere.get(worst.joint) ?? 0,
  };
}

/**
 * Compares the legs with the mirrored legs of `other` (the same track for a
 * straight run), at the timing where they fit best.
 */
export function measureSymmetry(track: MotionTrack, other: MotionTrack, against: string): Symmetry | null {
  if (!track.loops || track.velocity.lengthSq() === 0) return null;
  const legs = (["Foot", "Leg"] as const).flatMap((part) => SIDES.map((side) => ({ part, side })));
  const same = track === other;
  const steps = track.frames;
  const errorAt = (shift: number) => {
    const sums = { Foot: 0, Leg: 0 };
    let worst = 0;
    for (let i = 0; i < steps; i += 1) {
      const phase = ((i / steps + shift) % 1) * other.frames;
      const j = Math.floor(phase);
      for (const { part, side } of legs) {
        const opposite = side === "Left" ? "Right" : "Left";
        vec(track.positions[side + part], i, _a).sub(vec(track.positions.Hips, i, _b));
        const data = other.positions[opposite + part];
        vec(data, j, _c).lerp(vec(data, j + 1, _b), phase - j);
        _c.sub(vec(other.positions.Hips, j, _forward).lerp(vec(other.positions.Hips, j + 1, _b), phase - j));
        _c.x = -_c.x;
        const distance = _a.distanceTo(_c);
        sums[part] += distance;
        worst = Math.max(worst, distance);
      }
    }
    return { foot: sums.Foot / (steps * 2), knee: sums.Leg / (steps * 2), worst };
  };
  let best = { shift: 0, ...errorAt(same ? 0.5 : 0) };
  if (same) best.shift = 0.5;
  for (let s = 0; s < steps; s += 1) {
    const shift = s / steps;
    const error = errorAt(shift);
    if (error.foot + error.knee < best.foot + best.knee - 1e-6) best = { shift, ...error };
  }
  return { against, footCm: cm(best.foot), kneeCm: cm(best.knee), worstCm: cm(best.worst), shift: best.shift };
}

const SIDE_BEND_JOINTS = ["Hips", "Spine", "Spine1", "Spine2", "Neck", "Head"];

function measurePeek(track: MotionTrack, state: LabState, pressAt: number): PeekReport | null {
  const lean = state.command(state.holdAt).lean;
  if (lean === 0) return null;
  const hold = Math.min(track.frames - 1, Math.round(state.holdAt / track.dt));
  const travel = (data: Float32Array) => cm((data[hold * 3] - data[0]) * lean);
  const foot = Math.max(...SIDES.map((side) =>
    vec(track.positions[`${side}Foot`], hold, _a).distanceTo(vec(track.positions[`${side}Foot`], 0, _b))));
  const roll = (bone: string) => {
    _q.fromArray(track.worldRotations[bone], hold * 4)
      .multiply(_p.fromArray(track.worldRotations[bone], 0).invert());
    _left.set(-1, 0, 0).applyQuaternion(_q);
    return Math.asin(THREE.MathUtils.clamp(_left.y, -1, 1)) * DEG * lean;
  };
  const bendDeg: Record<string, number> = {};
  for (const joint of SIDE_BEND_JOINTS) {
    const data = joint === "Hips" ? track.worldRotations.Hips : track.rotations[joint];
    if (!data) continue;
    bendDeg[joint] = _q.fromArray(data, hold * 4).angleTo(_p.fromArray(data, 0)) * DEG;
  }
  const head = track.positions.Head;
  const goal = (head[hold * 3] - head[0]) * lean * 0.9;
  let reached = hold;
  for (let i = 0; i <= hold; i += 1) {
    if ((head[i * 3] - head[0]) * lean >= goal) {
      reached = i;
      break;
    }
  }
  return {
    headCm: travel(head), eyeCm: travel(track.eye), chestCm: travel(track.positions.Spine2),
    hipsCm: travel(track.positions.Hips), footCm: cm(foot), headRollDeg: roll("Head"), chestRollDeg: roll("Spine2"),
    bendDeg, reachMs: (reached * track.dt - pressAt) * 1000,
  };
}

export function measureMotion(
  track: MotionTrack,
  state: LabState,
  rest: RestRotations,
  pressAt: number,
  mirrored: { track: MotionTrack; name: string } | null,
): MotionReport {
  const contacts = measureContacts(track);
  const cycle = track.frames * track.dt;
  const moving = track.velocity.lengthSq() > 0;
  const level = groundLevel(track);
  const steps = contacts.filter((contact) => contact.seconds >= MIN_CONTACT_S);
  let flying = 0;
  for (let i = 0; i < track.frames; i += 1) {
    const down = SIDES.some((side) =>
      lowest(track, side, i).height < level + CONTACT_HEIGHT && isPlanted(track, side, i));
    if (!down) flying += 1;
  }
  const { jumps, typicalJump } = measureJumps(track);
  return {
    state: state.id,
    cycleSeconds: cycle,
    speedMps: track.velocity.length(),
    feet: {
      contacts,
      slideCm: mean(contacts.map((contact) => contact.slideCm)),
      worstSlideCm: Math.max(0, ...contacts.map((contact) => contact.slideCm)),
      acrossCm: mean(contacts.map((contact) => Math.abs(contact.acrossCm))),
      peakSlipMps: Math.max(0, ...contacts.map((contact) => contact.peakSlipMps)),
      skimCm: mean(contacts.map((contact) => contact.skimCm)),
      floatCm: cm(level),
      sinkCm: Math.max(0, ...contacts.map((contact) => contact.sinkCm)),
      contactMs: mean(contacts.map((contact) => contact.seconds)) * 1000,
      flightPercent: (flying / track.frames) * 100,
      stepsPerMinute: moving ? (steps.length / cycle) * 60 : 0,
    },
    knees: { Left: measureKnee(track, "Left", contacts), Right: measureKnee(track, "Right", contacts) },
    kinks: measureKinks(track),
    footJump: measureFootJumps(track),
    view: measureView(track),
    trunk: measureTrunk(track, rest),
    gun: measureGun(track),
    hips: measureHips(track, rest),
    jumps,
    typicalJump,
    seam: measureSeam(track),
    symmetry: mirrored ? measureSymmetry(track, mirrored.track, mirrored.name) : null,
    peek: measurePeek(track, state, pressAt),
  };
}
