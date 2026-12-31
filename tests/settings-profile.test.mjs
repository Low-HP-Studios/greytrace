// What a pasted settings profile may do, and which keys do two things.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { createDefaultPersistedSettings, readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");
const { FIXED_KEYS, findKeyConflicts } = await loadModule("/src/game/settings/key-conflicts.ts");
const { getActionKeys } = await loadModule("/src/game/settings/bindings.ts");
const { DEFAULT_CONTROL_BINDINGS, DEFAULT_SECOND_KEYS } = await loadModule("/src/game/types.ts");

describe("a pasted settings profile", () => {
  test("text without settings is refused, so nothing is lost", () => {
    for (const text of ["", "{oops", "5", "null", "true", '"fov"', "[]", "{}", '{"hello":1}', '{"settings":{}}', '{"settings":5}', '{"settings":{"hello":1}}']) {
      assert.equal(readSettingsProfile(text), null, text);
    }
  });

  test("a whole profile comes back as it was", () => {
    const profile = createDefaultPersistedSettings();
    profile.settings.secondKeys.jump = "WheelDown";
    profile.settings.keybinds.reload = "";
    profile.settings.targetColor = "purple";
    // A knife the game had once is the one that took its place.
    profile.settings.loadout.melee = "rigger";
    const { settings } = readSettingsProfile(JSON.stringify(profile));
    assert.deepEqual([settings.secondKeys.jump, settings.keybinds.reload], ["WheelDown", ""]);
    assert.equal(settings.targetColor, "purple");
    assert.equal(settings.loadout.melee, "fantail");
  });

  test("an old one, the settings without anything round them, still works", () => {
    assert.equal(readSettingsProfile('  {"fov":70,"crouchMode":"toggle"}\n').settings.keybinds.crouchToggle, "KeyC");
  });
});

describe("keys that do two things", () => {
  const withKeys = (keys, second = {}) => findKeyConflicts(getActionKeys({
    keybinds: { ...DEFAULT_CONTROL_BINDINGS, ...keys }, secondKeys: { ...DEFAULT_SECOND_KEYS, ...second },
  }));

  test("none as the game comes", () => {
    assert.equal(withKeys({}).size, 0);
    for (const { code } of FIXED_KEYS) assert.ok(!Object.values(DEFAULT_CONTROL_BINDINGS).includes(code), code);
  });

  test("two actions on one key name each other", () => {
    const conflicts = withKeys({ peekLeft: DEFAULT_CONTROL_BINDINGS.peekRight });
    assert.deepEqual([...conflicts.keys()].sort(), ["peekLeft", "peekRight"]);
    assert.deepEqual(conflicts.get("peekLeft"), [{ code: "KeyE", others: ["Peek right"] }]);
    assert.deepEqual(conflicts.get("peekRight"), [{ code: "KeyE", others: ["Peek left"] }]);
  });

  test("the second keys count like the first, against each other too", () => {
    assert.deepEqual(withKeys({}, { jump: "KeyC" }).get("crouch"), [{ code: "KeyC", others: ["Jump"] }]);
    const wheel = withKeys({ zoom: "KeyB" }, { jump: "WheelUp", moveForward: "WheelUp" });
    assert.deepEqual(wheel.get("jump"), [{ code: "WheelUp", others: ["Move forward"] }]);
    assert.deepEqual([...wheel.keys()].sort(), ["jump", "moveForward", "zoom"]);
  });

  test("the keys that cannot be changed count too", () => {
    assert.deepEqual(withKeys({ reload: "KeyB" }).get("reload")[0].others, ["Guns"]);
    assert.deepEqual(withKeys({ inspect: "KeyH" }).get("inspect")[0].others, ["Help"]);
    assert.deepEqual(withKeys({ jump: "KeyN" }).get("jump")[0].others, ["Bot level"]);
    assert.deepEqual(withKeys({ crouch: "KeyP" }).get("crouch")[0].others, ["Stats bar"]);
  });

  test("no key is no conflict", () => {
    assert.equal(withKeys({ inspect: "", unarm: "" }, { unarm: "" }).size, 0);
  });
});
