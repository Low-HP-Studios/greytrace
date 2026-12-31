import * as THREE from "three";
import type { KeptPlay } from "../runtime/kept-play";
import { createPieceGeometry, type DronePiece } from "./drone-shape";

/**
 * What a broken drone falls apart into: its two brackets, its two fans and a few
 * chips of the plates, in the same paint. For the picture only. They leave from
 * where they sat, fall, bounce once or twice and shrink away.
 */

const KINDS: readonly { piece: DronePiece; each: number; speed: number; floor: number }[] = [
  { piece: "bracket", each: 2, speed: 2.4, floor: 0.09 },
  { piece: "fan", each: 2, speed: 3.6, floor: 0.06 },
  { piece: "chip", each: 6, speed: 5.5, floor: 0.02 },
];
const LIFE_S = 1.5;
const SHRINKS_S = 0.25;
const GRAVITY = 12;
const BOUNCE = 0.32;
/** No step is longer than this, or a slow frame throws them through the floor. */
const LONGEST_STEP_S = 0.05;

/** Plain numbers, so they live on in a rebuilt canvas. */
type Flight = {
  life: number;
  x: number; y: number; z: number;
  vx: number; vy: number; vz: number;
  /** How it hung when it broke, and its spin since: axis, angle, radians a second. */
  from: [number, number, number, number];
  ax: number; ay: number; az: number;
  angle: number;
  spin: number;
};

const _matrix = new THREE.Matrix4();
const _place = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _turn = new THREE.Quaternion();
const _axis = new THREE.Vector3();
const _scale = new THREE.Vector3();
/** The left half is the right one, turned over. */
const OVER = new THREE.Quaternion(0, 0, 1, 0);
const NOTHING = new THREE.Matrix4().makeScale(0, 0, 0);

export class DronePieces {
  readonly meshes: readonly THREE.InstancedMesh[];
  private readonly flights: Flight[][];
  private readonly middles: THREE.Vector3[] = [];
  /** Seconds until the last one is gone; -1: nothing left to write. */
  private left = -1;

  constructor(kept: KeptPlay, whole: THREE.BufferGeometry, material: THREE.Material, drones: number) {
    this.flights = kept.get("drones.pieces", () => KINDS.map(({ each }) => Array.from({ length: each * drones }, (): Flight => ({
      life: 0, x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, from: [0, 0, 0, 1], ax: 0, ay: 1, az: 0, angle: 0, spin: 0,
    }))));
    this.meshes = KINDS.map(({ piece, each }) => {
      const { geometry, middle } = createPieceGeometry(whole, piece);
      this.middles.push(middle);
      geometry.setAttribute("hitGlow", new THREE.BufferAttribute(new Float32Array(geometry.getAttribute("position").count), 1));
      const mesh = new THREE.InstancedMesh(geometry, material, each * drones);
      mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
      mesh.frustumCulled = false;
      for (let i = 0; i < mesh.count; i += 1) mesh.setMatrixAt(i, NOTHING);
      return mesh;
    });
    // In a canvas made anew they fly on.
    this.left = Math.max(-1, ...this.flights.flat().map(({ life }) => life));
  }

  /** Drone `index` breaks where it was last drawn; `away`: the way from the shooter, flat. */
  scatter(index: number, middle: THREE.Vector3, quat: THREE.Quaternion, awayX: number, awayZ: number) {
    KINDS.forEach(({ piece, each, speed }, kind) => {
      for (let k = 0; k < each; k += 1) {
        const flight = this.flights[kind][index * each + k];
        const isLeft = k % 2 === 1;
        if (piece === "chip") _place.set(Math.random() - 0.5, Math.random() - 0.5, 0).setLength(0.24);
        else _place.copy(this.middles[kind]);
        if (isLeft) _place.applyQuaternion(OVER);
        _place.applyQuaternion(quat);
        const long = _place.length() || 1;
        const pace = speed * (0.75 + Math.random() * 0.5);
        flight.life = LIFE_S * (0.75 + Math.random() * 0.25);
        flight.x = middle.x + _place.x;
        flight.y = middle.y + _place.y;
        flight.z = middle.z + _place.z;
        flight.vx = (_place.x / long) * pace + awayX * 1.4 + Math.random() - 0.5;
        flight.vy = (_place.y / long) * pace + 0.8 + Math.random() * 1.4;
        flight.vz = (_place.z / long) * pace + awayZ * 1.4 + Math.random() - 0.5;
        _quat.copy(quat);
        if (isLeft) _quat.multiply(OVER);
        flight.from = [_quat.x, _quat.y, _quat.z, _quat.w];
        _axis.randomDirection();
        [flight.ax, flight.ay, flight.az] = [_axis.x, _axis.y, _axis.z];
        flight.angle = 0;
        flight.spin = (piece === "chip" ? 14 : 6) * (0.6 + Math.random() * 0.8);
      }
    });
    this.left = LIFE_S;
  }

  step(delta: number) {
    if (this.left < 0) return;
    this.left -= delta;
    const dt = Math.min(delta, LONGEST_STEP_S);
    for (let kind = 0; kind < KINDS.length; kind += 1) {
      const mesh = this.meshes[kind];
      const { floor } = KINDS[kind];
      const flights = this.flights[kind];
      for (let i = 0; i < flights.length; i += 1) {
        const flight = flights[i];
        if (flight.life <= 0) continue;
        flight.life = this.left < 0 ? 0 : flight.life - dt;
        if (flight.life <= 0) {
          mesh.setMatrixAt(i, NOTHING);
          continue;
        }
        flight.vy -= GRAVITY * dt;
        flight.x += flight.vx * dt;
        flight.y += flight.vy * dt;
        flight.z += flight.vz * dt;
        if (flight.y < floor && flight.vy < 0) {
          flight.y = floor;
          flight.vy *= -BOUNCE;
          flight.vx *= 0.6;
          flight.vz *= 0.6;
          flight.spin *= 0.45;
        }
        flight.angle += flight.spin * dt;
        _turn.setFromAxisAngle(_axis.set(flight.ax, flight.ay, flight.az), flight.angle);
        _quat.fromArray(flight.from).premultiply(_turn);
        _matrix.compose(_place.set(flight.x, flight.y, flight.z), _quat, _scale.setScalar(Math.min(1, flight.life / SHRINKS_S)));
        mesh.setMatrixAt(i, _matrix);
      }
      mesh.instanceMatrix.needsUpdate = true;
    }
  }

  /** The first one in the air, for the behaviour probe. */
  probe() {
    const flight = this.flights.flat().find(({ life }) => life > 0);
    return flight ? [flight.life, flight.x, flight.y, flight.z, flight.angle] : null;
  }

  dispose() {
    for (const mesh of this.meshes) {
      mesh.geometry.dispose();
      mesh.dispose();
    }
  }
}
