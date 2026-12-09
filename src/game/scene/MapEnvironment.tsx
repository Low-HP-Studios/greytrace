import { useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import type { BlockingVolume } from "../map-layout";
import type { StressModeCount } from "../types";
import type { PracticeMapDefinition } from "./practice-maps";
import { RANGE_PRACTICE_MAP } from "./practice-maps";
import { OCEAN_LEVEL_Y } from "./scene-constants";
import {
  createAnimeGroundTexture,
  createIceTexture,
  createNightSkyTexture,
  createSkyTexture,
  createSpaceFloorTexture,
  createTdmCoverTexture,
  createTdmFloorTexture,
  createTdmWallTexture,
  createTundraTexture,
} from "./Textures";
import { loadGlbAsset } from "../AssetLoader";
import {
  DEFAULT_SKY_ASSET_URL,
  DEFAULT_SKY_ID,
  getSkyById,
  type RangeTextureKind,
  type SkyEnvironmentTheme,
} from "../sky-registry";

const VOID_SKY = new THREE.Color("#040405");
const LIVE_SKY = new THREE.Color("#b8d4e8");
const GRID_MAJOR_COLOR = new THREE.Color("#8fb3ff");
const GRID_MINOR_COLOR = new THREE.Color("#ffffff");
const TUNDRA_COLOR_VOID = new THREE.Color("#171d24");
const TUNDRA_COLOR_LIVE = new THREE.Color("#dde7f0");
const ICE_COLOR_VOID = new THREE.Color("#141e28");
const ICE_COLOR_LIVE = new THREE.Color("#7ab5c8");
const FLOOR_GRID_DIVISIONS = 16;
const BACKDROP_SHELF_PADDING = 26;
const BACKDROP_SHELF_MIN_SIZE = 196;
const OCEAN_PADDING = 84;
const SKY_ASSET_BASE_RADIUS = 500;
const WORLD_SKY_RADIUS = 560;

const DEFAULT_RANGE_THEME = getSkyById(DEFAULT_SKY_ID).environmentTheme;

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

function blendColor(from: THREE.Color, to: THREE.Color, amount: number) {
  return new THREE.Color().copy(from).lerp(to, clamp01(amount));
}

function blendNumber(from: number, to: number, amount: number) {
  return THREE.MathUtils.lerp(from, to, clamp01(amount));
}

function blendHexColor(from: string, to: string, amount: number) {
  return new THREE.Color(from).lerp(new THREE.Color(to), clamp01(amount));
}

function resolveRangeTexture(
  kind: RangeTextureKind,
  textures: Record<RangeTextureKind, THREE.Texture | null>,
) {
  return textures[kind] ?? undefined;
}

function RangeFloodlight({
  position,
  mastHeight,
  beamColor,
  beamIntensity,
  beamDistance,
}: {
  position: [number, number, number];
  mastHeight: number;
  beamColor: THREE.ColorRepresentation;
  beamIntensity: number;
  beamDistance: number;
}) {
  return (
    <group position={position}>
      <mesh position={[0, mastHeight / 2, 0]} castShadow={false} receiveShadow={false}>
        <boxGeometry args={[0.26, mastHeight, 0.26]} />
        <meshStandardMaterial color="#2a3141" roughness={0.5} metalness={0.58} />
      </mesh>
      <mesh position={[0, mastHeight + 0.42, 0]} castShadow={false} receiveShadow={false}>
        <boxGeometry args={[1.24, 0.46, 0.72]} />
        <meshStandardMaterial color="#343d56" roughness={0.38} metalness={0.68} />
      </mesh>
      <mesh position={[0, mastHeight + 0.42, 0.37]} castShadow={false} receiveShadow={false}>
        <boxGeometry args={[0.94, 0.18, 0.06]} />
        <meshBasicMaterial color={beamColor} toneMapped={false} />
      </mesh>
      <pointLight
        position={[0, mastHeight + 0.12, 0.24]}
        intensity={beamIntensity}
        distance={beamDistance}
        decay={1.35}
        color={beamColor}
      />
    </group>
  );
}

function RangePracticalLights({
  centerX,
  centerZ,
  sizeX,
  sizeZ,
  blend,
}: {
  centerX: number;
  centerZ: number;
  sizeX: number;
  sizeZ: number;
  blend: number;
}) {
  const liveBlend = clamp01((blend - 0.34) / 0.66);

  if (liveBlend <= 0.001) {
    return null;
  }

  const sideOffsetX = sizeX * 0.22;
  const nearLightZ = centerZ - sizeZ * 0.16;
  const farLightZ = centerZ - sizeZ * 0.34;
  const sideBeamIntensity = THREE.MathUtils.lerp(6, 42, liveBlend);
  const farBeamIntensity = THREE.MathUtils.lerp(5, 34, liveBlend);
  const nearFillIntensity = THREE.MathUtils.lerp(1.4, 18, liveBlend);
  const accentColor = "#dbe3ff";
  const fillColor = "#b6c8ff";
  const moonKeyIntensity = THREE.MathUtils.lerp(0.22, 0.78, liveBlend);
  const sideKeyIntensity = THREE.MathUtils.lerp(0.12, 0.42, liveBlend);

  return (
    <group>
      <RangeFloodlight
        position={[centerX - sideOffsetX, 0, nearLightZ]}
        mastHeight={9.2}
        beamColor={accentColor}
        beamIntensity={sideBeamIntensity}
        beamDistance={126}
      />
      <RangeFloodlight
        position={[centerX + sideOffsetX, 0, nearLightZ]}
        mastHeight={9.2}
        beamColor={accentColor}
        beamIntensity={sideBeamIntensity}
        beamDistance={126}
      />
      <RangeFloodlight
        position={[centerX, 0, farLightZ]}
        mastHeight={10.4}
        beamColor={fillColor}
        beamIntensity={farBeamIntensity}
        beamDistance={136}
      />
      <directionalLight
        position={[centerX, 18, centerZ + sizeZ * 0.22]}
        intensity={moonKeyIntensity}
        color="#dbe4ff"
      />
      <directionalLight
        position={[centerX + sizeX * 0.18, 11, centerZ + sizeZ * 0.08]}
        intensity={sideKeyIntensity}
        color="#8fb2ff"
      />
      <pointLight
        position={[centerX, 6.4, centerZ + sizeZ * 0.06]}
        intensity={nearFillIntensity}
        distance={94}
        decay={1.05}
        color="#eef3ff"
      />
    </group>
  );
}

function createSkyMaterial(source: THREE.Material) {
  const texturedSource = source as THREE.Material & {
    emissiveMap?: THREE.Texture | null;
    map?: THREE.Texture | null;
  };
  const map = texturedSource.map ?? texturedSource.emissiveMap ?? null;
  if (map) {
    map.colorSpace = THREE.SRGBColorSpace;
  }

  const material = new THREE.MeshBasicMaterial({
    color: "#ffffff",
    map: map ?? undefined,
    side: THREE.DoubleSide,
    depthWrite: false,
    fog: false,
  });
  material.toneMapped = false;
  return material;
}

function disposeObjectMaterials(root: THREE.Object3D) {
  root.traverse((child) => {
    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    const materials = Array.isArray(mesh.material)
      ? mesh.material
      : [mesh.material];
    for (const material of materials) {
      material?.dispose();
    }
  });
}

function prepareSkyAsset(root: THREE.Object3D) {
  root.traverse((child) => {
    child.userData.skipCollision = true;
    child.userData.bulletHittable = false;

    if (!(child as THREE.Mesh).isMesh) return;
    const mesh = child as THREE.Mesh;
    mesh.castShadow = false;
    mesh.receiveShadow = false;
    mesh.renderOrder = -100;
    mesh.frustumCulled = false;

    mesh.material = Array.isArray(mesh.material)
      ? mesh.material.map((material) => createSkyMaterial(material))
      : createSkyMaterial(mesh.material);
  });
}

function SkyBackdrop({
  centerX,
  centerZ,
  radius,
  skyAssetUrl = DEFAULT_SKY_ASSET_URL,
  fallbackColor,
  fallbackTexture,
}: {
  centerX: number;
  centerZ: number;
  radius: number;
  skyAssetUrl?: string;
  fallbackColor?: THREE.ColorRepresentation;
  fallbackTexture?: THREE.Texture | null;
}) {
  const [skyScene, setSkyScene] = useState<THREE.Group | null>(null);

  useEffect(() => {
    let disposed = false;
    let localScene: THREE.Group | null = null;
    setSkyScene(null);

    loadGlbAsset(skyAssetUrl).then((group) => {
      if (disposed || !group) return;
      const clone = group.clone(true);
      prepareSkyAsset(clone);
      localScene = clone;
      setSkyScene(clone);
    });

    return () => {
      disposed = true;
      if (localScene) {
        disposeObjectMaterials(localScene);
      }
    };
  }, [skyAssetUrl]);

  if (skyScene) {
    const scale = radius / SKY_ASSET_BASE_RADIUS;
    return (
      <group position={[centerX, 0, centerZ]} scale={[scale, scale, scale]}>
        <primitive object={skyScene} />
      </group>
    );
  }

  return (
    <mesh position={[centerX, 0, centerZ]}>
      <sphereGeometry args={[radius, 48, 32]} />
      <meshBasicMaterial
        color={fallbackColor}
        map={fallbackTexture ?? undefined}
        side={THREE.BackSide}
        depthWrite={false}
        fog={false}
      />
    </mesh>
  );
}

function WorldBackdrop({
  theme,
  worldBounds,
  showSkyBackdrop = true,
  skyAssetUrl = DEFAULT_SKY_ASSET_URL,
  rangeTheme,
  surfaceBlend = theme,
  stageFloorColor,
}: {
  theme: number;
  worldBounds: PracticeMapDefinition["worldBounds"];
  showSkyBackdrop?: boolean;
  skyAssetUrl?: string;
  rangeTheme?: SkyEnvironmentTheme;
  surfaceBlend?: number;
  stageFloorColor?: string;
}) {
  const skyTexture = useMemo(() => createSkyTexture(), []);
  const nightSkyTexture = useMemo(() => createNightSkyTexture(), []);
  const tundraTexture = useMemo(() => createTundraTexture(), []);
  const iceTexture = useMemo(() => createIceTexture(), []);
  const animeTexture = useMemo(() => createAnimeGroundTexture(), []);
  const spaceTexture = useMemo(() => createSpaceFloorTexture(), []);
  const liveTheme = clamp01(theme);
  const rangeBlend = clamp01(surfaceBlend);
  const textureReveal = clamp01((liveTheme - 0.52) / 0.48);
  const allowTextures = textureReveal > 0.001;
  const walkableCenterX = (worldBounds.minX + worldBounds.maxX) / 2;
  const walkableCenterZ = (worldBounds.minZ + worldBounds.maxZ) / 2;
  const worldSizeX = worldBounds.maxX - worldBounds.minX;
  const worldSizeZ = worldBounds.maxZ - worldBounds.minZ;
  const backdropShelfSize = Math.max(
    Math.max(worldSizeX, worldSizeZ) + BACKDROP_SHELF_PADDING * 2,
    BACKDROP_SHELF_MIN_SIZE,
  );
  const oceanSize = backdropShelfSize + OCEAN_PADDING * 2;

  useEffect(() => {
    return () => {
      skyTexture?.dispose();
      nightSkyTexture?.dispose();
      tundraTexture?.dispose();
      iceTexture?.dispose();
      animeTexture?.dispose();
      spaceTexture?.dispose();
    };
  }, [
    animeTexture,
    iceTexture,
    nightSkyTexture,
    skyTexture,
    spaceTexture,
    tundraTexture,
  ]);

  const textureBank = useMemo<Record<RangeTextureKind, THREE.Texture | null>>(
    () => ({
      tundra: tundraTexture,
      ice: iceTexture,
      anime: animeTexture,
      space: spaceTexture,
    }),
    [animeTexture, iceTexture, spaceTexture, tundraTexture],
  );

  const backdropColor = stageFloorColor
    ? new THREE.Color(stageFloorColor)
    : rangeTheme
    ? blendHexColor(
        rangeTheme.range.menu.backdropColor,
        rangeTheme.range.gameplay.backdropColor,
        rangeBlend,
      )
    : blendColor(TUNDRA_COLOR_VOID, TUNDRA_COLOR_LIVE, liveTheme);
  const oceanColor = stageFloorColor
    ? new THREE.Color(stageFloorColor)
    : rangeTheme
    ? blendHexColor(
        rangeTheme.range.menu.oceanColor,
        rangeTheme.range.gameplay.oceanColor,
        rangeBlend,
      )
    : blendColor(ICE_COLOR_VOID, ICE_COLOR_LIVE, liveTheme);
  const backdropTexture = stageFloorColor
    ? undefined
    : rangeTheme
    ? resolveRangeTexture(rangeTheme.range.backdropTexture, textureBank)
    : allowTextures
    ? tundraTexture ?? undefined
    : undefined;
  const oceanTexture = stageFloorColor
    ? undefined
    : rangeTheme
    ? resolveRangeTexture(rangeTheme.range.oceanTexture, textureBank)
    : allowTextures
    ? iceTexture ?? undefined
    : undefined;
  const backdropRoughness = rangeTheme
    ? blendNumber(
        rangeTheme.range.menu.backdropRoughness,
        rangeTheme.range.gameplay.backdropRoughness,
        rangeBlend,
      )
    : 0.98;
  const backdropMetalness = rangeTheme
    ? blendNumber(
        rangeTheme.range.menu.backdropMetalness,
        rangeTheme.range.gameplay.backdropMetalness,
        rangeBlend,
      )
    : 0.03;
  const oceanRoughness = rangeTheme
    ? blendNumber(
        rangeTheme.range.menu.oceanRoughness,
        rangeTheme.range.gameplay.oceanRoughness,
        rangeBlend,
      )
    : THREE.MathUtils.lerp(0.96, 0.46, liveTheme);
  const oceanMetalness = rangeTheme
    ? blendNumber(
        rangeTheme.range.menu.oceanMetalness,
        rangeTheme.range.gameplay.oceanMetalness,
        rangeBlend,
      )
    : THREE.MathUtils.lerp(0.02, 0.18, liveTheme);
  const skyFallbackTexture = rangeTheme
    ? rangeTheme.range.backdropTexture === "space"
      ? nightSkyTexture
      : skyTexture
    : allowTextures
    ? skyTexture
    : nightSkyTexture;
  const skyFallbackColor = rangeTheme
    ? backdropColor
    : blendColor(VOID_SKY, LIVE_SKY, textureReveal);

  return (
    <group>
      {showSkyBackdrop ? (
        <SkyBackdrop
          centerX={walkableCenterX}
          centerZ={walkableCenterZ}
          radius={WORLD_SKY_RADIUS}
          skyAssetUrl={skyAssetUrl}
          fallbackColor={skyFallbackColor}
          fallbackTexture={skyFallbackTexture ?? undefined}
        />
      ) : null}

      <mesh
        position={[walkableCenterX, -0.12, walkableCenterZ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[backdropShelfSize, backdropShelfSize]} />
        <meshStandardMaterial
          color={backdropColor}
          map={backdropTexture}
          roughness={backdropRoughness}
          metalness={backdropMetalness}
        />
      </mesh>

      <mesh
        position={[walkableCenterX, OCEAN_LEVEL_Y, walkableCenterZ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[oceanSize, oceanSize]} />
        <meshStandardMaterial
          color={oceanColor}
          map={oceanTexture}
          roughness={oceanRoughness}
          metalness={oceanMetalness}
        />
      </mesh>
    </group>
  );
}

export type MapEnvironmentProps = {
  shadows: boolean;
  theme: number;
  floorGridOpacity: number;
  worldBounds?: PracticeMapDefinition["worldBounds"];
  showSkyBackdrop?: boolean;
  skyAssetUrl?: string;
  skyTheme?: SkyEnvironmentTheme;
  surfaceBlend?: number;
  stageFloorColor?: string;
};

export function MapEnvironment({
  shadows,
  theme,
  floorGridOpacity,
  worldBounds = RANGE_PRACTICE_MAP.worldBounds,
  showSkyBackdrop = true,
  skyAssetUrl = DEFAULT_SKY_ASSET_URL,
  skyTheme = DEFAULT_RANGE_THEME,
  surfaceBlend = theme,
  stageFloorColor,
}: MapEnvironmentProps) {
  const tundraTexture = useMemo(() => createTundraTexture(), []);
  const animeTexture = useMemo(() => createAnimeGroundTexture(), []);
  const spaceTexture = useMemo(() => createSpaceFloorTexture(), []);
  const floorGridRef = useRef<THREE.GridHelper>(null);
  const shadowEnabled = shadows && clamp01(surfaceBlend) > 0.6;
  const walkableCenterX = (worldBounds.minX + worldBounds.maxX) / 2;
  const walkableCenterZ = (worldBounds.minZ + worldBounds.maxZ) / 2;
  const walkableSizeX = worldBounds.maxX - worldBounds.minX;
  const walkableSizeZ = worldBounds.maxZ - worldBounds.minZ;
  const rangeBlend = clamp01(surfaceBlend);

  useEffect(() => {
    return () => {
      tundraTexture?.dispose();
      animeTexture?.dispose();
      spaceTexture?.dispose();
    };
  }, [animeTexture, spaceTexture, tundraTexture]);

  useEffect(() => {
    const helper = floorGridRef.current;
    if (!helper) {
      return;
    }

    const materials = Array.isArray(helper.material)
      ? helper.material
      : [helper.material];

    for (const material of materials) {
      const lineMaterial = material as THREE.LineBasicMaterial;
      lineMaterial.transparent = true;
      lineMaterial.opacity = floorGridOpacity;
      lineMaterial.depthWrite = false;
      lineMaterial.needsUpdate = true;
    }
  }, [floorGridOpacity]);

  const floorTextures = useMemo<Record<RangeTextureKind, THREE.Texture | null>>(
    () => ({
      tundra: tundraTexture,
      ice: tundraTexture,
      anime: animeTexture,
      space: spaceTexture,
    }),
    [animeTexture, spaceTexture, tundraTexture],
  );

  const floorMaterial = skyTheme.range;
  const showSpaceFloodlights = floorMaterial.floorTexture === "space";
  const floorTexture = resolveRangeTexture(
    floorMaterial.floorTexture,
    floorTextures,
  );
  const floorColor = stageFloorColor
    ? new THREE.Color(stageFloorColor)
    : blendHexColor(
        floorMaterial.menu.floorColor,
        floorMaterial.gameplay.floorColor,
        rangeBlend,
      );
  const floorRoughness = blendNumber(
    floorMaterial.menu.floorRoughness,
    floorMaterial.gameplay.floorRoughness,
    rangeBlend,
  );
  const floorMetalness = blendNumber(
    floorMaterial.menu.floorMetalness,
    floorMaterial.gameplay.floorMetalness,
    rangeBlend,
  );

  return (
    <group>
      <WorldBackdrop
        theme={theme}
        worldBounds={worldBounds}
        showSkyBackdrop={showSkyBackdrop}
        skyAssetUrl={skyAssetUrl}
        rangeTheme={skyTheme}
        surfaceBlend={surfaceBlend}
        stageFloorColor={stageFloorColor}
      />

      <mesh
        position={[walkableCenterX, 0, walkableCenterZ]}
        rotation={[-Math.PI / 2, 0, 0]}
        receiveShadow={shadowEnabled}
        userData={{ bulletHittable: true }}
      >
        <planeGeometry args={[walkableSizeX, walkableSizeZ]} />
        <meshStandardMaterial
          color={floorColor}
          map={stageFloorColor ? undefined : floorTexture}
          roughness={floorRoughness}
          metalness={floorMetalness}
        />
      </mesh>

      {floorGridOpacity > 0.001
        ? (
          <gridHelper
            ref={floorGridRef}
            args={[
              walkableSizeX,
              FLOOR_GRID_DIVISIONS,
              GRID_MAJOR_COLOR,
              GRID_MINOR_COLOR,
            ]}
            position={[walkableCenterX, 0.05, walkableCenterZ]}
            renderOrder={5}
          />
        )
        : null}

      {showSpaceFloodlights
        ? (
          <RangePracticalLights
            centerX={walkableCenterX}
            centerZ={walkableCenterZ}
            sizeX={walkableSizeX}
            sizeZ={walkableSizeZ}
            blend={rangeBlend}
          />
        )
        : null}
    </group>
  );
}

export function StressBoxes(
  { count, shadows }: { count: StressModeCount; shadows: boolean },
) {
  void count;
  void shadows;
  return null;
}

// ── Procedural TDM environment ──────────────────────────────

// Floor zone colours
const TDM_FLOOR_BLUE  = new THREE.Color("#3b4f6b");
const TDM_FLOOR_RED   = new THREE.Color("#6b3b3b");
const TDM_FLOOR_MID   = new THREE.Color("#4a5568");
const TDM_MIDLINE     = new THREE.Color("#e8d44d");

// Volume colours per zone
const TDM_WALL_BLUE   = new THREE.Color("#4e6180");
const TDM_WALL_RED    = new THREE.Color("#804e4e");
const TDM_WALL_MID    = new THREE.Color("#5a5a6a");
const TDM_COVER_BLUE  = new THREE.Color("#7a9ab8");
const TDM_COVER_RED   = new THREE.Color("#b87a7a");
const TDM_COVER_MID   = new THREE.Color("#a0816c");
const TDM_BOUNDARY    = new THREE.Color("#2d3748");
const TDM_FLOOR_TILE_UNITS = 11;
const TDM_WALL_TILE_UNITS = 7;
const TDM_COVER_TILE_UNITS = 5;

// z split between spawn zones and mid
const TDM_SPAWN_Z = 32;

function tdmVolumeColor(vol: BlockingVolume): THREE.Color {
  if (vol.size[0] >= 80 || vol.size[2] >= 100) return TDM_BOUNDARY;
  const z = vol.center[2];
  if (vol.material === "cover") {
    if (z < -TDM_SPAWN_Z) return TDM_COVER_BLUE;
    if (z >  TDM_SPAWN_Z) return TDM_COVER_RED;
    return TDM_COVER_MID;
  }
  if (z < -TDM_SPAWN_Z) return TDM_WALL_BLUE;
  if (z >  TDM_SPAWN_Z) return TDM_WALL_RED;
  return TDM_WALL_MID;
}

function wrapTextureOffset(value: number) {
  const wrapped = value % 1;
  return wrapped < 0 ? wrapped + 1 : wrapped;
}

function useRepeatedTextureMap(
  source: THREE.Texture | null,
  repeatX: number,
  repeatY: number,
  offsetX = 0,
  offsetY = 0,
) {
  const texture = useMemo(() => {
    if (!source) {
      return undefined;
    }

    const clone = source.clone();
    clone.colorSpace = THREE.SRGBColorSpace;
    clone.wrapS = THREE.RepeatWrapping;
    clone.wrapT = THREE.RepeatWrapping;
    clone.repeat.set(Math.max(repeatX, 1), Math.max(repeatY, 1));
    clone.offset.set(
      wrapTextureOffset(offsetX),
      wrapTextureOffset(offsetY),
    );
    clone.needsUpdate = true;
    return clone;
  }, [offsetX, offsetY, repeatX, repeatY, source]);

  useEffect(() => {
    return () => {
      texture?.dispose();
    };
  }, [texture]);

  return texture;
}

function TdmFloorBand({
  position,
  size,
  color,
  textureSource,
  roughness,
  metalness,
  shadows,
}: {
  position: [number, number, number];
  size: [number, number];
  color: THREE.ColorRepresentation;
  textureSource: THREE.Texture | null;
  roughness: number;
  metalness: number;
  shadows: boolean;
}) {
  const minX = position[0] - size[0] / 2;
  const minZ = position[2] - size[1] / 2;
  const texture = useRepeatedTextureMap(
    textureSource,
    size[0] / TDM_FLOOR_TILE_UNITS,
    size[1] / TDM_FLOOR_TILE_UNITS,
    minX / TDM_FLOOR_TILE_UNITS,
    minZ / TDM_FLOOR_TILE_UNITS,
  );

  return (
    <mesh
      position={position}
      rotation={[-Math.PI / 2, 0, 0]}
      receiveShadow={shadows}
      userData={{ bulletHittable: true }}
    >
      <planeGeometry args={size} />
      <meshStandardMaterial
        color={color}
        map={texture}
        roughness={roughness}
        metalness={metalness}
      />
    </mesh>
  );
}

function TdmBlockingVolume({
  volume,
  color,
  textureSource,
  tileUnits,
  roughness,
  metalness,
  shadows,
}: {
  volume: BlockingVolume;
  color: THREE.ColorRepresentation;
  textureSource: THREE.Texture | null;
  tileUnits: number;
  roughness: number;
  metalness: number;
  shadows: boolean;
}) {
  const minX = volume.center[0] - volume.size[0] / 2;
  const minY = volume.center[1] - volume.size[1] / 2;
  const minZ = volume.center[2] - volume.size[2] / 2;
  const sideTexture = useRepeatedTextureMap(
    textureSource,
    volume.size[2] / tileUnits,
    volume.size[1] / tileUnits,
    minZ / tileUnits,
    minY / tileUnits,
  );
  const topTexture = useRepeatedTextureMap(
    textureSource,
    volume.size[0] / tileUnits,
    volume.size[2] / tileUnits,
    minX / tileUnits,
    minZ / tileUnits,
  );
  const frontTexture = useRepeatedTextureMap(
    textureSource,
    volume.size[0] / tileUnits,
    volume.size[1] / tileUnits,
    minX / tileUnits,
    minY / tileUnits,
  );

  return (
    <mesh
      position={volume.center}
      castShadow={shadows}
      receiveShadow={shadows}
      userData={{ bulletHittable: true }}
    >
      <boxGeometry args={volume.size as [number, number, number]} />
      <meshStandardMaterial
        attach="material-0"
        color={color}
        map={sideTexture}
        roughness={roughness}
        metalness={metalness}
      />
      <meshStandardMaterial
        attach="material-1"
        color={color}
        map={sideTexture}
        roughness={roughness}
        metalness={metalness}
      />
      <meshStandardMaterial
        attach="material-2"
        color={color}
        map={topTexture}
        roughness={roughness}
        metalness={metalness}
      />
      <meshStandardMaterial
        attach="material-3"
        color={color}
        map={topTexture}
        roughness={roughness}
        metalness={metalness}
      />
      <meshStandardMaterial
        attach="material-4"
        color={color}
        map={frontTexture}
        roughness={roughness}
        metalness={metalness}
      />
      <meshStandardMaterial
        attach="material-5"
        color={color}
        map={frontTexture}
        roughness={roughness}
        metalness={metalness}
      />
    </mesh>
  );
}

function TdmProceduralEnvironment({
  practiceMap,
  shadows,
  theme,
  showSkyBackdrop,
  skyAssetUrl,
}: {
  practiceMap: PracticeMapDefinition;
  shadows: boolean;
  theme: number;
  showSkyBackdrop: boolean;
  skyAssetUrl: string;
}) {
  const { worldBounds, blockingVolumes = [] } = practiceMap;
  const mapW  = worldBounds.maxX - worldBounds.minX;
  const mapCx = (worldBounds.minX + worldBounds.maxX) / 2;
  const floorTexture = useMemo(() => createTdmFloorTexture(), []);
  const wallTexture = useMemo(() => createTdmWallTexture(), []);
  const coverTexture = useMemo(() => createTdmCoverTexture(), []);

  // Hard floor zones matching the map geometry
  const blueMinZ = -55, blueMaxZ = -TDM_SPAWN_Z;
  const redMinZ  =  TDM_SPAWN_Z, redMaxZ = 55;
  const midDepth = TDM_SPAWN_Z * 2;

  const shadowR = Math.max(worldBounds.maxX, worldBounds.maxZ) + 6;

  useEffect(() => {
    return () => {
      floorTexture?.dispose();
      wallTexture?.dispose();
      coverTexture?.dispose();
    };
  }, [coverTexture, floorTexture, wallTexture]);

  return (
    <group>
      <WorldBackdrop
        theme={theme}
        worldBounds={worldBounds}
        showSkyBackdrop={showSkyBackdrop}
        skyAssetUrl={skyAssetUrl}
        rangeTheme={DEFAULT_RANGE_THEME}
        surfaceBlend={theme}
      />

      {/* ── Blue base floor ── */}
      <TdmFloorBand
        position={[mapCx, -0.05, (blueMinZ + blueMaxZ) / 2]}
        size={[mapW, blueMaxZ - blueMinZ]}
        color={TDM_FLOOR_BLUE}
        textureSource={floorTexture}
        roughness={0.84}
        metalness={0.04}
        shadows={shadows}
      />

      {/* ── Neutral mid floor ── */}
      <TdmFloorBand
        position={[mapCx, -0.05, 0]}
        size={[mapW, midDepth]}
        color={TDM_FLOOR_MID}
        textureSource={floorTexture}
        roughness={0.84}
        metalness={0.04}
        shadows={shadows}
      />

      {/* ── Red base floor ── */}
      <TdmFloorBand
        position={[mapCx, -0.05, (redMinZ + redMaxZ) / 2]}
        size={[mapW, redMaxZ - redMinZ]}
        color={TDM_FLOOR_RED}
        textureSource={floorTexture}
        roughness={0.84}
        metalness={0.04}
        shadows={shadows}
      />

      {/* ── Midfield warning strips ── */}
      <mesh position={[mapCx, -0.04, -TDM_SPAWN_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[mapW, 0.4]} />
        <meshStandardMaterial color={TDM_MIDLINE} emissive={TDM_MIDLINE} emissiveIntensity={0.3} roughness={0.6} />
      </mesh>
      <mesh position={[mapCx, -0.04, TDM_SPAWN_Z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[mapW, 0.4]} />
        <meshStandardMaterial color={TDM_MIDLINE} emissive={TDM_MIDLINE} emissiveIntensity={0.3} roughness={0.6} />
      </mesh>

      {/* ── Blocking volumes ── */}
      {blockingVolumes.map((vol, i) => {
        const isCover = vol.material === "cover";
        return (
          <TdmBlockingVolume
            key={i}
            volume={vol}
            color={tdmVolumeColor(vol)}
            textureSource={isCover ? coverTexture : wallTexture}
            tileUnits={isCover ? TDM_COVER_TILE_UNITS : TDM_WALL_TILE_UNITS}
            roughness={isCover ? 0.72 : 0.78}
            metalness={isCover ? 0.05 : 0.04}
            shadows={shadows}
          />
        );
      })}


      {/* ── Lighting ── */}
      <ambientLight intensity={0.72} color="#f4f8ff" />
      <hemisphereLight
        color="#dceaff"
        groundColor="#5f6d82"
        intensity={0.58}
      />
      <directionalLight
        position={[28, 46, 18]}
        intensity={1.5}
        color="#fff6e8"
        castShadow={shadows}
        shadow-mapSize-width={2048}
        shadow-mapSize-height={2048}
        shadow-camera-left={-shadowR}
        shadow-camera-right={shadowR}
        shadow-camera-top={shadowR}
        shadow-camera-bottom={-shadowR}
      />
      <directionalLight
        position={[-24, 22, -16]}
        intensity={0.42}
        color="#cfe2ff"
      />
    </group>
  );
}

export function PracticeMapEnvironment({
  practiceMap,
  shadows,
  theme,
  floorGridOpacity,
  showSkyBackdrop = true,
  skyAssetUrl = DEFAULT_SKY_ASSET_URL,
  skyTheme = DEFAULT_RANGE_THEME,
  surfaceBlend = theme,
  stageFloorColor,
}: {
  practiceMap: PracticeMapDefinition;
  shadows: boolean;
  theme: number;
  floorGridOpacity: number;
  showSkyBackdrop?: boolean;
  skyAssetUrl?: string;
  skyTheme?: SkyEnvironmentTheme;
  surfaceBlend?: number;
  stageFloorColor?: string;
}) {
  if (practiceMap.environment.kind === "tdm-procedural") {
    return (
      <TdmProceduralEnvironment
        practiceMap={practiceMap}
        shadows={shadows}
        theme={theme}
        showSkyBackdrop={showSkyBackdrop}
        skyAssetUrl={skyAssetUrl ?? DEFAULT_SKY_ASSET_URL}
      />
    );
  }

  return (
    <MapEnvironment
      shadows={shadows}
      theme={theme}
      floorGridOpacity={floorGridOpacity}
      worldBounds={practiceMap.worldBounds}
      showSkyBackdrop={showSkyBackdrop}
      skyAssetUrl={skyAssetUrl}
      skyTheme={skyTheme}
      surfaceBlend={surfaceBlend}
      stageFloorColor={stageFloorColor}
    />
  );
}
