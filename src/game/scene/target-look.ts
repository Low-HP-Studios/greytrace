import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameNow } from "../game-clock";
import type { TargetColor } from "../types";
import { createRobotMaterial, setRobotNumber } from "./robot-look";
import { TARGET_FLASH_MS } from "./scene-constants";

/** The look of the range dummies and bots: the robot in the target colour of the settings (robot-look.ts). */
export type TargetLook = {
  setColor: (color: TargetColor) => void;
  dispose: () => void;
};

/** Gives a prepared model its material, which every dummy and bot cloned from it shares. */
export function createTargetLook(model: THREE.Object3D): TargetLook {
  const material = createRobotMaterial();
  model.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (mesh.isMesh) mesh.material = material;
  });
  return {
    setColor: (color) => material.setColor(color),
    dispose: () => material.dispose(),
  };
}

/** The lights of one that falls go out in this time. */
const LIGHTS_OUT_MS = 420;

/**
 * What one target shows by itself, on the game's clock: the flash of a hit until `hitUntil`, and its lights, which go
 * out when it falls. Both are numbers in its bone texture, so nothing is swapped and nobody else is lit.
 */
export function useTargetSignals(character: THREE.Object3D | null, { hitUntil, disabled }: { hitUntil: number; disabled: boolean }): void {
  const skeleton = useMemo(() => {
    let found: THREE.Skeleton | null = null;
    character?.traverse((child) => {
      found ??= (child as THREE.SkinnedMesh).isSkinnedMesh ? (child as THREE.SkinnedMesh).skeleton : null;
    });
    return found as THREE.Skeleton | null;
  }, [character]);
  const flashRef = useRef(0);
  const darkRef = useRef(0);

  // The clones of a rebuilt canvas have other bones.
  useEffect(() => {
    flashRef.current = 0;
    darkRef.current = 0;
  }, [skeleton]);

  useFrame(() => {
    if (!skeleton) return;
    const remaining = hitUntil > 0 ? hitUntil - gameNow() : 0;
    const flash = remaining > 0 ? Math.min(1, remaining / TARGET_FLASH_MS) ** 2 : 0;
    // The last hit is the one it fell by.
    const dark = disabled ? Math.min(1, (TARGET_FLASH_MS - remaining) / LIGHTS_OUT_MS) : 0;
    if (flash !== flashRef.current) setRobotNumber(skeleton, "flash", flashRef.current = flash);
    if (dark !== darkRef.current) setRobotNumber(skeleton, "dark", darkRef.current = dark);
  });
}
