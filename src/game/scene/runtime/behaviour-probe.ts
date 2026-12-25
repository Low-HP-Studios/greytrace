import type * as THREE from "three";
import { sharedAudioManager } from "../../Audio";
import { subscribeHits } from "../../hud/hit-events";
import type { TargetRaycastHit } from "../../target-logic";
import type { TargetState } from "../../types";
import { resolveShotDamage } from "./ballistics";
import type { Bullet, BulletShot } from "./bullets";
import { resetTargetAnimLods, type TargetAnimLod } from "./target-anim-lod";

/**
 * Behaviour probe: records what the game does, frame by frame, so a change
 * that should not alter play can be compared number by number with the version
 * before it. Dev server only, with `?behaviour`. The driver script owns the
 * clock, the frames and the random numbers; this side only reads.
 *
 * `window.__behaviour`:
 * - `begin()`: puts everything that drew a random number or counted frames
 *   while loading back to a fixed start (`registerProbeReset`,
 *   `registerProbeLod`). Call it once, right after reseeding.
 * - `sample()`: after a rendered frame. Returns `values` by group and id, from
 *   the frame itself (`recordFrame`) and from what each part of the scene drew
 *   (`registerProbeSource`), and the `events` since the last call.
 * - `clipIds()`: how many animation clips the sampled mixers hold and how many
 *   different uuids they have. three finds actions by clip uuid, so with fewer
 *   uuids than clips the animations play the wrong clip.
 *
 * Group, id and field names are the comparison keys: code that moves registers
 * the same names from its new place. Sources must not change anything they
 * read, so read `matrixWorld` as it is and never update it here (the hit test
 * uses those matrices). Rare exception: a new random draw or frame counter
 * that runs while loading needs a reset, or two runs stop matching.
 */
export const BEHAVIOUR_PROBE_ENABLED = import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("behaviour");

type ProbeRead = () => unknown;
type ProbeEvent = { type: string; data: unknown };

const sources = new Map<string, { group: string; id: string; read: ProbeRead }>();
const resets = new Map<string, () => void>();
const lods = new Map<string, TargetAnimLod>();
let frameValues: Record<string, unknown> = {};
let events: ProbeEvent[] = [];
const seenClips = new Set<THREE.AnimationClip>();

const nothing = () => {};

function add<T>(map: Map<string, T>, key: string, value: T) {
  map.set(key, value);
  return () => {
    if (map.get(key) === value) map.delete(key);
  };
}

function inNameOrder<T>(map: Map<string, T>) {
  return [...map.entries()].sort(([a], [b]) => (a < b ? -1 : 1));
}

/** `read` returns what this part shows now, or null while it is not ready. Returns the remover. */
export function registerProbeSource(group: string, id: string, read: ProbeRead) {
  return BEHAVIOUR_PROBE_ENABLED ? add(sources, `${group}/${id}`, { group, id, read }) : nothing;
}

export function registerProbeReset(name: string, reset: () => void) {
  return BEHAVIOUR_PROBE_ENABLED ? add(resets, name, reset) : nothing;
}

/** The animation LOD of one target: its frame counters restart at `begin()`. */
export function registerProbeLod(targetId: string, lod: TargetAnimLod) {
  return BEHAVIOUR_PROBE_ENABLED ? add(lods, targetId, lod) : nothing;
}

/** Values only the frame loop knows; the last call of a frame wins. */
export function recordFrame(id: string, values: unknown) {
  if (BEHAVIOUR_PROBE_ENABLED) frameValues[id] = values;
}

export function recordEvent(type: string, data: unknown) {
  if (BEHAVIOUR_PROBE_ENABLED) events.push({ type, data });
}

/** One bullet or pellet leaves the gun. `end` is where it is going to stop, unless a target comes first. */
export function recordShot(shot: BulletShot, bullet: Readonly<Bullet>) {
  if (!BEHAVIOUR_PROBE_ENABLED) return;
  const { origin, direction, ...fields } = shot;
  recordEvent("shot", {
    ...fields,
    bullet: `${bullet.shot}.${bullet.pellet}`,
    origin: origin.toArray(),
    direction: direction.toArray(),
    blockedByWorld: bullet.blocked,
    end: bullet.hasWorld ? bullet.world.point.toArray() : null,
  });
}

/** A bullet hits a target. Call before the damage is applied. */
export function recordHit(bullet: Readonly<Bullet>, hit: TargetRaycastHit, targets: readonly TargetState[]) {
  if (!BEHAVIOUR_PROBE_ENABLED) return;
  const damage = resolveShotDamage(bullet.weaponId, hit);
  const hpBefore = targets.find((target) => target.id === hit.id)?.hp ?? null;
  recordEvent("hit", {
    bullet: `${bullet.shot}.${bullet.pellet}`,
    target: hit.id,
    zone: hit.zone,
    part: hit.part,
    distance: hit.distance,
    point: hit.point.toArray(),
    damage,
    hpBefore,
    hpAfter: hpBefore === null ? null : Math.max(0, hpBefore - damage),
  });
}

/** A bullet's flight ends without a target; `end` is null in the sky. */
export function recordLanding(bullet: Readonly<Bullet>) {
  if (!BEHAVIOUR_PROBE_ENABLED) return;
  recordEvent("landing", {
    bullet: `${bullet.shot}.${bullet.pellet}`,
    end: bullet.hasWorld ? bullet.world.point.toArray() : null,
  });
}

/** A world matrix without its constant last row. */
export function probeMatrix(matrix: THREE.Matrix4) {
  const e = matrix.elements;
  return [e[0], e[1], e[2], e[4], e[5], e[6], e[8], e[9], e[10], e[12], e[13], e[14]];
}

export function probePosition(object: THREE.Object3D) {
  const e = object.matrixWorld.elements;
  return [e[12], e[13], e[14]];
}

/** Where an object sits in its parent, its size and whether it is switched on. */
export function probeLocal(object: THREE.Object3D) {
  return [...object.position.toArray(), ...object.quaternion.toArray(), object.scale.x, object.visible];
}

/** The bone with this gt_rig name (first one found), or null. */
export function findProbeBone(root: THREE.Object3D | null, name: string) {
  let found: THREE.Object3D | null = null;
  root?.traverse((child) => {
    if (!found && (child as THREE.Bone).isBone && child.name === name) found = child;
  });
  return found as THREE.Object3D | null;
}

/** Every joint's own turn, one after the other. */
export function probeTurns(joints: readonly THREE.Object3D[]) {
  return joints.flatMap(({ quaternion }) => quaternion.toArray());
}

/** The skeleton without its fingers, hips first. */
export function findProbeJoints(root: THREE.Object3D) {
  const joints: THREE.Object3D[] = [];
  root.traverse((child) => {
    if ((child as THREE.Bone).isBone && !/Hand(Thumb|Index|Middle|Ring|Pinky)/.test(child.name)) joints.push(child);
  });
  return joints;
}

/**
 * Every number, flag and word an object holds, private ones too, down to
 * `depth`: for state that is made of plain values. Arrays, bones and other
 * scene objects are left out; they have sources of their own.
 */
export function probeNumbers(value: object, depth = 3): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [key, entry] of Object.entries(value)) {
    if (entry === null || typeof entry === "number" || typeof entry === "boolean" || typeof entry === "string") {
      out[key] = entry;
    } else if (typeof entry === "object" && depth > 1 && !Array.isArray(entry) && !("isObject3D" in entry) && !("bones" in entry)) {
      out[key] = probeNumbers(entry as object, depth - 1);
    }
  }
  return out;
}

/** One number that changes when any bit of the array does. */
export function probeDigest(values: Float32Array) {
  const bits = new Uint32Array(values.buffer, values.byteOffset, values.length);
  let hash = 0x811c9dc5;
  for (let i = 0; i < bits.length; i += 1) hash = Math.imul(hash ^ bits[i], 0x01000193);
  return hash >>> 0;
}

/** The mixer's clips that show, with weight and time. Legs and upper body share clip names, so tracks tell them apart. */
export function probeClips(mixer: THREE.AnimationMixer) {
  const { _actions: actions } = mixer as unknown as { _actions: THREE.AnimationAction[] };
  const clips: Record<string, [number, number]> = {};
  for (const action of actions) {
    seenClips.add(action.getClip());
    const weight = action.enabled && action.isRunning() ? action.getEffectiveWeight() : 0;
    // A finished one-shot is paused but still holds its last pose.
    const held = action.enabled && action.paused ? action.getEffectiveWeight() : 0;
    if (weight <= 0 && held <= 0) continue;
    const clip = action.getClip();
    clips[`${clip.name}:${clip.tracks.length}`] = [weight || held, action.time];
  }
  return clips;
}

function clipIds() {
  return { clips: seenClips.size, uuids: new Set([...seenClips].map((clip) => clip.uuid)).size };
}

function begin() {
  for (const [, reset] of inNameOrder(resets)) reset();
  resetTargetAnimLods([...lods].map(([id, lod]) => ({ id, lod })));
  frameValues = {};
  events = [];
}

function sample() {
  const values: Record<string, Record<string, unknown>> = { frame: frameValues };
  for (const [, { group, id, read }] of inNameOrder(sources)) {
    (values[group] ??= {})[id] = read();
  }
  const result = { values, events };
  frameValues = {};
  events = [];
  return result;
}

/** Logs every call that makes, changes or stops a sound. */
function recordSounds() {
  const audio = sharedAudioManager as unknown as Record<string, unknown>;
  let lastTrigger: unknown = null;
  for (const name of Object.getOwnPropertyNames(Object.getPrototypeOf(audio))) {
    const method = audio[name];
    if (!/^(play|resume|stop|cancel|end|updateGun)[A-Z]/.test(name) || typeof method !== "function") continue;
    audio[name] = (...args: unknown[]) => {
      // Called every frame: only its changes count.
      if (name !== "updateGunSounds" || args[0] !== lastTrigger) {
        recordEvent("sound", [name, ...args.map((arg) => arg ?? null)]);
      }
      if (name === "updateGunSounds") lastTrigger = args[0];
      return method.apply(audio, args);
    };
  }
}

if (BEHAVIOUR_PROBE_ENABLED) {
  recordSounds();
  subscribeHits((hit) => recordEvent("marker", { ...hit }));
  (window as unknown as Record<string, unknown>).__behaviour = { begin, sample, clipIds };
}
