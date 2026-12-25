/**
 * Still pictures of the player's body in its clothes for the Loadout page: the
 * body from the front and from behind on one picture, a sheet with a card per
 * outfit and one with a close-up per cloth. Drawn by the gun pictures' renderer, in its queue and
 * in its light, with the same shader as in play (fp-body.ts).
 */
import * as THREE from "three";
import { loadGlbAsset } from "../AssetLoader";
import { getCharacterById } from "../characters";
import { loadCharacterClipSet } from "../scene/character-clip-set";
import { createFirstPersonBody, disposeFirstPersonBody, type FirstPersonBody } from "../scene/runtime/fp-body";
import { shareCharacterSkeletons } from "../scene/runtime/skeleton-share";
import { type OutfitId, OUTFITS, SUIT_PATTERNS, type SuitChoice } from "../suits/catalog";
import { createOwnCopies, getPicture, getPictureRenderer, lightPictureScene, toImageUrl } from "./gun-thumbnails";

const WIDTH = 416;
const HEIGHT = 480;
/** Height of the picture on the body, metres. */
const VIEW_HEIGHT = 1.94;
/** Front and back view: where the body stands across the picture (metres), and how far it is turned. */
const VIEWS = [
  { across: -0.37, turn: THREE.MathUtils.degToRad(28) },
  { across: 0.39, turn: THREE.MathUtils.degToRad(208) },
] as const;
/** Width and height of one picture on a sheet, CSS pixels. */
const CARD = [140, 168] as const;
const SWATCH = [140, 90] as const;
/** On a card: head and chest, metres. */
const CARD_VIEW_HEIGHT = 0.83;
const CARD_ABOVE_CHEST = 0.19;
/** On a swatch: chest and sleeve, metres. */
const SWATCH_VIEW_HEIGHT = 0.36;
const FOV = 16;

type BodyStage = {
  scene: THREE.Scene;
  holder: THREE.Group;
  body: FirstPersonBody;
  /** Height of the chest joint. */
  chest: number;
  camera: THREE.PerspectiveCamera;
  dispose: () => void;
};

/** The one body kept ready to draw. */
let current: { characterId: string; stage: Promise<BodyStage | null> } | null = null;

function dropStage() {
  void current?.stage.then((stage) => stage?.dispose());
  current = null;
}

/** Takes the shadow round the feet and lets it fade out before the picture's edge would cut it. */
function createGround() {
  const material = new THREE.ShadowMaterial({ opacity: 0.55 });
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGround = position.xz;");
    shader.fragmentShader = shader.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vGround;")
      .replace("#include <tonemapping_fragment>", "gl_FragColor.a *= smoothstep(0.55, 0.15, length(vGround));");
  };
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2).rotateX(-Math.PI / 2), material);
  ground.receiveShadow = true;
  return ground;
}

async function createStage(
  characterId: string,
  renderer: THREE.WebGLRenderer,
  skyLight: THREE.Texture | null,
): Promise<BodyStage | null> {
  const { modelUrl, animationUrl } = getCharacterById(characterId);
  const [source, clips, { clone }] = await Promise.all([
    loadGlbAsset(modelUrl),
    animationUrl ? loadCharacterClipSet(animationUrl) : null,
    import("three/examples/jsm/utils/SkeletonUtils.js"),
  ]);
  if (!source) return null;
  const model = clone(source) as THREE.Group;
  shareCharacterSkeletons(model);
  const own = createOwnCopies();
  own.adopt(model);
  const body = createFirstPersonBody(model);
  if (!body) {
    own.dispose();
    return null;
  }
  model.traverse((object) => {
    object.frustumCulled = false;
    object.castShadow = object.receiveShadow = (object as THREE.Mesh).isMesh;
  });
  const stand = clips?.get("idle");
  if (stand) {
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(stand).play();
    mixer.setTime(0);
  }

  const scene = new THREE.Scene();
  const sun = lightPictureScene(scene, skyLight);
  sun.position.multiplyScalar(4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 2, bottom: -1.2, near: 0.1, far: 10 });
  const holder = new THREE.Group();
  const ground = createGround();
  holder.add(model, ground);
  scene.add(holder);

  renderer.shadowMap.enabled = true;
  const camera = new THREE.PerspectiveCamera(FOV, WIDTH / HEIGHT, 1, 20);
  await renderer.compileAsync(scene, camera);
  return {
    scene,
    holder,
    body,
    chest: body.chest?.getWorldPosition(new THREE.Vector3()).y ?? 1.2,
    camera,
    dispose: () => {
      disposeFirstPersonBody(body);
      own.dispose();
      body.meshes[0].skeleton.dispose();
      ground.geometry.dispose();
      ground.material.dispose();
      sun.dispose();
    },
  };
}

async function getStage(characterId: string) {
  const { renderer, skyLight } = getPictureRenderer(dropStage);
  if (current?.characterId !== characterId) {
    dropStage();
    current = { characterId, stage: createStage(characterId, renderer, skyLight) };
  }
  const asked = current;
  const stage = await asked?.stage;
  // The body's file is missing: the next picture tries again.
  if (!stage && current === asked) current = null;
  return stage ? { renderer, stage } : null;
}

/** Looks along +X at a point, with `height` metres in the picture. */
function aim(camera: THREE.PerspectiveCamera, at: THREE.Vector3, height: number, aspect: number) {
  camera.aspect = aspect;
  const distance = height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  camera.position.set(at.x - distance, at.y + distance * 0.05, at.z);
  camera.lookAt(at);
  camera.near = distance - 1;
  camera.far = distance + 4;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

function place(stage: BodyStage, across: number, turn: number) {
  // The camera looks along +X, so the body faces it at a quarter turn to the left.
  stage.holder.position.set(0, 0, across);
  stage.holder.rotation.y = -Math.PI / 2 + turn;
  stage.scene.updateMatrixWorld(true);
}

/** The body in a suit, from the front and from behind (image URL). */
export function getSuitPicture(characterId: string, suit: SuitChoice): Promise<string | null> {
  return getPicture(`suit|${characterId}|${suit.outfit}|${suit.pattern}|${suit.color}|${suit.hat}|${suit.hair}|${suit.hairColor}`, async (forget) => {
    const ready = await getStage(characterId);
    if (!ready) return null;
    const { renderer, stage } = ready;
    if (!await stage.body.suit.wear(suit)) forget();
    renderer.setSize(WIDTH, HEIGHT, false);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, WIDTH, HEIGHT);
    renderer.clear();
    renderer.autoClear = false;
    aim(stage.camera, new THREE.Vector3(0, VIEW_HEIGHT * 0.455, 0), VIEW_HEIGHT, WIDTH / HEIGHT);
    for (const { across, turn } of VIEWS) {
      place(stage, across, turn);
      renderer.clearDepth();
      renderer.render(stage.scene, stage.camera);
    }
    renderer.autoClear = true;
    return toImageUrl(renderer.domElement);
  });
}

/** Small pictures of one body in several suits, side by side on one image: show one with `getSheetStyle`. */
function drawSheet(
  characterId: string,
  suits: readonly SuitChoice[],
  [width, height]: readonly [number, number],
  aimAt: (stage: BodyStage) => void,
): Promise<string | null> {
  const key = suits.map(({ outfit, pattern, color, hat, hair, hairColor }) => `${outfit} ${pattern} ${color} ${hat} ${hair} ${hairColor}`).join();
  return getPicture(`suit-sheet|${characterId}|${width}|${key}`, async (forget) => {
    const ready = await getStage(characterId);
    if (!ready) return null;
    const { renderer, stage } = ready;
    // First the files, which may take a while: `wear` waits for them, and the canvas is not touched before.
    // One that is missing is asked for once, and shown as the fitted suit until the next try.
    // The hair, the same on all of them, is asked for alone, or its missing file would count against every outfit.
    const missing = new Set<OutfitId>();
    if (!await stage.body.suit.wear({ ...suits[0], outfit: "none" })) {
      forget();
      suits = suits.map((suit) => ({ ...suit, hair: "buzz" }));
    }
    for (const suit of suits) {
      if (!missing.has(suit.outfit) && !await stage.body.suit.wear(suit)) missing.add(suit.outfit);
    }
    if (missing.size > 0) forget();
    renderer.setSize(width * suits.length, height, false);
    renderer.setScissorTest(false);
    renderer.clear();
    renderer.setScissorTest(true);
    aimAt(stage);
    place(stage, 0, VIEWS[0].turn);
    for (const [index, suit] of suits.entries()) {
      await stage.body.suit.wear(missing.has(suit.outfit) ? { ...suit, outfit: "fitted" } : suit);
      renderer.setViewport(index * width, 0, width, height);
      renderer.setScissor(index * width, 0, width, height);
      renderer.render(stage.scene, stage.camera);
    }
    return toImageUrl(renderer.domElement);
  });
}

/** Head and chest in every outfit, in the cloth, colour and hat of `suit`. */
export function getOutfitCards(characterId: string, suit: SuitChoice): Promise<string | null> {
  return drawSheet(characterId, OUTFITS.map(({ id }) => ({ ...suit, outfit: id })), CARD, ({ camera, chest }) =>
    aim(camera, new THREE.Vector3(0, chest + CARD_ABOVE_CHEST, -0.03), CARD_VIEW_HEIGHT, CARD[0] / CARD[1]));
}

/** Close-ups of the outfit of `suit` in every cloth, in its colour. */
export function getSuitSwatches(characterId: string, suit: SuitChoice): Promise<string | null> {
  const suits = SUIT_PATTERNS.map(({ id }) => ({ ...suit, pattern: id, hat: false, hair: "none" as const }));
  return drawSheet(characterId, suits, SWATCH, ({ camera, chest }) =>
    aim(camera, new THREE.Vector3(0, chest - 0.02, 0.06), SWATCH_VIEW_HEIGHT, SWATCH[0] / SWATCH[1]));
}

/** CSS background that shows the picture of one option in a box of any size; the sheet has them in the same order. */
export function getSheetStyle(sheet: string, options: readonly { id: string }[], id: string) {
  const index = options.findIndex((option) => option.id === id);
  return {
    backgroundImage: `url("${sheet}")`,
    backgroundSize: `${options.length * 100}% 100%`,
    backgroundPosition: `${(index * 100) / (options.length - 1)}% 0`,
  };
}
