/**
 * Takes the pictures of the movement maps for the menu out of the game itself, without a window: for every map a
 * large one to stand behind its page and a small one for its card (public/assets/menu/hero-*.webp, tile-*.webp).
 * Nobody is in them.
 *
 *   node <repo>/scripts/maps/make-map-pictures.cjs     from a folder that has puppeteer-core; half a minute a map
 *     --base URL        a dev server that runs (http://localhost:1420)
 *     --only inlet      only this map
 *     --out DIR         somewhere else
 *     --chrome PATH     Chrome's program file (or CHROME_PATH)
 *
 * Run it again after a change to a map or to how the maps are drawn (src/game/scene/moves/), and look at what came
 * out. A new map needs its two cameras below: `at` in metres, where it looks (`yaw`, `pitch` in degrees: 0 is -Z, 90
 * is -X), and how wide (`fov`, upright). The left third of a large one stays calm: the page writes there.
 */
const fs = require("node:fs");
const path = require("node:path");

const ROOT = path.resolve(__dirname, "../..");
const SIZES = {
  hero: { width: 2400, height: 1200, bytes: 150_000 },
  tile: { width: 640, height: 320, bytes: 15_000 },
};
const CAMERAS = {
  inlet: {
    hero: { at: [-8, 3, 9], yaw: -25, pitch: -6, fov: 46 },
    tile: { at: [-4.6, 2.6, 3], yaw: -16, pitch: -5, fov: 42 },
  },
  standpipe: {
    hero: { at: [-15.4, 2.4, 6], yaw: -54, pitch: 12, fov: 66 },
    tile: { at: [15, 3.5, 15.2], yaw: 46, pitch: 3, fov: 62 },
  },
};
/** Drawn at twice this size in points, then made smaller: no edge is jagged. */
const VIEW = { width: 1920, height: 960, deviceScaleFactor: 2 };
const SETTINGS = { graphicsPreset: "high", pixelRatioScale: 1, maxPixelRatio: 2, antialias: true, shadows: true, shadowQuality: "high", dynamicResolution: false, windowMode: "windowed" };

const readOption = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};

/** In the page: the scene from this camera, in its size, packed as well as the bytes allow. */
async function take({ at, yaw, pitch, fov }, { width, height, bytes }) {
  const { gl, scene, camera: own } = window.__r3f();
  const camera = own.clone();
  camera.clearViewOffset();
  camera.position.set(...at);
  camera.rotation.set((pitch * Math.PI) / 180, (yaw * Math.PI) / 180, 0, "YXZ");
  camera.fov = fov;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld(true);
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const pen = canvas.getContext("2d");
  pen.imageSmoothingQuality = "high";
  // Only the map: nobody, not even in the water.
  const map = scene.getObjectByName("moves-static");
  const hidden = [];
  for (let node = map; node.parent; node = node.parent) {
    for (const other of node.parent.children) {
      if (other === node || other.isLight || !other.visible) continue;
      other.visible = false;
      hidden.push(other);
    }
  }
  map.traverse(({ material }) => { if (material?.uniforms?.uBody) material.uniforms.uBody.value.w = 0; });
  gl.render(scene, camera);
  for (const other of hidden) other.visible = true;
  pen.drawImage(gl.domElement, 0, 0, width, height);
  let best = null;
  for (let low = 40, high = 92; low <= high;) {
    const quality = Math.round((low + high) / 2);
    const blob = await new Promise((resolve) => { canvas.toBlob(resolve, "image/webp", quality / 100); });
    if (!best || blob.size <= bytes) best = { blob, quality };
    if (blob.size <= bytes) low = quality + 1;
    else high = quality - 1;
  }
  const url = await new Promise((resolve) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.readAsDataURL(best.blob);
  });
  return { base64: url.slice(url.indexOf(",") + 1), quality: best.quality };
}

async function takeMap(browser, base, id, out) {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(`page: ${error}`));
  await page.setViewport(VIEW);
  await page.evaluateOnNewDocument((settings) => {
    // Play takes the mouse: here it only says so.
    let held = null;
    Object.defineProperty(Document.prototype, "pointerLockElement", { get: () => held });
    Element.prototype.requestPointerLock = function requestPointerLock() {
      held = this;
      setTimeout(() => document.dispatchEvent(new Event("pointerlockchange")));
      return Promise.resolve();
    };
    localStorage.setItem("greytrace.settings.v2", JSON.stringify({ settings }));
    localStorage.setItem("greytrace.fullscreen-prompt.v1", "never");
  }, SETTINGS);
  await page.goto(`${base}/?movedebug&movement&perfprobe`);
  /** A button of the menu, by the first words on it. */
  const click = async (words) => {
    const find = (text) => [...document.querySelectorAll("button:not(:disabled)")].find((button) => button.innerText.trim().toLowerCase().startsWith(text) && !document.querySelector(".loading-screen"));
    await page.waitForFunction(`(${find})(${JSON.stringify(words)})`, { timeout: 90_000 });
    await page.evaluate(`(${find})(${JSON.stringify(words)}).click()`);
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  };
  for (const words of ["movement", "maps against the clock", id, "start"]) await click(words);
  await page.waitForFunction(() => window.__r3f && window.__moveDebug && document.querySelector(".phase-playing"), { timeout: 60_000 });
  await new Promise((resolve) => { setTimeout(resolve, 3000); });
  for (const [kind, camera] of Object.entries(CAMERAS[id])) {
    const { base64, quality } = await page.evaluate(take, camera, SIZES[kind]);
    const picture = Buffer.from(base64, "base64");
    fs.writeFileSync(path.join(out, `${kind}-${id}.webp`), picture);
    console.log(`${kind}-${id}.webp  ${(picture.length / 1000).toFixed(0)} KB, quality ${quality}`);
  }
  await page.close();
}

async function main() {
  // From the folder it is run in, not from this repo.
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd()] }));
  const out = readOption("out") ?? path.join(ROOT, "public/assets/menu");
  fs.mkdirSync(out, { recursive: true });
  const browser = await puppeteer.launch({
    executablePath: readOption("chrome") ?? process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true, protocolTimeout: 300_000,
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  try {
    for (const id of readOption("only")?.split(",") ?? Object.keys(CAMERAS)) await takeMap(browser, readOption("base") ?? "http://localhost:1420", id, out);
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
