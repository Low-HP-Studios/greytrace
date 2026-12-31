import type * as THREE from "three";
import { whenIdle } from "../gun-readiness";
import { readAhead } from "./compile-ahead";
import { compileInPlayLights } from "./compile-for-play";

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
