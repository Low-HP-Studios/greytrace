import { useSyncExternalStore } from "react";
import { lockLandscape } from "./phone/landscape";
import { isPhone } from "./phone/phone-profile";

/**
 * The browser side of a play session: pointer lock, the Escape key and
 * fullscreen. The rules this works around (Chrome 131+, Firefox, Safari):
 *
 * - Escape only reaches the page in fullscreen with a keyboard lock. Without
 *   it the browser takes the key: it frees the mouse and leaves fullscreen.
 * - When the browser ended the pointer lock (Escape in a window, focus loss),
 *   a new lock needs a click or a key other than Escape, and after an Escape
 *   exit Chrome also refuses it for about 1.25 s.
 * - When the page itself called exitPointerLock, the next lock needs neither.
 *
 * Order matters on the Play click: Escape lock, pointer lock, fullscreen, with
 * no await between them. Fullscreen first makes the pointer lock fail.
 */

type KeyboardWithLock = { lock: (codes: string[]) => Promise<void> };

/** Chrome's refusal after an Escape exit is 1.25 s, measured up to 1.3 s. */
const RELOCK_DELAY_MS = 1350;

let escapeLock: "none" | "pending" | "held" = "none";
/** This fullscreen was granted with `keyboardLock: "browser"` (Firefox, Safari). */
let fullscreenKeepsEscape = false;
let captureWanted = false;
let releasedByGame = false;
let focusLost = false;
let browserUnlockedAt = Number.NEGATIVE_INFINITY;
let rawInputSupported = true;

const listeners = new Set<() => void>();

function notify() {
  for (const listener of listeners) listener();
}

function getKeyboardLock(): KeyboardWithLock | null {
  const keyboard = (navigator as Navigator & { keyboard?: Partial<KeyboardWithLock> }).keyboard;
  return typeof keyboard?.lock === "function" ? keyboard as KeyboardWithLock : null;
}

export function isFullscreenSupported(): boolean {
  return typeof document !== "undefined" &&
    document.fullscreenEnabled === true &&
    typeof document.documentElement.requestFullscreen === "function";
}

// On an iPhone neither of the two exists: undefined, not null.
export function isFullscreen(): boolean {
  return typeof document !== "undefined" && Boolean(document.fullscreenElement);
}

export function isMouseHeld(): boolean {
  return typeof document !== "undefined" && Boolean(document.pointerLockElement);
}

// Escape only: locking other keys could capture Alt+Tab.
function lockEscapeKey() {
  const keyboard = getKeyboardLock();
  if (!keyboard || escapeLock !== "none") return;
  escapeLock = "pending";
  keyboard.lock(["Escape"]).then(
    () => {
      escapeLock = "held";
      notify();
    },
    () => {
      escapeLock = "none";
    },
  );
}

/** Must run inside a click or key handler: browsers only allow fullscreen on a user gesture. */
export function requestFullscreen(): void {
  if (!isFullscreenSupported() || isFullscreen()) return;
  const root = document.documentElement;
  const plain: FullscreenOptions = { navigationUI: "hide" };
  if (isPhone) {
    // One try, because a second one is no longer inside the tap. It turns the picture only in fullscreen.
    root.requestFullscreen(plain).then(lockLandscape, () => {});
    return;
  }
  if (getKeyboardLock()) {
    lockEscapeKey();
    // Refused (no gesture, iframe policy): stay windowed.
    root.requestFullscreen(plain).catch(() => {});
    return;
  }
  // Browsers that do not know the option never read it.
  let optionRead = false;
  const withEscape = {
    ...plain,
    get keyboardLock() {
      optionRead = true;
      return "browser";
    },
  };
  root.requestFullscreen(withEscape).then(
    () => {
      fullscreenKeepsEscape = optionRead;
      notify();
    },
    () => root.requestFullscreen(plain).catch(() => {}),
  );
}

export function exitFullscreen(): void {
  if (!isFullscreen()) return;
  void document.exitFullscreen().catch(() => {});
}

function lockPointerOnce(element: HTMLElement, raw: boolean): Promise<void> {
  // Older Safari returns nothing and only fires the events.
  const result = element.requestPointerLock(
    raw ? { unadjustedMovement: true } : undefined,
  ) as Promise<void> | undefined;
  if (result) return result;
  return new Promise((resolve, reject) => {
    const done = new AbortController();
    const settle = (finish: () => void) => () => {
      done.abort();
      finish();
    };
    document.addEventListener("pointerlockchange", settle(resolve), { signal: done.signal });
    document.addEventListener("pointerlockerror", settle(reject), { signal: done.signal });
  });
}

function lockPointer(element: HTMLElement): Promise<boolean> {
  const raw = rawInputSupported;
  return lockPointerOnce(element, raw)
    .catch((error: unknown) => {
      if (!raw || !(error instanceof DOMException) || error.name !== "NotSupportedError") {
        throw error;
      }
      rawInputSupported = false;
      return lockPointerOnce(element, false);
    })
    .then(() => true, () => false);
}

function waitForUnlock(): Promise<void> {
  return new Promise((resolve) => {
    document.addEventListener("pointerlockchange", () => resolve(), { once: true });
  });
}

/**
 * Ask for the mouse (raw input where it exists) and, in fullscreen, for the
 * Escape key. Resolves to whether the element holds the pointer. A refusal
 * inside Chrome's delay after an Escape exit is retried once when it ends.
 */
export function requestPointerCapture(element: HTMLElement): Promise<boolean> {
  // Phones have no such thing.
  if (typeof element.requestPointerLock !== "function") return Promise.resolve(false);
  captureWanted = true;
  lockEscapeKey();
  let attempt: Promise<boolean>;
  if (!isMouseHeld()) {
    attempt = lockPointer(element);
  } else if (releasedByGame) {
    attempt = waitForUnlock().then(() => captureWanted && lockPointer(element));
  } else {
    attempt = Promise.resolve(document.pointerLockElement === element);
  }
  return attempt
    .then((locked) => {
      const wait = browserUnlockedAt + RELOCK_DELAY_MS - performance.now();
      if (locked || !captureWanted || wait <= 0) return locked;
      return new Promise<void>((resolve) => window.setTimeout(resolve, wait))
        .then(() => captureWanted && lockPointer(element));
    })
    .then((locked) => {
      if (locked && !captureWanted) {
        // Released while the request was still open.
        releasePointerCapture();
        return false;
      }
      if (!locked) {
        releasedByGame = false;
        notify();
      }
      return locked;
    });
}

/** Give the mouse back. Doing this ourselves is what makes the next resume instant. */
export function releasePointerCapture(): void {
  captureWanted = false;
  if (!isMouseHeld()) return;
  releasedByGame = true;
  document.exitPointerLock();
}

/** Escape reaches the game, and the next pointer lock needs no click. */
export function canResumeWithEscape(): boolean {
  return releasedByGame &&
    !focusLost &&
    isFullscreen() &&
    (escapeLock === "held" || fullscreenKeepsEscape);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function useCanResumeWithEscape(): boolean {
  return useSyncExternalStore(subscribe, canResumeWithEscape);
}

if (typeof document !== "undefined") {
  document.addEventListener("pointerlockchange", () => {
    if (isMouseHeld()) {
      releasedByGame = false;
      focusLost = false;
    } else if (!releasedByGame) {
      browserUnlockedAt = performance.now();
    }
    notify();
  });
  document.addEventListener("fullscreenchange", () => {
    if (!isFullscreen()) {
      escapeLock = "none";
      fullscreenKeepsEscape = false;
    }
    notify();
  });
  window.addEventListener("blur", () => {
    focusLost = true;
    notify();
  });
}
