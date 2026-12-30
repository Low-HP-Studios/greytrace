import { useCallback, useEffect, useState } from "react";
import {
  exitFullscreen,
  isFullscreen,
  isFullscreenSupported,
  requestFullscreen,
} from "../session-input";
import { isPhone } from "../phone/phone-profile";

/** "Don't ask again" for the fullscreen prompt. */
const PROMPT_DISMISSED_KEY = "greytrace.fullscreen-prompt.v1";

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
 * Fullscreen state for the menus. Leaving fullscreen (holding Esc, F11, the browser's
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
    // On a phone Play does it, and an iPhone cannot.
    promptVisible: supported && !active && !promptClosed && !isPhone,
    enter,
    toggle,
    dismissPrompt,
  };
}
