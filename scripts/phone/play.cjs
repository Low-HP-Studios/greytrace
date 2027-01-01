/**
 * Plays the game with made-up fingers in a phone's screen, without a visible
 * browser. A stand-in for the mouse capture says no and counts how often it
 * was asked. Needs a running dev server and puppeteer-core, which is not a
 * dependency of this repo: run it from a folder that has it installed.
 *
 *   node <repo>/scripts/phone/play.cjs                          all scenes on 844x390
 *   node <repo>/scripts/phone/play.cjs alone --size 932x430 --out shots
 *
 * Scenes:
 *   alone    from an empty browser into play and through every button, with fingers only
 *   run      a challenge to its card, and each of its four buttons
 *   end      End run with a finger, in the count and in the run with a thumb on the stick, and how far it is from the buttons
 *   moves    a movement map: its page, what is on the glass there, back to the checkpoint and the start with a finger,
 *            the pause, the whole way to the card, Again and the next map
 *   held     a held trigger through pause, rack, Go, card, touchcancel, a hidden page, turning
 *            the phone upright and an end that never comes: no shot afterwards
 *   ledge    on the movement map: a run at the block, the way up it and the jump off its edge, as the sign round the crosshair turns gold
 *   bar      a phone's browser with its bars, 257 points high (an iPhone's 331): Play is reached, and play has the whole glass
 *   flip     a pinch in the menu does not zoom; turned to its other side in play, the phone has its buttons beside the camera
 *   first    the page before the first play, asked once: by Play and by the start of a challenge, and a phone that says no
 *   tilt     made-up readings of the phone's sensor: off, with the sight up, always, in both landscape ways, turned
 *            round in play, in the pause, and when they stop
 *   look     the eye button, in first person and from outside: he runs on and shoots where he aims while the view goes
 *            round, and comes back exactly; the sight, the other camera, reload, jump, slide, pause, rack, a lost
 *            finger, turning the phone, the tilt and a challenge
 *   pages    every page and every tab of the settings, the rack and the pause: what is cut, too small, under the
 *            camera, and every word about a key or a mouse (phones only: a tablet has the pages of a PC)
 *   layouts  two, three and four fingers: no button lies on another one, nor the sheet under More or the sign for the sprint
 *   round    a finger counts inside the circle of a button and not in the corner beside it
 *   plates   a tap takes the other gun, a tap on the one in the hands puts it away, and not in a fight
 *   melee    the melee button in every layout: the fist beside a gun and the knife in the empty hand, one strike a press, a
 *            flying one out of a run, its finger turns the view, in a reload, with the sight up, the plates of the guns in
 *            the middle of a strike, through a pause, and Fire with empty hands, also held. It goes by the game's clock
 *            and by what the game did, so it may run beside other scripts and with --cpu 5
 *   editor   the player's own layout: from the pause and from the settings of the menu, move, size, opacity, add,
 *            remove, undo, reset, try it, and what of it is there after loading again. How long a drag takes to show
 *   rack     the gun menu and the pause with fingers only: the first prompt, sight, take, beside it, settings, help, back
 *   sliders  a finger on a slider that slides the list, in the pause and in the settings: the number stays. A
 *            finger along the line and a tap set it
 *   rate     how many pictures a second on made-up screens that change their rate: all equally long, the same speed of
 *            the game, the setting in the pause and in the Graphics tab, and an old save
 *   back     Android's back, also twice at once: over the settings of the pause, over those of the menu with the editor
 *            on them, and on the page before the first play
 *   lost     only when named: the finished build with one of its files blocked at a time (--dist, over https). The page
 *            never goes blank, it says what to do, and what is there still works
 *   slow     only when named: the finished build on a slow line (10 megabits) and a processor 4 times slower: each tap in
 *            the menu shows in time, and no gun is heard with another one's sound. The numbers: loads.cjs
 *   built    only when named: the finished build (--dist, default dist of this repo) over https, as
 *            on the site: as everybody opens it, and with the report
 *
 * Options:
 *   --size WxH     844x390 (default), 844x331, 932x430, 1180x820, ...
 *   --insets L,T,R,B   the safe edges in points (default: as such a device has them)
 *   --angle 270    held the other way round: the camera is on the right
 *   --touch A=B,...    his settings for touch, as layout=four,tilt=always (default: two thumbs, no tilt)
 *   --as KIND      android (default) or iphone: no capture of the mouse, no fullscreen, no turning, no vibration
 *   --letters      without the files of the letters, as before they have come: the wide ones of the phone stand in
 *   --files WORDS  for `lost`: only the files with this in their name
 *   --cpu N        the processor so many times slower (default 1)
 *   --scale N      pixels for a point (default 1; a phone has about 3)
 *   --base URL     dev server (or GAME_BASE; default http://localhost:1420)
 *   --out PATH     folder for pictures
 *   --chrome PATH  Chrome's program file (or CHROME_PATH)
 *
 * It shows that the rules hold. How it feels under real thumbs it cannot say.
 */
const fs = require("node:fs");
const path = require("node:path");
const { inPage } = require("../input/pad.cjs");

const USER_AGENTS = {
  android: "Mozilla/5.0 (Linux; Android 16; Phone) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/144.0.0.0 Mobile Safari/537.36",
  iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_3 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.3 Mobile/15E148 Safari/604.1",
};
/** What the page does not find on an iPhone. */
function asOnIphone() {
  const gone = (place, ...names) => { for (const name of names) delete place[name]; };
  gone(Element.prototype, "requestPointerLock", "requestFullscreen", "webkitRequestFullscreen", "webkitRequestFullScreen");
  gone(Document.prototype, "exitPointerLock", "pointerLockElement", "fullscreenEnabled", "fullscreenElement", "exitFullscreen",
    "webkitFullscreenEnabled", "webkitFullscreenElement", "webkitExitFullscreen", "webkitIsFullScreen");
  gone(Navigator.prototype, "vibrate", "userAgentData", "keyboard");
  gone(ScreenOrientation.prototype, "lock", "unlock");
  Object.defineProperty(navigator, "audioSession", { configurable: true, value: { type: "auto" } });
}
const PER_MM = 6.04;
/** The first step after a landing on the owner's phone is up to so many points long (his-phone.txt). No tap may become a swipe by it. */
const FIRST_STEP = 2.75;
/** The owner's phone, a Nothing Phone (4a) Pro: the browser with its bars, and the whole glass in play. */
const HIS_BROWSER = { width: 879, height: 257, insets: { left: 0, top: 0, right: 0, bottom: 15 } };
const HIS_GLASS = { width: 933, height: 420, insets: { left: 54, top: 0, right: 0, bottom: 0 } };
/** An iPhone on its side with the bar of Safari. */
const LOW_IPHONE = { width: 844, height: 331, insets: { left: 59, top: 0, right: 59, bottom: 21 } };
/** Small phones by their width: iPhone mini, a common Android, an old one, iPhone SE. */
const SMALL_EDGES = {
  812: { left: 50, top: 0, right: 50, bottom: 21 },
  800: { left: 34, top: 0, right: 0, bottom: 0 },
  740: { left: 0, top: 0, right: 0, bottom: 0 },
  667: { left: 0, top: 0, right: 0, bottom: 0 },
};
/** Out of the gun menu without a gun. */
const RACK_DONE = ".gt-rack-done";
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

/** A sensor that turns the phone as `window.__phone` says, and its question. The page finds them before its first line. */
function madeSensor() {
  const phone = window.__phone = { left: 0, up: 0, lean: 0, on: true, answer: "granted", asked: 0, askedInTap: true };
  DeviceMotionEvent.requestPermission = () => {
    phone.asked += 1;
    phone.askedInTap &&= Boolean(window.event && window.event.type === "click");
    return Promise.resolve(phone.answer);
  };
  setInterval(() => {
    if (!phone.on) return;
    // The glass turned on the holder: from his right and up to the phone's own sides. Upright glass.
    const turned = (screen.orientation.angle * Math.PI) / 180;
    const [sin, cos] = [Math.sin(turned), Math.cos(turned)];
    window.dispatchEvent(new DeviceMotionEvent("devicemotion", {
      interval: 16, rotationRate: { alpha: phone.up * cos + phone.left * sin, beta: phone.left * cos - phone.up * sin, gamma: phone.lean },
    }));
  }, 1000 / 60);
}

/** A screen of our own: the callbacks of the browser come `window.__screen.hz` times a second, whatever the real one does. */
function madeScreen() {
  const screen = window.__screen = { hz: 60, log: null };
  let waiting = new Map();
  let id = 0;
  let next = performance.now();
  window.requestAnimationFrame = (run) => { id += 1; waiting.set(id, run); return id; };
  window.cancelAnimationFrame = (gone) => { waiting.delete(gone); };
  const { port1, port2 } = new MessageChannel();
  port1.onmessage = () => {
    const now = performance.now();
    if (now >= next) {
      const at = next;
      const long = 1000 / screen.hz;
      const due = waiting;
      waiting = new Map();
      const drawn = window.__r3f?.().gl.info.render.frame;
      for (const run of due.values()) run(at);
      if (screen.log) screen.log.push({ at, drew: window.__r3f?.().gl.info.render.frame !== drawn });
      // A callback that took too long costs whole refreshes.
      do next += long; while (next < performance.now());
    }
    port2.postMessage(0);
  };
  port2.postMessage(0);
}

async function start({ base, chrome, width, height, as = "android", cpu = 1, scale = 1, insets = null, angle = 90, query = "touch&report&behaviour&movedebug", storage = {}, touch = {}, loadout = null, sensor = false, early = null, letters = false, line = null, blocked = [], waits = true, trust = null }) {
  const puppeteer = require(require.resolve("puppeteer-core", { paths: [process.cwd(), __dirname] }));
  const isTablet = height > 600;
  const usual = isTablet ? { top: 24, bottom: 20, left: 0, right: 0 } : SMALL_EDGES[width] ? SMALL_EDGES[width] : as === "iphone" ? { top: 0, bottom: 21, left: 59, right: 59 } : { top: 0, bottom: 0, left: 54, right: 0 };
  const edges = insets ?? usual;
  const viewport = { width, height, deviceScaleFactor: scale, isMobile: true, hasTouch: true, isLandscape: true };
  const browser = await puppeteer.launch({
    executablePath: chrome, headless: true, defaultViewport: viewport,
    args: ["--use-angle=d3d11", "--enable-gpu", "--ignore-gpu-blocklist", "--mute-audio", trust ? `--ignore-certificate-errors-spki-list=${trust}` : "--ignore-certificate-errors", `--window-size=${width},${height}`],
  });
  try {
    const page = await browser.newPage();
    const cdp = await page.createCDPSession();
    await page.setUserAgent(USER_AGENTS[as]);
    const errors = [];
    page.on("pageerror", (error) => errors.push(String(error)));
    page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
    await page.evaluateOnNewDocument(inPage, false);
    // The browser keeps 250 addresses, fewer than the dev server has files: `inModule` looks them up there.
    await page.evaluateOnNewDocument(() => performance.setResourceTimingBufferSize(5000));
    if (as === "iphone") await page.evaluateOnNewDocument(asOnIphone);
    if (sensor) await page.evaluateOnNewDocument(madeSensor);
    if (early) await page.evaluateOnNewDocument(early);
    if (cpu > 1) await cdp.send("Emulation.setCPUThrottlingRate", { rate: cpu });
    const closed = [...blocked, ...(letters ? ["*.woff2*", "*.woff*"] : [])];
    if (closed.length > 0 || line) await cdp.send("Network.enable");
    if (closed.length > 0) await cdp.send("Network.setBlockedURLs", { urls: closed });
    /** `line`: megabits a second down, and the way there and back in ms. */
    if (line) {
      await cdp.send("Network.emulateNetworkConditions", {
        offline: false, latency: line.latency, downloadThroughput: line.mbit * 125_000, uploadThroughput: line.mbit * 25_000,
      });
    }
    // Drawing as quickly as this computer can is no help here.
    await page.evaluateOnNewDocument((entries) => {
      if (sessionStorage.getItem("scene")) return;
      sessionStorage.setItem("scene", "1");
      for (const [key, text] of Object.entries(entries)) localStorage.setItem(key, text);
      // The page before the first play was answered long ago, but for the scene that looks at it.
    }, { "greytrace.settings.v2": JSON.stringify({ phoneVersion: 2, settings: { fpsCap: 60, touch: { asked: true, ...touch }, ...(loadout && { loadout }) } }), ...storage });
    /** The glass as it is now; the camera of the phone and the bar at its lower edge are the safe edges. */
    const setGlass = async (next = {}) => {
      const now = { width, height, insets: edges, angle, ...next };
      const isUpright = now.height > now.width;
      const { left, right, ...others } = now.insets;
      const turned = now.angle === 270 ? { left: right, right: left, ...others } : now.insets;
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: now.width, height: now.height, deviceScaleFactor: scale, mobile: true, screenWidth: now.width, screenHeight: now.height,
        screenOrientation: isUpright
          ? { type: "portraitPrimary", angle: 0 }
          : { type: now.angle === 270 ? "landscapeSecondary" : "landscapePrimary", angle: now.angle },
      });
      await cdp.send("Emulation.setSafeAreaInsetsOverride", { insets: isUpright ? { top: left, bottom: right, left: 0, right: 0 } : turned });
    };
    await setGlass();
    await page.goto(`${base}/?${query}`, { waitUntil: waits ? "load" : "domcontentloaded", timeout: 90_000 });
    const until = (condition, arg, timeout = 20_000) => page.waitForFunction(condition, { timeout, polling: 50 }, arg);
    const atMenu = () => until(() => document.querySelector(".gt-play, .gt-closed-line, .app-shell.phase-playing") && !document.querySelector(".loading-screen"), null, 120_000);
    if (waits) await atMenu();

    // ── Fingers ───────────────────────────────────────────
    const there = new Map();
    const points = () => [...there].map(([id, [x, y]]) => ({ id, x, y }));
    const send = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
    const glass = {
      down: async (id, x, y) => { there.set(id, [x, y]); await send("touchStart", points()); },
      move: async (id, x, y) => { there.set(id, [x, y]); await send("touchMove", points()); },
      /** In steps, as a finger does it. */
      slide: async (id, x, y, ms = 120) => {
        const [fromX, fromY] = there.get(id);
        const steps = Math.max(2, Math.round(ms / 16));
        for (let i = 1; i <= steps; i += 1) {
          await glass.move(id, fromX + ((x - fromX) * i) / steps, fromY + ((y - fromY) * i) / steps);
          await wait(12);
        }
      },
      up: async (id) => {
        const [x, y] = there.get(id);
        there.delete(id);
        await send("touchEnd", [{ id, x, y }]);
      },
      cancel: async () => { there.clear(); await send("touchCancel", []); },
      tapAt: async (x, y, ms = 70) => {
        await glass.down(9, x, y);
        await wait(ms / 2);
        await glass.move(9, x + FIRST_STEP * 0.8, y - FIRST_STEP * 0.6);
        await wait(ms / 2);
        await glass.up(9);
        await wait(80);
      },
    };
    /** The middle of a button, as it is drawn. */
    const spot = (place) => page.evaluate((name) => {
      const box = document.querySelector(`.touch-hud [data-place="${name}"], .touch-hud .touch-${name}`).getBoundingClientRect();
      return [box.x + box.width / 2, box.y + box.height / 2];
    }, place);
    const press = async (id, place) => { await glass.down(id, ...await spot(place)); };
    const tap = async (place, ms) => { await glass.tapAt(...await spot(place), ms); };
    /** A button of the pages, by its words or a selector. Fails when a finger could not reach it. */
    const tapPage = async (find) => {
      const at = await page.evaluate((what) => {
        const all = [...document.querySelectorAll(what.startsWith(".") ? what : "button, [role=tab]")];
        const element = all.find((one) => (what.startsWith(".") || one.innerText.trim().toLowerCase().startsWith(what.toLowerCase())) && !one.closest("[inert]") && one.getClientRects().length > 0);
        if (!element) return null;
        element.scrollIntoView({ block: "nearest", inline: "nearest" });
        const box = element.getBoundingClientRect();
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        const hit = document.elementFromPoint(x, y);
        return { x, y, free: element === hit || element.contains(hit) };
      }, find);
      if (!at) throw new Error(`No button "${find}" on the page`);
      if (!at.free) throw new Error(`"${find}" is covered`);
      await glass.tapAt(at.x, at.y);
    };

    const state = () => page.evaluate(() => {
      const { values } = window.__behaviour.sample();
      const shell = document.querySelector(".app-shell");
      const { weapon, aim } = values.player;
      const hud = document.querySelector(".touch-hud");
      return {
        ...window.__moveDebug.state(), session: values.session.all, device: shell.dataset.device, view: aim,
        gun: weapon.weaponRaised ? weapon.id : null, ammo: weapon.ammo, reloading: weapon.reload.active,
        playing: shell.classList.contains("playing"), aiming: shell.classList.contains("aiming"),
        marks: hud ? [...hud.attributes].map(({ name }) => name).filter((name) => name.startsWith("data-")) : [],
        mouseAsked: window.__pad.mouseAsked, text: document.body.innerText,
      };
    });
    /** He plays, with the long gun in his hands: a start is with empty ones (`empty`: leave them so). */
    const playing = async ({ empty = false, button = "fire" } = {}) => {
      await until((place) => document.querySelector(".app-shell.playing.phase-playing") && document.querySelector(`.touch-hud [data-place=${place}]`), button);
      await wait(900);
      if (empty || (await state()).gun !== null) return;
      await tap("longGun");
      await until(() => window.__behaviour.sample().values.player.weapon.weaponRaised);
      await wait(900);
    };
    const inModule = (address, use, arg = null) => page.evaluate(async (end, source, value) => {
      const loaded = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => name.split("?")[0].endsWith(end));
      return new Function("module", "value", `return (${source})(module, value)`)(await import(loaded), value);
    }, address, use.toString(), arg);
    return {
      browser, page, cdp, errors, until, atMenu, glass, spot, press, tap, tapPage, state, playing, inModule, setGlass, width, height, edges: angle === 270 ? { ...edges, left: edges.right, right: edges.left } : edges,
      close: () => browser.close(),
    };
  } catch (error) {
    await browser.close();
    throw error;
  }
}

/** The right thumb brings the crosshair onto a dummy's head; true when it is there. */
async function aimAt({ page, glass, width, height }, id, ms = 6000) {
  let [x, y] = [width * 0.62, height * 0.45];
  await glass.down(5, x, y);
  await glass.move(5, x + 1, y);
  x += 1;
  try {
    for (const end = Date.now() + ms; Date.now() < end;) {
      const left = await page.evaluate((target) => {
        const turn = (value) => Math.atan2(Math.sin(value), Math.cos(value));
        const { values } = window.__behaviour.sample();
        const head = values.dummies[target].head;
        const [hx, hy, hz] = head.length === 12 ? head.slice(9) : head;
        const { player: { camera: { position: eye }, aim } } = values;
        const away = Math.hypot(hx - eye[0], hz - eye[2]);
        const [yaw, pitch] = [turn(Math.atan2(-(hx - eye[0]), -(hz - eye[2])) - aim.yaw), Math.atan2(hy + 0.05 - eye[1], away) - aim.pitch];
        return { yaw, pitch, there: Math.hypot(yaw, pitch) < 0.05 / away };
      }, id);
      if (left.there) return true;
      const most = (value) => Math.max(-14, Math.min(14, (value * 180) / Math.PI / 0.35));
      const [right, down] = [-most(left.yaw), -most(left.pitch)];
      if (x + right > width - 70 || x + right < width * 0.45 || y + down < 60 || y + down > height - 60) {
        await glass.up(5);
        [x, y] = [width * 0.62, height * 0.45];
        await glass.down(5, x, y);
        await glass.move(5, x + 1, y);
        x += 1;
        continue;
      }
      x += right;
      y += down;
      await glass.move(5, x, y);
      await wait(25);
    }
    return false;
  } finally {
    await glass.up(5);
  }
}

/** With rounds in both guns: an empty one starts its reload by itself a moment after the last shot. */
const reloaded = (page) => page.waitForFunction(() => {
  const { reload, ammo } = window.__behaviour.sample().values.player.weapon;
  return !reload.active && ammo.every((rounds) => rounds > 0);
}, { timeout: 9000 });

/**
 * Writes down in the page, frame by frame and by the game's own clock, every strike of a hand and the last whole touch.
 * So a check can ask what the game did and not what is there at the moment this script gets round to look.
 */
async function watchStrikes({ page, inModule, until }) {
  await inModule("/game/game-clock.ts", ({ gameNow }) => { window.__gameNow = gameNow; });
  const rules = {
    ...await inModule("/melee/melee-data.ts", ({ MELEE, BLOWS_START_AGAIN_MS }) => ({ ...MELEE, againMs: BLOWS_START_AGAIN_MS })),
    ...await inModule("/touch-numbers.ts", ({ TOUCH }) => ({ tapMs: TOUCH.tapMs, awayAfterMeleeMs: TOUCH.awayAfterMeleeMs })),
  };
  await page.evaluate((times) => {
    const log = window.__strikes = { all: [], touch: null };
    const downs = new Map();
    const stamp = (event) => window.__gameNow() - (performance.now() - event.timeStamp);
    window.addEventListener("touchstart", (event) => { for (const { identifier } of event.changedTouches) downs.set(identifier, stamp(event)); }, { capture: true, passive: true });
    window.addEventListener("touchend", (event) => { for (const { identifier } of event.changedTouches) log.touch = { down: downs.get(identifier), up: stamp(event) }; }, { capture: true, passive: true });
    let lastMs = window.__gameNow();
    let before = null;
    let slowest = 0;
    const look = () => {
      const { player: { melee, knife, weapon, aim, movement }, targets } = window.__behaviour.sample().values;
      const nowMs = window.__gameNow();
      slowest = Math.max(slowest, nowMs - lastMs);
      lastMs = nowMs;
      let strike = log.all.at(-1);
      if (strike && (!melee.kind || strike.serial !== melee.serial)) strike.over = true;
      if (melee.kind && strike?.serial !== melee.serial) {
        const { serial, kind, weight, row, hand, armed } = melee;
        // `slowest`: the longest frame since the strike before, so far a time in here can be off.
        strike = { serial, kind, weight, hand, armed, blow: knife?.blow, at: nowMs - melee.phase * times[row].wholeMs, slowest, before, air: !movement.grounded, struck: "none", target: "", left: null, over: false };
        log.all.push(strike);
        slowest = 0;
      }
      // What is left of the target is told a frame or two after the hit.
      if (melee.kind && melee.landed && melee.struck !== "none") {
        Object.assign(strike, { struck: melee.struck, target: melee.target, left: Math.min(strike.left ?? 100, targets.all[melee.target]?.[0] ?? 100) });
      }
      before = { reloading: weapon.reload.active, rounds: weapon.ammo[0], sight: aim.adsBlend, air: !movement.grounded };
      requestAnimationFrame(look);
    };
    look();
  }, rules);
  return {
    rules,
    count: () => page.evaluate(() => window.__strikes.all.length),
    /** The strike with this number, once it is over; null when it does not come. */
    strike: async (number) => {
      await until((at) => window.__strikes.all[at]?.over, number, 6000).catch(() => undefined);
      return page.evaluate((at) => window.__strikes.all[at] ?? null, number);
    },
    all: (from) => page.evaluate((at) => window.__strikes.all.slice(at), from),
    /** When the last finger that was lifted came and went. */
    touch: () => page.evaluate(() => window.__strikes.touch),
  };
}

/**
 * Does it again while the made-up fingers came too late for what it wants to see: on a busy computer they do, and
 * that says nothing about the game. `run` tells it with `inTime`; what it saw the last time is what counts.
 */
async function inTime(run, times = 8) {
  for (let i = 1; ; i += 1) {
    const seen = await run();
    if (seen.inTime || i === times) return { ...seen, note: seen.inTime ? "" : `, the fingers were too late ${times} times` };
  }
}

const scenes = {
  async alone(options, check, shoot) {
    const game = await start(options);
    const { page, glass, spot, press, tap, tapPage, state, until, width, height } = game;
    try {
      await tapPage(".gt-play");
      await game.playing();
      const first = await state();
      check("Play by a finger", first.playing && first.device === "touch");
      await shoot(game, "play");

      // The stick stands where the thumb lands. Between the rows of dummies.
      await page.evaluate(() => window.__moveDebug.teleport(3, 0, 4));
      await wait(300);
      const [sx, sy] = [width * 0.2, height * 0.66];
      const up = (mm) => sy - mm * PER_MM;
      await glass.down(1, sx, sy);
      await glass.slide(1, sx, up(3));
      await wait(800);
      const slow = await state();
      await glass.slide(1, sx, up(8));
      await wait(600);
      const jog = await state();
      check("the further, the faster, up to the jog", slow.speed > 0.8 && slow.speed < 4.5 && jog.speed > 5.4 && jog.speed < 5.8, `${slow.speed.toFixed(2)} and ${jog.speed.toFixed(2)} m/s`);
      await glass.slide(1, sx, up(16.5));
      await wait(700);
      const sprint = await state();
      check("past the rim he sprints", sprint.speed > 8.3, `${sprint.speed.toFixed(2)} m/s`);
      check("the lock shows", sprint.marks.includes("data-lock"));
      await shoot(game, "sprint");
      await glass.up(1);
      await wait(300);
      const locked = await state();
      check("lifted there he runs on", locked.speed > 8.3 && locked.marks.includes("data-lock"), `${locked.speed.toFixed(2)} m/s`);
      await tap("crouch");
      await wait(80);
      const slide = await state();
      check("a tap slides", slide.mode === "slide" || slide.slidePhase !== "none", `${slide.mode} ${slide.slidePhase}`);
      await shoot(game, "slide");
      await until(() => window.__moveDebug.state().mode !== "slide", null, 4000);
      await wait(700);
      const after = await state();
      check("after it he runs on by himself", after.speed > 8 && !after.crouched, `${after.speed.toFixed(2)} m/s`);
      await glass.tapAt(sx, sy);
      await wait(500);
      check("a tap on the stick stops him", (await state()).speed < 0.2, `${(await state()).speed.toFixed(2)} m/s`);

      await press(2, "jump");
      await wait(120);
      const [jx, jy] = await spot("jump");
      const was = await state();
      await glass.slide(2, jx - 60, jy, 150);
      const inAir = await state();
      check("jump, and its finger turns the view", (!was.grounded || was.mode === "air") && inAir.view.yaw - was.view.yaw > 0.15, `${(((inAir.view.yaw - was.view.yaw) * 180) / Math.PI).toFixed(1)} degrees`);
      await glass.up(2);
      await wait(800);

      await page.evaluate(() => window.__moveDebug.teleport(0, 0, -4));
      await wait(300);
      await tap("aim");
      await wait(450);
      check("a tap on the sight leaves it up", (await state()).aiming);
      let kills = 0;
      for (const id of ["t1", "t2", "t3"]) {
        for (let tries = 0; tries < 8; tries += 1) {
          if (!await aimAt(game, id)) break;
          await tap("fire", 60);
          await wait(260);
          if (await page.evaluate((target) => !(window.__behaviour.sample().values.targets.all[target][0] > 0), id)) {
            kills += 1;
            break;
          }
        }
      }
      check("three dummies fall", kills === 3, `${kills}`);
      await press(2, "fire");
      await wait(200);
      await shoot(game, "aim");
      const [fx, fy] = await spot("fire");
      const before = await state();
      await glass.slide(2, fx + 45, fy, 150);
      const turned = await state();
      await glass.up(2);
      check("the finger that fires turns the view", before.view.yaw - turned.view.yaw > 0.03, `${(((before.view.yaw - turned.view.yaw) * 180) / Math.PI).toFixed(1)} degrees`);
      // The magazine may have run out meanwhile, and a reload ends a tapped sight.
      await reloaded(page);
      if (!(await state()).aiming) {
        await tap("aim");
        await wait(500);
      }
      const isUp = (await state()).aiming;
      await tap("aim");
      await wait(400);
      check("a second tap lowers it", isUp && !(await state()).aiming);
      await press(2, "aim");
      await wait(500);
      const holds = (await state()).aiming;
      await glass.up(2);
      await wait(400);
      check("held it is up only so long", holds && !(await state()).aiming);
      await tap("aim");
      await wait(400);
      await tap("fire");
      await wait(400);
      const wasUp = (await state()).aiming;
      await tap("reload");
      await wait(300);
      await reloaded(page);
      await wait(600);
      check("after a reload a tapped sight stays down", wasUp && !(await state()).aiming);

      await tap("fire", 60);
      await wait(600);
      await tap("reload");
      check("the reload button", (await state()).reloading);
      await reloaded(page);
      const { gun } = await state();
      await tap("shortGun");
      await wait(1300);
      const second = await state();
      check("the plate of the other gun takes it", second.gun !== gun && second.gun !== null, `${gun}, ${second.gun}`);
      await shoot(game, "sidearm");
      await press(2, "fireLeft");
      await wait(120);
      await glass.up(2);
      await wait(150);
      const shot = await state();
      check("the left fire button fires", shot.ammo[1] < second.ammo[1], `${second.ammo[1]} to ${shot.ammo[1]}`);
      await wait(300);
      await tap("shortGun");
      await wait(900);
      check("a tap on the gun in the hands puts it away", (await state()).gun === null, `${(await state()).gun}`);
      await shoot(game, "empty");
      await tap("longGun");
      await wait(1300);
      check("and one on the other takes it", (await state()).gun === gun);

      await tap("peekRight");
      await wait(350);
      await shoot(game, "peek");
      const leans = () => page.evaluate(() => document.querySelector("[data-place=peekRight]").hasAttribute("data-down"));
      const peeks = await leans();
      await tap("peekLeft");
      check("a tapped peek stays until the other", peeks && !await leans());
      await tap("peekLeft");
      await tap("crouch");
      await wait(300);
      check("a tapped crouch stays", (await state()).crouched);
      await tap("crouch");
      await wait(300);
      check("until the next tap", !(await state()).crouched);

      await tap("more");
      await wait(80);
      await shoot(game, "more");
      const view = (await state()).firstPerson;
      await tap("view");
      await wait(300);
      check("the camera, under More", (await state()).firstPerson !== view);
      await shoot(game, "third");
      await tap("more");
      await tap("view");
      await tap("more");
      await tap("inspect");
      check("More closes by itself", !(await state()).marks.includes("data-more"));
      await wait(400);

      await tap("pause");
      await wait(300);
      check("pause", (await state()).session.pauseMenuOpen);
      await shoot(game, "pause");
      const own = await page.evaluate(() => Boolean(document.querySelector(".gt-pp")));
      if (own) await tapPage("All settings");
      await tapPage("Audio");
      await wait(150);
      await shoot(game, "audio");
      if (own) await tapPage("Close");
      await tapPage("Report");
      await wait(200);
      const report = await page.evaluate(() => document.querySelector(".gt-report textarea").value);
      check("the report has numbers", /^minute 1.*a second/m.test(report));
      console.log(report.replace(/^/gm, "       "));
      await shoot(game, "report");
      await tapPage("Close");
      await tapPage("Resume");
      await wait(400);
      const back = await state();
      check("resume", back.playing && !back.session.pauseMenuOpen);
      await tap("more");
      await tap("guns");
      await wait(500);
      check("the rack", (await state()).session.gunPickerOpen);
      await shoot(game, "rack");
      await tapPage(RACK_DONE);
      await wait(400);
      const played = await state();
      check("and out of it", played.playing && !played.session.gunPickerOpen);
      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      check("the menu", true);
      check("the mouse was never asked for", (await state()).mouseAsked === 0, `${(await state()).mouseAsked}`);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async ledge(options, check, shoot) {
    const game = await start(options);
    const { page, glass, tap, tapPage, press, state, until, width, height } = game;
    try {
      await tapPage("Movement");
      await wait(300);
      await tapPage("Stations");
      await tapPage(".gt-play");
      await game.playing();
      await shoot(game, "start");
      const gold = () => page.waitForFunction(() => {
        const sign = document.querySelector(".center-stack > .boost-sign");
        return sign?.style.visibility === "visible" && sign.dataset.stage === "perfect";
      }, { polling: "raf", timeout: 5000 });
      const [sx, sy] = [width * 0.2, height * 0.68];
      let best = null;
      for (let tries = 0; tries < 5 && !best; tries += 1) {
        await page.evaluate(() => window.__moveDebug.teleport(-48.4, 0, 42));
        await wait(400);
        await glass.down(1, sx, sy);
        await glass.slide(1, sx, sy - 17 * PER_MM);
        // The stick held ahead: he climbs instead of kicking off.
        await page.waitForFunction(() => window.__moveDebug.state().z < 33.6, { polling: "raf", timeout: 6000 });
        await tap("jump", 60);
        const isOpen = await gold().then(() => true, () => false);
        if (!isOpen) { await glass.up(1); await tap("stick"); continue; }
        await press(2, "jump");
        const speeds = [];
        for (let i = 0; i < 12; i += 1) { speeds.push((await state()).speed); if (i === 3) await shoot(game, "thrown"); await wait(30); }
        await glass.up(2);
        await wait(900);
        const now = await state();
        await glass.up(1);
        if (Math.max(...speeds) > 9 && now.z < 25) best = { speed: Math.max(...speeds), z: now.z };
        await glass.tapAt(sx, sy);
      }
      check("the sign says when, and a tap on it is at least good", best !== null && best.speed > 11, best ? best.speed.toFixed(2) : "");
      check("thrown off the edge, over the gap", best !== null, best ? `${best.speed.toFixed(2)} m/s, to z ${best.z.toFixed(1)}` : "never");
      await wait(500);
      await tap("pause");
      await wait(300);
      await shoot(game, "pause");
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async end(options, check, shoot) {
    const game = await start(options);
    const { page, glass, tapPage, press, state, until } = game;
    const phase = () => game.inModule("/challenges/run-store.ts", ({ getRun }) => getRun().phase);
    const begin = () => game.inModule("/challenges/run-store.ts", ({ runKeys }) => runKeys.current.plate("range"));
    /** The nearest button of the glass, in points; below 0 they lie on each other. */
    const nearest = () => page.evaluate(() => {
      const end = document.querySelector(".run-end").getBoundingClientRect();
      const all = [...document.querySelectorAll(".touch-button:not(.in-zoom, .in-more), .touch-stick, .touch-plate")];
      return all.map((one) => {
        const box = one.getBoundingClientRect();
        const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
        const isRound = !one.matches(".touch-plate");
        const [halfW, halfH] = isRound ? [0, 0] : [box.width / 2, box.height / 2];
        const away = Math.hypot(Math.max(end.left - x - halfW, 0, x - halfW - end.right), Math.max(end.top - y - halfH, 0, y - halfH - end.bottom)) -
          (isRound ? box.width / 2 : 0);
        return { name: one.dataset.place ?? "stick", away: Math.round(away) };
      }).sort((a, b) => a.away - b.away)[0];
    });
    try {
      await tapPage(".gt-play");
      await game.playing();
      await begin();
      await until(() => document.querySelector(".run-count .run-end"), null, 5000);
      await wait(200);
      await shoot(game, "end-count");
      const near = [await nearest()];
      await tapPage("End run");
      check("End run ends the count", await phase() === "idle", await phase());
      await begin();
      await until(() => document.querySelector(".run-bar .run-end"), null, 12_000);
      await wait(300);
      await shoot(game, "end-run");
      near.push(await nearest());
      check("no button of the glass is near it", near.every(({ away }) => away >= 8), JSON.stringify(near));
      // A thumb that comes down on it by accident and looks round.
      const [x, y] = await page.evaluate(() => {
        const box = document.querySelector(".run-end").getBoundingClientRect();
        return [box.x + box.width / 2, box.y + box.height / 2];
      });
      await glass.down(3, x, y);
      await glass.slide(3, x + 90, y + 50, 150);
      await glass.up(3);
      await wait(200);
      check("a swipe over it does not", await phase() === "running", await phase());
      const [stickX, stickY] = await game.spot("stick");
      await glass.down(1, stickX, stickY);
      await glass.move(1, stickX + 30, stickY);
      await wait(200);
      await tapPage("End run");
      await wait(150);
      const now = await state();
      check("End run ends the run, with a thumb on the stick", await phase() === "idle", await phase());
      check("he plays on and walks on", now.playing && !now.session.pauseMenuOpen && now.speed > 1, `${now.speed}`);
      await glass.up(1);
      const before = (await state()).ammo[0];
      await press(2, "fire");
      await wait(250);
      await glass.up(2);
      check("and the gun fires", (await state()).ammo[0] < before);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async run(options, check, shoot) {
    const game = await start(options);
    const { page, tapPage, state, until, tap } = game;
    const phase = () => game.inModule("/challenges/run-store.ts", ({ getRun }) => getRun().phase);
    const toCard = async () => {
      await until(() => document.querySelector(".run-bar"), null, 12_000);
      // 45 seconds of the range in one step would be another range: it is played out.
      await until(() => document.querySelector(".run-result, .run-stopped"), null, 60_000);
      await wait(700);
    };
    const canPlay = async (name) => {
      await wait(500);
      const now = await state();
      check(name, now.playing && now.device === "touch" && !now.session.gunPickerOpen);
    };
    try {
      await tapPage("Challenges");
      await wait(400);
      await shoot(game, "challenges");
      await tapPage(".gt-play");
      await game.playing();
      await shoot(game, "count");
      await until(() => document.querySelector(".run-bar"), null, 12_000);
      await wait(1500);
      await tap("fire", 200);
      await shoot(game, "run");
      await toCard();
      await shoot(game, "card");
      check("the card", await phase() === "result" || await phase() === "stopped", await phase());
      await tapPage("Again");
      await canPlay("Again");
      check("a new count or run", ["countdown", "running"].includes(await phase()), await phase());
      const stop = async () => {
        await tap("pause");
        await wait(300);
        await tapPage("End run");
        await until(() => document.querySelector(".run-stopped, .run-result"), null, 5000).catch(() => undefined);
        await wait(300);
      };
      await toCard();
      await tapPage("Other gun");
      await wait(500);
      check("Other gun opens the rack", (await state()).session.gunPickerOpen);
      await tapPage(RACK_DONE);
      await wait(400);
      if (await phase() === "result" || await phase() === "stopped") await tapPage("Free practice");
      else await stop();
      await canPlay("Free practice");
      check("no challenge is up", await phase() === "idle", await phase());
      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      await wait(400);
      await tapPage("Challenges");
      await wait(300);
      await tapPage(".gt-play");
      await game.playing();
      await toCard();
      await tapPage("Main menu");
      await until(() => document.querySelector(".gt-play"), null, 5000);
      check("Main menu", (await state()).session.inMenu !== false && await phase() === "idle", await phase());
      check("the mouse was never asked for", (await state()).mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async moves(options, check, shoot) {
    const game = await start(options);
    const { page, glass, tap, tapPage, state, until, width, height } = game;
    const playing = () => game.playing({ empty: true, button: "jump" });
    const run = () => game.inModule("/scene/moves/moves-play.ts", ({ movesPlay, getMovesHud }) => ({
      map: movesPlay.run?.map.id, phase: movesPlay.run?.phase, gate: movesPlay.run?.gate, timeS: movesPlay.timeS, card: getMovesHud().card,
    }));
    const seen = (selector) => page.evaluate((what) => [...document.querySelectorAll(what)].filter((one) => one.checkVisibility({ visibilityProperty: true }) && one.getClientRects().length > 0).map((one) => one.dataset.place ?? one.innerText.trim()), selector);
    /** From checkpoint to checkpoint without the way between them: this is about the glass, not about the map. */
    const goTo = async (from, to) => {
      for (let gate = from; gate <= to; gate += 1) {
        await game.inModule("/scene/moves/moves-play.ts", ({ movesPlay }, at) => {
          const { back } = movesPlay.run.map.gates[at];
          window.__moveDebug.teleport(back.x, back.y, back.z, back.yaw);
        }, gate);
        await wait(300);
      }
    };
    try {
      await tapPage("Movement");
      await wait(900);
      await shoot(game, "page");
      await tapPage(".gt-mv .gt-play");
      await playing();
      await shoot(game, "start");
      const places = await seen(".touch-hud [data-place]");
      check("no button of a gun on the glass", !places.some((place) => ["fire", "fireLeft", "aim", "melee", "longGun", "sidearm", "guns", "inspect"].includes(place)), places.join(" "));
      check("the clock waits", (await run()).phase === "ready");

      const [sx, sy] = [width * (options.touch?.mirror ? 0.8 : 0.2), height * 0.68];
      await glass.down(1, sx, sy);
      await glass.slide(1, sx, sy - 17 * PER_MM);
      await until(() => window.__moveDebug.state().z < 0.5);
      await wait(200);
      check("the clock runs once he has left the start", (await run()).phase === "running");
      await glass.up(1);
      await tap("stick");
      await goTo(1, 2);
      await shoot(game, "checkpoint");
      check("two checkpoints", (await run()).gate === 2, `${(await run()).gate}`);
      await page.evaluate(() => window.__moveDebug.teleport(4, 4, -58, 0));
      await wait(200);
      const before = await state();
      await tap("reload");
      await wait(250);
      const back = await state();
      check("Checkpoint puts him back, and the clock runs on", Math.abs(back.x + 1) < 0.3 && Math.abs(back.z + 60) < 0.3 && (await run()).phase === "running", `${before.x.toFixed(1)} to ${back.x.toFixed(1)}, ${back.z.toFixed(1)}`);
      await tap("reset");
      await wait(250);
      check("Restart puts him at the start with the clock at 0", (await run()).phase === "ready" && Math.abs((await state()).z - 6) < 0.3);

      await tap("pause");
      await wait(400);
      await shoot(game, "pause");
      const words = await seen("button");
      check("the pause offers a new run and no end of one", words.some((text) => /^Restart run/i.test(text)) && !words.some((text) => /^End run/i.test(text)), words.join(" | "));
      await tapPage("Restart run");
      await wait(500);
      check("and goes on with it", (await state()).playing && (await run()).phase === "ready");

      await page.evaluate(() => window.__moveDebug.teleport(0, 0, 0, 0));
      await wait(200);
      await goTo(1, 5);
      await until(() => document.querySelector(".mv-card"));
      await wait(500);
      await shoot(game, "card");
      check("the card", (await run()).card);
      await tapPage("Again");
      await wait(400);
      check("Again", (await state()).playing && (await run()).phase === "ready" && !(await run()).card);
      await page.evaluate(() => window.__moveDebug.teleport(0, 0, 0, 0));
      await wait(200);
      await goTo(1, 5);
      await until(() => document.querySelector(".mv-card"));
      await wait(500);
      await tapPage("Next map");
      await until(() => document.querySelector(".app-shell.phase-playing") && !document.querySelector(".mv-card"));
      await playing();
      await shoot(game, "next");
      check("the next map", (await run()).map === "standpipe", (await run()).map);
      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-mv"));
      await wait(600);
      await tapPage("Inlet");
      await wait(400);
      await shoot(game, "page-after");
      await tapPage("Back");
      await wait(400);
      check("Back leads to Play", await page.evaluate(() => document.querySelector(".gt-playpage") !== null));
      await tapPage("Movement");
      await wait(400);
      await page.goBack();
      await wait(600);
      check("and so does the phone's own way back", await page.evaluate(() => document.querySelector(".gt-playpage") !== null));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async held(options, check) {
    const game = await start(options);
    const { page, glass, press, tap, tapPage, state, until, setGlass } = game;
    try {
      await tapPage(".gt-play");
      await game.playing();
      const show = (how) => page.evaluate((visibility) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
        document.dispatchEvent(new Event("visibilitychange"));
      }, how);
      /** `cover` happens with the trigger held; `lifted`: the finger is gone by then. */
      const quiet = async (name, cover, back, { lifted = false } = {}) => {
        await press(2, "fire");
        // The Arc's burst of four is over by then: one that has begun ends after a pause, with the mouse, too.
        await wait(350);
        const fired = (await state()).ammo[0];
        await cover();
        await wait(250);
        const covered = (await state()).ammo[0];
        await back();
        await wait(700);
        const after = await state();
        check(`${name}: play goes on and nothing fires`, after.playing && after.ammo[0] === covered && covered <= fired, `${covered} to ${after.ammo[0]}`);
        if (!lifted) await glass.up(2);
        await wait(80);
        await press(2, "fire");
        await wait(200);
        const again = (await state()).ammo[0];
        check(`${name}: a new touch fires`, again < covered, `${covered} to ${again}`);
        await glass.up(2);
        await tap("reload");
        await reloaded(page);
      };
      // The finger on the trigger still lies there: the browser makes no click of this one (phone/second-finger.ts).
      const resume = () => tapPage("Resume");
      await quiet("pause", () => tap("pause"), resume);
      await quiet("rack", async () => { await tap("more"); await tap("guns"); await wait(300); }, () => tapPage(RACK_DONE));
      await quiet("touchcancel", () => glass.cancel(), async () => undefined, { lifted: true });
      await quiet("hidden page", () => show("hidden"), async () => { await show("visible"); await wait(200); await resume(); });
      await quiet("upright", async () => {
        await setGlass({ width: game.height, height: game.width });
        await wait(300);
        check("turned upright it pauses", (await state()).session.pauseMenuOpen);
      }, async () => { await setGlass(); await wait(400); await resume(); });

      // An end that never comes: the page is not told, and the next event has the truth.
      await page.evaluate(() => {
        window.__deaf = false;
        for (const type of ["touchend", "touchcancel"]) window.addEventListener(type, (event) => { if (window.__deaf) event.stopImmediatePropagation(); }, { capture: true });
      });
      await press(2, "fire");
      await wait(150);
      await page.evaluate(() => { window.__deaf = true; });
      await glass.up(2);
      await page.evaluate(() => { window.__deaf = false; });
      await wait(150);
      const lost = (await state()).ammo[0];
      await glass.down(4, game.width * 0.6, game.height * 0.4);
      await wait(60);
      const seen = (await state()).ammo[0];
      await wait(500);
      const still = (await state()).ammo[0];
      check("an end that never came ends with the next touch", still === seen, `${lost}, ${seen}, ${still}`);
      await glass.up(4);
      await tap("reload");
      await reloaded(page);

      // Go and the card.
      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      await wait(500);
      await tapPage("Challenges");
      await wait(300);
      await tapPage(".gt-play");
      await until(() => document.querySelector(".run-count"), null, 12_000);
      await wait(300);
      await press(2, "fire");
      await until(() => document.querySelector(".run-bar"), null, 12_000);
      const go = (await state()).ammo[0];
      await wait(900);
      check("a trigger held at Go fires nothing", (await state()).ammo[0] === go, `${go}`);
      await glass.up(2);
      await wait(60);
      await press(2, "fire");
      await wait(250);
      check("a new touch does", (await state()).ammo[0] < go);
      await glass.up(2);
      await wait(40_000);
      await press(2, "fire");
      await until(() => document.querySelector(".run-result, .run-stopped"), null, 20_000);
      const card = (await state()).ammo[0];
      await wait(700);
      check("nothing fires behind the card", (await state()).ammo[0] === card, `${card}`);
      await glass.up(2);
      await tapPage("Free practice");
      await wait(700);
      check("nor after it", (await state()).ammo[0] >= card);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async layouts(options, check, shoot) {
    for (const layout of ["two", "three", "four"]) {
      const game = await start({ ...options, touch: { ...options.touch, layout } });
      const { page, glass, tap, tapPage, spot, edges, width, height } = game;
      /** What stands on the glass, and which two of it lie on each other. */
      const look = () => page.evaluate(({ left, top, right, bottom }) => {
        const all = [...document.querySelectorAll(".touch-button, .touch-plate, .touch-stick, .touch-runner")]
          .filter((one) => one.checkVisibility({ visibilityProperty: true, opacityProperty: true }))
          .map((one) => ({ name: one.dataset.place ?? one.className, box: one.getBoundingClientRect() }));
        const wrong = [];
        const isRound = (name) => name !== "longGun" && name !== "shortGun";
        /** Points of glass between two pictures; below 0 they lie on each other. Buttons are circles, the plates are not. */
        const apart = (one, other) => {
          const [a, b] = [one.box, other.box];
          const [x, y] = [Math.abs(a.x + a.width / 2 - b.x - b.width / 2), Math.abs(a.y + a.height / 2 - b.y - b.height / 2)];
          if (isRound(one.name) && isRound(other.name)) return Math.hypot(x, y) - (a.width + b.width) / 2;
          if (!isRound(one.name) && !isRound(other.name)) return Math.max(x - (a.width + b.width) / 2, y - (a.height + b.height) / 2);
          const [circle, plate] = isRound(one.name) ? [a, b] : [b, a];
          return Math.hypot(Math.max(0, x - plate.width / 2), Math.max(0, y - plate.height / 2)) - circle.width / 2;
        };
        all.forEach(({ name, box: a }, at) => {
          if (a.left < left - 0.5 || a.top < top - 0.5 || a.right > innerWidth - right + 0.5 || a.bottom > innerHeight - bottom + 0.5) wrong.push(`${name} at the edge`);
          for (const { name: other, box: b } of all.slice(at + 1)) {
            // The ring goes where the thumb lands.
            if (name === "touch-stick" && document.querySelector(".touch-hud").hasAttribute("data-stick")) continue;
            if (apart({ name, box: a }, { name: other, box: b }) < -0.5) wrong.push(`${name} on ${other}`);
          }
        });
        return { names: all.map(({ name }) => name), wrong };
      }, edges);
      const verdict = async (what, needs, shot) => {
        const { names, wrong } = await look();
        await shoot(game, `${layout}-${shot}`);
        const missing = needs.filter((name) => !names.includes(name));
        check(`${layout}: ${what}`, wrong.length === 0 && missing.length === 0, [...wrong, ...missing.map((name) => `no ${name}`)].join(", "));
      };
      try {
        await tapPage(".gt-play");
        await game.playing();
        await verdict("the buttons", ["stick", "fire", "aim", "lookAround", "pause", "longGun", "shortGun"].map((name) => (name === "stick" ? "touch-stick" : name)), "play");
        await tap("aim");
        await wait(500);
        await verdict("with the sight up", ["aim"], "aim");
        await tap("more");
        await wait(100);
        await verdict("the sheet under More", ["guns", "view", "inspect"], "more");
        await tap("more");
        await tap("aim");
        await wait(300);
        await page.evaluate(() => window.__moveDebug.teleport(3, 0, 4));
        // From the middle of the ring at rest, and from places where a thumb lands higher and lower.
        const [x, y] = await spot("stick");
        // Always toward the middle of the glass.
        const inward = options.touch.mirror ? -1 : 1;
        for (const [name, dx, dy] of [["rest", 0, 0], ["high", 24 * inward, -34], ["low", 40 * inward, 20]]) {
          await glass.down(1, x + dx, Math.min(height - 24, y + dy));
          await glass.slide(1, x + dx, Math.max(8, y + dy - 16.5 * PER_MM), 150);
          await wait(250);
          await verdict(`the sign for the sprint, thumb ${name}`, ["touch-runner"], `sprint-${name}`);
          await glass.up(1);
          await wait(200);
          await verdict(`and while it runs on, ${name}`, ["touch-runner"], `locked-${name}`);
          await glass.tapAt(x, y);
          await page.evaluate(() => window.__moveDebug.teleport(3, 0, 4));
          await wait(200);
        }
        check(`${layout}: no errors`, game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
      } finally {
        await game.close();
      }
    }
  },

  async round(options, check, shoot) {
    const game = await start(options);
    const { page, glass, state } = game;
    try {
      await game.tapPage(".gt-play");
      await game.playing();
      await shoot(game, "play");
      const box = await page.evaluate(() => {
        const { x, y, width, height } = document.querySelector(".touch-hud [data-place=fire]").getBoundingClientRect();
        return { x: x + width / 2, y: y + height / 2, half: width / 2, isRound: Math.abs(width - height) < 0.5 };
      });
      check("fire is as wide as high", box.isRound);
      const fired = async (dx, dy) => {
        const ammo = String((await state()).ammo);
        await glass.tapAt(box.x + dx * box.half, box.y + dy * box.half, 60);
        await wait(250);
        return String((await state()).ammo) !== ammo;
      };
      check("at its rim it fires", await fired(-0.9, 0) && await fired(0, -0.9));
      check("in the corner of its box it does not", !await fired(-0.88, -0.88));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async plates(options, check, shoot) {
    const game = await start(options);
    const { glass, press, tap, state } = game;
    const settled = async () => {
      await wait(900);
      return (await state()).gun;
    };
    try {
      await game.tapPage(".gt-play");
      await game.playing();
      const first = (await state()).gun;
      await tap("longGun");
      check("a tap on the gun in the hands puts it away", await settled() === null, first);
      await shoot(game, "empty");
      await tap("longGun");
      check("the next one takes it again", await settled() === first);
      await tap("shortGun");
      const second = await settled();
      check("a tap on the other one takes that", second !== null && second !== first, second);
      await tap("longGun");
      check("and back", await settled() === first);
      await press(1, "fire");
      await wait(150);
      await tap("longGun");
      await glass.up(1);
      check("not while he fires", await settled() === first);
      await tap("longGun");
      await wait(60);
      await tap("longGun");
      check("two quick taps: away and back", await settled() === first);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async melee(options, check, shoot) {
    for (const layout of options.touch.layout ? [options.touch.layout] : ["two", "three", "four"]) {
      const game = await start({ ...options, touch: { ...options.touch, layout }, loadout: { primary: "forge", sidearm: "wren", melee: "fantail" } });
      const { page, glass, spot, press, tap, tapPage, state, until, width, height } = game;
      const say = (what, isGood, note) => check(`${layout}: ${what}`, isGood, note);
      /** True once it is so, false when it never is: the check then says it. */
      const comes = (condition, arg, ms = 6000) => until(condition, arg, ms).then(() => true, () => false);
      const hasGun = (id) => comes((gun) => {
        const { weapon } = window.__behaviour.sample().values.player;
        return !weapon.switch.active && (gun === null ? !weapon.weaponRaised : weapon.weaponRaised && weapon.id === gun);
      }, id);
      const holdsKnife = () => comes(() => window.__behaviour.sample().values.player.knife?.doing === "held");
      const sightIs = (raise, ms) => comes((share) => window.__behaviour.sample().values.player.aim.adsBlend === share, raise, ms);
      const isLoaded = (rounds) => comes((full) => {
        const { ammo, reload } = window.__behaviour.sample().values.player.weapon;
        return !reload.active && ammo[0] === full;
      }, rounds, 12_000);
      /** So near before a dummy that a hand reaches it. */
      const standBefore = async (id) => {
        await page.evaluate((name) => {
          const { head } = window.__behaviour.sample().values.dummies[name];
          const [x, , z] = head.length === 12 ? head.slice(9) : head;
          window.__moveDebug.teleport(x, 0, z + 0.95);
        }, id);
        await wait(250);
      };
      try {
        await tapPage(".gt-play");
        await game.playing();
        await shoot(game, `${layout}-ready`);
        const { rules, count, strike, all, touch } = await watchStrikes(game);
        /** Nothing holds the plates or the next row of the knife any more. */
        const calm = () => wait(rules.flying.nextMs + rules.againMs);
        /** The button for as short as it goes, and the strike it makes. */
        const melee = async () => {
          const from = await count();
          await tap("melee", 60);
          return strike(from);
        };
        /** The button, and at once a plate, in the middle of the strike if the fingers are quick enough. */
        const meleeThen = async (plate) => {
          const [button, gun] = [await spot("melee"), await spot(plate)];
          const from = await count();
          await glass.down(2, ...button);
          // Both in one frame would be the gun alone.
          await page.waitForFunction((at) => window.__strikes.all.length > at, { polling: "raf", timeout: 1500 }, from).catch(() => undefined);
          await glass.up(2);
          await glass.tapAt(...gun, 60);
          const finger = await touch();
          const made = await strike(from);
          return { made, finger, isInIt: made !== null && finger.down > made.at && finger.down < made.at + rules.punch.wholeMs };
        };
        /** A tap that stayed one. A finger that lay longer does something else. */
        const quickTap = (place) => inTime(async () => {
          await tap(place, 60);
          const { down, up } = await touch();
          const isTap = up - down < rules.tapMs;
          if (!isTap) await wait(500);
          return { inTime: isTap };
        });

        await standBefore("t1");
        const { ammo, gun: first } = await state();
        const start = await count();
        await press(2, "melee");
        await comes((from) => window.__strikes.all.length > from, start);
        await shoot(game, `${layout}-punch`);
        const isDown = await page.evaluate(() => document.querySelector("[data-place=melee]").hasAttribute("data-down"));
        await wait(1300);
        const punch = await strike(start);
        say("beside a gun the left fist strikes as the finger comes down", punch?.armed && punch.hand === "left" && punch.kind === "punch" && isDown, `${punch?.hand} ${punch?.kind}`);
        say("it lands", punch?.target === "t1" && (punch.left === 100 - rules.punch.body || punch.left === 100 - rules.punch.head), `100 to ${punch?.left}`);
        say("held it stays one strike, and no shot goes off", await count() === start + 1 && String((await state()).ammo) === String(ammo));
        const [mx, my] = await spot("melee");
        const from = (await state()).view.yaw;
        await glass.slide(2, mx - 60, my, 150);
        await wait(150);
        const turned = ((await state()).view.yaw - from) * (180 / Math.PI);
        await glass.up(2);
        say("the same finger turns the view", turned > 8, `${turned.toFixed(1)} degrees`);

        // Out of a run: sprint, jump, strike.
        const [sx, sy] = [width * (options.touch.mirror ? 0.8 : 0.2), height * 0.66];
        const flies = await inTime(async () => {
          await page.evaluate(() => window.__moveDebug.teleport(3, 0, 6));
          await wait(300);
          const [jump, button, number] = [await spot("jump"), await spot("melee"), await count()];
          await glass.down(1, sx, sy);
          await glass.slide(1, sx, Math.max(6, sy - 17 * PER_MM));
          await wait(650);
          await glass.down(3, ...jump);
          await comes(() => window.__moveDebug.state().vy > 0 && window.__moveDebug.state().y > 0.2, null, 1500);
          await glass.down(2, ...button);
          await comes((at) => window.__strikes.all.length > at, number, 1500);
          await shoot(game, `${layout}-flying`);
          for (const id of [2, 3, 1]) await glass.up(id);
          await glass.tapAt(sx, sy);
          const made = await strike(number);
          return { made, inTime: made === null || (made.before.air && made.air) };
        });
        say("sprint, jump and the button: a flying punch", flies.made?.kind === "flying" && flies.made.armed, `${flies.made?.kind}${flies.note}`);
        await calm();

        // In a reload.
        const inReload = await inTime(async () => {
          await tap("fire", 60);
          await comes((full) => window.__behaviour.sample().values.player.weapon.ammo[0] < full, ammo[0]);
          await wait(400);
          await tap("reload");
          const loads = await comes(() => window.__behaviour.sample().values.player.weapon.reload.active);
          const made = await melee();
          // Struck once the magazine is in, only the bolt is left to do: that is another case.
          const isBefore = made?.before.reloading && made.before.rounds < ammo[0];
          await wait(700);
          return { made, full: await isLoaded(ammo[0]), inTime: !loads || made === null || isBefore };
        });
        say("in a reload it strikes, and the reload is made after it", inReload.made?.armed && inReload.made.before.reloading && inReload.full, `${(await state()).ammo[0]} rounds${inReload.note}`);

        // With the sight up.
        await quickTap("aim");
        const isUp = await sightIs(1);
        const aimed = await melee();
        say("with the sight up it strikes, too", isUp && aimed?.armed && aimed.before.sight === 1, isUp ? "" : "it did not come up");
        await wait(400);
        if ((await state()).aiming) await quickTap("aim");
        await sightIs(0);
        await calm();

        // The plates in the middle of a strike.
        const kept = await inTime(async () => {
          const { made, finger } = await meleeThen("longGun");
          await wait(1200);
          const { gun } = await state();
          const isEarly = made === null || (finger.up - finger.down < rules.tapMs && finger.up < made.at + rules.awayAfterMeleeMs);
          if (!isEarly && gun === null) {
            await tap("longGun");
            await hasGun(first);
          }
          await calm();
          return { made, gun, inTime: isEarly };
        });
        say("a tap on the gun in the hands does not put it away in the middle of a strike", kept.made !== null && kept.gun === first, `${kept.gun}${kept.note}`);
        const other = await inTime(async () => {
          const { made, isInIt } = await meleeThen("shortGun");
          const isThere = await hasGun("wren");
          await calm();
          if (!isInIt && isThere && made) {
            await tap("longGun");
            await hasGun(first);
            await calm();
            return { made, isThere, inTime: false };
          }
          return { made, isThere, inTime: true };
        });
        say("one on the other gun takes it", other.made !== null && other.isThere && (await state()).gun === "wren", `${(await state()).gun}${other.note}`);
        await quickTap("shortGun");
        say("and after it the gun goes away, and the knife is there", await hasGun(null) && await holdsKnife());

        // The knife.
        await standBefore("t2");
        await shoot(game, `${layout}-knife`);
        const cuts = await inTime(async () => {
          await calm();
          const number = await count();
          for (let i = 0; i < 3; i += 1) await melee();
          const row = await all(number);
          // One that comes too long after the last begins with the slash again: that is the rule.
          const isRow = row.every(({ at, slowest }, i) => i === 0 || at - row[i - 1].at + slowest < rules.knife.nextMs + rules.againMs);
          return { row, inTime: isRow };
        });
        const blows = cuts.row.map(({ blow, armed }) => (armed ? "fist" : blow)).join();
        say("with empty hands the knife: slash, back, stab", blows === "slash,back,stab", blows + cuts.note);
        const cut = cuts.row.find(({ target }) => target === "t2");
        say("it cuts", cut?.left < 100, `100 to ${cut?.left}`);
        await calm();
        const slash = await count();
        await press(2, "melee");
        await comes((at) => window.__strikes.all.length > at, slash);
        await shoot(game, `${layout}-slash`);
        await glass.up(2);
        await strike(slash);

        const stab = await inTime(async () => {
          await calm();
          await standBefore("t3");
          const [button, number] = [await spot("melee"), await count()];
          await tap("jump", 60);
          // Up there he strikes over the head: on the way down it meets the chest.
          const falls = await page.waitForFunction(() => window.__moveDebug.state().vy < 0 && window.__moveDebug.state().y < 0.9, { polling: "raf", timeout: 2000 }).then(() => true, () => false);
          if (!falls) return { made: null, inTime: false };
          await glass.down(2, ...button);
          await comes((at) => window.__strikes.all.length > at, number, 1500);
          await shoot(game, `${layout}-stab`);
          await glass.up(2);
          const made = await strike(number);
          // Begun just over the ground it is cut before it can land.
          return { made, inTime: made === null || (made.before.air && made.air && (made.kind !== "flying" || made.struck === "target")) };
        });
        say("a flying slash", stab.made?.kind === "flying" && stab.made.blow === "flying" && stab.made.target === "t3" && stab.made.left < 100, `${stab.made?.kind} ${stab.made?.blow}, 100 to ${stab.made?.left}${stab.note}`);
        await calm();

        // Fire does it, too, and goes on while it is held.
        const held = await count();
        await press(2, "fire");
        await comes((at) => window.__strikes.all.length >= at, held + 4, 10_000);
        const many = (await all(held)).slice(0, 4);
        const gaps = many.slice(1).map(({ at, slowest }, i) => ({ ms: at - many[i].at, off: 2 * slowest + 10 }));
        say("Fire held with empty hands goes on striking, each as soon as the hand is free", gaps.length === 3 && gaps.every(({ ms, off }) => Math.abs(ms - rules.knife.nextMs) < off), gaps.map(({ ms }) => Math.round(ms)).join(", "));
        await glass.up(2);
        await calm();

        // The sight's button, which shows a fist now.
        const heavies = await count();
        await press(2, "aim");
        await comes((at) => window.__strikes.all.length > at, heavies);
        await shoot(game, `${layout}-heavy`);
        await comes((at) => window.__strikes.all.length > at + 1, heavies);
        await glass.up(2);
        await wait(1200);
        const two = await all(heavies);
        say("Aim with empty hands is the heavy one, and goes on while it is held", two.length === 2 && two.every(({ weight, armed }) => weight === "heavy" && !armed), two.map(({ weight, blow }) => `${weight} ${blow}`).join(", "));
        await tap("aim", 60);
        await wait(1200);
        say("a tap on it leaves nothing on", !(await state()).aiming && await count() === heavies + 3);

        // A gun taken with the trigger still held, in the middle of it.
        await press(2, "fire");
        await wait(500);
        await tap("longGun");
        const isTaken = await hasGun(first);
        const last = await count();
        await wait(1400);
        say("a gun taken meanwhile comes, and the hand strikes no more", isTaken && await count() === last, `${(await state()).gun}, ${last - held} strikes`);
        await glass.up(2);
        await tap("reload");
        await wait(300);
        await isLoaded(ammo[0]);
        const taken = await inTime(async () => {
          await calm();
          await quickTap("longGun");
          await hasGun(null);
          await holdsKnife();
          const { made, isInIt } = await meleeThen("longGun");
          return { made, isThere: await hasGun(first), inTime: made === null || isInIt };
        });
        await tap("fire", 60);
        const fires = await comes((full) => window.__behaviour.sample().values.player.weapon.ammo[0] < full, ammo[0]);
        say("taken in the middle of a slash it comes, and fires", taken.made?.armed === false && taken.isThere && fires, `${(await state()).ammo[0]} of ${ammo[0]}${taken.note}`);
        await calm();

        // A finger that lay there through the pause.
        const [lies, resumes] = [await count(), () => comes(() => document.querySelector(".app-shell.playing.phase-playing") && document.querySelector(".touch-hud [data-place=melee]"))];
        await press(2, "melee");
        await strike(lies);
        const paused = await count();
        await tap("pause");
        await comes(() => window.__behaviour.sample().values.session.all.pauseMenuOpen);
        await wait(300);
        await tapPage("Resume");
        await resumes();
        await wait(700);
        const on = await state();
        const [px, py] = await spot("melee");
        await glass.slide(2, px - 50, py, 150);
        await wait(150);
        const after = await state();
        say("a finger still there after a pause strikes nobody and turns nothing", paused === lies + 1 && await count() === paused && after.playing && Math.abs(after.view.yaw - on.view.yaw) < 0.001);
        await glass.up(2);
        say("a new touch does", await melee() !== null && await count() === paused + 1);
        say("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
      } finally {
        await game.close();
      }
    }
  },

  async editor(options, check, shoot) {
    const game = await start(options);
    const { page, glass, tapPage, until } = game;
    const boxOf = (place) => page.evaluate((name) => {
      const { x, y, width, height } = document.querySelector(`[data-edit="${name}"]`).getBoundingClientRect();
      return { x: x + width / 2, y: y + height / 2, width, height };
    }, place);
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("greytrace.settings.v2")).settings.touch);
    /** Everything one taps on the panel is large enough, on the glass and not covered. */
    const look = async (what) => {
      await wait(250);
      const { panel, small, out } = await page.evaluate(() => {
        const { x, y, right, bottom, width, height } = document.querySelector(".gt-le-panel").getBoundingClientRect();
        const all = [...document.querySelectorAll(".gt-le-panel :is(button, input)")].filter((one) => !one.closest(".gt-le-adds"));
        const nameOf = (one) => one.innerText || one.ariaLabel || one.type;
        return {
          panel: `${Math.round(width)}x${Math.round(height)}`,
          small: all.filter((one) => { const box = one.getBoundingClientRect(); return box.height < 43.5 || box.width < 43.5; }).map(nameOf),
          out: x < -0.5 || y < -0.5 || right > innerWidth + 0.5 || bottom > innerHeight + 0.5 || [...document.querySelectorAll(".gt-le-panel :is(header, .gt-le-row)")].some((row) => row.lastElementChild.getBoundingClientRect().right > right - 6)
            || [...document.querySelectorAll(".gt-le-head > span")].some((name) => name.scrollWidth > name.clientWidth + 1),
        };
      });
      check(`${what}: all of the panel on the glass, nothing under 44 points`, small.length === 0 && !out, `${panel}${small.length ? `, small: ${small}` : ""}${out ? ", over the edge" : ""}`);
      await shoot(game, what);
    };
    const gone = () => until(() => !document.querySelector(".gt-le"));
    try {
      await tapPage(".gt-play");
      await game.playing();
      await game.tap("pause");
      await wait(400);
      await shoot(game, "0-pause");
      await tapPage("Edit buttons");
      await until(() => document.querySelector("[data-edit=fire]"));
      await wait(400);
      const drawn = await page.evaluate(() => [...document.querySelectorAll("[data-edit]")].map(({ dataset }) => dataset.edit));
      check("every button of the layout is there, and the guns", ["stick", "fire", "aim", "jump", "lookAround", "more", "pause", "plates"].every((place) => drawn.includes(place)), `${drawn.length}`);
      await look("1-all");

      // One finger moves it, in the same frame.
      const jump = await boxOf("jump");
      await page.evaluate(() => {
        window.__edit = { late: [], changes: 0 };
        const item = document.querySelector("[data-edit=jump]");
        document.querySelector(".gt-le-stage").addEventListener("pointermove", (event) => {
          const box = item.getBoundingClientRect();
          window.__edit.late.push([event.clientX - box.x, event.clientY - box.y]);
        });
        new MutationObserver((list) => { window.__edit.changes += list.filter(({ type }) => type === "childList").length; })
          .observe(document.querySelector(".gt-le"), { childList: true, subtree: true });
      });
      await glass.down(1, jump.x, jump.y);
      await wait(60);
      const changes = await page.evaluate(() => window.__edit.changes);
      // With four fingers it is at the top, beside the eye.
      const [toX, toY] = jump.y > options.height / 2 ? [jump.x - 130, jump.y - 90] : [jump.x - 230, jump.y + 60];
      await glass.slide(1, toX, toY, 500);
      const held = await boxOf("jump");
      check("a dragged button is under the finger", Math.hypot(held.x - toX, held.y - toY) < 9.5, `${Math.hypot(held.x - toX, held.y - toY).toFixed(1)} points`);
      const { off, drawnAnew } = await page.evaluate((before) => {
        const { late, changes: now } = window.__edit;
        const [x, y] = late.at(-1);
        // The listener here is called after the editor's: what it reads is what the next frame shows.
        return { off: Math.max(...late.slice(4).map(([a, b]) => Math.hypot(a - x, b - y))), drawnAnew: now - before };
      }, changes);
      check("in the same frame, and the page is not drawn anew", off < 12 && drawnAnew === 0, `at most ${off.toFixed(1)} points apart, ${drawnAnew} changes`);
      await shoot(game, "2-drag");
      await glass.up(1);
      await wait(120);
      const put = await boxOf("jump");
      check("it stays where he lets go", Math.hypot(put.x - held.x, put.y - held.y) < 0.6, `${Math.hypot(put.x - held.x, put.y - held.y).toFixed(2)} points`);
      await look("3-one");

      // Two fingers beside it, where neither the panel nor a button is.
      const [px, py] = await page.evaluate(() => {
        const isFree = (x, y) => document.elementFromPoint(x, y)?.classList.contains("gt-le-stage");
        for (let y = innerHeight - 30; y > 20; y -= 10) {
          for (let x = 60; x < innerWidth - 180; x += 10) if ([0, 30, 60, 90].every((more) => isFree(x + more, y))) return [x, y];
        }
        return [innerWidth / 2, 10];
      });
      await glass.down(1, px, py);
      await glass.down(2, px + 60, py);
      await glass.slide(2, px + 90, py, 200);
      await glass.up(2);
      await glass.up(1);
      await wait(120);
      const wide = await boxOf("jump");
      check("two fingers make it larger", Math.abs(wide.width / put.width - 1.5) < 0.12, `${(wide.width / put.width).toFixed(2)} times`);

      const slider = async (label, share) => {
        const box = await page.evaluate((name) => {
          const { x, y, width, height } = document.querySelector(`.gt-le-line[aria-label="${name}"] input`).getBoundingClientRect();
          return { x, y: y + height / 2, width };
        }, label);
        await glass.tapAt(box.x + box.width * share, box.y);
        await wait(150);
      };
      await slider("Visible", 0.2);
      const seen = await page.evaluate(() => Number(getComputedStyle(document.querySelector("[data-edit=jump] .touch-button")).opacity));
      check("a slider fades it", seen < 0.5, `${seen}`);
      await wait(400);
      const own = await saved();
      check("it is a copy of his own, saved", own.layout === "own1" && own.own.own1.jump.size > 10 && own.ownAbout.own1.from === (options.touch.layout ?? "two"), `${own.layout}, ${JSON.stringify(own.own?.own1?.jump)}`);

      // A pair on each other.
      const [jumpNow, fire] = [await boxOf("jump"), await boxOf("fire")];
      await glass.down(1, jumpNow.x, jumpNow.y);
      await glass.slide(1, fire.x + 6, fire.y - 5, 250);
      await glass.up(1);
      await wait(200);
      check("it says when two lie on each other", await page.evaluate(() => /lie on each other/.test(document.querySelector(".gt-le-panel").innerText)));
      await look("4-covered");
      const high = () => page.evaluate(() => document.querySelector(".gt-le-panel").offsetHeight);
      const before = await high();
      await tapPage(".gt-le-head");
      const folded = await high();
      await shoot(game, "4-folded");
      await tapPage(".gt-le-head");
      check("a tap on its head folds the panel, and the next one opens it", folded < 66 && await high() === before, `${folded} and ${before} points`);
      const [hx, hy] = await page.evaluate(() => { const { x, y } = document.querySelector(".gt-le-head").getBoundingClientRect(); return [x + 20, y + 20]; });
      await glass.down(1, hx, hy);
      await glass.slide(1, hx + 40, hy + 15, 150);
      await glass.up(1);
      await wait(200);
      const moved = await page.evaluate(() => document.querySelector(".gt-le-head").getBoundingClientRect().x + 20) - hx;
      check("a drag on it moves the panel and does not fold it", Math.abs(moved - 40) < 1 && await high() === before, `${moved.toFixed(0)} points`);
      await tapPage("Undo");
      check("undo brings it back", Math.hypot((await boxOf("jump")).x - jumpNow.x, (await boxOf("jump")).y - jumpNow.y) < 1);

      // The eye button, moved like any other.
      const eye = await boxOf("lookAround");
      await glass.down(1, eye.x, eye.y);
      await glass.slide(1, eye.x - 60, eye.y + 8, 250);
      await glass.up(1);
      await wait(400);
      const eyeNow = await boxOf("lookAround");
      check("the eye button moves, too, and is saved", Math.hypot(eyeNow.x - eye.x + 60, eyeNow.y - eye.y - 8) < 9.5 && (await saved()).own.own1.lookAround.press === "hold", `${(eyeNow.x - eye.x).toFixed(0)}, ${(eyeNow.y - eye.y).toFixed(0)}`);
      await look("4-eye");

      const crouch = await boxOf("crouch");
      await glass.tapAt(crouch.x, crouch.y);
      await look("4-crouch");
      await tapPage("Mixed");
      await tapPage("Undo");
      await tapPage(".gt-le-chip.is-back");
      await tapPage("Add");
      await look("5-add");
      await tapPage("Empty hands");
      await wait(200);
      check("an added one is there and picked", await page.evaluate(() => document.querySelector("[data-edit=unarm]")?.classList.contains("is-on") ?? false));
      await look("6-added");
      await tapPage("Remove");
      check("and gone again", await page.evaluate(() => !document.querySelector("[data-edit=unarm]")));
      await tapPage("Undo");
      await tapPage(".gt-le-chip.is-back").catch(() => {});
      await tapPage("Layouts");
      await look("7-layouts");
      await tapPage(".gt-le-name");
      await page.keyboard.type("Claw");
      await page.keyboard.press("Enter");
      await wait(500);
      check("it has a name", (await saved()).ownAbout.own1.name === "Claw");
      await tapPage(".gt-le-chip.is-back");

      // Playing with it.
      await tapPage("Try it");
      await gone();
      await game.playing();
      const inPlay = await page.evaluate(() => {
        const { x, y, width, height } = document.querySelector(".touch-hud [data-place=jump]").getBoundingClientRect();
        return [x + width / 2, y + height / 2, Boolean(document.querySelector(".touch-hud [data-place=unarm]"))];
      });
      check("play has it at once, in the same places", Math.hypot(inPlay[0] - jumpNow.x, inPlay[1] - jumpNow.y) < 1 && inPlay[2]);
      await shoot(game, "8-try");
      await game.tap("jump");
      check("and it works", await until(() => !window.__moveDebug.state().grounded, null, 1500).then(() => true, () => false));
      const [ex, ey] = await game.spot("lookAround");
      await glass.down(1, ex, ey);
      await glass.slide(1, ex - 60, ey, 200);
      const { lookYaw } = await game.state();
      await glass.up(1);
      check("the eye looks round where he has put it", Math.hypot(ex - eyeNow.x, ey - eyeNow.y) < 1 && lookYaw > 0.5, `${((lookYaw * 180) / Math.PI).toFixed(0)} degrees`);
      await tapPage("Back to editing");
      await until(() => document.querySelector("[data-edit=fire]"));
      await wait(300);
      await tapPage("Undo");
      await wait(400);
      check("the steps back are still there", (await saved()).ownAbout.own1.name === "");
      await tapPage("Reset");
      await wait(200);
      const reset = await boxOf("jump");
      check("reset: as it was at first", Math.hypot(reset.x - jump.x, reset.y - jump.y) < 0.6 && Math.abs(reset.width - jump.width) < 0.6);
      await tapPage("Undo");
      await tapPage("Done");
      await gone();
      check("Done leads back to the pause", await page.evaluate(() => Boolean(document.querySelector(".gt-pp"))));
      await tapPage("Resume");
      await wait(500);
      check("play goes on", (await game.state()).playing);

      // From the menu, after loading again.
      await page.reload();
      await until(() => document.querySelector(".gt-play") && !document.querySelector(".loading-screen"), null, 90_000);
      await wait(800);
      await tapPage(".gt-settings-open, .gt-gear, [aria-label=Settings]").catch(() => tapPage("Settings"));
      await wait(500);
      await tapPage("Touch");
      await wait(300);
      await shoot(game, "9-settings");
      await tapPage("Edit buttons");
      await until(() => document.querySelector("[data-edit=fire]"));
      await wait(500);
      const again = await boxOf("jump");
      const eyeAgain = await boxOf("lookAround");
      check("it is there after loading again", Math.hypot(again.x - jumpNow.x, again.y - jumpNow.y) < 1 && Math.hypot(eyeAgain.x - eyeNow.x, eyeAgain.y - eyeNow.y) < 1);
      await shoot(game, "10-menu");
      await tapPage("Try it");
      await game.playing();
      await tapPage("Back to editing");
      await until(() => document.querySelector("[data-edit=fire]"));
      check("Try it plays from the menu, too, and comes back", true);
      await tapPage("Done");
      await gone();
      check("no mouse was asked for", (await game.state()).mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async bar(options, check, shoot) {
    // An iPhone has no whole glass: he plays under Safari's bar.
    const isIphone = options.as === "iphone";
    const low = isIphone ? LOW_IPHONE : HIS_BROWSER;
    const whole = isIphone ? LOW_IPHONE : HIS_GLASS;
    const game = await start({ ...options, ...low });
    const { page, tapPage, tap, state, setGlass, until } = game;
    try {
      await wait(500);
      await shoot(game, "menu");
      const play = await page.evaluate(() => document.querySelector(".gt-play").getBoundingClientRect().toJSON());
      check("Play stands whole on the low glass", play.bottom <= low.height - low.insets.bottom + 0.5 && play.height >= 44, `${play.top.toFixed(0)} to ${play.bottom.toFixed(0)}`);
      await tapPage("Challenges");
      await wait(500);
      await shoot(game, "challenges");
      const go = await page.evaluate(() => document.querySelector(".gt-play").getBoundingClientRect().toJSON());
      check("and so does the start of a challenge", go.bottom <= low.height - low.insets.bottom + 0.5 && go.height >= 44, `${go.top.toFixed(0)} to ${go.bottom.toFixed(0)}`);
      await tapPage("Play");
      await wait(300);
      await tapPage(".gt-play");
      if (!isIphone) {
        await until(() => document.fullscreenElement, null, 5000);
        check("Play asks for the whole glass", true);
      }
      await wait(120);
      await setGlass(whole);
      await game.playing();
      await wait(600);
      await shoot(game, "play");
      const canvas = await page.evaluate(() => { const { width, height } = document.querySelector(".game-canvas canvas"); return [width, height]; });
      check("the picture has the new shape", Math.abs(canvas[0] / canvas[1] - whole.width / whole.height) < 0.02, canvas.join(" x "));
      await tap("pause");
      await wait(300);
      if (!isIphone) await page.evaluate(() => document.exitFullscreen());
      await setGlass(low);
      await wait(600);
      await shoot(game, "pause");
      await tapPage("Resume");
      if (!isIphone) await until(() => document.fullscreenElement, null, 5000);
      await setGlass(whole);
      await wait(600);
      check(isIphone ? "Resume" : "Resume does it again", (await state()).playing);
      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async flip(options, check, shoot) {
    const game = await start({ ...options, ...HIS_GLASS });
    const { page, tapPage, glass, setGlass } = game;
    const { width } = HIS_GLASS;
    const edge = 54;
    const buttons = () => page.evaluate(() => {
      const all = [...document.querySelectorAll(".touch-button:not(.in-zoom), .touch-stick, .touch-plate")].map((one) => one.getBoundingClientRect());
      return { from: Math.min(...all.map(({ left }) => left)), to: Math.max(...all.map(({ right }) => right)), count: all.length };
    });
    try {
      await wait(500);
      await glass.down(1, 420, 200);
      await glass.down(2, 480, 200);
      for (let i = 1; i <= 12; i += 1) {
        await glass.move(1, 420 - i * 12, 200);
        await glass.move(2, 480 + i * 12, 200);
        await wait(12);
      }
      await glass.up(1);
      await glass.up(2);
      await wait(400);
      const zoomed = await page.evaluate(() => visualViewport.scale);
      check("a pinch does not zoom the menu", zoomed === 1, String(zoomed));
      await tapPage(".gt-play");
      await game.playing();
      await wait(800);
      const before = await buttons();
      check("the buttons stand beside the camera", before.count > 8 && before.from >= edge - 0.5 && before.to <= width, `${before.from.toFixed(0)} to ${before.to.toFixed(0)}`);
      await setGlass({ ...HIS_GLASS, angle: 270 });
      await wait(700);
      const after = await buttons();
      check("and also when it is on the other side", after.to <= width - edge + 0.5 && after.from < before.from - 20, `${after.from.toFixed(0)} to ${after.to.toFixed(0)}`);
      await shoot(game, "turned");
      await setGlass(HIS_GLASS);
      await wait(700);
      const back = await buttons();
      check("and back", Math.abs(back.from - before.from) < 1 && Math.abs(back.to - before.to) < 1, `${back.from.toFixed(0)} to ${back.to.toFixed(0)}`);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async first(options, check, shoot) {
    const game = await start({ ...options, sensor: true, touch: { ...options.touch, asked: false } });
    const { page, tapPage, until, state } = game;
    const saved = () => page.evaluate(() => JSON.parse(localStorage.getItem("greytrace.settings.v2")).settings.touch);
    const isWhole = () => page.evaluate(() => [...document.querySelectorAll(".gt-first button")].every((button) => {
      const { left, top, right, bottom, height } = button.getBoundingClientRect();
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && height >= 43.5 && button.scrollWidth <= button.clientWidth + 1;
    }));
    try {
      await tapPage(".gt-play");
      await until(() => document.querySelector(".gt-first"));
      await wait(300);
      await shoot(game, "page");
      check("the page comes before the first play, all of it on the glass", await isWhole());
      check("each picture of a phone stays in its card", await page.evaluate(() => [...document.querySelectorAll(".gt-first-glass")].every((glass) => {
        const [inner, outer] = [glass.getBoundingClientRect(), glass.parentElement.getBoundingClientRect()];
        return inner.right < outer.right && inner.bottom < outer.bottom && inner.width > 40;
      })));
      check("nobody was asked for the sensor", await page.evaluate(() => window.__phone.asked) === 0);
      await page.evaluate(() => { window.__phone.answer = "denied"; });
      await tapPage("Always");
      await wait(300);
      await shoot(game, "refused");
      const no = await saved();
      check("a phone that says no: back to Off, with a sentence", no.tilt === "off" && await page.evaluate(() => document.querySelector(".gt-first [role=alert]")?.innerText.startsWith("Your browser said no")));
      await page.evaluate(() => { window.__phone.answer = "granted"; });
      await tapPage("While aiming");
      await tapPage("Three fingers");
      await wait(300);
      await shoot(game, "picked");
      const yes = await saved();
      check("his choice is saved", yes.tilt === "aiming" && yes.layout === "three" && !yes.asked, JSON.stringify([yes.tilt, yes.layout]));
      check("asked in the tap itself", await page.evaluate(() => window.__phone.asked === 2 && window.__phone.askedInTap));
      await tapPage(".gt-first .gt-play");
      await game.playing();
      await shoot(game, "play");
      check("then he plays", (await state()).playing && (await saved()).asked);
      await game.tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      await wait(400);
      await tapPage(".gt-play");
      await game.playing();
      check("asked once", !await page.evaluate(() => document.querySelector(".gt-first")));

      // A page loaded anew has to ask the phone again; and a challenge has the page before it, too.
      await page.evaluate(() => {
        const all = JSON.parse(localStorage.getItem("greytrace.settings.v2"));
        all.settings.touch.asked = false;
        all.settings.touch.layout = "two";
        localStorage.setItem("greytrace.settings.v2", JSON.stringify(all));
      });
      await page.goto(`${options.base}/?touch&behaviour&movedebug&again`, { waitUntil: "load" });
      await until(() => document.querySelector(".gt-play") && !document.querySelector(".loading-screen"), null, 90_000);
      await wait(600);
      await tapPage("Challenges");
      await wait(300);
      await tapPage(".gt-play");
      await until(() => document.querySelector(".gt-first"));
      await tapPage(".gt-first .gt-play");
      await game.playing();
      check("the challenge runs", await game.inModule("/challenges/run-store.ts", ({ getRun }) => ["countdown", "running"].includes(getRun().phase)));
      check("Play asked the phone again, in its tap", await page.evaluate(() => window.__phone.asked === 1 && window.__phone.askedInTap));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async back(options, check, shoot) {
    const game = await start({ ...options, touch: { ...options.touch, asked: false } });
    const { page, tapPage, until } = game;
    /** So many swipes, `apart` ms from one to the next. */
    const swipe = (times = 1, apart = 60) => page.evaluate(async (count, ms) => {
      for (let at = 0; at < count; at += 1) {
        if (at > 0) await new Promise((resolve) => { setTimeout(resolve, ms); });
        history.back();
      }
    }, times, apart);
    const seen = () => page.evaluate(() => ({
      site: location.host, play: Boolean(document.querySelector(".phase-playing")), pause: Boolean(document.querySelector(".gt-pp")),
      settings: Boolean(document.querySelector(".gt-settings")), first: Boolean(document.querySelector(".gt-first")),
    }));
    try {
      const { site } = await seen();
      await tapPage(".gt-play");
      await until(() => document.querySelector(".gt-first"));
      await wait(300);
      await swipe();
      await wait(500);
      const closed = await seen();
      check("on the page before the first play: back to the menu", closed.site === site && !closed.first && !closed.play);
      await shoot(game, "menu");
      const isClean = () => page.evaluate(() => !history.state?.greytraceStep);
      check("nothing of ours is left in the history", await isClean());

      // The settings of the menu, and the editor over them.
      const openSettings = async () => {
        await tapPage(".gt-settings-open, .gt-gear, [aria-label=Settings]").catch(() => tapPage("Settings"));
        await wait(300);
      };
      const editor = () => page.evaluate(() => Boolean(document.querySelector(".gt-le")));
      await openSettings();
      await tapPage("Touch");
      await wait(200);
      await tapPage("Edit buttons");
      await until(() => document.querySelector("[data-edit=fire]"));
      await wait(200);
      await swipe();
      await wait(400);
      const under = await seen();
      check("over the settings of the menu a back closes the editor", !await editor() && under.settings && under.site === site);
      await swipe();
      await wait(500);
      const menu = await seen();
      check("the next one closes the settings, and the site is still there", !menu.settings && menu.site === site && !menu.play && await isClean());
      await openSettings();
      await tapPage("Close");
      await wait(500);
      check("closed by its button, nothing is left in the history either", !(await seen()).settings && await isClean());
      await tapPage(".gt-play");
      await until(() => document.querySelector(".gt-first"));
      await tapPage(".gt-first .gt-play");
      await game.playing();
      check("asked again, and he plays", (await seen()).play);

      for (const [times, apart] of [[2, 30], [2, 250], [3, 100]]) {
        await swipe();
        await wait(900);
        check("one back pauses", (await seen()).pause);
        await tapPage("All settings");
        await wait(300);
        const before = await seen();
        await swipe(times, apart);
        await wait(500);
        const after = await seen();
        check(`${times} at once over the settings, ${apart} ms apart: the run goes on`, before.settings && !after.settings && after.play && after.pause && after.site === site, JSON.stringify(after));
        if (times === 2 && apart === 30) await shoot(game, "pause");
        await tapPage("Resume");
        await wait(500);
      }
      await swipe(2);
      await wait(500);
      check("two at once in play: he stands in the pause", (await seen()).pause);
      await wait(400);
      await swipe();
      await until(() => !document.querySelector(".phase-playing"));
      await wait(500);
      const end = await seen();
      check("one more, later: the menu", end.site === site && !end.play);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async tilt(options, check, shoot) {
    const game = await start({ ...options, sensor: true });
    const { page, glass, tap, tapPage, state, setGlass, width, height } = game;
    const DEGREES = 180 / Math.PI;
    const turnPhone = (turn) => page.evaluate((next) => { Object.assign(window.__phone, { left: 0, up: 0, lean: 0 }, next); }, turn);
    /** Turns the phone for so long; how far the view went, in degrees. */
    const went = async (turn, ms = 500) => page.evaluate(async (next, span) => {
      const at = () => { const { yaw, pitch } = window.__moveDebug.state(); return [yaw, pitch, performance.now()]; };
      const from = at();
      Object.assign(window.__phone, { left: 0, up: 0, lean: 0 }, next);
      await new Promise((resolve) => { setTimeout(resolve, span); });
      const to = at();
      Object.assign(window.__phone, { left: 0, up: 0, lean: 0 });
      await new Promise((resolve) => { setTimeout(resolve, 150); });
      const end = at();
      const deg = 180 / Math.PI;
      return { yaw: (end[0] - from[0]) * deg, pitch: (end[1] - from[1]) * deg, rate: ((to[0] - from[0]) * deg * 1000) / (to[2] - from[2]) };
    }, turn, ms);
    const setTilt = (part) => game.inModule("/input/hand-settings.ts", ({ handSettings, setHandSettings }, next) => {
      setHandSettings({ ...handSettings, touch: { ...handSettings.touch, ...next } });
    }, part);
    const say = ({ yaw, pitch }) => `${yaw.toFixed(1)} and ${pitch.toFixed(1)} degrees`;
    const still = ({ yaw, pitch }) => Math.abs(yaw) < 1e-6 && Math.abs(pitch) < 1e-6;
    try {
      await tapPage(".gt-play");
      await game.playing();
      check("off: turning the phone does nothing", still(await went({ left: 40, up: 30 })));

      // Switched on in the pause, as he would do it.
      await tap("pause");
      await wait(300);
      const own = await page.evaluate(() => Boolean(document.querySelector(".gt-pp")));
      if (!own) await tapPage("Touch");
      await tapPage("While aiming");
      await wait(300);
      await shoot(game, "pause");
      if (own) {
        await tapPage("All settings");
        await wait(300);
        check("the settings know it, too", await page.evaluate(() => [...document.querySelectorAll(".chip-btn.active")].some((one) => one.innerText === "While aiming")));
        await shoot(game, "tab");
        await tapPage("Close");
      }
      await tapPage("Resume");
      await wait(500);
      const hip = await went({ left: 40 });
      check("while aiming: nothing from the hip", still(hip), say(hip));
      await tap("aim");
      await wait(500);
      const zoom = await page.evaluate(() => window.__behaviour.sample().values.player.camera.fov ?? null);
      const aimed = await went({ left: 20 });
      check("with the sight up to the left is to the left", aimed.yaw > 10 && Math.abs(aimed.pitch) < 0.5, `${say(aimed)}, fov ${zoom}`);
      await shoot(game, "aimed");
      const upward = await went({ up: 20 });
      check("and up is up", upward.pitch > 10 && Math.abs(upward.yaw) < 0.5, say(upward));
      await went({ up: -20 });
      // The sight comes up while the phone turns: no jump.
      await tap("aim");
      await wait(400);
      await turnPhone({ left: 30 });
      const [ax, ay] = await game.spot("aim");
      await glass.down(9, ax, ay);
      const most = await page.evaluate(async () => {
        let [last, lastMs, worst] = [window.__moveDebug.state().yaw, performance.now(), 0];
        for (const end = performance.now() + 500; performance.now() < end;) {
          await new Promise((resolve) => { requestAnimationFrame(resolve); });
          const [now, ms] = [window.__moveDebug.state().yaw, performance.now()];
          worst = Math.max(worst, Math.abs(now - last) / Math.max(12, ms - lastMs));
          [last, lastMs] = [now, ms];
        }
        return worst * 1000 * (180 / Math.PI);
      });
      await glass.up(9);
      await turnPhone({});
      check("it comes in with the sight, never faster than it will be", most < 100, `at most ${most.toFixed(0)} degrees a second`);
      await wait(400);

      await setTilt({ tilt: "always" });
      await page.evaluate(() => window.__moveDebug.teleport(0, 0, -4));
      if ((await state()).aiming) await tap("aim");
      await wait(500);
      const always = await went({ left: 20 }, 1000);
      check("always: 3 degrees for one from the hip", Math.abs(always.rate - 60) < 6, `${always.rate.toFixed(1)} degrees a second for 20`);
      const lean = await went({ lean: 20 }, 1000);
      check("like a steering wheel half of it", Math.abs(lean.rate - 30) < 4, `${lean.rate.toFixed(1)}`);

      // On top of the thumb: both together are both added up.
      await turnPhone({});
      const swipe = async () => {
        const from = await state();
        await glass.down(5, width * 0.7, height * 0.4);
        await glass.slide(5, width * 0.7 - 60, height * 0.4, 400);
        await glass.up(5);
        return { yaw: ((await state()).view.yaw - from.view.yaw) * DEGREES };
      };
      const alone = await swipe();
      await page.evaluate(() => { window.__from = performance.now(); window.__phone.left = 15; });
      const both = await swipe();
      const span = await page.evaluate(() => { const ms = performance.now() - window.__from; window.__phone.left = 0; return ms / 1000; });
      check("thumb and tilt add up", both.yaw > alone.yaw + 45 * span * 0.75 && both.yaw < alone.yaw + 45 * span * 1.15, `${alone.yaw.toFixed(1)}, with the tilt ${both.yaw.toFixed(1)} in ${span.toFixed(2)} s`);

      // The pause, with the phone turning on; and the way out of it.
      await turnPhone({ left: 30, up: 10 });
      await tap("pause");
      await wait(200);
      const paused = await state();
      await wait(900);
      const later = await state();
      check("in the pause the view stands", paused.view.yaw === later.view.yaw && paused.view.pitch === later.view.pitch);
      await turnPhone({});
      await wait(100);
      await tapPage("Resume");
      await wait(300);
      const after = await state();
      check("and nothing jumps after it", Math.abs(after.view.yaw - later.view.yaw) * DEGREES < 0.05, `${((after.view.yaw - later.view.yaw) * DEGREES).toFixed(3)} degrees`);

      // Turned round while he plays: half a turn in half a second, and the picture follows.
      const before = await state();
      await turnPhone({ lean: 360 });
      await wait(500);
      await turnPhone({});
      await setGlass({ angle: 270 });
      await wait(700);
      const turned = await state();
      check("turned to its other side the view does not spin", Math.abs(turned.view.yaw - before.view.yaw) * DEGREES < 110, `${((turned.view.yaw - before.view.yaw) * DEGREES).toFixed(0)} degrees`);
      const other = await went({ left: 20 }, 1000);
      check("the other way round left is left", Math.abs(other.rate - 60) < 6 && Math.abs(other.pitch) < 0.5, say(other));
      const otherUp = await went({ up: 15 });
      check("and up is up", otherUp.pitch > 10 && Math.abs(otherUp.yaw) < 0.5, say(otherUp));
      await shoot(game, "turned");
      await setGlass();
      await wait(600);

      // Readings that stop while it turns: a lost permission, or a phone that saves its battery.
      await turnPhone({ left: 40 });
      await wait(200);
      await page.evaluate(() => { window.__phone.on = false; });
      await wait(150);
      const lost = await state();
      await wait(600);
      const lostLater = await state();
      check("no more readings: the view stands", lost.view.yaw === lostLater.view.yaw);
      await page.evaluate(() => { Object.assign(window.__phone, { on: true, left: 0 }); });
      const show = (how) => page.evaluate((visibility) => {
        Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
        document.dispatchEvent(new Event("visibilitychange"));
      }, how);
      await turnPhone({ left: 40 });
      await wait(100);
      await show("hidden");
      await wait(500);
      const hidden = await state();
      await show("visible");
      await wait(500);
      const seen = await state();
      check("a hidden page pauses, and the view stands", !seen.playing && seen.view.yaw === hidden.view.yaw);
      await turnPhone({});
      await tapPage("Resume");
      await wait(400);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async look(options, check, shoot) {
    const game = await start({ ...options, sensor: true, touch: { ...options.touch, tilt: "always" } });
    const { page, glass, press, tap, tapPage, spot, state, until, setGlass, width, height } = game;
    const deg = 180 / Math.PI;
    const turn = (value) => Math.atan2(Math.sin(value), Math.cos(value));
    const same = (a, b) => a.yaw === b.yaw && a.pitch === b.pitch;
    const say = ({ lookYaw, lookPitch }) => `${(lookYaw * deg).toFixed(0)} and ${(lookPitch * deg).toFixed(0)} degrees`;
    const [ex, ey] = await (async () => { await tapPage(".gt-play"); await game.playing(); return spot("lookAround"); })();
    /** The eye goes down and slides so many points; the finger stays there. */
    const look = async (dx, dy = 0, ms = 250) => { await glass.down(3, ex, ey); await glass.slide(3, ex + dx, ey + dy, ms); await wait(80); };
    const back = async () => { await glass.up(3); await wait(330); };
    // Not behind the plate that starts a challenge: some of his shots would hit it.
    const place = async () => { await page.evaluate(() => window.__moveDebug.teleport(0, 0, 6)); await wait(250); };
    // A made-up press: its button stands on the sheet under More, which takes the eye away.
    const otherCamera = () => game.inModule("/input/hands.ts", ({ hands }) => {
      hands.press("touch", "view", performance.now());
      hands.release("touch", "view", performance.now());
    });
    const marks = () => page.evaluate(() => ({
      crosshair: document.querySelector(".spread-readout").style.getPropertyValue("--ch-shown"),
      hits: getComputedStyle(document.querySelector(".center-stack .hit-marker")).visibility,
    }));
    try {
      for (const own of [true, false]) {
        const from = own ? "first person" : "from outside";
        const shot = own ? "own" : "outside";
        if (!own) { await tap("more"); await tap("view"); await wait(700); }
        await place();
        // He jogs ahead, and the thumb slides far to the left: the view goes as far as it may.
        const before = await state();
        await glass.down(1, width * 0.2, height * 0.66);
        await glass.slide(1, width * 0.2, height * 0.66 - 8 * PER_MM);
        await wait(500);
        const jog = await state();
        await look(-190, 12, 400);
        const there = await state();
        await shoot(game, `${shot}-left`);
        check(`${from}: the view goes round, the aim stays`, same(before, there) && (own ? Math.abs(there.lookYaw * deg - 100) < 0.5 : there.lookYaw * deg > 120), say(there));
        check(`${from}: he runs on where he ran`, Math.abs(there.speed - jog.speed) < 0.1 && Math.abs(there.x - jog.x) < 0.02 && there.z < jog.z - 1, `${there.speed.toFixed(2)} m/s`);
        const hidden = await marks();
        check(`${from}: no crosshair and no hit marks in the middle`, hidden.crosshair === "0" && hidden.hits === "hidden", `${hidden.crosshair}, ${hidden.hits}`);
        // A shot meanwhile.
        await page.evaluate(() => { window.__behaviour.sample(); });
        await press(2, "fire");
        await wait(60);
        await glass.up(2);
        await wait(120);
        const { off, count } = await page.evaluate((aim) => {
          const shots = window.__behaviour.sample().events.filter(({ type }) => type === "shot").map(({ data }) => data.direction);
          const ahead = [-Math.sin(aim.yaw) * Math.cos(aim.pitch), Math.sin(aim.pitch), -Math.cos(aim.yaw) * Math.cos(aim.pitch)];
          return { count: shots.length, off: Math.max(...shots.map((way) => Math.acos(Math.min(1, way[0] * ahead[0] + way[1] * ahead[1] + way[2] * ahead[2])))) };
        }, before);
        check(`${from}: shots go where the gun points`, count > 0 && off * deg < 8, `${count} shots, at most ${(off * deg).toFixed(1)} degrees off`);
        check(`${from}: a shot does not end the look`, Math.abs((await state()).lookYaw) > 1.5);
        // The kick has gone back by then.
        await wait(1500);
        // The way back, frame by frame.
        const held = await state();
        const way = page.evaluate(async () => {
          const rows = [];
          for (const end = performance.now() + 900; performance.now() < end;) {
            await new Promise((resolve) => { requestAnimationFrame(resolve); });
            const { t, yaw, pitch, lookYaw, lookPitch } = window.__moveDebug.state();
            rows.push({ t, yaw, pitch, lookYaw, lookPitch });
          }
          return rows;
        });
        await wait(150);
        await glass.up(3);
        const rows = await way;
        const first = rows.findIndex((row, i) => i > 0 && row.lookYaw !== rows[0].lookYaw);
        const last = rows.findIndex(({ lookYaw, lookPitch }) => lookYaw === 0 && lookPitch === 0);
        const falls = rows.slice(first, last + 1).every((row, i, all) => i === 0 || (Math.abs(row.lookYaw) <= Math.abs(all[i - 1].lookYaw) + 1e-9 && row.lookYaw * all[0].lookYaw >= 0));
        const took = rows[last]?.t - rows[first - 1]?.t;
        check(`${from}: let go, it is back on the aim in about 0.2 s, never past it`, last > 0 && falls && took > 150 && took < 270, `${took?.toFixed(0)} ms`);
        check(`${from}: and the aim is what it was`, rows.every((row) => Math.hypot(row.yaw - held.yaw, row.pitch - held.pitch) < 1e-9));
        check(`${from}: the crosshair is there again`, (await marks()).crosshair === "1");
        await glass.up(1);
        await glass.tapAt(width * 0.2, height * 0.66);
        await wait(300);

        // To the right and down, up, and behind him.
        await place();
        await look(90, 40);
        await shoot(game, `${shot}-right-down`);
        await back();
        await look(0, 165, 350);
        const down = await state();
        await shoot(game, `${shot}-down`);
        check(`${from}: down as far as the body allows`, down.lookPitch * deg < -60, say(down));
        await back();
        await look(own ? -190 : -240, 0, 400);
        await shoot(game, `${shot}-behind`);
        await back();

        // What he does goes on meanwhile.
        await tap("fire", 60);
        await wait(400);
        await look(-90);
        await tap("reload");
        await wait(500);
        await shoot(game, `${shot}-reload`);
        const loads = await state();
        check(`${from}: a reload goes on`, loads.reloading && loads.lookYaw > 1);
        await back();
        await reloaded(page);
        await look(-90);
        await press(2, "jump");
        await wait(150);
        await shoot(game, `${shot}-jump`);
        const jumps = await state();
        check(`${from}: a jump goes on`, jumps.y > 0.2 && jumps.lookYaw > 1, `${jumps.y.toFixed(2)} m`);
        await glass.up(2);
        await wait(900);
        await back();
        await place();
        await glass.down(1, width * 0.2, height * 0.66);
        await glass.slide(1, width * 0.2, height * 0.66 - 16.5 * PER_MM);
        await wait(700);
        await look(-90, 0, 120);
        await tap("crouch");
        await wait(120);
        await shoot(game, `${shot}-slide`);
        const slides = await state();
        check(`${from}: a slide goes on`, slides.mode === "slide" && slides.lookYaw > 0.7, `${slides.mode}, ${say(slides)}`);
        await back();
        await glass.up(1);
        await glass.tapAt(width * 0.2, height * 0.66);
        await wait(900);
        if ((await state()).crouched) await tap("crouch");
        await reloaded(page);

        // The sight ends it at once, and its finger does nothing more until it was lifted.
        await place();
        await look(-90);
        await press(2, "aim");
        await wait(350);
        const aims = await state();
        check(`${from}: the sight ends it`, aims.aiming && aims.lookYaw === 0 && !await page.evaluate(() => document.querySelector(".touch-hud").hasAttribute("data-around")));
        const was = await state();
        await glass.slide(3, ex - 40, ey, 100);
        await wait(100);
        check(`${from}: its finger turns nothing then`, same(was, await state()));
        await glass.up(3);
        await glass.up(2);
        await wait(400);
        if ((await state()).aiming) await tap("aim");
        await wait(300);

        // The tilt does not move the aim meanwhile, and does not bring it later.
        const flat = await state();
        await look(-90);
        await page.evaluate(() => { window.__phone.left = 40; });
        await wait(300);
        await page.evaluate(() => { window.__phone.left = 0; });
        await wait(120);
        await back();
        check(`${from}: the tilt rests while he looks round`, same(flat, await state()));
        await page.evaluate(() => { window.__phone.left = 40; });
        await wait(300);
        await page.evaluate(() => { window.__phone.left = 0; });
        await wait(100);
        check(`${from}: and aims again afterwards`, Math.abs(turn((await state()).yaw - flat.yaw)) * deg > 10);

        // All that covers or cuts it.
        const gone = async (name, cover, leave) => {
          await wait(200);
          const at = await state();
          await look(-90);
          await cover();
          await wait(250);
          await leave();
          await wait(700);
          const now = await state();
          check(`${from}, ${name}: the view is on the aim again`, now.playing && now.lookYaw === 0 && now.lookPitch === 0 && same(at, now), say(now));
          await glass.slide(3, ex - 130, ey, 100).catch(() => undefined);
          await wait(80);
          check(`${from}, ${name}: the finger that still lies there does nothing`, same(at, await state()) && (await state()).lookYaw === 0);
          await glass.up(3).catch(() => undefined);
        };
        await gone("pause", async () => {
          const at = await state();
          await tap("pause");
          await wait(150);
          await shoot(game, `${shot}-pause`);
          const stands = await state();
          await wait(200);
          check(`${from}: in the pause the picture stands`, stands.lookYaw === (await state()).lookYaw && stands.lookYaw > at.lookYaw * 0.5, say(stands));
        }, () => tapPage("Resume"));
        await gone("rack", async () => { await tap("more"); await tap("guns"); await wait(300); }, () => tapPage(RACK_DONE));
        await gone("upright", () => setGlass({ width: height, height: width }), async () => { await setGlass(); await wait(400); await tapPage("Resume"); });
        await look(-90);
        await glass.cancel();
        await wait(350);
        check(`${from}: a lost finger ends it`, (await state()).lookYaw === 0);
        // The camera changes under the eye: back, and the next touch looks round in the other one.
        await look(-90);
        await otherCamera();
        await wait(700);
        const other = await state();
        check(`${from}: the other camera ends it`, other.lookYaw === 0 && other.firstPerson !== own);
        await glass.up(3);
        await otherCamera();
        await wait(700);
      }

      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      await wait(300);
      await tapPage("Challenges");
      await wait(300);
      await tapPage(".gt-play");
      await game.playing();
      const at = await state();
      await look(-90);
      check("in the count of a challenge he may look round", (await state()).lookYaw > 1);
      await until(() => document.querySelector(".run-bar"), null, 12_000);
      await wait(300);
      const goes = await state();
      check("at Go he looks on, and the aim is the one he was placed with", goes.lookYaw > 1 && same(at, goes), say(goes));
      await shoot(game, "challenge");
      await back();
      check("back on it", (await state()).lookYaw === 0 && same(at, await state()));
      check("the mouse was never asked for", (await state()).mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async pages(options, check, shoot) {
    const game = await start({ ...options, touch: { ...options.touch, asked: false } });
    const { page, tapPage } = game;
    const look = async (name) => {
      await shoot(game, name);
      const wrong = await page.evaluate(({ left, top, right, bottom }, letters) => {
        const found = new Set();
        const say = (element) => `${(element.innerText || element.getAttribute("aria-label") || element.className || "").toString().trim().replace(/\s+/g, " ").slice(0, 28)}`;
        const slides = (element, axis) => {
          const [overflow, room] = axis === "x"
            ? [getComputedStyle(element).overflowX, element.scrollWidth - element.clientWidth]
            : [getComputedStyle(element).overflowY, element.scrollHeight - element.clientHeight];
          return /auto|scroll/.test(overflow) && room > 1;
        };
        const over = (element) => {
          const all = [];
          for (let one = element.parentElement; one; one = one.parentElement) all.push(one);
          return all;
        };
        /** Beside or below the glass, but a page, a column or a row brings it there. */
        const slidesOn = (element, axis) => over(element).some((one) => slides(one, axis));
        /** What is left of it inside of all that cuts it. */
        const seenPart = (element) => {
          const { left: x0, top: y0, right: x1, bottom: y1 } = element.getBoundingClientRect();
          const part = { left: Math.max(0, x0), top: Math.max(0, y0), right: Math.min(innerWidth, x1), bottom: Math.min(innerHeight, y1) };
          for (const one of over(element)) {
            const { overflowX, overflowY } = getComputedStyle(one);
            const box = one.getBoundingClientRect();
            if (overflowX !== "visible") [part.left, part.right] = [Math.max(part.left, box.left), Math.min(part.right, box.right)];
            if (overflowY !== "visible") [part.top, part.bottom] = [Math.max(part.top, box.top), Math.min(part.bottom, box.bottom)];
          }
          return part;
        };
        const isSeen = (element) => {
          const { left: x0, top: y0, right: x1, bottom: y1 } = seenPart(element);
          if (x1 - x0 < 2 || y1 - y0 < 2) return false;
          const hit = document.elementFromPoint((x0 + x1) / 2, (y0 + y1) / 2);
          return hit && (element === hit || element.contains(hit) || hit === element.closest(".finger-slider"));
        };
        const places = [];
        for (const element of document.querySelectorAll("button, [role=tab], [role=radio], input, select, textarea, a[href]")) {
          const box = element.getBoundingClientRect();
          if (box.width === 0 || element.closest("[inert]") || !element.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
          // Beside the glass without a way to it. What lies behind a window is not meant.
          const isOut = (box.left < left - 0.5 || box.right > innerWidth - right + 0.5) && !slidesOn(element, "x") ||
            (box.top < top - 0.5 || box.bottom > innerHeight - bottom + 0.5) && !slidesOn(element, "y");
          const behind = document.querySelector(".gt-pp, .gt-settings, .gt-first, .gt-rack.is-open");
          if (isOut && (!behind || behind.contains(element))) {
            found.add(`off the glass ${Math.round(box.left)},${Math.round(box.top)} to ${Math.round(box.right)},${Math.round(box.bottom)}: ${say(element)}`);
          }
          if (!isSeen(element)) continue;
          // A switch is as large as its row.
          const area = element.matches("input") ? element.closest("label, .field, .gt-field, .menu-field")?.getBoundingClientRect() ?? box : box;
          if (Math.max(box.height, area.height) < 43.5 || Math.max(box.width, area.width) < 43.5) found.add(`small ${Math.round(box.width)}x${Math.round(box.height)}: ${say(element)}`);
          if (!element.closest(".finger-slider")) places.push([element, seenPart(element), box]);
        }
        places.forEach(([one, a, wholeA], at) => {
          for (const [other, b, wholeB] of places.slice(at + 1)) {
            if (one.contains(other) || other.contains(one)) continue;
            // The board of the account lies over the page.
            if (one.closest(".gt-account-board") !== other.closest(".gt-account-board")) continue;
            const [x, y] = [Math.max(a.left, b.left) - Math.min(a.right, b.right), Math.max(a.top, b.top) - Math.min(a.bottom, b.bottom)];
            // Wider ones have tabs and rows of choices that touch.
            if (Math.max(x, y) >= (innerWidth < 844 ? 7.5 : -1.5)) continue;
            // One of a list that slides under another part of the page is no neighbour of it.
            const [wx, wy] = [Math.max(wholeA.left, wholeB.left) - Math.min(wholeA.right, wholeB.right), Math.max(wholeA.top, wholeB.top) - Math.min(wholeA.bottom, wholeB.bottom)];
            found.add(`${Math.max(x, y) < -0.5 || Math.max(wx, wy) < -0.5 ? "OVER" : `${Math.round(Math.max(x, y))} apart`}: ${say(one)} / ${say(other)}`);
          }
        });
        const strip = document.querySelector(".gt-settings-tabs");
        if (strip && !letters && slides(strip, "x")) found.add("the sections of the settings do not all stand on the glass");
        const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
        while (walker.nextNode()) {
          const element = walker.currentNode.parentElement;
          if (!walker.currentNode.data.trim() || !element.getClientRects().length || element.closest("[inert], textarea, script, style, .sr-only")) continue;
          const style = getComputedStyle(element);
          if (style.visibility === "hidden" || !isSeen(element)) continue;
          if (style.textOverflow === "ellipsis" && element.scrollWidth > element.clientWidth + 1) found.add(`cut: ${say(element)}`);
          if (style.webkitLineClamp !== "none" && element.scrollHeight > element.clientHeight + 1) found.add(`cut: ${say(element)}`);
          if (letters) continue;
          const range = document.createRange();
          range.selectNodeContents(walker.currentNode);
          const words = range.getBoundingClientRect();
          // A word that runs out of its button or its page.
          const holder = element.closest("button, a, [role=dialog], .gt-menu") ?? element;
          const box = holder.getBoundingClientRect();
          if ((words.right > Math.min(box.right, innerWidth) + 1 || words.left < Math.max(box.left, 0) - 1) && !slidesOn(element, "x")) found.add(`runs out: ${say(element)}`);
          // Nobody has a key or a mouse here. "Press" is a button of a controller on its own page.
          const word = /\b(esc|enter|click|mouse|keyboard|keys?|wheel|scroll to|laptops?|task manager|gpus)\b/i.exec(walker.currentNode.data);
          if (word) found.add(`says "${word[0]}": ${say(element)}`);
          if (parseFloat(style.fontSize) < 11.9) found.add(`${style.fontSize}: ${say(element)}`);
        }
        return [...found];
      }, game.edges, options.letters);
      check(name, wrong.length === 0, wrong.slice(0, 20).join(" | "));
    };
    try {
      for (const name of ["Play", "Challenges", "Movement", "Guns", "Knife", "Character", "Store", "Career"]) {
        if (name === "Guns") await tapPage("Customize");
        // No tab: a card on Play.
        if (name === "Movement") await tapPage("Play");
        await tapPage(name);
        await wait(["Guns", "Knife", "Character"].includes(name) ? 3500 : 700);
        await look(name.toLowerCase());
        // What opens there, by the button that opens and closes it.
        for (const [what, button] of { Play: [["account", ".gt-account-btn"]], Challenges: [["guns for a run", ".gt-ch-gun"]] }[name] ?? []) {
          await tapPage(button);
          await wait(300);
          await look(what);
          await tapPage(what === "account" ? button : '.gt-ch-guns [aria-checked="true"]');
          await wait(300);
        }
        if (name === "Play") {
          // The text of every mode, in its two lines on a low glass.
          for (const mode of await page.evaluate(() => [...document.querySelectorAll("[role=radio] > span > .gt-mode-option-name")].map((one) => one.innerText)).then((all) => all.slice(1))) {
            await tapPage(mode);
            await wait(250);
            await look(`play-${mode.toLowerCase().replace(/\W+/g, "-")}`);
          }
          await tapPage("Target range");
        }
        if (name === "Movement") {
          for (const map of ["Inlet", "Standpipe", "Stations"]) {
            await tapPage(map);
            await wait(700);
            await look(`movement-${map.toLowerCase()}`);
          }
        }
        // What opens with a choice there, and the longest sentences.
        const choices = { Guns: ["strake", "irons"], Knife: ["fantail"], Character: ["f-swat", "marshal", "cloth", "hair", "hat"] }[name] ?? [];
        for (const choice of choices) {
          await page.evaluate((id) => document.querySelector(`.gt-cz [data-option="${id}"]`).scrollIntoView({ block: "center", inline: "center" }), choice);
          await wait(200);
          await tapPage(`.gt-cz [data-option="${choice}"]`);
          await wait(1800);
          await look(`${name.toLowerCase()}-${choice}`);
        }
      }
      await tapPage(".gt-settings-btn");
      await wait(500);
      const tabs = await page.evaluate(() => [...document.querySelectorAll(".gt-settings-tab")].map((tab) => tab.innerText.trim().split("\n")[0]));
      for (const name of tabs) {
        await tapPage(name);
        await wait(350);
        await look(`settings-${name.toLowerCase().replace(/\W+/g, "-")}`);
      }
      await tapPage(".gt-settings-close");
      await tapPage("Play");
      await tapPage(".gt-play");
      await game.until(() => document.querySelector(".gt-first"));
      await wait(300);
      await look("first");
      await tapPage(".gt-first .gt-play");
      await game.playing({ empty: true });
      await look("prompt");
      await tapPage(".gun-prompt");
      await wait(900);
      await look("rack");
      await tapPage('.gt-rack-take[data-gun="kestrel"]');
      await wait(1500);
      await wait(400);
      await game.tap("pause");
      await wait(500);
      await look("pause");
      await tapPage("All settings");
      await wait(400);
      await look("pause-settings");
      await tapPage("Close");
      await tapPage("Back to menu");
      await game.until(() => document.querySelector(".gt-play"));
      await tapPage("Challenges");
      await wait(300);
      await tapPage(".gt-play");
      await game.playing();
      await wait(1200);
      await game.tap("pause");
      await wait(500);
      await look("pause-run");
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async rack(options, check, shoot) {
    const game = await start(options);
    const { page, cdp, glass, tap, tapPage, state, until } = game;
    const rack = () => page.evaluate(() => {
      const menu = document.querySelector(".gt-rack");
      const all = [...menu.querySelectorAll(".gt-rack-gun")];
      const { left, top, right, bottom } = menu.querySelector(".gt-rack-panel").getBoundingClientRect();
      return {
        open: menu.classList.contains("is-open"),
        hand: all.find((one) => one.classList.contains("is-in-hand"))?.querySelector("[data-gun]").dataset.gun ?? null,
        sights: Object.fromEntries(all.map((one) => [one.querySelector("[data-gun]").dataset.gun, one.querySelector(".gt-rack-sight.is-on")?.dataset.sight])),
        fits: left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && all.every((one) => {
          const box = one.getBoundingClientRect();
          return box.left >= left && box.right <= right && box.top >= top && box.bottom <= bottom;
        }),
      };
    });
    const plate = () => page.evaluate(() => {
      const held = document.querySelector(".touch-plate.is-held");
      const word = held?.querySelector(".touch-plate__loads");
      return { text: held?.innerText ?? "", loads: Boolean(word) && getComputedStyle(word).visibility === "visible" };
    });
    const openRack = async () => {
      await tap("more");
      await tap("guns");
      await wait(500);
    };
    const inHand = (gun, ms = 6000) => page.waitForFunction((id) => {
      const { weapon } = window.__behaviour.sample().values.player;
      return weapon.weaponRaised && weapon.id === id;
    }, { timeout: ms, polling: 50 }, gun).then(() => true, () => false);
    /** What `read` says as soon as it is `right`, or what it still says after a while. */
    const soon = async (read, isRight, ms = 6000) => {
      for (const end = Date.now() + ms; ;) {
        const seen = await read();
        if (isRight(seen) || Date.now() > end) return seen;
        await wait(50);
      }
    };
    try {
      await tapPage("Customize");
      await tapPage("Guns");
      await wait(3500);
      await shoot(game, "guns-before-pinch");
      const [x, y] = [game.width * 0.47, game.height * 0.5];
      await glass.down(1, x - 20, y);
      await glass.down(2, x + 20, y);
      for (let i = 1; i <= 10; i += 1) {
        await glass.move(1, x - 20 - i * 5, y);
        await glass.move(2, x + 20 + i * 5, y);
        await wait(16);
      }
      await glass.up(1);
      await glass.up(2);
      await wait(500);
      await shoot(game, "guns-after-pinch");
      check("a pinch on the gun leaves the page as large as it was", await page.evaluate(() => window.visualViewport.scale === 1));
      await tapPage("Play");
      await tapPage(".gt-play");
      await game.playing({ empty: true });

      check("he starts with empty hands", (await state()).gun === null);
      await tapPage(".gun-prompt");
      const first = await soon(rack, ({ open }) => open);
      check("the prompt opens the gun menu, and all of it is on the glass", first.open && first.fits && first.hand === null);
      await shoot(game, "rack");
      const third = "tally";
      await tapPage(`.gt-rack-gun:has([data-gun="${third}"]) .gt-rack-sight`);
      const sighted = await soon(rack, ({ sights }) => sights[third] !== first.sights[third]);
      check("a tap on a sight changes it and takes nothing", sighted.open && sighted.sights[third] !== first.sights[third] && sighted.hand === null, `${first.sights[third]} to ${sighted.sights[third]}`);
      await tapPage(`.gt-rack-take[data-gun="${third}"]`);
      check("a tap takes the gun and closes the menu", await inHand(third) && !(await rack()).open && !(await state()).session.gunPickerOpen, third);
      check("the prompt is gone", await page.evaluate(() => !document.querySelector(".gun-prompt")));
      await shoot(game, "in-hand");
      await openRack();
      check("it shows the gun in the hand", (await rack()).hand === third);
      await tapPage(RACK_DONE);
      check("and lets him go back with it", await inHand(third) && !(await rack()).open);

      // ── A slow line, and files that do not come ─────────
      const slowly = (request) => setTimeout(() => cdp.send("Fetch.continueRequest", { requestId: request.requestId }).catch(() => undefined), 2500);
      const [slow, without, gone] = ["pike", "breach", "kestrel"].map((gun) => (gun === third ? "tally" : gun));
      cdp.on("Fetch.requestPaused", slowly);
      await cdp.send("Fetch.enable", { patterns: [{ urlPattern: `*wpn_${slow}*.glb*` }] });
      /** Takes a gun whose files are not on the phone's disk yet. */
      const take = async (gun) => {
        await page.evaluate(async (name) => {
          const disk = await caches.open("greytrace-files");
          for (const { url } of await disk.keys()) if (url.includes(`wpn_${name}`)) await disk.delete(url);
        }, gun);
        await openRack();
        await tapPage(`.gt-rack-take[data-gun="${gun}"]`);
        await wait(500);
      };
      await take(slow);
      const waits = await soon(plate, ({ loads }) => loads, 2000);
      check("on a slow line its plate says so", waits.loads, waits.text.replace(/\s+/g, " "));
      await shoot(game, "loading");
      check("then the gun is there", await inHand(slow, 12_000) && !(await soon(plate, ({ loads }) => !loads, 2000)).loads);
      await cdp.send("Fetch.disable");
      cdp.off("Fetch.requestPaused", slowly);
      await cdp.send("Network.enable");
      await cdp.send("Network.setBlockedURLs", { urls: [`*/assets/phone/*wpn_${without}*`] });
      await take(without);
      check("without the phone's file it is the PC's", await inHand(without, 15_000), without);
      check("and no word about it", !(await state()).text.includes("did not load"));
      await cdp.send("Network.setBlockedURLs", { urls: [`*wpn_${gone}*`] });
      await take(gone);
      const told = await soon(state, ({ text }) => text.includes("did not load"));
      check("without both he is told", told.text.includes("did not load") && (await soon(plate, ({ loads }) => loads, 2000)).loads);
      await shoot(game, "missing");
      await cdp.send("Network.setBlockedURLs", { urls: [] });
      check("and the gun comes as soon as the line is back", await inHand(gone, 15_000), gone);

      // ── The pause ───────────────────────────────────────
      await tap("pause");
      await wait(400);
      const speed = () => page.evaluate(() => JSON.parse(localStorage.getItem("greytrace.settings.v2")).settings.touch?.thumb);
      const was = await speed();
      await page.evaluate(() => document.querySelector(".gt-pp-quick button:last-of-type").dataset.test = "");
      await tapPage(".gt-pp-quick [data-test]");
      const faster = await soon(speed, (now) => now > (was ?? 0));
      check("a tap on + turns further", faster > (was ?? 0), `${was} to ${faster}`);
      await tapPage("All settings");
      await wait(300);
      const goBack = () => page.evaluate(() => history.back());
      await goBack();
      await wait(500);
      const paused = await state();
      check("Android's back closes the settings and leaves the pause", paused.session.pauseMenuOpen && paused.text.includes("All settings") && !(await page.evaluate(() => document.querySelector(".gt-settings-tab"))));
      await tapPage("Help");
      await wait(200);
      check("the help is in the pause", await page.evaluate(() => document.querySelectorAll(".gt-pp-help .pg-hud__row").length > 6));
      await shoot(game, "help");
      await tapPage("Hide help");
      await tapPage("Guns");
      check("the gun menu from the pause", (await soon(state, ({ session }) => session.gunPickerOpen)).session.gunPickerOpen);
      await wait(400);
      await goBack();
      await wait(500);
      const back = await soon(state, ({ playing }) => playing);
      check("back again plays on", back.playing && !back.session.gunPickerOpen && !back.session.pauseMenuOpen);
      await tap("pause");
      await wait(300);
      await tapPage("Resume");
      check("resume", (await soon(state, ({ playing }) => playing)).playing);
      check("the mouse was never asked for", (await state()).mouseAsked === 0);
      const errors = game.errors.filter((error) => !/ERR_BLOCKED_BY_CLIENT|Failed to load resource/.test(error));
      check("no errors", errors.length === 0, errors.slice(0, 3).join(" | "));

      await tap("pause");
      await wait(300);
      await tapPage("Back to menu");
      await until(() => document.querySelector(".gt-play"));
      check("the menu", true);
    } finally {
      await game.close();
    }
  },

  async sliders(options, check, shoot) {
    const game = await start({ ...options, sensor: true, touch: { ...options.touch, tilt: "always" } });
    const { page, glass, tap, tapPage, height } = game;
    /** Brings a slider onto the glass and watches its number from now on. */
    const watch = (name) => page.evaluate((label) => {
      const field = [...document.querySelectorAll(".range-field")].find((one) => one.querySelector(".field-label").textContent === label);
      let list = field.parentElement;
      while (!/auto|scroll/.test(getComputedStyle(list).overflowY)) list = list.parentElement;
      list.scrollTop = 0;
      field.scrollIntoView({ block: "nearest" });
      const [line, number] = [field.querySelector("input[type=range]"), field.querySelector(".range-value")];
      window.__slider?.watcher.disconnect();
      const seen = [number.textContent.trim()];
      const watcher = new MutationObserver(() => seen.push(number.textContent.trim()));
      watcher.observe(number, { subtree: true, childList: true, characterData: true });
      window.__slider = { list, number, seen, watcher };
      const box = line.getBoundingClientRect();
      // As wide as the knob is (phone.css).
      const size = 20.8;
      return {
        x: box.x, y: box.y + box.height / 2, width: box.width, from: list.scrollTop, room: list.scrollHeight - list.clientHeight - list.scrollTop,
        // Where the knob stands for a share of the line.
        at: [0, 0.25, 0.5, 0.8, 1].map((share) => box.x + size / 2 + share * (box.width - size)),
        ...Object.fromEntries([["now", line.value], ["min", line.min], ["max", line.max]].map(([key, text]) => [key, Number(text) * (line.max === "1" ? 100 : 1)])),
      };
    }, name);
    const seen = () => page.evaluate(() => {
      const { list, number, seen: numbers } = window.__slider;
      return { now: parseFloat(number.textContent), numbers: [...new Set(numbers)], slid: list.scrollTop };
    });
    const saved = () => page.evaluate(() => {
      const { settings, audioVolumes } = JSON.parse(localStorage.getItem("greytrace.settings.v2"));
      return JSON.stringify([settings.touch, settings.fov, audioVolumes]);
    });
    /** A finger down at (x, y), through each of `way`, and off again. */
    const swipe = async (x, y, way, ms) => {
      await glass.down(1, x, y);
      for (const [right, down] of way) await glass.slide(1, x + right, y + down, ms / way.length);
      await glass.up(1);
      await wait(350);
    };
    const UP = -Math.min(150, height * 0.4);
    const WAYS = {
      "straight up": [[[0, UP]], 160],
      "slanted": [[[UP * 0.45, UP]], 200],
      "slanted to the right": [[[-UP * 0.45, UP]], 200],
      "slow": [[[6, UP]], 700],
      // A thumb turns about its root: a little sideways first, then up.
      "in an arc": [[[-12, -5], [-26, UP * 0.5], [-20, UP]], 260],
      "down": [[[4, -UP * 0.6]], 200],
      "in a wide arc": [[[-24, -6], [-30, UP * 0.5], [-26, UP]], 260],
    };
    const slideOver = async (place, names) => {
      for (const name of names) {
        const wrong = [];
        let moved = 0;
        const before = await saved();
        for (const [kind, [way, ms]] of Object.entries(WAYS)) {
          for (const share of [2, 3]) {
            const line = await watch(name);
            await swipe(line.at[share], line.y, way, ms);
            const { now, numbers, slid } = await seen();
            // So far sideways it may set the number for a moment, and then puts it back.
            if (kind === "in a wide arc" ? now !== line.now : numbers.length > 1) wrong.push(`${kind}: ${numbers.join(" to ")}`);
            if (Math.abs(slid - line.from) > 3) moved += 1;
          }
        }
        check(`${place}, ${name}: fourteen swipes over it leave the number`, wrong.length === 0 && (await saved()) === before, `the list slid in ${moved}; ${wrong.join(" | ") || (await seen()).numbers[0]}`);
      }
    };
    const setIt = async (place, name) => {
      // A list still on its way takes the first tap for its stop.
      await wait(1200);
      const line = await watch(name);
      const near = (value, share) => Math.abs(value - (line.min + (line.max - line.min) * share)) < (line.max - line.min) * 0.035;
      await page.evaluate(() => {
        const log = window.__taps = [];
        for (const type of ["pointerdown", "pointerup", "pointercancel", "click"]) {
          window.addEventListener(type, ({ timeStamp }) => log.push(`${type} ${Math.round(timeStamp)}`), { capture: true, once: true });
        }
      });
      await glass.tapAt((line.at[1] + line.at[2]) / 2, line.y);
      await wait(200);
      const tapped = (await seen()).now;
      const log = await page.evaluate(() => window.__taps.join(", "));
      await glass.down(1, line.at[1], line.y);
      await glass.slide(1, line.at[2], line.y + 6, 250);
      const half = (await seen()).now;
      await glass.slide(1, line.at[3], line.y - 30, 250);
      const far = (await seen()).now;
      await glass.slide(1, line.at[4] + 60, line.y - 20, 200);
      const most = (await seen()).now;
      await glass.up(1);
      await wait(300);
      const end = await seen();
      check(`${place}, ${name}: a tap and a finger along the line set it`, near(tapped, 0.375) && near(half, 0.5) && near(far, 0.8) && most === line.max && end.now === line.max && Math.abs(end.slid - line.from) < 2, `${line.now}: ${[tapped, half, far, most, end.now].join(", ")}${near(tapped, 0.375) ? "" : `; ${log}`}`);
    };
    try {
      await tapPage(".gt-play");
      await game.playing();
      await tap("pause");
      await game.until(() => document.querySelector(".gt-pp .range-field, .gt-settings-tab"));
      await wait(500);
      const isLow = height < 600;
      if (isLow) {
        await shoot(game, "pause");
        await slideOver("pause", ["Tilt speed", "Thumb speed", "Button size", "Volume"]);
        const line = await watch("Tilt speed");
        await glass.down(1, line.at[2], line.y);
        await glass.slide(1, line.at[3], line.y, 200);
        await shoot(game, "along");
        const on = (await seen()).now;
        await glass.cancel();
        await wait(200);
        const { now } = await seen();
        check("a finger the phone takes away leaves the old number", on !== line.now && now === line.now, `${line.now}, ${on}, ${now}`);
        await glass.down(1, line.at[3], line.y);
        await wait(700);
        await glass.up(1);
        await wait(200);
        check("a finger that only rests on it, too", (await seen()).now === line.now);
        await setIt("pause", "Tilt speed");
        await setIt("pause", "Volume");
        check("and it is saved", JSON.parse(await saved())[0].tiltRatio === 10, await saved());
        await shoot(game, "set");
        await tapPage("All settings");
        await wait(400);
      } else {
        await tapPage("Touch");
        await wait(300);
      }
      await slideOver("settings", ["Thumb speed", "Size"]);
      await setIt("settings", "Size");
      // A list on its way is stopped with a finger: that is no tap on what lies there. How far it runs is never the same.
      const kept = await saved();
      let stops = 0;
      for (let i = 0; i < 6 && stops < 2; i += 1) {
        const line = await watch("Thumb speed");
        // The page of a tablet has no list to slide.
        if (line.room < 40) break;
        await glass.down(1, line.at[3], line.y);
        await glass.slide(1, line.at[3], line.y + UP, 60 + i * 12);
        await glass.up(1);
        const stop = await page.evaluate(async () => {
          const { list } = window.__slider;
          const box = list.getBoundingClientRect();
          for (let [at, still] = [list.scrollTop, 0]; still < 6; still = list.scrollTop === at ? still + 1 : 0) {
            at = list.scrollTop;
            await new Promise(requestAnimationFrame);
            const lines = [...document.querySelectorAll(".range-field input[type=range]")].map((one) => one.getBoundingClientRect());
            const there = lines.find(({ top, bottom }) => top > box.top + 10 && bottom < box.bottom - 10);
            if (there && list.scrollTop - at > 3) return { x: there.x + there.width * 0.8, y: there.y + there.height / 2 };
          }
          return null;
        });
        if (stop) {
          stops += 1;
          await glass.tapAt(stop.x, stop.y, 40);
        }
        // Until the list stands: a tap before that would only stop it.
        await wait(1200);
      }
      if (stops > 0) check("a finger that stops the list sets nothing", (await saved()) === kept, `stopped ${stops} times`);
      else console.log("       no list was stopped on its way");
      await tapPage("Audio");
      await wait(300);
      const [first] = await page.evaluate(() => [...document.querySelectorAll(".range-field .field-label")].map((one) => one.textContent));
      await slideOver("sound", [first]);
      await setIt("sound", first);
      await shoot(game, "sound");
      // What a controller and a keyboard do with it.
      const pressed = await watch(first);
      await page.evaluate(() => {
        const slider = document.querySelector(".range-field input[type=range]");
        slider.focus();
        slider.click();
      });
      await wait(100);
      const clicked = (await seen()).now;
      await page.keyboard.press("ArrowLeft");
      await wait(100);
      const stepped = (await seen()).now;
      check("a press without a place leaves it, an arrow key steps it", clicked === pressed.now && stepped === pressed.now - 1, `${pressed.now}, ${clicked}, ${stepped}`);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  /** A build has nothing to ask but the page itself. */
  async rate(options, check, shoot) {
    // As it was saved before there was a choice: 60, which nobody had picked.
    const storage = { "greytrace.settings.v2": JSON.stringify({ phoneVersion: 1, settings: { graphicsPreset: "phone", fpsCap: 60, touch: { asked: true, ...options.touch } } }) };
    const game = await start({ ...options, storage, early: madeScreen, query: "touch&behaviour&movedebug&perfprobe" });
    const { page, glass, tap, tapPage, until, width, height } = game;
    const setHz = (hz) => page.evaluate((value) => { window.__screen.hz = value; }, hz);
    /** Pictures for so many ms: how many a second, and the share of them that stood as long as the one before. */
    const watch = async (ms) => {
      await page.evaluate(() => { window.__screen.log = []; });
      await wait(ms);
      return page.evaluate(() => {
        const at = window.__screen.log.filter(({ drew }) => drew).map((one) => one.at);
        window.__screen.log = null;
        const long = at.slice(1).map((time, i) => time - at[i]);
        const same = long.slice(1).filter((time, i) => Math.abs(time - long[i]) < 1).length;
        const refresh = 1000 / window.__screen.hz;
        const whole = long.every((time) => Math.abs(time / refresh - Math.round(time / refresh)) < 0.1);
        return { fps: (1000 * long.length) / (at.at(-1) - at[0]), even: same / (long.length - 1), whole };
      });
    };
    const isAbout = ({ fps, even }, wanted, share = 0.93) => Math.abs(fps - wanted) < wanted * 0.05 && even > share;
    const tell = ({ fps, even }) => `${fps.toFixed(1)} a second, ${(even * 100).toFixed(1)}% as long as the one before`;
    const picked = () => page.evaluate(() => [...document.querySelectorAll('.field-row[aria-label="Frame rate"] .chip-btn')]
      .map((one) => `${one.innerText.trim()}${one.classList.contains("active") ? "*" : ""}`).join(" "));
    const saved = () => page.evaluate(() => {
      const { phoneVersion, settings } = JSON.parse(localStorage.getItem("greytrace.settings.v2"));
      return `${phoneVersion} ${settings.fpsCap} ${settings.graphicsPreset}`;
    });
    try {
      await tapPage("Drone range");
      await wait(600);
      await tapPage(".gt-play");
      await game.playing();
      const first = await watch(1500);
      check("a screen of 60: 60 pictures", isAbout(first, 60), tell(first));

      const [sx, sy] = [width * 0.2, height * 0.68];
      /** Metres a second at a steady jog. */
      const jog = async () => {
        await page.evaluate(() => window.__moveDebug.teleport(-56, 0, 0));
        await wait(300);
        await glass.down(1, sx, sy);
        await glass.slide(1, sx, sy - 9 * PER_MM);
        await wait(500);
        const at = () => page.evaluate(() => {
          const { x, z } = window.__moveDebug.state();
          return { x, z, ms: performance.now() };
        });
        const from = await at();
        await wait(1200);
        const to = await at();
        const speed = Math.hypot(to.x - from.x, to.z - from.z) / ((to.ms - from.ms) / 1000);
        await glass.up(1);
        return speed;
      };
      const slowScreen = await jog();
      await setHz(144);
      await wait(7000);
      const quick = await watch(3000);
      // Which of the two it is hangs on this computer and what else it does.
      check("a screen of 144: more than 60, in whole parts of its rate", quick.fps > 68 && quick.even > 0.85 && quick.whole, tell(quick));
      const quickScreen = await jog();
      check("the game is not faster for it", slowScreen > 5 && Math.abs(quickScreen / slowScreen - 1) < 0.04, `${slowScreen.toFixed(2)} and ${quickScreen.toFixed(2)} m/s`);
      await setHz(60);
      await wait(500);
      const again = await watch(1500);
      check("back at 60: 60", isAbout(again, 60), tell(again));

      await tap("pause");
      await wait(400);
      const standing = await watch(1200);
      check("behind the pause 30 at most", standing.fps < 33, tell(standing));
      check("the old save has the screen's rate", (await picked()) === "60 90 120 Screen rate*", await picked());
      await page.evaluate(() => document.querySelector('.field-row[aria-label="Frame rate"]').scrollIntoView({ block: "center" }));
      await wait(200);
      await shoot(game, "pause");
      const hint = () => page.evaluate(() => document.querySelector('.field-row[aria-label="Frame rate"] .field-hint').textContent);
      check("the pause says what the screen has shown", (await hint()).includes("144"), await hint());
      const chip = async (label) => {
        const [x, y] = await page.evaluate((text) => {
          const one = [...document.querySelectorAll('.field-row[aria-label="Frame rate"] .chip-btn')].find((button) => button.innerText.trim() === text);
          one.scrollIntoView({ block: "center" });
          const box = one.getBoundingClientRect();
          return [box.x + box.width / 2, box.y + box.height / 2];
        }, label);
        await wait(150);
        await glass.tapAt(x, y);
        await wait(250);
      };
      await chip("60");
      check("60 is taken and saved", (await picked()) === "60* 90 120 Screen rate" && (await saved()) === "2 60 phone", `${await picked()}, ${await saved()}`);
      check("and what it means on this screen", (await hint()).includes("72"), await hint());
      await setHz(120);
      await tapPage("Resume");
      await game.playing();
      await wait(5000);
      const capped = await watch(2000);
      check("60 on a screen of 120: every second refresh", isAbout(capped, 60), tell(capped));

      await tap("pause");
      await wait(400);
      await tapPage("All settings");
      await wait(300);
      await tapPage("Graphics");
      await wait(300);
      check("the Graphics tab has the same", (await picked()) === "60* 90 120 Screen rate", await picked());
      await chip("120");
      await page.evaluate(() => document.querySelector('.field-row[aria-label="Frame rate"]').scrollIntoView({ block: "center" }));
      await shoot(game, "graphics");
      await tapPage("Medium");
      await wait(2000);
      check("another preset leaves the frame rate alone", (await saved()) === "2 120 medium", await saved());
      await tapPage("Phone");
      await wait(2000);
      check("and back", (await saved()) === "2 120 phone", await saved());
      await page.reload({ waitUntil: "load" });
      await until(() => document.querySelector(".gt-play") && !document.querySelector(".loading-screen"), null, 90_000);
      check("it is still there after loading", (await saved()) === "2 120 phone", await saved());
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async lost(options, check, shoot) {
    const { serve } = require("./limits.cjs");
    const server = await serve(options.dist, 15613);
    const files = fs.readdirSync(path.join(options.dist, "assets")).filter((file) => /\.(js|css)$/.test(file)).sort();
    /** Not on a phone, or not asked for here. */
    const others = /^(ps5-outlet|Report)-/;
    const only = new RegExp(options.files ?? ".");
    const notice = (page) => page.evaluate(() => document.querySelector("[data-part-notice]")?.innerText.replace(/\s+/g, " ") ?? null);
    try {
      for (const file of files.filter((one) => !others.test(one) && only.test(one))) {
        const name = file.replace(/-[^-]{8}\.(\w+)$/, ".$1");
        const game = await start({ ...options, base: "https://localhost:15613", query: "touch", blocked: [`*${file}*`], waits: false, touch: { ...options.touch, asked: !name.startsWith("FirstPlay") } });
        const { page, tap, tapPage, until } = game;
        const isThere = (selector) => page.evaluate((one) => Boolean(document.querySelector(one)), selector);
        try {
          // The menu, or the sentence instead of it.
          const comes = await until(() => (document.querySelector(".gt-play") && !document.querySelector(".loading-screen")) || (document.querySelector("[data-part-notice]") && !document.querySelector(".loading-screen")), null, 40_000).then(() => true, () => false);
          await wait(1800);
          const said = await notice(page);
          await shoot(game, name);
          if (!await isThere(".gt-play")) {
            check(`${name}: no game, and it says so`, comes && said?.startsWith("The game did not load.") && said.endsWith("Reload"), said ?? "nothing");
            continue;
          }
          if (said) await tapPage("Not now");
          await tapPage(".gt-play");
          await until(() => document.querySelector(".phase-playing"), null, 20_000);
          await wait(2500);
          const inPlay = await notice(page);
          if (inPlay) {
            await shoot(game, `${name}-play`);
            check(`${name}: menu there, in play it says so`, /^The buttons did not load\..*Reload$/.test(inPlay), inPlay);
            continue;
          }
          await tap("more");
          await wait(200);
          await tap("guns");
          await wait(700);
          const hasRack = await page.evaluate(() => Boolean(document.querySelector("[data-gun]")));
          await tapPage(RACK_DONE);
          await wait(900);
          await tap("pause");
          await wait(500);
          await shoot(game, `${name}-pause`);
          await tapPage("Resume");
          await wait(500);
          check(`${name}: he plays, has the rack and comes out of the pause`, hasRack && await isThere(".app-shell.playing.phase-playing"), said ?? "it said nothing, nothing was missing");
        } catch (error) {
          await shoot(game, `${name}-stuck`);
          check(`${name}: it goes on`, false, String(error.message ?? error).split("\n")[0]);
        } finally {
          await game.close();
        }
      }
    } finally {
      server.close();
      server.closeAllConnections?.();
    }
  },

  async slow(options, check) {
    const { serve } = require("./limits.cjs");
    const { parts } = require("./loads.cjs");
    const server = await serve(options.dist, 15614);
    const slow = { ...options, cpu: 4, line: 10, site: "https://localhost:15614", trust: server.trust };
    /** What a tap may take here (ms). The goal is 150 on a phone; other work on this PC counts in too. */
    const MOST_MS = 300;
    try {
      await parts.taps(slow, (what, value) => {
        const ms = Number(/^(\d+) ms/.exec(value)?.[1]);
        check(what, what.startsWith("map") ? ms < 1000 : ms <= MOST_MS, value);
      });
      await parts.sounds(slow, (what, value) => {
        if (what.includes("Strake")) check(what, /shots: \w+-strake$/.test(value), value);
        else check(what, what !== "errors", value);
      });
    } finally {
      server.close();
      server.closeAllConnections?.();
    }
  },

  async built(options, check, shoot) {
    const { serve } = require("./limits.cjs");
    const server = await serve(options.dist, 1582);
    const base = "https://localhost:1582";
    const quietPage = (game) => check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    try {
      const plain = await start({ ...options, base, query: "" });
      try {
        await wait(1500);
        await shoot(plain, "plain");
        check("no word of a mouse", !(await plain.page.evaluate(() => document.body.innerText)).includes("needs a mouse"));
        await plain.tapPage(".gt-play");
        // A build has no probe that tells what is in his hands.
        await plain.playing({ empty: true });
        await wait(500);
        check("the bare address plays by touch", await plain.page.evaluate(() => Boolean(document.querySelector(".touch-hud"))));
        await plain.tap("pause");
        await wait(400);
        check("the report stays hidden", !(await plain.page.evaluate(() => document.body.innerText)).includes("Report"));
        quietPage(plain);
      } finally {
        await plain.close();
      }

      const game = await start({ ...options, base, query: "touch&report" });
      const { page, glass, tap, tapPage, press, until, width, height } = game;
      const ammo = () => page.evaluate(() => [...document.querySelectorAll(".touch-plate__rounds")].map((plate) => plate.textContent).join(" "));
      try {
        check("the page is safe (https)", await page.evaluate(() => isSecureContext));
        await wait(1500);
        await shoot(game, "menu");
        for (const name of ["Challenges", "Guns", "Character", "Career"]) {
          if (name === "Guns") await tapPage("Customize");
          await tapPage(name);
          await wait(1800);
          await shoot(game, name.toLowerCase());
        }
        await tapPage("Play");
        await wait(300);
        await tapPage("Movement");
        await wait(300);
        await tapPage("Stations");
        await wait(1500);
        await tapPage(".gt-play");
        await game.playing({ empty: true });
        await shoot(game, "movement");
        await tap("longGun");
        await wait(1500);
        await glass.down(1, width * 0.2, height * 0.68);
        await glass.slide(1, width * 0.2, height * 0.68 - 17 * PER_MM);
        await wait(700);
        await glass.up(1);
        await wait(300);
        check("he sprints on", await page.evaluate(() => document.querySelector(".touch-hud").hasAttribute("data-lock")));
        await tap("jump");
        await wait(300);
        await shoot(game, "movement-run");
        const before = await ammo();
        await press(2, "fire");
        await wait(500);
        await glass.up(2);
        check("fire fires", await ammo() !== before);
        await wait(3000);
        await tap("pause");
        await wait(400);
        await tapPage("Report");
        await wait(200);
        console.log(await page.evaluate(() => document.querySelector(".gt-report textarea").value.replace(/^/gm, "       ")));
        await tapPage("Close");
        await game.setGlass({ width: height, height: width });
        await wait(500);
        await shoot(game, "upright");
        await game.setGlass();
        await wait(500);
        await tapPage("Resume");
        await wait(500);
        check("play goes on", await page.evaluate(() => Boolean(document.querySelector(".app-shell.playing"))));
        await tap("pause");
        await wait(300);
        await tapPage("Back to menu");
        await until(() => document.querySelector(".gt-play"));
        quietPage(game);
      } finally {
        await game.close();
      }
    } finally {
      server.close();
      server.closeAllConnections?.();
    }
  },
};

async function main() {
  const args = process.argv.slice(2);
  const option = (name, fallback) => {
    const at = args.indexOf(`--${name}`);
    return at < 0 ? fallback : args.splice(at, 2)[1];
  };
  const [width, height] = option("size", "844x390").split("x").map(Number);
  const letters = args.includes("--letters");
  if (letters) args.splice(args.indexOf("--letters"), 1);
  const options = {
    width, height, letters,
    insets: option("insets", null)?.split(",").map(Number).reduce((all, edge, at) => ({ ...all, [["left", "top", "right", "bottom"][at]]: edge }), {}) ?? null,
    angle: Number(option("angle", 90)),
    touch: Object.fromEntries((option("touch", null)?.split(",") ?? []).map((part) => part.split("=")).map(([name, text]) => [name, /^(true|false|[\d.]+)$/.test(text) ? JSON.parse(text) : text])),
    as: option("as", "android"), cpu: Number(option("cpu", 1)), scale: Number(option("scale", 1)),
    files: option("files", null),
    dist: option("dist", path.join(__dirname, "../../dist")),
    base: option("base", process.env.GAME_BASE ?? "http://localhost:1420"),
    chrome: option("chrome", process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe"),
  };
  const out = option("out", null);
  if (out) fs.mkdirSync(out, { recursive: true });
  let failed = 0;
  for (const name of args.length > 0 ? args : Object.keys(scenes).filter((name) => !["built", "lost", "slow"].includes(name))) {
    console.log(`\n${name}, ${width}x${height}, ${options.as}${options.angle === 90 ? "" : ", turned round"}`);
    const check = (what, isGood, note = "") => {
      if (!isGood) failed += 1;
      console.log(`${isGood ? "  ok  " : "  BAD "} ${what}${note ? ` (${note})` : ""}`);
    };
    const shoot = async ({ cdp }, shot) => {
      if (!out) return;
      // Not the page's own way: that puts the glass back to its size at the start.
      const { data } = await cdp.send("Page.captureScreenshot", { format: "jpeg", quality: 88 });
      const file = `${name}-${options.as}-${width}x${height}${options.angle === 90 ? "" : "-turned"}-${shot}.jpg`;
      fs.writeFileSync(path.join(out, file), Buffer.from(data, "base64"));
    };
    try {
      await scenes[name](options, check, shoot);
    } catch (error) {
      check("it ran to the end", false, String(error.stack ?? error).split("\n").slice(0, 4).join(" "));
    }
  }
  process.exit(failed > 0 ? 1 : 0);
}

module.exports = { start, aimAt, scenes };
if (require.main === module) void main();
