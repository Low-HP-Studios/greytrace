import { useThree } from "@react-three/fiber";
import { useEffect } from "react";
import type * as THREE from "three";
import { getSession } from "../session";
import { type Stage, uploadTextures, whenIdle } from "./gun-readiness";
import { compileForPlay, drawForPlay } from "./runtime/compile-for-play";
import { disposeSkeletons } from "./runtime/skeleton-share";

/**
 * Gets a body ready for its first frame, in the menu too: its shaders are built side by
 * side with the lights of play (`shadows`: the setting), and its textures go to the graphics
 * card one by one, then it is drawn once unseen. Else the first frame of play does it all.
 */
export async function readyCharacter(
  { gl, camera, scene, shadows }: Stage & { shadows: boolean },
  model: THREE.Object3D,
  stopped: () => boolean,
): Promise<void> {
  const compiled = compileForPlay(gl, model, camera, scene, shadows);
  await uploadTextures(gl, model, whenIdle, stopped);
  await compiled;
  // In play its own frames have drawn it by now.
  await drawForPlay(gl, model, scene, shadows, whenIdle, () => stopped() || getSession().phase !== "menu");
}

/** The same for a character as soon as it is there. */
export function useCharacterReadiness(model: THREE.Object3D | null, shadows: boolean): void {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);

  useEffect(() => {
    if (!model) return;
    let left = false;
    void readyCharacter({ gl, camera, scene, shadows }, model, () => left);
    return () => {
      left = true;
    };
  }, [camera, gl, model, scene, shadows]);
}

/** Frees the bone textures of a character that is no longer drawn; everything else of it is shared or has an owner. */
export function useSkeletonRelease(character: THREE.Object3D | null): void {
  useEffect(() => () => {
    if (character) disposeSkeletons(character);
  }, [character]);
}
