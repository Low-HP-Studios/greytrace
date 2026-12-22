import { useRef, useState } from "react";
import { useFrame } from "@react-three/fiber";
import type * as THREE from "three";
import { HPBar } from "../Targets";

/** Frames the warm-up stays in the scene; the first ones are under the fade-in. */
const WARMUP_FRAMES = 4;
/** Smaller than a pixel: drawn, but not seen. */
const WARMUP_SCALE = 0.0002;

/**
 * Draws what only appears on a hit once, while the range fades in. The first
 * draw of a material builds its shader, which froze the game for about 40 ms
 * at the first hit of a session. (Marks, blood, flash and tracer are always in
 * the scene and need no help.)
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
      <HPBar hp={1} maxHp={2} />
    </group>
  );
}
