import {
  type CSSProperties,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { flushSync } from "react-dom";
import { toast } from "sonner";
import { sharedAudioManager, type AudioVolumeSettings } from "./Audio";
import { preloadPracticeMapAssets } from "./boot-assets";
import { getCharacterById, normalizePlayableCharacterId } from "./characters";
import { ExperienceMenuOverlay } from "./ExperienceMenuOverlay";
import { MinimalStatsBar } from "./hud/MinimalStatsBar";
import { publishPerfMetrics } from "./hud/perf-metrics-store";
import { TrainerHud } from "./hud/TrainerHud";
import { GunPicker } from "./hud/GunPicker";
import {
  getPlaygroundHud,
  setGunPickerOpen,
  subscribePlaygroundHud,
} from "./scene/playground/playground-store";
import { countProbeRender } from "./scene/runtime/perf-probe";
import type { WeaponLoadout } from "./weapons/catalog";
import {
  type AimingState,
  type HitMarkerKind,
  type SceneHandle,
  type ShotFiredState,
  Scene,
} from "./scene/SceneCanvas";
import { menuTitle } from "./settings-labels";
import type { SniperRechamberState, WeaponKind } from "./Weapon";
import {
  DEFAULT_PLAYER_SNAPSHOT,
  type ExperiencePhase,
  type GameSettings,
  type HudOverlayToggles,
  type MapId,
  type PlayerSnapshot,
  type ScenePresentation,
  type StressModeCount,
} from "./types";
import { getPracticeMapById } from "./scene/practice-maps";
import {
  type BindingKey,
  type SettingsTabId,
  MENU_TABS,
  loadPersistedSettings,
  parsePersistedSettings,
  savePersistedSettings,
} from "./settings";
import { CROSSHAIR_COLOR_HEX } from "./settings/crosshair-colors";
import { AudioTab } from "./settings/tabs/AudioTab";
import { ControlsTab } from "./settings/tabs/ControlsTab";
import { CrosshairTab } from "./settings/tabs/CrosshairTab";
import { GraphicsTab } from "./settings/tabs/GraphicsTab";
import { ImportsTab } from "./settings/tabs/ImportsTab";
import { SensitivityTab } from "./settings/tabs/SensitivityTab";

const BOOT_REVEAL_MS = 2_500;
const REDUCED_MOTION_BOOT_REVEAL_MS = 450;
const BOOT_REVEAL_WORLD_START = 0.84;
const ENTER_TRANSITION_MS = 1800;
const RETURN_TRANSITION_MS = 1350;
const RETURN_RESET_PROGRESS = 0.58;
const KILL_PULSE_MS = 450;
const MAX_SHOT_BLOOM = 24;

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function easeInOutCubic(value: number) {
  return value < 0.5
    ? 4 * value * value * value
    : 1 - Math.pow(-2 * value + 2, 3) / 2;
}

function resolveKillPulseAmount(progress: number) {
  if (progress <= 0.35) {
    return easeInOutCubic(progress / 0.35);
  }
  return 1 - easeInOutCubic((progress - 0.35) / 0.65);
}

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

function isLoadoutSlotEqual(
  previous: PlayerSnapshot["weaponLoadout"]["slotA"],
  next: PlayerSnapshot["weaponLoadout"]["slotA"],
) {
  return previous.weaponId === next.weaponId &&
    previous.weaponKind === next.weaponKind &&
    previous.hasWeapon === next.hasWeapon &&
    previous.magAmmo === next.magAmmo &&
    previous.reserveAmmo === next.reserveAmmo &&
    previous.infiniteReserveAmmo === next.infiniteReserveAmmo &&
    previous.maxMagAmmo === next.maxMagAmmo &&
    previous.maxReserveAmmo === next.maxReserveAmmo &&
    previous.maxPacks === next.maxPacks &&
    previous.packAmmo === next.packAmmo;
}

// Only the fields the DOM HUD reads. Position and speed change every snapshot
// while moving (20 Hz) and nothing in the HUD shows them, so they must not
// re-render GameRoot.
function isPlayerSnapshotEqual(previous: PlayerSnapshot, next: PlayerSnapshot) {
  return previous.grounded === next.grounded &&
    previous.moving === next.moving &&
    previous.sprinting === next.sprinting &&
    previous.movementTier === next.movementTier &&
    previous.crouched === next.crouched &&
    previous.pointerLocked === next.pointerLocked &&
    previous.weaponLoadout.activeSlot === next.weaponLoadout.activeSlot &&
    isLoadoutSlotEqual(previous.weaponLoadout.slotA, next.weaponLoadout.slotA) &&
    isLoadoutSlotEqual(previous.weaponLoadout.slotB, next.weaponLoadout.slotB) &&
    previous.weaponReload.active === next.weaponReload.active &&
    previous.weaponReload.weaponKind === next.weaponReload.weaponKind &&
    previous.weaponReload.progress === next.weaponReload.progress &&
    previous.weaponReload.remainingMs === next.weaponReload.remainingMs;
}

const BOOT_PRESENTATION: ScenePresentation = {
  phase: "playing",
  phaseProgress: 1,
  worldTheme: 1,
  pickupReveal: 1,
  targetReveal: 1,
  inputEnabled: false,
  killPulse: 0,
};

function resolveBootRevealPresentation(progress: number): ScenePresentation {
  const phaseProgress = clamp01(progress);
  return {
    phase: "bootReveal",
    phaseProgress,
    worldTheme: easeInOutCubic(
      clamp01((phaseProgress - BOOT_REVEAL_WORLD_START) /
        (1 - BOOT_REVEAL_WORLD_START)),
    ),
    pickupReveal: 0,
    targetReveal: 0,
    inputEnabled: false,
    killPulse: 0,
  };
}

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
  const persistedSettings = useMemo(loadPersistedSettings, []);
  const appShellRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<SceneHandle | null>(null);
  const settingsModalRef = useRef<HTMLDivElement | null>(null);
  const [settings, setSettings] = useState<GameSettings>(
    persistedSettings.settings,
  );
  const [hudPanels, setHudPanels] = useState<HudOverlayToggles>(
    persistedSettings.hudPanels,
  );
  const [menuTab, setMenuTab] = useState<SettingsTabId>("sensitivity");
  const [crosshairSubTab, setCrosshairSubTab] = useState<"normal" | "redDot">("normal");
  const [bindingCapture, setBindingCapture] = useState<BindingKey | null>(null);
  const bindingCaptureRef = useRef<BindingKey | null>(null);
  const [stressCount, setStressCount] = useState<StressModeCount>(
    persistedSettings.stressCount,
  );
  const [audioVolumes, setAudioVolumes] = useState<AudioVolumeSettings>(
    persistedSettings.audioVolumes,
  );
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>(
    normalizePlayableCharacterId(persistedSettings.selectedCharacterId),
  );
  const [selectedMapId, setSelectedMapId] = useState<MapId>(
    persistedSettings.selectedMapId,
  );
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
      textureBasePath: def.textureBasePath,
      textures: def.textures,
    };
  }, [selectedCharacterId]);
  const [player, setPlayerRaw] = useState<PlayerSnapshot>(
    DEFAULT_PLAYER_SNAPSHOT,
  );
  const playerRef = useRef(player);
  const setPlayer = useCallback((snapshot: PlayerSnapshot) => {
    const prev = playerRef.current;
    if (isPlayerSnapshotEqual(prev, snapshot)) {
      return;
    }
    playerRef.current = snapshot;
    setPlayerRaw(snapshot);
  }, []);
  const [, setWeaponEquipped] = useState(false);
  const [activeWeapon, setActiveWeapon] = useState<WeaponKind>("rifle");
  const [sniperRechamber, setSniperRechamber] = useState<SniperRechamberState>({
    active: false,
    progress: 1,
    remainingMs: 0,
  });
  const [aimingState, setAimingState] = useState<AimingState>({
    ads: false,
    firstPerson: false,
    scoped: false,
  });
  const [phase, setPhase] = useState<ExperiencePhase>("menu");
  const [phaseProgress, setPhaseProgress] = useState(0);
  const [bootRevealComplete, setBootRevealComplete] = useState(false);
  const [menuSettingsOpen, setMenuSettingsOpen] = useState(false);
  const [pauseMenuOpen, setPauseMenuOpen] = useState(false);
  const pauseMenuOpenRef = useRef(false);
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [killPulseToken, setKillPulseToken] = useState(0);
  const [killPulseAmount, setKillPulseAmount] = useState(0);
  const [hitMarker, setHitMarker] = useState<
    { until: number; kind: HitMarkerKind }
  >({
    until: 0,
    kind: "body",
  });
  const [damageNumbers, setDamageNumbers] = useState<
    Array<{ id: number; targetId: string; damage: number; kind: HitMarkerKind; until: number }>
  >([]);
  const damageNumberIdRef = useRef(0);
  const damageNumberTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  // Shot bloom animates every frame while it recovers, so it is written to the
  // --ch-bloom CSS variable on the HUD overlay instead of React state.
  const shotBloomRef = useRef(0);
  const uiOverlayRef = useRef<HTMLDivElement | null>(null);
  const setShotBloom = useCallback((value: number) => {
    shotBloomRef.current = value;
    uiOverlayRef.current?.style.setProperty("--ch-bloom", value.toFixed(3));
  }, []);
  const shotBloomFrameRef = useRef<number | null>(null);
  const shotBloomLastTimeRef = useRef(0);
  const [settingsImportDraft, setSettingsImportDraft] = useState("");
  const [hasBeenLocked, setHasBeenLocked] = useState(false);
  const returnResetDoneRef = useRef(false);
  const enteredPlayingAtRef = useRef(0);
  const [needsPointerLock, setNeedsPointerLock] = useState(false);
  const pointerLockFallbackFrameRef = useRef<number | null>(null);
  const pointerLockFallbackVerifyFrameRef = useRef<number | null>(null);
  const previousPointerLockedRef = useRef(player.pointerLocked);
  const bootRevealStartedRef = useRef(false);
  // In-range gun picker (B, opened from the playground controller): pauses
  // gameplay and frees the pointer like the pause menu, without the menu.
  const gunPickerOpen = useSyncExternalStore(subscribePlaygroundHud, getGunPickerOpen);
  const isGameplayPaused =
    booting ||
    phase !== "playing" ||
    pauseMenuOpen ||
    gunPickerOpen ||
    (phase === "playing" && needsPointerLock);

  useEffect(() => {
    pauseMenuOpenRef.current = pauseMenuOpen;
  }, [pauseMenuOpen]);

  const clearPointerLockFallbackCheck = useCallback(() => {
    if (pointerLockFallbackFrameRef.current !== null) {
      window.cancelAnimationFrame(pointerLockFallbackFrameRef.current);
      pointerLockFallbackFrameRef.current = null;
    }
    if (pointerLockFallbackVerifyFrameRef.current !== null) {
      window.cancelAnimationFrame(pointerLockFallbackVerifyFrameRef.current);
      pointerLockFallbackVerifyFrameRef.current = null;
    }
  }, []);

  const schedulePointerLockFallbackCheck = useCallback(() => {
    clearPointerLockFallbackCheck();
    pointerLockFallbackFrameRef.current = window.requestAnimationFrame(() => {
      pointerLockFallbackFrameRef.current = null;
      pointerLockFallbackVerifyFrameRef.current = window.requestAnimationFrame(() => {
        pointerLockFallbackVerifyFrameRef.current = null;
        if (
          phaseRef.current !== "playing" ||
          pauseMenuOpenRef.current
        ) {
          return;
        }
        if (!sceneRef.current?.hasPointerLock()) {
          setNeedsPointerLock(true);
        }
      });
    });
  }, [clearPointerLockFallbackCheck]);

  const attemptGameplayResume = useCallback(() => {
    if (phaseRef.current !== "playing") {
      return;
    }
    clearPointerLockFallbackCheck();
    setNeedsPointerLock(false);
    window.focus();
    sceneRef.current?.requestPointerLock();
    schedulePointerLockFallbackCheck();
  }, [clearPointerLockFallbackCheck, schedulePointerLockFallbackCheck]);

  const openPauseMenu = useCallback(() => {
    clearPointerLockFallbackCheck();
    setNeedsPointerLock(false);
    setBindingCapture(null);
    setMenuSettingsOpen(false);
    setPauseMenuOpen(true);
  }, [clearPointerLockFallbackCheck]);

  const handleCharacterSelect = useCallback((characterId: string) => {
    setSelectedCharacterId(normalizePlayableCharacterId(characterId));
  }, []);

  useEffect(() => {
    bindingCaptureRef.current = bindingCapture;
  }, [bindingCapture]);



  useEffect(() => {
    if (!player.pointerLocked) {
      return;
    }
    clearPointerLockFallbackCheck();
    setNeedsPointerLock(false);
    if (!hasBeenLocked) {
      setHasBeenLocked(true);
    }
  }, [clearPointerLockFallbackCheck, hasBeenLocked, player.pointerLocked]);

  useEffect(() => {
    const wasPointerLocked = previousPointerLockedRef.current;
    previousPointerLockedRef.current = player.pointerLocked;
    if (
      phase !== "playing" ||
      !wasPointerLocked ||
      player.pointerLocked ||
      !hasBeenLocked ||
      pauseMenuOpenRef.current ||
      getGunPickerOpen() ||
      needsPointerLock
    ) {
      return;
    }
    openPauseMenu();
  }, [
    hasBeenLocked,
    needsPointerLock,
    openPauseMenu,
    phase,
    player.pointerLocked,
  ]);

  useEffect(() => {
    if (phase !== "entering" && phase !== "returning") {
      if (phase !== "bootReveal") {
        setPhaseProgress(phase === "playing" ? 1 : 0);
      }
      return;
    }

    const duration = phase === "entering"
      ? ENTER_TRANSITION_MS
      : RETURN_TRANSITION_MS;
    const startedAt = performance.now();
    returnResetDoneRef.current = false;
    let rafId = 0;

    const tick = (now: number) => {
      const progress = clamp01((now - startedAt) / duration);
      setPhaseProgress(progress);

      if (
        phase === "returning" &&
        progress >= RETURN_RESET_PROGRESS &&
        !returnResetDoneRef.current
      ) {
        returnResetDoneRef.current = true;
        sceneRef.current?.resetForMenu();
        setHitMarker({ until: 0, kind: "body" });
      }

      if (progress >= 1) {
        if (phase === "entering") {
          enteredPlayingAtRef.current = performance.now();
          setPhase("playing");
          window.requestAnimationFrame(() => {
            attemptGameplayResume();
          });
        } else {
          setPhase("menu");
          setMenuSettingsOpen(false);
          setHasBeenLocked(false);
        }
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [attemptGameplayResume, phase]);

  useEffect(() => {
    if (
      booting ||
      !deferredAssetsEnabled ||
      bootRevealComplete ||
      bootRevealStartedRef.current
    ) {
      return;
    }

    bootRevealStartedRef.current = true;
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)")
      .matches ?? false;
    const duration = reducedMotion
      ? REDUCED_MOTION_BOOT_REVEAL_MS
      : BOOT_REVEAL_MS;
    const startProgress = reducedMotion ? BOOT_REVEAL_WORLD_START : 0;
    const startedAt = performance.now();
    let rafId = 0;

    setPhase("bootReveal");
    setPhaseProgress(startProgress);

    const tick = (now: number) => {
      const elapsedProgress = clamp01((now - startedAt) / duration);
      const nextProgress = startProgress +
        elapsedProgress * (1 - startProgress);
      setPhaseProgress(nextProgress);

      if (elapsedProgress >= 1) {
        setPhaseProgress(0);
        setPhase("menu");
        setBootRevealComplete(true);
        return;
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [bootRevealComplete, booting, deferredAssetsEnabled]);

  useEffect(() => {
    if (killPulseToken <= 0) {
      return;
    }

    const startedAt = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const progress = clamp01((now - startedAt) / KILL_PULSE_MS);
      setKillPulseAmount(resolveKillPulseAmount(progress));
      if (progress >= 1) {
        setKillPulseAmount(0);
        return;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [killPulseToken]);

  const showPauseMenu = phase === "playing" && pauseMenuOpen;
  const showSettingsModal = menuSettingsOpen || showPauseMenu;
  const showClickToContinueOverlay =
    phase === "playing" &&
    needsPointerLock &&
    !showSettingsModal;

  const handleCloseMenuAndResume = useCallback(() => {
    flushSync(() => {
      setBindingCapture(null);
      setMenuSettingsOpen(false);
      setPauseMenuOpen(false);
    });
    attemptGameplayResume();
  }, [attemptGameplayResume]);

  const handleCloseGunPicker = useCallback(() => {
    flushSync(() => {
      setGunPickerOpen(false);
    });
    attemptGameplayResume();
  }, [attemptGameplayResume]);

  // The picker frees the pointer while open; it closes if play ends.
  useEffect(() => {
    if (!gunPickerOpen) return;
    if (phase !== "playing" || pauseMenuOpen) {
      setGunPickerOpen(false);
      return;
    }
    clearPointerLockFallbackCheck();
    setNeedsPointerLock(false);
    sceneRef.current?.releasePointerLock();
  }, [clearPointerLockFallbackCheck, gunPickerOpen, pauseMenuOpen, phase]);

  const handlePauseMenuToggle = useCallback(() => {
    if (bindingCaptureRef.current) {
      return;
    }
    if (getGunPickerOpen()) {
      handleCloseGunPicker();
      return;
    }
    if (pauseMenuOpenRef.current) {
      handleCloseMenuAndResume();
      return;
    }
    openPauseMenu();
    sceneRef.current?.releasePointerLock();
  }, [handleCloseGunPicker, handleCloseMenuAndResume, openPauseMenu]);

  const handleCloseSettingsModal = useCallback(() => {
    setBindingCapture(null);
    setMenuSettingsOpen(false);
  }, []);

  const handleLoadoutChange = useCallback((next: WeaponLoadout) => {
    setSettings((prev) => ({ ...prev, loadout: next }));
  }, []);

  const handleOpenSettingsModal = useCallback(() => {
    setBindingCapture(null);
    setMenuTab("sensitivity");
    setMenuSettingsOpen(true);
  }, []);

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

  useEffect(() => {
    if (!showSettingsModal) {
      return;
    }

    const focusModal = () => {
      window.focus();
      settingsModalRef.current?.focus({ preventScroll: true });
    };

    focusModal();
    const frameId = window.requestAnimationFrame(focusModal);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, [showSettingsModal]);

  const startPracticeSession = useCallback(() => {
    flushSync(() => {
      setPracticeLoading(false);
      setMenuSettingsOpen(false);
      setPauseMenuOpen(false);
      setBindingCapture(null);
      setHitMarker({ until: 0, kind: "body" });
      enteredPlayingAtRef.current = performance.now();
      setPhase("playing");
    });
    attemptGameplayResume();
  }, [attemptGameplayResume]);

  const handleEnterPractice = useCallback(() => {
    if (practiceMapReady[selectedMap.id]) {
      startPracticeSession();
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
    startPracticeSession,
    warmPracticeMapAssets,
  ]);

  const handleReturnToLobby = useCallback(() => {
    clearPointerLockFallbackCheck();
    setNeedsPointerLock(false);
    setBindingCapture(null);
    setMenuSettingsOpen(false);
    setPauseMenuOpen(false);
    sceneRef.current?.releasePointerLock();
    sceneRef.current?.resetForMenu();
    setHitMarker({ until: 0, kind: "body" });
    setHasBeenLocked(false);
    setPhase("menu");
  }, [clearPointerLockFallbackCheck]);

  const handleHitMarker = useCallback(
    (kind: HitMarkerKind, damage: number, targetId: string) => {
      const now = performance.now();
      setHitMarker({
        kind,
        until: now + (kind === "kill" ? 170 : kind === "head" ? 120 : 90),
      });

      // Clear existing cleanup timer so accumulation isn't cut short
      const existingTimer = damageNumberTimersRef.current.get(targetId);
      if (existingTimer !== undefined) clearTimeout(existingTimer);

      setDamageNumbers((prev) => {
        const cleaned = prev.filter((d) => d.until > now);
        const existing = cleaned.find((d) => d.targetId === targetId);
        if (existing) {
          return cleaned.map((d) =>
            d.targetId === targetId
              ? { ...d, damage: d.damage + damage, kind, until: now + 800 }
              : d
          );
        }
        const id = ++damageNumberIdRef.current;
        return [...cleaned, { id, targetId, damage, kind, until: now + 800 }];
      });

      const timer = setTimeout(() => {
        damageNumberTimersRef.current.delete(targetId);
        setDamageNumbers((prev) => prev.filter((d) => d.targetId !== targetId));
      }, 820);
      damageNumberTimersRef.current.set(targetId, timer);

      if (kind === "kill" && phase === "playing") {
        setKillPulseAmount(0);
        setKillPulseToken((previous) => previous + 1);
      }
    },
    [phase],
  );

  const handleShotFired = useCallback((state: ShotFiredState) => {
    if (phase !== "playing") {
      return;
    }

    if (!settings.crosshair.dynamic.enabled) {
      return;
    }
    const kick = settings.crosshair.dynamic.shotKick;
    if (kick <= 0) {
      return;
    }
    setShotBloom(Math.min(MAX_SHOT_BLOOM, shotBloomRef.current + kick));
    shotBloomLastTimeRef.current = state.nowMs;
  }, [
    phase,
    setShotBloom,
    settings.crosshair.dynamic.enabled,
    settings.crosshair.dynamic.shotKick,
  ]);

  const settingsProfileJson = useMemo(
    () =>
      JSON.stringify(
        {
          settings,
          hudPanels,
          stressCount,
          audioVolumes,
          selectedCharacterId,
          selectedMapId,
        },
        null,
        2,
      ),
    [
      settings,
      hudPanels,
      stressCount,
      audioVolumes,
      selectedCharacterId,
      selectedMapId,
    ],
  );

  const handleCopySettingsProfile = useCallback(async () => {
    if (!navigator.clipboard) {
      toast.error("Clipboard API is unavailable in this runtime.");
      return;
    }
    try {
      await navigator.clipboard.writeText(settingsProfileJson);
      toast.success("Settings profile copied.");
    } catch (error) {
      toast.error("Failed to copy settings profile.", {
        description: error instanceof Error ? error.message : "Unknown clipboard error.",
      });
    }
  }, [settingsProfileJson]);

  const handleImportSettingsProfile = useCallback(() => {
    const raw = settingsImportDraft.trim();
    if (!raw) {
      toast.error("Paste a settings profile JSON before importing.");
      return;
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      const normalizedInput =
        parsed && typeof parsed === "object" && "settings" in parsed
          ? parsed
          : { settings: parsed };
      const next = parsePersistedSettings(normalizedInput);
      setSettings(next.settings);
      setHudPanels(next.hudPanels);
      setStressCount(next.stressCount);
      setAudioVolumes(next.audioVolumes);
      setSelectedCharacterId(next.selectedCharacterId);
      setSelectedMapId(next.selectedMapId);
      toast.success("Settings profile imported.");
    } catch (error) {
      toast.error("Invalid settings profile JSON.", {
        description: error instanceof Error ? error.message : "Unknown JSON parse error.",
      });
    }
  }, [settingsImportDraft]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "KeyP" || event.repeat) {
        return;
      }

      setHudPanels((prev) => ({
        ...prev,
        statsBar: !prev.statsBar,
      }));
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    savePersistedSettings({
      settings,
      hudPanels,
      stressCount,
      audioVolumes,
      selectedCharacterId,
      selectedMapId,
    });
  }, [
    settings,
    hudPanels,
    stressCount,
    audioVolumes,
    selectedCharacterId,
    selectedMapId,
  ]);

  useEffect(() => {
    sharedAudioManager.setVolumes(audioVolumes);
  }, [audioVolumes]);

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
    if (!bindingCapture) {
      return;
    }

    const onCaptureKey = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      event.stopImmediatePropagation?.();

      if (event.code === "Escape") {
        setBindingCapture(null);
        return;
      }

      setSettings((prev) => ({
        ...prev,
        keybinds: {
          ...prev.keybinds,
          [bindingCapture]: event.code,
        },
      }));
      setBindingCapture(null);
    };

    window.addEventListener("keydown", onCaptureKey, true);
    return () => window.removeEventListener("keydown", onCaptureKey, true);
  }, [bindingCapture]);

  useEffect(() => {
    if (!isGameplayPaused && bindingCapture) {
      setBindingCapture(null);
    }
  }, [bindingCapture, isGameplayPaused]);

  useEffect(() => {
    if (phase !== "playing" && pauseMenuOpen) {
      setPauseMenuOpen(false);
    }
  }, [phase, pauseMenuOpen]);

  useEffect(() => {
    return clearPointerLockFallbackCheck;
  }, [clearPointerLockFallbackCheck]);

  useEffect(() => {
    if (phase === "playing") {
      return;
    }
    clearPointerLockFallbackCheck();
    setNeedsPointerLock(false);
  }, [clearPointerLockFallbackCheck, phase]);

  useEffect(() => {
    if (phase !== "playing") {
      setHitMarker({ until: 0, kind: "body" });
      shotBloomRef.current = 0;
      setShotBloom(0);
    }
  }, [phase, setShotBloom]);


  useEffect(() => {
    if (settings.crosshair.dynamic.enabled) {
      return;
    }
    if (shotBloomRef.current !== 0) {
      shotBloomRef.current = 0;
      setShotBloom(0);
    }
  }, [setShotBloom, settings.crosshair.dynamic.enabled]);

  useEffect(() => {
    if (phase !== "playing" || isGameplayPaused) {
      if (shotBloomFrameRef.current !== null) {
        window.cancelAnimationFrame(shotBloomFrameRef.current);
        shotBloomFrameRef.current = null;
      }
      if (shotBloomRef.current !== 0) {
        shotBloomRef.current = 0;
        setShotBloom(0);
      }
      return;
    }

    shotBloomLastTimeRef.current = performance.now();
    const tick = (now: number) => {
      const previous = shotBloomRef.current;
      const dt = Math.min(0.06, Math.max(0, (now - shotBloomLastTimeRef.current) / 1000));
      shotBloomLastTimeRef.current = now;
      if (previous > 0.0001) {
        const recoveryPerSecond = settings.crosshair.dynamic.enabled
          ? settings.crosshair.dynamic.recoveryPerSecond
          : 120;
        const next = Math.max(0, previous - recoveryPerSecond * dt);
        if (Math.abs(next - previous) > 0.0001) {
          setShotBloom(next);
        }
      }
      shotBloomFrameRef.current = window.requestAnimationFrame(tick);
    };

    shotBloomFrameRef.current = window.requestAnimationFrame(tick);
    return () => {
      if (shotBloomFrameRef.current !== null) {
        window.cancelAnimationFrame(shotBloomFrameRef.current);
        shotBloomFrameRef.current = null;
      }
    };
  }, [isGameplayPaused, phase, setShotBloom, settings.crosshair.dynamic.enabled, settings.crosshair.dynamic.recoveryPerSecond]);

  const scenePresentation = useMemo<ScenePresentation>(() => {
    const progress = clamp01(phaseProgress);
    switch (phase) {
      case "menu":
        return {
          phase,
          phaseProgress: 0,
          worldTheme: 0,
          pickupReveal: 0,
          targetReveal: 0,
          inputEnabled: false,
          killPulse: 0,
        };
      case "bootReveal":
        return resolveBootRevealPresentation(progress);
      case "entering":
        return {
          phase,
          phaseProgress: progress,
          worldTheme: easeInOutCubic(clamp01(progress / 0.72)),
          pickupReveal: easeInOutCubic(clamp01((progress - 0.55) / 0.18)),
          targetReveal: easeInOutCubic(clamp01((progress - 0.72) / 0.18)),
          inputEnabled: false,
          killPulse: 0,
        };
      case "returning":
        return {
          phase,
          phaseProgress: progress,
          worldTheme: 1 - easeInOutCubic(clamp01(progress / 0.58)),
          pickupReveal: 1 - easeInOutCubic(clamp01((progress - 0.12) / 0.28)),
          targetReveal: 1 - easeInOutCubic(clamp01((progress - 0.08) / 0.24)),
          inputEnabled: false,
          killPulse: 0,
        };
      case "playing":
      default:
        return {
          phase: "playing",
          phaseProgress: 1,
          worldTheme: 1,
          pickupReveal: 1,
          targetReveal: 1,
          inputEnabled: true,
          killPulse: killPulseAmount,
        };
    }
  }, [killPulseAmount, phase, phaseProgress]);

  const bootRevealPending = !booting && !bootRevealComplete;
  const renderedPresentation = booting
    ? BOOT_PRESENTATION
    : bootRevealPending
    ? resolveBootRevealPresentation(phase === "bootReveal" ? phaseProgress : 0)
    : scenePresentation;

  const hitMarkerVisible = hitMarker.until > performance.now();
  const isAimingDownSight = aimingState.ads && phase === "playing" && !isGameplayPaused;
  const sniperRechamberProgress =
    activeWeapon === "sniper" && sniperRechamber.active
      ? sniperRechamber.progress
      : 1;
  const sceneStressCount = selectedMap.supportsStressMode ? stressCount : 0;
  const movementSpread = !settings.crosshair.dynamic.enabled
    ? 0
    : player.grounded && player.moving
    ? player.sprinting
      ? settings.crosshair.dynamic.runSpread
      : settings.crosshair.dynamic.walkSpread
    : settings.crosshair.dynamic.idleSpread;
  const weaponSpreadMultiplier = activeWeapon === "sniper"
    ? settings.crosshair.weaponModifiers.sniperGapMultiplier
    : settings.crosshair.weaponModifiers.rifleGapMultiplier;
  const spreadOffset = (settings.crosshair.dynamic.enabled
    ? movementSpread
    : 0) * weaponSpreadMultiplier;
  const bloomScale = settings.crosshair.dynamic.enabled
    ? weaponSpreadMultiplier
    : 0;
  const innerGap = `calc(${
    settings.crosshair.innerLines.gap + spreadOffset
  } + var(--ch-bloom, 0) * ${bloomScale})`;
  const outerGap = `calc(${
    settings.crosshair.outerLines.gap + spreadOffset * 1.15
  } + var(--ch-bloom, 0) * ${bloomScale * 1.15})`;
  const crosshairStyle = ({
    ["--ch-color" as string]: CROSSHAIR_COLOR_HEX[settings.crosshair.color],
    ["--ch-outline-enabled" as string]: settings.crosshair.outline.enabled
      ? "1"
      : "0",
    ["--ch-outline-thickness" as string]: `${settings.crosshair.outline.thickness}`,
    ["--ch-outline-opacity" as string]: `${settings.crosshair.outline.opacity}`,
    ["--ch-center-size" as string]: `${settings.crosshair.centerDot.size}`,
    ["--ch-center-thickness" as string]: `${settings.crosshair.centerDot.thickness}`,
    ["--ch-inner-length" as string]: `${settings.crosshair.innerLines.length}`,
    ["--ch-inner-thickness" as string]: `${settings.crosshair.innerLines.thickness}`,
    ["--ch-inner-gap" as string]: `${innerGap}`,
    ["--ch-outer-length" as string]: `${settings.crosshair.outerLines.length}`,
    ["--ch-outer-thickness" as string]: `${settings.crosshair.outerLines.thickness}`,
    ["--ch-outer-gap" as string]: `${outerGap}`,
    ["--sniper-cycle-progress" as string]: `${sniperRechamberProgress}`,
  } as CSSProperties);
  const redDotStyle = ({
    ["--ch-color" as string]: CROSSHAIR_COLOR_HEX[settings.crosshair.redDot.color],
    ["--ch-outline-enabled" as string]: settings.crosshair.redDot.outline.enabled
      ? "1"
      : "0",
    ["--ch-outline-thickness" as string]: `${settings.crosshair.redDot.outline.thickness}`,
    ["--ch-outline-opacity" as string]: `${settings.crosshair.redDot.outline.opacity}`,
    ["--ch-center-size" as string]: `${settings.crosshair.redDot.centerDot.size}`,
    ["--ch-center-thickness" as string]: `${settings.crosshair.redDot.centerDot.thickness}`,
    ["--ch-inner-length" as string]: `${settings.crosshair.redDot.innerLines.length}`,
    ["--ch-inner-thickness" as string]: `${settings.crosshair.redDot.innerLines.thickness}`,
    ["--ch-inner-gap" as string]: `${settings.crosshair.redDot.innerLines.gap}`,
    ["--ch-outer-length" as string]: `${settings.crosshair.redDot.outerLines.length}`,
    ["--ch-outer-thickness" as string]: `${settings.crosshair.redDot.outerLines.thickness}`,
    ["--ch-outer-gap" as string]: `${settings.crosshair.redDot.outerLines.gap}`,
  } as CSSProperties);
  const duplicateBindingCodes = useMemo(() => {
    const codeCounts = new Map<string, number>();
    for (const code of Object.values(settings.keybinds)) {
      codeCounts.set(code, (codeCounts.get(code) ?? 0) + 1);
    }
    return new Set(
      [...codeCounts.entries()].filter(([, count]) => count > 1).map(([code]) =>
        code
      ),
    );
  }, [settings.keybinds]);
  const effectiveRifleAds =
    (settings.sensitivity.look * settings.sensitivity.rifleAds).toFixed(2);
  const effectiveSniperAds =
    (settings.sensitivity.look * settings.sensitivity.sniperAds).toFixed(2);
  const gameplayHudVisible = phase === "playing";
  const combatHudVisible = gameplayHudVisible;
  const uiOverlayClassName = "ui-overlay";
  const renderCrosshair = (
    className = "",
    showProgress = false,
  ) => (
    <div
      className={`crosshair ${className}`.trim()}
      style={crosshairStyle}
    >
      {settings.crosshair.centerDot.enabled
        ? (
          <div className="crosshair-center" aria-hidden="true">
            <span className="crosshair-center-line horizontal" />
            <span className="crosshair-center-line vertical" />
          </div>
        )
        : null}
      {settings.crosshair.innerLines.enabled
        ? (
          <div className="crosshair-lines inner" aria-hidden="true">
            <span className="line top" />
            <span className="line right" />
            <span className="line bottom" />
            <span className="line left" />
          </div>
        )
        : null}
      {settings.crosshair.outerLines.enabled
        ? (
          <div className="crosshair-lines outer" aria-hidden="true">
            <span className="line top" />
            <span className="line right" />
            <span className="line bottom" />
            <span className="line left" />
          </div>
        )
        : null}
      {showProgress ? <div className="crosshair-progress active" /> : null}
    </div>
  );
  const renderRedDotCrosshair = (className = "") => (
    <div
      className={`crosshair ${className}`.trim()}
      style={redDotStyle}
    >
      {settings.crosshair.redDot.centerDot.enabled
        ? (
          <div className="crosshair-center" aria-hidden="true">
            <span className="crosshair-center-line horizontal" />
            <span className="crosshair-center-line vertical" />
          </div>
        )
        : null}
      {settings.crosshair.redDot.innerLines.enabled
        ? (
          <div className="crosshair-lines inner" aria-hidden="true">
            <span className="line top" />
            <span className="line right" />
            <span className="line bottom" />
            <span className="line left" />
          </div>
        )
        : null}
      {settings.crosshair.redDot.outerLines.enabled
        ? (
          <div className="crosshair-lines outer" aria-hidden="true">
            <span className="line top" />
            <span className="line right" />
            <span className="line bottom" />
            <span className="line left" />
          </div>
        )
        : null}
    </div>
  );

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
        presentation={renderedPresentation}
        gameplayInputEnabled={!pauseMenuOpen && !gunPickerOpen && phase === "playing"}
        onPerfMetrics={publishPerfMetrics}
        onPlayerSnapshot={setPlayer}
        onHitMarker={handleHitMarker}
        onShotFired={handleShotFired}
        onWeaponEquippedChange={setWeaponEquipped}
        onActiveWeaponChange={setActiveWeapon}
        onSniperRechamberChange={setSniperRechamber}
        onAimingStateChange={setAimingState}
        onBootReady={onSceneBootReady}
        characterOverride={characterOverride}
        onPauseMenuToggle={handlePauseMenuToggle}
      />

      {phase === "menu" && bootRevealComplete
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
          />
        )
        : null}

      {practiceLoading ? <PracticeLoadingOverlay mapLabel={selectedMap.label} /> : null}

      {gunPickerOpen && phase === "playing"
        ? (
          <GunPicker
            loadout={settings.loadout}
            onLoadoutChange={handleLoadoutChange}
            onClose={handleCloseGunPicker}
          />
        )
        : null}

      <div ref={uiOverlayRef} className={uiOverlayClassName}>
        {combatHudVisible && hudPanels.statsBar
          ? (
            <div className="corner-top-right">
              <MinimalStatsBar visible />
            </div>
          )
          : null}

        <div className="center-stack">
          {combatHudVisible && isAimingDownSight && aimingState.scoped
            ? <div className="optic-scope-mask" />
            : null}
          {combatHudVisible && !isGameplayPaused && !isAimingDownSight
            ? (
              renderCrosshair(
                activeWeapon === "sniper" && sniperRechamber.active
                  ? "rechambering"
                  : "",
                activeWeapon === "sniper" && sniperRechamber.active,
              )
            )
            : null}
          {/* Rifle-class guns aim through the sights on their own model (iron, red dot, 2x),
              so no screen crosshair is drawn over them while aiming. */}
          {isAimingDownSight && activeWeapon === "sniper" && combatHudVisible
            ? (
              <div
                className="sniper-scope-overlay"
                style={
                  {
                    "--scope-dot-size": `${settings.crosshair.ads.sniperDotSize}`,
                    "--scope-dot-color":
                      CROSSHAIR_COLOR_HEX[
                        settings.crosshair.ads.sniperDotColor
                      ],
                    "--ch-outline-enabled": settings.crosshair.outline.enabled
                      ? "1"
                      : "0",
                    "--ch-outline-thickness": `${settings.crosshair.outline.thickness}`,
                    "--ch-outline-opacity": `${settings.crosshair.outline.opacity}`,
                    "--sniper-cycle-progress": `${sniperRechamberProgress}`,
                  } as React.CSSProperties
                }
              >
                <div className="sniper-ads-reticle">
                  <div className="scope-reticle">
                    <div className="scope-line vertical" />
                    <div className="scope-line horizontal" />
                    <div className="scope-center-dot" />
                    <div className="scope-hash hash-1" />
                    <div className="scope-hash hash-2" />
                    <div className="scope-hash hash-3" />
                  </div>
                  {sniperRechamber.active
                    ? <div className="scope-rechamber" />
                    : null}
                </div>
              </div>
            )
            : null}
          {combatHudVisible && !isGameplayPaused
            ? (
              <div
                className={`hit-marker ${
                  hitMarkerVisible ? "visible" : ""
                } ${hitMarker.kind}`}
              />
            )
            : null}
          {combatHudVisible && !isGameplayPaused && damageNumbers.length > 0
            ? (
              <div className="damage-numbers-container">
                {damageNumbers.map((dn) => {
                  const fontSize = Math.min(
                    48,
                    18 + dn.damage * 0.2,
                  );
                  return (
                    <div
                      key={dn.id}
                      className={`damage-number ${dn.kind}`}
                      style={
                        { "--dmg-font-size": `${fontSize}px` } as CSSProperties
                      }
                    >
                      {Math.round(dn.damage)}
                    </div>
                  );
                })}
              </div>
            )
            : null}
          {showSettingsModal
            ? (
              <div
                className={`gt-settings-overlay${showPauseMenu ? " is-pause" : ""}`}
                onClick={menuSettingsOpen
                  ? handleCloseSettingsModal
                  : (e) => e.stopPropagation()}
                onMouseDown={menuSettingsOpen
                  ? handleCloseSettingsModal
                  : (e) => e.stopPropagation()}
              >
                <div
                  className="gt-settings"
                  ref={settingsModalRef}
                  onClick={(e) => e.stopPropagation()}
                  onMouseDown={(e) => e.stopPropagation()}
                  onKeyDown={(event) => {
                    if (event.code !== "Escape") {
                      return;
                    }
                    if (showPauseMenu) {
                      return;
                    }
                    event.preventDefault();
                    event.stopPropagation();
                    handleCloseSettingsModal();
                  }}
                  role="dialog"
                  aria-modal="true"
                  aria-labelledby="gt-settings-title"
                  tabIndex={-1}
                >
                  <aside className="gt-settings-rail">
                    <div className="gt-settings-rail-head">
                      <p className="gt-settings-kicker">
                        {showPauseMenu ? `${selectedMap.label}, paused` : "Greytrace"}
                      </p>
                      <h2 id="gt-settings-title" className="gt-display gt-settings-title">
                        {showPauseMenu ? "Paused" : "Settings"}
                      </h2>
                    </div>
                    {showPauseMenu ? (
                      <button
                        type="button"
                        className="gt-play gt-play--compact"
                        onClick={handleCloseMenuAndResume}
                      >
                        <span className="gt-play-label">Resume</span>
                        <span className="gt-play-detail">Esc</span>
                      </button>
                    ) : null}
                    <div
                      className="gt-settings-tabs"
                      role="tablist"
                      aria-orientation="vertical"
                      aria-label="Settings sections"
                      onKeyDown={(event) => {
                        const step = event.key === "ArrowDown"
                          ? 1
                          : event.key === "ArrowUp"
                          ? -1
                          : 0;
                        if (step === 0) {
                          return;
                        }
                        event.preventDefault();
                        const index = MENU_TABS.findIndex((tab) => tab.id === menuTab);
                        const next = MENU_TABS[
                          (index + step + MENU_TABS.length) % MENU_TABS.length
                        ];
                        setMenuTab(next.id);
                        setBindingCapture(null);
                        event.currentTarget
                          .querySelector<HTMLButtonElement>(`#gt-settings-tab-${next.id}`)
                          ?.focus();
                      }}
                    >
                      {MENU_TABS.map((tab) => (
                        <button
                          key={tab.id}
                          id={`gt-settings-tab-${tab.id}`}
                          type="button"
                          role="tab"
                          aria-selected={menuTab === tab.id}
                          aria-controls="gt-settings-panel"
                          tabIndex={menuTab === tab.id ? 0 : -1}
                          className={`gt-settings-tab${
                            menuTab === tab.id ? " is-active" : ""
                          }`}
                          onClick={() => {
                            setMenuTab(tab.id);
                            setBindingCapture(null);
                          }}
                        >
                          <span className="gt-settings-tab-label">{tab.label}</span>
                          <span className="gt-settings-tab-hint">{tab.hint}</span>
                        </button>
                      ))}
                    </div>
                    <div className="gt-settings-rail-foot">
                      {showPauseMenu ? (
                        <button
                          type="button"
                          className="gt-btn gt-btn--quiet"
                          onClick={handleReturnToLobby}
                        >
                          Back to menu
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="gt-btn"
                          onClick={handleCloseSettingsModal}
                        >
                          Done
                        </button>
                      )}
                    </div>
                  </aside>
                  <div className="gt-settings-main">
                    <header className="gt-settings-head">
                      <h3 className="gt-display gt-settings-section-title">
                        {menuTitle(menuTab)}
                      </h3>
                      <button
                        type="button"
                        className="gt-settings-close"
                        aria-label={showPauseMenu ? "Resume game" : "Close settings"}
                        onClick={showPauseMenu
                          ? handleCloseMenuAndResume
                          : handleCloseSettingsModal}
                      >
                        <span className="gt-key">Esc</span>
                        <span>{showPauseMenu ? "Resume" : "Close"}</span>
                      </button>
                    </header>
                    <section
                      id="gt-settings-panel"
                      role="tabpanel"
                      aria-labelledby={`gt-settings-tab-${menuTab}`}
                      className="gt-settings-content"
                    >

                    {menuTab === "sensitivity"
                      ? (
                        <SensitivityTab
  settings={settings}
  setSettings={setSettings}
  effectiveRifleAds={effectiveRifleAds}
  effectiveSniperAds={effectiveSniperAds}
/>
                      )
                      : null}

                    {menuTab === "imports"
                      ? (
                        <ImportsTab
  handleCopySettingsProfile={handleCopySettingsProfile}
  setSettingsImportDraft={setSettingsImportDraft}
  settingsProfileJson={settingsProfileJson}
  settingsImportDraft={settingsImportDraft}
  handleImportSettingsProfile={handleImportSettingsProfile}
/>
                      )
                      : null}

                    {menuTab === "audio"
                      ? (
                        <AudioTab
  audioVolumes={audioVolumes}
  setAudioVolumes={setAudioVolumes}
/>
                      )
                      : null}

                    {menuTab === "controls"
                      ? (
                        <ControlsTab
  settings={settings}
  setSettings={setSettings}
  duplicateBindingCodes={duplicateBindingCodes}
  bindingCapture={bindingCapture}
  setBindingCapture={setBindingCapture}
/>
                      )
                      : null}

                    {menuTab === "graphics"
                      ? (
                        <GraphicsTab
  settings={settings}
  setSettings={setSettings}
  hudPanels={hudPanels}
  setHudPanels={setHudPanels}
/>
                      )
                      : null}

                    {menuTab === "crosshair"
                      ? (
                        <CrosshairTab
  crosshairSubTab={crosshairSubTab}
  renderCrosshair={renderCrosshair}
  renderRedDotCrosshair={renderRedDotCrosshair}
  settings={settings}
  setCrosshairSubTab={setCrosshairSubTab}
  setSettings={setSettings}
/>
                      )
                      : null}

                    </section>
                  </div>
                </div>
              </div>
            )
            : null}
        </div>

        {combatHudVisible && !isGameplayPaused ? (
          <TrainerHud player={player} visible />
        ) : null}

      </div>
      {showClickToContinueOverlay ? (
        <div
          className="click-to-continue-overlay"
          role="dialog"
          aria-modal="true"
          aria-label="Click to continue"
          onMouseDown={(event) => {
            event.preventDefault();
            event.stopPropagation();
            attemptGameplayResume();
          }}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            attemptGameplayResume();
          }}
        >
          <p className="click-to-continue-label">Click to continue</p>
        </div>
      ) : null}
      <div
        className="kill-pulse-overlay"
        style={{
          opacity: killPulseAmount * 0.72,
          ["--kill-pulse" as string]: `${killPulseAmount}`,
        }}
      />
    </div>
  );
}
