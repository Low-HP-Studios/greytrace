import {
  forwardRef,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useLayoutEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { Canvas, useThree } from "@react-three/fiber";
import { Perf } from "r3f-perf";
import { getMovementMap } from "../../sim/maps/moves";
import type { MovementMapId } from "../../sim/maps/moves/movement-map";
import type { AudioVolumeSettings } from "../Audio";
import { markBootEvent } from "../boot-trace";
import { CareerCounter } from "../career/CareerCounter";
import { RunDirector } from "../challenges/RunDirector";
import { Targets } from "../Targets";
import type { TargetVisualHandle } from "../target-logic";
import { TargetStore } from "../targets/target-store";
import type {
  GameSettings,
  ScenePresentation,
  StressModeCount,
} from "../types";
import type { SniperRechamberState, WeaponKind } from "../Weapon";
import {
  GameplayRuntime,
  type GameplayRuntimeHandle,
  type HitMarkerKind,
  type AimingState,
} from "./GameplayRuntime";
import type { CharacterModelOverride } from "./CharacterModel";
import { RangeHall } from "./hall/RangeHall";
import { StressBoxes } from "./MapEnvironment";
import { Outdoors } from "./Outdoors";
import {
  RANGE_PRACTICE_MAP,
  type PracticeMapDefinition,
} from "./practice-maps";
import { CANVAS_CAMERA, CANVAS_GL, CHARACTER_MODEL_URL } from "./scene-constants";
import { compileAhead } from "./runtime/compile-ahead";
import { KeptPlay } from "./runtime/kept-play";
import { countProbeRender } from "./runtime/perf-probe";
import { PerfProbe } from "./runtime/PerfProbe";
import { perfProbe } from "./runtime/perf-probe";
import {
  DynamicResolution,
  PausedClockRebase,
  PictureSizeRedraw,
  SceneFramePacer,
} from "./runtime/FrameRateControl";
import { FrameMeterDriver } from "./runtime/FrameMeterDriver";
import { phonePace } from "./runtime/phone-pace";
import { RangeFrameDriver } from "./runtime/range-frame";
import { getFallWorld } from "./runtime/target-fall";
import { LabHud } from "../hud/LabHud";
import { PlaygroundHud } from "../hud/PlaygroundHud";
import { INTERNAL_CONTENT } from "../internal";
import { isPhone } from "../phone/phone-profile";
import { useCalmSize } from "../phone/use-calm-size";
import { LabController } from "./lab/LabController";
import { LabStatic } from "./lab/LabStatic";
import { MovesController } from "./moves/MovesController";
import { MovesGhost } from "./moves/MovesGhost";
import { MovesStatic } from "./moves/MovesStatic";
import { RANGE_BOTS } from "./playground/bot-arena";
import { PlaygroundBots } from "./playground/PlaygroundBots";
import { PlaygroundController } from "./playground/PlaygroundController";
import { PlayKeys } from "./playground/PlayKeys";
import { PlaygroundDrones } from "./playground/PlaygroundDrones";
import { PlaygroundActivators } from "./playground/PlaygroundActivators";
import { spawnSectionFor } from "./playground/layout";
import { getPlaygroundHud, subscribePlaygroundHud } from "./playground/playground-store";
import { createSalternBots, type SalternBots } from "./saltern/saltern-bots";
import { SalternController } from "./saltern/SalternController";
import { SalternStatic } from "./saltern/SalternStatic";
import { WorldGroup } from "./WorldGroup";
import { HitEffectsWarmup } from "./HitEffectsWarmup";
import { GunPreparation } from "./GunPreparation";
import { RebuiltScenePreparation } from "./RebuiltScenePreparation";
import { RangeLights } from "./RangeLights";
import { SceneryClock } from "./scenery-time";
import { BlobShadows } from "./BlobShadows";
import { SUN_SHADOW_PROFILES } from "./runtime/sun-shadow";
import { getEnvironmentQuality } from "../settings/graphics-presets";
import { useKeys } from "../settings/use-keys";
import { useWindowSize } from "../settings/use-window-size";
import { clampPixelRatio, getBasePixelRatio, getStretchedPicture } from "../settings/view-size";

export type { HitMarkerKind, AimingState };

const MENU_FRAME_RATE = 30;
/** Behind the pause menu only the sea moves, and a setting that is being changed has to be seen. */
const STANDING_FRAME_RATE = 30;
/** A canvas that is shown larger or smaller measures itself as it is laid out, and at once. */
const SCALED_MEASURE = { offsetSize: true, debounce: 0 };

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

export type SceneHandle = {
  /** Resolves to whether the canvas holds the pointer. */
  requestPointerLock: () => Promise<boolean>;
  releasePointerLock: () => void;
  resetForMenu: () => void;
} & Pick<GameplayRuntimeHandle, "takeInHand" | "getSlotInHand">;

type SceneProps = {
  settings: GameSettings;
  audioVolumes: AudioVolumeSettings;
  stressCount: StressModeCount;
  practiceMap: PracticeMapDefinition;
  booting: boolean;
  deferredAssetsEnabled: boolean;
  presentation: ScenePresentation;
  gameplayInputEnabled: boolean;
  /** The range stands still (session.ts). */
  frozen: boolean;
  onWeaponEquippedChange: (equipped: boolean) => void;
  onActiveWeaponChange: (weapon: WeaponKind) => void;
  onSniperRechamberChange: (state: SniperRechamberState) => void;
  onAimingStateChange: (state: AimingState) => void;
  onBootReady: () => void;
  characterOverride?: CharacterModelOverride;
};

const getPlaygroundSections = () => getPlaygroundHud().sections;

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
        await compileAhead(gl, scene, camera);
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
  frozen,
  onWeaponEquippedChange,
  onActiveWeaponChange,
  onSniperRechamberChange,
  onAimingStateChange,
  onBootReady,
  characterOverride,
}: SceneProps, ref) {
  countProbeRender("sceneRenders");
  const { actionKeys, shownKeys } = useKeys(settings);
  const [canvasEpoch, setCanvasEpoch] = useState(0);
  // Outside the Canvas, so a rebuilt canvas keeps the targets' health. Not
  // subscribed here: a hit must not render the scene.
  const [targetStore] = useState(() => new TargetStore(practiceMap.targets));
  const [kept] = useState(() => new KeptPlay());
  const targetVisualRegistryRef = useRef<Map<string, TargetVisualHandle>>(
    new Map(),
  );
  const runtimeRef = useRef<GameplayRuntimeHandle | null>(null);
  const recoveringContextRef = useRef(false);
  const drawNowRef = useRef<(() => void) | null>(null);
  const [runtimeAssetsReady, setRuntimeAssetsReady] = useState(false);
  // Playground sections that are off: their targets are not drawn or updated
  // (the components below) and count as disabled for the gameplay runtime,
  // so they are never hit and the range dummies do not block the player.
  const playgroundSections = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundSections);
  useEffect(() => {
    targetStore.setSections(playgroundSections);
  }, [playgroundSections, targetStore]);
  const compileReady = booting && runtimeAssetsReady;
  const isPlaying = presentation.phase === "playing";
  // The menu keeps its fixed cap; gameplay uses the setting.
  const playFps = isPlaying ? settings.fpsCap : MENU_FRAME_RATE;
  const paceFps = frozen && (playFps === 0 || playFps > STANDING_FRAME_RATE) ? STANDING_FRAME_RATE : playFps;
  // In play a phone's pictures go with the refreshes of its screen (runtime/phone-pace.ts).
  const pace = isPhone && isPlaying && !frozen ? phonePace : null;
  useLayoutEffect(() => {
    if (isPhone) phonePace.setGoal(settings.fpsCap);
  }, [settings.fpsCap]);
  const paceEnabled = paceFps > 0 || pace !== null;
  // The menu draws its own backdrop over the scene, so no frames are drawn
  // under it (the canvas is hidden too, see App.css).
  const scenePaused = !booting && presentation.phase === "menu";
  // A map is built when it is picked in the menu, not at the click on Play.
  const renderedPracticeMap = booting ? RANGE_PRACTICE_MAP : practiceMap;
  // Sea, sky, palms and sand belong to the two maps outdoors: they come with the first of them that is picked.
  const [outdoorMap, setOutdoorMap] = useState<PracticeMapDefinition | null>(null);
  if (renderedPracticeMap.land && outdoorMap !== renderedPracticeMap) setOutdoorMap(renderedPracticeMap);
  const onRange = renderedPracticeMap.world === "range";
  /** Under a roof: the halls of the range and those of the movement maps. */
  const indoors = !renderedPracticeMap.land;
  const movesMap = renderedPracticeMap.world === "moves" ? getMovementMap(renderedPracticeMap.id as MovementMapId) : null;
  // The range is always built, its dummies and shaders are loaded behind the loading screen;
  // the movement map from the first time it is picked.
  const [movementBuilt, setMovementBuilt] = useState(false);
  if (practiceMap.world === "movement" && !movementBuilt) setMovementBuilt(true);
  // The salt works likewise, with the ways of its bots. The bots themselves are those of the range.
  const [salternBots, setSalternBots] = useState<SalternBots | null>(null);
  if (practiceMap.world === "saltern" && !salternBots) setSalternBots(createSalternBots());

  const [dynamicScale, setDynamicScale] = useState(1);
  const handleDynamicScaleChange = useCallback((scale: number) => {
    setDynamicScale(scale);
    perfProbe.renderScale = scale;
  }, []);
  const windowNow = useWindowSize();
  /** Of the canvas; on a phone it follows the window only once that is quiet. */
  const windowSize = useCalmSize(windowNow);
  // Drawn narrower and shown over the whole window. The browser does the stretching: the
  // renderer, the camera and all that reads the canvas's size know only the narrow picture.
  const stretched = getStretchedPicture(settings.pictureShape, windowSize);
  const baseDpr = getBasePixelRatio(settings, stretched ? { ...windowSize, width: stretched.width } : windowSize);
  const canvasStyle = useMemo(() => {
    if (!isPhone) {
      return stretched
        ? { width: stretched.width, transform: `scaleX(${stretched.stretch})`, transformOrigin: "0 0" }
        : undefined;
    }
    const width = stretched?.width ?? windowSize.width;
    const { height } = windowSize;
    // Until the canvas has its new size, the last picture fills the window, with its middle under the crosshair.
    const scale = `scale(${windowNow.width / (width || 1)}, ${windowNow.height / (height || 1)})`;
    return { width, height, transform: scale, transformOrigin: "0 0" };
  }, [stretched, windowNow, windowSize]);
  const dpr = clampPixelRatio(baseDpr * dynamicScale);
  const canvasGl = useMemo(
    () => ({ ...CANVAS_GL, antialias: settings.antialias }),
    [settings.antialias],
  );

  const worldTheme = clamp01(presentation.worldTheme);
  const rangeThemeBlend = clamp01(presentation.worldTheme);
  // Sun shadows only once the live world is showing (not on the menu stage).
  const sunShadows = settings.shadows && worldTheme > 0.6;
  const sunProfile = SUN_SHADOW_PROFILES[settings.shadowQuality];
  const environmentQuality = getEnvironmentQuality(settings);

  useEffect(() => {
    // On another map the range's targets only rest, with all sections off: taking them out would
    // cost their models and shaders, and a long way back.
    targetStore.load((practiceMap.world === "movement" || practiceMap.world === "moves" ? RANGE_PRACTICE_MAP : practiceMap).targets);
    return () => targetStore.cancelRespawns();
  }, [practiceMap, targetStore]);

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
    requestPointerLock: () =>
      runtimeRef.current?.requestPointerLock() ?? Promise.resolve(false),
    releasePointerLock: () => {
      runtimeRef.current?.releasePointerLock();
    },
    resetForMenu: () => {
      kept.playing = null;
      targetStore.reset();
      runtimeRef.current?.resetForMenu();
    },
    takeInHand: (slot, gunId) => runtimeRef.current?.takeInHand(slot, gunId),
    getSlotInHand: () => runtimeRef.current?.getSlotInHand() ?? null,
  }), [kept, targetStore]);

  return (
    <>
    <Canvas
      // The context's antialias flag is fixed at creation: rebuild on change.
      key={`${canvasEpoch}-${settings.antialias ? "aa" : "noaa"}`}
      className="game-canvas"
      tabIndex={-1}
      style={canvasStyle}
      resize={canvasStyle ? SCALED_MEASURE : undefined}
      shadows={sunShadows ? "percentage" : false}
      dpr={dpr}
      camera={CANVAS_CAMERA}
      gl={canvasGl}
      frameloop={paceEnabled || scenePaused ? "never" : "always"}
    >
      <SceneContextRecoveryWatcher onContextLost={handleSceneContextLost} />
      <SceneFramePacer enabled={paceEnabled && !scenePaused} fps={paceFps} pace={pace} drawNowRef={drawNowRef} />
      <PausedClockRebase paused={scenePaused} />
      <RangeFrameDriver />
      <SceneryClock />
      <DynamicResolution
        playing={isPlaying}
        active={settings.dynamicResolution && isPlaying && gameplayInputEnabled && !frozen}
        fpsCap={settings.fpsCap}
        onScaleChange={handleDynamicScaleChange}
      />
      <RangeLights
        indoors={indoors}
        shadows={sunShadows}
        shadowQuality={settings.shadowQuality}
        targetVisualRegistryRef={targetVisualRegistryRef}
      />
      {outdoorMap
        ? (
          <WorldGroup name="outdoors" shown={!indoors}>
            <Outdoors
              map={outdoorMap}
              shadows={settings.shadows}
              structureShadows={settings.shadows && sunProfile.fullScene}
              quality={environmentQuality}
              surfaceBlend={rangeThemeBlend}
            />
          </WorldGroup>
        )
        : null}
      <StressBoxes
        count={practiceMap.supportsStressMode ? stressCount : 0}
        shadows={settings.shadows}
      />
      <WorldGroup name="range-world" shown={onRange}>
        <RangeHall
          quality={environmentQuality}
          shadows={sunShadows}
          startX={renderedPracticeMap.playerSpawn.position[0]}
          playing={isPlaying}
          runtimeRef={runtimeRef}
        />
        <Targets
          store={targetStore}
          shadows={sunShadows}
          castsInPlay={settings.shadows}
          reveal={presentation.targetReveal}
          color={settings.targetColor}
          loadCharacterAsset={deferredAssetsEnabled}
          visualRegistryRef={targetVisualRegistryRef}
          motion={settings.characterMotion}
          active={playgroundSections.range}
          ground={getFallWorld(RANGE_PRACTICE_MAP)}
        />
        <PlaygroundActivators runtimeRef={runtimeRef} />
        <PlaygroundDrones
          kept={kept}
          store={targetStore}
          reveal={presentation.targetReveal}
          color={settings.targetColor}
          visualRegistryRef={targetVisualRegistryRef}
          active={playgroundSections.drones}
        />
      </WorldGroup>
      <PlaygroundBots
        kept={kept}
        arena={practiceMap.world === "saltern" && salternBots ? salternBots : RANGE_BOTS}
        store={targetStore}
        shadows={settings.shadows && worldTheme > 0.6}
        reveal={presentation.targetReveal}
        color={settings.targetColor}
        loadCharacterAsset={deferredAssetsEnabled}
        visualRegistryRef={targetVisualRegistryRef}
        motion={settings.characterMotion}
        active={playgroundSections.bots}
        runtimeRef={runtimeRef}
        ground={getFallWorld(practiceMap)}
      />
      {salternBots
        ? (
          <WorldGroup name="saltern-world" shown={renderedPracticeMap.world === "saltern"}>
            <SalternStatic shadows={settings.shadows} />
          </WorldGroup>
        )
        : null}
      {movementBuilt
        ? (
          <WorldGroup name="movement-world" shown={renderedPracticeMap.world === "movement"}>
            <LabStatic keybinds={shownKeys} shadows={settings.shadows} />
          </WorldGroup>
        )
        : null}
      <PlayKeys enabled={isPlaying && gameplayInputEnabled} bots={practiceMap.world !== "movement" && practiceMap.world !== "moves"} guns={practiceMap.world !== "moves"} />
      {practiceMap.world === "range"
        ? (
          <PlaygroundController
            kept={kept}
            map={practiceMap.id}
            runtimeRef={runtimeRef}
            enabled={isPlaying && gameplayInputEnabled}
            phase={presentation.phase}
            spawnSection={spawnSectionFor(practiceMap.id)}
          />
        )
        : null}
      {practiceMap.world === "movement"
        ? (
          <LabController
            kept={kept}
            runtimeRef={runtimeRef}
            enabled={isPlaying && gameplayInputEnabled}
            phase={presentation.phase}
          />
        )
        : null}
      {practiceMap.world === "saltern" && salternBots
        ? <SalternController kept={kept} map={practiceMap.id} bots={salternBots} phase={presentation.phase} />
        : null}
      {movesMap
        ? (
          <>
            <WorldGroup name="moves-world" shown>
              <MovesStatic
                map={movesMap}
                quality={environmentQuality}
                shadows={settings.shadows}
                blockShadows={sunShadows}
                playing={isPlaying}
                runtimeRef={runtimeRef}
              />
            </WorldGroup>
            <MovesController key={movesMap.id} kept={kept} map={movesMap} runtimeRef={runtimeRef} phase={presentation.phase} />
            <MovesGhost
              map={movesMap}
              choice={settings.movesGhost}
              modelUrl={characterOverride?.modelUrl ?? CHARACTER_MODEL_URL}
              shadows={settings.shadows}
            />
          </>
        )
        : null}
      <GameplayRuntime
        ref={runtimeRef}
        kept={kept}
        frozen={frozen}
        booted={deferredAssetsEnabled}
        practiceMap={practiceMap}
        audioVolumes={audioVolumes}
        presentation={presentation}
        gameplayInputEnabled={gameplayInputEnabled}
        sensitivity={settings.sensitivity}
        keys={actionKeys}
        characterMotion={settings.characterMotion}
        missRing={settings.missRing}
        fov={settings.fov}
        weaponAlignment={settings.weaponAlignment}
        movement={settings.movement}
        loadout={settings.loadout}
        suit={settings.suit}
        sunCasts={settings.shadows}
        targetColor={settings.targetColor}
        targetStore={targetStore}
        targetVisualRegistryRef={targetVisualRegistryRef}
        onWeaponEquippedChange={onWeaponEquippedChange}
        onActiveWeaponChange={onActiveWeaponChange}
        onSniperRechamberChange={onSniperRechamberChange}
        onAimingStateChange={onAimingStateChange}
        onCriticalAssetsReadyChange={setRuntimeAssetsReady}
        characterOverride={characterOverride}
      />
      <BlobShadows
        opacity={clamp01((rangeThemeBlend - 0.6) / 0.4)}
        walkableSurfaces={renderedPracticeMap.walkableSurfaces}
        blockingVolumes={renderedPracticeMap.blockingVolumes}
        targetVisualRegistryRef={targetVisualRegistryRef}
        // Contact shadow under the feet: the cheap shadow map loses them.
        contact={sunShadows ? (indoors ? 0.95 : sunProfile.fullScene ? 0.5 : 0.85) : 0}
        polished={renderedPracticeMap.world === "range"}
      />
      <RunDirector kept={kept} runtimeRef={runtimeRef} store={targetStore} loadout={settings.loadout} />
      <CareerCounter runtimeRef={runtimeRef} enabled={isPlaying && gameplayInputEnabled} />
      {presentation.phase === "playing"
        // Again when the shadows change: they are part of every shader.
        ? <HitEffectsWarmup key={sunShadows ? "shadows" : "plain"} />
        : null}
      <GunPreparation
        enabled={deferredAssetsEnabled}
        playing={isPlaying}
        shadows={settings.shadows}
        loadout={settings.loadout}
      />
      <PerfProbe />
      <FrameMeterDriver
        paused={scenePaused}
        fpsCap={playFps}
        renderScale={dpr / clampPixelRatio(baseDpr)}
        gpuTiming={!settings.showR3fPerf}
      />
      <SceneBootCompiler enabled={compileReady} onReady={onBootReady} />
      <RebuiltScenePreparation
        booted={deferredAssetsEnabled}
        inMenu={scenePaused}
        shadows={settings.shadows}
        look={settings.shadowQuality}
      />
      {settings.showR3fPerf ? <Perf position="top-left" minimal /> : null}
      <PictureSizeRedraw drawNowRef={drawNowRef} />
    </Canvas>
    <PlaygroundHud keys={actionKeys} keybinds={shownKeys} loadout={settings.loadout} world={practiceMap.world} />
    {practiceMap.world === "movement" ? <LabHud full={INTERNAL_CONTENT} /> : null}
    </>
  );
}));
