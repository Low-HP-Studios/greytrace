import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { flushSync as flushSyncScene } from "@react-three/fiber";
import { getNextMap } from "../sim/maps/moves";
import { sharedAudioManager } from "./Audio";
import { padFocus } from "./input/focus/focus-move";
import { useFocusLayer } from "./input/focus/use-focus-layer";
import { setHandSettings } from "./input/hand-settings";
import { type Device, hands } from "./input/hands";
import { askTiltForPlay, TILT_TROUBLE } from "./input/touch/tilt-permission";
import { whoAsks } from "./input/who-asks";
import { REPORT_OPEN, TOUCH_PLAY } from "./internal";
import { phoneFiles } from "./phone/files";
import { closeOnBack } from "./phone/close-on-back";
import { isPhone } from "./phone/phone-profile";
import { setLayoutEditor, useLayoutEditor } from "./phone/editor/layout-editor-store";
import { useLowGlass } from "./phone/low-glass";
import { TouchSlot } from "./phone/TouchSlot";
import { lazyPart } from "../parts/lazy-part";
import { loadPart } from "../parts/load-part";
import { useLostParts } from "../parts/use-lost-parts";
import { preloadPracticeMapAssets } from "./boot-assets";
import { getCharacterById } from "./characters";
import { gunRequest } from "./gun-request";
import { getChallenge } from "./challenges/challenges";
import type { ChallengePick } from "./challenges/ChallengesPage";
import { startRun } from "./challenges/next-run";
import { dispatchRun, getRun, useRun } from "./challenges/run-store";
import { ExperienceMenuOverlay } from "./ExperienceMenuOverlay";
import { CombatHud } from "./hud/CombatHud";
import { useCombatHudState } from "./hud/combat-hud-state";
import { ContinueOverlay } from "./hud/ContinueOverlay";
import { preloadGunMarks } from "./hud/gun-marks";
import { HitFeedbackAhead } from "./hud/HitFeedback";
import { MovesHudView } from "./hud/moves/MovesHud";
import type { GhostChoice } from "./moves/ghost-choice";
import { restartMoves } from "./scene/moves/moves-play";
import { RunHud } from "./hud/RunHud";
import { GunRack } from "./hud/rack/GunRack";
import { preloadRackPictures } from "./hud/rack/preload-pictures";
import { WEAPON_SLOT } from "./hud/rack/rack-places";
import { AccountCorner } from "./menu/account/AccountCorner";
import { loadFirstPictures, loadOtherPictures } from "./menu/menu-pictures";
import type { MenuTab } from "./menu/menu-tabs";
import type { MovementPick } from "./menu/movement/MovementPage";
import { PointerRing } from "./menu/pointer/PointerRing";
import {
  acceptsGameInput,
  attachSessionListeners,
  beginPlay,
  bindSessionScene,
  isPaused,
  isRangeFrozen,
  pauseSession,
  quitToMenu,
  requestMouse,
  resumeSession,
  resumeWith,
  takeInHand,
  useSession,
} from "./session";
import { requestFullscreen, useCanResumeWithEscape } from "./session-input";
import { registerProbeSource } from "./scene/runtime/behaviour-probe";
import { countProbeRender } from "./scene/runtime/perf-probe";
import { whenIdle } from "./scene/gun-readiness";
import { isReadyForPlay, whenReadyForPlay } from "./scene/play-readiness";
import { Scene } from "./scene/SceneCanvas";
import {
  type MapId,
  type ScenePresentation,
} from "./types";
import { getWeapon } from "./weapons/catalog";
import { getPracticeMapById, type PracticeMapDefinition } from "./scene/practice-maps";
import { setSightLook } from "./scene/runtime/sight-look";
import { SettingsModal } from "./settings/SettingsModal";
import type { TouchSettings } from "./settings/touch/touch-settings";
import { usePersistedSettings } from "./settings/use-persisted-settings";
import { useKeys } from "./settings/use-keys";
import { useSettingsModalState } from "./settings/use-settings-modal-state";
import { useWindowSize } from "./settings/use-window-size";
import { getStretchedPicture } from "./settings/view-size";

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
  lab: true,
  saltern: true,
  inlet: true,
  standpipe: true,
};

/** The numbers of the device he plays with. */
const OWN_TABS = { mouse: "sensitivity", pad: "controller", touch: "touch" } as const;

/** Play waits this long at most for what he has just picked in the menu; then the range starts without it. */
const PLAY_WAIT_MS = 3000;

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

const phonePages = () => import("./phone/pages");
const PhonePause = isPhone ? lazyPart("pages", phonePages, (pages) => pages.PhonePause) : null;
const PhonePlay = isPhone ? lazyPart("phone", () => import("./phone/PhoneShell"), (shell) => shell.PhonePlay) : null;

/** Without its page the pause has to come back. */
function NoEditor() {
  useEffect(() => setLayoutEditor("closed"), []);
  return null;
}
const loadEditor = () => import("./phone/editor/LayoutEditor");
const LayoutEditor = TOUCH_PLAY ? lazyPart("editor", loadEditor, (page) => page.default, NoEditor) : null;

const Report = REPORT_OPEN ? lazyPart("report", () => import("./phone/Report"), (page) => page.default) : null;

type FirstPlayPage = typeof import("./phone/FirstPlay").default;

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
    setSettings,
    hudPanels,
    audioVolumes,
    selectedCharacterId,
    selectedMapId,
    setSelectedMapId,
    handleLoadoutChange,
    getFirstHair,
    handleWear,
  } = saved;
  const { actionKeys, shownKeys } = useKeys(settings);
  const appShellRef = useRef<HTMLDivElement | null>(null);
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
  /** Play was clicked, and what he has just picked is not ready yet: the menu fades out meanwhile. */
  const [leavingMenu, setLeavingMenu] = useState(false);
  /** The page before his first play by touch, and what he then wanted to play. */
  const [firstPlay, setFirstPlay] = useState<"map" | "challenge" | "movement" | null>(null);
  /**
   * The map under way, from the click on Play until he is back in the menu. The one picked under Play can be
   * another: that of a challenge, or a profile imported in the pause menu, whose map waits for the menu.
   */
  const [playedMapId, setPlayedMapId] = useState<MapId | null>(null);
  // The menu is gone during play: what it showed is kept here.
  const [menuTab, setMenuTabShown] = useState<MenuTab>("play");
  /** The movement map shown on their page: it is built there, and gone with the page. */
  const [movementPick, setMovementPick] = useState<MovementPick>("inlet");
  const selectedMap = useMemo(
    () => getPracticeMapById(playedMapId ?? (menuTab === "movement" ? movementPick : selectedMapId)),
    [menuTab, movementPick, playedMapId, selectedMapId],
  );
  const characterOverride = useMemo(() => {
    const def = getCharacterById(selectedCharacterId);
    return {
      id: def.id,
      modelUrl: def.modelUrl,
      weaponAttach: def.weaponAttach,
    };
  }, [selectedCharacterId]);
  const combatHud = useCombatHudState();
  const session = useSession();
  const { phase, overlay, resuming } = session;
  const [menuSettingsOpen, setMenuSettingsOpen] = useState(false);
  const escapeResumes = useCanResumeWithEscape();
  const isGameplayPaused = booting || isPaused(session);

  useEffect(() => phase === "playing" ? attachSessionListeners() : undefined, [phase]);

  // The rest of a phone's files comes slower while he plays.
  useEffect(() => {
    phoneFiles?.setPlaying(phase === "playing");
    if (phase === "menu") phoneFiles?.tryAgain();
  }, [phase]);

  // The menu's pictures: the first page's while the loading screen is up, the others once the range is there.
  const [firstPlace] = useState(selectedMapId);
  useEffect(() => void loadFirstPictures(firstPlace), [firstPlace]);
  useEffect(() => {
    if (deferredAssetsEnabled) void loadOtherPictures();
  }, [deferredAssetsEnabled]);

  // In the menu already, so the rack is complete at the first B.
  useEffect(() => {
    if (deferredAssetsEnabled) void preloadRackPictures(settings.loadout);
  }, [deferredAssetsEnabled, settings.loadout]);

  useEffect(() => {
    if (deferredAssetsEnabled && !isPhone) preloadGunMarks();
  }, [deferredAssetsEnabled]);

  // A phone's pause and the editor of the buttons open at once, too; asked for only at the tap, a pause on a bad line has nothing on it.
  useEffect(() => {
    if (!deferredAssetsEnabled || !isPhone) return;
    void whenIdle().then(() => loadPart("pages", phonePages)).catch(() => undefined);
    if (TOUCH_PLAY) void whenIdle().then(() => loadPart("editor", loadEditor)).catch(() => undefined);
  }, [deferredAssetsEnabled]);

  // The rack and the marks of a hit are drawn once, unseen. Behind the menu it holds up nothing;
  // in the first frames of play the graphics card would do it before the range.
  const [hudAhead, setHudAhead] = useState(false);
  useEffect(() => {
    if (!deferredAssetsEnabled) return;
    let wanted = true;
    void whenIdle().then(() => wanted && setHudAhead(true));
    return () => {
      wanted = false;
    };
  }, [deferredAssetsEnabled]);

  useEffect(() => setSightLook(settings.sight), [settings.sight]);
  useEffect(() => setHandSettings(settings), [settings]);

  // The device in use, for the style sheets; written past React, because it can change in play.
  useLayoutEffect(() => {
    const show = () => {
      if (appShellRef.current) appShellRef.current.dataset.device = hands.device;
    };
    show();
    return hands.onDevice(show);
  }, []);

  // The controller goes from button to button with the sound of the mouse.
  useEffect(() => {
    padFocus.onMove = () => sharedAudioManager.playUiHover();
  }, []);
  // The menu fades out and cannot be clicked any more.
  useFocusLayer({ id: "leaving", level: 4, root: () => null, start: "" }, leavingMenu);

  const showPauseMenu = overlay === "pause";
  const showSettingsModal = menuSettingsOpen || showPauseMenu;
  const isLowGlass = useLowGlass();
  // Without the file of a phone's pages those of a PC stand in: a pause must have a way out.
  const hasPhonePages = !useLostParts().includes("pages") && isLowGlass;
  const resumeKey = escapeResumes ? "Esc" : "Enter";

  // Dev (the tuning menu).
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    gunRequest.take = (gun) => {
      const { slot } = getWeapon(gun);
      const carried = settings.loadout[slot] === gun;
      takeInHand(WEAPON_SLOT[slot], carried ? undefined : gun);
      if (!carried) handleLoadoutChange({ ...settings.loadout, [slot]: gun });
    };
  }, [handleLoadoutChange, settings.loadout]);

  // Dev (?behaviour).
  useEffect(() => registerProbeSource("session", "all", () => ({
    phase,
    pauseMenuOpen: overlay === "pause",
    needsPointerLock: overlay === "needsMouse",
    resuming,
    gunPickerOpen: overlay === "guns",
  })), [overlay, phase, resuming]);

  const handleCloseSettingsModal = useCallback(() => {
    setMenuSettingsOpen(false);
  }, []);

  // Android's back closes it (PhoneShell.tsx); on a PC nobody asks.
  useEffect(
    () => (menuSettingsOpen && phase === "menu" ? closeOnBack(handleCloseSettingsModal) : undefined),
    [handleCloseSettingsModal, menuSettingsOpen, phase],
  );

  const handleOpenSettingsModal = useCallback(() => {
    setMenuTab(OWN_TABS[hands.device]);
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

  const startPracticeSession = useCallback((map: PracticeMapDefinition, by: Device) => {
    // The canvas has a React of its own. Without its flush all is as here only inside a click: after a wait the
    // first frame would be drawn before the effects of play, with dummies still see-through, a shader each.
    flushSyncScene(() => flushSync(() => {
      setPlayedMapId(map.id);
      setPracticeLoading(false);
      setLeavingMenu(false);
      setMenuSettingsOpen(false);
      beginPlay();
    }));
    resumeWith(by);
  }, []);

  // Everything the browser only grants on a click is asked for right here,
  // with no await in between: Escape and the mouse first, then fullscreen.
  const enterPractice = useCallback((map: PracticeMapDefinition) => {
    // After a wait nobody could tell any more.
    const by = whoAsks();
    if (by === "touch") {
      askTiltForPlay(() => {
        setSettings((prev) => ({ ...prev, touch: { ...prev.touch, tilt: "off" } }));
        toast(TILT_TROUBLE.refused);
      });
    }
    const mapReady = practiceMapReady[map.id];
    const ready = mapReady && isReadyForPlay();
    // His own numbers come first in the pause menu.
    if (by !== "mouse") setMenuTab(OWN_TABS[by]);
    if (ready) {
      startPracticeSession(map, by);
    } else if (by === "mouse") {
      void requestMouse();
    }
    // The browser may not take a press on a controller for a click; then it stays a window.
    if (settings.windowMode === "fullscreen" && (by !== "pad" || navigator.userActivation?.isActive)) {
      requestFullscreen();
    }
    if (ready) {
      return;
    }

    const token = practiceEnterTokenRef.current + 1;
    practiceEnterTokenRef.current = token;
    setPracticeLoading(!mapReady);
    setLeavingMenu(mapReady);
    void warmPracticeMapAssets(map).then(() => whenReadyForPlay(PLAY_WAIT_MS)).finally(() => {
      if (practiceEnterTokenRef.current !== token) {
        return;
      }
      startPracticeSession(map, by);
    });
  }, [
    practiceMapReady,
    setMenuTab,
    setSettings,
    settings.windowMode,
    startPracticeSession,
    warmPracticeMapAssets,
  ]);
  const handleEnterPractice = useCallback(() => enterPractice(selectedMap), [enterPractice, selectedMap]);

  const [challengePick, setChallengePick] = useState<ChallengePick>({ challenge: "first-shot", place: "primary" });
  const runUp = useRun().phase !== "idle";

  const handleStartChallenge = useCallback(() => {
    startRun(challengePick.challenge, settings.loadout[challengePick.place]);
    enterPractice(getPracticeMapById(getChallenge(challengePick.challenge).area));
  }, [challengePick, enterPractice, settings.loadout]);

  const handleStartMovement = useCallback((pick: MovementPick) => enterPractice(getPracticeMapById(pick)), [enterPractice]);

  const handleMovesGhost = useCallback((movesGhost: GhostChoice) => setSettings((prev) => ({ ...prev, movesGhost })), [setSettings]);

  // The first time a finger plays, one page comes before it. Should it not have come through, he plays without.
  const isAsked = settings.touch.asked;
  const [FirstPlay, setFirstPlayPage] = useState<FirstPlayPage | null>(null);
  useEffect(() => {
    if (!TOUCH_PLAY || isAsked) return;
    loadPart("firstPlay", () => import("./phone/FirstPlay")).then((page) => setFirstPlayPage(() => page.default)).catch(() => undefined);
  }, [isAsked]);
  const askFirst = (what: "map" | "challenge" | "movement", play: () => void) => {
    if (FirstPlay && !isAsked && whoAsks() === "touch") setFirstPlay(what);
    else play();
  };
  const handleTouchChange = useCallback((part: Partial<TouchSettings>) => {
    setSettings((prev) => ({ ...prev, touch: { ...prev.touch, ...part } }));
  }, [setSettings]);
  const handleFirstPlayBack = useCallback(() => setFirstPlay(null), []);
  const handleFirstPlay = () => {
    handleTouchChange({ asked: true });
    setFirstPlay(null);
    if (firstPlay === "challenge") handleStartChallenge();
    else if (firstPlay === "movement") handleStartMovement(movementPick);
    else handleEnterPractice();
  };

  // The editor of the button layouts, over the pause or the settings of the menu. "Try it" plays with the layout,
  // and whatever pauses that leads back to it.
  const editorState = useLayoutEditor();
  const isEditing = editorState === "open" && (phase === "menu" || showPauseMenu);
  const isTrying = editorState === "trying" && phase === "playing";
  const wasPaused = useRef(showPauseMenu);
  useEffect(() => {
    const hasPaused = showPauseMenu && !wasPaused.current;
    wasPaused.current = showPauseMenu;
    if (editorState === "trying" && hasPaused) setLayoutEditor("open");
    // A key of a tablet's keyboard has resumed under it.
    if (editorState === "open" && phase === "playing" && overlay === "none") setLayoutEditor("closed");
  }, [editorState, overlay, phase, showPauseMenu]);
  const handleTryLayout = () => {
    setLayoutEditor("trying");
    if (phase === "playing") resumeSession();
    else handleEnterPractice();
  };

  // From the pause menu. The run under way was over with the pause; a card has to be told.
  const handleRestartRun = useCallback(() => {
    const { challenge, gun } = getRun();
    if (challenge && gun) startRun(challenge, gun);
    resumeSession();
  }, []);
  const handleEndRun = useCallback(() => {
    dispatchRun({ type: "end" });
    resumeSession();
  }, []);

  const handleRestartMoves = useCallback(() => {
    restartMoves();
    resumeSession();
  }, []);
  const pausedRun = runUp
    ? { onRestart: handleRestartRun, onEnd: handleEndRun }
    : selectedMap.world === "moves"
    ? { onRestart: handleRestartMoves, onEnd: null }
    : null;

  const handleQuitToMenu = useCallback(() => {
    const { challenge } = getRun();
    if (challenge) {
      setChallengePick((pick) => ({ ...pick, challenge }));
      setMenuTabShown("challenges");
    }
    setPlayedMapId(null);
    setLayoutEditor("closed");
    quitToMenu();
  }, []);

  // From the card of a run: through the menu, which nobody sees, because the dark is there at once.
  const nextMap = getNextMap(movementPick === "lab" ? "inlet" : movementPick);
  const handleNextMap = useCallback(() => {
    flushSyncScene(() => flushSync(() => {
      setMovementPick(nextMap.id);
      setMenuTabShown("movement");
      setPlayedMapId(null);
      setLeavingMenu(true);
      quitToMenu({ keepsMouse: true });
    }));
    enterPractice(getPracticeMapById(nextMap.id));
  }, [enterPractice, nextMap.id]);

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
      // One that lets a sound of play be heard has no click over it.
      if (!button || !isUiAudioButtonEnabled(button) || button.dataset.ownSound !== undefined) {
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

  const presentation = booting
    ? BOOT_PRESENTATION
    : phase === "playing"
    ? PLAYING_PRESENTATION
    : MENU_PRESENTATION;

  const isAimingDownSight = combatHud.aimingState.ads && phase === "playing" && !isGameplayPaused;

  const stretch = getStretchedPicture(settings.pictureShape, useWindowSize())?.stretch;

  return (
    <div
      ref={appShellRef}
      // For what the HUD draws at a place in the 3D picture (hud/Crosshair.tsx).
      style={stretch ? { "--picture-stretch": stretch } as CSSProperties : undefined}
      className={`app-shell ${
        isGameplayPaused ? "paused" : "playing"
      } phase-${phase}${isAimingDownSight ? " aiming" : ""}${isEditing ? " is-editing" : ""}`}
    >
      <Scene
        ref={bindSessionScene}
        settings={settings}
        audioVolumes={audioVolumes}
        practiceMap={selectedMap}
        booting={booting}
        deferredAssetsEnabled={deferredAssetsEnabled}
        presentation={presentation}
        gameplayInputEnabled={acceptsGameInput(session)}
        frozen={isRangeFrozen(session)}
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
            tab={menuTab}
            deferredAssetsEnabled={deferredAssetsEnabled}
            onTabChange={setMenuTabShown}
            account={<AccountCorner settingsJson={saved.settingsProfileJson} onSettings={saved.takeProfile} />}
            onEnterPractice={() => askFirst("map", handleEnterPractice)}
            challengePick={challengePick}
            onChallengePick={setChallengePick}
            onStartChallenge={() => askFirst("challenge", handleStartChallenge)}
            movementPick={movementPick}
            onMovementPick={setMovementPick}
            onStartMovement={(pick) => askFirst("movement", () => handleStartMovement(pick))}
            movesGhost={settings.movesGhost}
            onMovesGhost={handleMovesGhost}
            onOpenSettings={handleOpenSettingsModal}
            behindSettings={menuSettingsOpen || firstPlay !== null}
            selectedCharacterId={selectedCharacterId}
            suit={settings.suit}
            hairOf={getFirstHair}
            onWear={handleWear}
            selectedMapId={selectedMapId}
            onMapSelect={setSelectedMapId}
            loadout={settings.loadout}
            playOpensFullscreen={settings.windowMode === "fullscreen"}
            shownKeys={shownKeys}
          />
        )
        : null}

      {isPhone ? null : <PointerRing active={phase === "menu" ? !booting : overlay === "pause" || overlay === "guns"} />}

      {FirstPlay && firstPlay !== null
        ? <FirstPlay touch={settings.touch} onChange={handleTouchChange} onPlay={handleFirstPlay} onBack={handleFirstPlayBack} />
        : null}
      {phase === "playing" ? <div className="gt-enter-fade" aria-hidden="true" /> : null}
      {leavingMenu ? <div className="gt-leave-fade" role="status" aria-label="Starting" /> : null}

      {practiceLoading ? <PracticeLoadingOverlay mapLabel={selectedMap.label} /> : null}

      {hudAhead && phase === "menu" ? <HitFeedbackAhead crosshair={settings.crosshair} /> : null}
      {hudAhead || phase === "playing"
        ? (
          <GunRack
            open={overlay === "guns"}
            loadout={settings.loadout}
            keys={actionKeys}
            onLoadoutChange={handleLoadoutChange}
            onClose={resumeSession}
          />
        )
        : null}

      <CombatHud
        state={combatHud}
        crosshair={settings.crosshair}
        panels={hudPanels}
        keybinds={shownKeys}
        loadout={settings.loadout}
        visible={phase === "playing"}
        paused={isGameplayPaused}
        pickingGuns={overlay === "guns"}
        isAimingDownSight={isAimingDownSight}
        guns={selectedMap.world !== "moves"}
      >
        {PhonePause && hasPhonePages && showPauseMenu
          ? (
            <PhonePause
              state={settingsModal}
              saved={saved}
              mapLabel={selectedMap.label}
              resuming={resuming}
              onResume={resumeSession}
              onReturnToLobby={handleQuitToMenu}
              run={pausedRun}
              help={{ keys: actionKeys, keybinds: shownKeys, loadout: settings.loadout, world: selectedMap.world }}
            />
          )
          : showSettingsModal
          ? (
            <SettingsModal
              state={settingsModal}
              saved={saved}
              isPauseMenu={showPauseMenu}
              mapLabel={selectedMap.label}
              resuming={resuming}
              resumeKey={resumeKey}
              onResume={resumeSession}
              onReturnToLobby={handleQuitToMenu}
              run={showPauseMenu ? pausedRun : null}
              onClose={handleCloseSettingsModal}
            />
          )
          : null}
      </CombatHud>
      {PhonePlay ? <PhonePlay windowMode={settings.windowMode} onMenu={handleQuitToMenu} /> : null}
      {Report ? <Report paused={showPauseMenu} settings={settings} /> : null}
      {phase === "playing" ? <TouchSlot paused={isGameplayPaused} loadout={settings.loadout} /> : null}
      {phase === "playing" ? <RunHud keys={actionKeys} hidden={isGameplayPaused} onMenu={handleQuitToMenu} /> : null}
      {phase === "playing" && selectedMap.world === "moves"
        ? (
          <MovesHudView
            keys={actionKeys}
            shownKeys={shownKeys}
            hidden={isGameplayPaused}
            onMenu={handleQuitToMenu}
            onNext={handleNextMap}
            nextName={nextMap.name}
          />
        )
        : null}
      {isTrying && overlay === "none"
        ? <button type="button" className="gt-le-back" onClick={pauseSession}>Back to editing</button>
        : null}
      {LayoutEditor && isEditing
        ? (
          <LayoutEditor
            touch={settings.touch}
            loadout={settings.loadout}
            hasRange={phase === "playing"}
            onSave={handleTouchChange}
            onTry={handleTryLayout}
            onClose={() => setLayoutEditor("closed")}
          />
        )
        : null}
      {overlay === "needsMouse" ? <ContinueOverlay onContinue={resumeSession} onMenu={handleQuitToMenu} /> : null}
    </div>
  );
}
