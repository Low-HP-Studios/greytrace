import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { createSkyEnvironment } from "./sky-environment";

/**
 * Lights the scene with the sky (sky-environment.ts). It lives inside the
 * Canvas, so a canvas rebuilt after a context loss or an antialiasing change
 * makes its own map, and it sets it in a layout effect, before the first
 * frame and before SceneBootCompiler, so no material compiles twice.
 */
export function SkyEnvironment({ intensity }: { intensity: number }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  useLayoutEffect(() => {
    const target = createSkyEnvironment(gl);
    scene.environment = target.texture;
    return () => {
      if (scene.environment === target.texture) scene.environment = null;
      target.dispose();
    };
  }, [gl, scene]);

  useLayoutEffect(() => {
    scene.environmentIntensity = intensity;
  }, [intensity, scene]);

  return null;
}
