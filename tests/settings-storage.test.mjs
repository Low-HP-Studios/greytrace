import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const {
  SETTINGS_STORAGE_KEY,
  SETTINGS_VERSIONS,
  createDefaultPersistedSettings,
  isNewPlayer,
  loadPersistedSettings,
  parsePersistedSettings,
  savePersistedSettings,
} = await loadModule("/src/game/settings/settings-storage.ts");
const { nextStatsBarMode } = await loadModule("/src/game/settings/stats-bar-mode.ts");

const parse = (settings) => parsePersistedSettings({ settings }).settings;

test("a save from before the newer settings keeps its values and gets their defaults", () => {
  const settings = parse({ fov: 70, crouchMode: "toggle", loadout: { primary: "breach", sidearm: "anvil" } });
  assert.equal(settings.fov, 70);
  assert.deepEqual([settings.keybinds.crouch, settings.keybinds.crouchToggle], ["", "KeyC"]);
  assert.deepEqual(settings.loadout, { primary: "breach", sidearm: "anvil", finishes: {}, sights: {} });
  assert.equal(settings.targetColor, "red");
  assert.equal(settings.windowMode, "fullscreen");
});

test("the knife is kept, and anything unknown is the bare fists", () => {
  const read = (melee) => parse({ loadout: { primary: "breach", sidearm: "anvil", melee } }).loadout;
  assert.equal(read("fantail").melee, "fantail");
  // One that is no longer in the game: whoever had it has the one that took its place.
  assert.equal(read("rigger").melee, "fantail");
  for (const melee of [undefined, "fists", "spoon", null, 3, "__proto__"]) assert.ok(!("melee" in read(melee)));
});

test("a save with the older animations has the motion everybody has, and keeps all the rest", () => {
  for (const characterMotion of ["classic", "new"]) {
    const settings = parse({ characterMotion, fov: 70, gunHand: "left" });
    assert.ok(!("characterMotion" in settings));
    assert.deepEqual(settings, parse({ fov: 70, gunHand: "left" }));
  }
});

test("a save from before the new movement keeps its keys, crouch mode and speeds", () => {
  const settings = parse({
    crouchMode: "hold",
    keybinds: { sprint: "KeyV", crouch: "KeyC", jump: "KeyJ" },
    movement: {
      rifleWalkSpeedScale: 0.3, rifleJogSpeedScale: 1.2, rifleRunSpeedScale: 1.25, crouchSpeedScale: 0.6,
      rifleRunForwardThreshold: 0.5, rifleRunLateralThreshold: 0.2,
    },
  });
  const { sprint, crouch, crouchToggle, jump } = settings.keybinds;
  assert.deepEqual([sprint, crouch, crouchToggle, jump], ["KeyV", "KeyC", "", "KeyJ"]);
  // The last two of the old save did nothing any more and are gone.
  assert.deepEqual(settings.movement, {
    rifleWalkSpeedScale: 0.3, rifleJogSpeedScale: 1.2, rifleRunSpeedScale: 1.25, crouchSpeedScale: 0.6,
  });
});

test("target colour and window mode are kept, unknown values are not", () => {
  for (const [key, kept, other] of [
    ["targetColor", "purple", "red"],
    ["windowMode", "windowed", "fullscreen"],
  ]) {
    assert.equal(parse({ [key]: kept })[key], kept);
    assert.equal(parse({ [key]: "gone" })[key], other);
  }
  // The retired desktop build's own mode.
  assert.equal(parse({ windowMode: "borderless" }).windowMode, "fullscreen");
});

test("a save that ended on a movement map starts on the range: they have a page of their own", () => {
  const read = (selectedMapId) => parsePersistedSettings({ settings: {}, selectedMapId }).selectedMapId;
  assert.equal(read("course"), "range");
  for (const id of ["lab", "inlet", "standpipe"]) assert.equal(read(id), "range");
  assert.equal(read("saltern"), "saltern");
});

test("finishes of known guns are kept, the rest is dropped", () => {
  const { finishes } = parse({
    loadout: { finishes: { arc: "sea-chart", wren: "factory", hush: "gone", ghost: "regatta" } },
  }).loadout;
  assert.deepEqual(finishes, { arc: "sea-chart" });
});

test("the stats bar's old on/off switch becomes Full or Off", () => {
  const read = (hudPanels) => parsePersistedSettings({ settings: {}, hudPanels }).hudPanels.statsBar;
  assert.equal(read({ statsBar: true }), "full");
  assert.equal(read({ statsBar: false }), "off");
  assert.equal(read({ performance: false }), "off");
  assert.equal(read({ statsBar: "fps" }), "fps");
  assert.equal(read({ statsBar: "gone" }), "full");
  assert.equal(read(undefined), "full");
});

test("the stance sign is on unless it was switched off", () => {
  const read = (hudPanels) => parsePersistedSettings({ settings: {}, hudPanels }).hudPanels.stanceSign;
  assert.equal(read(undefined), true);
  assert.equal(read({ statsBar: "off" }), true);
  assert.equal(read({ stanceSign: false }), false);
});

test("the voice is on unless it was switched off", () => {
  const read = (settings) => parsePersistedSettings({ settings }).settings.voice;
  assert.deepEqual([read({}), read({ voice: 1 }), read({ voice: false })], [true, true, false]);
});

test("the sign for the boost is on unless it was switched off", () => {
  const read = (settings) => parsePersistedSettings({ settings }).settings.boostTiming;
  assert.deepEqual([read({}), read({ boostTiming: 1 }), read({ boostTiming: false })], [true, true, false]);
});

test("the miss ring is on unless it was switched off", () => {
  const read = (settings) => parsePersistedSettings({ settings }).settings.missRing;
  assert.equal(read({}), true);
  assert.equal(read({ missRing: "yes" }), true);
  assert.equal(read({ missRing: false }), false);
});

test("the mark in the sights takes over what was chosen for the old dots", () => {
  const cases = [
    [{}, { color: "lime", size: 1 }],
    [{ ads: { sniperDotSize: 6, sniperDotColor: "red" }, redDot: { color: "red" } }, { color: "lime", size: 1 }],
    [{ redDot: { color: "cyan" } }, { color: "cyan", size: 1 }],
    [{ ads: { sniperDotColor: "white", sniperDotSize: 9 }, redDot: { color: "cyan" } }, { color: "white", size: 1.5 }],
    [{ ads: { sniperDotSize: 3 } }, { color: "lime", size: 0.5 }],
    [{ ads: { sniperDotSize: 18, sniperDotColor: "beige" } }, { color: "lime", size: 3 }],
  ];
  for (const [crosshair, sight] of cases) {
    assert.deepEqual(parsePersistedSettings({ settings: { crosshair } }).settings.sight, sight);
  }
  const saved = (sight) => parsePersistedSettings({
    ...SETTINGS_VERSIONS,
    settings: { sight, crosshair: { ads: { sniperDotSize: 18, sniperDotColor: "cyan" } } },
  }).settings.sight;
  assert.deepEqual(saved({ color: "red", size: 0.7 }), { color: "red", size: 0.7 }, "only once");
  assert.deepEqual(saved({ color: "mauve", size: 40 }), { color: "lime", size: 3 });
});

test("P steps the stats bar through all modes and back", () => {
  assert.deepEqual(["off", "fps", "full"].map(nextStatsBarMode), ["fps", "full", "off"]);
});

test("an old profile's reset key makes room for reload", () => {
  assert.equal(parse({ keybinds: { reset: "KeyR" } }).keybinds.reset, "KeyT");
  assert.equal(parse({ keybinds: { reset: "KeyR", reload: "KeyG" } }).keybinds.reset, "KeyR");
});

test("3 empties the hands in old saves too, unless the player uses it for something else", () => {
  const unarm = (keybinds) => {
    const read = parse({ keybinds });
    return [read.keybinds.unarm, read.secondKeys.unarm];
  };
  assert.deepEqual(unarm({ unarm: "KeyX" }), ["Digit3", "KeyX"]);
  assert.deepEqual(unarm({ unarm: "KeyL" }), ["Digit3", "KeyL"]);
  assert.deepEqual(unarm({ unarm: "KeyX", jump: "Digit3" }), ["", "KeyX"]);
  assert.deepEqual(unarm({ unarmSlot: "KeyL" }), ["KeyL", "KeyX"]);
  assert.deepEqual(unarm({ unarmSlot: "", unarm: "KeyX" }), ["", "KeyX"]);
  assert.deepEqual(unarm({ unarmSlot: "KeyX", unarm: "KeyX" }), ["KeyX", ""], "one key once");
  assert.deepEqual(unarm(undefined), ["Digit3", "KeyX"]);
});

test("inspect gets the first free key of F, Y, U and I in old saves, once", () => {
  const old = (keybinds, keybindsVersion = 2) => parsePersistedSettings({ keybindsVersion, settings: { keybinds } }).settings.keybinds;
  assert.equal(old(undefined).inspect, "KeyF");
  assert.equal(old({ jump: "KeyF" }).inspect, "KeyY");
  assert.deepEqual([old({ jump: "KeyF", crouch: "KeyY" }).inspect, old({ jump: "KeyF", crouch: "KeyY" }).jump], ["KeyU", "KeyF"]);
  assert.equal(old({ jump: "KeyF", crouch: "KeyY", unarm: "KeyU" }).inspect, "KeyI");
  assert.equal(old({ jump: "KeyF", crouch: "KeyY", unarm: "KeyU", reset: "KeyI" }).inspect, "", "no key, rather than one that does two things");
  // Walk moves off Ctrl first and may take F itself.
  const moved = old({ walkModifier: "ControlLeft", jump: "KeyZ" }, 1);
  assert.deepEqual([moved.walkModifier, moved.inspect], ["KeyF", "KeyY"]);
  assert.equal(old({ walkModifier: "ControlLeft" }, 2).walkModifier, "ControlLeft", "chosen again since: stays");
  assert.equal(old({ inspect: "KeyF", jump: "KeyF" }, SETTINGS_VERSIONS.keybindsVersion).inspect, "KeyF", "the player's own choice");
  assert.equal(old({ inspect: "" }, SETTINGS_VERSIONS.keybindsVersion).inspect, "");
});

test("melee gets G in saves from before it, or the next free key, once", () => {
  const read = (keybinds, secondKeys, keybindsVersion = 4) =>
    parsePersistedSettings({ keybindsVersion, settings: { keybinds, ...(secondKeys && { secondKeys }) } }).settings.keybinds;
  for (const second of [undefined, {}]) {
    assert.equal(read(undefined, second).melee, "KeyG");
    assert.equal(read({ jump: "KeyG" }, second).melee, "KeyY");
    assert.equal(read({ jump: "KeyG", reload: "KeyY", crouch: "KeyU", reset: "KeyI" }, second).melee, "", "none, rather than one that does two things");
    assert.deepEqual([read({ jump: "KeyG" }, second).jump, read({ inspect: "KeyG" }, second).inspect], ["KeyG", "KeyG"], "his keys stay");
  }
  assert.equal(read({}, { peekLeft: "KeyG" }).melee, "KeyY", "his second keys count too");
  assert.equal(read({ jump: "KeyF" }, undefined, 2).inspect, "KeyY");
  assert.equal(read({ jump: "KeyF", crouch: "KeyG" }, undefined, 2).melee, "KeyU", "not the one the inspect has just got");
  assert.equal(read({ melee: "", jump: "KeyL" }, {}).melee, "", "taken off by hand");
  assert.equal(read({ melee: "KeyG", jump: "KeyG" }, {}).melee, "KeyG", "his own choice");
});

describe("in the browser's storage", () => {
  let stored;

  beforeEach(() => {
    stored = new Map();
    globalThis.window = {
      localStorage: {
        getItem: (key) => stored.get(key) ?? null,
        setItem: (key, value) => stored.set(key, value),
        removeItem: (key) => stored.delete(key),
      },
    };
  });
  afterEach(() => {
    delete globalThis.window;
  });

  test("what is saved comes back the same, and migrates only once", () => {
    const saved = createDefaultPersistedSettings();
    Object.assign(saved.settings, { targetColor: "blue", windowMode: "windowed" });
    saved.settings.sensitivity.rifleAds = 1.4;
    saved.settings.loadout = { primary: "kestrel", sidearm: "hornet", finishes: { kestrel: "windrow" }, sights: { kestrel: "irons" } };
    savePersistedSettings(saved);
    assert.deepEqual(loadPersistedSettings(), saved);
    savePersistedSettings(loadPersistedSettings());
    assert.deepEqual(loadPersistedSettings(), saved);
  });

  test("a player is new only until something is saved, also something broken", () => {
    assert.equal(isNewPlayer(), true);
    savePersistedSettings(createDefaultPersistedSettings());
    assert.equal(isNewPlayer(), false);
    stored.set(SETTINGS_STORAGE_KEY, "{nope");
    assert.equal(isNewPlayer(), false);
  });

  test("a broken save gives the defaults", () => {
    stored.set(SETTINGS_STORAGE_KEY, "{nope");
    assert.deepEqual(loadPersistedSettings(), createDefaultPersistedSettings());
  });
});

test("an old save gets the wheel where it is free, once", () => {
  const read = (secondKeys, keybindsVersion = 5, keybinds = {}) => {
    const { settings } = parsePersistedSettings({ keybindsVersion, settings: { keybinds, secondKeys } });
    return [settings.secondKeys.moveForward, settings.secondKeys.jump];
  };
  assert.deepEqual(read({}), ["WheelUp", "WheelDown"]);
  assert.deepEqual(read({ reload: "WheelDown" }), ["WheelUp", ""], "his own key on the wheel stays");
  assert.deepEqual(read({ moveForward: "ArrowUp" }), ["ArrowUp", "WheelDown"], "his own second key stays");
  assert.deepEqual(read({}, 5, { jump: "WheelUp" }), ["", "WheelDown"]);
  // Taken away since then, it stays away.
  assert.deepEqual(read({ moveForward: "", jump: "" }, 6), ["", ""]);
  const older = parsePersistedSettings({ settings: { keybinds: { jump: "Space" } } }).settings;
  assert.deepEqual([older.secondKeys.moveForward, older.secondKeys.jump], ["WheelUp", "WheelDown"]);
});
