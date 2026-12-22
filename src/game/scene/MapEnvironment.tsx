import { useEffect, useMemo } from "react";
import { DaySky } from "./DaySky";
import type { StressModeCount } from "../types";
import type {
  BlockingVolume,
  WalkableRamp,
  WalkableSurface,
} from "../map-layout";
import type { EnvironmentQuality } from "../settings/graphics-presets";
import {
  buildGreyboxGeometry,
  buildTrimGeometry,
} from "./greybox-geometry";
import type { PracticeMapDefinition } from "./practice-maps";
import { RANGE_PRACTICE_MAP } from "./practice-maps";
import { createGreyboxMaterial, createGreyboxShadowMaterial, createSandMaterial } from "./beach/beach-materials";
import { BeachTerrain } from "./beach/BeachTerrain";
import { buildRangeFloorGeometry } from "./beach/terrain-geometry";
import { Sea } from "./beach/Sea";
import { PalmTrees } from "./beach/PalmTrees";
import { BeachProps } from "./beach/BeachProps";

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

export type MapEnvironmentProps = {
  /** The floor and terrain receive sun shadows. */
  shadows: boolean;
  /** Palms and props cast sun shadows (the full-scene shadow profile). */
  propShadows?: boolean;
  quality: EnvironmentQuality;
  worldBounds?: PracticeMapDefinition["worldBounds"];
  showSkyBackdrop?: boolean;
  surfaceBlend?: number;
  /** A plain floor colour (the black menu stage): no sky, sea or beach. */
  stageFloorColor?: string;
};

/**
 * The beach around the range: daylight sky, the endless sea, the sand
 * floor, shelf, dunes and islets, palms and props (scene/beach/). On the
 * menu stage only a plain floor is drawn.
 */
export function MapEnvironment({
  shadows,
  propShadows = false,
  quality,
  worldBounds = RANGE_PRACTICE_MAP.worldBounds,
  showSkyBackdrop = true,
  surfaceBlend = 1,
  stageFloorColor,
}: MapEnvironmentProps) {
  const shadowEnabled = shadows && clamp01(surfaceBlend) > 0.6;
  const walkableCenterX = (worldBounds.minX + worldBounds.maxX) / 2;
  const walkableCenterZ = (worldBounds.minZ + worldBounds.maxZ) / 2;
  const walkableSizeX = worldBounds.maxX - worldBounds.minX;
  const walkableSizeZ = worldBounds.maxZ - worldBounds.minZ;

  const sandMaterial = useMemo(() => createSandMaterial(quality), [quality]);
  useEffect(() => () => sandMaterial.dispose(), [sandMaterial]);
  const floorGeometry = useMemo(
    () => buildRangeFloorGeometry(walkableCenterX, walkableCenterZ, walkableSizeX, walkableSizeZ),
    [walkableCenterX, walkableCenterZ, walkableSizeX, walkableSizeZ],
  );
  useEffect(() => () => floorGeometry.dispose(), [floorGeometry]);

  const beach = !stageFloorColor;

  return (
    <group>
      {beach && showSkyBackdrop ? <DaySky quality={quality} /> : null}
      {beach
        ? (
          <>
            <Sea quality={quality} />
            <BeachTerrain material={sandMaterial} shadows={shadowEnabled} />
            <PalmTrees quality={quality} castShadows={shadowEnabled && propShadows} />
            <BeachProps quality={quality} castShadows={shadowEnabled && propShadows} />
          </>
        )
        : null}

      {beach
        ? (
          <mesh
            geometry={floorGeometry}
            material={sandMaterial}
            receiveShadow={shadowEnabled}
            userData={{ bulletHittable: true }}
          />
        )
        : (
          <mesh geometry={floorGeometry} userData={{ bulletHittable: true }}>
            <meshBasicMaterial color={stageFloorColor} />
          </mesh>
        )}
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
 * ramps as wedges (flat slabs at floor level are the floor itself, and ramps
 * that stay at or below the floor are the beach shelf, drawn by the
 * terrain), merged into one mesh in concrete and wood, plus one mesh for the
 * accent trims on box tops.
 */
export function MapCollisionGeometry({
  blockingVolumes,
  walkableSurfaces,
  castShadows,
  receiveShadows,
  quality,
}: {
  blockingVolumes?: readonly BlockingVolume[];
  walkableSurfaces?: readonly WalkableSurface[];
  castShadows: boolean;
  receiveShadows: boolean;
  quality: EnvironmentQuality;
}) {
  const geometry = useMemo(() => {
    const ramps = (walkableSurfaces ?? []).filter(
      (surface): surface is WalkableRamp =>
        surface.kind === "ramp" && Math.max(surface.startY, surface.endY) > 0,
    );
    return buildGreyboxGeometry(blockingVolumes ?? [], ramps);
  }, [blockingVolumes, walkableSurfaces]);
  const trimGeometry = useMemo(
    () => buildTrimGeometry(blockingVolumes ?? []),
    [blockingVolumes],
  );
  const material = useMemo(() => createGreyboxMaterial(quality), [quality]);
  const shadowMaterial = useMemo(() => createGreyboxShadowMaterial(), []);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => trimGeometry?.dispose(), [trimGeometry]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => shadowMaterial.dispose(), [shadowMaterial]);
  return (
    <group>
      {geometry
        ? (
          <mesh
            geometry={geometry}
            material={material}
            customDepthMaterial={shadowMaterial}
            castShadow={castShadows}
            receiveShadow={receiveShadows}
            userData={{ bulletHittable: true }}
          />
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
  quality,
  showSkyBackdrop = true,
  surfaceBlend = 1,
  stageFloorColor,
}: {
  practiceMap: PracticeMapDefinition;
  /** Blocks and ramps cast sun shadows and the floor receives them. */
  shadows: boolean;
  /** Blocks and ramps also receive, and palms and props cast (off on the cheap shadow profile). */
  structureShadows?: boolean;
  quality: EnvironmentQuality;
  showSkyBackdrop?: boolean;
  surfaceBlend?: number;
  stageFloorColor?: string;
}) {
  return (
    <>
      <MapEnvironment
        shadows={shadows}
        propShadows={structureShadows}
        quality={quality}
        worldBounds={practiceMap.worldBounds}
        showSkyBackdrop={showSkyBackdrop}
        surfaceBlend={surfaceBlend}
        stageFloorColor={stageFloorColor}
      />
      <MapCollisionGeometry
        blockingVolumes={practiceMap.blockingVolumes}
        walkableSurfaces={practiceMap.walkableSurfaces}
        castShadows={shadows && clamp01(surfaceBlend) > 0.6}
        receiveShadows={structureShadows && clamp01(surfaceBlend) > 0.6}
        quality={quality}
      />
    </>
  );
}
