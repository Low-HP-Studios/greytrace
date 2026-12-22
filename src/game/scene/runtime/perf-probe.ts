import type * as THREE from "three";

/**
 * Performance probe. Off unless the page is opened with `?perfprobe` (works in
 * the production build too, so it can measure what players get). Then
 * `window.__probe` holds running totals since the last `window.__probeReset()`:
 *
 * - `frames`: rendered frames;
 * - `frameJsMs`: JS time of the r3f frame (all useFrame callbacks + render);
 * - `useFrameMs`: the useFrame callbacks alone;
 * - `steppedFrames`: frames that moved game time (delta above 0). The behaviour
 *   probe's driver holds the clock still while loading and checks this stays 0;
 * - `renderMs`: `gl.render` alone (scene traversal, skinning, uniforms, draws);
 * - `gameRootRenders` / `sceneRenders` / `runtimeRenders`: React renders of
 *   GameRoot, Scene and GameplayRuntime;
 * - `draws` / `triangles`: summed `renderer.info` counts (main pass only:
 *   three resets `info` after the shadow pass);
 * - `shadowDraws` / `shadowMs`: draw calls and JS time of the shadow-map pass;
 * - `dpr` / `bufferWidth` / `bufferHeight`: the current drawing buffer.
 *
 * `window.__r3f()` returns the r3f root state for ad-hoc inspection.
 * Nothing is allocated per frame.
 */
export const PERF_PROBE_ENABLED = typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("perfprobe");

type ProbeTotals = {
  frames: number;
  frameJsMs: number;
  useFrameMs: number;
  steppedFrames: number;
  renderMs: number;
  gameRootRenders: number;
  sceneRenders: number;
  runtimeRenders: number;
  draws: number;
  triangles: number;
  shadowDraws: number;
  shadowMs: number;
  dpr: number;
  bufferWidth: number;
  bufferHeight: number;
  renderScale: number;
};

export const perfProbe: ProbeTotals = {
  frames: 0,
  frameJsMs: 0,
  useFrameMs: 0,
  steppedFrames: 0,
  renderMs: 0,
  gameRootRenders: 0,
  sceneRenders: 0,
  runtimeRenders: 0,
  draws: 0,
  triangles: 0,
  shadowDraws: 0,
  shadowMs: 0,
  dpr: 0,
  bufferWidth: 0,
  bufferHeight: 0,
  renderScale: 1,
};

function resetProbe() {
  perfProbe.frames = 0;
  perfProbe.frameJsMs = 0;
  perfProbe.useFrameMs = 0;
  perfProbe.steppedFrames = 0;
  perfProbe.renderMs = 0;
  perfProbe.gameRootRenders = 0;
  perfProbe.sceneRenders = 0;
  perfProbe.runtimeRenders = 0;
  perfProbe.draws = 0;
  perfProbe.triangles = 0;
  perfProbe.shadowDraws = 0;
  perfProbe.shadowMs = 0;
}

if (PERF_PROBE_ENABLED) {
  const globals = window as unknown as Record<string, unknown>;
  globals.__probe = perfProbe;
  globals.__probeReset = resetProbe;
}

/** Counts a React render of the named component (no-op without ?perfprobe). */
export function countProbeRender(kind: "gameRootRenders" | "sceneRenders" | "runtimeRenders") {
  if (PERF_PROBE_ENABLED) {
    perfProbe[kind] += 1;
  }
}

let frameStartMs = 0;

/** Marks the start of the r3f frame (before every useFrame callback). */
export function markProbeFrameStart(_state: unknown, delta: number) {
  frameStartMs = performance.now();
  if (delta > 0) perfProbe.steppedFrames += 1;
}

/** Wraps `gl.render` so each render adds its timings to the probe. */
export function instrumentRenderer(renderer: THREE.WebGLRenderer) {
  const originalRender = renderer.render;
  const shadowMap = renderer.shadowMap;
  const originalShadowRender = shadowMap.render;
  shadowMap.render = function probedShadowRender(lights, scene, camera) {
    // info is reset after this pass, so the count since the last frame's
    // totals is the shadow pass's own.
    const callsBefore = renderer.info.render.calls;
    const start = performance.now();
    originalShadowRender.call(shadowMap, lights, scene, camera);
    perfProbe.shadowMs += performance.now() - start;
    perfProbe.shadowDraws += renderer.info.render.calls - callsBefore;
  };
  renderer.render = function probedRender(scene, camera) {
    const start = performance.now();
    perfProbe.useFrameMs += start - frameStartMs;
    originalRender.call(renderer, scene, camera);
    const end = performance.now();
    perfProbe.renderMs += end - start;
    perfProbe.frameJsMs += end - frameStartMs;
    perfProbe.frames += 1;
    perfProbe.draws += renderer.info.render.calls;
    perfProbe.triangles += renderer.info.render.triangles;
    perfProbe.dpr = renderer.getPixelRatio();
    perfProbe.bufferWidth = renderer.domElement.width;
    perfProbe.bufferHeight = renderer.domElement.height;
  };
  return () => {
    renderer.render = originalRender;
    shadowMap.render = originalShadowRender;
  };
}
