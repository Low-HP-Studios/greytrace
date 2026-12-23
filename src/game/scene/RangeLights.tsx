import type { MutableRefObject } from "react";
import type { TargetVisualHandle } from "../target-logic";
import type { ShadowQuality } from "../types";
import { DAY_ENVIRONMENT } from "./day-environment";
import { SkyEnvironment } from "./SkyEnvironment";
import { SunLight } from "./SunLight";

const DAYLIGHT = DAY_ENVIRONMENT.lighting;

/**
 * Everything that lights the range: sky colour, haze, sky light and the sun.
 * The number of lights is part of every shader, so adding or removing one
 * during play compiles them all again. BlobShadows is not here: it needs the
 * characters in their pose of this frame, so it runs after GameplayRuntime.
 */
export function RangeLights({
  shadows,
  shadowQuality,
  targetVisualRegistryRef,
}: {
  shadows: boolean;
  shadowQuality: ShadowQuality;
  targetVisualRegistryRef: MutableRefObject<Map<string, TargetVisualHandle>>;
}) {
  return (
    <>
      <color attach="background" args={[DAYLIGHT.background]} />
      <fog attach="fog" args={[DAYLIGHT.fog, DAYLIGHT.fogNear, DAYLIGHT.fogFar]} />
      <SkyEnvironment intensity={DAYLIGHT.environmentIntensity} />
      <hemisphereLight
        args={[DAYLIGHT.skyLight, DAYLIGHT.groundLight, DAYLIGHT.hemisphereIntensity]}
      />
      <SunLight
        intensity={DAYLIGHT.sunIntensity}
        color={DAYLIGHT.sunColor}
        shadows={shadows}
        quality={shadowQuality}
        targetVisualRegistryRef={targetVisualRegistryRef}
      />
    </>
  );
}
