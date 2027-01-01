/**
 * The small pictures of Customize, for the character: a card with head and chest per outfit, a head per hair style
 * and a close-up per cloth, each kind side by side on one image. The live view's own renderer draws them (`LiveView.stamp`),
 * with a second body that stands still, in the same light and with the same shaders as the big one.
 */
import * as THREE from "three";
import { loadGlbAsset } from "../AssetLoader";
import { getCharacterById } from "../characters";
import { loadCharacterClipSet } from "../scene/character-clip-set";
import { compileAhead } from "../scene/runtime/compile-ahead";
import { createFirstPersonBody, disposeFirstPersonBody, type FirstPersonBody } from "../scene/runtime/fp-body";
import { shareCharacterSkeletons } from "../scene/runtime/skeleton-share";
import { DEFAULT_SUIT, type OutfitId, OUTFITS, SUIT_PATTERNS } from "../suits/catalog";
import { HAIR_STYLES, type HairId } from "../suits/hair-catalog";
import { type BodyLook, createGround } from "./inspector/body-model";
import type { LiveView } from "./inspector/live-view";
import { createOwnCopies, lightPictureScene, nextFrame } from "./inspector/menu-scene";

/** One picture on a sheet, pixels. */
const CARD = [280, 336] as const;
const CLOTH = [280, 180] as const;
const HAIR = [168, 168] as const;
/** On a card: head and chest, metres. */
const CARD_VIEW_HEIGHT = 0.83;
const CARD_ABOVE_CHEST = 0.19;
/** On a cloth: chest and sleeve, metres. */
const CLOTH_VIEW_HEIGHT = 0.36;
/** On a picture of hair: the whole head and some of the neck, metres. */
const HAIR_VIEW_HEIGHT = 0.31;
const HAIR_ABOVE_HEAD = 0.075;
/** The body faces the camera at a quarter turn; a little beside it one sees its shape. */
const TURN = -Math.PI / 2 + THREE.MathUtils.degToRad(28);
/** Further round for hair: a knot is at the back. */
const HAIR_TURN = -Math.PI / 2 + THREE.MathUtils.degToRad(55);
const FOV = 16;
/** Sheets kept at once, oldest use first. */
const MAX_SHEETS = 12;

type Sheet = {
  /** Everything on the picture that can change. What the player looks like and is seen here belongs in it. */
  key: string;
  looks: readonly BodyLook[];
  size: readonly [number, number];
  turn: number;
  aim: (stage: BodyStage) => void;
};

/** Head and chest in every outfit, in the cloth, color, hat and hair he has on. */
export function describeOutfitCards({ characterId, suit }: BodyLook): Sheet {
  return {
    key: `outfits|${characterId}|${suit.pattern}|${suit.color}|${suit.hat}|${suit.hair}|${suit.hairColor}`,
    looks: OUTFITS.map(({ id }) => ({ characterId, suit: { ...suit, outfit: id } })),
    size: CARD,
    turn: TURN,
    aim: ({ camera, chest }) => aim(camera, 0, chest + CARD_ABOVE_CHEST, -0.03, CARD_VIEW_HEIGHT, CARD[0] / CARD[1]),
  };
}

/** Close-ups of his outfit in every cloth, in his color. The head is not on them, so no hair is loaded. */
export function describeClothCards({ characterId, suit }: BodyLook): Sheet {
  return {
    key: `cloths|${characterId}|${suit.outfit}|${suit.color}`,
    looks: SUIT_PATTERNS.map(({ id }) => ({ characterId, suit: { ...suit, pattern: id, hat: false, hair: "none" as const } })),
    size: CLOTH,
    turn: TURN,
    aim: ({ camera, chest }) => aim(camera, 0, chest - 0.02, 0.06, CLOTH_VIEW_HEIGHT, CLOTH[0] / CLOTH[1]),
  };
}

/** His head with every style in his hair color, never with a hat. Over the T-shirt, so clothes change nothing here. */
export function describeHairCards({ characterId, suit }: BodyLook): Sheet {
  return {
    key: `hair|${characterId}|${suit.hairColor}`,
    looks: HAIR_STYLES.map(({ id }) => ({ characterId, suit: { ...DEFAULT_SUIT, hair: id, hairColor: suit.hairColor } })),
    size: HAIR,
    turn: HAIR_TURN,
    aim: ({ camera, head }) => aim(camera, 0, head + HAIR_ABOVE_HEAD, 0, HAIR_VIEW_HEIGHT, HAIR[0] / HAIR[1]),
  };
}

type BodyStage = {
  scene: THREE.Scene;
  /** Turns the body. */
  holder: THREE.Group;
  body: FirstPersonBody;
  /** Heights of these joints. */
  chest: number;
  head: number;
  camera: THREE.PerspectiveCamera;
  dispose: () => void;
};

async function createStage(characterId: string, view: LiveView, stopped: () => boolean): Promise<BodyStage | null> {
  const { modelUrl, animationUrl } = getCharacterById(characterId);
  const [source, clips, { clone }] = await Promise.all([
    loadGlbAsset(modelUrl),
    animationUrl ? loadCharacterClipSet(animationUrl) : null,
    import("three/examples/jsm/utils/SkeletonUtils.js"),
  ]);
  await nextFrame();
  if (!source || stopped()) return null;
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
    object.castShadow = object.receiveShadow = (object as THREE.Mesh).isMesh === true;
  });
  const stand = clips?.get("idle");
  if (stand) {
    const mixer = new THREE.AnimationMixer(model);
    mixer.clipAction(stand).play();
    mixer.setTime(0);
  }

  const scene = new THREE.Scene();
  const sun = lightPictureScene(scene, view.skyLight);
  sun.position.multiplyScalar(4);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.normalBias = 0.01;
  Object.assign(sun.shadow.camera, { left: -1.2, right: 1.2, top: 2, bottom: -1.2, near: 0.1, far: 10 });
  const holder = new THREE.Group();
  const ground = createGround(1.2, 0.55);
  holder.add(model, ground);
  scene.add(holder);
  scene.updateMatrixWorld(true);
  const camera = new THREE.PerspectiveCamera(FOV, 1, 1, 20);
  const dispose = () => {
    disposeFirstPersonBody(body);
    own.dispose();
    body.meshes[0].skeleton.dispose();
    ground.geometry.dispose();
    ground.material.dispose();
    sun.dispose();
  };
  await compileAhead(view.renderer, scene, camera).catch(() => undefined);
  if (stopped()) {
    dispose();
    return null;
  }
  const heightOf = (joint: THREE.Object3D | null | undefined, otherwise: number) =>
    joint?.getWorldPosition(new THREE.Vector3()).y ?? otherwise;
  return { scene, holder, body, chest: heightOf(body.chest, 1.2), head: heightOf(model.getObjectByName("Head"), 1.6), camera, dispose };
}

/** Looks along +X at a point, with `height` metres in the picture. */
function aim(camera: THREE.PerspectiveCamera, x: number, y: number, z: number, height: number, aspect: number) {
  camera.aspect = aspect;
  const distance = height / 2 / Math.tan(THREE.MathUtils.degToRad(FOV / 2));
  camera.position.set(x - distance, y + distance * 0.05, z);
  camera.lookAt(x, y, z);
  camera.near = distance - 1;
  camera.far = distance + 4;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

function toImageUrl(canvas: HTMLCanvasElement): Promise<string | null> {
  return new Promise((resolve) => {
    canvas.toBlob((blob) => {
      if (!blob) {
        resolve(null);
        return;
      }
      // Decoded first, or the cards are empty for a moment when they change.
      const image = new Image();
      image.src = URL.createObjectURL(blob);
      image.decode().then(() => resolve(image.src), () => resolve(image.src));
    }, "image/png");
  });
}

export class SuitPictures {
  private readonly sheets = new Map<string, Promise<string | null>>();
  /** What was asked for last, by kind: older ones still waiting are not drawn. */
  private readonly wanted = new Map<string, string>();
  private current: { characterId: string; stage: Promise<BodyStage | null> } | null = null;
  private turn: Promise<unknown> = Promise.resolve();

  constructor(private readonly view: LiveView, private readonly stopped: () => boolean) {}

  /** Image URL, or null: a file was missing, or another one was asked for meanwhile. */
  get(sheet: Sheet): Promise<string | null> {
    const kind = sheet.key.split("|", 1)[0];
    this.wanted.set(kind, sheet.key);
    let request = this.sheets.get(sheet.key);
    if (request) {
      this.sheets.delete(sheet.key);
    } else {
      const drawn = this.turn
        .then(() => this.wanted.get(kind) === sheet.key ? this.draw(sheet) : null)
        .catch((error: unknown) => {
          console.warn(`[Menu] Could not draw the pictures ${sheet.key}`, error);
          return null;
        });
      // Drawn again when it is asked for again.
      void drawn.then((url) => {
        if (url === null && this.sheets.get(sheet.key) === drawn) this.sheets.delete(sheet.key);
      });
      this.turn = drawn;
      request = drawn;
    }
    this.sheets.set(sheet.key, request);
    if (this.sheets.size > MAX_SHEETS) this.drop(this.sheets.keys().next().value!);
    return request;
  }

  private drop(key: string) {
    void this.sheets.get(key)?.then((url) => url && URL.revokeObjectURL(url));
    this.sheets.delete(key);
  }

  private async draw({ key, looks, size: [width, height], turn, aim }: Sheet): Promise<string | null> {
    const { view, stopped } = this;
    const { characterId } = looks[0];
    if (this.current?.characterId !== characterId) {
      void this.current?.stage.then((stage) => stage?.dispose());
      this.current = { characterId, stage: createStage(characterId, view, stopped) };
    }
    const stage = await this.current.stage;
    if (!stage) {
      this.current = null;
      return null;
    }
    const canvas = document.createElement("canvas");
    canvas.width = width * looks.length;
    canvas.height = height;
    const flat = canvas.getContext("2d")!;
    // What has no file is asked for once and shown as `wear` shows it until the next try: an outfit as the
    // fitted suit, hair as the paint alone. The hair is tried first, by itself, or it would count against every outfit.
    const missing = new Set<OutfitId>();
    const bald = new Set<HairId>();
    const tried = new Set<HairId>();
    const { suit: clothes } = stage.body;
    stage.holder.rotation.y = turn;
    aim(stage);
    for (const [index, look] of looks.entries()) {
      let { suit } = look;
      if (!tried.has(suit.hair)) {
        tried.add(suit.hair);
        if (!await clothes.wear({ ...suit, outfit: "none" }, view.renderer)) bald.add(suit.hair);
      }
      if (bald.has(suit.hair)) suit = { ...suit, hair: "buzz" };
      if (missing.has(suit.outfit)) suit = { ...suit, outfit: "fitted" };
      if (!await clothes.wear(suit, view.renderer)) missing.add(suit.outfit);
      if (stopped()) return null;
      view.stamp(stage.scene, stage.camera, flat, index * width, width, height);
      // One a frame, so turning the big one stays smooth.
      await nextFrame();
      if (stopped()) return null;
    }
    if (missing.size + bald.size > 0) this.sheets.delete(key);
    return toImageUrl(canvas);
  }

  /** Resolves once nothing here needs the renderer any more. */
  async dispose() {
    for (const key of [...this.sheets.keys()]) this.drop(key);
    await this.turn;
    (await this.current?.stage)?.dispose();
    this.current = null;
  }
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
