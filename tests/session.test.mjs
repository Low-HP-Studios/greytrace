import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const {
  MENU_SESSION,
  acceptsGameInput,
  attachSessionListeners,
  beginPlay,
  bindSessionScene,
  getSession,
  isHeldByHands,
  isPaused,
  isRangeFrozen,
  loseHands,
  openGunRack,
  quitToMenu,
  reduceSession,
  resumeSession,
  resumeWith,
  subscribeSession,
} = await loadModule("/src/game/session.ts");
const { askedBy, isByFinger } = await loadModule("/src/game/input/who-asks.ts");
const { hands } = await loadModule("/src/game/input/hands.ts");
const { gameNow, isGameFrozen } = await loadModule("/src/game/game-clock.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");

const EVENTS = ["play", "quit", "pause", "openGuns", "resumeRequested", "mouseGranted", "mouseRefused", "mouseLost", "windowLeft", "windowBack", "padResumed", "touchResumed", "handsLost"];
const playing = (overlay, more) => ({ phase: "playing", overlay, hadMouse: true, resuming: false, away: false, by: "mouse", ...more });

// The transition table: overlay after each event, from each overlay ("menu": back in the menu).
const AFTER = {
  play: { none: "none", pause: "pause", guns: "guns", needsMouse: "needsMouse" },
  quit: { none: "menu", pause: "menu", guns: "menu", needsMouse: "menu" },
  pause: { none: "pause", pause: "pause", guns: "guns", needsMouse: "pause" },
  mouseLost: { none: "pause", pause: "pause", guns: "guns", needsMouse: "pause" },
  windowLeft: { none: "pause", pause: "pause", guns: "guns", needsMouse: "pause" },
  windowBack: { none: "none", pause: "pause", guns: "guns", needsMouse: "needsMouse" },
  openGuns: { none: "guns", pause: "pause", guns: "guns", needsMouse: "guns" },
  resumeRequested: { none: "none", pause: "pause", guns: "guns", needsMouse: "needsMouse" },
  mouseGranted: { none: "none", pause: "none", guns: "none", needsMouse: "none" },
  mouseRefused: { none: "needsMouse", pause: "pause", guns: "needsMouse", needsMouse: "needsMouse" },
  padResumed: { none: "none", pause: "none", guns: "none", needsMouse: "none" },
  touchResumed: { none: "none", pause: "none", guns: "none", needsMouse: "none" },
  handsLost: { none: "none", pause: "pause", guns: "guns", needsMouse: "needsMouse" },
};
/** The same while a controller or a finger holds the game, where it differs. */
const AFTER_WITH_HANDS = {
  ...AFTER,
  mouseLost: { ...AFTER.mouseLost, none: "none" },
  mouseRefused: { ...AFTER.mouseRefused, none: "none" },
  handsLost: AFTER.pause,
};
const HOLDER = { mouseGranted: "mouse", padResumed: "pad", touchResumed: "touch" };

for (const event of EVENTS) {
  for (const by of ["mouse", "pad", "touch"]) {
    test(`session: ${event} during play with ${by}`, () => {
      for (const [overlay, after] of Object.entries((by === "mouse" ? AFTER : AFTER_WITH_HANDS)[event])) {
        const before = playing(overlay, { by });
        const next = reduceSession(before, event);
        if (after === "menu") {
          assert.deepEqual(next, MENU_SESSION);
          continue;
        }
        const holder = HOLDER[event] ?? by;
        assert.deepEqual(
          next,
          playing(after, { resuming: event === "resumeRequested", away: event === "windowLeft", by: holder }),
          `from ${overlay}`,
        );
        // The same object when nothing changed, so nobody renders for it.
        if (after === overlay && holder === by && event !== "resumeRequested" && event !== "windowLeft") assert.equal(next, before);
      }
    });
  }
}

test("session: nobody comes back to play while the window is somewhere else", () => {
  for (const event of ["padResumed", "touchResumed"]) {
    for (const overlay of ["pause", "guns"]) {
      const away = playing(overlay, { away: true, by: "pad" });
      assert.equal(reduceSession(away, event), away);
    }
  }
});

test("session: who holds the game", () => {
  assert.deepEqual(["mouse", "pad", "touch"].map((by) => isHeldByHands(playing("none", { by }))), [false, true, true]);
  for (const overlay of ["pause", "guns", "needsMouse"]) assert.equal(isHeldByHands(playing(overlay, { by: "pad" })), false);
  assert.equal(isHeldByHands({ ...MENU_SESSION, by: "pad" }), false);
});

test("session: only Play does something in the menu, and it starts clean", () => {
  for (const event of EVENTS) {
    const next = reduceSession(MENU_SESSION, event);
    if (event === "play") assert.deepEqual(next, playing("none", { hadMouse: false }));
    else assert.equal(next, MENU_SESSION);
  }
});

test("session: an answer from the browser ends the request", () => {
  for (const answer of ["mouseGranted", "mouseRefused"]) {
    assert.equal(reduceSession(playing("pause", { resuming: true }), answer).resuming, false);
  }
});

test("session: the three meanings of paused", () => {
  const answers = (state) => [isPaused(state), acceptsGameInput(state), isRangeFrozen(state)];
  assert.deepEqual(answers(MENU_SESSION), [true, false, false]);
  assert.deepEqual(answers(playing("none")), [false, true, false]);
  assert.deepEqual(answers(playing("pause")), [true, false, true]);
  // The range runs on behind the gun rack, but not while the window is somewhere else.
  assert.deepEqual(answers(playing("guns")), [true, false, false]);
  assert.deepEqual(answers(playing("guns", { away: true })), [true, false, true]);
  assert.deepEqual(answers(playing("needsMouse")), [true, true, true]);
  assert.deepEqual(answers(playing("needsMouse", { hadMouse: false })), [true, true, false]);
});

test("session: whatever happens, the range stands exactly while something covers it", () => {
  const random = createRandom(20261225);
  for (let run = 0; run < 400; run += 1) {
    let state = MENU_SESSION;
    for (let i = 0; i < 60; i += 1) {
      state = reduceSession(state, EVENTS[Math.floor(random() * EVENTS.length)]);
      const { phase, overlay, hadMouse, away } = state;
      const stands = isRangeFrozen(state);
      if (phase === "menu") assert.ok(!stands && state === MENU_SESSION);
      // Play itself never stands, the pause menu always does.
      else if (overlay === "none") assert.ok(!stands && !away);
      else if (overlay === "pause") assert.ok(stands);
      else if (overlay === "guns") assert.equal(stands, away);
      else assert.equal(stands, hadMouse || away);
      // One click that gets the mouse always leads back to play.
      if (phase === "playing") {
        const back = reduceSession(reduceSession(state, "resumeRequested"), "mouseGranted");
        assert.ok(back.overlay === "none" && !isRangeFrozen(back));
        // So does one press of a controller or a finger, once the window is in front.
        for (const event of ["padResumed", "touchResumed"]) {
          const held = reduceSession(reduceSession(state, "windowBack"), event);
          assert.ok(isHeldByHands(held) && !isRangeFrozen(held));
        }
      }
      assert.equal(isRangeFrozen(reduceSession(state, "quit")), false);
    }
  }
});

// ---- The actions and listeners, on a page that only has events and a mouse.
describe("session listeners", () => {
  const saved = {};
  let calls;
  let grants;
  let detach;

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const lockChange = (element) => {
    document.pointerLockElement = element;
    document.dispatchEvent(new Event("pointerlockchange"));
  };
  const key = (type, code, more = {}) =>
    window.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat: false, ...more }));
  const tap = async (code) => {
    key("keydown", code);
    key("keyup", code);
    await settle();
  };
  const overlay = () => getSession().overlay;

  beforeEach(() => {
    for (const name of ["document", "window", "Element"]) saved[name] = globalThis[name];
    globalThis.Element = class {};
    globalThis.document = Object.assign(new EventTarget(), {
      pointerLockElement: null, fullscreenElement: null, visibilityState: "visible", focused: true,
      hasFocus: () => document.focused,
    });
    globalThis.window = Object.assign(new EventTarget(), { focus() {} });
    calls = [];
    grants = true;
    bindSessionScene({
      requestPointerLock: async () => {
        calls.push(`request while ${overlay()}`);
        await null;
        if (grants) lockChange({});
        return grants;
      },
      releasePointerLock: () => {
        calls.push(`release while ${overlay()}`);
        if (document.pointerLockElement) lockChange(null);
      },
      resetForMenu: () => calls.push(`reset in ${getSession().phase}`),
    });
    beginPlay();
    detach = attachSessionListeners();
  });

  afterEach(() => {
    detach();
    quitToMenu();
    bindSessionScene(null);
    Object.assign(globalThis, saved);
  });

  test("session: Play asks for the mouse and runs once it is granted", async () => {
    resumeSession();
    assert.equal(getSession().resuming, true);
    await settle();
    assert.deepEqual(getSession(), playing("none"));
    assert.deepEqual(calls, ["request while none"]);
  });

  test("session: the state changes before the mouse is released", () => {
    document.pointerLockElement = {};
    openGunRack();
    assert.equal(overlay(), "guns");
    assert.deepEqual(calls, ["release while guns"]);
  });

  test("session: Esc pauses on the press, once, also when held", async () => {
    document.pointerLockElement = {};
    key("keydown", "Escape");
    key("keydown", "Escape", { repeat: true });
    key("keyup", "Escape");
    await settle();
    assert.equal(overlay(), "pause");
    assert.deepEqual(calls, ["release while pause"]);
  });

  test("session: Esc closes the gun rack on the release", async () => {
    openGunRack();
    key("keydown", "Escape");
    await settle();
    assert.equal(overlay(), "guns");
    key("keyup", "Escape");
    await settle();
    assert.equal(overlay(), "none");
  });

  test("session: leaving the window cancels the resume of a held Esc", async () => {
    openGunRack();
    key("keydown", "Escape");
    window.dispatchEvent(new Event("blur"));
    key("keyup", "Escape");
    await settle();
    assert.equal(overlay(), "guns");
  });

  test("session: one press that frees the mouse and also sends Esc pauses once", async () => {
    document.pointerLockElement = {};
    lockChange(null);
    assert.equal(overlay(), "pause");
    document.fullscreenElement = {};
    await tap("Escape");
    assert.equal(overlay(), "pause");
    assert.equal(calls.some((call) => call.startsWith("request")), false);
  });

  test("session: Enter resumes, but not on a control that uses it", async () => {
    key("keydown", "Escape");
    const button = Object.assign(new Element(), { closest: () => true });
    const onButton = Object.assign(new Event("keydown"), { code: "Enter", repeat: false });
    Object.defineProperty(onButton, "target", { value: button });
    window.dispatchEvent(onButton);
    await settle();
    assert.equal(overlay(), "pause");
    await tap("Enter");
    assert.equal(overlay(), "none");
  });

  test("session: a refused mouse asks for a click, but leaves the pause menu open", async () => {
    grants = false;
    resumeSession();
    await settle();
    assert.equal(overlay(), "needsMouse");
    key("keydown", "Escape");
    assert.equal(overlay(), "pause");
    resumeSession();
    await settle();
    assert.deepEqual(getSession(), { phase: "playing", overlay: "pause", hadMouse: false, resuming: false, away: false, by: "mouse" });
  });

  test("session: the game clock follows the state, whatever the browser sends", async () => {
    const random = createRandom(7);
    const send = [
      () => key("keydown", "Escape"),
      () => key("keyup", "Escape"),
      () => key("keydown", "Enter"),
      () => window.dispatchEvent(new Event("blur")),
      () => window.dispatchEvent(new Event("focus")),
      () => document.dispatchEvent(new Event("fullscreenchange")),
      () => lockChange(null),
      () => lockChange({}),
      () => resumeSession(),
      () => openGunRack(),
      () => { grants = !grants; },
      () => { quitToMenu(); beginPlay(); },
      () => resumeWith("pad"),
      () => resumeWith("touch"),
      () => loseHands(),
      () => { document.visibilityState = "hidden"; document.dispatchEvent(new Event("visibilitychange")); },
      () => { document.visibilityState = "visible"; document.dispatchEvent(new Event("visibilitychange")); },
      () => { document.focused = !document.focused; },
      () => settle(),
    ];
    let stood = 0;
    for (let i = 0; i < 1200; i += 1) {
      await send[Math.floor(random() * send.length)]();
      assert.equal(isGameFrozen(), isRangeFrozen(getSession()));
      const before = gameNow();
      if (isGameFrozen()) {
        stood += 1;
        assert.equal(gameNow(), before);
      }
    }
    assert.ok(stood > 200);
    quitToMenu();
    assert.equal(isGameFrozen(), false);
  });

  test("session: the range hears of the pause with the clock already stopped", () => {
    document.pointerLockElement = {};
    const told = [];
    const stop = subscribeSession(() => told.push([overlay(), isGameFrozen()]));
    key("keydown", "Escape");
    stop();
    assert.deepEqual(told, [["pause", true]]);
  });

  test("session: behind the gun rack the range runs on, until the window loses the focus", () => {
    openGunRack();
    assert.equal(isGameFrozen(), false);
    window.dispatchEvent(new Event("blur"));
    assert.deepEqual([overlay(), isGameFrozen()], ["guns", true]);
    window.dispatchEvent(new Event("focus"));
    assert.deepEqual([overlay(), isGameFrozen()], ["guns", false]);
  });

  test("session: losing focus or fullscreen pauses", () => {
    window.dispatchEvent(new Event("blur"));
    assert.equal(overlay(), "pause");
    quitToMenu();
    beginPlay();
    document.dispatchEvent(new Event("fullscreenchange"));
    assert.equal(overlay(), "pause");
  });

  test("session: a controller plays without asking for the mouse, and Enter does not take the game from it", async () => {
    askedBy("pad", () => resumeSession());
    assert.deepEqual(getSession(), playing("none", { by: "pad" }));
    await tap("Enter");
    lockChange(null);
    assert.deepEqual(getSession(), playing("none", { by: "pad" }));
    key("keydown", "Escape");
    assert.equal(overlay(), "pause");
    askedBy("pad", () => resumeSession());
    assert.equal(overlay(), "none");
    document.dispatchEvent(new Event("fullscreenchange"));
    assert.equal(overlay(), "pause", "leaving fullscreen pauses here too");
    assert.equal(calls.some((call) => call.startsWith("request")), false);
    // The mouse takes over with a click of its own.
    resumeSession();
    await settle();
    assert.deepEqual(getSession(), playing("none"));
  });

  test("session: a refused mouse does not stop the controller that plays", async () => {
    resumeWith("pad");
    grants = false;
    resumeWith("mouse");
    await settle();
    assert.deepEqual(getSession(), playing("none", { by: "pad" }));
  });

  test("session: a lost controller pauses only the one who plays with it", () => {
    document.pointerLockElement = {};
    lockChange({});
    assert.equal(loseHands(), false);
    assert.equal(overlay(), "none");
    resumeWith("pad");
    assert.equal(loseHands(), true);
    assert.equal(overlay(), "pause");
  });

  const show = (visibilityState) => {
    document.visibilityState = visibilityState;
    document.dispatchEvent(new Event("visibilitychange"));
  };

  test("session: a hidden page pauses and lets go; a phone tells of no blur and no focus, and he is back all the same", () => {
    for (const by of ["pad", "touch"]) {
      for (const next of ["pad", "touch"]) {
        resumeWith(by);
        hands.press(by, "fire", 0);
        show("hidden");
        assert.deepEqual([overlay(), getSession().away, hands.held("fire")], ["pause", true, false]);
        show("visible");
        assert.equal(getSession().away, false);
        resumeWith(next);
        assert.deepEqual(getSession(), playing("none", { by: next }));
      }
    }
    openGunRack();
    show("hidden");
    assert.equal(isGameFrozen(), true);
    show("visible");
    assert.equal(isGameFrozen(), false, "behind the rack the range goes on by itself");
  });

  test("session: a visible page without the focus: a controller waits for it, a finger does not", () => {
    for (const by of ["pad", "touch"]) {
      resumeWith(by);
      show("hidden");
      document.focused = false;
      show("visible");
      assert.equal(getSession().away, by === "pad");
      resumeWith(by);
      assert.equal(overlay(), by === "pad" ? "pause" : "none");
      document.focused = true;
      resumeWith(by);
      assert.equal(overlay(), "none", "a press is enough, whatever the browser forgot to tell");
    }
  });

  test("session: he left while Play waited for the map: it begins with the pause", () => {
    document.focused = false;
    resumeWith("pad");
    assert.deepEqual([overlay(), getSession().away, isGameFrozen()], ["pause", true, true]);
    document.focused = true;
    window.dispatchEvent(new Event("focus"));
    resumeWith("pad");
    assert.deepEqual(getSession(), playing("none", { by: "pad" }));
  });

  test("session: for the mouse only blur and focus count, as they always did", async () => {
    resumeSession();
    await settle();
    const before = getSession();
    show("hidden");
    assert.equal(getSession(), before);
    show("visible");
    openGunRack();
    show("hidden");
    assert.equal(isGameFrozen(), false);
    window.dispatchEvent(new Event("blur"));
    show("visible");
    assert.equal(getSession().away, true, "the focus has not come yet");
    window.dispatchEvent(new Event("focus"));
    assert.equal(getSession().away, false);
  });

  test("session: back to the menu frees the mouse and resets the range", () => {
    document.pointerLockElement = {};
    quitToMenu();
    assert.deepEqual(getSession(), MENU_SESSION);
    assert.deepEqual(calls, ["release while none", "reset in menu"]);
  });

  test("session: a late answer after quitting changes nothing", async () => {
    resumeSession();
    quitToMenu();
    document.pointerLockElement = null;
    await settle();
    assert.equal(getSession(), MENU_SESSION);
  });
});

test("who asks: a mark holds for the call and no longer, and a finger is told by its event", async () => {
  const { whoAsks } = await loadModule("/src/game/input/who-asks.ts");
  const had = globalThis.window;
  globalThis.window = { event: undefined };
  assert.equal(whoAsks(), "mouse");
  assert.equal(askedBy("pad", () => whoAsks()), "pad");
  assert.throws(() => askedBy("pad", () => { throw new Error("no"); }));
  assert.equal(whoAsks(), "mouse");
  globalThis.window = had;
  assert.equal(isByFinger({ type: "click", pointerType: "touch", detail: 1 }), true);
  assert.equal(isByFinger({ type: "click", pointerType: "mouse", detail: 1 }), false);
  assert.equal(isByFinger({ type: "touchend" }), true);
  // Enter on a button.
  assert.equal(isByFinger({ type: "click", pointerType: "", detail: 0 }), false);
  assert.equal(isByFinger(undefined), false);
});
