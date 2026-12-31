import { type MutableRefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { TargetVisualHandle } from "../target-logic";
import type { BlockingVolume, WalkableSurface } from "../map-layout";
import { getWalkableSurfaceHeight } from "../map-layout";
import {
  getCasterInfo,
  getShadowCasters,
  type ShadowCaster,
} from "./runtime/shadow-casters";
import { outsideShadowBox } from "./runtime/sun-shadow";
import { createFloorFigures } from "./hall/floor-figures";

/**
 * Soft blob shadows: one instanced quad, a dark radial falloff on the ground
 * under every character (the player, targets, bots). They keep characters
 * from looking like they float when real shadows are off, and stand in for
 * the real ones outside the sun's shadow box when shadows are on.
 *
 * Characters come from the target visual registry (targets and bots) and
 * from registerShadowCaster (the player). The blob sits on the highest
 * walkable surface or block top under the character's hips, and shrinks and
 * fades as the character rises off the ground.
 *
 * Inside the shadow box a smaller, lighter contact blob stays under the feet
 * (`contact`): the shadow map's texels and depth offsets lose the thin lower
 * legs and feet (worst on the cheap Medium profile), which made characters
 * look like they float.
 */

const MAX_BLOBS = 128;
const TARGET_BLOB_RADIUS = 0.45;
const MAX_OPACITY = 0.5;
/** Height above the ground where the blob has faded out. */
const FADE_HEIGHT = 2.4;
const LIFT = 0.025;
/** Size of the contact blob relative to the full blob. */
const CONTACT_SIZE = 0.7;

const vertexShader = /* glsl */ `
  #include <common>
  #include <fog_pars_vertex>
  attribute float aStrength;
  varying vec2 vUv;
  varying float vStrength;
  void main() {
    vUv = uv;
    vStrength = aStrength;
    vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  #include <common>
  #include <fog_pars_fragment>
  uniform float uOpacity;
  varying vec2 vUv;
  varying float vStrength;
  void main() {
    float d = length(vUv * 2.0 - 1.0);
    // Dark core under the body, soft edge out to the quad's rim.
    float alpha = (1.0 - smoothstep(0.15, 1.0, d)) * vStrength * uOpacity;
    if (alpha < 0.002) discard;
    gl_FragColor = vec4(0.0, 0.0, 0.0, alpha);
    #include <fog_fragment>
  }
`;

const _matrix = new THREE.Matrix4();
const _position = new THREE.Vector3();
const _scale = new THREE.Vector3();
const _quat = new THREE.Quaternion();
const _hips = new THREE.Vector3();

function isShown(object: THREE.Object3D): boolean {
  let node: THREE.Object3D | null = object;
  while (node) {
    if (!node.visible) return false;
    node = node.parent;
  }
  return true;
}

/** Highest walkable surface or block top at (x, z) that is not above `y`. */
function groundHeightBelow(
  x: number,
  z: number,
  y: number,
  surfaces: readonly WalkableSurface[] | undefined,
  volumes: readonly BlockingVolume[] | undefined,
): number {
  const limit = y + 0.05;
  let ground = Number.NEGATIVE_INFINITY;
  if (surfaces) {
    for (let i = 0; i < surfaces.length; i++) {
      const height = getWalkableSurfaceHeight(surfaces[i], x, z);
      if (height !== null && height <= limit && height > ground) ground = height;
    }
  }
  if (volumes) {
    for (let i = 0; i < volumes.length; i++) {
      const { center, size } = volumes[i];
      const top = center[1] + size[1] / 2;
      if (
        top <= limit && top > ground &&
        Math.abs(x - center[0]) <= size[0] / 2 &&
        Math.abs(z - center[2]) <= size[2] / 2
      ) {
        ground = top;
      }
    }
  }
  // Off every surface (or a map without them): the floor is y 0.
  return ground === Number.NEGATIVE_INFINITY ? Math.min(0, y) : ground;
}

/**
 * Writes one blob per visible character into the instanced mesh. The visit
 * callbacks are made once, so the per-frame Map/Set forEach allocates nothing.
 */
function createBlobWriter(strength: THREE.InstancedBufferAttribute, shown: THREE.InstancedBufferAttribute) {
  let mesh: THREE.InstancedMesh | null = null;
  let surfaces: readonly WalkableSurface[] | undefined;
  let volumes: readonly BlockingVolume[] | undefined;
  let contact = 0;
  const writer = {
    count: 0,
    begin(
      target: THREE.InstancedMesh,
      walkableSurfaces: readonly WalkableSurface[] | undefined,
      blockingVolumes: readonly BlockingVolume[] | undefined,
      contactStrength: number,
    ) {
      mesh = target;
      surfaces = walkableSurfaces;
      volumes = blockingVolumes;
      contact = contactStrength;
      writer.count = 0;
    },
    visitHandle(handle: TargetVisualHandle) {
      write(handle.root, TARGET_BLOB_RADIUS);
    },
    visitCaster(caster: ShadowCaster) {
      write(caster.root, caster.radius);
    },
  };

  function write(root: THREE.Object3D, radius: number) {
    if (!mesh || writer.count >= MAX_BLOBS || !isShown(root)) return;
    const hips = getCasterInfo(root).hips;
    root.getWorldPosition(_position);
    const rootY = _position.y;
    if (hips) {
      // Follow the body (a death fall, a slide) rather than the root.
      if (root.children[0]?.userData.posedWhenDrawn) {
        // Shots are tested against the bones as they were drawn: leave their matrices alone.
        _hips.copy(hips.position);
        for (let node = hips.parent; node && node !== root; node = node.parent) _hips.applyMatrix4(node.matrix);
        _hips.applyMatrix4(root.matrixWorld);
      } else {
        hips.getWorldPosition(_hips);
      }
      _position.x = _hips.x;
      _position.z = _hips.z;
    }
    const ground = groundHeightBelow(_position.x, _position.z, rootY, surfaces, volumes);
    const height = Math.max(0, rootY - ground);
    // Targets scale in with the world reveal; the blob follows.
    const grow = Math.min(1, Math.abs(root.scale.y));
    const outside = outsideShadowBox(_position.x, ground, _position.z);
    const there = (1 - THREE.MathUtils.smoothstep(height, 0, FADE_HEIGHT)) * grow;
    const value = (outside + (1 - outside) * contact) * there;
    if (value <= 0.003) return;
    const size = radius * 2 * (1 + 0.35 * Math.min(height, FADE_HEIGHT)) * grow *
      (CONTACT_SIZE + (1 - CONTACT_SIZE) * outside);
    _position.y = ground + LIFT;
    _scale.set(size, 1, size);
    _matrix.compose(_position, _quat, _scale);
    mesh.setMatrixAt(writer.count, _matrix);
    strength.array[writer.count] = value;
    shown.array[writer.count] = there;
    writer.count += 1;
  }

  return writer;
}

type BlobShadowsProps = {
  /** 0..1 overall strength (the live world fading in). */
  opacity: number;
  walkableSurfaces?: readonly WalkableSurface[];
  blockingVolumes?: readonly BlockingVolume[];
  targetVisualRegistryRef?: MutableRefObject<Map<string, TargetVisualHandle>>;
  /** 0..1 strength of the contact blob under the feet inside the shadow box. */
  contact?: number;
  /** They also show in the polished floor (hall/floor-figures.ts). */
  polished?: boolean;
};

export function BlobShadows({
  opacity,
  walkableSurfaces,
  blockingVolumes,
  targetVisualRegistryRef,
  contact = 0,
  polished = false,
}: BlobShadowsProps) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const { geometry, strength, shown } = useMemo(() => {
    const plane = new THREE.PlaneGeometry(1, 1);
    plane.rotateX(-Math.PI / 2);
    const strengthAttribute = new THREE.InstancedBufferAttribute(
      new Float32Array(MAX_BLOBS),
      1,
    );
    strengthAttribute.setUsage(THREE.DynamicDrawUsage);
    plane.setAttribute("aStrength", strengthAttribute);
    const shownAttribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOBS), 1);
    shownAttribute.setUsage(THREE.DynamicDrawUsage);
    return { geometry: plane, strength: strengthAttribute, shown: shownAttribute };
  }, []);
  const material = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader,
        fragmentShader,
        uniforms: THREE.UniformsUtils.merge([
          THREE.UniformsLib.fog,
          { uOpacity: { value: MAX_OPACITY } },
        ]),
        fog: true,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -2,
      }),
    [],
  );

  useEffect(() => () => {
    geometry.dispose();
    material.dispose();
  }, [geometry, material]);

  useEffect(() => {
    material.uniforms.uOpacity.value = MAX_OPACITY * opacity;
  }, [material, opacity]);

  const matrices = useMemo(() => {
    const attribute = new THREE.InstancedBufferAttribute(new Float32Array(MAX_BLOBS * 16), 16);
    attribute.setUsage(THREE.DynamicDrawUsage);
    return attribute;
  }, []);
  // Both draw from the same places.
  const figures = useMemo(() => createFloorFigures(matrices, shown), [matrices, shown]);
  useEffect(() => () => {
    figures.geometry.dispose();
    (figures.material as THREE.Material).dispose();
  }, [figures]);
  useLayoutEffect(() => {
    if (meshRef.current) meshRef.current.instanceMatrix = matrices;
  }, [matrices]);

  const writer = useMemo(() => createBlobWriter(strength, shown), [shown, strength]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;
    writer.begin(mesh, walkableSurfaces, blockingVolumes, contact);
    if (opacity > 0.01) {
      targetVisualRegistryRef?.current.forEach(writer.visitHandle);
      getShadowCasters().forEach(writer.visitCaster);
    }
    const count = writer.count;
    mesh.count = count;
    mesh.visible = count > 0;
    figures.count = count;
    figures.visible = polished && count > 0;
    if (count > 0) {
      mesh.instanceMatrix.clearUpdateRanges();
      mesh.instanceMatrix.addUpdateRange(0, count * 16);
      mesh.instanceMatrix.needsUpdate = true;
      strength.clearUpdateRanges();
      strength.addUpdateRange(0, count);
      strength.needsUpdate = true;
      shown.clearUpdateRanges();
      shown.addUpdateRange(0, count);
      shown.needsUpdate = true;
    }
  });

  return (
    <>
      <primitive object={figures} renderOrder={1} dispose={null} />
      <instancedMesh
        ref={meshRef}
        args={[geometry, material, MAX_BLOBS]}
        frustumCulled={false}
        renderOrder={2}
      />
    </>
  );
}
