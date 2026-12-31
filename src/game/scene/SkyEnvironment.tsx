import { useLayoutEffect } from "react";
import { useThree } from "@react-three/fiber";
import { createHallEnvironment } from "./hall/hall-environment";
import { createSkyEnvironment } from "./sky-environment";

/**
 * Lights the scene with the sky (sky-environment.ts), or with the lamps and
 * walls of the halls on the range (hall/hall-environment.ts). It lives inside the
 * Canvas, so a canvas rebuilt after a context loss or an antialiasing change
 * makes its own map, and it sets it in a layout effect, before the first
 * frame and before SceneBootCompiler, so no material compiles twice.
 */
export function SkyEnvironment({ intensity, indoors }: { intensity: number; indoors: boolean }) {
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);

  useLayoutEffect(() => {
    const target = indoors ? createHallEnvironment(gl) : createSkyEnvironment(gl);
    scene.environment = target.texture;
    return () => {
      if (scene.environment === target.texture) scene.environment = null;
      target.dispose();
    };
  }, [gl, indoors, scene]);

  useLayoutEffect(() => {
    scene.environmentIntensity = intensity;
  }, [intensity, scene]);

  return null;
}
