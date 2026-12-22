import { useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import {
  BULLET_IMPACT_MARK_RADIUS,
  MAX_BLOOD_SPLAT_MARKS,
  MAX_BULLET_IMPACT_MARKS,
  type BloodSplatMark,
  type BulletImpactMark,
} from "./scene-constants";
import { probeMatrix, registerProbeSource } from "./runtime/behaviour-probe";
import { gameNow } from "../game-clock";
import { TARGET_PALETTES } from "../settings/target-colors";
import type { TargetColor } from "../types";

const BLOOD_GRAVITY = 4.8;
const BLOOD_DRAG = 1.8;

/** A drop is drawn as long as the way it flies in this time, seconds. */
const SPRAY_STREAK_S = 0.016;

/**
 * Hit spray: drops that face the camera and stretch along their flight, in the
 * bright shade of the suit they come from with a dark edge. The core shows on
 * the suit, the edge on pale sand and sky. An instance matrix holds the drop's
 * radius (first column), its streak (second) and its position.
 */
const _sprayGeometry = new THREE.PlaneGeometry(2, 2);
const _sprayOpacity = new THREE.InstancedBufferAttribute(
  new Float32Array(MAX_BLOOD_SPLAT_MARKS),
  1,
);
_sprayGeometry.setAttribute("instanceOpacity", _sprayOpacity);
const _sprayMaterial = new THREE.ShaderMaterial({
  uniforms: {
    uCore: { value: new THREE.Color() },
    uEdge: { value: new THREE.Color() },
  },
  vertexShader: /* glsl */ `
    attribute float instanceOpacity;
    varying float vOpacity;
    varying vec2 vDrop;
    void main() {
      vOpacity = instanceOpacity;
      vDrop = position.xy;
      vec4 center = modelViewMatrix * vec4(instanceMatrix[3].xyz, 1.0);
      float radius = instanceMatrix[0].x;
      vec2 streak = (modelViewMatrix * vec4(instanceMatrix[1].xyz, 0.0)).xy;
      float streakLength = length(streak);
      vec2 along = streakLength > 1e-5 ? streak / streakLength : vec2(0.0, 1.0);
      center.xy += along * position.y * (radius + streakLength * 0.5)
        + vec2(along.y, -along.x) * position.x * radius;
      gl_Position = projectionMatrix * center;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 uCore;
    uniform vec3 uEdge;
    varying float vOpacity;
    varying vec2 vDrop;
    void main() {
      float r = length(vDrop);
      float soft = fwidth(r);
      vec3 color = mix(uCore, uEdge, smoothstep(0.45, 0.9, r));
      gl_FragColor = vec4(color, vOpacity * (1.0 - smoothstep(1.0 - soft, 1.0, r)));
      #include <colorspace_fragment>
    }
  `,
  transparent: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
});

const _bulletGeometry = new THREE.CircleGeometry(BULLET_IMPACT_MARK_RADIUS, 10);
const _bulletMaterial = new THREE.MeshBasicMaterial({
  color: "#1f1f1f",
  transparent: true,
  opacity: 0.82,
  depthWrite: false,
});

const _instanceMatrix = new THREE.Matrix4();
const _instancePosition = new THREE.Vector3();
const _instanceQuaternion = new THREE.Quaternion();
const _instanceScale = new THREE.Vector3();

export function BloodImpactMarks({
  impacts,
  color,
}: {
  impacts: BloodSplatMark[];
  /** Clothing colour of the targets (settings). */
  color: TargetColor;
}) {
  const meshRef = useRef<THREE.InstancedMesh>(null);
  const impactsRef = useRef(impacts);
  impactsRef.current = impacts;

  // Dev (?behaviour).
  useEffect(() => registerProbeSource("effects", "blood", () => {
    const mesh = meshRef.current;
    if (!mesh) return null;
    mesh.getMatrixAt(0, _instanceMatrix);
    return mesh.count > 0
      ? { count: mesh.count, first: probeMatrix(_instanceMatrix), opacity: _sprayOpacity.array[0] }
      : { count: 0 };
  }), []);

  useEffect(() => {
    const palette = TARGET_PALETTES[color];
    _sprayMaterial.uniforms.uCore.value.set(palette.flash);
    _sprayMaterial.uniforms.uEdge.value.set(palette.bottom);
  }, [color]);

  useFrame(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    const currentImpacts = impactsRef.current;
    const nowMs = gameNow();

    for (let i = 0; i < currentImpacts.length; i++) {
      const impact = currentImpacts[i];
      const age = (nowMs - impact.createdAt) / 1000;
      const lifetimeS = (impact.expiresAt - impact.createdAt) / 1000;
      const t = Math.min(1, age / lifetimeS);

      // Simulate position: p = p0 + v*t - 0.5*g*t^2 (with drag)
      const dragFactor = Math.exp(-BLOOD_DRAG * age);
      const px = impact.position[0] + impact.velocity[0] * (1 - dragFactor) / BLOOD_DRAG;
      const py = impact.position[1] + impact.velocity[1] * (1 - dragFactor) / BLOOD_DRAG - 0.5 * BLOOD_GRAVITY * age * age;
      const pz = impact.position[2] + impact.velocity[2] * (1 - dragFactor) / BLOOD_DRAG;

      // Shrink as they age
      const radius = impact.radius * (1 - t * t);
      const streak = t < 1 ? SPRAY_STREAK_S * (1 - t) : 0;
      const matrix = _instanceMatrix.identity().elements;
      matrix[0] = radius;
      matrix[4] = impact.velocity[0] * dragFactor * streak;
      matrix[5] = (impact.velocity[1] * dragFactor - BLOOD_GRAVITY * age) * streak;
      matrix[6] = impact.velocity[2] * dragFactor * streak;
      matrix[12] = px;
      matrix[13] = Math.max(0.01, py);
      matrix[14] = pz;
      mesh.setMatrixAt(i, _instanceMatrix);

      // Fade opacity
      _sprayOpacity.array[i] = impact.opacity * (1 - t * t * t);
    }

    mesh.count = currentImpacts.length;
    mesh.instanceMatrix.needsUpdate = true;

    _sprayOpacity.needsUpdate = true;
  });

  return (
    <instancedMesh
      ref={meshRef}
      args={[_sprayGeometry, _sprayMaterial, MAX_BLOOD_SPLAT_MARKS]}
      frustumCulled={false}
      renderOrder={4}
      dispose={null}
    />
  );
}

export function BulletImpactMarks({ impacts }: { impacts: BulletImpactMark[] }) {
  const meshRef = useRef<THREE.InstancedMesh>(null);

  // Dev (?behaviour).
  useEffect(() => registerProbeSource("effects", "marks", () => {
    const mesh = meshRef.current;
    if (!mesh) return null;
    if (mesh.count === 0) return { count: 0 };
    mesh.getMatrixAt(mesh.count - 1, _instanceMatrix);
    return { count: mesh.count, last: probeMatrix(_instanceMatrix) };
  }), []);

  useEffect(() => {
    const mesh = meshRef.current;
    if (!mesh) return;

    for (let i = 0; i < impacts.length; i++) {
      const impact = impacts[i];
      _instancePosition.set(impact.position[0], impact.position[1], impact.position[2]);
      _instanceQuaternion.set(impact.quaternion[0], impact.quaternion[1], impact.quaternion[2], impact.quaternion[3]);
      _instanceScale.set(1, 1, 1);
      _instanceMatrix.compose(_instancePosition, _instanceQuaternion, _instanceScale);
      mesh.setMatrixAt(i, _instanceMatrix);
    }

    mesh.count = impacts.length;
    mesh.instanceMatrix.needsUpdate = true;
  }, [impacts]);

  return (
    <instancedMesh
      ref={meshRef}
      args={[_bulletGeometry, _bulletMaterial, MAX_BULLET_IMPACT_MARKS]}
      frustumCulled={false}
      renderOrder={3}
    />
  );
}
