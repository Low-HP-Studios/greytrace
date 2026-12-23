import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameNow } from "../../game-clock";
import type { JumpPad } from "../../map-layout";
import { JUMP_PAD_FLASH_MS, getJumpPadCenter } from "./jump-pads";

export function JumpPadFx({
  pad,
  index,
  activatedAtMs,
}: {
  pad: JumpPad;
  index: number;
  activatedAtMs: number;
}) {
  const baseMatRef = useRef<THREE.MeshStandardMaterial>(null);
  const haloMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const beamMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const flashMatRef = useRef<THREE.MeshBasicMaterial>(null);
  const haloRef = useRef<THREE.Mesh>(null);
  const flashRef = useRef<THREE.Mesh>(null);
  const glowLightRef = useRef<THREE.PointLight>(null);
  const { x, z, width, depth } = useMemo(() => getJumpPadCenter(pad), [pad]);
  const padColor = useMemo(
    () => new THREE.Color(z < 0 ? "#38bdf8" : "#fb7185"),
    [z],
  );
  const accentColor = useMemo(
    () => padColor.clone().lerp(new THREE.Color("#ffffff"), 0.3),
    [padColor],
  );
  const outerRadius = Math.max(width, depth) * 0.42;
  const innerRadius = Math.max(outerRadius - 0.16, outerRadius * 0.7);
  const beamRadius = Math.max(Math.min(width, depth) * 0.16, 0.42);

  useFrame((state) => {
    // eslint-disable-next-line no-restricted-syntax -- real time: the glow keeps pulsing while paused
    const elapsed = state.clock.elapsedTime;
    const pulse = 0.58 + 0.42 * (0.5 + 0.5 * Math.sin(elapsed * 2.6 + index));
    if (baseMatRef.current) {
      baseMatRef.current.emissive.copy(padColor);
      baseMatRef.current.emissiveIntensity = 0.5 + pulse * 0.75;
    }
    if (haloMatRef.current) {
      haloMatRef.current.opacity = 0.14 + pulse * 0.18;
    }
    if (beamMatRef.current) {
      beamMatRef.current.opacity = 0.08 + pulse * 0.14;
    }
    if (haloRef.current) {
      haloRef.current.rotation.z = elapsed * 1.35 * (index % 2 === 0 ? 1 : -1);
    }
    if (glowLightRef.current) {
      glowLightRef.current.intensity = 0.5 + pulse * 0.8;
      glowLightRef.current.distance = 3.8 + pulse * 1.4;
    }
    if (flashMatRef.current && flashRef.current) {
      const flashProgress = activatedAtMs > 0
        ? THREE.MathUtils.clamp(
            (gameNow() - activatedAtMs) / JUMP_PAD_FLASH_MS,
            0,
            1,
          )
        : 1;
      const flashStrength = 1 - flashProgress;
      flashMatRef.current.opacity = flashStrength * 0.45;
      const flashScale = 0.9 + flashProgress * 1.45;
      flashRef.current.scale.setScalar(flashScale);
    }
  });

  return (
    <group position={[x, pad.y, z]}>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.045, 0]}>
        <planeGeometry args={[width * 1.02, depth * 1.02]} />
        <meshStandardMaterial
          ref={baseMatRef}
          color={padColor}
          emissive={padColor}
          emissiveIntensity={0.75}
          roughness={0.24}
          metalness={0.08}
        />
      </mesh>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]}>
        <ringGeometry args={[innerRadius, outerRadius, 44]} />
        <meshBasicMaterial
          color={accentColor}
          transparent
          opacity={0.22}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh ref={haloRef} rotation={[Math.PI / 2, 0, 0]} position={[0, 0.18, 0]}>
        <torusGeometry args={[outerRadius, 0.08, 12, 40]} />
        <meshBasicMaterial
          ref={haloMatRef}
          color={accentColor}
          transparent
          opacity={0.24}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <mesh position={[0, 1.1, 0]}>
        <cylinderGeometry args={[beamRadius, beamRadius * 0.62, 2.2, 18, 1, true]} />
        <meshBasicMaterial
          ref={beamMatRef}
          color={padColor}
          transparent
          opacity={0.16}
          depthWrite={false}
          side={THREE.DoubleSide}
          toneMapped={false}
        />
      </mesh>
      <mesh
        ref={flashRef}
        rotation={[-Math.PI / 2, 0, 0]}
        position={[0, 0.14, 0]}
      >
        <ringGeometry args={[outerRadius * 0.45, outerRadius * 1.15, 44]} />
        <meshBasicMaterial
          ref={flashMatRef}
          color="#ffffff"
          transparent
          opacity={0}
          depthWrite={false}
          toneMapped={false}
        />
      </mesh>
      <pointLight
        ref={glowLightRef}
        position={[0, 1.05, 0]}
        color={accentColor}
        intensity={0.7}
        distance={4.6}
        decay={1.8}
      />
    </group>
  );
}
