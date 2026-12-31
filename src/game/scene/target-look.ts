import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { gameNow } from "../game-clock";
import type { TargetColor, TargetState } from "../types";
import { createRobotMaterial, setRobotNumber, setRobotWounds } from "./robot-look";
import { getWounds } from "./robot-wounds";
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
 * What one target shows by itself, on the game's clock: the flash of a hit until `hitUntil`, its lights, which go
 * out when it falls, and its wounds (robot-wounds.ts). All of it is numbers in its bone texture, so nothing is swapped
 * and nobody else is lit.
 */
export function useTargetSignals(character: THREE.Object3D | null, { id, hp, maxHp, hitUntil, disabled }: TargetState): void {
  const skeleton = useMemo(() => {
    let found: THREE.Skeleton | null = null;
    character?.traverse((child) => {
      found ??= (child as THREE.SkinnedMesh).isSkinnedMesh ? (child as THREE.SkinnedMesh).skeleton : null;
    });
    return found as THREE.Skeleton | null;
  }, [character]);
  const flashRef = useRef(0);
  const darkRef = useRef(0);
  const wounds = getWounds(id);
  /** The version of the wounds its picture has, and the light of the chest line, which flickers. */
  const shownRef = useRef(-1);
  const chestRef = useRef(1);
  // A new life, another map, the menu, a challenge: whatever gives it its full health makes it whole.
  const isWhole = !disabled && hp >= maxHp;
  useLayoutEffect(() => {
    if (isWhole) wounds.clear();
  }, [isWhole, wounds]);

  // The clones of a rebuilt canvas have other bones.
  useEffect(() => {
    flashRef.current = 0;
    darkRef.current = 0;
    shownRef.current = -1;
  }, [skeleton]);

  useFrame(() => {
    if (!skeleton) return;
    const nowMs = gameNow();
    const remaining = hitUntil > 0 ? hitUntil - nowMs : 0;
    const flash = remaining > 0 ? Math.min(1, remaining / TARGET_FLASH_MS) ** 2 : 0;
    // The last hit is the one it fell by.
    const dark = disabled ? Math.min(1, (TARGET_FLASH_MS - remaining) / LIGHTS_OUT_MS) : 0;
    if (flash !== flashRef.current) setRobotNumber(skeleton, "flash", flashRef.current = flash);
    if (dark !== darkRef.current) setRobotNumber(skeleton, "dark", darkRef.current = dark);
    wounds.step(nowMs);
    if (wounds.version !== shownRef.current || wounds.chest !== chestRef.current) {
      shownRef.current = wounds.version;
      chestRef.current = wounds.chest;
      setRobotWounds(skeleton, wounds);
    }
  });
}
