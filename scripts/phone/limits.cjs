/**
 * What the game costs a phone, held against the limits the plan sets
 * (.claude/rebuild-plan/design/mobile.md, 4.4): seconds and megabytes to the
 * menu, textures on the graphics card, memory of the page. It serves a finished
 * build itself, compressed like the real site, to a Chrome without a window of
 * 844 x 390 points with 3 pixels each. For the first visit the processor is
 * four times slower and the line is that of a phone (8.1 Mbit/s, 165 ms).
 *
 *   pnpm build
 *   node <repo>/scripts/phone/limits.cjs                   from a folder that has puppeteer-core
 *
 * Options:
 *   --dist PATH     the build (default: dist of this repo)
 *   --only a,b      parts: visit, memory, guns, worst (default: all). `worst`: the dearest clothes, hair, guns and knife
 *                   at once, on Customize after everything else that leaves something behind was open
 *   --port N        default 1581
 *   --chrome PATH   Chrome's program file (or CHROME_PATH)
 *   --files         lists the largest files of the visit
 *   --out PATH      folder for pictures
 *
 * Ends with 1 when a limit is broken. The page is not a real phone: Safari holds
 * the unpacked pictures and models in memory longer, and a hot phone is slower.
 */
const { execFileSync } = require("node:child_process");
const { createHash, X509Certificate } = require("node:crypto");
const fs = require("node:fs");
const http2 = require("node:http2");
const os = require("node:os");
const path = require("node:path");
const zlib = require("node:zlib");

const LIMITS = {
  // Everything he can click is fetched on the first visit, during the loading screen as far as that goes in 20 s.
  "MB until the menu": 30,
  "MB in all": 30,
  "textures in play, MB": 60,
  "textures, Customize with the body, MB": 120,
  "textures, Customize with a gun, MB": 120,
  "textures, all guns and optics opened once, MB": 175,
  "memory of the page, MB": 260,
  "worst case: textures, MB": 120,
  "worst case: memory of the page, MB": 260,
};
/** An outfit with a shape of its own and a cape, locks, and a model of its own for both guns and the knife. */
const WORST = {
  phoneVersion: 2,
  settings: {
    touch: { asked: true },
    loadout: { primary: "grinder", sidearm: "anvil", finishes: { grinder: "strake", anvil: "strake" }, melee: "fantail" },
    suit: { outfit: "squall", pattern: "dazzle", color: "sailcloth", hat: true, hair: "layers", hairColor: "brown" },
  },
};
const VISIT = { cpu: 4, bytesDown: 1_012_500, bytesUp: 168_750, latency: 165 };
const TYPES = {
  ".js": "text/javascript", ".css": "text/css", ".json": "application/json", ".html": "text/html", ".svg": "image/svg+xml",
  ".wasm": "application/wasm", ".glb": "model/gltf-binary", ".wav": "audio/wav", ".flac": "audio/flac", ".ogg": "audio/ogg",
  ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2",
};
/** What the host sends compressed. */
const PACKED = new Set([".js", ".css", ".json", ".html", ".svg", ".wasm"]);
const MOST_RESTS = 40;

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
const toMb = (bytes) => bytes / 1e6;

/** A key for this computer only, made anew each time: browsers speak HTTP/2 only with one. */
function makeKey() {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), "phone-limits-"));
  const key = path.join(folder, "key.pem");
  const cert = path.join(folder, "cert.pem");
  try {
    execFileSync("openssl", [
      "req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", "//CN=localhost", "-keyout", key, "-out", cert,
    ], { stdio: "ignore" });
    return { key: fs.readFileSync(key), cert: fs.readFileSync(cert) };
  } finally {
    fs.rmSync(folder, { recursive: true, force: true });
  }
}

function serve(root, port) {
  const ready = new Map();
  const load = (name) => {
    const file = path.join(root, name);
    if (!path.resolve(file).startsWith(path.resolve(root)) || !fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
    const kind = path.extname(file);
    const plain = fs.readFileSync(file);
    const packed = PACKED.has(kind);
    const body = packed ? zlib.brotliCompressSync(plain, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: 4 } }) : plain;
    return {
      body,
      head: {
        "content-type": TYPES[kind] ?? "application/octet-stream", "content-length": body.length,
        etag: `"${createHash("sha256").update(plain).digest("hex").slice(0, 32)}"`,
        "cache-control": "public, max-age=0, must-revalidate", ...(packed ? { "content-encoding": "br" } : {}),
      },
    };
  };
  const made = makeKey();
  const server = http2.createSecureServer({ ...made, allowHTTP1: true }, (request, response) => {
    const asked = decodeURIComponent(request.url.split("?")[0]);
    const name = asked === "/" ? "/index.html" : asked;
    if (!ready.has(name)) ready.set(name, load(name));
    // Like the real site: a file it does not have is answered with the page itself.
    const found = ready.get(name) ?? ready.get("/index.html") ?? load("/index.html");
    const known = request.headers["if-none-match"] === found.head.etag;
    response.writeHead(known ? 304 : 200, known ? { etag: found.head.etag, "cache-control": found.head["cache-control"] } : found.head);
    response.end(known ? undefined : found.body);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    // With this Chrome trusts the key. Merely told to ignore errors it keeps no file of the site.
    server.trust = createHash("sha256").update(new X509Certificate(made.cert).publicKey.export({ type: "spki", format: "der" })).digest("base64");
    server.listen(port, "127.0.0.1", () => resolve(server));
  });
}

/** Runs in the page before the game: counts textures, and never lets the mouse be taken. */
function inPage() {
  Element.prototype.requestPointerLock = () => Promise.reject(new DOMException("Not here.", "NotAllowedError"));
  // Sounds are unpacked at the rate of the speaker: 48 kHz on a phone, but 192 on many a PC, which is four times the memory.
  window.AudioContext = class extends AudioContext {
    constructor(given) { super({ sampleRate: 48_000, ...given }); }
  };

  const GL = WebGL2RenderingContext;
  const BYTES = {
    [GL.R8]: 1, [GL.RED]: 1, [GL.RG8]: 2, [GL.RG]: 2, [GL.RGBA16F]: 8, [GL.RGB16F]: 8, [GL.RGBA32F]: 16, [GL.R16F]: 2, [GL.RG16F]: 4,
    [GL.RG32F]: 8, [GL.DEPTH_COMPONENT16]: 2, [GL.RGBA32UI]: 16,
  };
  const textures = new Map();
  const bound = new Map();
  let unit = 0;
  const patch = (name, before) => {
    const plain = GL.prototype[name];
    GL.prototype[name] = function patched(...given) {
      before.apply(this, given);
      return plain.apply(this, given);
    };
  };
  const isCubeFace = (target) => target >= GL.TEXTURE_CUBE_MAP_POSITIVE_X && target <= GL.TEXTURE_CUBE_MAP_NEGATIVE_Z;
  const getBound = (target) => bound.get(`${unit} ${isCubeFace(target) ? GL.TEXTURE_CUBE_MAP : target}`);
  const note = (target, levels, format, width, height, depth) => {
    const texture = getBound(target);
    if (!texture) return;
    let bytes = 0;
    for (let level = 0; level < levels; level += 1) {
      bytes += Math.max(1, width >> level) * Math.max(1, height >> level) * depth * (BYTES[format] ?? 4);
    }
    const isCube = isCubeFace(target) || target === GL.TEXTURE_CUBE_MAP;
    textures.set(texture, { bytes: isCube ? bytes * 6 : bytes, levels, name: `${width} x ${height}` });
  };
  patch("activeTexture", (next) => { unit = next; });
  patch("bindTexture", (target, texture) => { bound.set(`${unit} ${target}`, texture); });
  patch("texStorage2D", (target, levels, format, width, height) => note(target, levels, format, width, height, 1));
  patch("texStorage3D", (target, levels, format, width, height, depth) => note(target, levels, format, width, height, depth));
  patch("texImage2D", (target, level, format, ...rest) => {
    if (level !== 0) return;
    const source = rest.length >= 6 ? { width: rest[0], height: rest[1] } : rest.at(-1);
    note(target, 1, format, source?.width ?? 0, source?.height ?? 0, 1);
  });
  patch("generateMipmap", (target) => {
    const texture = textures.get(getBound(target));
    if (texture?.levels !== 1) return;
    texture.bytes *= 4 / 3;
    texture.levels = 0;
  });
  patch("deleteTexture", (texture) => { textures.delete(texture); });

  window.__textures = {
    mb: () => [...textures.values()].reduce((sum, { bytes }) => sum + bytes, 0) / 2 ** 20,
    list: () => {
      const kinds = {};
      for (const { name, bytes } of textures.values()) {
        const kind = kinds[name] ??= [0, 0];
        kind[0] += 1;
        kind[1] += bytes / 2 ** 20;
      }
      return Object.entries(kinds).sort((a, b) => b[1][1] - a[1][1]).slice(0, 8).map(([name, [count, mb]]) => `${count} of ${name}: ${mb.toFixed(1)}`);
    },
  };
}

const findChrome = () => [
  process.env.CHROME_PATH,
  "C:/Program Files/Google/Chrome/Application/chrome.exe",
  "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
  "/usr/bin/google-chrome",
].find((file) => file && fs.existsSync(file));

async function open({ port, chrome, query = "phone&touch", saved = null }) {
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd(), __dirname] }));
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: true, protocolTimeout: 300_000,
    defaultViewport: { width: 844, height: 390, deviceScaleFactor: 3, isMobile: true, hasTouch: true, isLandscape: true },
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", "--ignore-certificate-errors"],
  });
  const page = await browser.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(String(error)));
  await page.evaluateOnNewDocument(inPage);
  if (saved) await page.evaluateOnNewDocument((text) => localStorage.setItem("greytrace.settings.v2", text), JSON.stringify(saved));
  const cdp = await page.createCDPSession();
  // Without this Chrome keeps every file that came for its developer tools, in the memory of the page.
  const kept = { maxTotalBufferSize: 1, maxResourceBufferSize: 1 };
  await cdp.send("Network.enable", kept);
  await page._client?.().send("Network.enable", kept);
  const names = new Map();
  const files = [];
  cdp.on("Network.responseReceived", ({ requestId, response }) => names.set(requestId, new URL(response.url).pathname));
  cdp.on("Network.loadingFinished", ({ requestId, encodedDataLength }) => files.push({ name: names.get(requestId) ?? "", bytes: encodedDataLength }));

  /** With a finger: the game asks a finger for nothing it cannot give. */
  const tap = async (selector, text = "") => {
    const spot = await page.evaluate((wanted, words) => {
      const element = [...document.querySelectorAll(wanted)].find((each) => new RegExp(words, "i").test(each.textContent));
      if (!element) return null;
      element.scrollIntoView({ block: "center", inline: "center" });
      const { left, top, width, height } = element.getBoundingClientRect();
      return { x: left + width / 2, y: top + height / 2 };
    }, selector, text);
    if (!spot) throw new Error(`No ${selector} ${text}`);
    await page.touchscreen.tap(spot.x, spot.y);
    await wait(400);
  };
  return {
    page, cdp, browser, files, errors, tap,
    go: () => page.goto(`https://127.0.0.1:${port}/?${query}`, { waitUntil: "domcontentloaded", timeout: 200_000 }),
    atMenu: () => page.waitForFunction(() => document.querySelector(".gt-play") && !document.querySelector(".loading-screen"),
      { timeout: 200_000, polling: 50 }),
    play: async () => {
      await tap(".gt-play");
      // The page before the first play by touch.
      if (await page.$(".gt-first")) await tap(".gt-first .gt-play");
      await page.waitForFunction(() => document.querySelector(".app-shell.phase-playing"), { timeout: 60_000, polling: 100 });
    },
    leave: async () => {
      await tap('.touch-hud [data-place="pause"]');
      await wait(700);
      // A click: a tap just after the pause does nothing here.
      await page.evaluate(() => [...document.querySelectorAll("button")].find((each) => /back to menu/i.test(each.textContent)).click());
      await page.waitForFunction(() => document.querySelector(".gt-nav"), { timeout: 20_000, polling: 100 });
      await wait(800);
    },
    mb: () => toMb(files.reduce((sum, { bytes }) => sum + bytes, 0)),
    textures: () => page.evaluate(() => window.__textures.mb()),
  };
}

/** Private memory of the page's process; null where nobody can say it. */
async function getPageMemory({ browser, cdp }) {
  if (process.platform !== "win32") return null;
  // Twice: what the first round lets go of (unpacked pictures, points, sounds) is given back only with the second.
  for (let round = 0; round < 2; round += 1) {
    await cdp.send("HeapProfiler.collectGarbage");
    await wait(2500);
  }
  const session = await browser.target().createCDPSession();
  const { processInfo } = await session.send("SystemInfo.getProcessInfo");
  const ids = processInfo.filter(({ type }) => type === "renderer").map(({ id }) => id);
  const text = execFileSync("powershell", ["-NoProfile", "-Command",
    `Get-Process -Id ${ids.join(",")} | ForEach-Object { [int]($_.PrivateMemorySize64 / 1MB) }`]).toString();
  return Math.max(...text.trim().split(/\s+/).map(Number));
}

const parts = {
  async visit(game, say, { showFiles, picture }) {
    await game.cdp.send("Network.emulateNetworkConditions", {
      offline: false, latency: VISIT.latency, downloadThroughput: VISIT.bytesDown, uploadThroughput: VISIT.bytesUp,
    });
    await game.cdp.send("Emulation.setCPUThrottlingRate", { rate: VISIT.cpu });
    const from = Date.now();
    await game.go();
    await game.atMenu();
    say("seconds until the menu", (Date.now() - from) / 1000);
    say("MB until the menu", game.mb());
    const early = game.files.length;
    await picture("menu");
    await game.play();
    let last = -1;
    for (let round = 0; round < MOST_RESTS && last !== game.files.length; round += 1) {
      last = game.files.length;
      await wait(4000);
    }
    say("MB in all", game.mb());
    say("files in all", game.files.length);
    if (showFiles) {
      for (const [part, files] of [["until the menu", game.files.slice(0, early)], ["later", game.files.slice(early)]]) {
        console.log(`    ${part}, ${files.length} files`);
        for (const { name, bytes } of files.sort((a, b) => b.bytes - a.bytes).slice(0, 40)) {
          console.log(`    ${toMb(bytes).toFixed(3).padStart(7)}  ${name}`);
        }
      }
    }
  },
  async memory(game, say, { showFiles, picture }) {
    await game.go();
    await game.atMenu();
    await wait(6000);
    await game.play();
    await wait(4000);
    say("textures in play, MB", await game.textures());
    if (showFiles) console.log(`    ${(await game.page.evaluate(() => window.__textures.list())).join("\n    ")}`);
    say("memory of the page, MB", await getPageMemory(game));
    await picture("play");
    await game.leave();
    await game.tap(".gt-nav button", "customize");
    await wait(500);
    await game.tap(".gt-kinds button", "character");
    await wait(6000);
    say("textures, Customize with the body, MB", await game.textures());
    if (showFiles) console.log(`    ${(await game.page.evaluate(() => window.__textures.list())).join("\n    ")}`);
    await picture("character");
  },
  async guns(game, say, { picture }) {
    await game.go();
    await game.atMenu();
    await wait(3000);
    await game.tap(".gt-nav button", "customize");
    await wait(5000);
    say("textures, Customize with a gun, MB", await game.textures());
    const guns = await game.page.evaluate(() => [...document.querySelectorAll(".gt-cz-list .gt-row")].map((row) => row.dataset.option));
    let most = 0;
    for (const gun of guns) {
      await game.tap(`.gt-cz-list .gt-row[data-option="${gun}"]`);
      await wait(1500);
      most = Math.max(most, await game.textures());
    }
    say("textures, all guns and optics opened once, MB", Math.max(most, await game.textures()));
    say("memory with all guns, MB", await getPageMemory(game));
    await picture("guns");
  },
  async worst(game, say, { showFiles, picture }) {
    await game.go();
    await game.atMenu();
    await wait(6000);
    for (const map of ["inlet", "standpipe"]) {
      if (!await game.page.$(".gt-mv")) await game.tap("button", "^\\s*movement");
      await game.tap(`.gt-mv [data-option="${map}"]`);
      await wait(1500);
      await game.play();
      await wait(4000);
      say(`textures on ${map}, MB`, await game.textures());
      await game.leave();
    }
    await game.tap(".gt-nav button", "customize");
    for (const part of ["guns", "knife", "character"]) {
      await game.tap(".gt-kinds button", part);
      await wait(5000);
      say(`textures, ${part}, MB`, await game.textures());
    }
    // The small pictures and the other body come after him.
    await wait(6000);
    const worn = await game.page.evaluate(() => JSON.parse(localStorage.getItem("greytrace.settings.v2")).settings);
    if (worn.suit.outfit !== WORST.settings.suit.outfit || worn.loadout.melee !== WORST.settings.loadout.melee) throw new Error("He does not wear what was saved");
    say("worst case: textures, MB", await game.textures());
    if (showFiles) console.log(`    ${(await game.page.evaluate(() => window.__textures.list())).join("\n    ")}`);
    // Just after all those pages the browser still holds what it unpacked for them: told, but the limit is for what stays.
    say("worst case: at its highest, just after, MB", await getPageMemory(game));
    await wait(10_000);
    say("worst case: memory of the page, MB", await getPageMemory(game));
    await picture("character");
  },
};
/** What is saved before the page of a part is opened. */
const SAVED = { worst: WORST };

async function main() {
  const given = process.argv.slice(2);
  const getOption = (name, fallback) => (given.includes(`--${name}`) ? given[given.indexOf(`--${name}`) + 1] : fallback);
  const chrome = getOption("chrome", findChrome());
  const root = getOption("dist", path.join(__dirname, "../../dist"));
  const port = Number(getOption("port", 1581));
  const out = getOption("out", null);
  if (out) fs.mkdirSync(out, { recursive: true });
  if (!fs.existsSync(path.join(root, "index.html"))) throw new Error(`No build in ${root}: run pnpm build`);
  const server = await serve(root, port);
  let isBroken = false;
  try {
    for (const name of getOption("only", Object.keys(parts).join(",")).split(",")) {
      const game = await open({ port, chrome, saved: SAVED[name] });
      const say = (what, value) => {
        const limit = LIMITS[what];
        const over = value !== null && limit !== undefined && value > limit;
        isBroken ||= over;
        const text = value === null ? "?" : value.toFixed(Number.isInteger(value) ? 0 : 1);
        console.log(`${text.padStart(8)}  ${what}${limit === undefined ? "" : ` (at most ${limit}${over ? ": TOO MUCH" : ""})`}`);
      };
      const picture = async (what) => { if (out) await game.page.screenshot({ path: path.join(out, `${name}-${what}.png`) }); };
      try {
        await parts[name](game, say, { showFiles: given.includes("--files"), picture });
        if (game.errors.length > 0) console.log(`errors in the page: ${game.errors.slice(0, 3).join(" | ")}`);
      } finally {
        await game.browser.close();
      }
    }
  } finally {
    server.close();
  }
  process.exitCode = isBroken ? 1 : 0;
}

module.exports = { serve, open, getPageMemory, WORST };
if (require.main === module) main().then(() => process.exit(), (error) => {
  console.error(error);
  process.exit(1);
});
