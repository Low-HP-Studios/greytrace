import { useEffect, useMemo, useRef } from "react";
import { DaySky } from "./DaySky";
import * as THREE from "three";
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
import { buildGroundShade } from "./ground-shade";
import { SIGN_FACE_RAISE, SIGN_FRAMES } from "./playground/sign-frames";
import type { PracticeMapDefinition } from "./practice-maps";
import { RANGE_PRACTICE_MAP } from "./practice-maps";
import { createSandMaterial } from "./beach/beach-materials";
import { createBlockMaterial, createBlockShadowMaterial } from "./block-material";
import { BeachTerrain } from "./beach/BeachTerrain";
import { buildRangeFloorGeometry } from "./beach/terrain-geometry";
import { Sea } from "./beach/Sea";
import { PalmTrees } from "./beach/PalmTrees";
import { BeachProps } from "./beach/BeachProps";

const GRID_MAJOR_COLOR = new THREE.Color("#8fb3ff");
const GRID_MINOR_COLOR = new THREE.Color("#ffffff");
const FLOOR_GRID_DIVISIONS = 16;
/** The signs that stand on the sand are blocks too: marks on them go over the printed face. */
const BLOCKS_USER_DATA = { bulletHittable: true, bulletMarkLift: SIGN_FACE_RAISE + 0.001 };

function clamp01(value: number) {
  return Math.max(0, Math.min(1, value));
}

/** Ramps that rise above the floor (the others are the beach shelf, drawn by the terrain). */
function raisedRamps(surfaces: readonly WalkableSurface[] | undefined): WalkableRamp[] {
  return (surfaces ?? []).filter(
    (surface): surface is WalkableRamp => surface.kind === "ramp" && Math.max(surface.startY, surface.endY) > 0,
  );
}

const NO_VOLUMES: readonly BlockingVolume[] = [];

export type MapEnvironmentProps = {
  /** The map's blocks, for their shade on the sand. */
  blockingVolumes?: readonly BlockingVolume[];
  walkableSurfaces?: readonly WalkableSurface[];
  /** The floor and terrain receive sun shadows. */
  shadows: boolean;
  /** Palms and props cast sun shadows (the full-scene shadow profile). */
  propShadows?: boolean;
  quality: EnvironmentQuality;
  floorGridOpacity: number;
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
  blockingVolumes = NO_VOLUMES,
  walkableSurfaces,
  shadows,
  propShadows = false,
  quality,
  floorGridOpacity,
  worldBounds = RANGE_PRACTICE_MAP.worldBounds,
  showSkyBackdrop = true,
  surfaceBlend = 1,
  stageFloorColor,
}: MapEnvironmentProps) {
  const floorGridRef = useRef<THREE.GridHelper>(null);
  const shadowEnabled = shadows && clamp01(surfaceBlend) > 0.6;
  const walkableCenterX = (worldBounds.minX + worldBounds.maxX) / 2;
  const walkableCenterZ = (worldBounds.minZ + worldBounds.maxZ) / 2;
  const walkableSizeX = worldBounds.maxX - worldBounds.minX;
  const walkableSizeZ = worldBounds.maxZ - worldBounds.minZ;

  const groundShade = useMemo(
    () => buildGroundShade(blockingVolumes, raisedRamps(walkableSurfaces), SIGN_FRAMES),
    [blockingVolumes, walkableSurfaces],
  );
  useEffect(() => () => groundShade.texture.dispose(), [groundShade]);
  const sandMaterial = useMemo(() => createSandMaterial(quality, groundShade), [groundShade, quality]);
  useEffect(() => () => sandMaterial.dispose(), [sandMaterial]);
  const floorGeometry = useMemo(
    () => buildRangeFloorGeometry(walkableCenterX, walkableCenterZ, walkableSizeX, walkableSizeZ),
    [walkableCenterX, walkableCenterZ, walkableSizeX, walkableSizeZ],
  );
  useEffect(() => () => floorGeometry.dispose(), [floorGeometry]);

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
            userData={{ bulletHittable: true, bulletSurface: "sand" }}
          />
        )
        : (
          <mesh geometry={floorGeometry} userData={{ bulletHittable: true }}>
            <meshBasicMaterial color={stageFloorColor} />
          </mesh>
        )}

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
 * ramps as wedges (flat slabs at floor level are the floor itself, and ramps
 * that stay at or below the floor are the beach shelf, drawn by the
 * terrain), merged into one mesh of concrete and painted panels, plus one mesh
 * for the accent trims on box tops.
 */
export function MapCollisionGeometry({
  blockingVolumes,
  walkableSurfaces,
  castShadows,
  receiveShadows,
}: {
  blockingVolumes?: readonly BlockingVolume[];
  walkableSurfaces?: readonly WalkableSurface[];
  castShadows: boolean;
  receiveShadows: boolean;
}) {
  const geometry = useMemo(() => {
    return buildGreyboxGeometry(blockingVolumes ?? [], raisedRamps(walkableSurfaces));
  }, [blockingVolumes, walkableSurfaces]);
  const trimGeometry = useMemo(
    () => buildTrimGeometry(blockingVolumes ?? []),
    [blockingVolumes],
  );
  const material = useMemo(() => createBlockMaterial(), []);
  const shadowMaterial = useMemo(() => createBlockShadowMaterial(), []);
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
            userData={BLOCKS_USER_DATA}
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
  floorGridOpacity,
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
  floorGridOpacity: number;
  showSkyBackdrop?: boolean;
  surfaceBlend?: number;
  stageFloorColor?: string;
}) {
  return (
    <>
      <MapEnvironment
        blockingVolumes={practiceMap.blockingVolumes}
        walkableSurfaces={practiceMap.walkableSurfaces}
        shadows={shadows}
        propShadows={structureShadows}
        quality={quality}
        floorGridOpacity={floorGridOpacity}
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
      />
    </>
  );
}
