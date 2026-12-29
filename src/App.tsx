import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import "./App.css";
import { Toaster } from "./components/ui/sonner";
import { runPreloadManifest } from "./game/AssetLoader";
import { sharedAudioManager } from "./game/Audio";
import { createDeferredBootPreloadManifest } from "./game/boot-assets";
import { markBootEvent } from "./game/boot-trace";
import { GameRoot } from "./game/GameRoot";
import { fetchEverything } from "./game/phone/files";
import { isPhone } from "./game/phone/phone-profile";
import { loadPersistedSettings } from "./game/settings/settings-storage";
import { useSession } from "./game/session";
import { lazyPart } from "./parts/lazy-part";
import { PartNotice } from "./parts/PartNotice";
import { LoadingScreen } from "./screens/LoadingScreen";

// Its pages (phone.css) and what belongs to them are never loaded on a PC.
const TurnPhone = isPhone ? lazyPart("phone", () => import("./game/phone/PhoneShell"), (shell) => shell.TurnPhone) : null;
if (isPhone) document.documentElement.dataset.phone = "";

type IdleDeadlineLike = {
  didTimeout: boolean;
  timeRemaining: () => number;
};

type IdleRequestOptionsLike = {
  timeout?: number;
};

type WindowWithIdleCallback = Window & {
  requestIdleCallback?: (
    callback: (deadline: IdleDeadlineLike) => void,
    options?: IdleRequestOptionsLike,
  ) => number;
  cancelIdleCallback?: (handle: number) => void;
};

function scheduleIdleTask(task: () => void): () => void {
  const idleWindow = window as WindowWithIdleCallback;
  if (typeof idleWindow.requestIdleCallback === "function") {
    const handle = idleWindow.requestIdleCallback(
      () => {
        task();
      },
      { timeout: 1_200 },
    );
    return () => {
      idleWindow.cancelIdleCallback?.(handle);
    };
  }

  const handle = window.setTimeout(task, 120);
  return () => {
    window.clearTimeout(handle);
  };
}

function App() {
  const [booting, setBooting] = useState(true);
  const [loadingOverlayVisible, setLoadingOverlayVisible] = useState(true);
  const [sceneMounted, setSceneMounted] = useState(false);
  const [sceneReady, setSceneReady] = useState(false);
  /** On a phone: everything he can click is there, or it took too long and comes behind the menu. */
  const [filesReady, setFilesReady] = useState(!isPhone);
  const mainPhaseStartedRef = useRef(false);
  const deferredWarmupStartedRef = useRef(false);
  const deferredManifest = useMemo(
    () => createDeferredBootPreloadManifest(sharedAudioManager),
    [],
  );
  const playing = useSession().phase === "playing";
  const canDismiss = sceneReady && filesReady;

  const handleMainPhaseStart = useCallback(() => {
    if (mainPhaseStartedRef.current) {
      return;
    }

    mainPhaseStartedRef.current = true;
    markBootEvent("boot:scene-mount-start");
    setSceneMounted(true);
    if (!isPhone) return;
    const { settings: { loadout, suit, killSound }, selectedCharacterId } = loadPersistedSettings();
    void fetchEverything({ loadout, suit, killSound, characterId: selectedCharacterId }).finally(() => setFilesReady(true));
  }, []);

  const handleSceneReady = useCallback(() => {
    setSceneReady((previous) => {
      if (!previous) {
        markBootEvent("boot:scene-ready");
      }
      return true;
    });
  }, []);

  const handleFadeOutStart = useCallback(() => {
    markBootEvent("boot:overlay-fade-start");
    setBooting(false);
  }, []);

  const handleOverlayComplete = useCallback(() => {
    markBootEvent("boot:overlay-complete");
    setLoadingOverlayVisible(false);
  }, []);

  useEffect(() => {
    if (loadingOverlayVisible) {
      return;
    }

    let cancelled = false;
    const cancelIdleTask = scheduleIdleTask(() => {
      if (cancelled || deferredWarmupStartedRef.current) {
        return;
      }

      deferredWarmupStartedRef.current = true;
      markBootEvent("boot:deferred-warmup-start");

      void runPreloadManifest(deferredManifest, {
        concurrency: {
          asset: 2,
          audio: 1,
        },
      }).then(({ errors }) => {
        markBootEvent("boot:deferred-warmup-end", {
          errors: errors.length,
        });
      }).catch((error: unknown) => {
        markBootEvent("boot:deferred-warmup-end", {
          failed: true,
        });
        if (import.meta.env.DEV) {
          console.warn("[Boot] Deferred warm-up failed", error);
        }
      });
    });

    return () => {
      cancelled = true;
      cancelIdleTask();
    };
  }, [deferredManifest, loadingOverlayVisible]);

  return (
    <>
      {sceneMounted ? (
        <GameRoot
          booting={booting}
          deferredAssetsEnabled={!loadingOverlayVisible}
          onSceneBootReady={handleSceneReady}
        />
      ) : null}
      {loadingOverlayVisible ? (
        <LoadingScreen
          canDismiss={canDismiss}
          onMainPhaseStart={handleMainPhaseStart}
          onFadeOutStart={handleFadeOutStart}
          onComplete={handleOverlayComplete}
        />
      ) : null}
      {TurnPhone ? <TurnPhone /> : null}
      <PartNotice playing={playing} />
      <Toaster />
    </>
  );
}

export default App;
