import { toast } from "sonner";
import { getRun, isRunCardUp, subscribeRun } from "../challenges/run-store";
import { feel } from "../feel/feel";
import { gameNow } from "../game-clock";
import { TOUCH_PLAY } from "../internal";
import { isPhone } from "../phone/phone-profile";
import { isMovesCardUp, subscribeMovesHud } from "../scene/moves/moves-play";
import { getSession, isRangeFrozen, loseHands, subscribeSession } from "../session";
import { assist } from "./aim-assist";
import { type DoubleInput, watchDevices } from "./double-input";
import { handSettings, onHandSettings } from "./hand-settings";
import { GO_KEEPS, hands } from "./hands";
import { PadButtons } from "./pad/pad-buttons";
import { publishPadInfo } from "./pad/pad-info";
import { padMenus } from "./pad/pad-menus";
import { PadPlay } from "./pad/pad-play";
import { PadReader } from "./pad/pad-reader";
import { PAD } from "./pad/pad-numbers";
import { type PadButton, restSticks } from "./pad/pad-state";
import { attachTouchSound, stepSoundStart, wakeSound } from "./sound-start";

/**
 * The one place where controllers and fingers are read: before every frame of
 * the range (`range-frame.ts`), and in a loop of its own where there are no
 * such frames or too few. Twice in one picture does no harm: a press is a
 * change against the last reading.
 */

/** The fingers and the tilt of a phone. Its events come by themselves; this brings them into the frame. */
export type TouchLayer = { step: (nowMs: number) => void };
let touchLayer: TouchLayer | null = null;
export function setTouchLayer(layer: TouchLayer | null) {
  touchLayer = layer;
}

export const padReader = new PadReader(() => navigator.getGamepads?.() ?? []);
const buttons = new PadButtons();
const padPlay = new PadPlay(hands);
let double: DoubleInput | null = null;
let seenLetGo = hands.letGoes;
let wasOpen = "none";
let readsAt = 0;

export function pollHands() {
  // eslint-disable-next-line no-restricted-properties -- real time: hands go on while the range stands
  const nowMs = performance.now();
  if (padReader.connected) pollPad(nowMs);
  touchLayer?.step(nowMs);
  stepSoundStart(nowMs);
}

const isKept = (button: PadButton) => {
  const action = padPlay.actionOf(button);
  return action !== null && hands.lastKept.includes(action);
};

/** Somebody has let go of everything: what is really held has to be let go, too, before it counts. */
function followLetGo() {
  if (seenLetGo === hands.letGoes) return;
  seenLetGo = hands.letGoes;
  buttons.arm(isKept);
  padPlay.stop();
}

function pollPad(nowMs: number) {
  if (!document.hasFocus() || document.visibilityState !== "visible") {
    padReader.gap();
    return;
  }
  const reading = padReader.read(nowMs);
  const { pad } = padReader;
  if (reading === "none" || !pad) return;
  readsAt = nowMs;
  const { state } = pad;
  const { current: menus } = padMenus;
  const open = menus.open();
  if (reading === "new" || open !== wasOpen) hands.letGo(gameNow());
  wasOpen = open;
  // Beside the mouse a worn stick on the desk must not turn his view.
  if (open === "none" && getSession().by === "mouse" && nowMs - padReader.inHandAt > PAD.besideMouseMs) restSticks(state);
  padPlay.walk(state);
  followLetGo();
  if (reading === "new") {
    buttons.take(state);
    publishPadInfo(padReader);
  }
  if (padReader.acted) hands.used("pad");
  isMenuOpen = open !== "none";
  buttons.step(state, onButton);
  if (open !== "all" && seenLetGo === hands.letGoes) padPlay.sticks(state, nowMs, gameNow());
  if (isMenuOpen && !isLoading()) menus.step(state, nowMs);
}

let isMenuOpen = false;
/** What lies under the loading screen cannot be clicked either. */
const isLoading = () => document.querySelector(".loading-screen") !== null;
/** One function for all readings: play makes nothing new per frame. */
function onButton(button: PadButton, down: boolean) {
  if (down) {
    wakeSound();
    if (double && !double.padPressed(button, readsAt)) return;
  }
  if (!isMenuOpen) padPlay.button(button, down, readsAt, gameNow());
  else if (down && !isLoading()) padMenus.current.press(button, readsAt);
}

// ── A loop of its own ───────────────────────────────────────

let loop: number | null = null;

/** Behind the menu there are no frames, behind the pause few, and with a low limit a press would come late. */
const needsLoop = () =>
  padReader.connected && (getSession().phase === "menu" || isRangeFrozen(getSession()) ||
    (handSettings.fpsCap > 0 && handSettings.fpsCap < 60));

function runLoop() {
  loop = needsLoop() ? requestAnimationFrame(runLoop) : null;
  pollHands();
}

function checkLoop() {
  if (loop === null && needsLoop()) loop = requestAnimationFrame(runLoop);
}

// ── What starts and ends the reading ────────────────────────

/** Listens until `signal` says no more; the game does it once and for good. */
export function attachHands(signal: AbortSignal, { touches }: { touches: boolean }) {
  // Before anybody else hears of a key or a click.
  double = watchDevices(() => (padReader.connected ? padReader.sticksOutAt : null), touches, signal);
  if (touches || isPhone) attachTouchSound(signal);

  let { phase, overlay } = getSession();
  const removeSession = subscribeSession(() => {
    const now = getSession();
    if (now.phase !== phase || now.overlay !== overlay) {
      hands.letGo(gameNow());
      assist.reset();
    }
    ({ phase, overlay } = now);
    if (now.phase === "menu" || isRangeFrozen(now)) feel.stop();
    checkLoop();
  });

  let run = getRun().phase;
  const removeRun = subscribeRun(() => {
    const before = run;
    run = getRun().phase;
    if (run === before) return;
    // At Go the sight stays up, as with the mouse, and so does the way he goes. The trigger does not.
    // The same at an end in the middle.
    const wasCard = before === "result" || before === "stopped";
    if (run === "running" || (run === "idle" && !wasCard)) hands.letGo(gameNow(), GO_KEEPS, true);
    else if (isRunCardUp() || wasCard) hands.letGo(gameNow(), [], true);
  });
  let hasCard = isMovesCardUp();
  const removeMoves = subscribeMovesHud(() => {
    if (isMovesCardUp() === hasCard) return;
    hasCard = !hasCard;
    hands.letGo(gameNow(), [], true);
  });
  const removeSettings = onHandSettings(checkLoop);
  signal.addEventListener("abort", () => {
    removeSession();
    removeRun();
    removeMoves();
    removeSettings();
  });
  window.addEventListener("pagehide", () => feel.stop(), { signal });

  window.addEventListener("gamepadconnected", ({ gamepad }) => {
    padReader.connect(gamepad);
    publishPadInfo(padReader);
    wakeSound();
    checkLoop();
  }, { signal });
  window.addEventListener("gamepaddisconnected", ({ gamepad }) => {
    const wasHis = padReader.disconnect(gamepad.index);
    publishPadInfo(padReader);
    if (!wasHis) return;
    hands.letGo(gameNow());
    feel.stop();
    // The time played so far is still counted for the controller, so this comes first.
    if (loseHands()) toast("Controller disconnected. The game is paused.");
    // Without one its pictures say nothing, and the window that opens takes the focus for the keys.
    if (!padReader.pad && hands.device === "pad") hands.used(TOUCH_PLAY ? "touch" : "mouse");
  }, { signal });
  // One that was in use before a reload.
  padReader.findConnected();
  publishPadInfo(padReader);
  checkLoop();
}

if (typeof window !== "undefined" && typeof document !== "undefined") {
  attachHands(new AbortController().signal, { touches: TOUCH_PLAY });
}
