/**
 * Plays the game with a made-up controller, without a visible browser and
 * without the mouse: a stand-in for the mouse capture says no and counts how
 * often it was asked. Needs a running dev server and puppeteer-core, which is
 * not a dependency of this repo: run it from a folder that has it installed.
 *
 *   node <repo>/scripts/input/pad.cjs                      all scenes
 *   node <repo>/scripts/input/pad.cjs alone held --out shots
 *
 * Scenes:
 *   alone    from the first page into play and through every move and button, controller only
 *   held     a held trigger through pause, rack, unplugging, lost focus, a hidden page and Go fires nothing
 *   run      a challenge to its card with the controller; then one with a mouse beside it: not saved
 *   touch    what a layer for fingers can ask of the game, by calls
 *   rest     a controller that lies there and drifts beside a mouse player
 *
 * Options:
 *   --base URL     dev server (or GAME_BASE; default http://localhost:1420)
 *   --out PATH     folder for pictures
 *   --chrome PATH  Chrome's program file (or CHROME_PATH)
 *
 * `inPage`, `start`, `aimAt` and `scenes` can be used by other scripts.
 */
const path = require("node:path");

/** Runs in the page before the game. `mouse`: whether the capture of the mouse is granted. */
function inPage(mouse) {
  const NAMES = ["south", "east", "west", "north", "l1", "r1", "l2", "r2", "view", "menu", "l3", "r3", "up", "down", "left", "right"];
  const values = NAMES.map(() => 0);
  const axes = [0, 0, 0, 0];
  const pad = {
    connected: false, asked: 0, mouseAsked: 0, rumble: 0,
    id: "Xbox 360 Controller (XInput STANDARD GAMEPAD)",
    mapping: "standard",
    set: (name, value = 1) => { values[NAMES.indexOf(name)] = value; },
    /** Up is positive here; the browser gives it negative. */
    stick: (side, x, y) => { const at = side === "left" ? 0 : 2; axes[at] = x; axes[at + 1] = -y; },
    rest: () => { values.fill(0); axes.fill(0); },
    connect: () => { pad.connected = true; say("gamepadconnected"); },
    disconnect: () => { say("gamepaddisconnected"); pad.connected = false; },
  };
  // New objects at every reading, as in Chrome.
  const read = () => ({
    index: 0, id: pad.id, mapping: pad.mapping, connected: true, timestamp: 0, axes: [...axes],
    buttons: values.map((value) => ({ value, pressed: value > 0.1, touched: value > 0 })),
    vibrationActuator: { effects: ["dual-rumble"], playEffect: async () => { pad.rumble += 1; return "complete"; }, reset: async () => "complete" },
  });
  // `new GamepadEvent` takes no object of our own.
  const say = (type) => {
    const event = new Event(type);
    Object.defineProperty(event, "gamepad", { value: read() });
    window.dispatchEvent(event);
  };
  navigator.getGamepads = () => { pad.asked += 1; return pad.connected ? [read(), null, null, null] : [null, null, null, null]; };
  window.__pad = pad;

  let owner = null;
  Object.defineProperty(Document.prototype, "pointerLockElement", { configurable: true, get: () => owner });
  const change = (next) => { owner = next; document.dispatchEvent(new Event("pointerlockchange")); };
  Element.prototype.requestPointerLock = function requestPointerLock() {
    pad.mouseAsked += 1;
    if (!mouse) return Promise.reject(new DOMException("The scene says no.", "NotAllowedError"));
    return new Promise((resolve) => { setTimeout(() => { change(this); resolve(); }, 20); });
  };
  Document.prototype.exitPointerLock = () => { if (owner) setTimeout(() => change(null), 5); };
}

const SETTINGS = {
  "greytrace.settings.v2": JSON.stringify({ settings: { graphicsPreset: "low", windowMode: "windowed" } }),
  "greytrace.fullscreen-prompt.v1": JSON.stringify("dismissed"),
};

async function start({ base, chrome, mouse = false, query = "behaviour&movedebug", storage = {}, width = 1280, height = 720 }) {
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd(), __dirname] }));
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: true, defaultViewport: { width, height },
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", `--window-size=${width},${height}`],
  });
  try {
    const page = await browser.newPage();
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.evaluateOnNewDocument(inPage, mouse);
    await page.evaluateOnNewDocument((entries) => {
      if (sessionStorage.getItem("scene")) return;
      sessionStorage.setItem("scene", "1");
      for (const [key, text] of Object.entries(entries)) localStorage.setItem(key, text);
    }, { ...SETTINGS, ...storage });
    await page.goto(`${base}/?${query}`, { waitUntil: "load" });
    const until = (condition, arg, timeout = 20_000) => page.waitForFunction(condition, { timeout, polling: 50 }, arg);
    await until(() => document.querySelector(".gt-play") && !document.querySelector(".loading-screen"), null, 90_000);
    const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });
    const pad = {
      set: (name, value = 1) => page.evaluate((n, v) => window.__pad.set(n, v), name, value),
      stick: (side, x, y) => page.evaluate((s, a, b) => window.__pad.stick(s, a, b), side, x, y),
      connect: () => page.evaluate(() => window.__pad.connect()),
      disconnect: () => page.evaluate(() => window.__pad.disconnect()),
      rest: () => page.evaluate(() => window.__pad.rest()),
      tap: async (name, ms = 90) => { await pad.set(name); await wait(ms); await pad.set(name, 0); await wait(90); },
    };
    /** What the game says of itself. */
    const state = () => page.evaluate(() => {
      const { values } = window.__behaviour.sample();
      const shell = document.querySelector(".app-shell");
      const { weapon, aim } = values.player;
      return {
        ...window.__moveDebug.state(), session: values.session.all, device: shell.dataset.device,
        gun: weapon.weaponRaised ? weapon.id : null, ammo: weapon.ammo, reloading: weapon.reload.active, aim,
        playing: shell.classList.contains("playing"), menu: shell.classList.contains("phase-menu"),
        mouseAsked: window.__pad.mouseAsked, text: document.body.innerText,
      };
    });
    const play = async () => {
      await pad.connect();
      await wait(200);
      await pad.tap("south");
      await until(() => document.querySelector(".app-shell.playing.phase-playing"));
      await until(() => !document.querySelector(".gt-enter-fade") || getComputedStyle(document.querySelector(".gt-enter-fade")).opacity === "0", null, 5000).catch(() => undefined);
      await wait(700);
    };
    return { browser, page, errors, until, wait, pad, state, play, close: () => browser.close() };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/** The right stick brings the crosshair onto the head of a dummy, as a thumb would; true when it is there. */
const aimAt = (game, id, ms = 6000) => game.page.evaluate(async (target, timeout) => {
  const turn = (value) => Math.atan2(Math.sin(value), Math.cos(value));
  for (const end = performance.now() + timeout; performance.now() < end;) {
    const { values } = window.__behaviour.sample();
    const head = values.dummies[target].head;
    const [x, y, z] = head.length === 12 ? head.slice(9) : head;
    const { player: { camera: { position: eye }, aim } } = values;
    const yaw = turn(Math.atan2(-(x - eye[0]), -(z - eye[2])) - aim.yaw);
    const pitch = Math.atan2(y + 0.05 - eye[1], Math.hypot(x - eye[0], z - eye[2])) - aim.pitch;
    if (Math.hypot(yaw, pitch) < 0.05 / Math.hypot(x - eye[0], z - eye[2])) {
      window.__pad.stick("right", 0, 0);
      return true;
    }
    // Slow curve near the middle: ask for the root of what is left, past the dead zone.
    const reach = (value) => Math.sign(value) * Math.sqrt(Math.min(1, Math.abs(value) * 3.5));
    const [sx, sy] = [-reach(yaw), reach(pitch)];
    const length = Math.hypot(sx, sy);
    const way = Math.min(1, 0.1 + length * 0.86);
    window.__pad.stick("right", (sx / length) * way, (sy / length) * way);
    await new Promise((resolve) => { requestAnimationFrame(resolve); });
  }
  window.__pad.stick("right", 0, 0);
  return false;
}, id, ms);

const scenes = {
  async alone(options, check, shoot) {
    const game = await start(options);
    const { pad, state, wait, until, page } = game;
    try {
      await game.play();
      check("Play by the bottom button", (await state()).device === "pad");
      const at = await state();
      await pad.stick("left", 0, 0.5);
      await wait(900);
      const slow = await state();
      await pad.stick("left", 0, 1);
      await wait(700);
      const jog = await state();
      check("half a push is slower than a full one", slow.speed > 0.8 && slow.speed < 4 && jog.speed > 5.4 && jog.speed < 5.7, `${slow.speed.toFixed(2)} and ${jog.speed.toFixed(2)} m/s`);
      await pad.tap("l3");
      await wait(700);
      const sprint = await state();
      check("a press of the stick sprints", sprint.speed > 8.4, `${sprint.speed.toFixed(2)} m/s`);
      await pad.tap("east");
      await wait(60);
      const slide = await state();
      check("east slides out of it", slide.mode === "slide" || slide.slidePhase !== "none", `${slide.mode} ${slide.slidePhase}`);
      await wait(1100);
      await pad.tap("south", 200);
      check("south jumps", !(await state()).grounded || (await state()).mode === "air");
      await pad.rest();
      await wait(900);
      check("he has moved", Math.hypot((await state()).x - at.x, (await state()).z - at.z) > 5);
      await shoot(game, "alone-play");

      await page.evaluate(() => window.__moveDebug.teleport(0, 0, -4));
      await wait(300);
      await pad.set("l2");
      await wait(500);
      let kills = 0;
      for (const id of ["t1", "t2", "t3"]) {
        for (let tries = 0; tries < 8; tries += 1) {
          if (!await aimAt(game, id)) break;
          await pad.tap("r2", 60);
          await wait(260);
          if (await page.evaluate((target) => !(window.__behaviour.sample().values.targets.all[target][0] > 0), id)) {
            kills += 1;
            break;
          }
        }
      }
      check("three dummies fall to stick and trigger", kills === 3, `${kills}`);
      await shoot(game, "alone-aim");
      await pad.set("l2", 0);
      await until(() => !window.__behaviour.sample().values.player.weapon.reload.active, null, 8000);
      const before = await state();
      await pad.tap("r2");
      await wait(300);
      const shot = await state();
      check("the trigger fires", shot.ammo[0] < before.ammo[0], `${before.ammo[0]} to ${shot.ammo[0]}`);
      await pad.tap("west");
      check("west reloads", (await state()).reloading);
      await until(() => !window.__behaviour.sample().values.player.weapon.reload.active, null, 8000);
      const { gun } = await state();
      await pad.tap("north");
      await wait(1300);
      const second = await state();
      check("north takes the other gun", second.gun !== gun && second.gun !== null, `${gun}, ${second.gun}`);
      await pad.set("north");
      await wait(1500);
      await pad.set("north", 0);
      await wait(120);
      check("held it empties the hands", (await state()).gun === null);
      await pad.tap("north");
      await wait(1300);
      check("north draws again", (await state()).gun !== null);
      const view = (await state()).firstPerson;
      await pad.tap("r3");
      check("the right stick changes the camera", (await state()).firstPerson !== view);
      await pad.tap("r3");
      await pad.set("l1");
      await wait(300);
      await shoot(game, "alone-peek");
      await pad.set("l1", 0);

      await pad.tap("menu");
      check("Menu pauses", (await state()).session.pauseMenuOpen);
      await wait(400);
      await pad.tap("south");
      await wait(200);
      const back = await state();
      check("the bottom button goes on, without a jump", back.playing && back.grounded);
      await pad.tap("view");
      check("View opens the rack", (await state()).session.gunPickerOpen);
      await pad.tap("view");
      const end = await state();
      check("and closes it", end.playing && !end.session.gunPickerOpen);
      check("the mouse was never asked for", end.mouseAsked === 0, `${end.mouseAsked}`);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async held(options, check) {
    const game = await start(options);
    const { pad, state, wait, page } = game;
    try {
      await game.play();
      const quiet = async (name, cover, back) => {
        await pad.set("r2");
        await wait(250);
        await cover();
        await wait(300);
        const covered = (await state()).ammo[0];
        await back();
        await wait(700);
        const after = await state();
        check(`${name}: play goes on and nothing fires`, after.playing && after.ammo[0] === covered, `${covered} to ${after.ammo[0]}`);
        await pad.set("r2", 0);
        await wait(80);
        await pad.set("r2");
        await wait(200);
        check(`${name}: a new pull fires`, (await state()).ammo[0] < covered);
        await pad.set("r2", 0);
        await pad.tap("west");
        await page.waitForFunction(() => !window.__behaviour.sample().values.player.weapon.reload.active, { timeout: 8000 });
      };
      const resume = () => pad.tap("south");
      await quiet("pause", () => pad.tap("menu"), resume);
      await quiet("rack", () => pad.tap("view"), () => pad.tap("view"));
      await quiet("unplugged", () => pad.disconnect(), async () => { await pad.connect(); await wait(200); await resume(); });
      await quiet(
        "lost focus",
        () => page.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event("blur")); }),
        async () => { await page.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event("focus")); }); await wait(200); await resume(); },
      );
      const show = (how) => page.evaluate((visibility) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
        document.dispatchEvent(new Event("visibilitychange"));
      }, how);
      await quiet("hidden page", () => show("hidden"), async () => {
        await show("visible");
        await page.evaluate(() => window.dispatchEvent(new Event("focus")));
        await wait(200);
        await resume();
      });
      check("the mouse was never asked for", (await state()).mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async run(options, check, shoot) {
    const game = await start(options);
    const { pad, state, wait, until, page } = game;
    const run = () => page.evaluate(async () => {
      const address = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => /challenges\/run-store\.ts/.test(name));
      const { getRun } = await import(address);
      return getRun();
    });
    const store = (key) => page.evaluate((name) => JSON.parse(localStorage.getItem(name)), key);
    const startRun = () => page.evaluate(async () => {
      const address = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => /challenges\/next-run\.ts/.test(name));
      const { startRun: go } = await import(address);
      go("first-shot", window.__behaviour.sample().values.player.weapon.id);
    });
    const waitFor = async (phase, ms) => {
      for (const end = Date.now() + ms; Date.now() < end;) {
        if ((await run()).phase === phase) return true;
        await wait(100);
      }
      return false;
    };
    const shootStanding = async () => {
      const id = await page.evaluate(() => Object.entries(window.__behaviour.sample().values.dummies)
        .find(([, dummy]) => dummy?.visible)?.[0]);
      if (id && await aimAt(game, id, 3000)) await pad.tap("r2", 60);
      await wait(150);
    };
    try {
      await game.play();
      for (const beside of [false, true]) {
        const saved = (await store("greytrace.career.controller.v1"))?.runs?.["first-shot"]?.last.length ?? 0;
        await startRun();
        await pad.set("l2");
        await pad.set("r2");
        check("the count begins and comes to Go", await waitFor("running", 9000));
        const { ammo } = await state();
        await wait(500);
        const go = await state();
        check("a trigger held through Go fires nothing, the sight stays up", go.ammo[0] === ammo[0] && go.aim.ads === true, `${ammo[0]} to ${go.ammo[0]}`);
        await pad.set("r2", 0);
        await wait(100);
        for (let i = 0; i < 12; i += 1) await shootStanding();
        if (beside) {
          // The mouse is not captured, so it cannot turn; its share is put in by hand, as a second device's would.
          await page.evaluate(async () => {
            const address = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => /input\/hands\.ts/.test(name));
            const { hands } = await import(address);
            hands.turnedBy.mouse += 0.2;
          });
        }
        check("it comes to its card", await waitFor("result", 60_000));
        await pad.set("r2");
        await wait(900);
        const { result } = await run();
        check("targets fell", result.kills > 0, `${result.kills} kills, score ${result.score}`);
        if (shoot && !beside) await shoot(game, "run-card");
        const board = (await store("greytrace.career.controller.v1"))?.runs?.["first-shot"];
        if (beside) {
          check("with the mouse beside it: not saved", result.notSaved === "Not saved: two devices." && board.last.length === saved, String(result.notSaved));
        } else {
          check("saved on the controller's board", result.notSaved === null && board?.last.length === saved + 1 && board.rules === 1001, JSON.stringify(board?.rules));
          check("with the strength of the aim assist", Object.values(board?.guns ?? {})[0]?.best.help === "standard" && result.device === "pad");
        }
        check("the mouse's board is untouched", !(await store("greytrace.career.v1"))?.runs?.["first-shot"]);
        await pad.rest();
        await wait(200);
      }
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async touch(options, check) {
    const game = await start({ ...options, query: "behaviour&movedebug&phone&touch", width: 1180, height: 820 });
    const { state, wait, until, page } = game;
    const inHands = (body) => page.evaluate(async (source) => {
      const address = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => /input\/hands\.ts/.test(name));
      const { hands } = await import(address);
      new Function("hands", source)(hands);
    }, body);
    try {
      const tap = async (selector) => {
        const { x, y } = await page.evaluate((name) => {
          const box = document.querySelector(name).getBoundingClientRect();
          return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        }, selector);
        await page.touchscreen.tap(x, y);
      };
      await tap(".gt-play");
      await until(() => document.querySelector(".app-shell.playing.phase-playing"));
      await wait(1500);
      const at = await state();
      check("a finger on Play starts it", at.playing && at.device === "touch");
      await inHands("hands.stick(0, 1, 1, false)");
      await wait(700);
      const jog = await state();
      check("a thumb walks", jog.speed > 5.4, `${jog.speed.toFixed(2)} m/s`);
      await inHands("hands.stick(0, 0, 0, false); hands.drag(0.2, 0.05)");
      await wait(400);
      const turned = await state();
      check("a drag turns once, by its own way", Math.abs(turned.aim.yaw - at.aim.yaw - 0.2) < 1e-3 && Math.abs(turned.aim.pitch - at.aim.pitch - 0.05) < 1e-3,
        `${(turned.aim.yaw - at.aim.yaw).toFixed(4)} and ${(turned.aim.pitch - at.aim.pitch).toFixed(4)}`);
      await inHands('hands.press("touch", "aim", 0); hands.tilt(0.3, 0)');
      await wait(500);
      const aiming = await state();
      check("aim raises the sight and the tilt turns", aiming.aim.ads && aiming.aim.yaw > turned.aim.yaw + 0.02, `${(aiming.aim.yaw - turned.aim.yaw).toFixed(3)}`);
      await inHands('hands.tilt(0, 0); hands.press("touch", "fire", 0)');
      await wait(200);
      check("a finger fires", (await state()).ammo[0] < at.ammo[0]);
      await page.evaluate(() => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
        document.dispatchEvent(new Event("visibilitychange"));
      });
      await wait(200);
      const hidden = await state();
      check("a hidden page pauses and lets go", hidden.session.pauseMenuOpen && !(await page.evaluate(() => window.__behaviour.sample().values.player.weapon.triggerHeld)));
      check("the mouse was never asked for", hidden.mouseAsked === 0, `${hidden.mouseAsked}`);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async rest(options, check) {
    const game = await start({ ...options, mouse: true });
    const { pad, state, wait, page } = game;
    try {
      await pad.connect();
      await page.evaluate(() => {
        window.__drift = setInterval(() => {
          const at = performance.now() / 700;
          window.__pad.stick("left", 0.06 * Math.sin(at), 0.06 * Math.cos(at));
          window.__pad.stick("right", 0.06 * Math.cos(at * 1.3), 0.06 * Math.sin(at * 1.3));
        }, 15);
        document.querySelector(".gt-play").click();
      });
      await page.waitForFunction(() => document.pointerLockElement && document.querySelector(".app-shell.playing"), { timeout: 20_000 });
      await wait(1500);
      const before = await state();
      await wait(20_000);
      const after = await state();
      check("20 s of drift: nobody walks or turns", before.x === after.x && before.z === after.z && before.yaw === after.yaw && before.pitch === after.pitch,
        JSON.stringify([before, after].map(({ x, z, yaw, pitch }) => [x, z, yaw, pitch])));
      check("the mouse stays the device in use", after.device === "mouse");
      await pad.disconnect();
      await wait(300);
      const gone = await state();
      check("pulled out, the mouse player plays on", gone.playing && !/disconnected/.test(gone.text));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },
};

async function main() {
  const names = [];
  const options = {
    base: process.env.GAME_BASE ?? "http://localhost:1420",
    chrome: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  };
  let out = null;
  const args = process.argv.slice(2);
  while (args.length > 0) {
    const word = args.shift();
    if (word === "--base") options.base = args.shift();
    else if (word === "--chrome") options.chrome = args.shift();
    else if (word === "--out") out = args.shift();
    else if (scenes[word]) names.push(word);
    else throw new Error(`Unknown scene or option: ${word}. Scenes: ${Object.keys(scenes).join(", ")}`);
  }
  let failed = 0;
  for (const name of names.length > 0 ? names : Object.keys(scenes)) {
    const check = (what, ok, more = "") => {
      if (!ok) failed += 1;
      console.log(`${ok ? "  ok  " : " FAIL "} ${name}: ${what}${more ? ` (${more})` : ""}`);
    };
    const shoot = async (game, picture) => {
      if (out) await game.page.screenshot({ path: path.join(out, `${picture}.png`) });
    };
    await scenes[name](options, check, shoot);
  }
  if (failed > 0) process.exitCode = 1;
}

module.exports = { inPage, start, aimAt, scenes };
if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
