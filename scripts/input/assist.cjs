/**
 * Measures the aim assist in the real game, with a made-up thumb on a made-up
 * controller (see pad.cjs, also for what it needs to run).
 *
 *   node <repo>/scripts/input/assist.cjs still             what may never happen: Off, a resting stick, the mouse
 *   node <repo>/scripts/input/assist.cjs bots 3            3 rounds of all four strengths: a thumb that sees late follows a bot
 *   node <repo>/scripts/input/assist.cjs range 3           a dummy, while the player steps left and right
 *   node <repo>/scripts/input/assist.cjs drones 3          a drone
 *   node <repo>/scripts/input/assist.cjs bots 3 shoot      free play: it shoots at whoever is nearest
 *
 * The strengths take turns of 6 s each. Following, they all meet the same target on
 * the same way (its seed) with the same wobble of the hand, so few rounds say
 * something. Shooting hangs on chance: 20 rounds are not many.
 * The thumb is no real person: compare its rows with each other, nothing else.
 */
const { start } = require("./pad.cjs");

/** Across the range, and how far up he looks first. */
const PLACES = { range: [0, -0.03], bots: [56, -0.03], drones: [-56, 0.28] };
/** Whom it follows. */
const ONE = { range: ["t5"], bots: ["bot1"], drones: ["drone1"] };
const TURN_S = 6;
/** The browser forgets the addresses of the game's modules after the first 250. */
const early = () => performance.setResourceTimingBufferSize(5000);

/** Runs in the page: listens in on the assist, with every call's question, answer and time. */
function listenIn({ assist }) {
  const { step } = assist;
  const calls = { count: 0, odd: 0, helped: 0, ms: 0, worstMs: 0, last: null };
  assist.step = (input, out) => {
    const from = performance.now();
    step(input, out);
    const ms = performance.now() - from;
    calls.count += 1;
    calls.ms += ms;
    calls.worstMs = Math.max(calls.worstMs, ms);
    const yaw = input.handYaw + input.tiltYaw;
    const pitch = input.handPitch + input.tiltPitch;
    if (!Object.is(out.yaw, yaw) || !Object.is(out.pitch, pitch) || !Object.is(out.ownYaw, yaw) || !Object.is(out.ownPitch, pitch)) calls.helped += 1;
    if (yaw === 0 && pitch === 0 && (out.yaw !== 0 || out.pitch !== 0)) calls.odd += 1;
    calls.last = input;
  };
  window.__assist = calls;
}

const setStrength = (game, word) => game.inModule("/input/hand-settings.ts", ({ handSettings, setHandSettings }, assist) => {
  setHandSettings({ ...handSettings, pad: { ...handSettings.pad, assist } });
}, word);

async function goTo(game, place) {
  const [x, up] = PLACES[place];
  await game.page.evaluate((at, pitch) => { window.__moveDebug.teleport(at, 0, 0); window.__moveDebug.setPitch(pitch); }, x, up);
  await game.wait(1500);
}

/** Runs in the page: aims and shoots for so long, and says how it went. */
async function play({ seconds, seed, shoots, steps }) {
  const find = (end) => performance.getEntriesByType("resource").map(({ name }) => name).find((name) => name.split("?")[0].endsWith(end));
  const { assistWorld } = await import(find("/input/aim-assist.ts"));
  const { shotLedger } = await import(find("/career/shot-ledger.ts"));
  const { handSettings } = await import(find("/input/hand-settings.ts"));
  let state = seed;
  const random = () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const wrap = (value) => Math.atan2(Math.sin(value), Math.cos(value));
  const got = { shots: 0, hits: 0, heads: 0, kills: 0, frames: 0, on: 0, awayDeg: 0 };
  const stop = shotLedger.listen((shot) => {
    if (shot.kind === null) return;
    got.shots += 1;
    got.hits += shot.hit ? 1 : 0;
    got.heads += shot.head ? 1 : 0;
    got.kills += shot.kills;
  });

  /** Sees all of it so late; the hand lags; and it is never quite right. */
  const SEES_S = 0.19;
  const HAND_S = 0.07;
  const past = [];
  const outline = {};
  let current = null;
  let [handX, handY, noiseX, noiseY] = [0, 0, 0, 0];
  let turned = [];
  let lastYaw = null;
  let lastPitch = 0;
  let lastWay = null;
  let holdsUntil = 0;
  let before = performance.now();
  const start = before;
  const end = before + seconds * 1000;
  window.__pad.set("l2", 1);
  while (performance.now() < end) {
    await new Promise((resolve) => { requestAnimationFrame(resolve); });
    const now = performance.now();
    const dt = Math.min(0.05, (now - before) / 1000);
    before = now;
    if (dt <= 0) continue;
    const { yaw, pitch } = window.__moveDebug.state();
    const eye = window.__eye();
    const world = assistWorld.current;
    const handles = world.getHandles();
    const alive = world.getStore().getShootable().filter(({ id, disabled }) => !disabled && handles.get(id)?.aliveFrom !== undefined);
    const at = (id) => {
      const handle = handles.get(id);
      if (handle.middle) return { x: handle.middle.x, y: handle.middle.y, z: handle.middle.z, w: handle.halfSize.width, h: handle.halfSize.height };
      return handle.hitboxes.getOutline(Math.cos(yaw), -Math.sin(yaw), outline)
        ? { x: outline.x, y: outline.y + 0.1, z: outline.z, w: outline.halfWidth, h: outline.halfHeight } : null;
    };
    const errorTo = (spot) => {
      const [dx, dy, dz] = [spot.x - eye.x, spot.y - eye.y, spot.z - eye.z];
      const flat = Math.hypot(dx, dz);
      return { x: wrap(Math.atan2(-dx, -dz) - yaw), y: Math.atan2(dy, flat) - pitch, metres: Math.hypot(flat, dy) };
    };
    if (!alive.some(({ id }) => id === current)) {
      current = null;
      let best = Infinity;
      for (const { id } of alive) {
        const spot = at(id);
        if (!spot) continue;
        const { x, y, metres } = errorTo(spot);
        if (metres < 45 && Math.hypot(x, y) < best) { best = Math.hypot(x, y); current = id; }
      }
      past.length = 0;
      lastWay = null;
    }
    // How the view was turned since the last frame, by whatever it was: he knows his own hand.
    if (lastYaw !== null) turned.push({ now, x: wrap(yaw - lastYaw), y: pitch - lastPitch });
    lastYaw = yaw;
    lastPitch = pitch;
    turned = turned.filter((part) => part.now > now - SEES_S * 1000);
    let [wantX, wantY] = [0, 0];
    if (current !== null) {
      const spot = at(current);
      const error = errorTo(spot);
      const flat = Math.atan2(-(spot.x - eye.x), -(spot.z - eye.z));
      const way = lastWay === null ? 0 : wrap(flat - lastWay) / dt;
      lastWay = flat;
      past.push({ now, x: error.x, y: error.y, way });
      while (past.length > 1 && past[1].now <= now - SEES_S * 1000) past.shift();
      // The first second is the way there.
      const counts = shoots || now > start + 1000;
      got.frames += counts ? 1 : 0;
      const isOn = Math.abs(error.x) < spot.w / error.metres && Math.abs(error.y) < spot.h / error.metres;
      got.on += isOn && counts ? 1 : 0;
      got.awayDeg += (counts ? 1 : 0) * Math.min(20, Math.hypot(error.x, error.y) * 180 / Math.PI);
      const seen = past[0];
      if (now - seen.now >= SEES_S * 900) {
        const left = {
          x: seen.x - turned.reduce((sum, part) => sum + part.x, 0) + seen.way * SEES_S * 0.7,
          y: seen.y - turned.reduce((sum, part) => sum + part.y, 0),
        };
        wantX = left.x * 6 + seen.way * 0.8;
        wantY = left.y * 6;
        if (Math.hypot(left.x, left.y) < 1.4 * Math.max(spot.w, 0.25) / error.metres) holdsUntil = now + 160;
      }
    }
    const lag = 1 - Math.exp(-dt / HAND_S);
    handX += (wantX - handX) * lag;
    handY += (wantY - handY) * lag;
    // A slow wobble that grows with the way of the hand.
    const drift = Math.exp(-dt / 0.15);
    const size = Math.sqrt(1 - drift * drift);
    noiseX = noiseX * drift + (random() + random() + random() - 1.5) * 2 * size;
    noiseY = noiseY * drift + (random() + random() + random() - 1.5) * 2 * size;
    const strong = 0.02 + 0.22 * Math.hypot(handX, handY);
    // From a turn to the place of the stick: the way back through dead zone and curve.
    const { turn, upDown, aimed, deadRight } = handSettings.pad;
    const full = (turn * Math.PI / 180) * aimed / window.__zoom();
    const askX = -(handX + noiseX * strong) / full;
    const askY = (handY + noiseY * strong) / (full * upDown);
    const length = Math.hypot(askX, askY);
    if (length < 1e-4) window.__pad.stick("right", 0, 0);
    else {
      const out = deadRight + (0.97 - deadRight) * Math.min(1, length) ** (1 / window.__curve);
      window.__pad.stick("right", (askX / length) * out, (askY / length) * out);
    }
    // Pull after pull: bursts and single shots need a new one each time.
    window.__pad.set("r2", shoots && now < holdsUntil && now % 170 < 110 ? 1 : 0);
    if (steps) window.__pad.stick("left", Math.floor((now - start) / 700) % 2 ? 1 : -1, 0);
  }
  window.__pad.rest();
  stop();
  return got;
}

/** Round by round against the same round without help: the mean, and how far it may be off by chance. */
function againstOff(shares, word) {
  const more = shares[word].map((share, i) => share - shares.off[i]);
  const mean = more.reduce((sum, value) => sum + value, 0) / more.length;
  const spread = Math.sqrt(more.reduce((sum, value) => sum + (value - mean) ** 2, 0) / Math.max(1, more.length - 1) / more.length);
  return `${mean >= 0 ? "+" : ""}${mean.toFixed(1)} points against off (give or take ${spread.toFixed(1)})`;
}

async function measure(game, place, rounds, shoots) {
  await goTo(game, place);
  await game.inModule("/input/pad/pad-numbers.ts", ({ PAD }) => { window.__curve = PAD.curveNormal; });
  await game.pad.set("l2", 1);
  await game.pad.stick("right", 0.3, 0);
  await game.wait(300);
  // The place of the camera and the zoom, as the assist was told them.
  await game.page.evaluate(() => {
    window.__eye = () => window.__assist.last.eye;
    window.__zoom = () => window.__assist.last.zoom;
  });
  const sums = {};
  const shares = {};
  const words = ["off", "light", "standard", "strong"];
  for (let round = 0; round < rounds; round += 1) {
    for (let i = 0; i < words.length; i += 1) {
      const word = words[(i + round) % words.length];
      await setStrength(game, word);
      await goTo(game, place);
      if (!shoots) {
        await game.inModule("/input/aim-assist.ts", ({ assistWorld }, [ids, seed]) => {
          assistWorld.current.getStore().setCast({ ids: new Set(ids), respawnMs: null, play: { seed, pattern: "adad" } }, "all");
        }, [ONE[place], 100 + round]);
        await game.wait(200);
      }
      const got = await game.page.evaluate(play, { seconds: TURN_S, seed: 100 + round, shoots, steps: !shoots && place === "range" });
      (shares[word] ??= []).push(100 * got.on / Math.max(1, got.frames));
      const sum = sums[word] ??= {};
      for (const [key, value] of Object.entries(got)) sum[key] = (sum[key] ?? 0) + value;
    }
  }
  for (const word of words) {
    const { shots, hits, heads, kills, frames, on, awayDeg } = sums[word];
    console.log(`${place} ${word.padEnd(8)} on him ${(100 * on / frames).toFixed(1)}% of the time, ${(awayDeg / frames).toFixed(2)} degrees away` +
      (shoots ? `; ${shots} shots, ${(100 * hits / Math.max(1, shots)).toFixed(1)}% hit, ${heads} heads, ${kills} kills` : `; ${againstOff(shares, word)}`));
  }
  const { count, ms, worstMs, odd, helped } = await game.page.evaluate(() => ({ ...window.__assist, last: null }));
  console.log(`${place}: ${count} calls, ${helped} with help, ${(1000 * ms / count).toFixed(0)} microseconds each, the longest ${worstMs.toFixed(2)} ms; turned by itself ${odd} times`);
}

async function still(options, check) {
  const game = await start({ ...options, mouse: true, early });
  const { page, pad, wait, state } = game;
  const calls = () => page.evaluate(() => ({ ...window.__assist, last: null }));
  try {
    await game.inModule("/input/aim-assist.ts", listenIn);
    await setStrength(game, "strong");
    await pad.connect();
    await page.evaluate(() => document.querySelector(".gt-play").click());
    await page.waitForFunction(() => document.pointerLockElement && document.querySelector(".app-shell.playing"), { timeout: 20_000 });
    await wait(1000);
    await goTo(game, "bots");
    for (let i = 0; i < 60; i += 1) {
      await page.mouse.move(400 + 5 * i, 300 + (i % 7));
      await wait(16);
    }
    const byMouse = await calls();
    check("the mouse: never asked", byMouse.count === 0, `${byMouse.count} calls`);

    await setStrength(game, "off");
    await pad.set("l2");
    for (let i = 0; i < 40; i += 1) {
      await pad.stick("right", Math.sin(i / 3) * 0.6, Math.cos(i / 5) * 0.3);
      await wait(50);
    }
    const off = await calls();
    check("Off: every turn is the stick's to the last digit", off.count > 60 && off.helped === 0, `${off.helped} of ${off.count}`);
    await goTo(game, "range");
    await pad.set("l2");
    await setStrength(game, "strong");
    for (let i = 0; i < 40; i += 1) {
      // To and fro over the nearest dummies.
      await pad.stick("right", Math.cos(i / 3) * 0.6, 0);
      await wait(50);
    }
    const strong = await calls();
    check("Strong: it does help", strong.helped > 10, `${strong.helped} of ${strong.count - off.count}`);

    // Bots run through the view, the thumb is at rest, first standing and then walking.
    await pad.rest();
    for (const push of [0, 0.7]) {
      await goTo(game, "bots");
      await pad.set("l2");
      await pad.stick("left", push, 0);
      await wait(500);
      const before = await state();
      let least = Infinity;
      for (let i = 0; i < 20; i += 1) {
        await wait(push ? 100 : 250);
        const { yaw, pitch } = await state();
        least = Math.min(least, yaw === before.yaw && pitch === before.pitch ? 1 : 0);
      }
      check(`a resting stick, ${push ? "walking" : "standing"}: the view stays`, least === 1);
      await pad.rest();
    }
    const after = await calls();
    check("walking it was asked", after.count > strong.count, `${after.count - strong.count} calls`);
    check("it never turned by itself", after.odd === 0);
    check("no errors", game.errors.length === 0, game.errors.slice(0, 3).join(" | "));
  } finally {
    await game.close();
  }
}

async function main() {
  const [what = "still", rounds = "2", how] = process.argv.slice(2);
  const options = {
    base: process.env.GAME_BASE ?? "http://localhost:1420",
    chrome: process.env.CHROME_PATH ?? "C:/Program Files/Google/Chrome/Application/chrome.exe",
  };
  if (what === "still") {
    await still(options, (name, ok, more = "") => {
      if (!ok) process.exitCode = 1;
      console.log(`${ok ? "  ok  " : " FAIL "} ${name}${more ? ` (${more})` : ""}`);
    });
    return;
  }
  if (!PLACES[what]) throw new Error(`Unknown: ${what}. Take still, bots, range or drones`);
  const game = await start({ ...options, early });
  try {
    await game.inModule("/input/aim-assist.ts", listenIn);
    await game.play();
    await measure(game, what, Number(rounds), how === "shoot");
    if (game.errors.length > 0) console.log(game.errors.slice(0, 3).join("\n"));
  } finally {
    await game.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
