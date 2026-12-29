/**
 * What a phone has to wait for, on the finished build: until the menu and until every file is there on three
 * lines, from the tap on each kind of thing to its picture, and which sound the first shots have. The build is
 * served as the real host does it, to a Chrome without a window and with a processor four times slower.
 *
 *   pnpm build
 *   node <repo>/scripts/phone/loads.cjs                    from a folder that has puppeteer-core
 *   node <repo>/scripts/phone/loads.cjs taps --dist other-build
 *
 * Parts:
 *   visit    first and second visit: seconds and MB until the menu, and until all is there
 *   taps     tap to picture, for a gun, a paint, a collection, a sight, clothes, hair, a body, a page, a map
 *   sounds   the first shots after Play, after a pick in the rack and after a change of finish
 *
 * Options:
 *   --dist PATH    the build (default: dist of this repo)
 *   --lines 10,30  megabits a second for `visit` (default 10,30,100)
 *   --line N       megabits a second for `sounds` (default 10)
 *   --cpu N        how many times slower (default 4)
 *   --port N       default 15611
 *   --size WxH     default 933x420
 *   --json         one line of JSON at the end
 *   --chrome PATH  Chrome's program file (or CHROME_PATH)
 *
 * No real phone: its storage, its decoders and its graphics card are not slowed here.
 */
const path = require("node:path");
const { serve } = require("./limits.cjs");
const { start } = require("./play.cjs");

const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
/** The way there and back for a line of so many megabits, ms. */
const latencyOf = (mbit) => (mbit >= 100 ? 25 : mbit >= 30 ? 45 : 80);

/** In the page before the game: small pictures of what is seen, and every sound that starts. */
function watch() {
  const plain = HTMLCanvasElement.prototype.getContext;
  // A picture can be read after it was drawn.
  HTMLCanvasElement.prototype.getContext = function getContext(kind, options) {
    return plain.call(this, kind, kind === "webgl2" ? { ...options, preserveDrawingBuffer: true } : options);
  };
  const WIDTH = 96;
  const HEIGHT = 44;
  const flat = document.createElement("canvas");
  flat.width = WIDTH;
  flat.height = HEIGHT;
  const pen = plain.call(flat, "2d", { willReadFrequently: true });
  const look = (selector) => {
    pen.fillStyle = "#15181b";
    pen.fillRect(0, 0, WIDTH, HEIGHT);
    const canvas = document.querySelector(selector);
    if (canvas) pen.drawImage(canvas, 0, 0, WIDTH, HEIGHT);
    const still = [...document.querySelectorAll(".gt-inspect-fallback img")];
    return { pixels: pen.getImageData(0, 0, WIDTH, HEIGHT).data, still: still.length > 0 && still.every((image) => image.complete && image.naturalWidth > 0) };
  };
  const distance = (a, b) => {
    let sum = 0;
    for (let i = 0; i < a.length; i += 1) sum += Math.abs(a[i] - b[i]);
    return sum / a.length;
  };
  window.__watch = {
    /** From the next click on: ms until the picture is nearer to the one at the end than to the one before. */
    begin: (selector, forMs) => {
      const frames = [];
      const before = look(selector);
      window.__watch.result = new Promise((resolve) => {
        document.addEventListener("click", (event) => {
          // The moment the finger was lifted, not when the page had time for it.
          const from = event.timeStamp;
          let last = from;
          let longest = 0;
          const step = () => {
            const now = performance.now();
            longest = Math.max(longest, now - last);
            last = now;
            frames.push({ at: now - from, ...look(selector) });
            if (now - from < forMs) requestAnimationFrame(step);
            else {
              const end = frames.at(-1);
              // The first big step from one frame to the next: he sways a little all the time.
              const steps = frames.map(({ pixels }, at) => distance(pixels, (frames[at - 1] ?? before).pixels));
              const changed = frames[steps.findIndex((step) => step >= Math.max(...steps) * 0.5)];
              const still = frames.find((frame) => frame.still);
              resolve({
                live: changed ? Math.round(changed.at) : null, still: still ? Math.round(still.at) : null,
                change: Number(distance(before.pixels, end.pixels).toFixed(2)), longest: Math.round(longest),
              });
            }
          };
          requestAnimationFrame(step);
        }, { capture: true, once: true });
      });
    },
  };

  /** How a sound begins, so that the same one is known again. */
  const mark = (buffer) => {
    const samples = buffer.getChannelData(0);
    let sum = 0;
    for (let i = 0; i < Math.min(samples.length, 8000); i += 1) sum += Math.abs(samples[i]) * (i % 97);
    return `${buffer.length}:${sum.toFixed(1)}`;
  };
  const sounds = [];
  const { start: begin } = AudioScheduledSourceNode.prototype;
  const { start: beginBuffer } = AudioBufferSourceNode.prototype;
  AudioBufferSourceNode.prototype.start = function start(...given) {
    sounds.push({ at: performance.now(), mark: this.buffer ? mark(this.buffer) : "none" });
    return beginBuffer.apply(this, given);
  };
  AudioScheduledSourceNode.prototype.start = function start(...given) {
    // The stand-in for a shot is a saw, or for a bolt gun a square and a triangle; other sounds are made from sines.
    if (this instanceof OscillatorNode && this.type === "sawtooth") sounds.push({ at: performance.now(), mark: "made" });
    return begin.apply(this, given);
  };
  window.__sounds = {
    list: sounds,
    /** Names for the marks of these files. */
    names: async (files) => {
      const context = new OfflineAudioContext(1, 1, new AudioContext().sampleRate);
      const names = {};
      await Promise.all(files.map(async (file) => {
        const bytes = await (await fetch(file)).arrayBuffer();
        const buffer = await context.decodeAudioData(bytes).catch(() => null);
        if (buffer) names[mark(buffer)] = file.replace("/assets/audio/", "");
      }));
      return names;
    },
  };
}

const settingsWith = (more) => ({
  "greytrace.settings.v2": JSON.stringify({ settings: { fpsCap: 60, windowMode: "windowed", touch: { asked: true }, ...more } }),
});

/** Until no file has come for a while. */
async function whenQuiet(net, quietMs = 2500, limitMs = 180_000) {
  for (const from = Date.now(); Date.now() - from < limitMs;) {
    if (net.under.size === 0 && Date.now() - net.last > quietMs) return;
    await wait(100);
  }
}

async function follow({ cdp }) {
  await cdp.send("Network.enable");
  const net = { bytes: 0, files: 0, last: Date.now(), under: new Set(), names: [] };
  cdp.on("Network.requestWillBeSent", ({ requestId, request }) => {
    if (!request.url.startsWith("http")) return;
    net.under.add(requestId);
    net.names.push(request.url);
  });
  const end = (event) => {
    if (!net.under.delete(event.requestId)) return;
    net.bytes += event.encodedDataLength ?? 0;
    net.files += 1;
    net.last = Date.now();
  };
  cdp.on("Network.loadingFinished", end);
  cdp.on("Network.loadingFailed", end);
  return net;
}

const parts = {
  async visit(options, say) {
    for (const mbit of options.lines) {
      const line = { mbit, latency: latencyOf(mbit) };
      const game = await start({ ...options, line, query: "touch", waits: false, base: "about:blank#", storage: settingsWith({}) });
      try {
        const net = await follow(game);
        for (const visit of ["first", "second"]) {
          Object.assign(net, { bytes: 0, files: 0, last: Date.now(), names: [] });
          net.under.clear();
          const from = Date.now();
          await game.page.goto(`${options.site}/?touch`, { waitUntil: "domcontentloaded", timeout: 180_000 });
          await game.atMenu();
          const menu = { s: (Date.now() - from) / 1000, mb: net.bytes / 1e6 };
          await whenQuiet(net);
          const what = `${mbit} Mbit/s, ${visit} visit`;
          say(`${what}: menu`, `${menu.s.toFixed(1)} s, ${menu.mb.toFixed(1)} MB`);
          say(`${what}: all there`, `${((net.last - from) / 1000).toFixed(1)} s, ${(net.bytes / 1e6).toFixed(1)} MB, ${net.files} files`);
        }
        if (game.errors.length > 0) say("errors", game.errors.slice(0, 3).join(" | "));
      } finally {
        await game.close();
      }
    }
  },

  async taps(options, say) {
    const game = await start({ ...options, line: null, base: options.site, query: "touch&saltern", early: watch, storage: settingsWith({}) });
    const { page, tapPage } = game;
    const net = await follow(game);
    const VIEW = ".gt-inspect-view canvas";
    const time = async (what, tap, forMs = 2600, selector = VIEW) => {
      await page.evaluate((on, ms) => window.__watch.begin(on, ms), selector, forMs);
      await tap();
      const { live, still, change, longest } = await page.evaluate(() => window.__watch.result);
      const first = Math.min(live ?? Infinity, still ?? Infinity);
      say(what, `${first} ms${still === null ? "" : ` (still picture ${still}, live ${live})`}, longest frame ${longest}, change ${change}`);
      await wait(500);
    };
    const option = (name) => () => tapPage(`.gt-pages [data-option="${name}"], .gt-pages [data-id="${name}"]`);
    const named = (label) => () => tapPage(`.gt-pages [aria-label="${label}"]`);
    try {
      await whenQuiet(net, 3000, 90_000);
      await wait(3000);
      await time("page Guns, first time", () => tapPage("Guns"), 5000);
      for (const gun of ["viper", "grinder", "hush", "anvil", "lancer"]) await time(`gun ${gun}, first time`, option(gun), 4000);
      await time("gun viper, again", option("viper"));
      await time("paint Regatta", named("Regatta"));
      await time("paint Sea Chart", named("Sea Chart"));
      await time("collection Strake", named("Strake"), 4000);
      await time("sight Iron sights", () => tapPage("Iron sights"));
      await time("sight Holo sight", () => tapPage("Holo sight"));
      await time("page Character, first time", () => tapPage("Character"), 6000);
      await whenQuiet(net, 3000, 60_000);
      await wait(6000);
      for (const outfit of ["Watch", "Marshal", "Marram", "Squall", "Watch"]) await time(`outfit ${outfit}`, named(outfit), 4000);
      for (const hair of ["Bob", "Knot", "Layers"]) await time(`hair ${hair}`, named(hair), 3000);
      await time("body Female", () => tapPage("Female"), 5000);
      await wait(4000);
      await time("body Male", () => tapPage("Male"), 4000);
      await tapPage("Play");
      await wait(800);
      for (const map of ["Saltern", "Movement"]) {
        await tapPage(map);
        const from = Date.now();
        await tapPage(".gt-play");
        await game.until(() => document.querySelector(".app-shell.phase-playing"), null, 30_000);
        say(`map ${map}: play after`, `${Date.now() - from} ms`);
        await game.playing();
        await wait(1500);
        await game.tap("pause");
        await wait(500);
        await tapPage("Back to menu");
        await game.until(() => document.querySelector(".gt-play") && !document.querySelector(".gt-pp"));
        await wait(1500);
      }
      if (game.errors.length > 0) say("errors", game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async sounds(options, say) {
    const line = { mbit: options.line, latency: latencyOf(options.line) };
    const strake = { loadout: { primary: "forge", sidearm: "wren", finishes: { forge: "strake", wren: "strake", viper: "strake" } } };
    const game = await start({ ...options, base: options.site, line, query: "touch", early: watch, waits: false, storage: settingsWith(strake) });
    const { page, press, glass, tap, tapPage } = game;
    const files = ["forge", "forge-strake", "wren", "wren-strake", "viper", "viper-strake", "hush", "hush-strake"]
      .flatMap((gun) => [1, 2, 3].map((take) => `/assets/audio/weapons/${gun}/shot_${take}.wav`));
    /** The finger stays on the trigger until a shot is heard. */
    const shoot = async (ms) => {
      const from = await page.evaluate(() => performance.now());
      await press(2, "fire");
      await wait(ms);
      await glass.up(2);
      await wait(300);
      return from;
    };
    const tell = async (what, from) => {
      const { names, heard } = await page.evaluate(async (known, since) => ({
        names: await window.__sounds.names(known), heard: window.__sounds.list.filter(({ at }) => at >= since),
      }), files, from);
      const shots = heard.map(({ at, mark }) => ({ at, name: names[mark] ?? (mark === "made" ? "made in the browser" : null) })).filter(({ name }) => name);
      const kinds = shots.map(({ name }) => name.replace("weapons/", "").replace(/\/shot.*/, ""));
      const order = kinds.filter((kind, at) => kind !== kinds[at - 1]);
      say(what, `${kinds.length} shots: ${order.join(", then ") || "none"}`);
    };
    try {
      const began = Date.now();
      await game.until(() => document.querySelector(".gt-play"), null, 180_000);
      await game.atMenu();
      say("menu after", `${((Date.now() - began) / 1000).toFixed(1)} s`);
      await tapPage(".gt-play");
      const pressed = Date.now();
      await game.until(() => document.querySelector(".app-shell.playing.phase-playing") && document.querySelector(".touch-hud [data-place=fire]"), null, 60_000);
      say("play after", `${((Date.now() - pressed) / 1000).toFixed(1)} s`);
      let from = await shoot(7000);
      const play = from;
      /** What was heard is named at the end: the files for it would be in the way of the game's own. */
      const told = [["Forge in Strake, right after Play", play]];
      await tap("more");
      await tap("guns");
      await wait(500);
      await tapPage('.gt-pr-gun[data-gun="viper"]');
      from = await page.evaluate(() => performance.now());
      told.push(["Viper in Strake, picked in the rack", from]);
      await tapPage(".gt-pr-head .gt-btn--accent");
      await wait(150);
      await shoot(6000);
      await tap("more");
      await tap("guns");
      await wait(500);
      await tapPage('.gt-pr-gun[data-gun="hush"]');
      await wait(300);
      await tapPage('.gt-pr-tile[aria-label="Strake"]');
      told.push(["Hush, picked and painted Strake in the rack", await page.evaluate(() => performance.now())]);
      await tapPage(".gt-pr-head .gt-btn--accent");
      await wait(150);
      await shoot(7000);
      const ends = [...told.slice(1).map(([, at]) => at), Infinity];
      await game.cdp.send("Network.emulateNetworkConditions", { offline: false, latency: 0, downloadThroughput: -1, uploadThroughput: -1 });
      for (const [index, [what, since]] of told.entries()) {
        await page.evaluate((end) => { window.__sounds.end = end; }, Number.isFinite(ends[index]) ? ends[index] : 1e12);
        await page.evaluate(() => { window.__sounds.kept ??= [...window.__sounds.list]; window.__sounds.list = window.__sounds.kept.filter(({ at }) => at < window.__sounds.end); });
        await tell(what, since);
      }
      if (game.errors.length > 0) say("errors", game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },
};

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const at = args.indexOf(`--${name}`);
    return at < 0 ? fallback : args.splice(at, 2)[1];
  };
  const wantsJson = args.includes("--json");
  if (wantsJson) args.splice(args.indexOf("--json"), 1);
  const [width, height] = option("size", "933x420").split("x").map(Number);
  const port = Number(option("port", 15611));
  const options = {
    width, height, cpu: Number(option("cpu", 4)), site: `https://localhost:${port}`,
    lines: option("lines", "10,30,100").split(",").map(Number), line: Number(option("line", 10)),
    chrome: option("chrome", process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"),
  };
  const server = await serve(option("dist", path.join(__dirname, "../../dist")), port);
  options.trust = server.trust;
  const all = {};
  for (const name of args.length > 0 ? args : Object.keys(parts)) {
    console.log(`\n${name}`);
    await parts[name](options, (what, value) => {
      all[`${name}: ${what}`] = value;
      console.log(`  ${what.padEnd(46)} ${value}`);
    }).catch((error) => console.log(`  BAD  ${String(error.stack ?? error).split("\n").slice(0, 4).join(" ")}`));
  }
  if (wantsJson) console.log(JSON.stringify(all));
  server.close();
  process.exit(0);
}

module.exports = { parts, watch };
if (require.main === module) void main();
