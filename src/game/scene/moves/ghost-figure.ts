import * as THREE from "three";
import { createPathSample, type PathSample, type RunPath } from "../../../sim/maps/moves/run-path";
import { HumanBody } from "../../anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../anim/human-motion";
import { createParkourCue } from "../../anim/parkour";
import { createEased, easeTowards, setEased } from "../../anim/ease";
import { StanceEasing, type StanceKeys } from "../../anim/stance-easing";
import { loadGlbAsset } from "../../AssetLoader";
import { CHARACTER_TARGET_HEIGHT, CHARACTER_YAW_OFFSET } from "../scene-constants";
import { disposeSkeletons, shareCharacterSkeletons } from "../runtime/skeleton-share";
import { createGhostLook } from "./ghost-look";

/**
 * The ghost: a body of light that runs a saved run again. Only its place, its
 * view and what it did are saved (RunPath); how the body does that is the
 * game's own motion, with empty hands. It meets nothing and nobody.
 */

/** Faster than this on the ground he sprints (m/s). */
const SPRINT_SPEED = 6.3;
/** Comes and goes in this time (seconds). */
const FADE_S = 0.35;
/** The trail: so many places, this far apart in time, and as high as his hips, on his feet and in a slide (metres). */
const TRAIL = { points: 14, stepS: 0.045, high: 0.85, low: 0.4, wide: 0.11 };
/** Half the time in which a climb and a pull over an edge come in (seconds). */
const MOVE_SECONDS = 0.09;
const STEPS_A_SECOND = 3.4;

/** Enough for the order in which things are drawn: three would measure every point of the body for it, in the first frame it is seen. */
const ABOUT_HIM = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 1.5);

const _place = new THREE.Vector3();
const _way = new THREE.Vector3();
const _side = new THREE.Vector3();

export class GhostFigure {
  readonly group = new THREE.Group();
  private readonly root = new THREE.Group();
  private readonly look = createGhostLook();
  private readonly motion: HumanMotion;
  private readonly easing = new StanceEasing();
  private readonly keys: StanceKeys = { crouch: 0, lean: 0, sprint: 0, aim: 0 };
  private readonly cue = createParkourCue();
  private readonly climb = createEased();
  private readonly tuck = createEased();
  private readonly input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
    sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 0, pistol: 0, empty: 1, parkour: this.cue,
  };
  private readonly at = createPathSample();
  private readonly before = createPathSample();
  private readonly trail = new THREE.BufferGeometry();
  private readonly places = new THREE.BufferAttribute(new Float32Array(TRAIL.points * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private share = 0;
  private timeS = -1;
  private path: RunPath | null = null;

  constructor(private readonly model: THREE.Object3D) {
    const meshes: THREE.Mesh[] = [];
    model.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) meshes.push(child as THREE.Mesh);
    });
    for (const mesh of meshes) {
      mesh.castShadow = mesh.receiveShadow = false;
      mesh.frustumCulled = false;
      if (mesh instanceof THREE.SkinnedMesh) mesh.boundingSphere = ABOUT_HIM.clone();
      const light = mesh.clone(false);
      mesh.material = this.look.depth;
      mesh.renderOrder = 40;
      light.material = this.look.light;
      light.renderOrder = 41;
      mesh.parent!.add(light);
    }
    this.motion = new HumanMotion(new HumanBody(model, null, undefined, true));
    const shares = new Float32Array(TRAIL.points * 2).map((_, i) => 1 - Math.floor(i / 2) / (TRAIL.points - 1));
    const index = Array.from({ length: TRAIL.points - 1 }, (_, i) => [0, 1, 2, 2, 1, 3].map((corner) => i * 2 + corner)).flat();
    this.trail.setAttribute("position", this.places).setAttribute("share", new THREE.BufferAttribute(shares, 1)).setIndex(index);
    const ribbon = new THREE.Mesh(this.trail, this.look.trail);
    ribbon.frustumCulled = false;
    ribbon.renderOrder = 42;
    this.root.add(model);
    this.group.add(this.root, ribbon);
    this.group.name = "moves-ghost";
    this.group.visible = false;
  }

  /** In every frame of play. `timeS`: the clock of the player's run; `runs`: false before the start and after the finish. */
  step(path: RunPath | null, timeS: number, runs: boolean, dt: number, camera: THREE.Camera): void {
    const isNew = path !== this.path || timeS < this.timeS;
    this.path = path;
    this.timeS = timeS;
    const there = path !== null && runs && path.at(timeS, this.at);
    if (isNew) this.share = 0;
    this.share = Math.min(1, Math.max(0, this.share + (there ? dt : -dt) / FADE_S));
    this.look.setShare(this.share);
    this.group.visible = this.share > 0;
    if (!there || !path) return;
    this.pose(this.at, dt, isNew);
    this.layTrail(path, timeS, camera);
  }

  private pose(at: PathSample, dt: number, isNew: boolean): void {
    const { input, keys, easing, cue, root } = this;
    const sin = Math.sin(at.yaw);
    const cos = Math.cos(at.yaw);
    input.velocityRight = at.vx * cos - at.vz * sin;
    input.velocityForward = -at.vx * sin - at.vz * cos;
    input.verticalSpeed = at.vy;
    input.grounded = at.mode === "ground" || at.mode === "slide";
    input.sliding = at.mode === "slide";
    input.aimYaw = at.yaw;
    keys.crouch = at.crouched && !input.sliding ? 1 : 0;
    keys.sprint = at.mode !== "slide" && Math.hypot(at.vx, at.vz) > SPRINT_SPEED ? 1 : 0;
    const climbs = at.mode === "wall" && at.vy > 1;
    const isOver = at.mode === "over";
    if (isNew || at.placed) {
      easing.snap(keys);
      setEased(this.climb, 0);
      setEased(this.tuck, 0);
      this.motion.reset();
    } else {
      easing.step(keys, dt);
    }
    input.crouch = easing.crouch;
    input.sprint = easing.sprint;
    cue.climb = easeTowards(this.climb, climbs ? 1 : 0, MOVE_SECONDS, dt);
    cue.tuck = easeTowards(this.tuck, isOver ? 0.8 : 0, MOVE_SECONDS, dt);
    if (climbs) cue.stride += dt * STEPS_A_SECOND;
    cue.wallGap = 0.42;
    cue.onto = 1;
    cue.ahead = 0.15;
    cue.above = 0.45;
    root.position.set(at.x, at.y, at.z);
    root.rotation.set(0, at.yaw + CHARACTER_YAW_OFFSET, 0);
    root.updateMatrixWorld(true);
    this.motion.update(input, dt);
  }

  /** A band that faces the camera, along where he was a moment ago. */
  private layTrail(path: RunPath, timeS: number, camera: THREE.Camera): void {
    const { places, before } = this;
    _way.set(0, 0, -1);
    let cut = false;
    for (let i = 0; i < TRAIL.points; i += 1) {
      cut ||= !path.at(Math.max(0, timeS - i * TRAIL.stepS), before);
      if (!cut) {
        _place.set(before.x, before.y + (before.mode === "slide" ? TRAIL.low : TRAIL.high), before.z);
        if (before.vx * before.vx + before.vy * before.vy + before.vz * before.vz > 1) _way.set(before.vx, before.vy, before.vz);
        _side.copy(camera.position).sub(_place).cross(_way).normalize().multiplyScalar(TRAIL.wide * (1 - (0.6 * i) / TRAIL.points));
      }
      places.setXYZ(i * 2, _place.x + _side.x, _place.y + _side.y, _place.z + _side.z);
      places.setXYZ(i * 2 + 1, _place.x - _side.x, _place.y - _side.y, _place.z - _side.z);
      // Nothing leads back to where he fell.
      cut ||= before.placed;
    }
    places.needsUpdate = true;
  }

  dispose(): void {
    disposeSkeletons(this.model);
    this.trail.dispose();
    this.look.dispose();
  }
}

/** A ghost with the body of this file, or null when it could not be loaded. */
export async function loadGhost(modelUrl: string): Promise<GhostFigure | null> {
  const [source, { clone }] = await Promise.all([loadGlbAsset(modelUrl), import("three/examples/jsm/utils/SkeletonUtils.js")]);
  if (!source) return null;
  const model = clone(source);
  shareCharacterSkeletons(model);
  const box = new THREE.Box3().setFromObject(model);
  model.scale.setScalar(CHARACTER_TARGET_HEIGHT / Math.max(0.01, box.max.y - box.min.y));
  model.position.y = -box.min.y * model.scale.y;
  return new GhostFigure(model);
}
