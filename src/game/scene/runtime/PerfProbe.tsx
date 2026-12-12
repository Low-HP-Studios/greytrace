import { useEffect } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import {
  instrumentRenderer,
  markProbeFrameStart,
  PERF_PROBE_ENABLED,
} from "./perf-probe";

/** Mount inside the r3f Canvas; does nothing without `?perfprobe`. */
export function PerfProbe() {
  return PERF_PROBE_ENABLED ? <PerfProbeActive /> : null;
}

function PerfProbeActive() {
  const gl = useThree((state) => state.gl);
  const get = useThree((state) => state.get);

  useEffect(() => {
    (window as unknown as Record<string, unknown>).__r3f = get;
    return instrumentRenderer(gl);
  }, [get, gl]);

  // Runs before every other useFrame callback.
  useFrame(markProbeFrameStart, -10_000);

  return null;
}
