/**
 * Goes through every page and window with a made-up controller only: each
 * control has to be reached with the d-pad, seen when it is, and left again.
 * Needs a running dev server and puppeteer-core, like pad.cjs beside it.
 *
 *   node <repo>/scripts/input/menus.cjs                    all scenes, at 1280x720
 *   node <repo>/scripts/input/menus.cjs walk --size 1366x650 --out shots
 *
 * Scenes:
 *   walk     all pages, on Guns also the fists and the knife, a question, every tab of the settings, the gun rack and the pause, also with a challenge up
 *   card     the card of a challenge: too early, a held trigger, Again, Other gun, Free practice, Main menu
 *   moves    a movement map: its page, the ghost, off the start by stick, back to the checkpoint and the start, the pause, the card and the next map
 *
 * Options: --size WxH, --base URL, --chrome PATH, --out PATH (folder for pictures of the start of each page)
 */
const path = require("node:path");
const { start } = require("./pad.cjs");

/** Runs in the page: walks from the start of what is open over everything that can be reached. */
async function walkOver({ padFocus }) {
  const address = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => name.split("?")[0].endsWith("/focus/controls.ts"));
  const { listControls } = await import(address);
  const SIDES = { up: 12, down: 13, left: 14, right: 15 };
  const rest = () => ({ values: Array(16).fill(0), leftX: 0, leftY: 0, rightX: 0, rightY: 0 });
  const rowOf = (element) => element.closest(".range-field, .switch-row") ?? element;
  const nameOf = (element) => (element.getAttribute("aria-label") || rowOf(element).innerText || element.type || "").replace(/\s+/g, " ").slice(0, 40);
  let now = performance.now() + 1e6;
  padFocus.step(rest(), now);
  const { layer } = padFocus.shown;
  const first = document.activeElement;
  const all = listControls(layer.root());
  const ways = new Map();
  const covered = new Set();
  const reached = new Set([first]);
  for (const from of reached) {
    const next = new Set();
    ways.set(from, next);
    for (const [side, button] of Object.entries(SIDES)) {
      from.focus({ preventScroll: true });
      padFocus.step(rest(), now += 5000);
      if ((side === "left" || side === "right") && from.matches('input[type="range"], [role="group"]')) continue;
      const pressed = rest();
      pressed.values[button] = 1;
      padFocus.step(pressed, now += 5);
      padFocus.step(rest(), now += 5);
      const to = document.activeElement;
      if (to === from) continue;
      next.add(to);
      reached.add(to);
      const row = to.closest(".switch-row") ?? to;
      const { left, right, top, bottom } = row.getBoundingClientRect();
      const seen = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
      if (!seen || !(row.contains(seen) || seen.contains(row))) covered.add(nameOf(to));
    }
  }
  const home = new Set([first]);
  for (let size = 0; size !== home.size;) {
    size = home.size;
    for (const [from, next] of ways) if ([...next].some((to) => home.has(to))) home.add(from);
  }
  padFocus.goTo(layer.start);
  return {
    layer: layer.id,
    start: nameOf(first),
    count: reached.size,
    // One that shows its own button, like Close in a low window, needs no way to it. The sights of the gun menu have the top button.
    missing: all.filter((control) => !reached.has(control) && !control.matches(".gt-rack-sight") && !control.querySelector(".pad-print")).map(nameOf),
    trapped: [...reached].filter((control) => !home.has(control)).map(nameOf),
    covered: [...covered],
  };
}

/** Runs in the page: a reading of the controller right after every change of the page, before anything else hears of it. */
function readAtOnce({ padFocus }) {
  const rest = { values: Array(16).fill(0), leftX: 0, leftY: 0, rightX: 0, rightY: 0 };
  const menu = document.querySelector(".gt-menu");
  window.__readAtOnce = new MutationObserver(() => padFocus.step(rest, performance.now()));
  window.__readAtOnce.observe(menu, { attributes: true, childList: true, subtree: true });
}

/** As if the 45 seconds were over, with numbers of our own. */
async function endRun({ dispatchRun }) {
  const address = performance.getEntriesByType("resource").map(({ name }) => name).find((name) => name.split("?")[0].endsWith("/game/game-clock.ts"));
  const { gameNow } = await import(address);
  dispatchRun({ type: "timeUp" });
  dispatchRun({
    type: "finish",
    nowMs: gameNow(),
    result: {
      score: 1290, kills: 17, shots: 61, hits: 46, heads: 12, bestBefore: 1265, usualBefore: 1110, last: [900, 1100, 1265, 1290],
      advice: "Shoot sooner. Your first shot comes late.", notSaved: null, device: "pad", help: "standard",
    },
  });
}

const RUNS = "/challenges/run-store.ts";
const isPlaying = () => document.querySelector(".app-shell.playing.phase-playing");

const scenes = {
  walk: async (options, check, shoot) => {
    const game = await start({
      ...options,
      // Some time played, or there is nothing to start over with.
      storage: {
        "greytrace.fullscreen-prompt.v1": "",
        "greytrace.career.controller.v1": JSON.stringify({ version: 1, since: "2026-12-01", seconds: 900, guns: {}, days: {}, runs: {} }),
      },
    });
    try {
      const { page, pad, wait, until } = game;
      const tap = async (name) => { await pad.tap(name, 70); await wait(120); };
      const click = (words) => page.evaluate((text) => {
        const button = [...document.querySelectorAll("button")].find((one) => one.offsetParent && one.innerText.trim().toLowerCase() === text);
        button?.click();
        return button !== undefined;
      }, words);
      const walk = async (name) => {
        await shoot(game, `menus-${options.width}x${options.height}-${name.replaceAll(" ", "-")}`);
        // The made-up controller keeps still meanwhile; the page's own frames would read it in between.
        await page.evaluate(() => { window.__pad.connected = false; });
        await wait(60);
        const { layer, start: first, count, missing, trapped, covered } = await game.inModule("/focus/focus-move.ts", walkOver);
        await page.evaluate(() => { window.__pad.connected = true; });
        const isFine = missing.length + trapped.length + covered.length === 0;
        check(`${name}: every control`, isFine, isFine ? `${layer}, ${count}, from "${first}"` : JSON.stringify({ missing, trapped, covered }));
      };
      const standsOn = (selector) => page.evaluate((what) => document.activeElement?.matches(what) ?? false, selector);
      /** From where he stands, one direction after the other, until he is there. */
      const goTo = async (selector, ...directions) => {
        for (const direction of directions) {
          for (let i = 0; i < 12 && !await standsOn(selector); i += 1) await tap(direction);
        }
        return standsOn(selector);
      };
      /** What opens over a page or in it: every control, and back leads to the button that opened it. */
      const openAndBack = async (name, button, opened, ...ways) => {
        check(`${name}: he gets to its button`, await goTo(button, ...ways));
        await tap("south");
        await wait(300);
        await walk(name);
        await tap("east");
        await wait(200);
        const isGone = await page.evaluate((selector) => !document.querySelector(selector), opened);
        check(`${name}: back leads to its button`, isGone && await standsOn(button), await page.evaluate(() => document.activeElement?.className));
      };
      await pad.connect();
      await wait(300);
      await tap("up");
      await walk("play");
      await openAndBack("account", ".gt-account-btn", ".gt-account-board", "up", "right");
      check("the card of the movement maps", await goTo(".gt-mode-option.is-page", "down", "right"));
      await tap("south");
      await wait(1200);
      await walk("movement");
      await tap("east");
      await wait(300);
      check("back from the movement maps he stands on their card", await standsOn(".gt-mode-option.is-page"), await page.evaluate(() => document.activeElement?.id || document.activeElement?.className));
      for (const [button, page] of [["r1", "challenges"], ["l1", "career"]]) {
        await goTo(".gt-mode-option.is-page", "down", "right");
        await tap("south");
        await wait(600);
        await tap(button);
        await wait(600);
        check(`${button} on the movement maps leads to ${page}`, await game.page.evaluate((id) => document.querySelector(`#gt-tab-${id}`).classList.contains("is-active"), page));
        await tap("east");
        await wait(300);
      }
      await goTo(".gt-play", "down", "left", "up");
      // Every page leaves its place to the next one in that very moment, or he comes back to a tab instead of to Play.
      await game.inModule("/focus/focus-move.ts", readAtOnce);
      for (const there of ["r1", "l1"]) {
        await tap(there);
        await wait(400);
        await tap("east");
        await wait(300);
        check(`back from the page on ${there} he stands on Play`, await standsOn(".gt-play"), await page.evaluate(() => document.activeElement?.id));
      }
      for (const name of ["challenges", "customize", "store", "career"]) {
        await tap("r1");
        await wait(1200);
        if (name !== "customize") {
          await walk(name);
          if (name === "challenges") await openAndBack("guns for a run", ".gt-ch-gun", ".gt-ch-guns", "down", "right");
          continue;
        }
        await walk("guns");
        await click("knife");
        await wait(1500);
        const isEquipped = () => page.evaluate(() => document.querySelector(".gt-sentence").classList.contains("is-worn"));
        for (const [hand, title, side] of [["fantail", "Fantail", "right"], ["fists", "Fists", "left"]]) {
          await page.evaluate(() => document.querySelector(".gt-cz-tiles [aria-checked='true']").focus());
          const there = await goTo(`[data-option="${hand}"]`, side);
          await tap("south");
          await wait(1500);
          const shown = await page.evaluate(() => document.querySelector(".gt-cz-name h1").firstChild.data);
          check(`${title} by controller`, there && shown === title && !await isEquipped(), shown);
          await walk(hand);
          check("Equip wears it", await goTo(".gt-sentence button", "down", "right") && (await tap("south"), await wait(200), await isEquipped()));
        }
        await click("character");
        await wait(3500);
        await walk("character");
        for (const topic of ["cloth", "hair", "hat"]) {
          await page.evaluate((id) => document.querySelector(`.gt-cz-list [data-option="${id}"]`).click(), topic);
          await wait(800);
          await walk(topic);
        }
      }
      const standing = () => page.evaluate(() => document.activeElement?.innerText.trim().split("\n")[0] ?? "");
      await tap("down");
      const onPage = await standing();
      check("there is a question", await click("start over"));
      await wait(200);
      await walk("question");
      await tap("east");
      check("back is its harmless answer", await page.evaluate(() => !document.querySelector('[role="alertdialog"]') && document.querySelector("#gt-career-title") !== null));
      check("and he stands where he was", await standing() === onPage, `${onPage}, ${await standing()}`);
      await tap("menu");
      await wait(300);
      const tabs = await page.evaluate(() => [...document.querySelectorAll(".gt-settings-tab-label")].map((one) => one.innerText.toLowerCase()));
      for (let i = 0; i < tabs.length; i += 1) {
        // A controller's own tab comes first.
        const name = await page.evaluate(() => document.querySelector(".gt-settings-tab.is-active .gt-settings-tab-label").innerText.toLowerCase());
        await walk(`settings ${name}`);
        if (name === "crosshair" && await click("sights")) {
          await wait(300);
          await walk("settings sights");
        }
        await tap("r1");
        await wait(200);
      }
      await tap("east");
      await wait(200);
      check("out of the settings, too", await standing() === onPage, `${onPage}, ${await standing()}`);
      await tap("east");
      await wait(300);
      await page.evaluate(() => window.__readAtOnce.disconnect());
      check("back from there he stands on Play", await standsOn(".gt-play"), await standing());
      await tap("south");
      await until(isPlaying);
      await wait(1500);
      await tap("view");
      await wait(400);
      await walk("rack");
      const sightOf = () => page.evaluate(() => document.activeElement.closest(".gt-rack-gun").querySelector(".gt-rack-sight.is-on").dataset.sight);
      const before = await sightOf();
      await tap("north");
      check("the top button changes the sight of the gun he stands on, and the menu stays", await sightOf() !== before && (await game.state()).session.gunPickerOpen, `${before} to ${await sightOf()}`);
      await tap("east");
      await wait(300);
      await tap("menu");
      await wait(400);
      await walk("pause");
      await tap("east");
      await wait(300);
      const { session, mouseAsked } = await game.state();
      check("back on the range", session.phase === "playing" && !session.pauseMenuOpen);
      await game.inModule("/challenges/next-run.ts", ({ startRun }) => startRun("strafers", "forge"));
      await until(() => document.querySelector(".run-bar"), null, 15_000);
      await wait(300);
      await tap("menu");
      await wait(400);
      await walk("pause in a run");
      const onButton = () => page.evaluate(() => document.activeElement?.innerText ?? "");
      for (let i = 0; i < 15 && await onButton() !== "Restart run"; i += 1) await tap("down");
      await tap("right");
      check("End run is right of Restart run", await onButton() === "End run", await onButton());
      await tap("south");
      await wait(300);
      const ended = await game.inModule(RUNS, ({ getRun }) => getRun().phase);
      check("and it ends the run", ended === "idle", ended);
      check("nobody asked for the mouse", mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  moves: async (options, check, shoot) => {
    const game = await start(options);
    try {
      const { page, pad, wait, until } = game;
      const tap = async (name) => { await pad.tap(name, 70); await wait(150); };
      const run = () => game.inModule("/scene/moves/moves-play.ts", ({ movesPlay, getMovesHud }) => ({ map: movesPlay.run?.map.id, phase: movesPlay.run?.phase, gate: movesPlay.run?.gate, card: getMovesHud().card }));
      const onButton = () => page.evaluate(() => document.activeElement?.innerText.replace(/\s+/g, " ") ?? "");
      const look = (name) => shoot(game, `moves-${options.width}x${options.height}-${name}`);
      /** Every checkpoint without the way between them. */
      const toCard = async () => {
        await page.evaluate(() => window.__moveDebug.teleport(0, 0, 0, 0));
        await wait(250);
        for (let gate = 1; gate <= 5; gate += 1) {
          await game.inModule("/scene/moves/moves-play.ts", ({ movesPlay }, at) => {
            const { back } = movesPlay.run.map.gates[at];
            window.__moveDebug.teleport(back.x, back.y, back.z, back.yaw);
          }, gate);
          await wait(250);
        }
        await until(() => document.querySelector(".mv-card"));
        await wait(700);
      };
      await pad.connect();
      await wait(300);
      await tap("up");
      await tap("down");
      for (let i = 0; i < 6 && !/^movement/i.test(await onButton()); i += 1) await tap("right");
      await tap("south");
      await wait(900);
      check("the page starts at the picked map", /^inlet/i.test(await onButton()), await onButton());
      await tap("down");
      await tap("south");
      await wait(600);
      check("down and a press pick the next one", await page.evaluate(() => document.querySelector('.gt-mv [aria-checked="true"]').dataset.option) === "standpipe");
      await look("page");
      await tap("up");
      await tap("south");
      for (let i = 0; i < 6 && !/^start/i.test(await onButton()); i += 1) await tap("down");
      check("Start is under the list", /^start/i.test(await onButton()), await onButton());
      await tap("south");
      await until(isPlaying);
      await wait(1200);
      await look("start");
      await pad.stick("left", 0, 1);
      await until(() => window.__moveDebug.state().z < 0.5);
      await wait(200);
      await pad.stick("left", 0, 0);
      check("the clock runs once he has left the start", (await run()).phase === "running");
      await page.evaluate(() => window.__moveDebug.teleport(0, 0.5, -35.5, 0));
      await wait(300);
      await page.evaluate(() => window.__moveDebug.teleport(2, 0.5, -38, 0));
      await wait(200);
      await tap("west");
      const { z } = await game.state();
      check("the reload button leads back to the checkpoint", (await run()).gate === 1 && Math.abs(z + 33.5) < 0.3, `${z}`);
      await tap("menu");
      await wait(400);
      await look("pause");
      const words = await page.evaluate(() => [...document.querySelectorAll("button")].filter((one) => one.offsetParent).map((one) => one.innerText.trim()));
      check("no end of a run in the pause", words.includes("Restart run") && !words.includes("End run"));
      for (let i = 0; i < 15 && await onButton() !== "Restart run"; i += 1) await tap("down");
      await tap("south");
      await wait(400);
      check("Restart run", (await run()).phase === "ready" && Math.abs((await game.state()).z - 6) < 0.3);
      await toCard();
      await look("card");
      check("the card starts at Again", await onButton() === "Again", await onButton());
      await tap("south");
      await wait(300);
      check("Again", (await run()).phase === "ready" && !(await run()).card);
      await toCard();
      await tap("right");
      await tap("south");
      await until(() => !document.querySelector(".mv-card") && document.querySelector(".app-shell.playing.phase-playing"));
      await wait(1500);
      check("the next map", (await run()).map === "standpipe", (await run()).map);
      await look("next");
      check("nobody asked for the mouse", (await game.state()).mouseAsked === 0);
      check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
    } finally {
      await game.close();
    }
  },

  card: async (options, check, shoot) => {
    const game = await start(options);
    try {
      const { page, pad, wait, until } = game;
      const tap = async (name) => { await pad.tap(name, 70); await wait(120); };
      const run = () => game.inModule(RUNS, ({ getRun }) => ({ phase: getRun().phase, count: getRun().count }));
      const underWay = async () => { await until(() => document.querySelector(".run-bar"), null, 15_000); await wait(300); };
      const end = async (ms = 750) => { await game.inModule(RUNS, endRun); await wait(ms); };
      const onButton = () => page.evaluate(() => document.activeElement?.innerText ?? "");
      await pad.connect();
      await wait(300);
      await tap("up");
      await tap("r1");
      await wait(300);
      await tap("down");
      await tap("south");
      // Start stands under the list.
      for (let i = 0; i < 6 && !await page.evaluate(() => document.activeElement?.matches(".gt-play")); i += 1) await tap("down");
      await tap("south");
      await underWay();
      await pad.set("r2");
      await wait(300);
      await end(60);
      const { ammo } = await game.state();
      await tap("south");
      check("a press at once does nothing", (await run()).phase === "result");
      await wait(700);
      check("the trigger still held fires nothing", String((await game.state()).ammo) === String(ammo));
      await pad.set("r2", 0);
      check("the card starts at Again", await onButton() === "Again", await onButton());
      await shoot(game, `card-${options.width}x${options.height}`);
      const { count } = await run();
      await tap("south");
      await wait(200);
      const again = await run();
      check("Again counts anew", again.phase === "countdown" && again.count === count + 1);
      await underWay();
      await end();
      await tap("right");
      await tap("south");
      await wait(300);
      check("Other gun opens the rack", (await game.state()).session.gunPickerOpen);
      await tap("right");
      await tap("south");
      await wait(300);
      check("the gun closes it", !(await game.state()).session.gunPickerOpen);
      check("and a new count follows", (await run()).phase === "countdown");
      await underWay();
      await end();
      await tap("east");
      check("back is free practice", (await run()).phase === "idle");
      // The button of the help, held, leads out of the count and out of the run; a tap does nothing.
      for (const where of [".run-count", ".run-bar"]) {
        await game.inModule("/challenges/next-run.ts", ({ startRun }) => startRun("strafers", "forge"));
        await until((name) => document.querySelector(`${name} .run-end .pad-print`), where, 15_000);
        await wait(200);
        await shoot(game, `end${where.replace(".", "-")}`);
        await tap("right");
        check(`${where}: a tap ends nothing`, (await run()).phase !== "idle");
        await pad.tap("right", 450);
        await wait(150);
        check(`${where}: held it ends the run`, (await run()).phase === "idle", (await run()).phase);
      }
      await game.inModule("/challenges/next-run.ts", ({ startRun }) => startRun("strafers", "forge"));
      await underWay();
      await end();
      for (let i = 0; i < 3; i += 1) await tap("right");
      check("the last button is the menu", await onButton() === "Main menu", await onButton());
      await tap("south");
      await wait(500);
      const { menu, mouseAsked } = await game.state();
      check("and it goes there", menu);
      check("nobody asked for the mouse", mouseAsked === 0);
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
    width: 1280,
    height: 720,
  };
  let out = null;
  const args = process.argv.slice(2);
  while (args.length > 0) {
    const word = args.shift();
    if (word === "--base") options.base = args.shift();
    else if (word === "--chrome") options.chrome = args.shift();
    else if (word === "--out") out = args.shift();
    else if (word === "--size") [options.width, options.height] = args.shift().split("x").map(Number);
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

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
