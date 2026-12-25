// What a pasted settings profile may do, and which keys do two things.
import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { createDefaultPersistedSettings, readSettingsProfile } = await loadModule("/src/game/settings/settings-storage.ts");
const { FIXED_KEYS, findKeyConflicts } = await loadModule("/src/game/settings/key-conflicts.ts");
const { DEFAULT_CONTROL_BINDINGS } = await loadModule("/src/game/types.ts");

describe("a pasted settings profile", () => {
  test("text without settings is refused, so nothing is lost", () => {
    for (const text of ["", "{oops", "5", "null", "true", '"fov"', "[]", "{}", '{"hello":1}', '{"settings":{}}', '{"settings":5}', '{"settings":{"hello":1}}']) {
      assert.equal(readSettingsProfile(text), null, text);
    }
  });

  test("a whole profile comes back as it was", () => {
    const profile = createDefaultPersistedSettings();
    profile.settings.crouchMode = "toggle";
    profile.settings.targetColor = "purple";
    const { settings } = readSettingsProfile(JSON.stringify(profile));
    assert.equal(settings.crouchMode, "toggle");
    assert.equal(settings.targetColor, "purple");
  });

  test("an old one, the settings without anything round them, still works", () => {
    assert.equal(readSettingsProfile('  {"crouchMode":"toggle"}\n').settings.crouchMode, "toggle");
  });
});

describe("keys that do two things", () => {
  const withKeys = (keys) => findKeyConflicts({ ...DEFAULT_CONTROL_BINDINGS, ...keys });

  test("none as the game comes", () => {
    assert.equal(withKeys({}).size, 0);
    for (const { code } of FIXED_KEYS) assert.ok(!Object.values(DEFAULT_CONTROL_BINDINGS).includes(code), code);
  });

  test("two actions on one key name each other", () => {
    const conflicts = withKeys({ peekLeft: DEFAULT_CONTROL_BINDINGS.peekRight });
    assert.deepEqual([...conflicts.keys()].sort(), ["peekLeft", "peekRight"]);
    assert.deepEqual(conflicts.get("peekLeft"), ["Peek right"]);
    assert.deepEqual(conflicts.get("peekRight"), ["Peek left"]);
  });

  test("the keys that cannot be changed count too", () => {
    assert.deepEqual(withKeys({ reload: "KeyB" }).get("reload"), ["Guns"]);
    assert.deepEqual(withKeys({ inspect: "KeyH" }).get("inspect"), ["Help"]);
    assert.deepEqual(withKeys({ jump: "KeyN" }).get("jump"), ["Bot level"]);
    assert.deepEqual(withKeys({ crouch: "KeyP" }).get("crouch"), ["Stats bar"]);
  });

  test("no key, or both keys for empty hands on one, is no conflict", () => {
    assert.equal(withKeys({ inspect: "", unarmSlot: "" }).size, 0);
    assert.equal(withKeys({ unarmSlot: DEFAULT_CONTROL_BINDINGS.unarm }).size, 0);
  });
});
