import { useEffect, useMemo, useRef } from "react";
import { DaySky } from "./DaySky";
import * as THREE from "three";
import type { StressModeCount } from "../types";
import type {
  BlockingVolume,
  BlockingVolumeMaterial,
  WalkableRamp,
  WalkableSurface,
} from "../map-layout";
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

const BLOCK_COLORS: Record<BlockingVolumeMaterial, string> = {
  cover: "#9aa3ad",
  wall: "#7d8792",
  railing: "#5f6873",
};
const RAMP_COLOR = "#a7a08f";

/** A wedge for a walkable ramp: flat bottom at y 0, top from startY to endY along its axis. */
function createRampGeometry(ramp: WalkableRamp): THREE.BufferGeometry {
  const { minX, maxX, minZ, maxZ, startY, endY } = ramp;
  const alongZ = ramp.axis === "z";
  // Corner heights: (minX,minZ) (maxX,minZ) (maxX,maxZ) (minX,maxZ)
  const h = alongZ
    ? [startY, startY, endY, endY]
    : [startY, endY, endY, startY];
  const corners: Array<[number, number]> = [
    [minX, minZ],
    [maxX, minZ],
    [maxX, maxZ],
    [minX, maxZ],
  ];
  const top = corners.map(([x, z], i) => new THREE.Vector3(x, h[i], z));
  const bottom = corners.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const positions: number[] = [];
  const quad = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, d: THREE.Vector3) => {
    positions.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    positions.push(a.x, a.y, a.z, c.x, c.y, c.z, d.x, d.y, d.z);
  };
  quad(top[0], top[3], top[2], top[1]); // top (facing up)
  for (let i = 0; i < 4; i++) {
    const j = (i + 1) % 4;
    if (top[i].y < 1e-3 && top[j].y < 1e-3) continue;
    quad(bottom[i], bottom[j], top[j], top[i]); // sides (facing out)
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.computeVertexNormals();
  return geometry;
}

function RampMesh({ ramp, shadows }: { ramp: WalkableRamp; shadows: boolean }) {
  const geometry = useMemo(() => createRampGeometry(ramp), [ramp]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh
      geometry={geometry}
      castShadow={shadows}
      receiveShadow={shadows}
      userData={{ bulletHittable: true }}
    >
      <meshStandardMaterial color={RAMP_COLOR} roughness={0.9} metalness={0} />
    </mesh>
  );
}

/**
 * Draws a map's collision pieces: blocking volumes as boxes and walkable
 * ramps as wedges (flat slabs at floor level are the floor itself).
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
  const ramps = useMemo(
    () => (walkableSurfaces ?? []).filter(
      (surface): surface is WalkableRamp => surface.kind === "ramp",
    ),
    [walkableSurfaces],
  );
  return (
    <group>
      {(blockingVolumes ?? []).map((volume, index) => (
        <mesh
          key={`block-${index}`}
          position={volume.center}
          castShadow={shadows}
          receiveShadow={shadows}
          userData={{ bulletHittable: true }}
        >
          <boxGeometry args={volume.size} />
          <meshStandardMaterial
            color={BLOCK_COLORS[volume.material ?? "cover"]}
            roughness={0.85}
            metalness={0.02}
          />
        </mesh>
      ))}
      {ramps.map((ramp, index) => (
        <RampMesh key={`ramp-${index}`} ramp={ramp} shadows={shadows} />
      ))}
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
