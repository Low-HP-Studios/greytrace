import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type * as THREE from "three";
import { whenIdle } from "./gun-readiness";
import { HitEffects } from "./HitEffectsWarmup";
import { holdPlay } from "./play-readiness";
import { readAhead } from "./runtime/compile-ahead";
import { compileInPlayLights } from "./runtime/compile-for-play";

/** New parts of the map come in over some frames: it is looked at again this many times at most. */
const MOST_ROUNDS = 12;
const ROUND_MS = 100;

/** Builds all shaders of `objects` as play needs them, until no new part comes any more, and uses each once. */
export async function buildAheadOfPlay(
  gl: THREE.WebGLRenderer, objects: THREE.Object3D, camera: THREE.Camera, scene: THREE.Scene, shadows: boolean, stopped: () => boolean,
) {
  let count = -1;
  for (let round = 0; round < MOST_ROUNDS && !stopped(); round += 1) {
    await new Promise((resolve) => window.setTimeout(resolve, ROUND_MS));
    await whenIdle();
    if (stopped()) return;
    await compileInPlayLights(gl, objects, camera, scene, shadows);
    const now = gl.info.programs?.length ?? 0;
    if (now === count) break;
    count = now;
  }
  await readAhead(gl, whenIdle, stopped);
}

/**
 * Behind the menu: another graphics preset can need a new canvas (`antialias`) or other shaders (the shadows),
 * for the whole map. They are built here, side by side, and play is held back until they are there; else the
 * first frame of the range builds one after another and stands for seconds. The first canvas needs none of it:
 * the loading screen does that (`SceneBootCompiler`).
 */
export function RebuiltScenePreparation({ booted, inMenu, shadows, look }: {
  /** The loading screen is gone. */
  booted: boolean;
  inMenu: boolean;
  /** The setting. */
  shadows: boolean;
  /** What else of the graphics settings is part of the map's shaders. */
  look: string;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const wanted = `${shadows} ${look}`;
  /** What the shaders of this canvas are built for: null on a canvas that came after the loading screen. */
  const builtRef = useRef<string | null>(booted ? null : wanted);

  useEffect(() => {
    // In play the frames build what they need.
    if (!inMenu || !booted) {
      builtRef.current = wanted;
      return;
    }
    if (builtRef.current === wanted) return;
    let left = false;
    const letGo = holdPlay();
    void buildAheadOfPlay(gl, scene, camera, scene, shadows, () => left).then(() => {
      if (!left) builtRef.current = wanted;
    }).catch((error: unknown) => console.warn("[Scene] Getting ready for play failed", error)).finally(letGo);
    return () => {
      left = true;
      letGo();
    };
  }, [booted, camera, gl, inMenu, scene, shadows, wanted]);

  // Not drawn, only built with the rest: on the range they are there once play has started.
  return inMenu ? <group visible={false}><HitEffects /></group> : null;
}
