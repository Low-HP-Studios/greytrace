import { useThree } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import { HitEffects } from "./HitEffectsWarmup";
import { holdPlay } from "./play-readiness";
import { buildAheadOfPlay } from "./runtime/build-ahead";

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
