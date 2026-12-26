import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { whenIdle } from "./gun-readiness";
import { HitEffects } from "./HitEffectsWarmup";
import { holdPlay } from "./play-readiness";
import { readAhead } from "./runtime/compile-ahead";
import { compileInPlayLights } from "./runtime/compile-for-play";

/** New parts of the map come in over some frames: it is looked at again this many times at most. */
const MOST_ROUNDS = 12;
const ROUND_MS = 100;

/**
 * Behind the menu: another graphics preset can need a new canvas (`antialias`) or other shaders (the shadows),
 * for the whole map. They are built here, side by side, and play is held back until they are there; else the
 * first frame of the range builds one after another and stands for seconds. The first canvas needs none of it:
 * the loading screen does that (`SceneBootCompiler`).
 */
export function RebuiltScenePreparation({ booted, inMenu, shadows, look, onStart }: {
  /** The loading screen is gone. */
  booted: boolean;
  inMenu: boolean;
  /** The setting. */
  shadows: boolean;
  /** What else of the graphics settings is part of the map's shaders. */
  look: string;
  onStart: () => void;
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
    onStart();
    void (async () => {
      let count = -1;
      for (let round = 0; round < MOST_ROUNDS && !left; round += 1) {
        await new Promise((resolve) => window.setTimeout(resolve, ROUND_MS));
        await whenIdle();
        if (left) return;
        await compileInPlayLights(gl, scene, camera, scene, shadows);
        const now = gl.info.programs?.length ?? 0;
        if (now === count) break;
        count = now;
      }
      await readAhead(gl, whenIdle, () => left);
      if (!left) builtRef.current = wanted;
    })().catch((error: unknown) => console.warn("[Scene] Getting ready for play failed", error)).finally(letGo);
    return () => {
      left = true;
      letGo();
    };
  }, [booted, camera, gl, inMenu, onStart, scene, shadows, wanted]);

  // Not drawn, only built with the rest: on the range they are there once play has started.
  return inMenu ? <group visible={false}><HitEffects /></group> : null;
}
