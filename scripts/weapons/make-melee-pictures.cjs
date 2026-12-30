/**
 * Makes the still picture of every knife for the menu and its mark for the HUD (addresses: `picture` and
 * `mark` in src/game/weapons/melee-looks), without a window. Run it after a knife was built again. It needs
 * no dev server, but puppeteer-core, which is not a dependency of this repo: run it from a folder that has it.
 *
 *   node <repo>/scripts/weapons/make-melee-pictures.cjs [--chrome PATH]
 *
 * The tile of the bare fists (fists.webp) comes with them, out of the menu's 3D view.
 *
 * The picture is drawn by review/knife/picture.ts in the light of the guns' pictures, the tip to the right; the
 * mark by make-marks.mjs, in the box and the two strengths of the guns' marks: the grip is solid, the blade weaker.
 * melee-pictures.json beside the looks has their sizes and what they were made from; `pnpm test melee-looks` compares.
 */
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "../..");
const DATA_FILE = path.join(ROOT, "src/game/weapons/melee-looks/melee-pictures.json");
const importFile = (file) => import(pathToFileURL(file).href);

async function main() {
  const at = process.argv.indexOf("--chrome");
  const executablePath = (at > 0 && process.argv[at + 1]) || process.env.CHROME_PATH ||
    "C:/Program Files/Google/Chrome/Application/chrome.exe";
  // From the folder it is run in, not from this repo.
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd()] }));
  const { createServer } = await importFile(require.resolve("vite", { paths: [ROOT] }));
  const { phoneFilesPlugin } = await importFile(path.join(ROOT, "scripts/phone/file-list-plugin.mjs"));
  const { drawKnifeMark } = await importFile(path.join(__dirname, "make-marks.mjs"));

  const server = await createServer({
    root: ROOT,
    configFile: false,
    plugins: [phoneFilesPlugin()],
    cacheDir: "node_modules/.vite-pictures",
    logLevel: "error",
    optimizeDeps: { noDiscovery: true, include: ["three", "react", "react-dom"] },
    server: { port: 5299, hmr: false, watch: null },
  });
  await server.listen();
  const browser = await puppeteer.launch({
    executablePath,
    headless: true,
    defaultViewport: { width: 800, height: 600, deviceScaleFactor: 2 },
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  try {
    const { MELEE_LOOKS } = await server.ssrLoadModule("/src/game/weapons/melee-looks/index.ts");
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error(`page: ${error}`));
    await page.goto(new URL("review/knife/picture.html", server.resolvedUrls.local[0]).href);
    await page.waitForFunction(() => window.__drawKnife);
    const fists = Buffer.from(await page.evaluate(() => window.__drawFists()), "base64");
    fs.writeFileSync(path.join(ROOT, "public/assets/weapons/melee/fists.webp"), fists);
    console.log(`fists.webp: ${(fists.length / 1024).toFixed(1)} KB`);
    const data = {};
    for (const look of MELEE_LOOKS) {
      const file = (url) => path.join(ROOT, "public", url);
      const { picture, width, height } = await page.evaluate((id) => window.__drawKnife(id), look.id);
      const files = [[look.picture, Buffer.from(picture, "base64")], [look.mark, await drawKnifeMark(look.model)]];
      for (const [url, bytes] of files) {
        fs.writeFileSync(file(url), bytes);
        console.log(`${url}: ${(bytes.length / 1024).toFixed(1)} KB`);
      }
      const from = createHash("sha256").update(fs.readFileSync(file(look.model))).digest("hex").slice(0, 10);
      data[look.id] = { width, height, from };
    }
    fs.writeFileSync(DATA_FILE, `${JSON.stringify(data, null, 2)}\n`);
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
