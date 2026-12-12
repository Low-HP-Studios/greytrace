import {
  forwardRef,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Perf } from "r3f-perf";
import * as THREE from "three";
import type { AudioVolumeSettings } from "../Audio";
import { markBootEvent } from "../boot-trace";
import { DAY_ENVIRONMENT, type SceneLightingPreset } from "./day-environment";
import { Targets } from "../Targets";
import {
  resetTargets,
  RESPAWN_DELAY_MS,
  type TargetVisualHandle,
} from "../target-logic";
import type {
  GameSettings,
  PerfMetrics,
  PlayerSnapshot,
  ScenePresentation,
  StressModeCount,
  TargetState,
} from "../types";
import type { SniperRechamberState, WeaponKind } from "../Weapon";
import {
  GameplayRuntime,
  type GameplayRuntimeHandle,
  type HitMarkerKind,
  type AimingState,
  type ShotFiredState,
} from "./GameplayRuntime";
import type { CharacterModelOverride } from "./CharacterModel";
import { PracticeMapEnvironment, StressBoxes } from "./MapEnvironment";
import {
  clonePracticeMapTargets,
  RANGE_PRACTICE_MAP,
  type PracticeMapDefinition,
} from "./practice-maps";
import { CANVAS_CAMERA, CANVAS_GL, TARGET_FLASH_MS } from "./scene-constants";
import { countProbeRender } from "./runtime/perf-probe";
import { PerfProbe } from "./runtime/PerfProbe";
import { perfProbe } from "./runtime/perf-probe";
import {
  DynamicResolution,
  PausedClockRebase,
  SceneFramePacer,
} from "./runtime/FrameRateControl";
import { publishRenderScale } from "../hud/perf-metrics-store";
import { PlaygroundHud } from "../hud/PlaygroundHud";
import { PlaygroundBots } from "./playground/PlaygroundBots";
import { PlaygroundController } from "./playground/PlaygroundController";
import { PlaygroundDrones } from "./playground/PlaygroundDrones";
import { PlaygroundStatic } from "./playground/PlaygroundStatic";
import { PlaygroundActivators } from "./playground/PlaygroundActivators";
import { spawnSectionFor } from "./playground/layout";
import {
  getPlaygroundHud,
  type PlaygroundSections,
  subscribePlaygroundHud,
} from "./playground/playground-store";
import { SunLight } from "./SunLight";
import { BlobShadows } from "./BlobShadows";
import { SUN_SHADOW_PROFILES } from "./runtime/sun-shadow";
import { getEnvironmentQuality } from "../settings/graphics-presets";

export type { HitMarkerKind, AimingState, ShotFiredState };

const VOID_BG = new THREE.Color("#050506");
const LIVE_BG = new THREE.Color("#b8d4e8");
const VOID_FOG = new THREE.Color("#090909");
const LIVE_FOG = new THREE.Color("#e8c88a");
const VOID_SKY_LIGHT = new THREE.Color("#111114");
const LIVE_SKY_LIGHT = new THREE.Color("#c8dce8");
const VOID_GROUND_LIGHT = new THREE.Color("#080808");
const LIVE_GROUND_LIGHT = new THREE.Color("#d4a862");
const MENU_KEY_LIGHT = new THREE.Color("#f6e8d6");
const LOBBY_STAGE_COLOR = "#000000";
const LOBBY_STAGE_BG = new THREE.Color(LOBBY_STAGE_COLOR);
const LOBBY_STAGE_FOG = new THREE.Color(LOBBY_STAGE_COLOR);
const LOBBY_STAGE_SKY_LIGHT = new THREE.Color("#050505");
const LOBBY_STAGE_GROUND_LIGHT = new THREE.Color("#000000");
const MENU_FRAME_RATE = 30;
const TRANSITION_FRAME_RATE = 60;
/** Lowest pixel ratio dynamic resolution may reach. */
const MIN_PIXEL_RATIO = 0.35;

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function blendColor(from: THREE.Color, to: THREE.Color, amount: number) {
  return new THREE.Color().copy(from).lerp(to, clamp01(amount));
}

function blendNumber(from: number, to: number, amount: number) {
  return THREE.MathUtils.lerp(from, to, clamp01(amount));
}

function blendLightingPresets(
  from: SceneLightingPreset,
  to: SceneLightingPreset,
  amount: number,
) {
  return {
    background: blendColor(
      new THREE.Color(from.background),
      new THREE.Color(to.background),
      amount,
    ),
    fog: blendColor(
      new THREE.Color(from.fog),
      new THREE.Color(to.fog),
      amount,
    ),
    skyLight: blendColor(
      new THREE.Color(from.skyLight),
      new THREE.Color(to.skyLight),
      amount,
    ),
    groundLight: blendColor(
      new THREE.Color(from.groundLight),
      new THREE.Color(to.groundLight),
      amount,
    ),
    hemisphereIntensity: blendNumber(
      from.hemisphereIntensity,
      to.hemisphereIntensity,
      amount,
    ),
    ambientIntensity: blendNumber(
      from.ambientIntensity,
      to.ambientIntensity,
      amount,
    ),
    sunIntensity: blendNumber(from.sunIntensity, to.sunIntensity, amount),
    sunColor: blendColor(
      new THREE.Color(from.sunColor),
      new THREE.Color(to.sunColor),
      amount,
    ),
    fillIntensity: blendNumber(from.fillIntensity, to.fillIntensity, amount),
    fillColor: blendColor(
      new THREE.Color(from.fillColor),
      new THREE.Color(to.fillColor),
      amount,
    ),
    menuKeyIntensity: blendNumber(
      from.menuKeyIntensity,
      to.menuKeyIntensity,
      amount,
    ),
    menuKeyColor: blendColor(
      new THREE.Color(from.menuKeyColor),
      new THREE.Color(to.menuKeyColor),
      amount,
    ),
    fogNear: blendNumber(from.fogNear, to.fogNear, amount),
    fogFar: blendNumber(from.fogFar, to.fogFar, amount),
  };
}

export type SceneHandle = {
  requestPointerLock: () => void;
  releasePointerLock: () => void;
  hasPointerLock: () => boolean;
  resetForMenu: () => void;
};

type SceneProps = {
  settings: GameSettings;
  audioVolumes: AudioVolumeSettings;
  stressCount: StressModeCount;
  practiceMap: PracticeMapDefinition;
  booting: boolean;
  deferredAssetsEnabled: boolean;
  presentation: ScenePresentation;
  gameplayInputEnabled: boolean;
  onPlayerSnapshot: (snapshot: PlayerSnapshot) => void;
  onPerfMetrics: (metrics: PerfMetrics) => void;
  onHitMarker: (kind: HitMarkerKind, damage: number, targetId: string) => void;
  onShotFired: (state: ShotFiredState) => void;
  onWeaponEquippedChange: (equipped: boolean) => void;
  onActiveWeaponChange: (weapon: WeaponKind) => void;
  onSniperRechamberChange: (state: SniperRechamberState) => void;
  onAimingStateChange: (state: AimingState) => void;
  onBootReady: () => void;
  characterOverride?: CharacterModelOverride;
  onPauseMenuToggle?: () => void;
};

const getPlaygroundSections = () => getPlaygroundHud().sections;

/** The section a target belongs to (range dummies, bots, drones). */
function isTargetSectionOff(target: TargetState, sections: PlaygroundSections) {
  if (target.kind === "bot") return !sections.bots;
  if (target.kind === "drone") return !sections.drones;
  return !sections.range;
}

function waitForAnimationFrame() {
  return new Promise<void>((resolve) => {
    window.requestAnimationFrame(() => resolve());
  });
}

function SceneBootCompiler({
  enabled,
  onReady,
}: {
  enabled: boolean;
  onReady: () => void;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const startedRef = useRef(false);

  useEffect(() => {
    if (!enabled || startedRef.current) {
      return;
    }

    let cancelled = false;
    startedRef.current = true;

    void (async () => {
      await waitForAnimationFrame();
      await waitForAnimationFrame();
      if (cancelled) {
        return;
      }

      try {
        markBootEvent("boot:scene-compile-start");
        const renderer = gl as THREE.WebGLRenderer & {
          compileAsync?: (
            scene: THREE.Scene,
            camera: THREE.Camera,
          ) => Promise<void>;
        };
        if (typeof renderer.compileAsync === "function") {
          await renderer.compileAsync(scene, camera);
        } else {
          renderer.compile(scene, camera);
        }
        markBootEvent("boot:scene-compile-end");
      } catch (error) {
        console.warn("[Scene] Warm-up compile failed", error);
        markBootEvent("boot:scene-compile-end", {
          failed: true,
        });
      }

      await waitForAnimationFrame();
      if (!cancelled) {
        onReady();
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [camera, enabled, gl, onReady, scene]);

  return null;
}

function SceneContextRecoveryWatcher({
  onContextLost,
}: {
  onContextLost: () => void;
}) {
  const gl = useThree((state) => state.gl);

  useEffect(() => {
    const canvas = gl.domElement;
    const handleContextLost = (event: Event) => {
      event.preventDefault();
      onContextLost();
    };

    canvas.addEventListener("webglcontextlost", handleContextLost as EventListener, {
      passive: false,
    });

    return () => {
      canvas.removeEventListener(
        "webglcontextlost",
        handleContextLost as EventListener,
      );
    };
  }, [gl, onContextLost]);

  return null;
}

// Memoized: GameRoot re-renders for HUD state (ammo, hit markers, perf) must
// not reconcile the whole r3f tree.
export const Scene = memo(forwardRef<SceneHandle, SceneProps>(function Scene({
  settings,
  audioVolumes,
  stressCount,
  practiceMap,
  booting,
  deferredAssetsEnabled,
  presentation,
  gameplayInputEnabled,
  onPlayerSnapshot,
  onPerfMetrics,
  onHitMarker,
  onShotFired,
  onWeaponEquippedChange,
  onActiveWeaponChange,
  onSniperRechamberChange,
  onAimingStateChange,
  onBootReady,
  characterOverride,
  onPauseMenuToggle,
}: SceneProps, ref) {
  countProbeRender("sceneRenders");
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  const [targets, setTargets] = useState<TargetState[]>(() =>
    clonePracticeMapTargets(practiceMap.targets),
  );
  const targetVisualRegistryRef = useRef<Map<string, TargetVisualHandle>>(
    new Map(),
  );
  const sceneTargetsRef = useRef(targets);
  const runtimeRef = useRef<GameplayRuntimeHandle | null>(null);
  const recoveringContextRef = useRef(false);
  const [runtimeAssetsReady, setRuntimeAssetsReady] = useState(false);
  sceneTargetsRef.current = targets;
  // Playground sections that are off: their targets are not drawn or updated
  // (the components below) and count as disabled for the gameplay runtime,
  // so they are never hit and the range dummies do not block the player.
  const playgroundSections = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundSections);
  const runtimeTargets = useMemo(() => {
    if (playgroundSections.range && playgroundSections.bots && playgroundSections.drones) return targets;
    return targets.map((target) =>
      !target.disabled && isTargetSectionOff(target, playgroundSections) ? { ...target, disabled: true } : target
    );
  }, [playgroundSections, targets]);
  const resetTimeoutsRef = useRef<Map<string, number>>(new Map());
  const compileReady = booting && runtimeAssetsReady;
  const isPlaying = presentation.phase === "playing";
  // Menu and transitions keep their fixed caps; gameplay uses the setting.
  const paceFps = isPlaying
    ? settings.fpsCap
    : presentation.phase === "menu"
    ? MENU_FRAME_RATE
    : TRANSITION_FRAME_RATE;
  const paceEnabled = paceFps > 0;
  // The menu draws its own backdrop over the scene, so no frames are drawn
  // under it (the canvas is hidden too, see App.css).
  const scenePaused = !booting && presentation.phase === "menu";
  const isBootReveal = presentation.phase === "bootReveal";
  const isLobbyStage = presentation.phase === "menu";
  const renderedPracticeMap = !booting && presentation.phase === "playing"
    ? practiceMap
    : RANGE_PRACTICE_MAP;
  const showSkyBackdrop = !isBootReveal && !isLobbyStage;
  const selectedSkyTheme = DAY_ENVIRONMENT;
  const useRangeTheme = renderedPracticeMap.environment.kind === RANGE_PRACTICE_MAP.environment.kind;

  const [dynamicScale, setDynamicScale] = useState(1);
  const handleDynamicScaleChange = useCallback((scale: number) => {
    setDynamicScale(scale);
    publishRenderScale(scale);
    perfProbe.renderScale = scale;
  }, []);
  const dpr = useMemo(() => {
    const devicePixelRatio =
      typeof window !== "undefined" ? window.devicePixelRatio || 1 : 1;
    const base = Math.min(devicePixelRatio, settings.maxPixelRatio) *
      settings.pixelRatioScale;
    return Math.min(2, Math.max(MIN_PIXEL_RATIO, base * dynamicScale));
  }, [dynamicScale, settings.maxPixelRatio, settings.pixelRatioScale]);
  const canvasGl = useMemo(
    () => ({ ...CANVAS_GL, antialias: settings.antialias }),
    [settings.antialias],
  );

  const phaseProgress = clamp01(presentation.phaseProgress);
  const worldTheme = clamp01(
    presentation.worldTheme - presentation.killPulse * 0.08,
  );
  const rangeThemeBlend = clamp01(presentation.worldTheme);
  // Sun shadows only once the live world is showing (not on the menu stage).
  const sunShadows = settings.shadows && worldTheme > 0.6;
  const sunProfile = SUN_SHADOW_PROFILES[settings.shadowQuality];
  const environmentQuality = getEnvironmentQuality(settings);
  const floorGridOpacity = presentation.phase === "menu"
    ? 0
    : presentation.phase === "entering"
    ? 0.14 * (1 - clamp01(phaseProgress / 0.28))
    : presentation.phase === "returning"
    ? 0.14 * clamp01((phaseProgress - 0.72) / 0.16)
    : 0;
  const rangeLighting = useMemo(
    () =>
      blendLightingPresets(
        selectedSkyTheme.lighting.menu,
        selectedSkyTheme.lighting.gameplay,
        rangeThemeBlend,
      ),
    [rangeThemeBlend, selectedSkyTheme],
  );
  const backgroundColor = isLobbyStage
    ? LOBBY_STAGE_BG
    : isBootReveal
    ? blendColor(VOID_BG, rangeLighting.background, worldTheme)
    : useRangeTheme
    ? rangeLighting.background
    : blendColor(VOID_BG, LIVE_BG, worldTheme);
  const fogColor = isLobbyStage
    ? LOBBY_STAGE_FOG
    : isBootReveal
    ? blendColor(VOID_FOG, rangeLighting.fog, worldTheme)
    : useRangeTheme
    ? rangeLighting.fog
    : blendColor(VOID_FOG, LIVE_FOG, worldTheme);
  const fogNear = useRangeTheme ? rangeLighting.fogNear : 60;
  const fogFar = useRangeTheme ? rangeLighting.fogFar : 420;
  const skyLightColor = isLobbyStage
    ? LOBBY_STAGE_SKY_LIGHT
    : isBootReveal
    ? blendColor(VOID_SKY_LIGHT, rangeLighting.skyLight, worldTheme)
    : useRangeTheme
    ? rangeLighting.skyLight
    : blendColor(VOID_SKY_LIGHT, LIVE_SKY_LIGHT, worldTheme);
  const groundLightColor = isLobbyStage
    ? LOBBY_STAGE_GROUND_LIGHT
    : isBootReveal
    ? blendColor(VOID_GROUND_LIGHT, rangeLighting.groundLight, worldTheme)
    : useRangeTheme
    ? rangeLighting.groundLight
    : blendColor(VOID_GROUND_LIGHT, LIVE_GROUND_LIGHT, worldTheme);
  const ambientIntensity = isLobbyStage
    ? 0.08
    : isBootReveal
    ? THREE.MathUtils.lerp(0, rangeLighting.ambientIntensity, worldTheme)
    : useRangeTheme
    ? rangeLighting.ambientIntensity
    : THREE.MathUtils.lerp(0.14, 0.5, worldTheme);
  const hemisphereIntensity = isLobbyStage
    ? 0.16
    : isBootReveal
    ? THREE.MathUtils.lerp(0.02, rangeLighting.hemisphereIntensity, worldTheme)
    : useRangeTheme
    ? rangeLighting.hemisphereIntensity
    : THREE.MathUtils.lerp(0.22, 0.95, worldTheme);
  const sunIntensity = isLobbyStage
    ? 0
    : isBootReveal
    ? THREE.MathUtils.lerp(0, rangeLighting.sunIntensity, worldTheme)
    : useRangeTheme
    ? rangeLighting.sunIntensity
    : THREE.MathUtils.lerp(0.05, 0.8, worldTheme);
  const sunColor = useRangeTheme ? rangeLighting.sunColor : "#ffd2a2";
  const fillIntensity = isLobbyStage
    ? 0.42
    : isBootReveal
    ? THREE.MathUtils.lerp(0, rangeLighting.fillIntensity, worldTheme)
    : useRangeTheme
    ? rangeLighting.fillIntensity
    : THREE.MathUtils.lerp(0.12, 0.6, worldTheme);
  const fillColor = useRangeTheme ? rangeLighting.fillColor : "#5ab8ff";
  const voidCharacterLightIntensity = isBootReveal
    ? 0
    : isLobbyStage
    ? 5.6
    : useRangeTheme
    ? rangeLighting.menuKeyIntensity
    : THREE.MathUtils.lerp(4.4, 0.16, worldTheme);
  const menuKeyLightColor = useRangeTheme
    ? rangeLighting.menuKeyColor
    : MENU_KEY_LIGHT;
  const stageFloorColor = isLobbyStage ? LOBBY_STAGE_COLOR : undefined;

  const handleTargetHit = useCallback(
    (targetId: string, damage: number, nowMs: number) => {
      // Several hits can land before React re-renders (shotgun pellets, fast
      // guns), so the kill check reads and updates a live copy of the HP, not
      // the last rendered state; otherwise a kill could miss its respawn.
      const currentTarget = sceneTargetsRef.current.find(
        (target: TargetState) => target.id === targetId,
      );
      if (!currentTarget || currentTarget.disabled) return;
      const hpAfter = Math.max(0, currentTarget.hp - damage);
      sceneTargetsRef.current = sceneTargetsRef.current.map((target) =>
        target.id === targetId
          ? { ...target, hp: hpAfter, disabled: hpAfter <= 0 }
          : target
      );

      // No startTransition — kills must render immediately
      setTargets((previousTargets) =>
        previousTargets.map((target) => {
          if (target.id !== targetId) return target;
          const newHp = Math.max(0, target.hp - damage);
          return {
            ...target,
            hp: newHp,
            disabled: newHp <= 0,
            hitUntil: nowMs + TARGET_FLASH_MS,
          };
        }),
      );

      if (hpAfter <= 0) {
        const existing = resetTimeoutsRef.current.get(targetId);
        if (existing !== undefined) {
          window.clearTimeout(existing);
        }
        const timeoutId = window.setTimeout(() => {
          resetTimeoutsRef.current.delete(targetId);
          setTargets((previousTargets) =>
            previousTargets.map((target) =>
              target.id === targetId
                ? { ...target, disabled: false, hp: target.maxHp }
                : target
            ),
          );
        }, currentTarget.respawnMs ?? RESPAWN_DELAY_MS);
        resetTimeoutsRef.current.set(targetId, timeoutId);
      }
    },
    [],
  );

  const handleResetTargets = useCallback(() => {
    for (const timeoutId of resetTimeoutsRef.current.values()) {
      window.clearTimeout(timeoutId);
    }
    resetTimeoutsRef.current.clear();
    startTransition(() => {
      setTargets((previousTargets) => resetTargets(previousTargets));
    });
  }, []);

  useEffect(() => {
    for (const timeoutId of resetTimeoutsRef.current.values()) {
      window.clearTimeout(timeoutId);
    }
    resetTimeoutsRef.current.clear();
    startTransition(() => {
      setTargets(clonePracticeMapTargets(practiceMap.targets));
    });
  }, [practiceMap]);

  const handleSceneContextLost = useCallback(() => {
    if (recoveringContextRef.current) {
      return;
    }
    recoveringContextRef.current = true;
    console.warn("[Scene] WebGL context lost. Rebuilding canvas.");
    window.setTimeout(() => {
      startTransition(() => {
        setCanvasEpoch((value) => value + 1);
      });
      recoveringContextRef.current = false;
    }, 120);
  }, []);

  useImperativeHandle(ref, () => ({
    requestPointerLock: () => {
      runtimeRef.current?.requestPointerLock();
    },
    releasePointerLock: () => {
      runtimeRef.current?.releasePointerLock();
    },
    hasPointerLock: () => {
      return runtimeRef.current?.hasPointerLock() ?? false;
    },
    resetForMenu: () => {
      handleResetTargets();
      runtimeRef.current?.resetForMenu();
    },
  }), [handleResetTargets]);

  useEffect(() => {
    const timeoutMap = resetTimeoutsRef.current;
    return () => {
      for (const timeoutId of timeoutMap.values()) {
        window.clearTimeout(timeoutId);
      }
      timeoutMap.clear();
    };
  }, []);

  return (
    <>
    <Canvas
      // The context's antialias flag is fixed at creation: rebuild on change.
      key={`${canvasEpoch}-${settings.antialias ? "aa" : "noaa"}`}
      className="game-canvas"
      tabIndex={-1}
      shadows={sunShadows ? "percentage" : false}
      dpr={dpr}
      camera={CANVAS_CAMERA}
      gl={canvasGl}
      frameloop={paceEnabled || scenePaused ? "never" : "always"}
    >
      <SceneContextRecoveryWatcher onContextLost={handleSceneContextLost} />
      <SceneFramePacer enabled={paceEnabled && !scenePaused} fps={paceFps} />
      <PausedClockRebase paused={scenePaused} />
      <DynamicResolution
        active={settings.dynamicResolution && isPlaying && gameplayInputEnabled}
        fpsCap={settings.fpsCap}
        onScaleChange={handleDynamicScaleChange}
      />
      <color attach="background" args={[backgroundColor]} />
      <fog attach="fog" args={[fogColor, fogNear, fogFar]} />
      <hemisphereLight
        args={[skyLightColor, groundLightColor, hemisphereIntensity]}
      />
      <ambientLight intensity={ambientIntensity} />
      <SunLight
        intensity={sunIntensity}
        color={sunColor}
        shadows={sunShadows}
        quality={settings.shadowQuality}
        targetVisualRegistryRef={targetVisualRegistryRef}
      />
      <directionalLight
        position={[-2, 3, 2]}
        intensity={fillIntensity}
        color={fillColor}
      />
      <pointLight
        position={[0.3, 2.4, 3.6]}
        intensity={voidCharacterLightIntensity}
        distance={11}
        decay={1.7}
        color={menuKeyLightColor}
      />
      <PracticeMapEnvironment
        practiceMap={renderedPracticeMap}
        shadows={settings.shadows}
        structureShadows={settings.shadows && sunProfile.fullScene}
        quality={environmentQuality}
        floorGridOpacity={floorGridOpacity}
        showSkyBackdrop={showSkyBackdrop}
        surfaceBlend={rangeThemeBlend}
        stageFloorColor={stageFloorColor}
      />
      <Targets
        targets={targets}
        shadows={sunShadows}
        reveal={presentation.targetReveal}
        loadCharacterAsset={deferredAssetsEnabled}
        characterOverride={characterOverride}
        visualRegistryRef={targetVisualRegistryRef}
        active={playgroundSections.range}
      />
      <StressBoxes
        count={practiceMap.supportsStressMode ? stressCount : 0}
        shadows={settings.shadows}
      />
      {renderedPracticeMap.environment.kind === "range-procedural"
        ? (
          <>
            <PlaygroundStatic shadows={settings.shadows && worldTheme > 0.6} />
            <PlaygroundActivators />
            <PlaygroundBots
              targets={targets}
              shadows={settings.shadows && worldTheme > 0.6}
              reveal={presentation.targetReveal}
              loadCharacterAsset={deferredAssetsEnabled}
              characterOverride={characterOverride}
              visualRegistryRef={targetVisualRegistryRef}
              active={playgroundSections.bots}
            />
            <PlaygroundDrones
              targets={targets}
              reveal={presentation.targetReveal}
              visualRegistryRef={targetVisualRegistryRef}
              active={playgroundSections.drones}
            />
            <PlaygroundController
              runtimeRef={runtimeRef}
              enabled={isPlaying && gameplayInputEnabled}
              phase={presentation.phase}
              spawnSection={spawnSectionFor(practiceMap.id)}
            />
          </>
        )
        : null}
      <GameplayRuntime
        ref={runtimeRef}
        practiceMap={practiceMap}
        audioVolumes={audioVolumes}
        presentation={presentation}
        gameplayInputEnabled={gameplayInputEnabled}
        sensitivity={settings.sensitivity}
        keybinds={settings.keybinds}
        crouchMode={settings.crouchMode}
        fov={settings.fov}
        weaponAlignment={settings.weaponAlignment}
        movement={settings.movement}
        loadout={settings.loadout}
        targets={runtimeTargets}
        targetVisualRegistryRef={targetVisualRegistryRef}
        onTargetHit={handleTargetHit}
        onResetTargets={handleResetTargets}
        onPlayerSnapshot={onPlayerSnapshot}
        onPerfMetrics={onPerfMetrics}
        onHitMarker={onHitMarker}
        onShotFired={onShotFired}
        onWeaponEquippedChange={onWeaponEquippedChange}
        onActiveWeaponChange={onActiveWeaponChange}
        onSniperRechamberChange={onSniperRechamberChange}
        onAimingStateChange={onAimingStateChange}
        onCriticalAssetsReadyChange={setRuntimeAssetsReady}
        characterOverride={characterOverride}
        onPauseMenuToggle={onPauseMenuToggle}
      />
      <BlobShadows
        opacity={clamp01((rangeThemeBlend - 0.6) / 0.4)}
        walkableSurfaces={renderedPracticeMap.walkableSurfaces}
        blockingVolumes={renderedPracticeMap.blockingVolumes}
        targetVisualRegistryRef={targetVisualRegistryRef}
        // Contact shadow under the feet: the cheap shadow map loses them.
        contact={sunShadows ? (sunProfile.fullScene ? 0.5 : 0.85) : 0}
      />
      <PerfProbe />
      <SceneBootCompiler enabled={compileReady} onReady={onBootReady} />
      {settings.showR3fPerf ? <Perf position="top-left" minimal /> : null}
    </Canvas>
    <PlaygroundHud />
    </>
  );
}));
