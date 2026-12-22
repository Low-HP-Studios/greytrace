import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { sharedAudioManager } from "./Audio";
import { preloadPracticeMapAssets } from "./boot-assets";
import { getCharacterById } from "./characters";
import { ExperienceMenuOverlay } from "./ExperienceMenuOverlay";
import { CombatHud } from "./hud/CombatHud";
import { useCombatHudState } from "./hud/combat-hud-state";
import { publishPerfMetrics } from "./hud/perf-metrics-store";
import { GunPicker } from "./hud/GunPicker";
import {
  getPlaygroundHud,
  setGunPickerOpen,
  subscribePlaygroundHud,
} from "./scene/playground/playground-store";
import {
  canResumeWithEscape,
  isFullscreen,
  requestFullscreen,
  useCanResumeWithEscape,
} from "./session-input";
import { registerProbeSource } from "./scene/runtime/behaviour-probe";
import { countProbeRender } from "./scene/runtime/perf-probe";
import {
  type SceneHandle,
  Scene,
} from "./scene/SceneCanvas";
import {
  type ExperiencePhase,
  type MapId,
  type ScenePresentation,
} from "./types";
import { getPracticeMapById } from "./scene/practice-maps";
import { SettingsModal } from "./settings/SettingsModal";
import { usePersistedSettings } from "./settings/use-persisted-settings";
import { useSettingsModalState } from "./settings/use-settings-modal-state";

/** Lock loss and the Escape key event of one press arrive within this time. */
const SAME_KEY_PRESS_MS = 150;
/** Controls that use Enter themselves. A slider or switch does not, so there it resumes. */
const ENTER_CONTROLS =
  "button, a, select, textarea, input:not([type='range'], [type='checkbox'])";

function resolveUiAudioButton(target: EventTarget | null) {
  if (!(target instanceof Element)) {
    return null;
  }

  const button = target.closest("button");
  return button instanceof HTMLButtonElement ? button : null;
}

function isUiAudioButtonEnabled(button: HTMLButtonElement) {
  return !button.disabled &&
    button.getAttribute("aria-disabled") !== "true" &&
    !button.classList.contains("locked");
}

const getGunPickerOpen = () => getPlaygroundHud().gunPickerOpen;

const PLAYING_PRESENTATION: ScenePresentation = {
  phase: "playing",
  worldTheme: 1,
  targetReveal: 1,
  inputEnabled: true,
};

/** Behind the loading screen the range is drawn as in play, so its shaders are ready. */
const BOOT_PRESENTATION: ScenePresentation = {
  ...PLAYING_PRESENTATION,
  inputEnabled: false,
};

const MENU_PRESENTATION: ScenePresentation = {
  phase: "menu",
  worldTheme: 0,
  targetReveal: 0,
  inputEnabled: false,
};

const INITIAL_PRACTICE_MAP_READY_STATE: Record<MapId, boolean> = {
  range: true,
  bots: true,
  drones: true,
  course: true,
};

function PracticeLoadingOverlay({ mapLabel }: { mapLabel: string }) {
  return (
    <div className="loading-screen loading-screen--main">
      <div className="loading-main-backdrop" aria-hidden="true" />
      <div className="loading-main">
        <div className="loading-content">
          <div className="loading-hero">
            <h1 className="loading-logo-text">GreyTrace</h1>
          </div>
        </div>
        <div className="loading-bottom-left">
          <div className="loading-bottom-left-brand">Loading {mapLabel}</div>
          <p className="loading-alpha-note">
            Warming the map before we drop you in. Better a short curtain than
            admiring unfinished geometry.
          </p>
        </div>
      </div>
    </div>
  );
}

type GameRootProps = {
  booting: boolean;
  deferredAssetsEnabled: boolean;
  onSceneBootReady: () => void;
};

export function GameRoot({
  booting,
  deferredAssetsEnabled,
  onSceneBootReady,
}: GameRootProps) {
  countProbeRender("gameRootRenders");
  const saved = usePersistedSettings();
  const {
    settings,
    hudPanels,
    stressCount,
    audioVolumes,
    selectedCharacterId,
    handleCharacterSelect,
    selectedMapId,
    setSelectedMapId,
    handleLoadoutChange,
  } = saved;
  const appShellRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const settingsModalRef = useRef<HTMLDivElement | null>(null);
  const settingsModal = useSettingsModalState();
  const { setMenuTab } = settingsModal;
  const practiceMapWarmupsRef = useRef<Partial<Record<MapId, Promise<void>>>>(
    {},
  );
  const practiceEnterTokenRef = useRef(0);
  const [practiceMapReady, setPracticeMapReady] = useState<
    Record<MapId, boolean>
  >(INITIAL_PRACTICE_MAP_READY_STATE);
  const [practiceLoading, setPracticeLoading] = useState(false);
  const selectedMap = useMemo(
    () => getPracticeMapById(selectedMapId),
    [selectedMapId],
  );
  const characterOverride = useMemo(() => {
    const def = getCharacterById(selectedCharacterId);
    return {
      modelUrl: def.modelUrl,
      animationUrl: def.animationUrl,
      weaponAttach: def.weaponAttach,
    };
  }, [selectedCharacterId]);
  const combatHud = useCombatHudState();
  const [phase, setPhase] = useState<ExperiencePhase>("menu");
  const [menuSettingsOpen, setMenuSettingsOpen] = useState(false);
  const [pauseMenuOpen, setPauseMenuOpen] = useState(false);
  const pauseMenuOpenRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  // The browser refused the mouse on Play or after the gun picker.
  const [needsPointerLock, setNeedsPointerLock] = useState(false);
  const [resuming, setResuming] = useState(false);
  const browserTookPointerAtRef = useRef(Number.NEGATIVE_INFINITY);
  const escapeResumes = useCanResumeWithEscape();
  // In-range gun picker (B, opened from the playground controller): pauses
  // gameplay and frees the pointer like the pause menu, without the menu.
  const gunPickerOpen = useSyncExternalStore(subscribePlaygroundHud, getGunPickerOpen);
  const isGameplayPaused =
    booting ||
    phase !== "playing" ||
    pauseMenuOpen ||
    gunPickerOpen ||
    (phase === "playing" && needsPointerLock);

  const setPauseMenu = useCallback((open: boolean) => {
    pauseMenuOpenRef.current = open;
    setPauseMenuOpen(open);
  }, []);

  // Overlays stay open until the browser grants the mouse, so play never runs
  // without it: the pointerlockchange handler below closes them.
  const attemptGameplayResume = useCallback(() => {
    if (phaseRef.current !== "playing") {
      return;
    }
    window.focus();
    setResuming(true);
    void (sceneRef.current?.requestPointerLock() ?? Promise.resolve(false)).then((locked) => {
      setResuming(false);
      if (locked || phaseRef.current !== "playing") {
        return;
      }
      if (pauseMenuOpenRef.current) {
        settingsModalRef.current?.focus({ preventScroll: true });
        return;
      }
      setGunPickerOpen(false);
      setNeedsPointerLock(true);
    });
  }, []);

  const openPauseMenu = useCallback(() => {
    setNeedsPointerLock(false);
    setMenuSettingsOpen(false);
    setPauseMenu(true);
    sceneRef.current?.releasePointerLock();
  }, [setPauseMenu]);

  // The mouse decides whether play runs: getting it closes every overlay, and
  // losing it, the window's focus or fullscreen pauses.
  useEffect(() => {
    if (phase !== "playing") {
      return;
    }
    const pauseIfPlaying = () => {
      if (!pauseMenuOpenRef.current && !getGunPickerOpen()) {
        openPauseMenu();
      }
    };
    const onPointerLockChange = () => {
      if (document.pointerLockElement !== null) {
        setNeedsPointerLock(false);
        setPauseMenu(false);
        setGunPickerOpen(false);
        return;
      }
      if (!pauseMenuOpenRef.current && !getGunPickerOpen()) {
        // eslint-disable-next-line no-restricted-properties -- real time: when the browser took the mouse
        browserTookPointerAtRef.current = performance.now();
      }
      pauseIfPlaying();
    };
    const onFullscreenChange = () => {
      if (!isFullscreen()) {
        pauseIfPlaying();
      }
    };
    document.addEventListener("pointerlockchange", onPointerLockChange);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    window.addEventListener("blur", pauseIfPlaying);
    return () => {
      document.removeEventListener("pointerlockchange", onPointerLockChange);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
      window.removeEventListener("blur", pauseIfPlaying);
    };
  }, [openPauseMenu, phase, setPauseMenu]);

  // Esc pauses on the press. It resumes on the release: the browser is then
  // done with the key (in a window it would take the mouse straight back),
  // and holding Esc to leave fullscreen does not start play first.
  useEffect(() => {
    if (phase !== "playing") {
      return;
    }
    let resumeOnRelease = false;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Escape") {
        event.preventDefault();
        if (event.repeat) {
          return;
        }
        if (!pauseMenuOpenRef.current && !getGunPickerOpen()) {
          openPauseMenu();
          return;
        }
        // Safari frees the mouse and also sends the key: one press, one pause.
        resumeOnRelease =
          // eslint-disable-next-line no-restricted-properties -- real time: one press of a real key
          performance.now() - browserTookPointerAtRef.current > SAME_KEY_PRESS_MS;
        return;
      }
      if (
        (event.code === "Enter" || event.code === "NumpadEnter") &&
        !event.repeat &&
        document.pointerLockElement === null &&
        !getGunPickerOpen() &&
        !(event.target instanceof Element && event.target.closest(ENTER_CONTROLS))
      ) {
        event.preventDefault();
        attemptGameplayResume();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || !resumeOnRelease) {
        return;
      }
      resumeOnRelease = false;
      if (getGunPickerOpen() || canResumeWithEscape()) {
        attemptGameplayResume();
      }
    };
    const cancelResume = () => {
      resumeOnRelease = false;
    };
    // Holding Esc left fullscreen: letting go of it must not start play.
    const onFullscreenChange = () => {
      if (!isFullscreen()) {
        cancelResume();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    window.addEventListener("blur", cancelResume);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      window.removeEventListener("blur", cancelResume);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [attemptGameplayResume, openPauseMenu, phase]);

  const showPauseMenu = phase === "playing" && pauseMenuOpen;
  const showSettingsModal = menuSettingsOpen || showPauseMenu;
  const resumeKey = escapeResumes ? "Esc" : "Enter";
  const showClickToContinueOverlay =
    phase === "playing" &&
    needsPointerLock &&
    !showSettingsModal;

  // Dev (?behaviour).
  useEffect(() => registerProbeSource("session", "all", () => ({
    phase,
    pauseMenuOpen,
    needsPointerLock,
    resuming,
    gunPickerOpen,
  })), [gunPickerOpen, needsPointerLock, pauseMenuOpen, phase, resuming]);

  // The picker frees the pointer while open; it closes if play ends.
  useEffect(() => {
    if (!gunPickerOpen) return;
    if (phase !== "playing" || pauseMenuOpen) {
      setGunPickerOpen(false);
      return;
    }
    setNeedsPointerLock(false);
    sceneRef.current?.releasePointerLock();
  }, [gunPickerOpen, pauseMenuOpen, phase]);

  const handleCloseSettingsModal = useCallback(() => {
    setMenuSettingsOpen(false);
  }, []);

  const handleOpenSettingsModal = useCallback(() => {
    setMenuTab("sensitivity");
    setMenuSettingsOpen(true);
  }, [setMenuTab]);

  const warmPracticeMapAssets = useCallback((mapToWarm = selectedMap) => {
    const existing = practiceMapWarmupsRef.current[mapToWarm.id];
    if (existing) {
      return existing;
    }

    const request = preloadPracticeMapAssets(mapToWarm)
      .catch((error: unknown) => {
        console.warn("[Practice] Map warmup failed", {
          mapId: mapToWarm.id,
          error,
        });
      })
      .finally(() => {
        setPracticeMapReady((previous) =>
          previous[mapToWarm.id]
            ? previous
            : {
              ...previous,
              [mapToWarm.id]: true,
            }
        );
      });

    practiceMapWarmupsRef.current[mapToWarm.id] = request;
    return request;
  }, [selectedMap]);

  useEffect(() => {
    void warmPracticeMapAssets(selectedMap);
  }, [selectedMap, warmPracticeMapAssets]);

  const startPracticeSession = useCallback(() => {
    flushSync(() => {
      setPracticeLoading(false);
      setMenuSettingsOpen(false);
      setPauseMenu(false);
      setPhase("playing");
    });
    attemptGameplayResume();
  }, [attemptGameplayResume, setPauseMenu]);

  // Everything the browser only grants on a click is asked for right here,
  // with no await in between: Escape and the mouse first, then fullscreen.
  const handleEnterPractice = useCallback(() => {
    const ready = practiceMapReady[selectedMap.id];
    if (ready) {
      startPracticeSession();
    } else {
      void sceneRef.current?.requestPointerLock();
    }
    if (settings.windowMode === "fullscreen") {
      requestFullscreen();
    }
    if (ready) {
      return;
    }

    const token = practiceEnterTokenRef.current + 1;
    practiceEnterTokenRef.current = token;
    setPracticeLoading(true);
    void warmPracticeMapAssets(selectedMap).finally(() => {
      if (practiceEnterTokenRef.current !== token) {
        return;
      }
      startPracticeSession();
    });
  }, [
    practiceMapReady,
    selectedMap,
    settings.windowMode,
    startPracticeSession,
    warmPracticeMapAssets,
  ]);

  const handleReturnToLobby = useCallback(() => {
    setNeedsPointerLock(false);
    setMenuSettingsOpen(false);
    setPauseMenu(false);
    sceneRef.current?.releasePointerLock();
    sceneRef.current?.resetForMenu();
    setPhase("menu");
  }, [setPauseMenu]);

  useEffect(() => {
    const appShell = appShellRef.current;
    if (!appShell) {
      return;
    }

    const handlePointerOver = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") {
        return;
      }

      const button = resolveUiAudioButton(event.target);
      if (!button || !isUiAudioButtonEnabled(button)) {
        return;
      }

      const previousButton = resolveUiAudioButton(event.relatedTarget);
      if (button === previousButton) {
        return;
      }

      sharedAudioManager.playUiHover();
    };

    const handleClick = (event: MouseEvent) => {
      const button = resolveUiAudioButton(event.target);
      if (!button || !isUiAudioButtonEnabled(button)) {
        return;
      }

      sharedAudioManager.playUiPress();
    };

    appShell.addEventListener("pointerover", handlePointerOver, true);
    appShell.addEventListener("click", handleClick, true);

    return () => {
      appShell.removeEventListener("pointerover", handlePointerOver, true);
      appShell.removeEventListener("click", handleClick, true);
    };
  }, []);

  useEffect(() => {
    if (phase !== "playing" && pauseMenuOpen) {
      setPauseMenu(false);
    }
  }, [phase, pauseMenuOpen, setPauseMenu]);

  useEffect(() => {
    if (phase !== "playing") {
      setNeedsPointerLock(false);
    }
  }, [phase]);

  const presentation = booting
    ? BOOT_PRESENTATION
    : phase === "playing"
    ? PLAYING_PRESENTATION
    : MENU_PRESENTATION;

  const isAimingDownSight = combatHud.aimingState.ads && phase === "playing" && !isGameplayPaused;
  const sceneStressCount = selectedMap.supportsStressMode ? stressCount : 0;

  return (
    <div
      ref={appShellRef}
      className={`app-shell ${
        isGameplayPaused ? "paused" : "playing"
      } phase-${phase}`}
    >
      <Scene
        ref={sceneRef}
        settings={settings}
        audioVolumes={audioVolumes}
        stressCount={sceneStressCount}
        practiceMap={selectedMap}
        booting={booting}
        deferredAssetsEnabled={deferredAssetsEnabled}
        presentation={presentation}
        gameplayInputEnabled={!pauseMenuOpen && !gunPickerOpen && phase === "playing"}
        onPerfMetrics={publishPerfMetrics}
        onPlayerSnapshot={combatHud.setPlayer}
        onWeaponEquippedChange={combatHud.setWeaponEquipped}
        onActiveWeaponChange={combatHud.setActiveWeapon}
        onSniperRechamberChange={combatHud.handleSniperRechamberChange}
        onAimingStateChange={combatHud.setAimingState}
        onBootReady={onSceneBootReady}
        characterOverride={characterOverride}
      />

      {phase === "menu" && !booting
        ? (
          <ExperienceMenuOverlay
            onEnterPractice={handleEnterPractice}
            onOpenSettings={handleOpenSettingsModal}
            selectedCharacterId={selectedCharacterId}
            onCharacterSelect={handleCharacterSelect}
            selectedMapId={selectedMapId}
            onMapSelect={setSelectedMapId}
            loadout={settings.loadout}
            onLoadoutChange={handleLoadoutChange}
            playOpensFullscreen={settings.windowMode === "fullscreen"}
          />
        )
        : null}

      {phase === "playing" ? <div className="gt-enter-fade" aria-hidden="true" /> : null}

      {practiceLoading ? <PracticeLoadingOverlay mapLabel={selectedMap.label} /> : null}

      {gunPickerOpen && phase === "playing"
        ? (
          <GunPicker
            loadout={settings.loadout}
            onLoadoutChange={handleLoadoutChange}
            onClose={attemptGameplayResume}
          />
        )
        : null}

      <CombatHud
        state={combatHud}
        crosshair={settings.crosshair}
        statsBar={hudPanels.statsBar}
        visible={phase === "playing"}
        paused={isGameplayPaused}
        isAimingDownSight={isAimingDownSight}
      >
        {showSettingsModal
          ? (
            <SettingsModal
              modalRef={settingsModalRef}
              state={settingsModal}
              saved={saved}
              isPauseMenu={showPauseMenu}
              mapLabel={selectedMap.label}
              resuming={resuming}
              resumeKey={resumeKey}
              onResume={attemptGameplayResume}
              onReturnToLobby={handleReturnToLobby}
              onClose={handleCloseSettingsModal}
            />
          )
          : null}
      </CombatHud>
      {showClickToContinueOverlay ? (
        <div
          className="click-to-continue-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Click or press Enter to continue"
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            attemptGameplayResume();
          }}
        >
          <p className="click-to-continue-label">Click or press Enter to continue</p>
        </div>
      ) : null}
    </div>
  );
}
