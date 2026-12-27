import { useEffect, useRef } from "react";
import { gameNow } from "../game-clock";
import { hands } from "../input/hands";
import { wakeSound } from "../input/sound-start";
import { getSession, pauseSession, resumeWith, type SessionState, subscribeSession } from "../session";
import { isFullscreen, isFullscreenSupported, requestFullscreen } from "../session-input";
import type { WindowMode } from "../types";
import { answerBack, BackSteps } from "./back-steps";
import { canLockLandscape, isUpright, lockLandscape, onTurn, useIsUpright } from "./landscape";
import { createScreenLight } from "./wake-lock";
import "./phone.css";

/** What the page around the game does on a phone. Loaded only there (App.tsx, GameRoot.tsx). */

/** Points of the shorter side from which it is called a tablet. */
const TABLET_FROM = 600;

/** Over everything, also the loading page, while the phone is upright. */
export function TurnPhone() {
  if (!useIsUpright()) return null;
  const name = Math.min(window.innerWidth, window.innerHeight) < TABLET_FROM ? "phone" : "tablet";
  return (
    <div className="gt-turn" role="alert">
      <svg viewBox="0 0 80 60" width="96" height="72" fill="none" strokeWidth="3" aria-hidden="true">
        <rect x="6" y="22" width="44" height="26" stroke="currentColor" />
        <path d="M54 8c12 4 16 16 11 27M59 28l5 8 7-6" className="gt-turn-arrow" />
      </svg>
      <h1 className="gt-display">Turn your {name}</h1>
      <p>Greytrace is played on its side.</p>
      {isFullscreenSupported() && canLockLandscape()
        ? (
          <button
            type="button"
            className="gt-btn gt-btn--accent"
            onClick={() => (isFullscreen() ? lockLandscape() : requestFullscreen())}
          >
            Turn it for me
          </button>
        )
        : null}
      <p className="gt-turn-hint">Nothing happens? Then the rotation of your {name} is locked.</p>
    </div>
  );
}

const isRunning = ({ phase, overlay }: SessionState) => phase === "playing" && overlay === "none";

/** From Play to the menu: back, a turned phone, the light of the screen, fullscreen after a pause, the silent switch. */
export function PhonePlay({ windowMode, playWhenSilent, onMenu }: {
  windowMode: WindowMode;
  playWhenSilent: boolean;
  onMenu: () => void;
}) {
  const wanted = useRef({ windowMode, onMenu });
  useEffect(() => {
    wanted.current = { windowMode, onMenu };
  }, [onMenu, windowMode]);

  useEffect(() => {
    const removed = new AbortController();
    const { signal } = removed;
    const steps = new BackSteps(window.history, () => {
      const session = getSession();
      const answer = answerBack(session);
      if (answer === "pause") pauseSession();
      if (answer === "resume") resumeWith(session.by);
      if (answer === "menu") wanted.current.onMenu();
    });
    window.addEventListener("popstate", (event) => steps.popped(event.state), { signal });
    // The next touch puts back what a back has taken.
    window.addEventListener("pointerup", () => {
      if (isRunning(getSession())) steps.fill();
    }, { capture: true, passive: true, signal });

    // Browsers let a page make sounds from a lifted finger on, not from its landing. A call or a locked phone
    // takes the sound away again.
    const wake = ({ target }: Event) => {
      if (isRunning(getSession()) || (target instanceof Element && target.closest(".gt-play"))) wakeSound();
    };
    for (const type of ["touchend", "click"] as const) window.addEventListener(type, wake, { capture: true, passive: true, signal });

    const light = createScreenLight();
    const pauseUpright = () => {
      if (!isUpright() || !isRunning(getSession())) return;
      hands.letGo(gameNow());
      pauseSession();
    };
    let before = getSession();
    const follow = () => {
      const now = getSession();
      const wasRunning = isRunning(before);
      const wasPlaying = before.phase === "playing";
      before = now;
      light.want(isRunning(now));
      if (now.phase === "menu") {
        if (wasPlaying) steps.clear();
        return;
      }
      if (!isRunning(now) || wasRunning) return;
      steps.fill();
      // Play asks for it itself (GameRoot.tsx). Android's own back leaves fullscreen first.
      if (wasPlaying && wanted.current.windowMode === "fullscreen" && navigator.userActivation?.isActive) requestFullscreen();
      pauseUpright();
    };
    const stopFollowing = subscribeSession(follow);
    const stopTurning = onTurn(pauseUpright);
    document.addEventListener("visibilitychange", () => light.want(isRunning(getSession())), { signal });
    return () => {
      removed.abort();
      stopFollowing();
      stopTurning();
      light.want(false);
    };
  }, []);

  useEffect(() => {
    // An iPhone: only so are the sounds of a page heard while its switch is on silent.
    const { audioSession } = navigator as Navigator & { audioSession?: { type: string } };
    if (audioSession) audioSession.type = playWhenSilent ? "playback" : "auto";
  }, [playWhenSilent]);

  return null;
}
