import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { HPBar } from "../Targets";
import { createSightWarmup } from "./runtime/sight-glass";
import { muzzleFlashGeometry, muzzleFlashMaterial } from "./runtime/shot-fx/muzzle-flash";

/** Frames the warm-up stays in the scene; the first ones are under the fade-in. */
const WARMUP_FRAMES = 4;
/** Smaller than a pixel: drawn, but not seen. */
const WARMUP_SCALE = 0.0002;

/** What only appears with a shot or a hit. RebuiltScenePreparation builds its shaders behind the menu. */
export function HitEffects() {
  const [sight] = useState(createSightWarmup);
  return (
    <>
      <HPBar hp={1} maxHp={2} />
      {/* The gun that carries the flash may still be hidden (a scope, a holster). */}
      <mesh geometry={muzzleFlashGeometry} material={muzzleFlashMaterial} dispose={null} />
      {/* The first look through a sight. */}
      {sight.map((object) => <primitive key={object.uuid} object={object} dispose={null} />)}
    </>
  );
}

/**
 * Draws what only appears with a shot or a hit once, while the range fades in:
 * the first draw of a material builds its shader, which froze the game at the
 * first hit of a session. The HUD side is `HitFeedbackWarmup` in
 * hud/HitFeedback.tsx. (Tracers, impacts and bullet marks are drawn every
 * frame, even with none to show, and need no help: ShotEffects.tsx.)
 */
export function HitEffectsWarmup() {
  const groupRef = useRef<THREE.Group>(null);
  const framesRef = useRef(0);
  const [done, setDone] = useState(false);

  useFrame(({ camera }) => {
    const group = groupRef.current;
    if (!group) return;
    group.position.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    framesRef.current += 1;
    if (framesRef.current > WARMUP_FRAMES) setDone(true);
  });

  if (done) return null;
  return (
    <group ref={groupRef} scale={WARMUP_SCALE}>
      <HitEffects />
    </group>
  );
}
