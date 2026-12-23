import * as THREE from "three";
import { isReticleObject } from "./gun-rig";

/**
 * Collision shapes for the hands on a gun: small signed distance grids built
 * once from the gun's own triangles, when they are first asked for. They take
 * 30 to 160 ms a gun and only the finger fit reads them, so with that switched
 * off they are never built.
 *
 * How they are made (buildVolumes):
 * - Regions. The body gets one grid round the grip (from behind the grip to
 *   past the magazine well and ejection port, the whole height of the gun:
 *   grip, trigger guard, frame, receiver sides, charging handle, bolt), and,
 *   when socket_hand_l sits forward of that, a second one round it (handguard,
 *   pump tube, fore grip). Moving parts a hand holds (part_pump, part_mag,
 *   part_cylinder) get their own grid in their own node's frame, so it rides
 *   the part (the Breach's pump, a magazine in the reload hand, the swung-out
 *   cylinder). Other small parts (trigger, bolt, cover, sights) go into the
 *   body grid at rest.
 * - Inside / outside. The meshes are split into connected pieces (the gun
 *   generator joins closed primitives: prisms, lofts, lathes, booleans). For
 *   every grid column along the gun's left-right axis the triangles of each
 *   piece are crossed and the parity of the crossings fills the voxels inside
 *   that piece; the pieces are OR-ed, so overlapping primitives stay solid.
 * - Distance. A separable exact Euclidean distance transform (Felzenszwalb)
 *   to the nearest inside voxel, and from inside to the nearest outside voxel,
 *   gives a signed distance at every voxel centre (surface half way between).
 *   Lookups are trilinear: about 1 mm accurate at the 2 mm cell.
 *
 * Per frame a lookup is a matrix transform and eight reads; no mesh raycasts.
 */
export type SdfVolume = {
  name: string;
  /** The grid lives in this node's frame (the gun root, or a moving part). */
  node: THREE.Object3D;
  /** Centre of voxel (0, 0, 0) in the node frame, and the cell size (metres). */
  originX: number;
  originY: number;
  originZ: number;
  cell: number;
  nx: number;
  ny: number;
  nz: number;
  /** Signed distance at the voxel centres (negative inside), SDF_UNIT metres per step. */
  data: Int16Array;
  /** World -> node frame this frame (prepareGunCollision), and node -> world length scale. */
  inverse: THREE.Matrix4;
  scale: number;
  /** The grid's bounding sphere (node frame centre and radius), and this frame's world centre. */
  centre: THREE.Vector3;
  radius: number;
  worldCentre: THREE.Vector3;
  /** Looked up this frame (focusGunCollision). */
  active: boolean;
};

export type GunCollision = {
  /** Built on the first read. */
  readonly volumes: SdfVolume[];
  /** The gun's root (its frame carries the hands' smoothed offsets). */
  root: THREE.Object3D;
  /**
   * The strong hand's fingers wrap a slim grip close round the knuckles (the
   * pistols): the finger fit's palm contact then also keeps the middle to
   * pinky fingers' first phalanges out of the gun, which curling cannot clear.
   */
  wrapGrip: boolean;
  /**
   * The strong thumb lies forward along the left of the frame (thumbs
   * forward), not up over the back of the grip, where an aimed gun's rear
   * sight brings it to the eye, nor across a long gun's receiver: it points
   * along the barrel, this far down per unit forward (0: the clips' thumb).
   */
  thumbForward: number;
  /**
   * The strong hand's grip turn on this gun (stances.ts gripTurn, as held by
   * the stance) undone, in the gun root's frame: the trigger finger's rest
   * line (bind pose, the base grip) turned by it stays where it lies on the
   * gun in the base grip. Identity for the base grip (pistols).
   */
  gripUnturn: THREE.Quaternion;
  /** Build time, ms (dev diagnostics); 0 until the grids exist. */
  buildMs: number;
};

const SDF_UNIT = 1e-4;
const CELL = 0.002;
/** Free space kept round the geometry inside each grid. */
const MARGIN = 0.016;
/** Returned for points outside every grid (metres): at least this far from the gun. */
export const SDF_FAR = MARGIN;
/** Body grid round the grip: from this far behind the grip origin ... */
const GRIP_BACK = 0.09;
/** ... to this far forward (or past the magazine well / ejection port). */
const GRIP_FORWARD = 0.21;
const MAG_REACH = 0.07;
/** Hand grid round socket_hand_l: along the barrel, below and above. */
const FORE_HALF_LENGTH = 0.11;
const FORE_BELOW = 0.11;
const FORE_ABOVE = 0.08;
/** Sideways the grids never reach further than this from the bore line. */
const MAX_HALF_WIDTH = 0.06;
/** Moving parts with a grid of their own. */
const OWN_GRID_PARTS = ["part_pump", "part_mag", "part_cylinder"];

type Box = { min: THREE.Vector3; max: THREE.Vector3 };

type MeshEntry = { mesh: THREE.Mesh; toFrame: THREE.Matrix4 };

function isUnder(object: THREE.Object3D, ancestor: THREE.Object3D) {
  for (let node: THREE.Object3D | null = object; node; node = node.parent) {
    if (node === ancestor) return true;
  }
  return false;
}

function isShown(object: THREE.Object3D, root: THREE.Object3D) {
  for (let node: THREE.Object3D | null = object; node && node !== root.parent; node = node.parent) {
    if (!node.visible) return false;
  }
  return true;
}

/** Meshes under `root` (minus `skip` subtrees) with their transforms into `frame`. */
function collectMeshes(root: THREE.Object3D, frame: THREE.Object3D, skip: THREE.Object3D[]): MeshEntry[] {
  const frameInverse = frame.matrixWorld.clone().invert();
  const out: MeshEntry[] = [];
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.geometry?.attributes.position) return;
    if (isReticleObject(mesh) || !isShown(mesh, root)) return;
    if (skip.some((node) => isUnder(mesh, node))) return;
    out.push({ mesh, toFrame: frameInverse.clone().multiply(mesh.matrixWorld) });
  });
  return out;
}

function boundsOf(entries: MeshEntry[]): Box | null {
  const box = new THREE.Box3();
  const v = new THREE.Vector3();
  for (const { mesh, toFrame } of entries) {
    const position = mesh.geometry.attributes.position;
    for (let i = 0; i < position.count; i += 1) {
      box.expandByPoint(v.fromBufferAttribute(position, i).applyMatrix4(toFrame));
    }
  }
  return box.isEmpty() ? null : { min: box.min, max: box.max };
}

/** Triangles in the frame, as flat xyz triples, and a piece id per triangle (connected parts). */
function trianglesOf(entries: MeshEntry[]) {
  const coords: number[] = [];
  const pieces: number[] = [];
  const v = new THREE.Vector3();
  let pieceBase = 0;
  for (const { mesh, toFrame } of entries) {
    const position = mesh.geometry.attributes.position;
    const index = mesh.geometry.index;
    // Weld split vertices (normals, UV seams) by position, then join triangles into pieces.
    const weld = new Map<string, number>();
    const ids = new Int32Array(position.count);
    for (let i = 0; i < position.count; i += 1) {
      const key = `${Math.round(position.getX(i) * 1e5)},${Math.round(position.getY(i) * 1e5)},${Math.round(position.getZ(i) * 1e5)}`;
      let id = weld.get(key);
      if (id === undefined) {
        id = weld.size;
        weld.set(key, id);
      }
      ids[i] = id;
    }
    const parent = new Int32Array(weld.size);
    for (let i = 0; i < parent.length; i += 1) parent[i] = i;
    const find = (a: number) => {
      while (parent[a] !== a) {
        parent[a] = parent[parent[a]];
        a = parent[a];
      }
      return a;
    };
    const triCount = index ? index.count / 3 : position.count / 3;
    const corner = (t: number, c: number) => (index ? index.getX(t * 3 + c) : t * 3 + c);
    for (let t = 0; t < triCount; t += 1) {
      const a = find(ids[corner(t, 0)]);
      const b = find(ids[corner(t, 1)]);
      const c = find(ids[corner(t, 2)]);
      parent[b] = a;
      parent[find(c)] = a;
    }
    const pieceOf = new Map<number, number>();
    for (let t = 0; t < triCount; t += 1) {
      const rootId = find(ids[corner(t, 0)]);
      let piece = pieceOf.get(rootId);
      if (piece === undefined) {
        piece = pieceBase + pieceOf.size;
        pieceOf.set(rootId, piece);
      }
      pieces.push(piece);
      for (let c = 0; c < 3; c += 1) {
        v.fromBufferAttribute(position, corner(t, c)).applyMatrix4(toFrame);
        coords.push(v.x, v.y, v.z);
      }
    }
    pieceBase += pieceOf.size;
  }
  return { coords, pieces };
}

/** Voxel centres inside the solid (1) or not (0), by per-piece crossing parity along x. */
function voxelize(
  coords: number[],
  pieces: number[],
  ox: number,
  oy: number,
  oz: number,
  cell: number,
  nx: number,
  ny: number,
  nz: number,
): Uint8Array {
  const inside = new Uint8Array(nx * ny * nz);
  // Crossings per (y, z) column: [piece, x, piece, x, ...].
  const columns: (number[] | undefined)[] = new Array(ny * nz);
  // Off-grid nudge, so a column never runs exactly through an edge or vertex.
  const jy = cell * 0.0123457;
  const jz = cell * 0.0234568;
  const triCount = pieces.length;
  for (let t = 0; t < triCount; t += 1) {
    const o = t * 9;
    const ax = coords[o], ay = coords[o + 1], az = coords[o + 2];
    const bx = coords[o + 3], by = coords[o + 4], bz = coords[o + 5];
    const cx = coords[o + 6], cy = coords[o + 7], cz = coords[o + 8];
    const det = (by - ay) * (cz - az) - (cy - ay) * (bz - az);
    if (Math.abs(det) < 1e-14) continue;
    const j0 = Math.max(0, Math.ceil((Math.min(ay, by, cy) - oy - jy) / cell));
    const j1 = Math.min(ny - 1, Math.floor((Math.max(ay, by, cy) - oy - jy) / cell));
    const k0 = Math.max(0, Math.ceil((Math.min(az, bz, cz) - oz - jz) / cell));
    const k1 = Math.min(nz - 1, Math.floor((Math.max(az, bz, cz) - oz - jz) / cell));
    for (let k = k0; k <= k1; k += 1) {
      const pz = oz + k * cell + jz;
      for (let j = j0; j <= j1; j += 1) {
        const py = oy + j * cell + jy;
        const u = ((by - py) * (cz - pz) - (cy - py) * (bz - pz)) / det;
        if (u < 0) continue;
        const v = ((cy - py) * (az - pz) - (ay - py) * (cz - pz)) / det;
        if (v < 0 || u + v > 1) continue;
        const x = u * ax + v * bx + (1 - u - v) * cx;
        const col = j + k * ny;
        (columns[col] ??= []).push(pieces[t], x);
      }
    }
  }
  const order: number[] = [];
  for (let col = 0; col < columns.length; col += 1) {
    const list = columns[col];
    if (!list) continue;
    const count = list.length / 2;
    order.length = count;
    for (let i = 0; i < count; i += 1) order[i] = i;
    order.sort((a, b) => list[a * 2] - list[b * 2] || list[a * 2 + 1] - list[b * 2 + 1]);
    const base = (col % ny) * nx + Math.floor(col / ny) * nx * ny;
    let start = 0;
    while (start < count) {
      const piece = list[order[start] * 2];
      let end = start;
      while (end < count && list[order[end] * 2] === piece) end += 1;
      // An odd count: an open piece or a grazing column; leave it out.
      if ((end - start) % 2 === 0) {
        for (let m = start; m < end; m += 2) {
          const xa = list[order[m] * 2 + 1];
          const xb = list[order[m + 1] * 2 + 1];
          const i0 = Math.max(0, Math.ceil((xa - ox) / cell));
          const i1 = Math.min(nx - 1, Math.floor((xb - ox) / cell));
          for (let i = i0; i <= i1; i += 1) inside[base + i] = 1;
        }
      }
      start = end;
    }
  }
  return inside;
}

const BIG = 1e10;

/** Felzenszwalb & Huttenlocher 1D squared distance transform of f (in place via out). */
function edt1d(f: Float32Array, n: number, out: Float32Array, v: Int32Array, z: Float32Array) {
  let k = 0;
  v[0] = 0;
  z[0] = -BIG;
  z[1] = BIG;
  for (let q = 1; q < n; q += 1) {
    let s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    while (s <= z[k]) {
      k -= 1;
      s = ((f[q] + q * q) - (f[v[k]] + v[k] * v[k])) / (2 * q - 2 * v[k]);
    }
    k += 1;
    v[k] = q;
    z[k] = s;
    z[k + 1] = BIG;
  }
  k = 0;
  for (let q = 0; q < n; q += 1) {
    while (z[k + 1] < q) k += 1;
    const d = q - v[k];
    out[q] = d * d + f[v[k]];
  }
}

/** Squared distance (voxels) from every voxel to the nearest voxel with inside === want. */
function edt3d(inside: Uint8Array, want: number, nx: number, ny: number, nz: number): Float32Array {
  const grid = new Float32Array(nx * ny * nz);
  for (let i = 0; i < grid.length; i += 1) grid[i] = inside[i] === want ? 0 : BIG;
  const n = Math.max(nx, ny, nz);
  const f = new Float32Array(n);
  const out = new Float32Array(n);
  const v = new Int32Array(n);
  const z = new Float32Array(n + 1);
  const pass = (count: number, stride: number, starts: (emit: (s: number) => void) => void) => {
    starts((s) => {
      for (let q = 0; q < count; q += 1) f[q] = grid[s + q * stride];
      edt1d(f, count, out, v, z);
      for (let q = 0; q < count; q += 1) grid[s + q * stride] = out[q];
    });
  };
  pass(nx, 1, (emit) => {
    for (let k = 0; k < nz; k += 1) for (let j = 0; j < ny; j += 1) emit(j * nx + k * nx * ny);
  });
  pass(ny, nx, (emit) => {
    for (let k = 0; k < nz; k += 1) for (let i = 0; i < nx; i += 1) emit(i + k * nx * ny);
  });
  pass(nz, nx * ny, (emit) => {
    for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) emit(i + j * nx);
  });
  return grid;
}

function buildVolume(name: string, node: THREE.Object3D, entries: MeshEntry[], region: Box): SdfVolume | null {
  if (entries.length === 0) return null;
  const nx = Math.max(2, Math.ceil((region.max.x - region.min.x) / CELL) + 1);
  const ny = Math.max(2, Math.ceil((region.max.y - region.min.y) / CELL) + 1);
  const nz = Math.max(2, Math.ceil((region.max.z - region.min.z) / CELL) + 1);
  const { coords, pieces } = trianglesOf(entries);
  const inside = voxelize(coords, pieces, region.min.x, region.min.y, region.min.z, CELL, nx, ny, nz);
  let solid = 0;
  for (let i = 0; i < inside.length; i += 1) solid += inside[i];
  if (solid === 0) return null;
  const toInside = edt3d(inside, 1, nx, ny, nz);
  const toOutside = edt3d(inside, 0, nx, ny, nz);
  const data = new Int16Array(inside.length);
  const scale = CELL / SDF_UNIT;
  for (let i = 0; i < data.length; i += 1) {
    const d = inside[i]
      ? -(Math.sqrt(toOutside[i]) - 0.5)
      : Math.sqrt(toInside[i]) - 0.5;
    data[i] = Math.max(-32000, Math.min(32000, Math.round(d * scale)));
  }
  return {
    name,
    node,
    originX: region.min.x,
    originY: region.min.y,
    originZ: region.min.z,
    cell: CELL,
    nx,
    ny,
    nz,
    data,
    inverse: new THREE.Matrix4(),
    scale: 1,
    centre: new THREE.Vector3().addVectors(region.min, region.max).multiplyScalar(0.5),
    radius: region.min.distanceTo(region.max) * 0.5,
    worldCentre: new THREE.Vector3(),
    active: true,
  };
}

function clampRegion(region: Box, bounds: Box): Box | null {
  const min = region.min.clone().max(bounds.min.clone().subScalar(MARGIN));
  const max = region.max.clone().min(bounds.max.clone().addScalar(MARGIN));
  min.x = Math.max(min.x, -MAX_HALF_WIDTH);
  max.x = Math.min(max.x, MAX_HALF_WIDTH);
  if (min.x >= max.x || min.y >= max.y || min.z >= max.z) return null;
  return { min, max };
}

type HandSockets = {
  handL: THREE.Vector3 | null;
  mag: THREE.Vector3 | null;
  eject: THREE.Vector3 | null;
};

/** The hand collision of a gun rig (GLB frame: grip at the origin, barrel +Z, top +Y). */
export function createGunCollision(root: THREE.Object3D, sockets: HandSockets): GunCollision {
  let volumes: SdfVolume[] | null = null;
  const collision: GunCollision = {
    get volumes() {
      if (!volumes) {
        // eslint-disable-next-line no-restricted-properties -- real time: cost timer
        const started = performance.now();
        volumes = buildVolumes(root, sockets);
        // eslint-disable-next-line no-restricted-properties -- real time: cost timer
        collision.buildMs = performance.now() - started;
      }
      return volumes;
    },
    root,
    wrapGrip: false,
    thumbForward: 0,
    gripUnturn: new THREE.Quaternion(),
    buildMs: 0,
  };
  return collision;
}

function buildVolumes(root: THREE.Object3D, sockets: HandSockets): SdfVolume[] {
  root.updateMatrixWorld(true);
  const volumes: SdfVolume[] = [];
  const ownParts = OWN_GRID_PARTS
    .map((name) => root.getObjectByName(name))
    .filter((node): node is THREE.Object3D => !!node);

  const body = collectMeshes(root, root, ownParts);
  const bounds = boundsOf(body);
  if (bounds) {
    let back = -GRIP_BACK;
    let forward = GRIP_FORWARD;
    for (const socket of [sockets.mag, sockets.eject]) {
      if (!socket) continue;
      back = Math.min(back, socket.z - MAG_REACH);
      forward = Math.max(forward, socket.z + MAG_REACH);
    }
    const grip = clampRegion({
      min: new THREE.Vector3(-Infinity, -Infinity, back),
      max: new THREE.Vector3(Infinity, Infinity, forward),
    }, bounds);
    const gripVolume = grip && buildVolume("grip", root, body, grip);
    if (gripVolume) volumes.push(gripVolume);
    const hand = sockets.handL;
    if (hand && hand.z + FORE_HALF_LENGTH > forward) {
      const fore = clampRegion({
        min: new THREE.Vector3(-Infinity, hand.y - FORE_BELOW, Math.max(hand.z - FORE_HALF_LENGTH, forward - 0.02)),
        max: new THREE.Vector3(Infinity, hand.y + FORE_ABOVE, hand.z + FORE_HALF_LENGTH),
      }, bounds);
      const foreVolume = fore && buildVolume("fore", root, body, fore);
      if (foreVolume) volumes.push(foreVolume);
    }
  }
  for (const part of ownParts) {
    const entries = collectMeshes(part, part, []);
    const partBounds = boundsOf(entries);
    if (!partBounds) continue;
    const region = clampRegion({
      min: new THREE.Vector3(-Infinity, -Infinity, -Infinity),
      max: new THREE.Vector3(Infinity, Infinity, Infinity),
    }, partBounds);
    const volume = region && buildVolume(part.name, part, entries, region);
    if (volume) volumes.push(volume);
  }
  return volumes;
}

const _scaleProbe = new THREE.Vector3();

/** Lookup count (diagnostics: finger-fit reports it per frame). */
export const gunCollisionStats = { lookups: 0 };

/** Caches each grid's world -> node transform for this frame. Call once per frame before lookups. */
export function prepareGunCollision(collision: GunCollision) {
  for (const volume of collision.volumes) {
    prepareVolume(volume);
    volume.active = true;
  }
}

/** One grid's world -> node transform for this frame (its node moved since prepareGunCollision). */
export function prepareVolume(volume: SdfVolume) {
  volume.inverse.copy(volume.node.matrixWorld).invert();
  volume.scale = _scaleProbe.setFromMatrixColumn(volume.node.matrixWorld, 0).length();
  volume.worldCentre.copy(volume.centre).applyMatrix4(volume.node.matrixWorld);
}

/**
 * Looks up only the grids within `radius` of `centre` (world) until the next
 * call: a hand's lookups skip the grids at the other end of the gun.
 */
export function focusGunCollision(collision: GunCollision, centre: THREE.Vector3, radius: number) {
  for (const volume of collision.volumes) {
    volume.active = volume.worldCentre.distanceTo(centre) < radius + volume.radius * volume.scale;
  }
}

/**
 * Signed distance (metres, negative inside) from a world point to the gun,
 * SDF_FAR outside every grid. prepareGunCollision must have run this frame.
 */
export function gunDistance(collision: GunCollision, x: number, y: number, z: number): number {
  gunCollisionStats.lookups += 1;
  let best = SDF_FAR;
  const volumes = collision.volumes;
  for (let v = 0; v < volumes.length; v += 1) {
    const volume = volumes[v];
    if (!volume.active) continue;
    const dist = volumeDistance(volume, x, y, z);
    if (dist < best) best = dist;
  }
  return best;
}

/** Signed distance (metres) from a world point to one grid's solid, SDF_FAR outside the grid. */
export function volumeDistance(volume: SdfVolume, x: number, y: number, z: number): number {
  const e = volume.inverse.elements;
  const lx = e[0] * x + e[4] * y + e[8] * z + e[12];
  const ly = e[1] * x + e[5] * y + e[9] * z + e[13];
  const lz = e[2] * x + e[6] * y + e[10] * z + e[14];
  const fx = (lx - volume.originX) / volume.cell;
  const fy = (ly - volume.originY) / volume.cell;
  const fz = (lz - volume.originZ) / volume.cell;
  const { nx, ny, nz } = volume;
  if (!(fx >= 0 && fy >= 0 && fz >= 0 && fx <= nx - 1 && fy <= ny - 1 && fz <= nz - 1)) return SDF_FAR;
  const i = Math.min(Math.floor(fx), nx - 2);
  const j = Math.min(Math.floor(fy), ny - 2);
  const k = Math.min(Math.floor(fz), nz - 2);
  const tx = fx - i;
  const ty = fy - j;
  const tz = fz - k;
  const d = volume.data;
  const sy = nx;
  const sz = nx * ny;
  const o = i + j * sy + k * sz;
  const c00 = d[o] + (d[o + 1] - d[o]) * tx;
  const c10 = d[o + sy] + (d[o + sy + 1] - d[o + sy]) * tx;
  const c01 = d[o + sz] + (d[o + sz + 1] - d[o + sz]) * tx;
  const c11 = d[o + sy + sz] + (d[o + sy + sz + 1] - d[o + sy + sz]) * tx;
  const c0 = c00 + (c10 - c00) * ty;
  const c1 = c01 + (c11 - c01) * ty;
  return (c0 + (c1 - c0) * tz) * SDF_UNIT * volume.scale;
}
