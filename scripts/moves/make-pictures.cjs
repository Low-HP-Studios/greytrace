/**
 * Takes the picture of every movement map for the menu (public/assets/menu/hero-<map>.webp), and the one on the card
 * that opens their page (tile-movement.webp), out of the game itself, without a window. Run it after a map, its look or the figure of light has changed, then make-phone-set.py.
 * It needs a dev server and puppeteer-core, which is not a dependency of this repo: run it from a folder that has it.
 *
 *   node <repo>/scripts/moves/make-pictures.cjs --base http://localhost:1420 [--chrome PATH] [--out FOLDER] [--card]
 *
 * --card makes only the picture on the card.
 */
const fs = require("node:fs");
const path = require("node:path");

const arg = (name, other) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 && process.argv[at + 1] ? process.argv[at + 1] : other;
};
const OUT = path.resolve(arg("out", path.resolve(__dirname, "../../public/assets/menu")));
const BASE = arg("base", "http://localhost:1420");

/** Where the camera stands, where it looks, and the second of the clean run at which the figure of light is seen. */
const SPOTS = {
  inlet: { at: [38, 5.5, -26], look: [20, -0.5, -60], fov: 60, second: 9.95 },
  standpipe: { at: [13, 11, 15], look: [-11, 8, 3], fov: 65, second: 7.95 },
};

async function main() {
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd()] }));
  const browser = await puppeteer.launch({
    executablePath: arg("chrome", process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe"),
    headless: true,
    defaultViewport: { width: 1280, height: 720 },
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error(`page: ${error}`));
    await page.evaluateOnNewDocument(() => {
      localStorage.setItem("greytrace.settings.v2", JSON.stringify({ settings: { graphicsPreset: "high" } }));
      localStorage.setItem("greytrace.fullscreen-prompt.v1", "1");
    });
    await page.goto(BASE, { waitUntil: "domcontentloaded" });
    await page.waitForSelector(".gt-mode-option.is-page", { timeout: 90000 });
    await page.evaluate(() => document.querySelector(".gt-mode-option.is-page").click());
    for (const [id, spot] of Object.entries(SPOTS)) {
      await page.waitForSelector(`.gt-mv [data-option="${id}"]`);
      await page.evaluate((option) => document.querySelector(`.gt-mv [data-option="${option}"]`).click(), id);
      // Built, its light worked out and its shaders there.
      await new Promise((done) => setTimeout(done, 5000));
      const keep = (name, picture) => {
        const file = path.join(OUT, `${name}.webp`);
        fs.writeFileSync(file, Buffer.from(picture.split(",")[1], "base64"));
        console.log(`${path.basename(file)}: ${(fs.statSync(file).size / 1024).toFixed(0)} KB`);
      };
      if (!process.argv.includes("--card")) keep(`hero-${id}`, await page.evaluate(draw, id, spot));
      if (id === CARD.map) keep("tile-movement", await page.evaluate(draw, id, CARD.spot, CARD.size));
    }
  } finally {
    await browser.close();
  }
}

/** The card on Play: its map, as above, in the size of the other cards (make-play-pictures.cjs). */
const CARD = { map: "inlet", spot: { at: [31, 3.4, -34], look: [20, 0.2, -60], fov: 42, second: 9.95 }, size: [640, 320] };

/** In the page: the map alone, from that place, with the figure of light in the middle of its run. */
async function draw(id, { at, look, fov, second }, [width, height] = [1920, 1080]) {
  const fiber = performance.getEntriesByType("resource").map((entry) => entry.name).find((url) => /react-three_fiber\.js/.test(url));
  const { _roots } = await import(fiber);
  const { gl, scene, camera } = [..._roots.values()][0].store.getState();
  const { loadGhost } = await import("/src/game/scene/moves/ghost-figure.ts");
  const { getGhostPath } = await import("/src/game/moves/ghost-choice.ts");
  const { getMovementMap } = await import("/src/sim/maps/moves/index.ts");
  const { CHARACTER_MODEL_URL } = await import("/src/game/scene/scene-constants.ts");

  const world = scene.getObjectByName("moves-world");
  const hidden = [];
  for (let one = world; one.parent; one = one.parent) {
    for (const other of one.parent.children) {
      if (other === one || !other.visible || other.isLight) continue;
      other.visible = false;
      hidden.push(other);
    }
  }
  const view = camera.clone();
  Object.assign(view, { fov, aspect: width / height, near: 0.1, far: 300 });
  view.clearViewOffset?.();
  view.position.set(...at);
  view.lookAt(...look);
  view.updateProjectionMatrix();
  view.updateMatrixWorld(true);

  const ghost = await loadGhost(CHARACTER_MODEL_URL);
  const way = getGhostPath("maker", getMovementMap(id), { version: 1, maps: {} });
  world.add(ghost.group);
  // His motion needs the second before it.
  for (let s = second - 1.5; s < second; s += 1 / 60) ghost.step(way, s, true, 1 / 60, view);
  // Drawn in double size, so every edge is soft.
  gl.setPixelRatio(1);
  gl.setSize(width * 2, height * 2, false);
  gl.render(scene, view);
  gl.render(scene, view);
  const small = document.createElement("canvas");
  Object.assign(small, { width, height });
  const pen = small.getContext("2d");
  pen.imageSmoothingQuality = "high";
  pen.drawImage(gl.domElement, 0, 0, width, height);
  world.remove(ghost.group);
  for (const one of hidden) one.visible = true;
  return small.toDataURL("image/webp", 0.76);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
