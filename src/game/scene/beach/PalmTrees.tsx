import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { PALM_PLACEMENTS, seededRandom } from "./beach-props-layout";

/**
 * Instanced palm trees with two levels of detail. The trunk and the fronds
 * are procedural (built once here, no model files): a curved, ringed trunk
 * and drooping V-shaped fronds cut out by an alpha-tested leaflet texture,
 * swaying in the vertex shader. Each palm uses the near or the far meshes by
 * camera distance, re-sorted four times a second without allocating.
 */

const TRUNK_HEIGHT = 8;
const TRUNK_LEAN = 1.1;
/** Seconds between LOD re-sorts. */
const LOD_INTERVAL = 0.25;
const NEAR_DISTANCE: Record<EnvironmentQuality, number> = { low: 20, medium: 45, high: 70 };

function trunkCentre(t: number, out: THREE.Vector3) {
  return out.set(TRUNK_LEAN * t * t, TRUNK_HEIGHT * t, 0);
}

function buildTrunk(heightSegments: number, radialSegments: number): THREE.BufferGeometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const centre = new THREE.Vector3();
  const bark = new THREE.Color("#6e5a47");
  const barkTop = new THREE.Color("#8d7a62");
  const ring = new THREE.Color("#4f4033");
  const color = new THREE.Color();
  for (let h = 0; h <= heightSegments; h++) {
    const t = h / heightSegments;
    trunkCentre(t, centre);
    const bump = heightSegments > 6 && h % 2 === 1 ? 1.07 : 1;
    const radius = (0.25 - 0.1 * t) * bump * (h === 0 ? 1.25 : 1);
    color.copy(bark).lerp(barkTop, t);
    if (bump > 1) color.lerp(ring, 0.35);
    for (let r = 0; r <= radialSegments; r++) {
      const a = (r / radialSegments) * Math.PI * 2;
      positions.push(centre.x + Math.cos(a) * radius, centre.y, centre.z + Math.sin(a) * radius);
      colors.push(color.r, color.g, color.b);
    }
  }
  const row = radialSegments + 1;
  for (let h = 0; h < heightSegments; h++) {
    for (let r = 0; r < radialSegments; r++) {
      const a = h * row + r;
      const b = a + 1;
      const c = a + row;
      const d = c + 1;
      indices.push(a, c, b, b, c, d);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();
  return geometry;
}

function buildFronds(frondCount: number, segments: number): THREE.BufferGeometry {
  const random = seededRandom(31 + frondCount);
  const positions: number[] = [];
  const normals: number[] = [];
  const uvs: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const crown = trunkCentre(1, new THREE.Vector3());
  const young = new THREE.Color("#5b8a3a");
  const old = new THREE.Color("#8d8740");
  const tip = new THREE.Color("#7a9a45");
  const color = new THREE.Color();
  const point = new THREE.Vector3();
  for (let f = 0; f < frondCount; f++) {
    const azimuth = (f / frondCount) * Math.PI * 2 + (random() - 0.5) * 0.5;
    const ageT = (f % 3) / 2;
    const elevation = 0.55 - ageT * 0.6 + (random() - 0.5) * 0.15;
    const length = 3.3 + random() * 0.8;
    const droop = 0.42 + ageT * 0.25;
    const hx = Math.cos(azimuth);
    const hz = Math.sin(azimuth);
    const sx = -hz;
    const sz = hx;
    const base = positions.length / 3;
    for (let s = 0; s <= segments; s++) {
      const v = s / segments;
      const along = length * v;
      point.set(
        crown.x + hx * along * Math.cos(elevation),
        crown.y + along * Math.sin(elevation) - droop * length * v * v,
        crown.z + hz * along * Math.cos(elevation),
      );
      const width = 0.72 * Math.pow(Math.sin(Math.PI * Math.min(1, v * 1.05)), 0.6) + 0.03;
      color.copy(young).lerp(old, ageT * 0.7).lerp(tip, v * 0.4);
      // Left edge, rachis, right edge: the leaflets hang down from the rachis.
      for (const side of [-1, 0, 1]) {
        const drop = side === 0 ? 0 : 0.28 * width;
        positions.push(point.x + sx * side * width, point.y - drop, point.z + sz * side * width);
        normals.push(-sx * side * 0.35, 1, -sz * side * 0.35);
        uvs.push((side + 1) / 2, v);
        colors.push(color.r, color.g, color.b);
      }
    }
    for (let s = 0; s < segments; s++) {
      const a = base + s * 3;
      const b = a + 3;
      indices.push(a, b, a + 1, a + 1, b, b + 1, a + 1, b + 1, a + 2, a + 2, b + 1, b + 2);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.normalizeNormals();
  return geometry;
}

/** Leaflet cut-out for the fronds (white, alpha = leaflets; tip at the top). */
function createFrondTexture(): THREE.Texture | null {
  if (typeof document === "undefined") return null;
  const width = 64;
  const height = 256;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (!ctx) return null;
  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = "round";
  const random = seededRandom(404);
  for (let y = height - 6; y > 4; y -= 5) {
    for (const side of [-1, 1]) {
      const shade = 200 + Math.floor(random() * 55);
      ctx.strokeStyle = `rgb(${shade}, ${shade}, ${shade})`;
      ctx.lineWidth = 2.6;
      ctx.beginPath();
      ctx.moveTo(width / 2, y);
      // Leaflets sweep toward the tip and stop short of the edge at random.
      const reach = (width / 2 - 2) * (0.75 + random() * 0.25);
      ctx.quadraticCurveTo(width / 2 + side * reach * 0.5, y - 6, width / 2 + side * reach, y - 14);
      ctx.stroke();
    }
  }
  ctx.fillStyle = "#e8e2c8";
  ctx.fillRect(width / 2 - 1.5, 0, 3, height);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

const swayUniform = { value: 0 };

function addSway(material: THREE.MeshStandardMaterial) {
  material.onBeforeCompile = (shader) => {
    shader.uniforms.uSwayTime = swayUniform;
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nuniform float uSwayTime;")
      .replace(
        "#include <begin_vertex>",
        `#include <begin_vertex>
        #ifdef USE_INSTANCING
          float swayPhase = uSwayTime * 1.25 + instanceMatrix[3].x * 0.37 + instanceMatrix[3].z * 0.23;
        #else
          float swayPhase = uSwayTime * 1.25;
        #endif
        float swayTip = uv.y * uv.y;
        transformed.y += sin(swayPhase + uv.y * 2.2) * 0.12 * swayTip;
        transformed.xz += vec2(cos(swayPhase * 0.8), sin(swayPhase * 0.7)) * 0.07 * swayTip;`,
      );
  };
  material.customProgramCacheKey = () => "beach-palm-fronds";
}

function copyMatrix(source: Float32Array, from: number, target: Float32Array, to: number) {
  for (let k = 0; k < 16; k++) target[to * 16 + k] = source[from * 16 + k];
}

export function PalmTrees({
  quality,
  castShadows,
}: {
  quality: EnvironmentQuality;
  castShadows: boolean;
}) {
  const nearTrunkRef = useRef<THREE.InstancedMesh>(null);
  const nearFrondsRef = useRef<THREE.InstancedMesh>(null);
  const farTrunkRef = useRef<THREE.InstancedMesh>(null);
  const farFrondsRef = useRef<THREE.InstancedMesh>(null);

  const palms = useMemo(
    // Low keeps every other palm.
    () => (quality === "low" ? PALM_PLACEMENTS.filter((_, i) => i % 2 === 0) : PALM_PLACEMENTS),
    [quality],
  );

  const assets = useMemo(() => {
    const frondTexture = createFrondTexture();
    const trunkMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    const frondMaterial = new THREE.MeshStandardMaterial({
      vertexColors: true,
      map: frondTexture,
      alphaTest: 0.5,
      side: THREE.DoubleSide,
      roughness: 0.78,
    });
    addSway(frondMaterial);
    const geometries = {
      nearTrunk: buildTrunk(12, 8),
      nearFronds: buildFronds(11, 7),
      farTrunk: buildTrunk(4, 5),
      farFronds: buildFronds(7, 3),
    };
    return { frondTexture, trunkMaterial, frondMaterial, geometries };
  }, []);

  useEffect(() => () => {
    assets.frondTexture?.dispose();
    assets.trunkMaterial.dispose();
    assets.frondMaterial.dispose();
    for (const geometry of Object.values(assets.geometries)) geometry.dispose();
  }, [assets]);

  const matrices = useMemo(() => {
    const out = new Float32Array(palms.length * 16);
    const matrix = new THREE.Matrix4();
    const quaternion = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    palms.forEach((palm, i) => {
      quaternion.setFromAxisAngle(up, palm.yaw);
      matrix.compose(
        new THREE.Vector3(palm.x, palm.y, palm.z),
        quaternion,
        new THREE.Vector3(palm.scale, palm.scale, palm.scale),
      );
      matrix.toArray(out, i * 16);
    });
    return out;
  }, [palms]);

  const lodState = useRef({ timer: LOD_INTERVAL, near: new Uint8Array(0) });

  useEffect(() => {
    lodState.current.near = new Uint8Array(palms.length).fill(2);
    lodState.current.timer = LOD_INTERVAL;
  }, [palms]);

  useFrame((state, delta) => {
    // eslint-disable-next-line no-restricted-syntax -- real time: scenery keeps moving behind the pause menu
    swayUniform.value = state.clock.elapsedTime;
    const lod = lodState.current;
    lod.timer += delta;
    if (lod.timer < LOD_INTERVAL) return;
    lod.timer = 0;
    const nearTrunk = nearTrunkRef.current;
    const nearFronds = nearFrondsRef.current;
    const farTrunk = farTrunkRef.current;
    const farFronds = farFrondsRef.current;
    if (!nearTrunk || !nearFronds || !farTrunk || !farFronds) return;
    const camera = state.camera.position;
    const limit = NEAR_DISTANCE[quality] ** 2;
    let changed = false;
    for (let i = 0; i < palms.length; i++) {
      const dx = palms[i].x - camera.x;
      const dz = palms[i].z - camera.z;
      const isNear = dx * dx + dz * dz < limit ? 1 : 0;
      if (lod.near[i] !== isNear) {
        lod.near[i] = isNear;
        changed = true;
      }
    }
    if (!changed) return;
    let nearCount = 0;
    let farCount = 0;
    const nearArray = nearTrunk.instanceMatrix.array as Float32Array;
    const nearFrondArray = nearFronds.instanceMatrix.array as Float32Array;
    const farArray = farTrunk.instanceMatrix.array as Float32Array;
    const farFrondArray = farFronds.instanceMatrix.array as Float32Array;
    for (let i = 0; i < palms.length; i++) {
      if (lod.near[i]) {
        copyMatrix(matrices, i, nearArray, nearCount);
        copyMatrix(matrices, i, nearFrondArray, nearCount);
        nearCount++;
      } else {
        copyMatrix(matrices, i, farArray, farCount);
        copyMatrix(matrices, i, farFrondArray, farCount);
        farCount++;
      }
    }
    nearTrunk.count = nearCount;
    nearFronds.count = nearCount;
    farTrunk.count = farCount;
    farFronds.count = farCount;
    nearTrunk.instanceMatrix.needsUpdate = true;
    nearFronds.instanceMatrix.needsUpdate = true;
    farTrunk.instanceMatrix.needsUpdate = true;
    farFronds.instanceMatrix.needsUpdate = true;
  });

  const capacity = palms.length;

  return (
    <group name="palm-trees">
      <instancedMesh
        key={`near-trunk-${capacity}`}
        ref={nearTrunkRef}
        args={[assets.geometries.nearTrunk, assets.trunkMaterial, capacity]}
        castShadow={castShadows}
        frustumCulled={false}
      />
      <instancedMesh
        key={`near-fronds-${capacity}`}
        ref={nearFrondsRef}
        args={[assets.geometries.nearFronds, assets.frondMaterial, capacity]}
        castShadow={castShadows}
        frustumCulled={false}
      />
      <instancedMesh
        key={`far-trunk-${capacity}`}
        ref={farTrunkRef}
        args={[assets.geometries.farTrunk, assets.trunkMaterial, capacity]}
        castShadow={castShadows}
        frustumCulled={false}
      />
      <instancedMesh
        key={`far-fronds-${capacity}`}
        ref={farFrondsRef}
        args={[assets.geometries.farFronds, assets.frondMaterial, capacity]}
        castShadow={castShadows}
        frustumCulled={false}
      />
    </group>
  );
}
