import type * as THREE from "three";

/** What three keeps of a shader; its types leave `isReady` out. */
type Program = THREE.WebGLProgram & { isReady(): boolean };

/** With a shader's first use three reads its log and its inputs, 3 ms each: a lot of them ends after this long. */
const SLICE_MS = 3;

/** How often the graphics card is asked whether it is done. */
const ASK_EVERY_MS = 10;

/**
 * The one way to build shaders ahead of the first draw: starts all of `objects` side by
 * side, in the lights of `scene` (without one: their own), and resolves when they can be
 * drawn with. Not `gl.compileAsync`: that looks its materials up again at every question,
 * so it throws in a timer and never ends when one was thrown away meanwhile (another body
 * or graphics preset picked fast), nor does it end when the context is lost.
 *
 * It reads the scene before it returns; after that it only waits.
 */
export async function compileAhead(
  gl: THREE.WebGLRenderer,
  objects: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene | null = null,
): Promise<void> {
  const building = new Set<Program>();
  for (const material of gl.compile(objects, camera, scene)) {
    const { currentProgram } = gl.properties.get(material) as { currentProgram?: Program };
    if (currentProgram) building.add(currentProgram);
  }
  let lost = false;
  const onLost = () => {
    lost = true;
  };
  const canvas = gl.domElement;
  canvas.addEventListener("webglcontextlost", onLost);
  try {
    for (;;) {
      for (const program of building) {
        // `program` is gone once the last material with this shader is.
        if (!program.program || program.isReady()) building.delete(program);
      }
      if (lost || building.size === 0) return;
      await new Promise((resolve) => setTimeout(resolve, ASK_EVERY_MS));
    }
  } finally {
    canvas.removeEventListener("webglcontextlost", onLost);
  }
}

/**
 * Does the first use of all built shaders ahead of the first draw, a few at a time, each lot after a `pause`:
 * else the first frame does it for the whole map. `stopped`: no longer wanted.
 */
export async function readAhead(
  gl: THREE.WebGLRenderer,
  pause: () => Promise<void>,
  stopped: () => boolean,
): Promise<void> {
  let sliceEnds = 0;
  for (const program of [...gl.info.programs ?? []] as Program[]) {
    if (performance.now() >= sliceEnds) { // eslint-disable-line no-restricted-properties -- real time: what a slice costs
      await pause();
      if (stopped()) return;
      sliceEnds = performance.now() + SLICE_MS; // eslint-disable-line no-restricted-properties -- real time: as above
    }
    // `program` is gone once the last material with this shader is; one still being built would be waited for.
    if (program.program && program.isReady()) program.getUniforms();
  }
}
