import { useEffect, useMemo, useRef } from "react";
import { DaySky } from "./DaySky";
import * as THREE from "three";
import type { StressModeCount } from "../types";
import type {
  BlockingVolume,
  WalkableRamp,
  WalkableSurface,
} from "../map-layout";
import {
  buildGreyboxGeometry,
  buildTrimGeometry,
  createGreyboxGridTexture,
} from "./greybox-geometry";
import type { PracticeMapDefinition } from "./practice-maps";
import { RANGE_PRACTICE_MAP } from "./practice-maps";
import { OCEAN_LEVEL_Y } from "./scene-constants";
import { createIceTexture, createTundraTexture } from "./Textures";
import {
  DAY_ENVIRONMENT,
  type EnvironmentTheme,
  type RangeTextureKind,
} from "./day-environment";
const GRID_MAJOR_COLOR = new THREE.Color("#8fb3ff");
const GRID_MINOR_COLOR = new THREE.Color("#ffffff");
const FLOOR_GRID_DIVISIONS = 16;
const BACKDROP_SHELF_PADDING = 26;
const BACKDROP_SHELF_MIN_SIZE = 196;
const OCEAN_PADDING = 84;

const DEFAULT_RANGE_THEME = DAY_ENVIRONMENT;

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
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

function WorldBackdrop({
  worldBounds,
  showSkyBackdrop = true,
  rangeTheme,
  surfaceBlend,
  stageFloorColor,
}: {
  worldBounds: PracticeMapDefinition["worldBounds"];
  showSkyBackdrop?: boolean;
  rangeTheme: EnvironmentTheme;
  surfaceBlend: number;
  stageFloorColor?: string;
}) {
  const tundraTexture = useMemo(() => createTundraTexture(), []);
  const iceTexture = useMemo(() => createIceTexture(), []);
  const rangeBlend = clamp01(surfaceBlend);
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
      tundraTexture?.dispose();
      iceTexture?.dispose();
    };
  }, [iceTexture, tundraTexture]);

  const textureBank = useMemo<Record<RangeTextureKind, THREE.Texture | null>>(
    () => ({ tundra: tundraTexture, ice: iceTexture }),
    [iceTexture, tundraTexture],
  );

  const { menu, gameplay } = rangeTheme.range;
  const backdropColor = stageFloorColor
    ? new THREE.Color(stageFloorColor)
    : blendHexColor(menu.backdropColor, gameplay.backdropColor, rangeBlend);
  const oceanColor = stageFloorColor
    ? new THREE.Color(stageFloorColor)
    : blendHexColor(menu.oceanColor, gameplay.oceanColor, rangeBlend);
  const backdropTexture = stageFloorColor
    ? undefined
    : resolveRangeTexture(rangeTheme.range.backdropTexture, textureBank);
  const oceanTexture = stageFloorColor
    ? undefined
    : resolveRangeTexture(rangeTheme.range.oceanTexture, textureBank);

  return (
    <group>
      {showSkyBackdrop ? <DaySky /> : null}

      <mesh
        position={[walkableCenterX, -0.12, walkableCenterZ]}
        rotation={[-Math.PI / 2, 0, 0]}
      >
        <planeGeometry args={[backdropShelfSize, backdropShelfSize]} />
        <meshStandardMaterial
          color={backdropColor}
          map={backdropTexture}
          roughness={blendNumber(menu.backdropRoughness, gameplay.backdropRoughness, rangeBlend)}
          metalness={blendNumber(menu.backdropMetalness, gameplay.backdropMetalness, rangeBlend)}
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
          roughness={blendNumber(menu.oceanRoughness, gameplay.oceanRoughness, rangeBlend)}
          metalness={blendNumber(menu.oceanMetalness, gameplay.oceanMetalness, rangeBlend)}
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
  skyTheme?: EnvironmentTheme;
  surfaceBlend?: number;
  stageFloorColor?: string;
};

export function MapEnvironment({
  shadows,
  theme,
  floorGridOpacity,
  worldBounds = RANGE_PRACTICE_MAP.worldBounds,
  showSkyBackdrop = true,
  skyTheme = DEFAULT_RANGE_THEME,
  surfaceBlend = theme,
  stageFloorColor,
}: MapEnvironmentProps) {
  const tundraTexture = useMemo(() => createTundraTexture(), []);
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
    };
  }, [tundraTexture]);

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
    }),
    [tundraTexture],
  );

  const floorMaterial = skyTheme.range;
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
        worldBounds={worldBounds}
        showSkyBackdrop={showSkyBackdrop}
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

/**
 * Draws a map's collision pieces: blocking volumes as boxes and walkable
 * ramps as wedges (flat slabs at floor level are the floor itself), merged
 * into one greybox mesh, plus one mesh for the accent trims on box tops.
 */
export function MapCollisionGeometry({
  blockingVolumes,
  walkableSurfaces,
  shadows,
}: {
  blockingVolumes?: readonly BlockingVolume[];
  walkableSurfaces?: readonly WalkableSurface[];
  shadows: boolean;
}) {
  const geometry = useMemo(() => {
    const ramps = (walkableSurfaces ?? []).filter(
      (surface): surface is WalkableRamp => surface.kind === "ramp",
    );
    return buildGreyboxGeometry(blockingVolumes ?? [], ramps);
  }, [blockingVolumes, walkableSurfaces]);
  const trimGeometry = useMemo(
    () => buildTrimGeometry(blockingVolumes ?? []),
    [blockingVolumes],
  );
  const gridTexture = useMemo(() => createGreyboxGridTexture(), []);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => trimGeometry?.dispose(), [trimGeometry]);
  useEffect(() => () => gridTexture?.dispose(), [gridTexture]);
  return (
    <group>
      {geometry
        ? (
          <mesh
            geometry={geometry}
            castShadow={shadows}
            receiveShadow={shadows}
            userData={{ bulletHittable: true }}
          >
            <meshStandardMaterial
              vertexColors
              map={gridTexture ?? undefined}
              roughness={0.86}
              metalness={0.02}
            />
          </mesh>
        )
        : null}
      {trimGeometry
        ? (
          <mesh geometry={trimGeometry}>
            <meshBasicMaterial vertexColors toneMapped={false} />
          </mesh>
        )
        : null}
    </group>
  );
}

export function PracticeMapEnvironment({
  practiceMap,
  shadows,
  structureShadows = shadows,
  theme,
  floorGridOpacity,
  showSkyBackdrop = true,
  skyTheme = DEFAULT_RANGE_THEME,
  surfaceBlend = theme,
  stageFloorColor,
}: {
  practiceMap: PracticeMapDefinition;
  /** The floor receives sun shadows. */
  shadows: boolean;
  /** Blocks and ramps cast and receive (off on the cheap shadow profile). */
  structureShadows?: boolean;
  theme: number;
  floorGridOpacity: number;
  showSkyBackdrop?: boolean;
  skyTheme?: EnvironmentTheme;
  surfaceBlend?: number;
  stageFloorColor?: string;
}) {
  return (
    <>
      <MapEnvironment
        shadows={shadows}
        theme={theme}
        floorGridOpacity={floorGridOpacity}
        worldBounds={practiceMap.worldBounds}
        showSkyBackdrop={showSkyBackdrop}
        skyTheme={skyTheme}
        surfaceBlend={surfaceBlend}
        stageFloorColor={stageFloorColor}
      />
      <MapCollisionGeometry
        blockingVolumes={practiceMap.blockingVolumes}
        walkableSurfaces={practiceMap.walkableSurfaces}
        shadows={structureShadows && clamp01(surfaceBlend) > 0.6}
      />
    </>
  );
}
