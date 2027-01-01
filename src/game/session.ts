import { useSyncExternalStore } from "react";
import { gameNow, setGameFrozen } from "./game-clock";
import { type Device, hands } from "./input/hands";
import { whoAsks } from "./input/who-asks";
import { canResumeWithEscape, isFullscreen, isMouseHeld } from "./session-input";
import type { WeaponSlotId } from "./Weapon";
import type { WeaponId } from "./weapons/catalog";

/**
 * One owner for the play session: menu or playing, and what covers the range.
 * `reduceSession` holds the rules. The actions below it change the state first
 * and then give or ask for the mouse, so the pointerlockchange that follows
 * already finds the new state. What the browser allows is in session-input.ts.
 *
 * With mouse and keyboard the mouse decides whether play runs: overlays stay
 * open until the browser grants it, and losing it, the window's focus or
 * fullscreen pauses. A controller or a finger holds the game without it: `by`
 * says who does.
 *
 * It is also the only place that stops and starts the game clock: `dispatch`
 * sets it from the new state (`isRangeFrozen`) before anyone hears of it.
 */

/** `needsMouse`: the browser refused the mouse, so a click has to ask again. */
export type SessionOverlay = "none" | "pause" | "guns" | "needsMouse";

export type SessionState = Readonly<{
  phase: "menu" | "playing";
  /** One value, so two overlays can never be open together. */
  overlay: SessionOverlay;
  /** The mouse was held at least once since Play. */
  hadMouse: boolean;
  /** The browser has not answered the last request for the mouse yet. */
  resuming: boolean;
  /** The window is not in front: behind the gun rack, too, the range then waits. */
  away: boolean;
  /** Who keeps play running. */
  by: Device;
}>;

export type SessionEvent =
  | "play"
  | "quit"
  | "pause"
  | "openGuns"
  | "resumeRequested"
  | "mouseGranted"
  | "mouseRefused"
  | "mouseLost"
  | "padResumed"
  | "touchResumed"
  /** The controller that held the game is gone. */
  | "handsLost"
  | "windowLeft"
  | "windowBack";

export const MENU_SESSION: SessionState = {
  phase: "menu",
  overlay: "none",
  hadMouse: false,
  resuming: false,
  away: false,
  by: "mouse",
};

/** The pause menu or the gun rack is open. */
const isOverlayOpen = ({ overlay }: SessionState) => overlay === "pause" || overlay === "guns";

/** The state after an event; the same object when nothing changes. */
export function reduceSession(state: SessionState, event: SessionEvent): SessionState {
  const next = resolveSession(state, event);
  return (Object.keys(next) as Array<keyof SessionState>).some((key) => next[key] !== state[key])
    ? next
    : state;
}

function resolveSession(state: SessionState, event: SessionEvent): SessionState {
  if (state.phase === "menu") {
    return event === "play" ? { ...MENU_SESSION, phase: "playing" } : state;
  }
  switch (event) {
    case "play":
      return state;
    case "quit":
      return MENU_SESSION;
    case "mouseLost":
      if (isHeldByHands(state)) return state;
      return isOverlayOpen(state) ? state : { ...state, overlay: "pause" };
    case "handsLost":
      if (state.by === "mouse") return state;
      return isOverlayOpen(state) ? state : { ...state, overlay: "pause" };
    case "pause":
      return isOverlayOpen(state) ? state : { ...state, overlay: "pause" };
    case "openGuns":
      return isOverlayOpen(state) ? state : { ...state, overlay: "guns" };
    case "windowLeft":
      return { ...state, overlay: isOverlayOpen(state) ? state.overlay : "pause", away: true };
    case "windowBack":
      return { ...state, away: false };
    case "resumeRequested":
      return { ...state, resuming: true };
    case "mouseGranted":
      return { ...state, overlay: "none", hadMouse: true, resuming: false, away: false, by: "mouse" };
    case "padResumed":
    case "touchResumed":
      if (state.away) return state;
      // `hadMouse`: play was open once.
      return { ...state, overlay: "none", hadMouse: true, resuming: false, by: event === "padResumed" ? "pad" : "touch" };
    case "mouseRefused":
      if (isHeldByHands(state)) return { ...state, resuming: false };
      return {
        ...state,
        overlay: state.overlay === "pause" ? "pause" : "needsMouse",
        resuming: false,
      };
  }
}

/** No play right now (HUD). */
export const isPaused = (session: SessionState) =>
  session.phase !== "playing" || session.overlay !== "none";

/** Still true for `needsMouse`: there a click on the canvas asks for the mouse. */
export const acceptsGameInput = (session: SessionState) =>
  session.phase === "playing" && !isOverlayOpen(session);

/** Play runs without the mouse: a controller or a finger has the game. */
export const isHeldByHands = ({ phase, overlay, by }: SessionState) =>
  phase === "playing" && overlay === "none" && by !== "mouse";

/**
 * The range stands still. Not behind the gun rack: a picked gun is drawn at
 * once. And not when the browser refused the very first request: the view
 * still has to settle then.
 */
export const isRangeFrozen = ({ phase, overlay, hadMouse, away }: SessionState) =>
  phase === "playing" && (away || overlay === "pause" || (overlay === "needsMouse" && hadMouse));

/** What the session needs from the 3D scene. */
export type SessionScene = {
  /** Resolves to whether the canvas holds the mouse. */
  requestPointerLock: () => Promise<boolean>;
  releasePointerLock: () => void;
  resetForMenu: () => void;
  takeInHand: (slot: WeaponSlotId, gunId?: WeaponId) => void;
  getSlotInHand: () => WeaponSlotId | null;
};

let state = MENU_SESSION;
let scene: SessionScene | null = null;
/** Real time at which the browser took the mouse during play. */
let browserTookPointerAt = Number.NEGATIVE_INFINITY;
const listeners = new Set<() => void>();

/** Returns whether the event changed anything. */
function dispatch(event: SessionEvent): boolean {
  const next = reduceSession(state, event);
  if (next === state) return false;
  state = next;
  setGameFrozen(isRangeFrozen(state));
  for (const listener of listeners) listener();
  return true;
}

export const getSession = () => state;

export function subscribeSession(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useSession(): SessionState {
  return useSyncExternalStore(subscribeSession, getSession);
}

/** A ref callback for the scene; null when it goes away. */
export function bindSessionScene(next: SessionScene | null) {
  scene = next;
}

/** Asks for the mouse. Browsers only grant it inside a click or key press. */
export function requestMouse(): Promise<boolean> {
  return scene?.requestPointerLock() ?? Promise.resolve(false);
}

/** Menu to playing. Follow it with `resumeWith` in the same click. */
export function beginPlay() {
  dispatch("play");
}

/** Closes the open overlay for the device that made this click or key press. No argument, so it can be a click handler. */
export function resumeSession() {
  resumeWith(whoAsks());
}

/** The mouse has to be granted by the browser first; the others need nobody's yes. */
export function resumeWith(device: Device) {
  if (state.phase !== "playing") return;
  window.focus();
  if (device !== "mouse") {
    // Play may have waited for the map, and he has gone somewhere else meanwhile.
    if (!isInFront(device)) {
      coverRange("windowLeft");
      return;
    }
    // His press says it, whether or not the browser has.
    if (state.away) dispatch("windowBack");
    dispatch(device === "pad" ? "padResumed" : "touchResumed");
    return;
  }
  dispatch("resumeRequested");
  void requestMouse().then((locked) => {
    dispatch(locked && isMouseHeld() ? "mouseGranted" : "mouseRefused");
  });
}

/** A finger needs no focus, a controller is only read with it. */
const isInFront = (device: Device) =>
  document.visibilityState !== "hidden" && (device === "touch" || document.hasFocus());

export function pauseSession() {
  coverRange("pause");
}

let hasGuns = true;
/** Set by PlayKeys.tsx: the map has guns. Without them the gun rack stays shut, whoever asks for it. */
export function setPlayHasGuns(guns: boolean) {
  hasGuns = guns;
}
export const playHasGuns = () => hasGuns;

/** The gun rack (B): takes the controls like the pause menu, but the range runs on behind it. */
export function openGunRack() {
  if (hasGuns) coverRange("openGuns");
}

/** The controller that played is gone. With the mouse nothing happens. */
export function loseHands(): boolean {
  return coverRange("handsLost");
}

function coverRange(event: "pause" | "openGuns" | "mouseLost" | "windowLeft" | "handsLost"): boolean {
  const covered = dispatch(event);
  if (covered) scene?.releasePointerLock();
  return covered;
}

/** For the gun rack: play does not hear the gun keys while it is open. */
export function takeInHand(slot: WeaponSlotId, gunId?: WeaponId) {
  scene?.takeInHand(slot, gunId);
}

/** The slot in the hands, or on its way there; null with empty hands. */
export const getSlotInHand = () => scene?.getSlotInHand() ?? null;

/** `keepsMouse`: another map begins at once, and the browser may not give the mouse back so soon. */
export function quitToMenu({ keepsMouse = false } = {}) {
  dispatch("quit");
  if (!keepsMouse) scene?.releasePointerLock();
  scene?.resetForMenu();
}

/** Lock loss and the Escape key event of one press arrive within this time. */
const SAME_KEY_PRESS_MS = 150;
/** Controls that use Enter themselves. A slider or switch does not, so there it resumes. */
const ENTER_CONTROLS =
  "button, a, select, textarea, input:not([type='range'], [type='checkbox'])";

/**
 * Listens for the mouse, focus, fullscreen, Esc and Enter during play; returns
 * the remover. Attach it when play starts: session-input.ts and the player
 * controller must hear a pointerlockchange first.
 *
 * Esc pauses on the press. It resumes on the release: the browser is then done
 * with the key (in a window it would take the mouse straight back), and holding
 * Esc to leave fullscreen does not start play first.
 */
export function attachSessionListeners(): () => void {
  const attached = new AbortController();
  const { signal } = attached;
  let resumeOnRelease = false;

  document.addEventListener("pointerlockchange", () => {
    if (isMouseHeld()) {
      dispatch("mouseGranted");
      return;
    }
    if (!isOverlayOpen(state)) {
      // eslint-disable-next-line no-restricted-properties -- real time: when the browser took the mouse
      browserTookPointerAt = performance.now();
    }
    coverRange("mouseLost");
  }, { signal });

  document.addEventListener("fullscreenchange", () => {
    if (isFullscreen()) return;
    pauseSession();
    // Holding Esc left fullscreen: letting go of it must not start play.
    resumeOnRelease = false;
  }, { signal });
  window.addEventListener("blur", () => {
    coverRange("windowLeft");
    resumeOnRelease = false;
  }, { signal });
  window.addEventListener("focus", () => dispatch("windowBack"), { signal });
  // A phone hides the page without a blur, and then no focus follows. For the mouse blur and focus say it all.
  document.addEventListener("visibilitychange", () => {
    const isHidden = document.visibilityState === "hidden";
    if (isHidden) hands.letGo(gameNow());
    if (state.by === "mouse") return;
    if (isHidden) {
      coverRange("windowLeft");
      resumeOnRelease = false;
    } else if (isInFront(state.by)) {
      dispatch("windowBack");
    }
  }, { signal });

  window.addEventListener("keydown", (event) => {
    if (event.code === "Escape") {
      event.preventDefault();
      if (event.repeat) return;
      if (!isOverlayOpen(state)) {
        pauseSession();
        return;
      }
      // Safari frees the mouse and also sends the key: one press, one pause.
      resumeOnRelease =
        // eslint-disable-next-line no-restricted-properties -- real time: one press of a real key
        performance.now() - browserTookPointerAt > SAME_KEY_PRESS_MS;
      return;
    }
    if (
      (event.code === "Enter" || event.code === "NumpadEnter") &&
      !event.repeat &&
      !isMouseHeld() &&
      state.overlay !== "guns" &&
      !isHeldByHands(state) &&
      !(event.target instanceof Element && event.target.closest(ENTER_CONTROLS))
    ) {
      event.preventDefault();
      resumeSession();
    }
  }, { signal });

  window.addEventListener("keyup", (event) => {
    if (event.code !== "Escape" || !resumeOnRelease) return;
    resumeOnRelease = false;
    if (state.overlay === "guns" || canResumeWithEscape()) resumeSession();
  }, { signal });

  return () => attached.abort();
}
