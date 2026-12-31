import type { WeaponId } from "./catalog";
import type { GunLook } from "./collections";
import { getPlan } from "./reloads";
import {
  type CueKey,
  clamp01,
  addPose,
  evalHand,
  evalPose,
  evalThing,
  GRIP,
  type GunPose,
  type HandState,
  type HandStation,
  NO_POSE,
  PART_TRACKS,
  type PartPose,
  PARTS_AT_REST,
  partsAt,
  type Plan,
  type PlanKind,
  pushAt,
  smooth,
  type ThingState,
} from "./reloads/plan";

/**
 * Plays the plans of the held gun (reloads/): a reload, the inspect or the
 * right hand on the bolt after a shot. `ReloadChoreographer` decides which plan
 * is on and how far it has come, and writes what the visuals read each frame
 * into one ReloadFrame, without allocations: how the gun is held, where the
 * hands are, how the parts and the magazine stand, and the sounds to play now.
 */

/** What the visuals read each frame. Written in place by ReloadChoreographer. */
export type ReloadFrame = {
  active: boolean;
  kind: PlanKind;
  weaponId: WeaponId | null;
  /** The reload of an empty gun, or what was left of it: the plan alone works the bolt, slide or pump. */
  empty: boolean;
  /** What is being shown, or null. */
  plan: Plan | null;
  /** 0-1 of the plan. */
  progress: number;
  /** 0 at rest, 1 fully in the pose. */
  weight: number;
  /** How the gun is held in first person, and in third person. */
  view: GunPose;
  body: GunPose;
  /** How far the pushes tip the gun right now (radians, + muzzle up): the player's head gives a little too. */
  jolt: number;
  left: HandState;
  right: HandState;
  parts: PartPose;
  /** The magazine and other loose things. A gun part without an entry is where it always is. */
  things: readonly ThingState[];
  /** 0 while it plays; up to 1 while one that was cut short lets go: the hands are this far back on their holds. */
  release: number;
  /** How far the player aims in first person, 0-1 (set by GameplayRuntime): some stations keep the hand out of his view. */
  aimed: number;
  /** Plan.reach of the plan being shown. */
  reach: readonly HandStation[];
  /** Cues crossed this frame, in order (cleared every update). */
  cues: CueKey[];
};

const handAtRest = (): HandState => ({ from: GRIP, to: GRIP, blend: 0, bend: null, turnBy: null, way: null });

export function createReloadFrame(): ReloadFrame {
  return {
    active: false,
    kind: "tactical",
    weaponId: null,
    empty: false,
    plan: null,
    progress: 0,
    weight: 0,
    view: { ...NO_POSE },
    body: { ...NO_POSE },
    jolt: 0,
    left: handAtRest(),
    right: handAtRest(),
    parts: { ...PARTS_AT_REST },
    things: [],
    release: 0,
    aimed: 0,
    reach: [],
    cues: [],
  };
}

/** A reload, whole or the end of one: not an inspect and not the hand on a bolt after a shot. */
export const isReload = ({ kind }: ReloadFrame) => kind !== "inspect" && kind !== "stroke";

export const isHandAway = ({ from, to }: HandState) => from !== GRIP || to !== GRIP;

/** The state of one thing in this frame, or null if the plan leaves it alone. */
export function thingOf(frame: ReloadFrame, node: string): ThingState | null {
  const { things } = frame;
  for (let i = 0; i < things.length; i += 1) if (things[i].node === node) return things[i];
  return null;
}

const states = new WeakMap<Plan, readonly ThingState[]>();
function thingStates(plan: Plan): readonly ThingState[] {
  let list = states.get(plan);
  if (!list) states.set(plan, list = plan.things.map(({ state }) => state));
  return list;
}

/** Fills `out` for the share `t` of `plan` (cues are left alone). */
export function evaluatePlan(plan: Plan, t: number, out: ReloadFrame) {
  out.plan = plan;
  out.kind = plan.kind;
  out.empty = plan.kind === "empty" || plan.kind === "action";
  out.progress = t;
  out.weight = evalPose(plan.view, t, out.view);
  evalPose(plan.body, t, out.body);
  out.jolt = 0;
  for (const push of plan.pushes) {
    const amount = pushAt(push, t);
    if (amount === 0) continue;
    addPose(out.view, push.pose, amount);
    addPose(out.body, push.pose, amount);
    out.jolt += push.pose.pitch * amount;
  }
  evalHand(plan.left, t, out.left);
  evalHand(plan.right, t, out.right);
  partsAt(plan, t, out.parts);
  for (const thing of plan.things) evalThing(thing, t, plan.ms);
  out.things = thingStates(plan);
  out.release = 0;
  out.reach = plan.reach;
}

function scalePose(pose: GunPose, keep: number) {
  pose.roll *= keep;
  pose.pitch *= keep;
  pose.yaw *= keep;
  pose.right *= keep;
  pose.up *= keep;
  pose.back *= keep;
}

/** Takes a frame `released` (0-1) of the way back to the normal carry, and its parts to how the gun is left. */
function releaseFrame(out: ReloadFrame, released: number, standing: PartPose) {
  const keep = 1 - released;
  out.release = released;
  out.weight *= keep;
  scalePose(out.view, keep);
  scalePose(out.body, keep);
  out.jolt *= keep;
  for (const track of PART_TRACKS) out.parts[track] = standing[track] + (out.parts[track] - standing[track]) * keep;
  // A magazine still by its well slides home; one in the hand or a pouch is back when the gun is.
  for (const thing of out.things) {
    if (thing.mode !== "track") continue;
    thing.x *= keep;
    thing.y *= keep;
    thing.z *= keep;
    thing.turnX *= keep;
    thing.turnY *= keep;
    thing.turnZ *= keep;
  }
}

/** What to play: a reload as WeaponSystem reports it (WeaponReloadState), or an inspect. */
export type PlanInput = {
  kind: PlanKind;
  weaponId: WeaponId | null;
  roundsToLoad: number;
  /** The bolt stood open when it began. */
  open: boolean;
  /** The time of the whole reload (PlanNeed.ms). */
  wholeMs: number;
  /** Tells one from the next. */
  serial: number;
  progress: number;
  /** A part of the plan that is left out (the Breach stopped by a click); null: none. */
  skip: { from: number; to: number } | null;
};

/** The bolt cycle after a shot. */
export type StrokeInput = { weaponId: WeaponId; elapsedMs: number; ms: number };

type Standing = { [kind in "empty" | "action"]?: PartPose };
/** By gun, with the bolt closed and open. Asked for every frame, so kept without a text key. */
const standingOf: [Partial<Record<WeaponId, Standing>>, Partial<Record<WeaponId, Standing>>] = [{}, {}];
/** Any time does: nothing has moved yet. */
const STANDING_MS = 2000;

/** How the parts of a gun stand that needs `need` before it can fire: as that begins. Null: it needs nothing. */
export function standingParts(id: WeaponId, need: { readonly kind: "empty" | "action"; readonly open: boolean } | null): PartPose | null {
  if (!need) return null;
  const { kind, open } = need;
  const ofGun = standingOf[open ? 1 : 0][id] ??= {};
  return ofGun[kind] ??= getPlan(id, kind, { ms: STANDING_MS, rounds: 1, open }).start;
}

/** A plan shown by hand (dev, runtime/gun-work.ts). */
export type ForcedPlan = { weaponId: WeaponId; plan: Plan; t: number };

/**
 * A reload cut short eases back to the normal carry over this. Shorter than
 * the 200 ms a gun takes to go down in a switch, so it is done before the next one shows.
 */
const RELEASE_MS = 180;
/** An inspect lets go faster: something more important has begun. */
const INSPECT_RELEASE_MS = 130;
/** A pose this small (ReloadFrame.weight) is simply dropped. */
const RELEASE_MIN_WEIGHT = 0.02;
/** A reload that had to wait for what was on before it catches up over this share of its time. */
const CATCH_UP_SHARE = 0.3;
/** The hand joins a bolt stroke that is already under way over this (back from a switch that cut it). */
const JOIN_STROKE_MS = 110;

/**
 * Follows the weapon and evaluates the plan that is on into `frame`, with the
 * cues crossed since the last update. One that ends early (cancelled) is let go,
 * with no more cues, and only then the frame goes inactive. One that completes
 * flushes its remaining cues. The next one waits for that, and for the hand to
 * be back from the bolt, then catches up.
 */
export class ReloadChoreographer {
  readonly frame: ReloadFrame = createReloadFrame();
  /** Dev: shown instead of what the game plays. */
  forced: ForcedPlan | null = null;
  /** The collection of the gun in the hands: the next plan gets its touches. */
  look: GunLook | null = null;
  private plan: Plan | null = null;
  private serial = 0;
  private lastProgress = 0;
  /** When the plan being let go was cut short, or null. */
  private releasedAtMs: number | null = null;
  /** When the hand joined a stroke that was under way, or null. */
  private joinedAtMs: number | null = null;
  /** Something has to wait for the plan that is on. */
  private waiting = false;
  /** How far the reload had come when it could start here (0: it did not wait). */
  private lateBy = 0;

  /**
   * `input` is the reload or inspect of the gun in the hands, or null;
   * `completedSerial` is the serial of the last reload that finished; `stroke`
   * the bolt cycle of the gun in the hands, if a hand works it; `standing` how
   * that gun's parts are left if its reload is cut now.
   */
  update(
    input: PlanInput | null,
    completedSerial: number,
    nowMs: number,
    stroke: StrokeInput | null = null,
    standing: PartPose = PARTS_AT_REST,
  ): ReloadFrame {
    const { frame } = this;
    frame.cues.length = 0;
    if (this.forced) return this.show(this.forced);

    if (this.plan?.kind === "stroke" && this.releasedAtMs === null) {
      if (stroke && this.playStroke(this.plan, stroke, nowMs)) {
        this.waiting ||= input !== null;
        return frame;
      }
      // Over, or cut by a switch.
      if (!stroke) this.releasedAtMs = nowMs;
      else this.plan = null;
    } else if (this.plan && this.releasedAtMs === null && input?.serial !== this.serial) {
      // The previous reload ended: if it completed, play out its last cues.
      if (completedSerial === this.serial) this.collectCues(this.lastProgress, 1.0001, null);
      this.releasedAtMs = nowMs;
    }
    if (this.plan && this.releasedAtMs !== null) {
      this.waiting ||= input !== null;
      const released = (nowMs - this.releasedAtMs) / (this.plan.kind === "inspect" ? INSPECT_RELEASE_MS : RELEASE_MS);
      evaluatePlan(this.plan, this.lastProgress, frame);
      if (released < 1 && (frame.weight >= RELEASE_MIN_WEIGHT || isHandAway(frame.left) || isHandAway(frame.right))) {
        releaseFrame(frame, smooth(clamp01(released)), standing);
        return frame;
      }
      this.plan = null;
      this.releasedAtMs = null;
    }
    if (!input?.weaponId) {
      this.waiting = false;
      frame.active = false;
      if (stroke) this.startStroke(stroke, nowMs);
      return frame;
    }

    const { skip } = input;
    let t = clamp01(input.progress);
    if (!this.plan) {
      this.plan = getPlan(input.weaponId, input.kind, { ms: input.wholeMs, rounds: input.roundsToLoad, open: input.open }, this.look);
      this.serial = input.serial;
      this.lastProgress = -1;
      this.lateBy = this.waiting ? t : 0;
      this.waiting = false;
    }
    if (this.lateBy > 0) t -= this.lateBy * (1 - smooth(clamp01((t - this.lateBy) / CATCH_UP_SHARE)));
    if (skip && t > skip.from && t < skip.to) t = skip.to;
    frame.active = true;
    frame.weaponId = input.weaponId;
    evaluatePlan(this.plan, t, frame);
    this.collectCues(this.lastProgress, t, skip);
    this.lastProgress = t;
    return frame;
  }

  /** Forget the current plan without playing its cues. */
  reset() {
    this.plan = null;
    this.serial = 0;
    this.releasedAtMs = null;
    this.waiting = false;
    this.frame.active = false;
    this.frame.cues.length = 0;
  }

  private startStroke(stroke: StrokeInput, nowMs: number) {
    const plan = getPlan(stroke.weaponId, "stroke", { ms: stroke.ms, rounds: 0, open: false }, this.look);
    if (plan.right.length === 0 && plan.left.length === 0) return;
    this.plan = plan;
    this.joinedAtMs = null;
    this.lastProgress = -1;
    this.frame.weaponId = stroke.weaponId;
    if (!this.playStroke(plan, stroke, nowMs)) this.plan = null;
    else if (isHandAway(this.frame.right)) {
      this.joinedAtMs = nowMs;
      this.frame.release = 1;
    }
  }

  /** False if the hand is done with it. */
  private playStroke(plan: Plan, { weaponId, elapsedMs, ms }: StrokeInput, nowMs: number): boolean {
    const { frame } = this;
    const t = elapsedMs / ms;
    if (t >= plan.settled || weaponId !== frame.weaponId) return false;
    frame.active = true;
    evaluatePlan(plan, Math.max(0, t), frame);
    this.collectCues(this.lastProgress, t, null);
    this.lastProgress = t;
    if (this.joinedAtMs !== null) frame.release = 1 - smooth(clamp01((nowMs - this.joinedAtMs) / JOIN_STROKE_MS));
    return true;
  }

  private show({ weaponId, plan, t }: ForcedPlan): ReloadFrame {
    this.reset();
    const { frame } = this;
    frame.active = true;
    frame.weaponId = weaponId;
    evaluatePlan(plan, t, frame);
    return frame;
  }

  private collectCues(from: number, to: number, skip: PlanInput["skip"]) {
    if (!this.plan) return;
    for (const key of this.plan.cues) {
      if (key.t > from && key.t <= to && !(skip && key.t > skip.from && key.t < skip.to)) this.frame.cues.push(key);
    }
  }
}
