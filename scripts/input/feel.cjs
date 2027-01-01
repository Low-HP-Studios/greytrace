/**
 * What a controller is told to feel, in the running game: a made-up controller
 * (pad.cjs) whose motors, and whose PS5 triggers, write down every message.
 * What a hand makes of it only a real one can tell (review/pad/). Needs a
 * running dev server and puppeteer-core, as pad.cjs does.
 *
 *   node <repo>/scripts/input/feel.cjs                       all scenes
 *   node <repo>/scripts/input/feel.cjs range --out shots
 *
 * Scenes:
 *   range     shots, reloads, a kill, a landing and a slide, each at its moment
 *   stops     a spray through everything that must end it, on an Xbox and on a PS5 controller
 *   broken    what must not leave a PS5 controller running or stuck: a frame loop that dies, code that does not load
 *   ps5       connect a PS5 controller, try it, its trigger in play, forget it
 *   melee     a fist and a knife that land are felt once, in the air not at all, and empty hands leave the trigger loose
 *   run       a challenge: the count, Go, and nothing on its card
 *   settings  the part of the Controller tab for each kind of controller, with pictures
 *   beside    a mouse player with a controller on the desk: not one message
 *
 * Options: --base URL, --out PATH, --chrome PATH as in pad.cjs.
 */
const path = require("node:path");
const { aimAt, start } = require("./pad.cjs");

const withGun = (primary, more = {}) => ({
  "greytrace.settings.v2": JSON.stringify({ settings: { graphicsPreset: "low", windowMode: "windowed", loadout: { primary, sidearm: "wren", ...more } } }),
});

const PS5 = "DualSense Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)";

/** Runs in the page before the game: motors that write into `__felt`, and a PS5 controller behind `navigator.hid`. */
function early() {
  const felt = window.__felt = [];
  const note = (kind, { strongMagnitude: strong = 0, weakMagnitude: weak = 0, leftTrigger: left = 0, rightTrigger: right = 0 } = {}) => {
    felt.push({ at: performance.now(), kind, strong, weak, left, right });
    return Promise.resolve("complete");
  };
  const actuator = { effects: ["dual-rumble", "trigger-rumble"], playEffect: note, reset: () => note("reset") };
  window.__motors = actuator;
  const { getGamepads } = navigator;
  navigator.getGamepads = () => getGamepads().map((pad) => pad && { ...pad, vibrationActuator: window.__motors });

  const sent = window.__sent = [];
  const device = {
    opened: false, vendorId: 0x054c, productId: 0x0ce6, collections: [{ outputReports: [{ reportId: 0x02 }] }],
    open: async () => { device.opened = true; },
    close: async () => { device.opened = false; },
    forget: async () => { hid.allowed = []; },
    sendReport: async (id, data) => { sent.push({ at: performance.now(), id, data: [...data] }); },
  };
  const hid = Object.assign(new EventTarget(), {
    device, allowed: [], asked: 0,
    getDevices: async () => hid.allowed,
    requestDevice: async () => {
      hid.asked += 1;
      return hid.answer ? hid.answer() : (hid.allowed = [device]);
    },
  });
  window.__hid = hid;
  Object.defineProperty(Navigator.prototype, "hid", { configurable: true, get: () => hid });
}

const TRIGGER = { 0x05: "loose", 0x25: "wall", 0x21: "push", 0x26: "beat" };

/** Writes down when the game makes its sounds, so that what is felt can be laid beside them. */
const listen = (game) => game.inModule("/game/Audio.ts", ({ sharedAudioManager: audio }) => {
  const heard = window.__heard = [];
  for (const name of ["playGunShot", "playReloadCue", "playHit", "playLanding", "playSlide", "playDryFire"]) {
    const play = audio[name];
    audio[name] = function heardToo(...how) {
      heard.push({ at: performance.now(), name, what: String(how[1] ?? "") });
      return play.apply(this, how);
    };
  }
});
/** Everything since the last call. */
const take = ({ page }) => page.evaluate(() => {
  const all = { felt: window.__felt.splice(0), heard: (window.__heard ?? []).splice(0), sent: window.__sent.splice(0) };
  return all;
});
const reloaded = ({ page }) => page.waitForFunction(
  () => !window.__behaviour.sample().values.player.weapon.reload.active, { timeout: 9000 },
);

const openTab = async ({ page, wait }) => {
  await page.evaluate(() => {
    if (!document.querySelector(".gt-settings")) document.querySelector(".gt-settings-btn").click();
  });
  await wait(300);
  await page.evaluate(() => { [...document.querySelectorAll(".gt-settings button")].find((tab) => /^\s*Controller/i.test(tab.textContent)).click(); });
  await wait(200);
};
const button = ({ page }, name) => page.evaluate((text) => {
  // The last one: "Light" is a strength of the aim assist, too.
  const found = [...document.querySelectorAll(".gt-settings button")].findLast((one) => one.innerText.trim().toLowerCase() === text.toLowerCase());
  if (!found || found.disabled) return false;
  found.click();
  return true;
}, name);
const words = ({ page }) => page.evaluate(() => document.querySelector(".gt-settings").innerText);

const usePs5 = ({ page }) => page.evaluate((id) => { window.__pad.id = id; window.__motors = null; }, PS5);
const isAllOff = ({ data }) => (data[0] & 0x0f) === 0x0f && data[2] === 0 && data[3] === 0 && data[10] === 5 && data[21] === 5;
const sayPs5 = ({ data }) => `${data[2]}/${data[3]}${data[0] & 4 ? ` ${TRIGGER[data[10]]}` : ""}`;

/** One kind of controller through every way out of play. */
async function stopsOn(kind, options, check) {
  const game = await start({ ...options, early, storage: withGun("viper") });
  const { pad, state, wait, page } = game;
  /** What was sent since the last look. */
  const messages = async () => kind.messages(await take(game));
  try {
    if (kind.name === "PS5") {
      await usePs5(game);
      await game.inModule("/game/feel/feel.ts", ({ feltPad }) => feltPad.connect(true));
    }
    await game.play();
    // Into the sky: a bullet that waits through a pause and then kills is felt, and rightly so.
    await pad.stick("right", 0, 1);
    await wait(700);
    await pad.rest();
    const resume = () => pad.tap("south");
    const focus = (has) => page.evaluate((value) => {
      document.hasFocus = () => value;
      window.dispatchEvent(new Event(value ? "focus" : "blur"));
    }, has);
    const show = (visibility) => page.evaluate((value) => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => value });
      document.dispatchEvent(new Event("visibilitychange"));
    }, visibility);
    const unplug = async () => {
      await pad.disconnect();
      // A PS5 controller goes both ways at once, and is known again without a question.
      await page.evaluate(() => {
        window.__hid.device.opened = false;
        window.__hid.dispatchEvent(Object.assign(new Event("disconnect"), { device: window.__hid.device }));
      });
    };
    const ways = [
      ["the pause", () => pad.tap("menu"), resume],
      ["another window", () => focus(false), async () => { await focus(true); await wait(200); await resume(); }],
      ["a hidden page", () => show("hidden"), async () => { await show("visible"); await focus(true); await wait(200); await resume(); }],
      ["the plug", unplug, async () => { await pad.connect(); await wait(200); await resume(); }],
      ["the mouse", async () => { await page.mouse.move(300, 300); await page.mouse.move(460, 360, { steps: 12 }); }, () => pad.tap("l1")],
      ["the main menu", () => game.inModule("/game/session.ts", ({ quitToMenu }) => quitToMenu()), async () => { await wait(300); await pad.tap("south"); await wait(1200); await pad.tap("north"); await wait(1200); }],
    ];
    for (const [name, leave, back] of ways) {
      await pad.set("r2", 0);
      await pad.tap("west");
      await reloaded(game);
      await wait(200);
      await take(game);
      await pad.set("r2");
      await wait(260);
      const before = await messages();
      await leave();
      await wait(150);
      const during = await messages();
      await wait(700);
      const after = await messages();
      check(`${kind.name}, ${name}: still at once and for good`, before.some(kind.runs) && kind.runs(before.at(-1)) && kind.isOff(during.at(-1)) && after.length === 0,
        `${before.length} messages before, then ${during.map(kind.say)}, then ${after.length}`);
      await pad.rest();
      await back();
      await wait(500);
      const { playing, device } = await state();
      const late = await messages();
      // Beside the mouse the range ran on, and with it the reload of the empty gun.
      check(`${kind.name}, ${name}: and back in play`, playing && device === "pad" && (name === "the mouse" || !late.some(kind.runs)), late.map(kind.say).join());
    }
    await pad.set("r2");
    await wait(200);
    await take(game);
    await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
    const last = (await messages()).at(-1);
    check(`${kind.name}, a closed page: still in the same moment`, last !== undefined && kind.isOff(last));
    check(`${kind.name}: no errors`, game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
  } finally {
    await game.close();
  }
}

const scenes = {
  async range(options, check) {
    const game = await start({ ...options, early, storage: withGun("forge") });
    const { pad, state, wait, page } = game;
    try {
      await game.play();
      await listen(game);
      await take(game);
      await wait(400);
      check("standing there is not felt", (await take(game)).felt.length === 0);

      await pad.set("r2");
      await wait(900);
      await pad.set("r2", 0);
      await wait(300);
      const spray = await take(game);
      const shots = spray.heard.filter(({ name }) => name === "playGunShot");
      const starts = spray.felt.filter(({ strong }, index) => strong > 0 && !(spray.felt[index - 1]?.strong > 0));
      const late = shots.map(({ at }) => Math.min(...starts.map((one) => Math.abs(one.at - at))));
      check("every shot of the Forge is a beat of its own, in the frame of its sound",
        shots.length >= 7 && starts.length === shots.length && Math.max(...late) < 8,
        `${shots.length} shots, ${starts.length} beats, ${Math.max(...late).toFixed(1)} ms apart at most, ${spray.felt.length} messages`);
      // The Forge has 0.5 (tests/feel.test.mjs).
      check("at 60% of the gun's strength, with a buzz in the right trigger",
        Math.abs(starts[0].strong - 0.6 * 0.5) < 0.01 && starts[0].right > 0.15 && starts[0].left === 0 && starts[0].kind === "trigger-rumble",
        JSON.stringify(starts[0]));
      check("and it ends still", spray.felt.at(-1).strong === 0);

      const reload = async (name, leads) => {
        await pad.tap("west");
        await reloaded(game);
        await wait(300);
        const { felt, heard } = await take(game);
        const cues = heard.filter((one) => one.name === "playReloadCue");
        const beats = felt.filter(({ weak }, index) => weak > 0 && !(felt[index - 1]?.weak > 0));
        const found = Object.entries(leads).map(([cue, lead]) => {
          const at = cues.find(({ what }) => what === cue)?.at;
          return [cue, at === undefined ? NaN : Math.min(...beats.map((beat) => Math.abs(beat.at - at - lead)))];
        });
        check(`the reload of the ${name} is felt at its touches`, found.every(([, off]) => off < 25),
          `${cues.map(({ what }) => what)}; off by ${found.map(([cue, off]) => `${cue} ${off.toFixed(0)}`)} ms; ${beats.length} beats`);
      };
      await reload("Forge", { magIn: 0 });
      await pad.tap("north");
      await wait(1300);
      await pad.tap("r2");
      await wait(400);
      await take(game);
      // The Wren's sounds begin before their touch.
      await reload("Wren", { magOut: 15, magIn: 115 });
      await pad.tap("north");
      await wait(1300);

      await take(game);
      await pad.tap("south", 120);
      await wait(1300);
      const jump = await take(game);
      check("a jump is felt once, where he lands", jump.felt.filter(({ strong }) => strong > 0).length === 1 &&
        Math.abs(jump.felt[0].at - jump.heard.find(({ name }) => name === "playLanding").at) < 8, JSON.stringify(jump.felt));

      await page.evaluate(() => window.__moveDebug.teleport(0, 0, 0));
      await wait(300);
      await take(game);
      await pad.stick("left", 0, 1);
      await wait(250);
      await pad.tap("l3");
      await wait(700);
      await pad.tap("east");
      await wait(250);
      const slide = await take(game);
      check("a slide is felt as it begins", slide.felt.some(({ strong, at }) => Math.abs(strong - 0.18) < 0.01 &&
        Math.abs(at - slide.heard.find(({ name }) => name === "playSlide").at) < 8), JSON.stringify(slide.felt.slice(0, 2)));
      await pad.rest();
      await wait(1200);

      await page.evaluate(() => window.__moveDebug.teleport(0, 0, -4));
      await wait(300);
      await pad.set("l2");
      await wait(500);
      await take(game);
      let kill = null;
      for (let tries = 0; tries < 10 && !kill; tries += 1) {
        if (!await aimAt(game, "t1")) break;
        await pad.tap("r2", 60);
        await wait(260);
        const { felt, heard } = await take(game);
        const at = heard.findLast(({ name }) => name === "playHit")?.at;
        const seen = felt.find(({ weak }) => Math.abs(weak - 0.6) < 0.001);
        if (at !== undefined && seen) kill = { at, seen };
      }
      check("a kill is felt over the shot", kill !== null && kill.seen.at - kill.at < 8, JSON.stringify(kill));
      await pad.set("l2", 0);
      check("he plays with the controller all along", (await state()).device === "pad" && (await state()).mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  /** With the Viper: its steady run is on at whatever moment somebody leaves. */
  async stops(options, check) {
    const xbox = {
      name: "Xbox", messages: ({ felt }) => felt, runs: ({ strong }) => strong > 0, isOff: ({ kind }) => kind === "reset",
      say: ({ kind, strong }) => `${kind} ${strong.toFixed(2)}`,
    };
    // Its messages have no end of their own.
    const ps5 = {
      name: "PS5", messages: ({ sent }) => sent, runs: ({ data }) => data[2] > 0 || data[3] > 0, isOff: isAllOff, say: sayPs5,
    };
    for (const kind of [xbox, ps5]) await stopsOn(kind, options, check);
  },

  async broken(options, check, shoot) {
    const game = await start({ ...options, early, storage: withGun("viper") });
    const { pad, wait, page } = game;
    try {
      let isOnline = false;
      await page.setRequestInterception(true);
      page.on("request", (request) => {
        if (!isOnline && request.url().includes("ps5-outlet")) void request.abort("internetdisconnected");
        else void request.continue();
      });
      await usePs5(game);
      await pad.connect();
      await wait(200);
      await openTab(game);
      await button(game, "Connect PS5 controller");
      await wait(400);
      check("code that does not load is said in words", /Could not load/.test(await words(game)));
      await shoot(game, "ps5-not-loaded");
      isOnline = true;
      check("the button can be used again", await button(game, "Connect PS5 controller"));
      await wait(400);
      check("and this time it connects", /Connected by cable/.test(await words(game)));
      await page.keyboard.press("Escape");
      await wait(300);
      await page.evaluate(() => { document.activeElement?.blur?.(); });
      await game.play();

      await take(game);
      await pad.set("r2");
      await wait(300);
      const before = (await take(game)).sent.at(-1);
      check("the Viper runs", before.data[2] > 0 && before.data[3] > 0, sayPs5(before));
      const diedAt = await page.evaluate(() => {
        window.__moveDebug.motion.step = () => { throw new Error("made up: a frame that fails"); };
        return performance.now();
      });
      await wait(1500);
      const { sent } = await take(game);
      check("a frame loop that dies takes the motors and the trigger with it", sent.length > 0 && isAllOff(sent.at(-1)) && sent.at(-1).at - diedAt < 400,
        sent.map((one) => `${(one.at - diedAt).toFixed(0)} ms ${sayPs5(one)}`).join("; "));
      await pad.set("r2", 0);
      await wait(500);
      check("and nothing comes after it", (await take(game)).sent.length === 0);
      const strange = game.errors.filter((text) => !/made up: a frame that fails|ERR_INTERNET_DISCONNECTED/.test(text));
      check("no other errors", strange.length === 0, strange.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async ps5(options, check, shoot) {
    const game = await start({ ...options, early, storage: withGun("forge") });
    const { pad, wait, page } = game;
    /** The right trigger as it was told last, and all it was told since the last look. */
    let now = "nothing";
    const right = async () => {
      await wait(120);
      const { sent } = await take(game);
      const told = sent.filter(({ data }) => data[0] & 4).map(({ data }) => TRIGGER[data[10]]);
      now = told.at(-1) ?? now;
      return { now, told, sent };
    };
    try {
      await usePs5(game);
      await pad.connect();
      await wait(200);
      check("nothing is sent and nobody is asked before he wants it", (await take(game)).sent.length === 0 && await page.evaluate(() => window.__hid.asked) === 0);
      await openTab(game);
      check("the tab says it is not connected", /Not connected\./.test(await words(game)) && !/Push back\n/.test(await words(game)));
      await shoot(game, "ps5-before");
      for (const [answer, text] of [["none", /no controller was picked/], ["click", /Click this button with the mouse/]]) {
        await page.evaluate((kind) => {
          window.__hid.answer = kind === "none" ? () => [] : () => { throw new DOMException("no", "SecurityError"); };
        }, answer);
        await button(game, "Connect PS5 controller");
        await wait(150);
        check(`"${answer}" is said in words`, text.test(await words(game)));
      }
      await page.evaluate(() => { window.__hid.answer = null; });
      await button(game, "Connect PS5 controller");
      await wait(400);
      const first = (await take(game)).sent;
      check("connected: all off first", /Connected by cable/.test(await words(game)) && first.length === 1 && isAllOff(first[0]));
      await shoot(game, "ps5-on");

      check("Try it", await button(game, "Try it"));
      await wait(1000);
      await shoot(game, "ps5-trying");
      await wait(5200);
      const tried = await right();
      check("the pressure point, four kicks and a kill, then all off",
        tried.told[0] === "wall" && tried.told.filter((kind) => kind === "beat").length >= 2 && isAllOff(tried.sent.at(-1)) &&
        tried.sent.some(({ data }) => data[2] === 153), `${tried.told}; ${tried.sent.length} messages`);
      await page.keyboard.press("Escape");
      await wait(300);

      await page.evaluate(() => { document.activeElement?.blur?.(); });
      await pad.tap("south");
      await page.waitForFunction(() => document.querySelector(".app-shell.playing.phase-playing"), { timeout: 20_000 });
      await wait(1500);
      check("with empty hands it is loose", (await right()).now === "loose");
      await pad.tap("north");
      await wait(1300);
      check("in play the gun has its pressure point", (await right()).now === "wall");
      await pad.set("r2");
      await wait(500);
      const held = await right();
      check("a held Forge beats, told once", held.told.join() === "beat" && held.now === "beat", `${held.told}; ${held.sent.length} messages`);
      check("the motors go the same way", held.sent.some(({ data }) => data[3] > 70));
      await pad.set("r2", 0);
      check("let go: the pressure point again", (await right()).now === "wall");
      await pad.tap("west");
      check("in a reload it is loose", (await right()).now === "loose");
      await reloaded(game);
      check("then it is back", (await right()).now === "wall");
      await pad.tap("view");
      check("behind the rack it is loose", (await right()).now === "loose");
      await pad.tap("view");
      check("and back", (await right()).now === "wall");
      await pad.set("north");
      await wait(1500);
      await pad.set("north", 0);
      check("with empty hands it is loose", (await right()).now === "loose");
      await pad.tap("north");
      await wait(1300);
      check("a drawn gun has it", (await right()).now === "wall");
      await pad.tap("menu");
      const paused = await right();
      check("a pause: all off", isAllOff(paused.sent.at(-1)));
      await openTab(game);
      check("Light", await button(game, "Light"));
      await shoot(game, "ps5-pause");
      await page.evaluate(() => { document.activeElement?.blur?.(); });
      await pad.tap("menu");
      await wait(300);
      const light = await right();
      check("with Light there is no pressure point", light.now === "loose", `${light.told}`);
      await pad.set("r2");
      const kick = await right();
      check("but the kick", kick.told.includes("beat"), `${kick.told}; ${JSON.stringify(await page.evaluate(() => { const { values } = window.__behaviour.sample(); return [values.session.all, values.player.weapon.id, values.player.weapon.ammo]; }))}`);
      await pad.set("r2", 0);

      await page.evaluate(() => window.__hid.dispatchEvent(Object.assign(new Event("disconnect"), { device: window.__hid.device })));
      await take(game);
      await pad.set("r2");
      await wait(200);
      await pad.set("r2", 0);
      check("pulled out: nothing more is sent", (await take(game)).sent.length === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async melee(options, check) {
    for (const hand of ["fists", "fantail"]) {
      const game = await start({ ...options, early, storage: withGun("forge", hand === "fists" ? {} : { melee: hand }) });
      const { pad, wait, page } = game;
      try {
        await game.play();
        const stand = (away) => page.evaluate((z) => window.__moveDebug.teleport(7.2, 0, z), -10 + away);
        const beatsOf = async (strike) => {
          await wait(500);
          await take(game);
          await strike();
          await wait(700);
          const { felt } = await take(game);
          return felt.filter(({ strong, weak }, index) => strong + weak > 0 && !(felt[index - 1]?.strong + felt[index - 1]?.weak > 0));
        };
        const strike = () => pad.tap("left", 60);
        const one = (beats) => beats.length === 1 && Math.abs(beats[0].strong - 0.18) < 0.01 && Math.abs(beats[0].weak - 0.18) < 0.01;
        await stand(0.85);
        const withGunBeats = await beatsOf(strike);
        check(`${hand}: with a gun the fist that lands is felt once`, one(withGunBeats), JSON.stringify(withGunBeats));
        await pad.tap("down", 60);
        await pad.set("north");
        await wait(500);
        await pad.set("north", 0);
        await wait(1200);
        for (const [name, button] of [["melee", "left"], ["fire", "r2"]]) {
          const beats = await beatsOf(() => pad.tap(button, 60));
          check(`${hand}: with empty hands by ${name}, once`, one(beats), JSON.stringify(beats));
        }
        await pad.tap("down", 60);
        const heavy = await beatsOf(() => pad.tap("l2", 60));
        check(`${hand}: a heavy one is felt more, once`, heavy.length === 1 && Math.abs(heavy[0].strong - 0.42) < 0.01 && Math.abs(heavy[0].weak - 0.3) < 0.01, JSON.stringify(heavy));
        await stand(6);
        const missed = [...await beatsOf(strike), ...await beatsOf(() => pad.tap("r2", 60))];
        check(`${hand}: nothing of a miss`, missed.length === 0, JSON.stringify(missed));
        check(`${hand}: no errors`, game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
      } finally {
        await game.close();
      }
    }

    const game = await start({ ...options, early, storage: withGun("forge") });
    const { pad, wait, page } = game;
    try {
      await usePs5(game);
      await game.inModule("/game/feel/feel.ts", ({ feltPad }) => feltPad.connect(true));
      await game.play();
      await wait(300);
      const told = async () => (await take(game)).sent.filter(({ data }) => data[0] & 4).map(({ data }) => TRIGGER[data[10]]);
      check("PS5: the gun has its pressure point", (await told()).at(-1) === "wall");
      await pad.set("north");
      await wait(500);
      await pad.set("north", 0);
      await wait(1200);
      check("PS5: empty hands are loose", (await told()).at(-1) === "loose");
      await page.evaluate(() => window.__moveDebug.teleport(7.2, 0, -9.15));
      await wait(300);
      await pad.tap("left", 60);
      await wait(700);
      await pad.set("r2");
      await wait(1300);
      await pad.set("r2", 0);
      await wait(400);
      const pushes = (await told()).filter((kind) => kind !== "loose");
      check("PS5: and stay so while they strike, by melee and with the trigger held", pushes.length === 0, pushes.join());
      check("PS5: no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async run(options, check) {
    const game = await start({ ...options, early, storage: withGun("forge") });
    const { pad, wait, page } = game;
    const run = () => game.inModule("/challenges/run-store.ts", ({ getRun }) => getRun().phase);
    const waitFor = async (phase, ms) => {
      for (const end = Date.now() + ms; Date.now() < end; await wait(30)) if (await run() === phase) return true;
      return false;
    };
    try {
      await usePs5(game);
      await game.inModule("/game/feel/feel.ts", ({ feltPad }) => { window.__feltPad = feltPad; });
      await pad.connect();
      await wait(200);
      await page.evaluate(() => window.__feltPad.connect(true));
      await game.play();
      await take(game);
      await game.inModule("/challenges/next-run.ts", ({ startRun }) => startRun("first-shot", "forge"));
      check("it comes to Go", await waitFor("running", 9000));
      await wait(250);
      const { sent } = await take(game);
      const beats = sent.filter(({ data }, index) => data[2] > 0 && !(sent[index - 1]?.data[2] > 0));
      const gaps = beats.slice(1).map(({ at }, index) => at - beats[index].at);
      check("three beats and Go are felt", beats.length === 4 && gaps.every((gap) => Math.abs(gap - 800) < 60), `${gaps.map((gap) => gap.toFixed(0))} ms apart, ${beats.map(({ data }) => data[2])}`);
      const triggers = sent.filter(({ data }) => data[0] & 4).map(({ at, data }) => [TRIGGER[data[10]], at]);
      check("the trigger is loose until Go, then has its pressure point",
        triggers.map(([kind]) => kind).join() === "loose,wall" && Math.abs(triggers[1][1] - beats[3].at) < 40, JSON.stringify(triggers));
      check("it comes to its card", await waitFor("result", 60_000));
      await wait(300);
      const { sent: end } = await take(game);
      check("on the card the trigger is loose and the motors are still", TRIGGER[end.findLast(({ data }) => data[0] & 4).data[10]] === "loose" && end.at(-1).data[2] === 0 && end.at(-1).data[3] === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  async settings(options, check, shoot) {
    const kinds = [
      ["none", null, true, /Press any button/],
      ["xbox", "Xbox 360 Controller (XInput STANDARD GAMEPAD)", true, /They cannot push back/],
      ["silent", "Xbox Wireless Controller", false, /cannot make this controller vibrate/],
      ["ps5", PS5, false, /Connect PS5 controller/i],
    ];
    for (const [width, height] of [[1280, 720], [1920, 1080]]) {
      const game = await start({ ...options, early, width, height });
      const { page, pad, wait } = game;
      try {
        const motors = await page.evaluateHandle(() => window.__motors);
        for (const [name, id, hasMotors, says] of kinds) {
          await pad.disconnect();
          if (id) {
            await page.evaluate((own, has, real) => { window.__pad.id = own; window.__motors = has ? real : null; }, id, hasMotors, motors);
            await pad.connect();
          }
          await wait(200);
          await openTab(game);
          check(`${name} at ${width}: ${says.source}`, says.test(await words(game)) && /Each one on or off/.test(await words(game)) === (hasMotors && id !== null));
          await shoot(game, `settings-${name}-${width}`);
        }
        check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
      } finally {
        await game.close();
      }
    }
  },

  async beside(options, check) {
    const game = await start({ ...options, early, mouse: true, storage: withGun("forge") });
    const { pad, state, wait, page } = game;
    try {
      await pad.connect();
      await page.evaluate(() => document.querySelector(".gt-play").click());
      await page.waitForFunction(() => document.pointerLockElement && document.querySelector(".app-shell.playing"), { timeout: 20_000 });
      await wait(300);
      await page.keyboard.press("1");
      await wait(1200);
      const before = await state();
      await page.mouse.move(640, 360);
      await page.mouse.down();
      await wait(700);
      await page.mouse.up();
      const fired = before.ammo[0] - (await state()).ammo[0];
      await page.keyboard.press("KeyR");
      await wait(400);
      await page.keyboard.press("Space", { delay: 60 });
      await reloaded(game);
      const after = await state();
      const { felt, sent } = await take(game);
      check("he has fired", fired > 4, `${fired} shots`);
      check("not one message to the controller", felt.length === 0 && sent.length === 0 && after.device === "mouse", `${felt.length} and ${sent.length}, ${after.device}`);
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

if (require.main === module) {
  main().catch((error) => {
    console.error(error);
    process.exitCode = 1;
  });
}
