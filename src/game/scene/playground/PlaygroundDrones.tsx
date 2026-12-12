import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { sharedAudioManager } from "../../Audio";
import type { TargetRaycastHit, TargetVisualHandle, TargetVisualRegistryRef } from "../../target-logic";
import type { TargetState } from "../../types";
import { createDroneSim, type DroneSim, respawnDroneSim, stepDroneSim } from "./drone-flight";
import { DRONE_FIELD, type DroneSize, PLAYGROUND_ACCENTS, PLAYGROUND_DRONES } from "./layout";

/**
 * Playground drones: an original procedural quad drone (bright hull, dark
 * arms, light rotor discs), drawn for all drones with one instanced mesh,
 * plus one instanced white shell for hit flashes and one for break-apart
 * shards. Each drone is a target-list entry with a sphere hitbox (the
 * registry handle's own raycast), so shots and kills use the normal path.
 */

const SIZE_SCALE: Record<DroneSize, number> = { large: 1, small: 0.62 };
/** Hit sphere radius at scale 1 (the hull plus most of the arms). */
const HIT_RADIUS = 0.62;
const FLASH_MS = 90;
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
  parts.push(colored(hull, PLAYGROUND_ACCENTS.drones));
  const belly = new THREE.CylinderGeometry(0.2, 0.26, 0.1, 16);
  belly.translate(0, -0.12, 0);
  parts.push(colored(belly, "#1f2329"));
  const eye = new THREE.SphereGeometry(0.09, 12, 8);
  eye.translate(0, 0.02, -0.37);
  parts.push(colored(eye, "#fff3c4"));
  for (const angle of [Math.PI / 4, -Math.PI / 4]) {
    const arm = new THREE.BoxGeometry(1.3, 0.06, 0.09);
    arm.rotateY(angle);
    parts.push(colored(arm, "#23272e"));
  }
  for (const [x, z] of [[0.46, 0.46], [-0.46, 0.46], [0.46, -0.46], [-0.46, -0.46]]) {
    const pod = new THREE.CylinderGeometry(0.07, 0.07, 0.12, 10);
    pod.translate(x, 0.01, z);
    parts.push(colored(pod, "#23272e"));
    const rotor = new THREE.CylinderGeometry(0.27, 0.27, 0.014, 20);
    rotor.translate(x, 0.08, z);
    parts.push(colored(rotor, "#e4e8ee"));
    const tip = new THREE.SphereGeometry(0.035, 8, 6);
    tip.translate(x, 0.1, z);
    parts.push(colored(tip, PLAYGROUND_ACCENTS.drones));
  }
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged!;
}

type DroneRuntime = {
  id: string;
  sim: DroneSim;
  scale: number;
  alive: boolean;
  flashUntil: number;
  lastHp: number;
  /** Position drawn last frame (what the player aimed at). */
  shown: THREE.Vector3;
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
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);

function createDroneHandle(drone: Omit<DroneRuntime, "handle">): TargetVisualHandle {
  const root = new THREE.Group();
  const raycast = (ray: THREE.Ray, maxDistance: number, out: TargetRaycastHit) => {
    const radius = HIT_RADIUS * drone.scale;
    _oc.subVectors(ray.origin, drone.shown);
    const b = _oc.dot(ray.direction);
    const c = _oc.lengthSq() - radius * radius;
    const disc = b * b - c;
    if (disc < 0) return false;
    let t = -b - Math.sqrt(disc);
    if (t < 0) t = -b + Math.sqrt(disc);
    if (t < 0 || t > maxDistance) return false;
    out.id = drone.id;
    out.zone = "body";
    out.part = null;
    out.distance = t;
    out.point.copy(ray.direction).multiplyScalar(t).add(ray.origin);
    out.normal.subVectors(out.point, drone.shown).normalize();
    return true;
  };
  return { targetId: drone.id, root, hitboxes: null, shootableMeshes: [], raycast };
}

export function PlaygroundDrones({
  targets,
  reveal,
  visualRegistryRef,
  active,
}: {
  targets: readonly TargetState[];
  reveal: number;
  visualRegistryRef?: TargetVisualRegistryRef;
  /** The drone field section is on; off: hidden, not stepped, not hit. */
  active: boolean;
}) {
  const drones = useMemo<DroneRuntime[]>(() =>
    PLAYGROUND_DRONES.map((spec) => {
      const base = {
        id: spec.id,
        sim: createDroneSim(spec.path, spec.size, DRONE_FIELD.flight),
        scale: SIZE_SCALE[spec.size],
        alive: true,
        flashUntil: 0,
        lastHp: spec.hp,
        shown: new THREE.Vector3(),
      };
      base.shown.set(base.sim.x, base.sim.y, base.sim.z);
      const runtime = base as DroneRuntime;
      runtime.handle = createDroneHandle(base);
      return runtime;
    }), []);
  const shards = useMemo<Shard[]>(
    () => Array.from({ length: drones.length * SHARDS_PER_DRONE }, () => ({
      life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, rx: 0, ry: 0, spin: 0,
    })),
    [drones.length],
  );
  const bodyGeometry = useMemo(() => createDroneGeometry(), []);
  const flashGeometry = useMemo(() => new THREE.SphereGeometry(HIT_RADIUS * 0.85, 14, 10), []);
  const shardGeometry = useMemo(() => new THREE.TetrahedronGeometry(0.13), []);
  const bodyRef = useRef<THREE.InstancedMesh>(null);
  const flashRef = useRef<THREE.InstancedMesh>(null);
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
    flashGeometry.dispose();
    shardGeometry.dispose();
  }, [bodyGeometry, flashGeometry, shardGeometry]);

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
    return () => {
      delete target.__playgroundDrones;
    };
  }, [drones]);

  useEffect(() => {
    const shardMesh = shardRef.current;
    if (shardMesh) {
      const dark = new THREE.Color("#23272e");
      const bright = new THREE.Color(PLAYGROUND_ACCENTS.drones);
      for (let i = 0; i < shards.length; i += 1) {
        shardMesh.setMatrixAt(i, ZERO_MATRIX);
        shardMesh.setColorAt(i, i % 3 === 0 ? dark : bright);
      }
      shardMesh.instanceMatrix.needsUpdate = true;
      if (shardMesh.instanceColor) shardMesh.instanceColor.needsUpdate = true;
    }
  }, [shards]);

  // Hits, kills and respawns arrive through the shared target list.
  useEffect(() => {
    const now = performance.now();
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
          shard.life = SHARD_LIFE_S * (0.7 + Math.random() * 0.3);
          shard.x = drone.shown.x;
          shard.y = drone.shown.y;
          shard.z = drone.shown.z;
          shard.vx = Math.cos(angle) * speed + drone.sim.vx * 0.5;
          shard.vy = up * speed * 0.6;
          shard.vz = Math.sin(angle) * speed + drone.sim.vz * 0.5;
          shard.rx = Math.random() * 6;
          shard.ry = Math.random() * 6;
          shard.spin = 6 + Math.random() * 10;
        }
        activeShardsRef.current = SHARD_LIFE_S + 0.1;
        drone.flashUntil = now + FLASH_MS;
      } else if (!target.disabled && !drone.alive) {
        drone.alive = true;
        respawnDroneSim(drone.sim, DRONE_FIELD.flight);
        drone.shown.set(drone.sim.x, drone.sim.y, drone.sim.z);
      } else if (target.hp < drone.lastHp) {
        drone.flashUntil = now + FLASH_MS;
      }
      drone.lastHp = target.hp;
    }
  }, [drones, shards, targets]);

  useFrame((_, delta) => {
    if (!activeRef.current) return;
    const body = bodyRef.current;
    const flash = flashRef.current;
    if (!body || !flash) return;
    const visible = revealRef.current > 0.01;
    const now = performance.now();
    for (let index = 0; index < drones.length; index += 1) {
      const drone = drones[index];
      const sim = drone.sim;
      // The hit test uses the position drawn last frame (what the player saw).
      drone.shown.set(sim.x, sim.y, sim.z);
      drone.handle.root.visible = visible && drone.alive;
      if (!drone.alive || !visible) {
        body.setMatrixAt(index, ZERO_MATRIX);
        if (visible && !drone.alive && now < drone.flashUntil) {
          // Kill flash: a bigger white pop where the drone broke.
          _matrix.makeScale(drone.scale * 1.3, drone.scale * 1.3, drone.scale * 1.3)
            .setPosition(drone.shown);
          flash.setMatrixAt(index, _matrix);
        } else {
          flash.setMatrixAt(index, ZERO_MATRIX);
        }
        continue;
      }
      stepDroneSim(sim, delta, DRONE_FIELD.flight);
      _position.set(sim.x, sim.y, sim.z);
      _euler.set(sim.pitch, sim.yaw, sim.bank);
      _quat.setFromEuler(_euler);
      _scale.setScalar(drone.scale);
      _matrix.compose(_position, _quat, _scale);
      body.setMatrixAt(index, _matrix);
      if (now < drone.flashUntil) {
        _scale.setScalar(drone.scale * 1.05);
        _matrix.compose(_position, _quat, _scale);
        flash.setMatrixAt(index, _matrix);
      } else {
        flash.setMatrixAt(index, ZERO_MATRIX);
      }
    }
    body.instanceMatrix.needsUpdate = true;
    flash.instanceMatrix.needsUpdate = true;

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
  });

  return (
    <group name="playground-drones" visible={active}>
      <instancedMesh
        ref={bodyRef}
        args={[bodyGeometry, undefined, drones.length]}
        frustumCulled={false}
      >
        <meshStandardMaterial vertexColors roughness={0.45} metalness={0.1} />
      </instancedMesh>
      <instancedMesh
        ref={flashRef}
        args={[flashGeometry, undefined, drones.length]}
        frustumCulled={false}
      >
        <meshBasicMaterial color="#ffffff" transparent opacity={0.85} toneMapped={false} />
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
