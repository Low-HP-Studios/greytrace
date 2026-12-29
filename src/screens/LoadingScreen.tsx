import { useEffect, useRef, useState } from "react";
import { DotLottieReact, setWasmUrl } from "@lottiefiles/dotlottie-react";
import dotLottieWasmUrl from "@lottiefiles/dotlottie-web/dotlottie-player.wasm?url";
import { getAssetLoadSnapshot } from "../game/load-progress";
import { getFileProgress } from "../game/phone/files";

// Serve the Lottie WASM runtime from our own build (the default is cdn.jsdelivr.net).
setWasmUrl(dotLottieWasmUrl);

type LoadingScreenProps = {
  /** True once the scene has loaded its assets and compiled its shaders. */
  canDismiss: boolean;
  /** Called once, right after the screen has painted, to start loading the game. */
  onMainPhaseStart: () => void;
  onFadeOutStart: () => void;
  onComplete: () => void;
};

const STUDIO_WORDMARK = "LOW HP STUDIOS";
/** Keep the studio name up at least this long, even on a warm cache. */
const MIN_VISIBLE_MS = 1_400;
/** How long 100% stays on screen before the fade. */
const FULL_HOLD_MS = 220;
const FADE_OUT_MS = 500;
const POLL_MS = 100;
/** Asset downloads fill the bar to here; the last step is the shader compile. */
const ASSET_SHARE = 0.92;

/** What is loaded of what the first picture needs and, on a phone, of all files of the game. */
function getLoadedShare(): number {
  const { there, total } = getFileProgress();
  return Math.min(getAssetLoadSnapshot().ratio, total > 0 ? there / total : 1);
}

export function LoadingScreen({
  canDismiss,
  onMainPhaseStart,
  onFadeOutStart,
  onComplete,
}: LoadingScreenProps) {
  const [percent, setPercent] = useState(0);
  const [fadingOut, setFadingOut] = useState(false);
  const mountTimeRef = useRef(performance.now());
  const fadeStartedRef = useRef(false);

  // Start loading on the frame after the first paint, so the studio screen
  // shows before the main thread gets busy.
  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      onMainPhaseStart();
    });
    return () => window.cancelAnimationFrame(frame);
  }, [onMainPhaseStart]);

  // Real progress: requests AssetLoader has started and how far each got.
  useEffect(() => {
    if (canDismiss) {
      // On a slow line the rest comes behind the menu: then it is not all there, and says so.
      if (getFileProgress().left === 0) setPercent(100);
      return;
    }
    const update = () => {
      const next = Math.floor(getLoadedShare() * ASSET_SHARE * 100);
      // New requests start while others finish; never let the number go back.
      setPercent((previous) => Math.max(previous, Math.min(99, next)));
    };
    update();
    const interval = window.setInterval(update, POLL_MS);
    return () => window.clearInterval(interval);
  }, [canDismiss]);

  useEffect(() => {
    if (!canDismiss || fadeStartedRef.current) {
      return;
    }

    fadeStartedRef.current = true;
    const elapsed = performance.now() - mountTimeRef.current;
    const wait = Math.max(FULL_HOLD_MS, MIN_VISIBLE_MS - elapsed);
    let finishTimer = 0;

    const startTimer = window.setTimeout(() => {
      onFadeOutStart();
      setFadingOut(true);
      finishTimer = window.setTimeout(onComplete, FADE_OUT_MS);
    }, wait);

    return () => {
      window.clearTimeout(startTimer);
      if (finishTimer) {
        window.clearTimeout(finishTimer);
      }
    };
  }, [canDismiss, onComplete, onFadeOutStart]);

  return (
    <div className={`loading-screen${fadingOut ? " fade-out" : ""}`}>
      <div className="loading-studio">
        <h1 className="loading-studio-wordmark">{STUDIO_WORDMARK}</h1>
        <div
          className="loading-progress"
          role="progressbar"
          aria-label="Loading"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent}
        >
          <span
            className="loading-progress-fill"
            style={{ transform: `scaleX(${percent / 100})` }}
          />
        </div>
        <p className="loading-progress-label">
          <span>Loading</span>
          <span className="loading-progress-value">{percent}%</span>
        </p>
      </div>
      <div className="loading-hand" aria-hidden="true">
        <DotLottieReact
          className="loading-lottie-animation"
          src="/assets/branding/Loading Hand Animation.lottie"
          autoplay
          loop
        />
      </div>
    </div>
  );
}
