import { useEffect, useRef } from "react";
import { gameNow } from "../game-clock";
import { hands } from "../input/hands";
import { getSession, pauseSession, resumeWith, type SessionState, subscribeSession } from "../session";
import { isFullscreen, isFullscreenSupported, requestFullscreen } from "../session-input";
import type { WindowMode } from "../types";
import { answerBack, BackSteps } from "./back-steps";
import { closeByBack, hasWindows, watchWindows } from "./close-on-back";
import { canLockLandscape, isUpright, lockLandscape, onTurn, useIsUpright } from "./landscape";
import { attachSecondFinger } from "./second-finger";
import { createScreenLight } from "./wake-lock";
import "./phone.css";
import "./phone-menu.css";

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

/** From Play to the menu: back, a turned phone, the light of the screen, fullscreen after a pause. The sound is started by input/sound-start.ts. */
export function PhonePlay({ windowMode, onMenu }: {
  windowMode: WindowMode;
  onMenu: () => void;
}) {
  const wanted = useRef({ windowMode, onMenu });
  useEffect(() => {
    wanted.current = { windowMode, onMenu };
  }, [onMenu, windowMode]);

  useEffect(() => {
    const removed = new AbortController();
    const { signal } = removed;
    attachSecondFinger(signal);
    let lastBack = -Infinity;
    const steps: BackSteps = new BackSteps(window.history, () => {
      const session = getSession();
      // eslint-disable-next-line no-restricted-properties -- real time: between two swipes, also in the pause
      const now = performance.now();
      const since = now - lastBack;
      if (closeByBack()) {
        lastBack = now;
        return;
      }
      const answer = answerBack(session, since);
      if (answer !== "none") lastBack = now;
      if (answer === "pause") pauseSession();
      if (answer === "resume") resumeWith(session.by);
      if (answer === "menu") wanted.current.onMenu();
    });
    window.addEventListener("popstate", (event) => steps.popped(event.state), { signal });
    // The next touch puts back what a back has taken: also in the pause, where one closes the settings first.
    window.addEventListener("pointerup", () => {
      if (getSession().phase === "playing" || hasWindows()) steps.fill();
    }, { capture: true, passive: true, signal });

    watchWindows({
      opened: () => steps.fill(),
      // Over the menu only a window has steps: the next back leaves the site again.
      lastClosed: () => {
        if (getSession().phase === "menu") steps.clear();
      },
    });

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
      watchWindows(null);
      stopFollowing();
      stopTurning();
      light.want(false);
    };
  }, []);

  return null;
}
