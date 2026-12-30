/**
 * Makes the still pictures of the gun rack (public/assets/weapons/pictures and
 * src/game/hud/rack/gun-pictures.json) from the gun models, without a window.
 * Run it after a gun, an optic or a finish has changed. It needs no dev server,
 * but puppeteer-core, which is not a dependency of this repo: run it from a
 * folder that has it installed.
 *
 *   node <repo>/scripts/weapons/make-pictures.cjs [--gun arc,viper] [--chrome PATH]
 *
 * All pictures are made again each time; that takes about ten seconds. With
 * --gun only the pictures of these guns in the collections are written, and
 * gun-pictures.json stays as it is: for guns that are made side by side. Run it
 * once without when they are together. The drawing itself is in review/pictures/main.ts.
 *
 *   node <repo>/scripts/weapons/make-pictures.cjs --views <folder> --gun arc
 *
 * writes no picture of the game but <folder>/arc.png: the normal gun beside its model in the
 * collection from all sides, for looking at the plates. The look's file need not exist yet.
 */
const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");
const { pathToFileURL } = require("node:url");

const ROOT = path.resolve(__dirname, "../..");
const FOLDER = path.join(ROOT, "public/assets/weapons/pictures");
const DATA_FILE = path.join(ROOT, "src/game/hud/rack/gun-pictures.json");

/** From this repo, wherever the command is run. */
const importOwn = (name) =>
  import(pathToFileURL(require.resolve(name, { paths: [ROOT] })).href);

/** What stands behind `--name`, or undefined. */
const readOption = (name) => {
  const at = process.argv.indexOf(`--${name}`);
  return at > 0 ? process.argv[at + 1] : undefined;
};

async function main() {
  const only = readOption("gun")?.split(",") ?? null;
  const executablePath = readOption("chrome") ?? process.env.CHROME_PATH ??
    "C:/Program Files/Google/Chrome/Application/chrome.exe";
  // From the folder it is run in, not from this repo.
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd()] }));
  const { createServer } = await importOwn("vite");
  const { phoneFilesPlugin } = await import(pathToFileURL(path.join(ROOT, "scripts/phone/file-list-plugin.mjs")).href);
  const { readPictureSources } = await import(pathToFileURL(path.join(__dirname, "picture-sources.mjs")).href);
  const sources = await readPictureSources(ROOT);

  // Its own server and cache: one that is running stays as it is.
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
    protocolTimeout: 300_000,
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio"],
  });
  try {
    const page = await browser.newPage();
    page.on("pageerror", (error) => console.error(`page: ${error}`));
    page.on("console", (message) => {
      if (message.type() === "error") console.error(`page: ${message.text()}`);
    });
    const views = readOption("views");
    if (views) {
      fs.mkdirSync(views, { recursive: true });
      await page.goto(new URL("review/pictures/", server.resolvedUrls.local[0]).href);
      await page.waitForFunction(() => window.__viewGun);
      for (const gun of only) {
        const url = await page.evaluate((id) => window.__viewGun(id), gun);
        fs.writeFileSync(path.join(views, `${gun}.png`), Buffer.from(url.slice(url.indexOf(",") + 1), "base64"));
        console.log(path.join(views, `${gun}.png`));
      }
      return;
    }
    const files = new Map();
    await page.exposeFunction("__savePicture", (name, base64) => {
      files.set(name, Buffer.from(base64, "base64"));
    });
    await page.goto(new URL("review/pictures/", server.resolvedUrls.local[0]).href);
    await page.waitForFunction(() => window.__drawGunPictures);
    const pictures = await page.evaluate((guns) => window.__drawGunPictures(window.__savePicture, guns), only);

    if (only) {
      for (const [name, picture] of files) fs.writeFileSync(path.join(FOLDER, name), picture);
      console.log([...files.keys()].join(", ") || "None of these guns has a look in a collection yet.");
      return;
    }
    // Only now: a run that failed leaves the old pictures alone.
    fs.rmSync(FOLDER, { recursive: true, force: true });
    fs.mkdirSync(FOLDER, { recursive: true });
    const content = createHash("sha256");
    let bytes = 0;
    for (const [name, picture] of [...files].sort(([a], [b]) => (a < b ? -1 : 1))) {
      fs.writeFileSync(path.join(FOLDER, name), picture);
      content.update(name).update(picture);
      bytes += picture.length;
    }
    // Part of every address, so no browser shows an old picture.
    const version = content.digest("hex").slice(0, 8);
    fs.writeFileSync(DATA_FILE, `${JSON.stringify({ version, ...pictures, sources }, null, 2)}\n`);
    console.log(`${files.size} pictures, ${(bytes / 1e6).toFixed(2)} MB`);
  } finally {
    await browser.close();
    await server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
