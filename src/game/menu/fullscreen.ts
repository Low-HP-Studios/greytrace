import { useCallback, useEffect, useState } from "react";

/** "Don't ask again" for the fullscreen prompt. */
const PROMPT_DISMISSED_KEY = "greytrace.fullscreen-prompt.v1";

export function isFullscreenSupported(): boolean {
  return typeof document !== "undefined" &&
    document.fullscreenEnabled === true &&
    typeof document.documentElement.requestFullscreen === "function";
}

function isFullscreen(): boolean {
  return typeof document !== "undefined" && document.fullscreenElement !== null;
}

function readPromptDismissed(): boolean {
  try {
    return window.localStorage.getItem(PROMPT_DISMISSED_KEY) === "never";
  } catch {
    return false;
  }
}

function writePromptDismissed() {
  try {
    window.localStorage.setItem(PROMPT_DISMISSED_KEY, "never");
  } catch {
    // Storage blocked: the prompt just comes back next visit.
  }
}

/** Must run inside a click handler: browsers only allow fullscreen on a user gesture. */
export function requestFullscreen(): void {
  if (!isFullscreenSupported() || isFullscreen()) return;
  document.documentElement.requestFullscreen({ navigationUI: "hide" }).catch(() => {
    // Refused (no gesture, iframe policy): stay windowed.
  });
}

export function exitFullscreen(): void {
  if (!isFullscreen()) return;
  void document.exitFullscreen().catch(() => {});
}

// "Not now" lasts until the page reloads; "Don't ask again" is stored.
let promptClosedThisVisit = false;

export type FullscreenState = {
  supported: boolean;
  active: boolean;
  /** Show the prompt: supported, windowed and not dismissed. */
  promptVisible: boolean;
  enter: () => void;
  toggle: () => void;
  /** Hide the prompt; `forever` remembers it in localStorage. */
  dismissPrompt: (forever: boolean) => void;
};

/**
 * Fullscreen state for the menu. Leaving fullscreen (Esc, F11, the browser's
 * own controls) is simply followed: the toggle in the top bar flips back and
 * the prompt stays closed once it has been answered.
 */
export function useFullscreen(): FullscreenState {
  const supported = isFullscreenSupported();
  const [active, setActive] = useState(isFullscreen);
  const [promptClosed, setPromptClosed] = useState(
    () => promptClosedThisVisit || readPromptDismissed(),
  );

  useEffect(() => {
    const onChange = () => {
      const next = isFullscreen();
      setActive(next);
      if (next) {
        promptClosedThisVisit = true;
        setPromptClosed(true);
      }
    };
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const enter = useCallback(() => {
    requestFullscreen();
  }, []);

  const toggle = useCallback(() => {
    if (isFullscreen()) exitFullscreen();
    else requestFullscreen();
  }, []);

  const dismissPrompt = useCallback((forever: boolean) => {
    promptClosedThisVisit = true;
    if (forever) writePromptDismissed();
    setPromptClosed(true);
  }, []);

  return {
    supported,
    active,
    promptVisible: supported && !active && !promptClosed,
    enter,
    toggle,
    dismissPrompt,
  };
}
