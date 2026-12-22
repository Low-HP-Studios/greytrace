import * as THREE from "three";
import { loadGlbAsset, loadGlbWithAnimations } from "../../src/game/AssetLoader";
import type { CharacterDefinition } from "../../src/game/characters";
import { cloneCharacterMaterials } from "../../src/game/scene/CharacterModel";
import { CHARACTER_TARGET_HEIGHT } from "../../src/game/scene/scene-constants";
import { shareCharacterSkeletons } from "../../src/game/scene/runtime/skeleton-share";
import type { EyePose, MotionBody, MotionDriver, MotionInput } from "./motion";
import { LAB_STATES, PLANNED_PEEK_TRAVEL } from "./states";

/**
 * THE SLOT FOR THE NEW MOTION. Nothing is authored yet: with no
 * `motion/manifest.json` the lab shows today's clips alone.
 *
 * Two ways in, described in motion/README.md:
 *  1. Clips from our own Blender script: put the GLB and manifest.json into
 *     motion/. `ClipMotion` below plays them; no code is needed.
 *  2. Motion written in code (foot planting, a spring on the hips, a layered
 *     lean): implement `MotionDriver` and return it from `createNewMotion`,
 *     alone or wrapped around `ClipMotion`.
 */
export async function createNewMotion(body: MotionBody): Promise<NewMotion | null> {
  const manifest = Object.values(MANIFESTS)[0];
  if (!manifest) return null;
  const glbUrl = GLBS[`./motion/${manifest.glb}`];
  if (!glbUrl) throw new Error(`motion/manifest.json names ${manifest.glb}, which is not in motion/`);
  const gltf = await loadGlbWithAnimations(glbUrl);
  if (!gltf) throw new Error(`motion/${manifest.glb} could not be read`);
  return new ClipMotion(body, manifest, gltf.animations);
}

/** A driver that may cover only some states while the work is under way. */
export interface NewMotion extends MotionDriver {
  covers(stateId: string): boolean;
}

export type MotionManifest = {
  /** File name in motion/. One glTF animation per clip, on the gt_rig bones, in place. */
  glb: string;
  /**
   * Lab state id (states.ts) -> clip. `speed` is the ground speed in game
   * metres per second at 1x playback (moving states only). Peek clips are not
   * played but posed: their time runs with the lean, start 0, end fully out.
   */
  clips: Record<string, { clip: string; speed?: number }>;
  /** First-person eye. Left out: the planned peek travel, no roll, today's heights. */
  eye?: { peekTravel?: number; peekRollDeg?: number; height?: number; crouchHeight?: number };
  /** Radians per state id, + left: how far the whole body turns from the aim. */
  bodyYaw?: Record<string, number>;
};

// Globs, so a missing file is no failed request and a new one shows up at once.
const MANIFESTS = import.meta.glob<MotionManifest>("./motion/manifest.json", {
  eager: true,
  import: "default",
});
const GLBS = import.meta.glob<string>("./motion/*.glb", { eager: true, query: "?url", import: "default" });

/** The body for a driver of our own, prepared as useCharacterModel prepares the game's. */
export async function loadMotionBody(definition: CharacterDefinition): Promise<MotionBody | null> {
  const [source, SkeletonUtils] = await Promise.all([
    loadGlbAsset(definition.modelUrl),
    import("three/examples/jsm/utils/SkeletonUtils.js"),
  ]);
  if (!source) return null;
  const model = SkeletonUtils.clone(source);
  shareCharacterSkeletons(model);
  const size = new THREE.Box3().setFromObject(model).getSize(new THREE.Vector3());
  model.scale.setScalar(CHARACTER_TARGET_HEIGHT / size.y);
  model.position.y = -new THREE.Box3().setFromObject(model).min.y;
  model.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    child.castShadow = true;
    child.receiveShadow = true;
    child.frustumCulled = false;
  });
  cloneCharacterMaterials(model);
  return { model };
}

/** Which state a request is, by its id in states.ts, standing pose and peek apart. */
function baseStateId({ command }: MotionInput): string {
  if (command.tier === "sprint") return "sprint";
  if (command.tier === "still") return command.crouched ? "crouch-idle" : "idle";
  const right = Math.sign(Math.round(command.right * 2));
  const forward = Math.sign(Math.round(command.forward * 2));
  const direction = `${forward > 0 ? "f" : forward < 0 ? "b" : ""}${right > 0 ? "r" : right < 0 ? "l" : ""}`;
  return `${command.crouched ? "crouch" : "jog"}-${direction}`;
}

function peekStateId(input: MotionInput): string | null {
  if (Math.abs(input.lean) < 1e-3) return null;
  return `${input.command.crouched ? "crouch-peek" : "peek"}-${input.lean < 0 ? "l" : "r"}`;
}

/** Plain playback of a manifest's clips: enough to judge authored clips in the lab. */
export class ClipMotion implements NewMotion {
  private readonly mixer: THREE.AnimationMixer;
  private readonly actions = new Map<string, THREE.AnimationAction>();
  private stateId = "idle";

  constructor(
    body: MotionBody,
    private readonly manifest: MotionManifest,
    animations: THREE.AnimationClip[],
  ) {
    this.mixer = new THREE.AnimationMixer(body.model);
    for (const [stateId, entry] of Object.entries(manifest.clips)) {
      if (!LAB_STATES.some((state) => state.id === stateId)) {
        throw new Error(`motion/manifest.json: "${stateId}" is not a lab state (states.ts)`);
      }
      const clip = animations.find((candidate) => candidate.name === entry.clip);
      if (!clip) throw new Error(`motion/${manifest.glb} has no clip "${entry.clip}" (for ${stateId})`);
      // A copy per state: one clip may serve two states, each with its own weight.
      const action = this.mixer.clipAction(clip.clone());
      action.setEffectiveWeight(0).play();
      this.actions.set(stateId, action);
    }
  }

  covers(stateId: string): boolean {
    if (stateId === "crouch-in-out") return this.actions.has("idle") && this.actions.has("crouch-idle");
    return this.actions.has(stateId);
  }

  describe(): string {
    const entry = this.manifest.clips[this.stateId];
    return entry ? `${entry.clip} at ${this.rate(this.stateId, entry.speed ?? 0).toFixed(2)}x` : "no clip";
  }

  private rate(stateId: string, speed: number): number {
    const natural = this.manifest.clips[stateId]?.speed;
    return natural && speed ? speed / natural : 1;
  }

  settle(input: MotionInput): void {
    this.weigh(input);
    this.mixer.setTime(0);
    this.pose(input, 0);
  }

  step(input: MotionInput, dt: number): void {
    this.weigh(input);
    this.pose(input, dt);
  }

  private weigh(input: MotionInput): void {
    for (const action of this.actions.values()) action.setEffectiveWeight(0);
    this.stateId = baseStateId(input);
    const peekId = peekStateId(input);
    const peek = peekId ? this.actions.get(peekId) : undefined;
    const still = input.command.tier === "still";
    // Standing still, the crouch blends with the eased crouch amount.
    const up = still ? this.actions.get("idle") : undefined;
    const down = still ? this.actions.get("crouch-idle") : undefined;
    if (peek) {
      peek.setEffectiveWeight(1);
    } else if (up && down) {
      up.setEffectiveWeight(1 - input.crouch);
      down.setEffectiveWeight(input.crouch);
    } else {
      this.actions.get(this.stateId)?.setEffectiveWeight(1);
    }
    this.actions.get(this.stateId)?.setEffectiveTimeScale(this.rate(this.stateId, input.speed));
  }

  private pose(input: MotionInput, dt: number): void {
    const peekId = peekStateId(input);
    const peek = peekId ? this.actions.get(peekId) : undefined;
    this.mixer.update(dt);
    if (!peek) return;
    peek.time = Math.min(Math.abs(input.lean), 0.9999) * peek.getClip().duration;
    this.mixer.update(0);
  }

  bodyYaw(input: MotionInput): number {
    return this.manifest.bodyYaw?.[baseStateId(input)] ?? 0;
  }

  eye(input: MotionInput, out: EyePose): void {
    const eye = this.manifest.eye;
    out.right = input.lean * (eye?.peekTravel ?? PLANNED_PEEK_TRAVEL);
    out.height = THREE.MathUtils.lerp(eye?.height ?? 1.4, eye?.crouchHeight ?? 1.08, input.crouch);
    out.roll = -input.lean * THREE.MathUtils.degToRad(eye?.peekRollDeg ?? 0);
  }

  cycleSeconds(): number {
    const action = this.actions.get(this.stateId);
    return action ? action.getClip().duration / action.getEffectiveTimeScale() : 1;
  }
}

