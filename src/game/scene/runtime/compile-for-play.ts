import * as THREE from "three";
import { compileAhead } from "./compile-ahead";
import { WINDOW_NAME } from "./sight-glass";
import { disposeSkeletons } from "./skeleton-share";

/** Runs `work` with the renderer's shadows as they are in play. */
function withPlayShadows<T>(gl: THREE.WebGLRenderer, shadows: boolean, work: () => T): T {
  const { shadowMap } = gl;
  const { enabled, type } = shadowMap;
  shadowMap.enabled = shadows;
  // The canvas's own: `shadows="percentage"`, or `shadows={false}`. The type is part of every
  // shader, also of one without shadows.
  shadowMap.type = shadows ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
  try {
    return work();
  } finally {
    shadowMap.enabled = enabled;
    shadowMap.type = type;
  }
}

/** A character that is still faded out (`transparent`) is solid in play, which is part of its shaders too. */
function withSolidMaterials<T>(object: THREE.Object3D, work: () => T): T {
  const faded = new Set<THREE.Material>();
  object.traverse((child) => {
    for (const material of [(child as THREE.Mesh).material ?? []].flat()) {
      if (material.transparent) faded.add(material);
    }
  });
  for (const material of faded) material.transparent = false;
  try {
    return work();
  } finally {
    for (const material of faded) material.transparent = true;
  }
}

/** Runs `work` with the sun of `scene` casting as it does in play. */
function withPlayLights<T>(gl: THREE.WebGLRenderer, scene: THREE.Scene, shadows: boolean, work: () => T): T {
  const suns: { light: THREE.DirectionalLight; castShadow: boolean }[] = [];
  scene.traverseVisible((child) => {
    if (!(child instanceof THREE.DirectionalLight)) return;
    suns.push({ light: child, castShadow: child.castShadow });
    child.castShadow = shadows;
  });
  try {
    return withPlayShadows(gl, shadows, work);
  } finally {
    for (const { light, castShadow } of suns) light.castShadow = castShadow;
  }
}

/**
 * Starts building the shaders of `objects` side by side, with the shadows they
 * will have in play. The sun casts none behind the menu, and shadows are part
 * of every shader: built as they stand there, none would be used, and the
 * first frame of play would build the right ones one after another. Resolves
 * when they are ready.
 */
export function compileInPlayLights(
  gl: THREE.WebGLRenderer,
  objects: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  shadows: boolean,
): Promise<void> {
  // It reads all of this before it returns; after that it only waits.
  return withPlayLights(gl, scene, shadows, () => compileAhead(gl, objects, camera, scene));
}

/** The same for characters, which may still be faded out. */
export function compileForPlay(
  gl: THREE.WebGLRenderer,
  object: THREE.Object3D,
  camera: THREE.Camera,
  scene: THREE.Scene,
  shadows: boolean,
): Promise<void> {
  return withSolidMaterials(object, () => compileInPlayLights(gl, object, camera, scene, shadows));
}

/** What has been drawn unseen, per renderer: the shape and the material, with shadows or without. */
const drawn = new WeakMap<THREE.WebGLRenderer, WeakMap<THREE.BufferGeometry, Set<string>>>();

/** The meshes to draw, hidden ones too, but not the window of a sight: HitEffectsWarmup has that. */
function listMeshes(object: THREE.Object3D, meshes: THREE.Mesh[] = []): THREE.Mesh[] {
  if (object.name === WINDOW_NAME) return meshes;
  const mesh = object as THREE.Mesh;
  if (mesh.isMesh && !Array.isArray(mesh.material)) meshes.push(mesh);
  for (const child of object.children) listMeshes(child, meshes);
  return meshes;
}

const isDrawn = (gl: THREE.WebGLRenderer, { geometry, material }: THREE.Mesh, shadows: boolean) =>
  drawn.get(gl)?.get(geometry)?.has(`${(material as THREE.Material).uuid} ${shadows}`) ?? false;

function markDrawn(gl: THREE.WebGLRenderer, { geometry, material }: THREE.Mesh, shadows: boolean) {
  let shapes = drawn.get(gl);
  if (!shapes) drawn.set(gl, shapes = new WeakMap());
  let looks = shapes.get(geometry);
  if (!looks) shapes.set(geometry, looks = new Set());
  looks.add(`${(material as THREE.Material).uuid} ${shadows}`);
}

/** A scene of its own with lights like those of `scene` in play, drawn on a single pixel of the canvas. */
function createUnseenStage(gl: THREE.WebGLRenderer, scene: THREE.Scene, shadows: boolean) {
  const stage = new THREE.Scene();
  stage.fog = scene.fog;
  stage.environment = scene.environment;
  const lights: THREE.Light[] = [];
  scene.traverseVisible((child) => {
    if ((child as THREE.Light).isLight) lights.push((child as THREE.Light).clone());
  });
  for (const light of lights) {
    if (!(light instanceof THREE.DirectionalLight)) continue;
    light.castShadow = shadows;
    light.shadow.mapSize.set(16, 16);
    light.position.copy(BEHIND_CAMERA).y += 5;
    light.target.position.copy(BEHIND_CAMERA);
    light.target.updateMatrixWorld();
    Object.assign(light.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 0.1, far: 10 });
    light.shadow.camera.updateProjectionMatrix();
  }
  // A canvas that was only just made again has none yet.
  if (lights.length > 0) stage.add(...lights);
  const camera = new THREE.PerspectiveCamera();
  const viewport = new THREE.Vector4();
  // The shader of a shadow counts the lights of the frame before: without one it would be built for none.
  withPlayShadows(gl, shadows, () => gl.compile(new THREE.Group(), camera, stage));
  return {
    /** Builds the shaders of `objects` as if they were drawn into a shadow map. */
    compileForShadow: async (objects: THREE.Object3D) => {
      const map = new THREE.WebGLRenderTarget(1, 1);
      const { fog } = stage;
      const before = gl.getRenderTarget();
      stage.fog = null;
      gl.setRenderTarget(map);
      try {
        // It reads all of this before it returns.
        const compiled = withPlayShadows(gl, shadows, () => compileAhead(gl, objects, camera, stage));
        gl.setRenderTarget(before);
        stage.fog = fog;
        await compiled;
      } finally {
        gl.setRenderTarget(before);
        stage.fog = fog;
        map.dispose();
      }
    },
    draw: (object: THREE.Object3D) => {
      const { autoClear } = gl;
      gl.getViewport(viewport);
      gl.autoClear = false;
      gl.setViewport(0, 0, 1, 1);
      stage.add(object);
      try {
        withPlayShadows(gl, shadows, () => gl.render(stage, camera));
      } finally {
        stage.remove(object);
        gl.autoClear = autoClear;
        gl.setViewport(viewport);
      }
    },
    dispose: () => {
      for (const light of lights) light.dispose();
    },
  };
}

/** In the shadow's box of the unseen stage, but not in its picture. */
const BEHIND_CAMERA = new THREE.Vector3(0, 0, 5);

const shadowsBuilt = new WeakSet<THREE.WebGLRenderer>();

/**
 * Builds the shaders of all shadows. three has one material for them and changes it from object to object, but
 * looks for the right shader only when it goes from a character to a thing or to a row of them (palms). Which
 * one it takes for a picture or a side hangs on the order in which they are drawn, and that changes with every
 * body and gun. So all of them are built once, or one is missing in the first frame of play.
 */
export async function buildShadowShaders(
  gl: THREE.WebGLRenderer,
  scene: THREE.Scene,
  pause: () => Promise<void>,
  stopped: () => boolean,
): Promise<void> {
  if (shadowsBuilt.has(gl)) return;
  const geometry = new THREE.PlaneGeometry();
  const { count } = geometry.getAttribute("position");
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(new Uint16Array(count * 4), 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(new Float32Array(count * 4), 4));
  const picture = new THREE.Texture();
  const material = new THREE.MeshBasicMaterial();
  const bone = new THREE.Bone();
  const skeleton = new THREE.Skeleton([bone]);
  const thing = new THREE.Mesh(geometry, material);
  const character = new THREE.SkinnedMesh(geometry, material);
  character.bind(skeleton);
  const many = new THREE.InstancedMesh(geometry, material, 1);
  many.setMatrixAt(0, new THREE.Matrix4());
  character.boundingSphere = many.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 1);
  // A row in colors of its own: the rocks on the shore.
  const colored = many.clone();
  colored.setColorAt(0, new THREE.Color());
  // The palms' leaves, cut out of their picture: three makes such a shader for the one material and drops it
  // together with that one, so this is never thrown away. The range needs neither, but one goes outdoors from there.
  const leaves = many.clone();
  leaves.material = new THREE.MeshBasicMaterial({ map: picture, alphaTest: 0.5, side: THREE.DoubleSide });
  const looks = [
    { map: picture, side: THREE.DoubleSide, mesh: leaves, alphaTest: 0.5 },
    ...[null, picture].flatMap((map) =>
      [THREE.BackSide, THREE.DoubleSide, THREE.FrontSide].flatMap((side) =>
        [thing, character, many].map((mesh) => ({ map, side, mesh, alphaTest: 0 })))),
    { map: null, side: THREE.BackSide, mesh: colored, alphaTest: 0 },
  ] as const;
  const stage = createUnseenStage(gl, scene, true);
  // Side by side first, with materials like the one three keeps to itself; then each is drawn.
  const likeIts = new THREE.Group();
  for (const { map, side, mesh, alphaTest } of looks) {
    const copy: THREE.Mesh = mesh.clone();
    copy.material = new THREE.MeshDepthMaterial({ map, side, alphaTest });
    likeIts.add(copy);
  }
  try {
    await stage.compileForShadow(likeIts);
    for (const { map, side, mesh } of looks) {
      await pause();
      if (stopped()) return;
      if (mesh !== leaves) Object.assign(material, { map, shadowSide: side });
      mesh.position.copy(BEHIND_CAMERA);
      mesh.castShadow = true;
      stage.draw(mesh);
    }
    shadowsBuilt.add(gl);
  } finally {
    stage.dispose();
    for (const copy of likeIts.children) ((copy as THREE.Mesh).material as THREE.Material).dispose();
    skeleton.dispose();
    many.dispose();
    colored.dispose();
    leaves.dispose();
    material.dispose();
    geometry.dispose();
  }
}

/** A lot of unseen draws ends once it has taken this long. */
const SLICE_MS = 3;

/**
 * Draws objects once on a single pixel of the canvas, in lights like those of
 * `scene`: the graphics card finishes a shader, and gets the shape, only when
 * something is drawn with it. Only for behind the menu, where the canvas is
 * hidden. A few meshes at a time, each lot after a `pause`, and none twice: the
 * first draw of a shader can take 50 ms. What is hidden comes too: another sight may
 * be put on. `stopped`: no longer wanted.
 */
export async function drawForPlay(
  gl: THREE.WebGLRenderer,
  root: THREE.Object3D,
  scene: THREE.Scene,
  shadows: boolean,
  pause: () => Promise<void>,
  stopped: () => boolean,
): Promise<void> {
  const waiting = listMeshes(root).filter((mesh) => !isDrawn(gl, mesh, shadows));
  if (waiting.length === 0) return;
  const stage = createUnseenStage(gl, scene, shadows);
  try {
    let sliceEnds = 0;
    for (const mesh of waiting) {
      if (performance.now() >= sliceEnds) { // eslint-disable-line no-restricted-properties -- real time: what a slice costs
        await pause();
        if (stopped()) return;
        sliceEnds = performance.now() + SLICE_MS; // eslint-disable-line no-restricted-properties -- real time: as above
      }
      const { geometry, material, skeleton, bindMatrix, isSkinnedMesh } = mesh as THREE.SkinnedMesh;
      const twin = isSkinnedMesh ? new THREE.SkinnedMesh(geometry, material) : new THREE.Mesh(geometry, material);
      if (isSkinnedMesh) (twin as THREE.SkinnedMesh).bind(skeleton, bindMatrix);
      twin.frustumCulled = false;
      // A character casts none while it stands outside the shadow's box, as behind the menu (SunLight.tsx).
      twin.castShadow = mesh.castShadow || isSkinnedMesh;
      twin.receiveShadow = true;
      if (isSkinnedMesh) withSolidMaterials(twin, () => stage.draw(twin));
      else stage.draw(twin);
      markDrawn(gl, mesh, shadows);
    }
  } finally {
    stage.dispose();
    // Its bones get their texture back with the first real frame.
    disposeSkeletons(root);
  }
}

/** Whether all of it has been drawn unseen, so its first frame in play costs nothing. */
export const isDrawnForPlay = (gl: THREE.WebGLRenderer, root: THREE.Object3D, shadows: boolean) =>
  listMeshes(root).every((mesh) => isDrawn(gl, mesh, shadows));
