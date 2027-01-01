// The skin of both hands of a body as it is drawn, and how deep a knife is in it.
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { normalizeBoneName } = await loadModule("/src/game/scene/CharacterModel.ts");
const NEAR = 0.045;
const _m = new THREE.Matrix4();

/** `he`: of claw-fencer.mjs. Every `depth` is of the frame in which `read` was called last. */
export function createHandSkin(he) {
  let root = he.skeleton.right.hand;
  while (root.parent) root = root.parent;
  const sides = { right: [], left: [] };
  const bones = { right: [], left: [] };
  root.traverse((mesh) => {
    if (mesh.isBone) {
      const side = /^(Right|Left)Hand/.exec(normalizeBoneName(mesh.name))?.[1].toLowerCase();
      if (side) bones[side].push(mesh);
    }
    if (!mesh.isSkinnedMesh) return;
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    const names = mesh.skeleton.bones.map((bone) => normalizeBoneName(bone.name));
    for (const side of ["right", "left"]) {
      const mine = names.map((name) => name.toLowerCase().startsWith(`${side}hand`));
      const owned = (v) => [0, 1, 2, 3].reduce((sum, k) => sum + (mine[skinIndex.getComponent(v, k)] ? skinWeight.getComponent(v, k) : 0), 0) > 0.3;
      const at = new Map();
      const verts = [];
      const faces = [];
      const { index } = mesh.geometry;
      const count = index ? index.count : position.count;
      for (let i = 0; i < count; i += 3) {
        const tri = [0, 1, 2].map((n) => (index ? index.getX(i + n) : i + n));
        if (!tri.every(owned)) continue;
        faces.push(tri.map((v) => {
          if (!at.has(v)) {
            at.set(v, verts.length);
            const rest = new THREE.Vector3().fromBufferAttribute(position, v).applyMatrix4(mesh.bindMatrix);
            verts.push({ rest, of: [0, 1, 2, 3].map((k) => [skinIndex.getComponent(v, k), skinWeight.getComponent(v, k)]).filter(([, w]) => w > 0) });
          }
          return at.get(v);
        }));
      }
      if (faces.length) sides[side].push({ mesh, verts, faces });
    }
  });
  const shown = { right: [], left: [] };
  const joints = { right: [], left: [] };
  const _v = new THREE.Vector3();
  return {
    bones,
    /** Takes the hands as they are now, from his eye. */
    read() {
      for (const side of ["right", "left"]) {
        joints[side] = bones[side].map((bone) => {
          const from = new THREE.Vector3().setFromMatrixPosition(bone.matrixWorld).sub(he.body.eye);
          return from;
        });
        shown[side] = sides[side].flatMap(({ mesh, verts, faces }) => {
          const mats = mesh.skeleton.bones.map((bone, i) => new THREE.Matrix4().multiplyMatrices(bone.matrixWorld, mesh.skeleton.boneInverses[i]));
          const at = verts.map(({ rest, of }) => {
            const out = new THREE.Vector3();
            let all = 0;
            for (const [bone, weight] of of) {
              out.addScaledVector(_v.copy(rest).applyMatrix4(mats[bone]), weight);
              all += weight;
            }
            return out.divideScalar(all).sub(he.body.eye);
          });
          return faces.map(([a, b, c]) => new THREE.Triangle(at[a], at[b], at[c]));
        });
      }
    },
    triangles: (side) => shown[side],
    /** The deepest of these places in this hand (metres), 0 for none in it, and the finger bone it is nearest to. */
    depth(side, places) {
      let worst = { deep: 0, at: null, bone: "" };
      const near = places.filter((place) => joints[side].some((joint) => joint.distanceToSquared(place) < NEAR * NEAR));
      const q = new THREE.Vector3();
      for (const place of near) {
        let wound = 0;
        let least = Infinity;
        for (const tri of shown[side]) {
          wound += solidAngle(tri, place);
          const far = tri.a.distanceToSquared(place);
          if (far < 0.0009) least = Math.min(least, tri.closestPointToPoint(place, q).distanceToSquared(place));
        }
        if (Math.abs(wound) < 2 * Math.PI) continue;
        const deep = Math.sqrt(least);
        if (deep > worst.deep) {
          let bone = 0;
          joints[side].forEach((joint, i) => { if (joint.distanceTo(place) < joints[side][bone].distanceTo(place)) bone = i; });
          worst = { deep, at: place, bone: normalizeBoneName(bones[side][bone].name) };
        }
      }
      return worst;
    },
  };
}

function solidAngle({ a, b, c }, p) {
  const [ax, ay, az, bx, by, bz, cx, cy, cz] = [a.x - p.x, a.y - p.y, a.z - p.z, b.x - p.x, b.y - p.y, b.z - p.z, c.x - p.x, c.y - p.y, c.z - p.z];
  const [la, lb, lc] = [Math.hypot(ax, ay, az), Math.hypot(bx, by, bz), Math.hypot(cx, cy, cz)];
  const top = ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx);
  return 2 * Math.atan2(top, la * lb * lc + (ax * bx + ay * by + az * bz) * lc + (bx * cx + by * cy + bz * cz) * la + (cx * ax + cy * ay + cz * az) * lb);
}
