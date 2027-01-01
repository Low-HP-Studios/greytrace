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
 *   melee    fist, knife and flying ones on D-pad left, beside a gun, in a reload and with the sight up; help and bot level on D-pad right
 *   run      a challenge to its card with the controller; then one with a mouse beside it: not saved
 *   touch    what a layer for fingers can ask of the game, by calls
 *   rest     a controller that lies there and drifts, or is worn, beside a mouse player
 *   twice    the browser lists the controller twice, the copy a little late; then a second one with a loose stick
 *   phone    a hidden page without a blur, and a window that is left while Play still waits
 *   mixed    keys and mouse beside the controller: sprint, crouch, and the loading screen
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
    /** Another one: the same hands so many ms later (null: hands of its own, all at rest but for `otherAxes`). */
    connectOther: (late) => { otherLate = late; other = true; say("gamepadconnected", 1); },
    disconnectOther: () => { say("gamepaddisconnected", 1); other = false; },
    otherAxes: [0, 0, 0, 0],
  };
  let other = false;
  let otherLate = null;
  const past = [];
  const remember = () => { past.push({ at: performance.now(), values: [...values], axes: [...axes] }); };
  for (const name of ["set", "stick", "rest"]) {
    const change = pad[name];
    pad[name] = (...how) => { change(...how); remember(); };
  }
  const NOTHING = { values: values.map(() => 0), axes: [0, 0, 0, 0] };
  const otherShows = () => (otherLate === null
    ? { values: NOTHING.values, axes: pad.otherAxes }
    : past.findLast(({ at }) => at <= performance.now() - otherLate) ?? NOTHING);
  // New objects at every reading, as in Chrome.
  const read = (index = 0, shows = index === 0 ? { values, axes } : otherShows()) => ({
    index, id: pad.id, mapping: pad.mapping, connected: true, timestamp: 0, axes: [...shows.axes],
    buttons: shows.values.map((value) => ({ value, pressed: value > 0.1, touched: value > 0 })),
    vibrationActuator: { effects: ["dual-rumble"], playEffect: async () => { pad.rumble += 1; return "complete"; }, reset: async () => "complete" },
  });
  // `new GamepadEvent` takes no object of our own.
  const say = (type, index) => {
    const event = new Event(type);
    Object.defineProperty(event, "gamepad", { value: read(index) });
    window.dispatchEvent(event);
  };
  navigator.getGamepads = () => { pad.asked += 1; return [pad.connected ? read(0) : null, other ? read(1) : null, null, null]; };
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
  "greytrace.settings.v2": JSON.stringify({ settings: { graphicsPreset: "low", windowMode: "windowed", touch: { asked: true } } }),
  "greytrace.fullscreen-prompt.v1": JSON.stringify("dismissed"),
};

async function start({ base, chrome, mouse = false, query = "behaviour&movedebug", storage = {}, width = 1280, height = 720, early = null }) {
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
    if (early) await page.evaluateOnNewDocument(early);
    await page.evaluateOnNewDocument((entries) => {
      if (sessionStorage.getItem("scene")) return;
      sessionStorage.setItem("scene", "1");
      for (const [key, text] of Object.entries(entries)) localStorage.setItem(key, text);
    }, { ...SETTINGS, ...storage });
    await page.goto(`${base}/?${query}`, { waitUntil: "load" });
    const until = (condition, arg, timeout = 20_000) => page.waitForFunction(condition, { timeout, polling: 50 }, arg);
    // A press in the very moment the loading page goes can have started play already.
    await until(() => document.querySelector(".gt-play, .app-shell.phase-playing") && !document.querySelector(".loading-screen"), null, 90_000);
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
      // A start is with empty hands: the gun button draws the long gun.
      if ((await state()).gun === null) {
        await pad.tap("north");
        await until(() => window.__behaviour.sample().values.player.weapon.weaponRaised);
        await wait(700);
      }
    };
    /** Runs `use(module, arg)` in the page with a module of the game. */
    const inModule = (address, use, arg = null) => page.evaluate(async (end, source, value) => {
      const loaded = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => name.split("?")[0].endsWith(end));
      return new Function("module", "value", `return (${source})(module, value)`)(await import(loaded), value);
    }, address, use.toString(), arg);
    return { browser, page, errors, until, wait, pad, state, play, inModule, close: () => browser.close() };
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

const show = (page, how) => page.evaluate((visibility) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, get: () => visibility });
  document.dispatchEvent(new Event("visibilitychange"));
}, how);

const tapFinger = async (page, find) => {
  const { x, y } = await page.evaluate((source) => {
    const box = new Function(`return (${source})()`)().getBoundingClientRect();
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }, find.toString());
  await page.touchscreen.tap(x, y);
};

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
      await quiet("hidden page", () => show(page, "hidden"), async () => {
        await show(page, "visible");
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

  async melee(options, check, shoot) {
    const saved = (loadout) => ({
      "greytrace.settings.v2": JSON.stringify({
        settings: { graphicsPreset: "low", windowMode: "windowed", loadout: { primary: "forge", sidearm: "wren", ...loadout } },
      }),
    });
    /** Right before the nearest dummy, or on the free sand behind it. */
    const DUMMY = [7.2, 0, -10];
    const stand = (game, away) => game.page.evaluate((x, y, z) => window.__moveDebug.teleport(x, y, z), DUMMY[0], DUMMY[1], DUMMY[2] + away);
    /** Writes down every strike, and how far the sight is up. */
    const watch = ({ page }) => page.evaluate(() => {
      const strikes = window.__strikes = [];
      const look = () => {
        const { melee, knife, weapon, aim } = window.__behaviour.sample().values.player;
        const last = strikes.at(-1);
        if (melee.kind && melee.serial !== window.__lastSerial) {
          window.__lastSerial = melee.serial;
          strikes.push({ serial: melee.serial, at: performance.now(), what: `${melee.weight === "heavy" ? "heavy " : ""}${melee.armed || !knife ? `${melee.hand} ${melee.kind}` : knife.blow}`, armed: melee.armed, reloading: weapon.reload.active, lowest: 1 });
        } else if (melee.kind && last?.serial === melee.serial) {
          if (melee.landed) last.struck = melee.struck;
          last.lowest = Math.min(last.lowest, aim.adsBlend);
        }
        requestAnimationFrame(look);
      };
      look();
    });
    const strikes = ({ page }) => page.evaluate(() => window.__strikes.splice(0));
    const say = (all) => all.map(({ what, struck }) => `${what}: ${struck}`).join(", ");
    const whats = (all) => all.map(({ what }) => what).join();
    const sample = ({ page }) => page.evaluate(() => window.__behaviour.sample().values.player);
    const four = async ({ pad, wait }) => {
      for (let i = 0; i < 4; i += 1) { await pad.tap("left", 60); await wait(450); }
      await wait(300);
    };
    const inJump = async (game, strike = () => game.pad.tap("left", 60)) => {
      await stand(game, 6);
      await game.wait(300);
      await strikes(game);
      await game.pad.tap("south", 120);
      await game.wait(40);
      await strike();
      await game.wait(1100);
      return strikes(game);
    };
    const emptyHands = async ({ pad, wait }) => { await pad.set("north"); await wait(500); await pad.set("north", 0); await wait(1100); };
    // The letters in a picture of a button are lines of their own.
    const label = ({ page }) => page.evaluate(() => [...document.querySelectorAll(".pg-hud__help .pg-hud__row")]
      .map((row) => [...row.querySelectorAll(".pad-print")].map((print) => print.getAttribute("aria-label")).concat(row.innerText.trim().split("\n").at(-1)).join(" | ")));
    const holdHelp = async ({ pad, wait }) => { await pad.set("right"); await wait(700); await pad.set("right", 0); await wait(200); };
    /** The whole list is in the window, and no row is cut. */
    const listFits = ({ page }) => page.evaluate(() => {
      const list = document.querySelector(".pg-hud__help");
      const { left, top, right, bottom } = list.getBoundingClientRect();
      return left >= 0 && top >= 0 && right <= innerWidth && bottom <= innerHeight && list.scrollHeight <= list.clientHeight + 1
        && [...list.children].every((row) => row.scrollWidth <= row.clientWidth + 1);
    });
    /** The nearest dummy lives on, however often it is struck. */
    const heal = (game) => game.pad.tap("down", 60);

    const game = await start({ ...options, storage: saved({}) });
    try {
      const { pad, page, wait, until, state } = game;
      await game.play();
      await watch(game);
      await stand(game, 0.85);
      await wait(400);
      await pad.tap("left", 60);
      await wait(90);
      await shoot(game, "melee-fist-with-gun");
      await wait(700);
      const fist = await strikes(game);
      check("with a gun in the hands: the left fist", whats(fist) === "left punch" && fist[0].armed && fist[0].struck === "target", say(fist));
      await pad.set("left");
      await wait(1800);
      await pad.set("left", 0);
      await wait(200);
      check("held it is one strike", whats(await strikes(game)) === "left punch");
      await heal(game);

      await pad.tap("r2");
      await wait(300);
      await pad.tap("west");
      await wait(300);
      const { ammo: before, reloading } = await state();
      await pad.tap("left", 60);
      await wait(200);
      const cut = await sample(game);
      const inReload = await strikes(game);
      check("in a reload: the fist comes and the magazine waits", reloading && whats(inReload) === "left punch" && !cut.weapon.reload.active, say(inReload));
      await until(() => window.__behaviour.sample().values.player.weapon.reload.active, null, 3000);
      await until(() => !window.__behaviour.sample().values.player.weapon.reload.active, null, 8000);
      check("then the reload is made", (await state()).ammo[0] > before[0], `${before[0]} to ${(await state()).ammo[0]}`);

      const withSight = async (strike) => {
        await wait(600);
        await strikes(game);
        await strike();
        await wait(1100);
        const [one, ...more] = await strikes(game);
        return { what: one?.what, more: more.length, lowest: one?.lowest, up: (await sample(game)).aim.adsBlend };
      };
      await pad.set("l2");
      const byPad = await withSight(() => pad.tap("left", 60));
      const byKey = await withSight(() => page.keyboard.press("g", { delay: 60 }));
      await pad.set("l2", 0);
      check("with the sight up: it goes down for the fist and comes back, as with G",
        byPad.what === "left punch" && byPad.lowest < 0.1 && byPad.up === 1 && byKey.what === byPad.what && byKey.up === 1 && Math.abs(byKey.lowest - byPad.lowest) < 0.1,
        JSON.stringify([byPad, byKey]));
      const flying = await inJump(game);
      check("in a jump beside a gun: the flying left", whats(flying) === "left flying", say(flying));

      await stand(game, 0.85);
      await heal(game);
      await emptyHands(game);
      check("the hands are empty", (await state()).gun === null);
      await strikes(game);
      await four(game);
      const turns = await strikes(game);
      check("empty hands: left, right, left, right", whats(turns) === "left punch,right punch,left punch,right punch" && turns.every(({ struck }) => struck !== undefined), say(turns));
      await heal(game);
      await pad.set("left");
      await wait(1800);
      await pad.set("left", 0);
      await wait(200);
      check("held it is one strike here, too", (await strikes(game)).length === 1);
      check("in a jump: the flying right", whats(await inJump(game)) === "right flying");

      // L2 is the sight's; with nothing in the hands it is the heavy one.
      await stand(game, 0.85);
      await wait(300);
      await strikes(game);
      await pad.set("l2");
      await wait(300);
      await shoot(game, "melee-heavy");
      await wait(1500);
      await pad.set("l2", 0);
      await wait(700);
      const heavy = await strikes(game);
      check("L2 with empty hands: heavy, always the right, and held it goes on", heavy.length > 1 && heavy.every(({ what }) => what === "heavy right punch") && heavy[0].struck === "target", say(heavy));
      await heal(game);
      check("and in a jump", whats(await inJump(game, () => pad.tap("l2"))) === "heavy right flying");
      await stand(game, 6);
      await pad.set("l2");
      await wait(200);
      await pad.tap("north");
      await wait(1500);
      const drawn = await sample(game);
      check("still held as a gun comes it is no aim", (await state()).gun !== null && drawn.aim.adsBlend === 0, `${drawn.aim.adsBlend}`);
      await pad.set("l2", 0);
      await wait(100);
      await pad.set("l2");
      await wait(700);
      check("pressed again it is", (await sample(game)).aim.adsBlend === 1);
      await pad.set("l2", 0);
      await wait(400);
      await emptyHands(game);

      // Help and bot level share D-pad right.
      const hud = () => page.evaluate(() => { const { helpOpen, botDifficulty } = window.__playground.hud(); return { helpOpen, botDifficulty }; });
      const hold = () => holdHelp(game);
      const first = await hud();
      check("closed, nothing of the help is in the picture", (await label(game)).length === 0);
      await pad.tap("right", 60);
      const tapped = await hud();
      check("a tap steps the bot level and opens nothing", tapped.botDifficulty !== first.botDifficulty && !tapped.helpOpen, `${first.botDifficulty} to ${tapped.botDifficulty}`);
      await hold();
      const opened = await hud();
      check("held it opens the help and leaves the level", opened.helpOpen && opened.botDifficulty === tapped.botDifficulty);
      const rows = await label(game);
      check("the list has the fist's own button, Fire for empty hands and how to close it",
        rows.includes("D-pad left | Punch, harder in a jump") && rows.some((row) => row.endsWith(" | With empty hands: punch"))
          && rows.some((row) => /^\S.* \| With empty hands: heavy punch$/.test(row)) && rows.at(-1) === "D-pad right | Hold: hide",
        rows.filter((row) => /punch/i.test(row)).join(" / "));
      check("the list fits its window", await listFits(game));
      await wait(2200);
      await shoot(game, "melee-help-open");
      await hold();
      const closed = await hud();
      check("held again it closes it", !closed.helpOpen && closed.botDifficulty === tapped.botDifficulty);
      await pad.set("right");
      await wait(100);
      await pad.tap("menu");
      await wait(600);
      await pad.tap("south");
      await wait(600);
      await pad.set("right", 0);
      await wait(300);
      check("held into a pause it does nothing later", JSON.stringify(await hud()) === JSON.stringify(closed) && (await state()).playing);
      await game.inModule("/challenges/next-run.ts", ({ startRun }) => startRun("strafers", "forge"));
      await until(() => document.querySelector(".run-bar"), null, 15_000);
      await pad.tap("right", 60);
      await hold();
      check("in a challenge neither does anything", JSON.stringify(await hud()) === JSON.stringify(closed));
      await strikes(game);
      await pad.tap("left", 60);
      await wait(700);
      check("but the fist does", whats(await strikes(game)) === "left punch");
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }

    const cutter = await start({ ...options, storage: saved({ melee: "fantail" }) });
    try {
      const { pad, wait } = cutter;
      await cutter.play();
      await watch(cutter);
      await stand(cutter, 0.85);
      await wait(400);
      await pad.tap("left", 60);
      await wait(700);
      check("a knife stays away while a gun is in the hands", whats(await strikes(cutter)) === "left punch");
      await heal(cutter);
      await emptyHands(cutter);
      await strikes(cutter);
      for (const name of ["slash", "back", "stab"]) {
        await pad.tap("left", 60);
        await wait(80);
        await shoot(cutter, `melee-knife-${name}`);
        await wait(480);
      }
      await pad.tap("left", 60);
      await wait(900);
      const blows = await strikes(cutter);
      check("the knife: slash, back, stab, slash", whats(blows) === "slash,back,stab,slash" && blows[0].struck === "target", say(blows));
      await stand(cutter, 0.85);
      await heal(cutter);
      await pad.tap("l2");
      await wait(1000);
      const heavy = await strikes(cutter);
      check("L2 is the big slash", whats(heavy) === "heavy hook" && heavy[0].struck === "target", say(heavy));
      const flown = await inJump(cutter);
      check("the knife in a jump: the flying slash", whats(flown) === "flying", say(flown));
      await holdHelp(cutter);
      const words = (await label(cutter)).find((row) => /knife/.test(row));
      check("the list says how the knife is used, and fits", /^\S.* \| D-pad left \| With the knife out: strike$/.test(words) && await listFits(cutter), words);
      await shoot(cutter, "melee-help-knife");
      check("no errors with the knife", cutter.errors.length === 0, cutter.errors.slice(0, 3).join(" | "));
    } finally {
      await cutter.close();
    }

    const lab = await start({ ...options, storage: saved({}) });
    try {
      const { pad, page, wait } = lab;
      for (const button of [".gt-mode-option.is-page", '.gt-mv [data-option="lab"]']) {
        await page.evaluate((selector) => document.querySelector(selector).click(), button);
        await wait(500);
      }
      // The page of the maps starts on the picked one; Start is under the list.
      await pad.connect();
      await wait(300);
      const onStart = () => page.evaluate(() => /^start/i.test(document.activeElement?.innerText ?? ""));
      for (let i = 0; i < 6 && !await onStart(); i += 1) await pad.tap("down");
      await lab.play();
      const hud = () => page.evaluate(() => { const { helpOpen, botDifficulty } = window.__playground.hud(); return { helpOpen, botDifficulty }; });
      const first = await hud();
      await pad.tap("right", 60);
      await wait(200);
      check("on the movement map a tap does nothing", JSON.stringify(await hud()) === JSON.stringify(first));
      await pad.set("right");
      await wait(700);
      await pad.set("right", 0);
      check("and the help is there all the same", (await hud()).helpOpen && (await hud()).botDifficulty === first.botDifficulty);
      await shoot(lab, "melee-help-movement");
    } finally {
      await lab.close();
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
          await game.inModule("/input/hands.ts", ({ hands }) => { hands.turnedBy.mouse += 0.2; });
          // As from another tab, for a moment only.
          await game.inModule("/input/hand-settings.ts", ({ handSettings, setHandSettings }) => {
            const before = { ...handSettings };
            setHandSettings({ ...before, pad: { ...before.pad, assist: "strong" } });
            setHandSettings(before);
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
          check("the strongest aim assist of the run is named", result.help === "strong", result.help);
          check("with the mouse beside it: not saved", result.notSaved === "Not saved: two devices." && board.last.length === saved, String(result.notSaved));
        } else {
          check("saved on the controller's board", result.notSaved === null && board?.last.length === saved + 1 && board.rules === 3002, JSON.stringify(board?.rules));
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
      await page.keyboard.press("1");
      await wait(1200);
      const armed = await state();
      // The real layer (phone/play.cjs plays it) would write over the calls in every frame.
      await game.inModule("/input/poll.ts", ({ setTouchLayer }) => setTouchLayer(null));
      await inHands("hands.stick(0, 1, 1, false)");
      await wait(700);
      const jog = await state();
      check("a thumb walks", jog.speed > 5.4, `${jog.speed.toFixed(2)} m/s`);
      // Past a dummy the aim assist would slow it.
      await game.inModule("/input/hand-settings.ts", ({ handSettings, setHandSettings }) => {
        setHandSettings({ ...handSettings, touch: { ...handSettings.touch, assist: "off" } });
      });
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
      check("a finger fires", (await state()).ammo[0] < armed.ammo[0]);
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
      // Past the dead zone, but nobody holds it.
      await page.evaluate(() => { clearInterval(window.__drift); window.__pad.stick("left", 0, 0); window.__pad.stick("right", 0.12, 0); });
      await wait(6000);
      const worn = await state();
      check("a worn stick beside the mouse turns nothing", worn.yaw === after.yaw, `${worn.yaw - after.yaw}`);
      await pad.tap("l1");
      await wait(1300);
      const knocked = await state();
      await wait(3000);
      const left = await state();
      check("nor after a knock on the controller", left.yaw === knocked.yaw, `${left.yaw - knocked.yaw}`);
      await pad.stick("right", 0.6, 0);
      await wait(300);
      check("a real push does turn", Math.abs((await state()).yaw - left.yaw) > 0.05);
      await pad.rest();
      // Hidden without a blur, as before there were controllers: play goes on.
      await show(page, "hidden");
      await wait(200);
      check("a page hidden without a blur does not stop the mouse", (await state()).playing);
      await show(page, "visible");
      await pad.disconnect();
      await wait(300);
      const gone = await state();
      check("pulled out, the mouse player plays on", gone.playing && !/disconnected/.test(gone.text));
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async twice(options, check) {
    const game = await start(options);
    const { pad, state, wait, page } = game;
    try {
      await game.play();
      await game.inModule("/input/hands.ts", ({ hands }) => {
        window.__presses = {};
        hands.onAction((action, down) => { if (down) window.__presses[action] = (window.__presses[action] ?? 0) + 1; });
      });
      const PRESSES = 8;
      for (const late of [8, 20, 60, 0]) {
        await page.evaluate((ms) => { window.__moveDebug.teleport(0, 0, 0); window.__presses = {}; window.__pad.connectOther(ms); }, late);
        await wait(600);
        await pad.stick("left", 0, 1);
        await wait(200);
        await pad.tap("l3");
        await wait(700);
        const { speed } = await state();
        await pad.stick("left", 0, 0);
        for (const button of ["r2", "south"]) {
          // With and without a rest between them.
          for (let i = 0; i < PRESSES; i += 1) { await pad.tap(button); await wait(i % 2 ? 60 : 650); }
        }
        const { fire = 0, jump = 0 } = await page.evaluate(() => window.__presses);
        check(`a copy ${late} ms late takes nothing`, fire === PRESSES && jump === PRESSES && speed > 8.4,
          `fire ${fire}, jump ${jump} of ${PRESSES}, sprint ${speed.toFixed(2)} m/s`);
        await page.evaluate(() => window.__pad.disconnectOther());
        await wait(200);
        if (!(await state()).playing) await pad.tap("south");
        await wait(300);
      }
      await page.evaluate(() => {
        window.__moveDebug.teleport(0, 0, 0);
        window.__pad.connectOther(null);
        window.__wobble = setInterval(() => { window.__pad.otherAxes = [0, -(0.15 + 0.1 * Math.sin(performance.now() / 90)), 0, 0]; }, 5);
      });
      await wait(1500);
      await pad.stick("left", 0, 1);
      await wait(500);
      const least = await page.evaluate(async () => {
        let speed = Infinity;
        for (const end = performance.now() + 2500; performance.now() < end;) {
          speed = Math.min(speed, window.__moveDebug.state().speed);
          await new Promise((resolve) => { requestAnimationFrame(resolve); });
        }
        return speed;
      });
      check("a second one with a loose stick does not stop the run", least > 5.4, `${least.toFixed(2)} m/s at least`);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async phone(options, check) {
    const game = await start({ ...options, query: "behaviour&movedebug&phone&touch", width: 1180, height: 820 });
    const { pad, state, wait, page, until } = game;
    const session = () => game.inModule("/game/session.ts", ({ getSession }) => ({ ...getSession() }));
    const resume = () => [...document.querySelectorAll("button")].find((button) => /^resume/i.test(button.innerText));
    try {
      await game.play();
      for (const way of ["the bottom button", "a finger", "the rack"]) {
        if (way === "the rack") {
          await pad.tap("view");
          await wait(200);
        }
        await show(page, "hidden");
        await wait(200);
        const hidden = await session();
        check(`${way}: a hidden page stops the range`, hidden.away && hidden.overlay !== "none");
        await show(page, "visible");
        await wait(200);
        if (way === "the rack") {
          const { overlay, away } = await session();
          check("behind the rack it goes on by itself", overlay === "guns" && !away, `${overlay} ${away}`);
        }
        if (way === "a finger") await tapFinger(page, resume);
        else await pad.tap(way === "the rack" ? "view" : "south");
        await wait(300);
        const back = await session();
        check(`${way} goes on`, back.overlay === "none", `${back.overlay}, away ${back.away}, by ${back.by}`);
      }
      // Play has to wait, and the window is left meanwhile.
      await pad.tap("menu");
      await wait(200);
      await game.inModule("/game/session.ts", ({ quitToMenu }) => quitToMenu());
      await wait(500);
      await game.inModule("/scene/play-readiness.ts", ({ holdPlay }) => { window.__letGo = holdPlay(); });
      await pad.tap("south");
      await page.evaluate(() => { document.hasFocus = () => false; window.dispatchEvent(new Event("blur")); window.__letGo(); });
      await until(() => document.querySelector(".app-shell.phase-playing"));
      await wait(300);
      const left = await session();
      check("left while Play waited: it starts paused", left.overlay === "pause", left.overlay);
      await page.evaluate(() => { document.hasFocus = () => true; window.dispatchEvent(new Event("focus")); });
      await wait(200);
      await pad.tap("south");
      check("and one press goes on", (await state()).playing);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async mixed(options, check) {
    const game = await start({
      ...options,
      // A thumb that cannot wait.
      early: () => {
        window.__whileLoading = 0;
        let n = 0;
        setInterval(() => {
          if (!document.querySelector(".loading-screen") || !document.querySelector(".gt-play")) {
            if (n > 0) window.__pad.set("south", 0);
            n = 0;
            return;
          }
          if (!window.__pad.connected) window.__pad.connect();
          n += 1;
          window.__pad.set("south", n % 2);
          if (document.querySelector(".app-shell.phase-playing")) window.__whileLoading += 1;
        }, 60);
      },
    });
    const { pad, state, wait, page } = game;
    try {
      const early = await page.evaluate(() => window.__whileLoading);
      check("nothing starts under the loading screen", early === 0, `${early}, ${(await state()).menu ? "menu" : "play, by the press as it went"}`);
      if ((await state()).menu) await game.play();
      const lane = () => page.evaluate(() => window.__moveDebug.teleport(0, 0, 0));
      await lane();
      await pad.set("north");
      await wait(1500);
      await pad.set("north", 0);
      await wait(300);
      await pad.stick("left", 0, 1);
      await pad.set("l2");
      await wait(300);
      await pad.tap("l3");
      await wait(700);
      const empty = await state();
      check("aiming at nothing with empty hands leaves the sprint", empty.gun === null && empty.speed > 9.5, `${empty.speed.toFixed(2)} m/s`);
      await pad.set("l2", 0);
      await lane();
      await page.keyboard.press("ShiftLeft", { delay: 60 });
      await wait(400);
      const shifted = await state();
      check("Shift tapped beside it does not end the sprint", shifted.speed > 9.5, `${shifted.speed.toFixed(2)} m/s`);
      await pad.tap("l3");
      await wait(500);
      check("the next press of the stick does", (await state()).speed < 6.5, `${(await state()).speed.toFixed(2)} m/s`);
      await pad.rest();
      await pad.tap("north");
      await wait(1300);
      await lane();
      await pad.set("l2");
      await pad.stick("left", 0, 1);
      await wait(400);
      await pad.tap("l3");
      await wait(500);
      const aiming = await state();
      check("with the sight up there is no sprint", aiming.aim.ads && aiming.speed < 5.6, `${aiming.speed.toFixed(2)} m/s`);
      await pad.set("l2", 0);
      await lane();
      await wait(300);
      await pad.tap("l3");
      await wait(600);
      const fast = await state();
      await pad.set("l2");
      await wait(500);
      const raised = await state();
      await pad.set("l2", 0);
      await wait(500);
      const after = await state();
      check("the sight ends a sprint, and it does not come back by itself",
        fast.speed > 8.4 && raised.aim.ads && raised.speed < 5.6 && after.speed < 5.7,
        `${[fast, raised, after].map(({ speed }) => speed.toFixed(2))} m/s`);
      await pad.rest();
      await wait(500);

      const crouched = () => page.evaluate(() => window.__moveDebug.sim.view.crouched);
      await pad.tap("east");
      await wait(400);
      check("one tap crouches", await crouched());
      await page.mouse.move(300, 300);
      await page.mouse.move(420, 340, { steps: 8 });
      await page.keyboard.press("KeyL");
      await wait(400);
      check("a knock on the mouse and a key leave him down", await crouched() && (await state()).device === "mouse");
      await page.keyboard.down("KeyC");
      await wait(250);
      const held = await crouched();
      await page.keyboard.up("KeyC");
      await wait(300);
      check("the key for crouch takes it over: down while held, then up", held && !await crouched());
      await pad.tap("east");
      await wait(300);
      const low = await crouched();
      await page.mouse.move(300, 300, { steps: 8 });
      await page.keyboard.press("Space", { delay: 60 });
      await wait(900);
      check("a jump gets him up", low && !await crouched());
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
