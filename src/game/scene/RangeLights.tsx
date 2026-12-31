import type { MutableRefObject } from "react";
import type { TargetVisualHandle } from "../target-logic";
import type { ShadowQuality } from "../types";
import { DAY_ENVIRONMENT } from "./day-environment";
import { HALL_KEY_DIRECTION, HALL_LIGHTING } from "./hall/hall-environment";
import { SUN_DIRECTION } from "./runtime/sun-shadow";
import { SkyEnvironment } from "./SkyEnvironment";
import { SunLight } from "./SunLight";

/**
 * Everything that lights the map: sky colour, haze, sky light and the sun, or
 * under the roof of the range what stands for them. Only numbers differ.
 * The number of lights is part of every shader, so adding or removing one
 * during play compiles them all again. BlobShadows is not here: it needs the
 * characters in their pose of this frame, so it runs after GameplayRuntime.
 */
export function RangeLights({
  indoors,
  shadows,
  shadowQuality,
  targetVisualRegistryRef,
}: {
  /** The range is under a roof (hall/). */
  indoors: boolean;
  shadows: boolean;
  shadowQuality: ShadowQuality;
  targetVisualRegistryRef: MutableRefObject<Map<string, TargetVisualHandle>>;
}) {
  const light = indoors ? HALL_LIGHTING : DAY_ENVIRONMENT.lighting;
  return (
    <>
      <color attach="background" args={[light.background]} />
      <fog attach="fog" args={[light.fog, light.fogNear, light.fogFar]} />
      <SkyEnvironment intensity={light.environmentIntensity} indoors={indoors} />
      <hemisphereLight color={light.skyLight} groundColor={light.groundLight} intensity={light.hemisphereIntensity} />
      <SunLight
        intensity={light.sunIntensity}
        color={light.sunColor}
        direction={indoors ? HALL_KEY_DIRECTION : SUN_DIRECTION}
        shadows={shadows}
        quality={shadowQuality}
        targetVisualRegistryRef={targetVisualRegistryRef}
      />
    </>
  );
}
