/**
 * Takes the pictures of the menu's Play page out of the game itself, without a window: for every place a large one
 * to stand behind the page and a small one for its card (public/assets/menu/hero-*.webp, tile-*.webp; the movement maps have a script of their own, scripts/moves/make-pictures.cjs), and the drone
 * one can shoot there (drone.webp). Nobody is in the large ones: the menu draws the player's own figure into them,
 * with the camera they were taken with. Cameras and places: src/game/menu/play/play-places.ts.
 *
 *   node <repo>/scripts/menu/make-play-pictures.cjs            from a folder that has puppeteer-core; about a minute
 *     --only bots,lab   only these places (the drone comes with "drones")
 *     --check           takes nothing, only names the pictures that are out of date
 *     --chrome PATH     Chrome's program file (or CHROME_PATH)
 *
 * It starts a dev server of its own. Afterwards run scripts/phone/make-phone-set.py for the smaller ones of a phone.
 * Bots and drones move by chance: a picture is taken once enough of them are seen (`wanted`). Look at what came out.
 */
const fs = require("node:fs");
const path = require("node:path");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "../..");
const OUT = path.join(ROOT, "public/assets/menu");
const SIZES = {
  hero: { width: 2400, height: 1200, bytes: 150_000 },
  tile: { width: 640, height: 320, bytes: 15_000 },
};
/** Drawn at twice this size in points, then made smaller: no edge is jagged. */
const VIEW = { width: 1920, height: 960, deviceScaleFactor: 2 };
const SETTINGS = { graphicsPreset: "high", pixelRatioScale: 1, maxPixelRatio: 2, antialias: true, shadows: true, shadowQuality: "high", dynamicResolution: false, windowMode: "windowed" };
/** The player waits so far behind the camera (metres), out of the picture. */
const BEHIND = 2.5;
/** The lamps of a hall come on row by row, and far bodies take their shape. */
const SETTLE_MS = 4500;
const LONGEST_WAIT_MS = 40_000;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const readOption = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};
const importFile = (file) => import(pathToFileURL(file).href);

/** In the page: the picture that was taken, in its size, packed as well as the bytes allow. */
async function pack({ data, width, height, bytes }) {
  const image = new Image();
  image.src = `data:image/png;base64,${data}`;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const pen = canvas.getContext("2d");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(image, 0, 0, width, height);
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

/** In the page: one drone from the front, alone. Drawn over black and over white, which gives what one sees through. */
function cutDrone(size) {
  const { gl, scene, camera, listTargetsInPicture } = window.__picture;
  const drones = scene.getObjectByName("playground-drones");
  const above = new Set();
  for (let node = drones; node; node = node.parent) above.add(node);
  const hidden = [];
  const hide = (node) => {
    for (const child of node.children) {
      if (child === drones || child.isLight) continue;
      if (above.has(child)) hide(child);
      else if (child.visible) {
        child.visible = false;
        hidden.push(child);
      }
    }
  };
  hide(scene);
  const { background } = scene;
  const before = background.clone();
  const { at } = listTargetsInPicture().find(({ id }) => id === "drone1");
  camera.position.set(at[0] + 0.5, at[1] - 0.25, at[2] + 2.6);
  camera.lookAt(...at);
  camera.fov = 20;
  camera.far = 3.6;
  camera.updateProjectionMatrix();
  const source = gl.domElement;
  const side = source.height;
  const draw = (level) => {
    background.setRGB(level, level, level);
    gl.render(scene, camera);
    const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
    const pen = canvas.getContext("2d");
    pen.imageSmoothingQuality = "high";
    pen.drawImage(source, (source.width - side) / 2, 0, side, side, 0, 0, size, size);
    return pen.getImageData(0, 0, size, size);
  };
  const black = draw(0);
  const white = draw(1);
  background.copy(before);
  for (const node of hidden) node.visible = true;
  for (let i = 0; i < black.data.length; i += 4) {
    const alpha = 255 - Math.max(0, white.data[i] - black.data[i], white.data[i + 1] - black.data[i + 1], white.data[i + 2] - black.data[i + 2]);
    for (let part = 0; part < 3; part += 1) black.data[i + part] = alpha ? Math.min(255, black.data[i + part] * 255 / alpha) : 0;
    black.data[i + 3] = alpha < 6 ? 0 : alpha;
  }
  const canvas = Object.assign(document.createElement("canvas"), { width: size, height: size });
  canvas.getContext("2d").putImageData(black, 0, 0);
  const url = canvas.toDataURL("image/png");
  return url.slice(url.indexOf(",") + 1);
}

async function takePlace(browser, address, place, { map, hero, tile, wanted }) {
  const page = await browser.newPage();
  page.on("pageerror", (error) => console.error(`page: ${error}`));
  await page.setViewport(VIEW);
  await page.evaluateOnNewDocument((settings, mapId) => {
    // Play takes the mouse: here it only says so.
    let held = null;
    Object.defineProperty(Document.prototype, "pointerLockElement", { get: () => held });
    Element.prototype.requestPointerLock = function requestPointerLock() {
      held = this;
      setTimeout(() => document.dispatchEvent(new Event("pointerlockchange")));
      return Promise.resolve();
    };
    localStorage.setItem("greytrace.settings.v2", JSON.stringify({ settings, selectedMapId: mapId }));
    localStorage.setItem("greytrace.fullscreen-prompt.v1", "never");
  }, SETTINGS, map);
  await page.goto(`${address}?picture&movedebug&movement&saltern`);
  await page.waitForSelector(".gt-play.is-go:not(:disabled)", { timeout: 90_000 });
  // The map he had picked last time is picked again; the stations are on the page of the movement maps.
  if (map === "lab") {
    await page.$eval(".gt-mode-option.is-page", (card) => card.click());
    await page.waitForSelector('.gt-mv [data-option="lab"]');
    await page.$eval('.gt-mv [data-option="lab"]', (row) => row.click());
  }
  await page.$eval(".gt-play.is-go", (button) => button.click());
  await page.waitForFunction(() => window.__picture && window.__moveDebug && document.querySelector(".phase-playing"), { timeout: 60_000 });
  await page.addStyleTag({ content: ".app-shell > :not(.game-canvas), .app-shell > :not(.game-canvas) * { visibility: hidden !important }" });

  const made = {};
  for (const [kind, shot] of Object.entries({ hero, tile })) {
    if (!shot) continue;
    await page.evaluate((to, behind) => {
      window.__picture.aim(to);
      const [x, y, z] = to.at;
      window.__moveDebug.teleport(x + Math.sin(to.yaw) * behind, Math.max(0, y - 1.7), z + Math.cos(to.yaw) * behind, to.yaw * 180 / Math.PI);
    }, shot, BEHIND);
    await wait(SETTLE_MS);
    const want = wanted?.[kind];
    if (want) {
      await page.waitForFunction(({ count, from, to, metres }) =>
        window.__picture.listTargetsInPicture().filter((one) => !one.hidden && one.x > from && one.x < to && one.metres < metres).length >= count, { timeout: LONGEST_WAIT_MS }, want)
        .catch(() => console.warn(`${place}, ${kind}: fewer targets than wanted are in the picture.`));
    }
    const data = await page.screenshot({ encoding: "base64" });
    made[`${kind}-${place}`] = await page.evaluate(pack, { data, ...SIZES[kind] });
  }
  if (map === "drones") {
    const data = await page.evaluate(cutDrone, 480);
    made.drone = await page.evaluate(pack, { data, width: 240, height: 240, bytes: 12_000 });
  }
  await page.close();
  return made;
}

async function main() {
  const { findStalePlayPictures, LIST_FILE, readPlaySources, tellStale } = await importFile(path.join(__dirname, "play-picture-sources.mjs"));
  if (process.argv.includes("--check")) {
    const stale = await findStalePlayPictures(ROOT);
    console.log(stale.length > 0 ? `Out of date: ${tellStale(stale)}` : "All pictures of the Play page are up to date.");
    process.exitCode = stale.length > 0 ? 1 : 0;
    return;
  }
  // From the folder it is run in, not from this repo.
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd()] }));
  const { createServer } = await importFile(require.resolve("vite", { paths: [ROOT] }));
  const server = await createServer({
    root: ROOT, configFile: path.join(ROOT, "vite.config.ts"), cacheDir: "node_modules/.vite-play-pictures", logLevel: "error",
    server: { port: 5298, strictPort: false, hmr: false, watch: null },
  });
  await server.listen();
  const browser = await puppeteer.launch({
    executablePath: readOption("chrome") ?? process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
    headless: true, protocolTimeout: 300_000,
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  try {
    const { PLAY_PLACES } = await server.ssrLoadModule("/src/game/menu/play/play-places.ts");
    const only = readOption("only")?.split(",") ?? Object.keys(PLAY_PLACES);
    const list = path.join(ROOT, LIST_FILE);
    const known = fs.existsSync(list) ? JSON.parse(fs.readFileSync(list, "utf8")).places : {};
    fs.mkdirSync(OUT, { recursive: true });
    for (const place of only) {
      const about = PLAY_PLACES[place];
      if (!about) throw new Error(`There is no place called ${place} in play-places.ts.`);
      const made = await takePlace(browser, server.resolvedUrls.local[0], place, about);
      for (const [name, { base64, quality }] of Object.entries(made)) {
        const picture = Buffer.from(base64, "base64");
        fs.writeFileSync(path.join(OUT, `${name}.webp`), picture);
        console.log(`${name}.webp  ${(picture.length / 1000).toFixed(0)} KB, quality ${quality}`);
      }
      known[place] = { map: about.map, cameras: { hero: about.hero, tile: about.tile }, sources: await readPlaySources(ROOT, about.map) };
    }
    const places = Object.fromEntries(Object.keys(PLAY_PLACES).filter((place) => known[place]).map((place) => [place, known[place]]));
    fs.writeFileSync(list, `${JSON.stringify({ places }, null, 2)}\n`);
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
