/**
 * Draws the still picture of a knife for the menu. Not a page to look at: `scripts/weapons/make-melee-pictures.cjs`
 * opens it without a window and writes the file. The light, the turn and the scale are those of the guns' pictures
 * (review/pictures/main.ts, whose text is part of a checksum: keep the two alike by hand), so both can stand in one row.
 */
import * as THREE from "three";
import { loadGlbAsset } from "../../src/game/AssetLoader";
import { createMenuBody } from "../../src/game/menu/inspector/body-model";
import { LiveView } from "../../src/game/menu/inspector/live-view";
import { DAY_ENVIRONMENT } from "../../src/game/scene/day-environment";
import { createMeleeModel } from "../../src/game/scene/runtime/melee-model";
import { createSkyEnvironment } from "../../src/game/scene/sky-environment";
import { DEFAULT_SUIT } from "../../src/game/suits/catalog";
import { getMeleeLook, readLights } from "../../src/game/weapons/melee-looks";

/** A tile shows it larger than a pistol's picture is. */
const WIDTH = 932;
const BORDER = 4;
const OVERSAMPLE = 2;
const QUALITY = 0.86;

async function drawKnife(id: string) {
  const look = getMeleeLook(id);
  const source = look && await loadGlbAsset(look.model);
  const knife = source && createMeleeModel(look, source, false);
  if (!knife) throw new Error(`No model for ${id}`);
  // Full of hits, as the guns' pictures show a full magazine.
  knife.light(readLights(look.light, look.light.bars.length, null, []));

  const renderer = new THREE.WebGLRenderer({ alpha: true, antialias: true, preserveDrawingBuffer: true });
  renderer.setPixelRatio(1);
  renderer.setClearColor(0x000000, 0);
  renderer.toneMapping = THREE.NeutralToneMapping;
  const { lighting } = DAY_ENVIRONMENT;
  renderer.toneMappingExposure = lighting.exposure;
  const scene = new THREE.Scene();
  scene.environment = createSkyEnvironment(renderer).texture;
  scene.environmentIntensity = lighting.environmentIntensity * 1.75;
  scene.environmentRotation.y = -Math.PI / 2;
  const sun = new THREE.DirectionalLight(lighting.sunColor, lighting.sunIntensity * 1.05);
  sun.position.set(-2.2, 2.6, 0.9);
  const rim = new THREE.DirectionalLight(lighting.skyLight, 3);
  rim.position.set(1.4, 2.2, -1);
  const holder = new THREE.Group();
  holder.rotation.set(0, -0.1, -0.14);
  holder.add(knife.root);
  scene.add(new THREE.HemisphereLight(lighting.skyLight, lighting.groundLight, lighting.hemisphereIntensity * 1.2), sun, rim, holder);
  scene.updateMatrixWorld(true);

  const box = new THREE.Box3().setFromObject(holder, true);
  const size = box.getSize(new THREE.Vector3());
  const middle = box.getCenter(new THREE.Vector3());
  const scale = (WIDTH - BORDER * 2) / size.z;
  const height = Math.ceil(size.y * scale) + BORDER * 2;
  const [halfW, halfH] = [WIDTH / scale / 2, height / scale / 2];
  const camera = new THREE.OrthographicCamera(-halfW, halfW, halfH, -halfH, 0.01, 20);
  camera.position.set(-5, middle.y, middle.z);
  camera.lookAt(0, middle.y, middle.z);
  renderer.setSize(WIDTH * OVERSAMPLE, height * OVERSAMPLE, false);
  renderer.render(scene, camera);
  const paper = Object.assign(document.createElement("canvas"), { width: WIDTH, height });
  const pen = paper.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(renderer.domElement, 0, 0, WIDTH, height);
  const url = paper.toDataURL("image/webp", QUALITY);
  return { width: WIDTH, height, picture: url.slice(url.indexOf(",") + 1) };
}

/** The tile of the bare fists, from near by, out of the menu's own 3D view. In the shape of a finish tile. */
async function drawFists() {
  const [width, height] = [560, 360];
  const view = new LiveView();
  const host = Object.assign(document.createElement("div"), { style: `position:fixed;inset:0 auto auto 0;width:${width}px;height:${height}px` });
  document.body.append(host);
  const body = await createMenuBody({ characterId: "m-noedge", suit: DEFAULT_SUIT }, view, () => false);
  if (!body) throw new Error("No body");
  body.hold("fists");
  view.attach(host);
  view.show(body.fists);
  view.look("close");
  await new Promise((resolve) => setTimeout(resolve, 2500));
  view.draw();
  const paper = Object.assign(document.createElement("canvas"), { width, height });
  const pen = paper.getContext("2d")!;
  pen.imageSmoothingQuality = "high";
  pen.drawImage(view.canvas, 0, 0, width, height);
  const url = paper.toDataURL("image/webp", QUALITY);
  return url.slice(url.indexOf(",") + 1);
}

declare global {
  interface Window {
    __drawFists?: typeof drawFists;
    __drawKnife?: typeof drawKnife;
  }
}

window.__drawFists = drawFists;
window.__drawKnife = drawKnife;
