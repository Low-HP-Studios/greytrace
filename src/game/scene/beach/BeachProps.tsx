import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { MAP_COLORS } from "../map-palette";
import { sceneryTime } from "../scenery-time";
import { beachHeight, WATER_LEVEL } from "./beach-layout";
import { placeBuoys, placeRocks, seededRandom } from "./beach-props-layout";
import type { Land } from "./land";

/**
 * Small beach props, all procedural and outside the reachable area: rocks
 * (instanced), a swim line of bobbing buoys (instanced), and one merged mesh
 * for the rope fence that marks the dunes edge, a lifeguard tower, sun
 * shades and driftwood. Four draw calls in all.
 */

function buildRockGeometry(): THREE.BufferGeometry {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const position = geometry.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    v.fromBufferAttribute(position, i);
    // Same displacement for shared corners (seeded by the direction).
    const n = Math.sin(v.x * 5.1 + v.y * 3.7) * 0.5 + Math.sin(v.z * 4.3 - v.x * 2.9) * 0.5;
    v.multiplyScalar(1 + n * 0.18);
    if (v.y < 0) v.y *= 0.6;
    position.setXYZ(i, v.x, v.y, v.z);
  }
  geometry.computeVertexNormals();
  return geometry;
}

type PartList = THREE.BufferGeometry[];

function addPart(parts: PartList, source: THREE.BufferGeometry, matrix: THREE.Matrix4, color: string) {
  const geometry = source.index ? source.toNonIndexed() : source.clone();
  geometry.deleteAttribute("uv");
  geometry.applyMatrix4(matrix);
  const tint = new THREE.Color(color);
  const count = geometry.getAttribute("position").count;
  const colors = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    colors[i * 3] = tint.r;
    colors[i * 3 + 1] = tint.g;
    colors[i * 3 + 2] = tint.b;
  }
  geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  parts.push(geometry);
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _e = new THREE.Euler();

function place(x: number, y: number, z: number, sx: number, sy: number, sz: number, yaw = 0, pitch = 0, roll = 0) {
  return _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(pitch, yaw, roll)), _s.set(sx, sy, sz));
}

const WOOD = "#8a7358";
const WHITE = "#e8e1d4";
/** Roof stripes and buoys. */
const MARKER = MAP_COLORS.marker;
const ROPE = "#d6c39c";
const DRIFTWOOD = "#a39684";
const THATCH = "#b89a62";

function buildStaticProps(land: Land): THREE.BufferGeometry {
  const parts: PartList = [];
  const box = new THREE.BoxGeometry(1, 1, 1);
  const cylinder = new THREE.CylinderGeometry(1, 1, 1, 7);
  const cone = new THREE.ConeGeometry(1, 1, 10, 1, true);

  // Rope fence where the land ends at the dunes: the player stops there.
  const fenceZ = land.maxZ + 0.45;
  const step = 4;
  for (let x = land.minX + 1; x <= land.maxX - 1; x += step) {
    addPart(parts, box, place(x, 0.5, fenceZ, 0.11, 1.0, 0.11), WOOD);
    if (x + step <= land.maxX - 1) {
      for (const height of [0.55, 0.9]) {
        // Two sagging halves per span.
        for (const half of [0, 1]) {
          const x0 = x + half * step * 0.5;
          const sag = 0.07;
          const y0 = height - (half === 0 ? 0 : sag);
          const y1 = height - (half === 0 ? sag : 0);
          const length = Math.hypot(step * 0.5, y1 - y0);
          const angle = Math.atan2(y1 - y0, step * 0.5);
          addPart(parts, box, place(x0 + step * 0.25, (y0 + y1) / 2, fenceZ, length, 0.025, 0.025, 0, 0, angle), ROPE);
        }
      }
    }
  }

  // Lifeguard tower on the dunes, looking out over the +Z sea.
  const tx = Math.min(46, land.maxX - 10);
  const tz = land.maxZ + 32;
  const ty = beachHeight(land, tx, tz);
  for (const [lx, lz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
    addPart(parts, box, place(tx + lx * 1.0, ty + 1.6, tz + lz * 1.0, 0.16, 3.2, 0.16), WHITE);
  }
  addPart(parts, box, place(tx, ty + 3.2, tz, 2.6, 0.14, 2.6), WOOD);
  addPart(parts, box, place(tx, ty + 4.15, tz - 0.4, 2.1, 1.7, 1.6), WHITE);
  addPart(parts, box, place(tx, ty + 4.5, tz + 0.42, 2.1, 0.12, 0.05), MARKER);
  addPart(parts, box, place(tx, ty + 5.1, tz - 0.2, 2.6, 0.12, 2.4, 0, -0.12), MARKER);
  addPart(parts, box, place(tx, ty + 3.7, tz + 1.25, 2.6, 0.08, 0.08), WHITE);
  addPart(parts, box, place(tx, ty + 1.6, tz + 2.2, 0.7, 0.08, 3.4, 0, 0.95), WOOD);

  // Thatched sun shades.
  for (const [x, behind] of [[-30, 18], [-22, 24], [12, 16], [66, 12]]) {
    if (x > land.maxX - 4) continue;
    const z = land.maxZ + behind;
    const y = beachHeight(land, x, z);
    addPart(parts, cylinder, place(x, y + 1.3, z, 0.07, 2.6, 0.07), WOOD);
    addPart(parts, cone, place(x, y + 2.75, z, 1.7, 0.8, 1.7), THATCH);
  }

  // Driftwood on the dunes and the beach.
  const random = seededRandom(2027);
  for (let i = 0; i < 9; i++) {
    const x = -72 + i * 18 + (random() - 0.5) * 8;
    const z = land.maxZ + 8 + random() * 44;
    const length = 1.6 + random() * 2.4;
    const matrix = place(
      x, beachHeight(land, x, z) + 0.12, z, 0.14 + random() * 0.08, length, 0.14 + random() * 0.08, random() * Math.PI, 0, Math.PI / 2,
    );
    if (x > land.minX && x < land.maxX) addPart(parts, cylinder, matrix, DRIFTWOOD);
  }

  box.dispose();
  cylinder.dispose();
  cone.dispose();
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  merged.computeBoundingSphere();
  return merged;
}

function addBob(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uBobTime = sceneryTime;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uBobTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float bobPhase = uBobTime * 1.4 + instanceMatrix[3].z * 0.31;
          transformed.y += sin(bobPhase) * 0.12;
          transformed.xz += vec2(sin(bobPhase * 0.7), cos(bobPhase * 0.9)) * 0.05 * position.y;
        #endif`,
      );
  };
  material.customProgramCacheKey = () => "beach-buoy";
}

export function BeachProps({
  land,
  quality,
  castShadows,
}: {
  land: Land;
  quality: EnvironmentQuality;
  castShadows: boolean;
}) {
  const rocks = useMemo(
    () => placeRocks(land).filter((_, i) => quality !== "low" || i % 2 === 0),
    [land, quality],
  );
  const staticGeometry = useMemo(() => buildStaticProps(land), [land]);
  useEffect(() => () => staticGeometry.dispose(), [staticGeometry]);
  const assets = useMemo(() => {
    const rockMaterial = new THREE.MeshStandardMaterial({ vertexColors: false, roughness: 0.95, flatShading: true });
    const propMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
    const buoyMaterial = new THREE.MeshStandardMaterial({ roughness: 0.5 });
    addBob(buoyMaterial);
    return {
      rockGeometry: buildRockGeometry(),
      buoyGeometry: new THREE.SphereGeometry(0.4, 12, 8),
      rockMaterial,
      propMaterial,
      buoyMaterial,
    };
  }, []);
  useEffect(() => () => {
    assets.rockGeometry.dispose();
    assets.buoyGeometry.dispose();
    assets.rockMaterial.dispose();
    assets.propMaterial.dispose();
    assets.buoyMaterial.dispose();
  }, [assets]);

  const rockMesh = useMemo(() => {
    const mesh = new THREE.InstancedMesh(assets.rockGeometry, assets.rockMaterial, rocks.length);
    const dark = new THREE.Color("#5d564f");
    const light = new THREE.Color("#8f8579");
    const color = new THREE.Color();
    rocks.forEach((rock, i) => {
      mesh.setMatrixAt(i, place(rock.x, rock.y, rock.z, ...rock.scale, rock.yaw));
      mesh.setColorAt(i, color.copy(dark).lerp(light, rock.shade));
    });
    mesh.computeBoundingSphere();
    return mesh;
  }, [assets, rocks]);

  const buoyMesh = useMemo(() => {
    const buoys = placeBuoys(land);
    const mesh = new THREE.InstancedMesh(assets.buoyGeometry, assets.buoyMaterial, buoys.length);
    const marker = new THREE.Color(MARKER);
    const white = new THREE.Color("#f2ece2");
    buoys.forEach(([x, z], i) => {
      mesh.setMatrixAt(i, place(x, WATER_LEVEL + 0.08, z, 1, 1, 1));
      mesh.setColorAt(i, i % 2 === 0 ? marker : white);
    });
    mesh.computeBoundingSphere();
    return mesh;
  }, [assets, land]);
  useEffect(() => () => rockMesh.dispose(), [rockMesh]);
  useEffect(() => () => buoyMesh.dispose(), [buoyMesh]);

  return (
    <group name="beach-props">
      <primitive object={rockMesh} castShadow={castShadows} receiveShadow={castShadows} />
      <primitive object={buoyMesh} />
      <mesh geometry={staticGeometry} material={assets.propMaterial} castShadow={castShadows} receiveShadow={castShadows} />
    </group>
  );
}
