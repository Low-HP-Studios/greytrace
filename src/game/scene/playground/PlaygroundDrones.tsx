import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { RandomSource } from "../../../sim/contracts";
import { createRandom, hashSeed } from "../../../sim/random";
import { sharedAudioManager } from "../../Audio";
import { gameNow } from "../../game-clock";
import { gameRandom } from "../../game-random";
import type { TargetRaycastHit, TargetVisualHandle, TargetVisualRegistryRef } from "../../target-logic";
import { type CastPlay, type TargetStore, useTargetCast, useTargets } from "../../targets/target-store";
import { registerProbeReset, registerProbeSource } from "../runtime/behaviour-probe";
import { createDroneSim, type DroneSim, respawnDroneSim, stepDroneSim } from "./drone-flight";
import type { KeptPlay } from "../runtime/kept-play";
import { useActorFrame } from "../runtime/range-frame";
import { shotVisuals } from "../runtime/shot-visuals";
import { DRONE_FIELD, type DroneSize, PLAYGROUND_DRONES } from "./layout";

/**
 * Playground drones: an original procedural quad drone (bright hull, dark
 * arms and rotor discs), drawn for all drones with one instanced mesh,
 * plus one instanced mesh for break-apart shards. A hit makes the body glow
 * for a moment; a kill bursts through the shot effects (shot-visuals.ts). Each
 * drone is a target-list entry whose hitbox follows the drawn body (hull
 * ellipsoid, two arm boxes and four rotor discs, tested in the drone's own
 * frame by the registry handle's raycast), so shots and kills use the normal
 * path. A challenge (`TargetCast`) leaves some out and gives the others a seed.
 */

const SIZE_SCALE: Record<DroneSize, number> = { large: 1, small: 0.62 };
/** The hitbox is this much larger than the drawn parts (small, fast targets). */
const HIT_GROW = 1.06;
/** Body-space hit shapes at scale 1 (createDroneGeometry). */
const HULL_CENTER = new THREE.Vector3(0, -0.02, -0.03);
const HULL_RADII = new THREE.Vector3(0.34, 0.19, 0.45);
const ARM_HALF = new THREE.Vector3(0.66, 0.045, 0.06);
const ARM_TO_LOCAL = [Math.PI / 4, -Math.PI / 4].map((angle) => new THREE.Matrix4().makeRotationY(-angle));
const ROTOR_RADIUS = 0.29;
const ROTOR_Y0 = -0.05;
const ROTOR_Y1 = 0.14;
const ROTOR_AT = [[0.46, 0.46], [-0.46, 0.46], [0.46, -0.46], [-0.46, -0.46]] as const;
/** Broad phase: a sphere round every hit shape. */
const BOUND_RADIUS = 0.98;
/** What one sees of it from the side, a little tilted, at scale 1. */
const HALF_SIZE = { width: 0.71, height: 0.34 };
/**
 * Drones are seen against a bright sky, mostly from below: a deep saturated
 * hull and dark arms and rotors keep the outline clear against both blue and
 * cloud. The hull glows a little so its shaded underside keeps the colour.
 */
const HULL_COLOR = "#ff4a0a";
const FRAME_COLOR = "#1b1f25";
const ROTOR_COLOR = "#2b3038";
const HULL_GLOW = 0.28;
/** A hit drone glows this long, fading; mostly the hull, so its shape stays readable. */
const HIT_GLOW_MS = 110;
const SHARDS_PER_DRONE = 10;
const SHARD_LIFE_S = 0.9;
const GRAVITY = 14;

function colored(geometry: THREE.BufferGeometry, color: string) {
  const g = geometry.index ? geometry.toNonIndexed() : geometry;
  if (g !== geometry) geometry.dispose();
  const c = new THREE.Color(color);
  const count = g.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    colors[i * 3] = c.r;
    colors[i * 3 + 1] = c.g;
    colors[i * 3 + 2] = c.b;
  }
  g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  g.deleteAttribute("uv");
  return g;
}

/** The drone body at scale 1 (about 1.3 m across), facing -Z. */
function createDroneGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  const hull = new THREE.SphereGeometry(0.32, 16, 10);
  hull.scale(1, 0.5, 1.25);
  parts.push(colored(hull, HULL_COLOR));
  const belly = new THREE.CylinderGeometry(0.2, 0.26, 0.1, 16);
  belly.translate(0, -0.12, 0);
  parts.push(colored(belly, FRAME_COLOR));
  const eye = new THREE.SphereGeometry(0.09, 12, 8);
  eye.translate(0, 0.02, -0.37);
  parts.push(colored(eye, "#fff3c4"));
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const arm = new THREE.BoxGeometry(1.3, 0.06, 0.09);
    arm.rotateY(angle);
    parts.push(colored(arm, FRAME_COLOR));
  }
  for (const [x, z] of [[0.46, 0.46], [-0.46, 0.46], [0.46, -0.46], [-0.46, -0.46]]) {
    const pod = new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10);
    pod.translate(x, 0.01, z);
    parts.push(colored(pod, FRAME_COLOR));
    const rotor = new THREE.CylinderGeometry(0.27, 0.27, 0.014, 20);
    rotor.translate(x, 0.08, z);
    parts.push(colored(rotor, ROTOR_COLOR));
    const tip = new THREE.SphereGeometry(0.035, 8, 6);
    tip.translate(x, 0.1, z);
    parts.push(colored(tip, HULL_COLOR));
  }
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged!;
}

/** Lit vertex colours that also glow with a share of their own colour, and hot right after a hit (`hitGlow`, 0 to 1). */
function createBodyMaterial() {
  const material = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.5,
    metalness: 0,
    emissive: "#ffffff",
    emissiveIntensity: HULL_GLOW,
  });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nattribute float hitGlow;\nvarying float vHitGlow;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvHitGlow = hitGlow;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying float vHitGlow;")
      .replace(
        "#include <emissivemap_fragment>",
        "totalEmissiveRadiance = totalEmissiveRadiance * vColor.rgb + vec3(1.0, 0.8, 0.5) * vHitGlow * (0.2 + 0.8 * vColor.r);",
      );
  };
  material.customProgramCacheKey = () => "playground-drone";
  return material;
}

type DroneRuntime = {
  id: string;
  sim: DroneSim;
  scale: number;
  alive: boolean;
  hitAt: number;
  lastHp: number;
  /** False: a challenge does without this one. */
  inCast: boolean;
  /** Times it came back since the challenge began, or since loading. */
  lives: number;
  random: RandomSource;
  /** Position drawn last frame (what the player aimed at). */
  shown: THREE.Vector3;
  /** Orientation drawn last frame. */
  shownQuat: THREE.Quaternion;
  /** Orientation drawn this frame (becomes shownQuat next frame). */
  drawnQuat: THREE.Quaternion;
  handle: TargetVisualHandle;
};

type Shard = {
  life: number;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rx: number;
  ry: number;
  spin: number;
};

const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, "YXZ");
const _scale = new THREE.Vector3();
const _oc = new THREE.Vector3();
const _toLocal = new THREE.Matrix4();
const _lo = new THREE.Vector3();
const _ld = new THREE.Vector3();
const _so = new THREE.Vector3();
const _sd = new THREE.Vector3();
const _one = new THREE.Vector3(1, 1, 1);
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

/** Entry t of a ray (dir any length; t in its units) on an axis-aligned box at the origin, or -1. */
function rayBox(o: THREE.Vector3, d: THREE.Vector3, half: THREE.Vector3): number {
  let tmin = -Infinity;
  let tmax = Infinity;
  for (let axis = 0; axis < 3; axis += 1) {
    const oa = o.getComponent(axis);
    const da = d.getComponent(axis);
    const h = half.getComponent(axis);
    if (Math.abs(da) < 1e-12) {
      if (oa < -h || oa > h) return -1;
      continue;
    }
    const t1 = (-h - oa) / da;
    const t2 = (h - oa) / da;
    tmin = Math.max(tmin, Math.min(t1, t2));
    tmax = Math.min(tmax, Math.max(t1, t2));
    if (tmin > tmax) return -1;
  }
  if (tmax < 0) return -1;
  return Math.max(0, tmin);
}

/** Entry t on an upright cylinder (axis +Y through cx, cz; y0..y1), or -1. */
function rayCylinder(o: THREE.Vector3, d: THREE.Vector3, cx: number, cz: number, r: number, y0: number, y1: number): number {
  const ox = o.x - cx;
  const oz = o.z - cz;
  let best = -1;
  const a = d.x * d.x + d.z * d.z;
  if (a > 1e-12) {
    const b = ox * d.x + oz * d.z;
    const c = ox * ox + oz * oz - r * r;
    const h = b * b - a * c;
    if (h >= 0) {
      const t = (-b - Math.sqrt(h)) / a;
      const y = o.y + t * d.y;
      if (t >= 0 && y >= y0 && y <= y1) best = t;
    }
  }
  if (Math.abs(d.y) > 1e-12) {
    for (let cap = 0; cap < 2; cap += 1) {
      const capY = cap === 0 ? y0 : y1;
      const t = (capY - o.y) / d.y;
      if (t < 0 || (best >= 0 && t >= best)) continue;
      const x = ox + t * d.x;
      const z = oz + t * d.z;
      if (x * x + z * z <= r * r) best = t;
    }
  }
  return best;
}

/** Nearest hit t of a body-space ray on the drone's hit shapes (scale 1), or -1. */
function nearer(best: number, t: number) {
  return t >= 0 && (best < 0 || t < best) ? t : best;
}

function rayDroneBody(o: THREE.Vector3, d: THREE.Vector3): number {
  let best = -1;
  // Hull: the ellipsoid as a unit sphere.
  _so.subVectors(o, HULL_CENTER).divide(HULL_RADII);
  _sd.copy(d).divide(HULL_RADII);
  const a = _sd.dot(_sd);
  const b = _so.dot(_sd);
  const c = _so.dot(_so) - 1;
  const h = b * b - a * c;
  if (h >= 0) {
    const t = (-b - Math.sqrt(h)) / a;
    best = nearer(best, t >= 0 ? t : c <= 0 ? 0 : -1);
  }
  for (const toArm of ARM_TO_LOCAL) {
    _so.copy(o).applyMatrix4(toArm);
    _sd.copy(d).transformDirection(toArm).multiplyScalar(d.length());
    best = nearer(best, rayBox(_so, _sd, ARM_HALF));
  }
  for (const [x, z] of ROTOR_AT) best = nearer(best, rayCylinder(o, d, x, z, ROTOR_RADIUS, ROTOR_Y0, ROTOR_Y1));
  return best;
}

function createDroneHandle(drone: Omit<DroneRuntime, "handle">): TargetVisualHandle {
  const root = new THREE.Group();
  const raycast = (ray: THREE.Ray, maxDistance: number, out: TargetRaycastHit) => {
    const scale = drone.scale * HIT_GROW;
    // Broad phase.
    const radius = BOUND_RADIUS * scale;
    _oc.subVectors(ray.origin, drone.shown);
    const bb = _oc.dot(ray.direction);
    if (bb * bb - (_oc.lengthSq() - radius * radius) < 0) return false;
    // The ray in the drawn drone's body frame (uniform scale: t stays in metres).
    _toLocal.compose(drone.shown, drone.shownQuat, _one.setScalar(scale)).invert();
    _lo.copy(ray.origin).applyMatrix4(_toLocal);
    _ld.copy(ray.direction).transformDirection(_toLocal).multiplyScalar(1 / scale);
    const t = rayDroneBody(_lo, _ld);
    if (t < 0 || t > maxDistance) return false;
    out.id = drone.id;
    out.zone = "body";
    out.part = null;
    out.distance = t;
    out.point.copy(ray.direction).multiplyScalar(t).add(ray.origin);
    out.normal.subVectors(out.point, drone.shown).normalize();
    return true;
  };
  return {
    targetId: drone.id,
    root,
    hitboxes: null,
    shootableMeshes: [],
    raycast,
    moved: new THREE.Vector3(),
    middle: drone.shown,
    halfSize: { width: HALF_SIZE.width * drone.scale, height: HALF_SIZE.height * drone.scale },
  };
}

/** A new spot and way for a drone that comes back. */
function beginDroneLife(drone: DroneRuntime, index: number, play: CastPlay | null) {
  drone.random = play ? createRandom(hashSeed(play.seed, index, drone.lives)) : gameRandom;
  drone.hitAt = Number.NEGATIVE_INFINITY;
  respawnDroneSim(drone.sim, DRONE_FIELD.flight, drone.random);
  drone.shown.set(drone.sim.x, drone.sim.y, drone.sim.z);
}

export function PlaygroundDrones({
  kept,
  store,
  reveal,
  visualRegistryRef,
  active,
}: {
  kept: KeptPlay;
  store: TargetStore;
  reveal: number;
  visualRegistryRef?: TargetVisualRegistryRef;
  /** The drone field section is on; off: hidden, not stepped, not hit. */
  active: boolean;
}) {
  const targets = useTargets(store);
  const cast = useTargetCast(store);
  const drones = useMemo<DroneRuntime[]>(() => kept.get("drones", () =>
    PLAYGROUND_DRONES.map((spec) => {
      const base = {
        id: spec.id,
        sim: createDroneSim(spec.path, spec.size, DRONE_FIELD.flight),
        scale: SIZE_SCALE[spec.size],
        alive: true,
        hitAt: Number.NEGATIVE_INFINITY,
        lastHp: spec.hp,
        inCast: true,
        lives: 0,
        random: gameRandom,
        shown: new THREE.Vector3(),
        shownQuat: new THREE.Quaternion(),
        drawnQuat: new THREE.Quaternion(),
      };
      base.shown.set(base.sim.x, base.sim.y, base.sim.z);
      const runtime = base as DroneRuntime;
      runtime.handle = createDroneHandle(base);
      return runtime;
    })), [kept]);
  const shards = useMemo<Shard[]>(
    () => kept.get("drones.shards", () => Array.from({ length: drones.length * SHARDS_PER_DRONE }, () => ({
      life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, spin: 0,
    }))),
    [drones.length, kept],
  );
  const hitGlow = useMemo(() => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(drones.length), 1);
    return attribute.setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  }, [drones.length]);
  const bodyGeometry = useMemo(() => createDroneGeometry().setAttribute("hitGlow", hitGlow), [hitGlow]);
  const bodyMaterial = useMemo(() => createBodyMaterial(), []);
  const shardGeometry = useMemo(() => new THREE.TetrahedronGeometry(0.13), []);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const shardRef = useRef<THREE.InstancedMesh>(null);
  const activeShardsRef = useRef(0);
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  const activeRef = useRef(active);
  activeRef.current = active;

  // Off: hide every hit sphere now (the frame loop below stops running).
  useEffect(() => {
    if (active) return;
    for (const drone of drones) drone.handle.root.visible = false;
  }, [active, drones]);

  useEffect(() => () => {
    bodyGeometry.dispose();
    bodyMaterial.dispose();
    shardGeometry.dispose();
  }, [bodyGeometry, bodyMaterial, shardGeometry]);

  useEffect(() => {
    const registry = visualRegistryRef?.current;
    if (!registry) return;
    for (const drone of drones) registry.set(drone.id, drone.handle);
    return () => {
      for (const drone of drones) {
        if (registry.get(drone.id) === drone.handle) registry.delete(drone.id);
      }
    };
  }, [drones, visualRegistryRef]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    // Dev: scripted tests read where each drone is drawn and how it moves.
    const target = window as unknown as { __playgroundDrones?: unknown };
    target.__playgroundDrones = () =>
      drones.map((drone) => ({
        id: drone.id,
        alive: drone.alive,
        path: drone.sim.path,
        position: drone.shown.toArray(),
        velocity: [drone.sim.vx, drone.sim.vy, drone.sim.vz],
      }));
    // Dev (?hitboxes coverage): the drone's triangles as drawn last frame.
    const triangles = window as unknown as { __droneTriangles?: unknown };
    triangles.__droneTriangles = (id: string) => {
      const drone = drones.find((entry) => entry.id === id);
      if (!drone || !drone.alive) return null;
      const matrix = new THREE.Matrix4().compose(
        drone.shown,
        drone.shownQuat,
        new THREE.Vector3().setScalar(drone.scale),
      );
      const geometry = bodyGeometry.index ? bodyGeometry.toNonIndexed() : bodyGeometry;
      const position = geometry.getAttribute("position");
      const positions = new Float32Array(position.count * 3);
      const v = new THREE.Vector3();
      for (let i = 0; i < position.count; i += 1) {
        v.fromBufferAttribute(position, i).applyMatrix4(matrix);
        positions[i * 3] = v.x;
        positions[i * 3 + 1] = v.y;
        positions[i * 3 + 2] = v.z;
      }
      return {
        mesh: { positions, labels: new Array(position.count / 3).fill("drone") },
        center: drone.shown.toArray(),
        radius: 1.1 * drone.scale,
      };
    };
    return () => {
      delete target.__playgroundDrones;
      delete triangles.__droneTriangles;
    };
  }, [bodyGeometry, drones]);

  // Dev (?behaviour): what is drawn, and the drones from a known start.
  useEffect(() => registerProbeReset("drones", () => {
    drones.forEach((drone, index) => {
      const spec = PLAYGROUND_DRONES[index];
      Object.assign(drone.sim, createDroneSim(spec.path, spec.size, DRONE_FIELD.flight));
      drone.shown.set(drone.sim.x, drone.sim.y, drone.sim.z);
      drone.shownQuat.identity();
      drone.drawnQuat.identity();
      drone.alive = true;
      drone.hitAt = Number.NEGATIVE_INFINITY;
    });
  }), [drones]);
  useEffect(() => registerProbeSource("drones", "all", () => {
    const shard = shards.find((entry) => entry.life > 0);
    return {
      drones: Object.fromEntries(drones.map((drone, index) => [drone.id, {
        shown: drone.shown.toArray(),
        shownQuat: drone.shownQuat.toArray(),
        drawnQuat: drone.drawnQuat.toArray(),
        alive: drone.alive,
        visible: drone.handle.root.visible,
        glow: hitGlow.array[index],
        sinceHit: gameNow() - drone.hitAt,
      }])),
      shard: shard ? [shard.life, shard.x, shard.y, shard.z, shard.rx, shard.ry] : null,
    };
  }), [drones, hitGlow, shards]);

  useEffect(() => {
    const shardMesh = shardRef.current;
    if (shardMesh) {
      const dark = new THREE.Color(FRAME_COLOR);
      const bright = new THREE.Color(HULL_COLOR);
      for (let i = 0; i < shards.length; i += 1) {
        shardMesh.setMatrixAt(i, ZERO_MATRIX);
        shardMesh.setColorAt(i, i % 3 === 0 ? dark : bright);
      }
      shardMesh.instanceMatrix.needsUpdate = true;
      if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;
    }
  }, [shards]);

  // A challenge begins or is over. In a challenge every life has random numbers of
  // its own, so one drone's end does not shift the others.
  const playedRef = useRef<CastPlay | null>(null);
  useEffect(() => {
    const play = cast?.play ?? null;
    const isNew = playedRef.current !== play;
    playedRef.current = play;
    drones.forEach((drone, index) => {
      drone.inCast = !cast || cast.ids.has(drone.id);
      if (!drone.inCast) drone.handle.root.visible = false;
      if (!isNew) return;
      drone.lives = 0;
      beginDroneLife(drone, index, play);
    });
  }, [cast, drones]);

  // Hits, kills and respawns arrive through the shared target list.
  useEffect(() => {
    const now = gameNow();
    for (let index = 0; index < drones.length; index += 1) {
      const drone = drones[index];
      const target = targets.find((entry) => entry.id === drone.id);
      if (!target) continue;
      if (target.disabled && drone.alive) {
        drone.alive = false;
        drone.handle.root.visible = false;
        sharedAudioManager.playPlaygroundCue("droneBreak");
        for (let s = 0; s < SHARDS_PER_DRONE; s += 1) {
          const shard = shards[index * SHARDS_PER_DRONE + s];
          const angle = Math.random() * Math.PI * 2;
          const up = Math.random() * 2 - 0.3;
          const speed = 3 + Math.random() * 4;
          // Already apart in the first frame: the pieces come from all over the body.
          const from = 0.2 + Math.random() * 0.4;
          shard.life = SHARD_LIFE_S * (0.7 + Math.random() * 0.3);
          shard.x = drone.shown.x + Math.cos(angle) * from * drone.scale;
          shard.y = drone.shown.y + up * 0.12 * drone.scale;
          shard.z = drone.shown.z + Math.sin(angle) * from * drone.scale;
          shard.vx = Math.cos(angle) * speed + drone.sim.vx * 0.5;
          shard.vy = up * speed * 0.6;
          shard.vz = Math.sin(angle) * speed + drone.sim.vz * 0.5;
          shard.rx = Math.random() * 6;
          shard.ry = Math.random() * 6;
          shard.spin = 6 + Math.random() * 10;
        }
        activeShardsRef.current = SHARD_LIFE_S + 0.1;
        shotVisuals.breakDrone(drone.shown, drone.scale, now);
      } else if (!target.disabled && !drone.alive) {
        drone.alive = true;
        drone.lives += 1;
        beginDroneLife(drone, index, playedRef.current);
      } else if (target.hp < drone.lastHp) {
        drone.hitAt = now;
      }
      drone.lastHp = target.hp;
    }
  }, [drones, shards, targets]);

  useActorFrame((_, delta, live) => {
    if (!activeRef.current) return;
    const body = bodyRef.current;
    if (!body) return;
    const visible = revealRef.current > 0.01;
    const now = gameNow();
    for (let index = 0; index < drones.length; index += 1) {
      const drone = drones[index];
      const sim = drone.sim;
      // The hit test uses the pose drawn last frame (what the player saw).
      drone.shown.set(sim.x, sim.y, sim.z);
      drone.shownQuat.copy(drone.drawnQuat);
      drone.handle.root.visible = visible && drone.alive && drone.inCast;
      if (!drone.handle.root.visible) {
        body.setMatrixAt(index, ZERO_MATRIX);
        continue;
      }
      if (live) stepDroneSim(sim, delta, DRONE_FIELD.flight, drone.random);
      _position.set(sim.x, sim.y, sim.z);
      drone.handle.moved?.subVectors(_position, drone.shown);
      _euler.set(sim.pitch, sim.yaw, sim.bank);
      _quat.setFromEuler(_euler);
      drone.drawnQuat.copy(_quat);
      _scale.setScalar(drone.scale);
      _matrix.compose(_position, _quat, _scale);
      body.setMatrixAt(index, _matrix);
      const glow = Math.max(0, 1 - Math.max(0, now - drone.hitAt) / HIT_GLOW_MS) ** 2;
      if (hitGlow.array[index] !== glow) {
        hitGlow.array[index] = glow;
        hitGlow.needsUpdate = true;
      }
    }
    body.instanceMatrix.needsUpdate = true;

    const shardMesh = shardRef.current;
    if (shardMesh && activeShardsRef.current > 0) {
      activeShardsRef.current -= delta;
      const step = Math.min(delta, 0.05);
      for (let i = 0; i < shards.length; i += 1) {
        const shard = shards[i];
        if (shard.life <= 0) continue;
        shard.life -= step;
        if (shard.life <= 0) {
          shardMesh.setMatrixAt(i, ZERO_MATRIX);
          continue;
        }
        shard.vy -= GRAVITY * step;
        shard.x += shard.vx * step;
        shard.y = Math.max(0.05, shard.y + shard.vy * step);
        shard.z += shard.vz * step;
        shard.rx += shard.spin * step;
        shard.ry += shard.spin * 0.7 * step;
        _position.set(shard.x, shard.y, shard.z);
        _euler.set(shard.rx, shard.ry, 0);
        _quat.setFromEuler(_euler);
        _scale.setScalar(Math.min(1, shard.life / 0.3));
        _matrix.compose(_position, _quat, _scale);
        shardMesh.setMatrixAt(i, _matrix);
      }
      shardMesh.instanceMatrix.needsUpdate = true;
    }
  }, [drones]);

  return (
    <group name="playground-drones" visible={active}>
      <instancedMesh
        ref={bodyRef}
        args={[bodyGeometry, undefined, drones.length]}
        frustumCulled={false}
      >
        <primitive object={bodyMaterial} attach="material" />
      </instancedMesh>
      <instancedMesh
        ref={shardRef}
        args={[shardGeometry, undefined, shards.length]}
        frustumCulled={false}
      >
        <meshStandardMaterial roughness={0.5} metalness={0.1} />
      </instancedMesh>
    </group>
  );
}
