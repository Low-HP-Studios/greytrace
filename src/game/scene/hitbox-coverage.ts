import * as THREE from "three";

/**
 * Dev-only hitbox coverage check (?hitboxes): compares a target's hit test
 * with its drawn triangles from many view directions.
 *
 * For each view the posed triangles are rasterised from a camera at `dist`
 * metres (a z-buffer with one cell per `cell` metres at the target), which
 * gives the visible mesh part under every cell. One ray per cell then runs
 * the hit test. Per mesh part it counts the cells where the mesh is visible,
 * where the hit test missed, and where it hit the wrong damage zone; per
 * hit-test part it counts cells hit where no mesh is drawn (over-coverage).
 */

export type CoverageView = {
  /** Degrees around the target from its front (90: its left side). */
  az: number;
  /** Degrees above the horizontal. */
  el: number;
  dist: number;
};

export type CoverageMesh = {
  /** World positions, 9 floats per triangle. */
  positions: Float32Array;
  /** Part label per triangle. */
  labels: string[];
};

export type CoveragePartStats = { mesh: number; miss: number; wrongZone: number };

export type CoverageResult = {
  cells: number;
  mesh: number;
  miss: number;
  wrongZone: number;
  over: number;
  parts: Record<string, CoveragePartStats>;
  /** Hit-test cells with no mesh behind them, per hit-test part. */
  overParts: Record<string, number>;
  /** Cells hit per hit-test part (mesh or not). */
  hitParts: Record<string, number>;
  /** Wrong-zone cells by "mesh part>hit part". */
  confusion: Record<string, number>;
};

export function emptyCoverage(): CoverageResult {
  return { cells: 0, mesh: 0, miss: 0, wrongZone: 0, over: 0, parts: {}, overParts: {}, hitParts: {}, confusion: {} };
}

const _cam = new THREE.Vector3();
const _f = new THREE.Vector3();
const _r = new THREE.Vector3();
const _u = new THREE.Vector3();
const _p = new THREE.Vector3();
const _up = new THREE.Vector3(0, 1, 0);
const _ray = new THREE.Ray();

/**
 * Adds one view's counts to `out`. `front` is the target's facing direction
 * (horizontal unit vector); `hit` returns the hit part label or null;
 * `zoneOf` maps a part label to its damage zone.
 */
export function addCoverageView(
  out: CoverageResult,
  mesh: CoverageMesh,
  center: THREE.Vector3,
  radius: number,
  front: THREE.Vector3,
  view: CoverageView,
  cell: number,
  hit: (ray: THREE.Ray) => string | null,
  zoneOf: (label: string) => string,
) {
  const az = THREE.MathUtils.degToRad(view.az);
  const el = THREE.MathUtils.degToRad(view.el);
  // Direction from the target to the camera.
  const fx = front.x * Math.cos(az) - front.z * Math.sin(az);
  const fz = front.x * Math.sin(az) + front.z * Math.cos(az);
  _p.set(fx * Math.cos(el), Math.sin(el), fz * Math.cos(el)).normalize();
  _cam.copy(center).addScaledVector(_p, view.dist);
  _f.copy(_p).negate();
  _r.crossVectors(_f, _up);
  if (_r.lengthSq() < 1e-8) _r.set(1, 0, 0);
  _r.normalize();
  _u.crossVectors(_r, _f).normalize();

  const half = Math.ceil(radius / cell);
  const size = half * 2;
  const scale = view.dist / cell;
  const depth = new Float32Array(size * size).fill(Infinity);
  const owner = new Int32Array(size * size).fill(-1);
  const pos = mesh.positions;
  const sx = [0, 0, 0];
  const sy = [0, 0, 0];
  const iz = [0, 0, 0];
  const triangles = pos.length / 9;
  for (let t = 0; t < triangles; t += 1) {
    let behind = false;
    for (let k = 0; k < 3; k += 1) {
      const o = t * 9 + k * 3;
      _p.set(pos[o] - _cam.x, pos[o + 1] - _cam.y, pos[o + 2] - _cam.z);
      const z = _p.dot(_f);
      if (z < 0.05) behind = true;
      sx[k] = (_p.dot(_r) / z) * scale + half;
      sy[k] = (_p.dot(_u) / z) * scale + half;
      iz[k] = 1 / z;
    }
    if (behind) continue;
    const area = (sx[1] - sx[0]) * (sy[2] - sy[0]) - (sx[2] - sx[0]) * (sy[1] - sy[0]);
    if (Math.abs(area) < 1e-12) continue;
    const x0 = Math.max(0, Math.floor(Math.min(sx[0], sx[1], sx[2])));
    const x1 = Math.min(size - 1, Math.ceil(Math.max(sx[0], sx[1], sx[2])));
    const y0 = Math.max(0, Math.floor(Math.min(sy[0], sy[1], sy[2])));
    const y1 = Math.min(size - 1, Math.ceil(Math.max(sy[0], sy[1], sy[2])));
    for (let y = y0; y <= y1; y += 1) {
      const py = y + 0.5;
      for (let x = x0; x <= x1; x += 1) {
        const px = x + 0.5;
        const w0 = ((sx[1] - px) * (sy[2] - py) - (sx[2] - px) * (sy[1] - py)) / area;
        const w1 = ((sx[2] - px) * (sy[0] - py) - (sx[0] - px) * (sy[2] - py)) / area;
        const w2 = 1 - w0 - w1;
        if (w0 < 0 || w1 < 0 || w2 < 0) continue;
        const d = 1 / (w0 * iz[0] + w1 * iz[1] + w2 * iz[2]);
        const index = y * size + x;
        if (d < depth[index]) {
          depth[index] = d;
          owner[index] = t;
        }
      }
    }
  }

  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const index = y * size + x;
      const meshTri = owner[index];
      _ray.origin.copy(_cam);
      _ray.direction.copy(_f)
        .addScaledVector(_r, (x + 0.5 - half) / scale)
        .addScaledVector(_u, (y + 0.5 - half) / scale)
        .normalize();
      const got = hit(_ray);
      out.cells += 1;
      if (got) out.hitParts[got] = (out.hitParts[got] ?? 0) + 1;
      if (meshTri >= 0) {
        const label = mesh.labels[meshTri];
        const stats = (out.parts[label] ??= { mesh: 0, miss: 0, wrongZone: 0 });
        stats.mesh += 1;
        out.mesh += 1;
        if (!got) {
          stats.miss += 1;
          out.miss += 1;
        } else if (zoneOf(got) !== zoneOf(label)) {
          stats.wrongZone += 1;
          out.wrongZone += 1;
          const pair = `${label}>${got}`;
          out.confusion[pair] = (out.confusion[pair] ?? 0) + 1;
        }
      } else if (got) {
        out.over += 1;
        out.overParts[got] = (out.overParts[got] ?? 0) + 1;
      }
    }
  }
}

/** The posed triangles of a character's skinned meshes, labelled by part. */
export function bakeSkinnedTriangles(
  meshes: readonly THREE.Mesh[],
  partOfBone: (bone: THREE.Object3D) => string | null,
): CoverageMesh {
  const positions: number[] = [];
  const labels: string[] = [];
  const v = new THREE.Vector3();
  for (const mesh of meshes) {
    if (!mesh.visible) continue;
    const geometry = mesh.geometry;
    const position = geometry.getAttribute("position");
    if (!position) continue;
    const skinned = (mesh as THREE.SkinnedMesh).isSkinnedMesh ? (mesh as THREE.SkinnedMesh) : null;
    const skinIndex = geometry.getAttribute("skinIndex");
    const skinWeight = geometry.getAttribute("skinWeight");
    mesh.updateWorldMatrix(true, false);
    const world = new Float32Array(position.count * 3);
    const vertexPart: Array<string | null> = new Array(position.count);
    for (let i = 0; i < position.count; i += 1) {
      if (skinned) skinned.getVertexPosition(i, v);
      else v.fromBufferAttribute(position, i);
      v.applyMatrix4(mesh.matrixWorld);
      world[i * 3] = v.x;
      world[i * 3 + 1] = v.y;
      world[i * 3 + 2] = v.z;
      let part: string | null = null;
      if (skinned && skinIndex && skinWeight) {
        let best = -1;
        let joint = 0;
        for (let k = 0; k < skinIndex.itemSize; k += 1) {
          const weight = skinWeight.getComponent(i, k);
          if (weight > best) {
            best = weight;
            joint = skinIndex.getComponent(i, k);
          }
        }
        const bone = skinned.skeleton.bones[joint];
        part = bone ? partOfBone(bone) : null;
      }
      vertexPart[i] = part;
    }
    const index = geometry.getIndex();
    const count = index ? index.count : position.count;
    for (let i = 0; i < count; i += 3) {
      const a = index ? index.getX(i) : i;
      const b = index ? index.getX(i + 1) : i + 1;
      const c = index ? index.getX(i + 2) : i + 2;
      for (const vi of [a, b, c]) positions.push(world[vi * 3], world[vi * 3 + 1], world[vi * 3 + 2]);
      const pa = vertexPart[a];
      const pb = vertexPart[b];
      const pc = vertexPart[c];
      labels.push((pb && pb === pc ? pb : pa) ?? "other");
    }
  }
  return { positions: Float32Array.from(positions), labels };
}
