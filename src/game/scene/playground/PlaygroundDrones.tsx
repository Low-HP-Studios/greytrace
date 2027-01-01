import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import type { RandomSource } from "../../../sim/contracts";
import { createRandom, hashSeed } from "../../../sim/random";
import { sharedAudioManager } from "../../Audio";
import { gameNow } from "../../game-clock";
import { gameRandom } from "../../game-random";
import { TARGET_HP_BAR_Y, type TargetRaycastHit, type TargetVisualHandle, type TargetVisualRegistryRef } from "../../target-logic";
import { HPBar } from "../../Targets";
import { type CastPlay, type TargetStore, useTargetCast, useTargets } from "../../targets/target-store";
import type { TargetColor } from "../../types";
import { registerProbeReset, registerProbeSource } from "../runtime/behaviour-probe";
import type { KeptPlay } from "../runtime/kept-play";
import { useActorFrame } from "../runtime/range-frame";
import { shotVisuals } from "../runtime/shot-visuals";
import { createDroneSim, type DroneSim, respawnDroneSim, stepDroneSim } from "./drone-flight";
import { createDroneLook } from "./drone-look";
import { DronePieces } from "./drone-pieces";
import { createDroneGeometry, DRONE_BALL, DRONE_HALF_SIZE, DRONE_REACH, DroneBody, type DroneHit } from "./drone-shape";
import { DRONE_PAD, PLAYGROUND_DRONES } from "./layout";

/**
 * The drones of the range: how they fly is in drone-flight.ts, their shape and
 * what a bullet meets in drone-shape.ts, their paint in drone-look.ts. All of
 * them are one instanced mesh. Each is an entry of the target list with a hit
 * test of its own (the handle's `raycast`): the drawn triangles where they were
 * last drawn, the bright ball is the head. A challenge (`TargetCast`) gives each
 * life a seed.
 */

/** A hit drone glows this long, fading. */
const HIT_GLOW_MS = 110;
/** A new one is whole after this long. */
const GROWS_S = 0.12;
/** The health bar stands this far over its middle. */
const BAR_UP = 0.44;

type DroneRuntime = {
  id: string;
  sim: DroneSim;
  alive: boolean;
  hitAt: number;
  lastHp: number;
  /** False: a challenge does without this one. */
  inCast: boolean;
  /** Times it came back since the challenge began, or since loading. */
  lives: number;
  random: RandomSource;
  /** Place and turn as drawn last frame: what the player aimed at. */
  shown: THREE.Vector3;
  shownQuat: THREE.Quaternion;
  /** Turn drawn this frame. */
  drawnQuat: THREE.Quaternion;
  size: DroneSize;
  /** The middle of its ball, as `shown`. */
  ball: THREE.Vector3;
  handle: TargetVisualHandle;
};

/**
 * How large it is drawn. An object of a class, not two numbers in the literal below: there
 * the build took the 0 it starts with for the only value and cut the whole hit test out, so
 * no drone could be shot on the live site (`node scripts/build-kept.mjs` looks for that).
 */
class DroneSize {
  /** Last frame, as `shown`. */
  shown = 0;
  /** This frame. */
  drawn = 0;
}

const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _euler = new THREE.Euler(0, 0, 0, "YXZ");
const _scale = new THREE.Vector3();
const _back = new THREE.Quaternion();
const _from = new THREE.Vector3();
const _way = new THREE.Vector3();
const _hit: DroneHit = { distance: 0, zone: "body", normal: new THREE.Vector3() };
const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);

function createDroneHandle(drone: Omit<DroneRuntime, "handle">, body: () => DroneBody): TargetVisualHandle {
  const raycast = (ray: THREE.Ray, maxDistance: number, out: TargetRaycastHit) => {
    const scale = drone.size.shown;
    if (scale <= 0) return false;
    _from.subVectors(ray.origin, drone.shown);
    const along = _from.dot(ray.direction);
    const reach = DRONE_REACH * scale;
    if (_from.lengthSq() - along * along > reach * reach) return false;
    // The ray in the frame of the drone as it was drawn.
    _back.copy(drone.shownQuat).invert();
    _from.applyQuaternion(_back).divideScalar(scale);
    _way.copy(ray.direction).applyQuaternion(_back);
    if (!body().raycast(_from, _way, maxDistance / scale, _hit)) return false;
    out.id = drone.id;
    out.zone = _hit.zone;
    out.part = null;
    out.distance = _hit.distance * scale;
    out.point.copy(ray.direction).multiplyScalar(out.distance).add(ray.origin);
    out.normal.copy(_hit.normal).applyQuaternion(drone.shownQuat);
    return true;
  };
  return {
    targetId: drone.id,
    root: new THREE.Group(),
    hitboxes: null,
    shootableMeshes: [],
    raycast,
    moved: new THREE.Vector3(),
    middle: drone.shown,
    halfSize: DRONE_HALF_SIZE,
    ball: { middle: drone.ball, radius: DRONE_BALL.radius },
  };
}

/** A new life, near its place. */
function beginDroneLife(drone: DroneRuntime, index: number, play: CastPlay | null) {
  drone.random = play ? createRandom(hashSeed(play.seed, index, drone.lives)) : gameRandom;
  drone.hitAt = Number.NEGATIVE_INFINITY;
  respawnDroneSim(drone.sim, drone.random);
  drone.shown.set(drone.sim.x, drone.sim.y, drone.sim.z);
  // Not to be hit before it was drawn.
  drone.size.shown = drone.size.drawn = 0;
}

export function PlaygroundDrones({
  kept,
  store,
  reveal,
  color,
  visualRegistryRef,
  active,
}: {
  kept: KeptPlay;
  store: TargetStore;
  reveal: number;
  color: TargetColor;
  visualRegistryRef?: TargetVisualRegistryRef;
  /** The drone field section is on; off: hidden, not stepped, not hit. */
  active: boolean;
}) {
  const targets = useTargets(store);
  const cast = useTargetCast(store);
  const geometry = useMemo(() => createDroneGeometry(), []);
  const bodyRef = useRef<DroneBody | null>(null);
  const drones = useMemo<DroneRuntime[]>(() => kept.get("drones", () =>
    PLAYGROUND_DRONES.map((spec) => {
      const base = {
        id: spec.id,
        sim: createDroneSim(spec, DRONE_PAD),
        alive: true,
        hitAt: Number.NEGATIVE_INFINITY,
        lastHp: Number.NEGATIVE_INFINITY,
        inCast: true,
        lives: 0,
        random: gameRandom,
        shown: new THREE.Vector3(),
        shownQuat: new THREE.Quaternion(),
        drawnQuat: new THREE.Quaternion(),
        size: new DroneSize(),
        ball: new THREE.Vector3(),
      };
      base.shown.set(base.sim.x, base.sim.y, base.sim.z);
      const runtime = base as unknown as DroneRuntime;
      runtime.handle = createDroneHandle(runtime, () => (bodyRef.current ??= new DroneBody(geometry)));
      return runtime;
    })), [geometry, kept]);
  const hitGlow = useMemo(() => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(drones.length), 1);
    return attribute.setUsage(THREE.DynamicDrawUsage) as THREE.InstancedBufferAttribute;
  }, [drones.length]);
  const look = useMemo(() => createDroneLook(), []);
  const pieces = useMemo(() => new DronePieces(kept, geometry, look.material, drones.length), [drones.length, geometry, kept, look]);
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const barsRef = useRef<(THREE.Group | null)[]>([]);
  const revealRef = useRef(reveal);
  revealRef.current = reveal;
  const activeRef = useRef(active);
  activeRef.current = active;

  useLayoutEffect(() => {
    geometry.setAttribute("hitGlow", hitGlow);
  }, [geometry, hitGlow]);
  useLayoutEffect(() => look.setColor(color), [color, look]);

  // Off: none can be hit from now on (the frame loop below stops running).
  useEffect(() => {
    if (active) return;
    for (const drone of drones) drone.handle.root.visible = false;
  }, [active, drones]);

  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => look.dispose(), [look]);
  useEffect(() => () => pieces.dispose(), [pieces]);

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
        glides: drone.sim.glides,
        position: drone.shown.toArray(),
        ball: drone.ball.toArray(),
        velocity: [drone.sim.vx, drone.sim.vy, drone.sim.vz],
      }));
    // Dev (?hitboxes coverage): the drone's triangles as drawn last frame.
    const triangles = window as unknown as { __droneTriangles?: unknown };
    triangles.__droneTriangles = (id: string) => {
      const drone = drones.find((entry) => entry.id === id);
      if (!drone || !drone.alive) return null;
      const matrix = new THREE.Matrix4().compose(drone.shown, drone.shownQuat, new THREE.Vector3().setScalar(drone.size.shown));
      const position = geometry.getAttribute("position").clone().applyMatrix4(matrix);
      return {
        mesh: { positions: position.array, labels: new Array(position.count / 3).fill("drone") },
        center: drone.shown.toArray(),
        radius: DRONE_REACH,
      };
    };
    return () => {
      delete target.__playgroundDrones;
      delete triangles.__droneTriangles;
    };
  }, [drones, geometry]);

  // Dev (?behaviour): what is drawn, and the drones from a known start.
  useEffect(() => registerProbeReset("drones", () => {
    drones.forEach((drone, index) => {
      Object.assign(drone.sim, createDroneSim(PLAYGROUND_DRONES[index], DRONE_PAD));
      drone.shown.set(drone.sim.x, drone.sim.y, drone.sim.z);
      drone.shownQuat.identity();
      drone.drawnQuat.identity();
      drone.alive = true;
      drone.hitAt = Number.NEGATIVE_INFINITY;
    });
  }), [drones]);
  useEffect(() => registerProbeSource("drones", "all", () => ({
    drones: Object.fromEntries(drones.map((drone, index) => [drone.id, {
      shown: drone.shown.toArray(),
      shownQuat: drone.shownQuat.toArray(),
      drawnQuat: drone.drawnQuat.toArray(),
      alive: drone.alive,
      visible: drone.handle.root.visible,
      glow: hitGlow.array[index],
      sinceHit: gameNow() - drone.hitAt,
    }])),
    piece: pieces.probe(),
  })), [drones, hitGlow, pieces]);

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
        // Away from the pad it looks at.
        pieces.scatter(index, drone.shown, drone.shownQuat, Math.sin(drone.sim.faces), Math.cos(drone.sim.faces));
        shotVisuals.breakDrone(drone.shown, 0.8, now);
      } else if (!target.disabled && !drone.alive) {
        drone.alive = true;
        drone.lives += 1;
        beginDroneLife(drone, index, playedRef.current);
      } else if (target.hp < drone.lastHp) {
        drone.hitAt = now;
      }
      drone.lastHp = target.hp;
    }
  }, [drones, pieces, targets]);

  useActorFrame((_, delta, live) => {
    if (!activeRef.current) return;
    const mesh = meshRef.current;
    if (!mesh) return;
    const visible = revealRef.current > 0.01;
    const now = gameNow();
    look.turnFans(now / 1000);
    for (let index = 0; index < drones.length; index += 1) {
      const drone = drones[index];
      const { sim } = drone;
      // The hit test uses the pose drawn last frame (what the player saw).
      drone.shown.set(sim.x, sim.y, sim.z);
      drone.shownQuat.copy(drone.drawnQuat);
      drone.size.shown = drone.size.drawn;
      drone.ball.set(0, 0, DRONE_BALL.z).applyQuaternion(drone.shownQuat).add(drone.shown);
      drone.handle.root.visible = visible && drone.alive && drone.inCast;
      if (!drone.handle.root.visible) {
        drone.size.drawn = 0;
        mesh.setMatrixAt(index, NOTHING);
        continue;
      }
      if (live) stepDroneSim(sim, delta);
      _position.set(sim.x, sim.y, sim.z);
      drone.handle.moved?.subVectors(_position, drone.shown);
      drone.drawnQuat.setFromEuler(_euler.set(sim.pitch, sim.yaw, sim.bank));
      drone.size.drawn = Math.min(1, Math.max(0.3, sim.t / GROWS_S));
      _matrix.compose(_position, drone.drawnQuat, _scale.setScalar(drone.size.drawn));
      mesh.setMatrixAt(index, _matrix);
      barsRef.current[index]?.position.set(sim.x, sim.y + BAR_UP - TARGET_HP_BAR_Y, sim.z);
      const glow = Math.max(0, 1 - Math.max(0, now - drone.hitAt) / HIT_GLOW_MS) ** 2;
      if (hitGlow.array[index] !== glow) {
        hitGlow.array[index] = glow;
        hitGlow.needsUpdate = true;
      }
    }
    mesh.instanceMatrix.needsUpdate = true;
    if (live) pieces.step(delta);
  }, [drones, pieces]);

  return (
    <group name="playground-drones" visible={active}>
      <instancedMesh ref={meshRef} args={[geometry, look.material, drones.length]} dispose={null} frustumCulled={false} castShadow />
      {pieces.meshes.map((mesh) => <primitive key={mesh.uuid} object={mesh} />)}
      {drones.map((drone, index) => {
        const target = targets.find(({ id }) => id === drone.id);
        return (
          <group key={drone.id} ref={(group) => { barsRef.current[index] = group; }}>
            {target && active && !target.disabled && reveal >= 0.55 && target.hp < target.maxHp
              ? <HPBar hp={target.hp} maxHp={target.maxHp} />
              : null}
          </group>
        );
      })}
    </group>
  );
}
