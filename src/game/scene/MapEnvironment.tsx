import { useEffect, useLayoutEffect, useMemo } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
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
  type GreyboxPropBox,
} from "./greybox-geometry";
import { buildGroundShade } from "./ground-shade";
import { SIGN_FACE_RAISE } from "./playground/sign-frames";
import type { PracticeMapDefinition } from "./practice-maps";
import { createSandMaterial } from "./beach/beach-materials";
import { type Land, RANGE_LAND } from "./beach/land";
import { createBlockMaterial, createBlockShadowMaterial } from "./block-material";
import { BeachTerrain } from "./beach/BeachTerrain";
import { buildFloorGeometry } from "./beach/terrain-geometry";
import { Sea } from "./beach/Sea";
import { PalmTrees } from "./beach/PalmTrees";
import { BeachProps } from "./beach/BeachProps";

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
const NO_FRAMES: readonly GreyboxPropBox[] = [];

export type MapEnvironmentProps = {
  /** The map's blocks, for their shade on the sand. */
  blockingVolumes?: readonly BlockingVolume[];
  walkableSurfaces?: readonly WalkableSurface[];
  /** Sign frames and the like, also for their shade. */
  frames?: readonly GreyboxPropBox[];
  /** The floor and terrain receive sun shadows. */
  shadows: boolean;
  /** Palms and props cast sun shadows (the full-scene shadow profile). */
  propShadows?: boolean;
  quality: EnvironmentQuality;
  land?: Land;
  showSkyBackdrop?: boolean;
  surfaceBlend?: number;
  /** A plain floor colour (the black menu stage): no sky, sea or beach. */
  stageFloorColor?: string;
};

/**
 * The land of a map and the beach around it: daylight sky, the endless sea, the
 * sand floor, shelf, dunes and islets, palms and props (scene/beach/). Materials
 * stay from one map to the next, only shapes and numbers change: a new material
 * would build its shader again. On the menu stage only a plain floor is drawn.
 */
export function MapEnvironment({
  blockingVolumes = NO_VOLUMES,
  walkableSurfaces,
  frames = NO_FRAMES,
  shadows,
  propShadows = false,
  quality,
  land = RANGE_LAND,
  showSkyBackdrop = true,
  surfaceBlend = 1,
  stageFloorColor,
}: MapEnvironmentProps) {
  const shadowEnabled = shadows && clamp01(surfaceBlend) > 0.6;

  const groundShade = useMemo(
    () => buildGroundShade(blockingVolumes, raisedRamps(walkableSurfaces), frames, land.shade),
    [blockingVolumes, frames, land, walkableSurfaces],
  );
  const gl = useThree((state) => state.gl);
  useEffect(() => {
    // To the graphics card while the map is built, not in the first frame of play.
    gl.initTexture(groundShade.texture);
    return () => groundShade.texture.dispose();
  }, [gl, groundShade]);
  const sand = useMemo(() => createSandMaterial(quality), [quality]);
  const sandMaterial = sand.material;
  useEffect(() => () => sandMaterial.dispose(), [sandMaterial]);
  useLayoutEffect(() => sand.setShade(groundShade), [groundShade, sand]);
  useLayoutEffect(() => sand.setLand(land), [land, sand]);
  const floorGeometry = useMemo(() => buildFloorGeometry(land), [land]);
  useEffect(() => () => floorGeometry.dispose(), [floorGeometry]);

  const beach = !stageFloorColor;

  return (
    <group>
      {beach && showSkyBackdrop ? <DaySky quality={quality} /> : null}
      {beach
        ? (
          <>
            <Sea quality={quality} land={land} />
            <BeachTerrain land={land} material={sandMaterial} shadows={shadowEnabled} />
            <PalmTrees land={land} quality={quality} castShadows={shadowEnabled && propShadows} />
            <BeachProps land={land} quality={quality} castShadows={shadowEnabled && propShadows} />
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
  // Kept while a map without trims is up, or its shader is built again.
  const trimMaterial = useMemo(() => new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), []);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => trimGeometry?.dispose(), [trimGeometry]);
  useEffect(() => () => material.dispose(), [material]);
  useEffect(() => () => shadowMaterial.dispose(), [shadowMaterial]);
  useEffect(() => () => trimMaterial.dispose(), [trimMaterial]);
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
      {trimGeometry ? <mesh geometry={trimGeometry} material={trimMaterial} /> : null}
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
        blockingVolumes={practiceMap.blockingVolumes}
        walkableSurfaces={practiceMap.walkableSurfaces}
        frames={practiceMap.frames}
        shadows={shadows}
        propShadows={structureShadows}
        quality={quality}
        land={practiceMap.land}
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
