import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { bedOf, type MovementMap } from "../../../sim/maps/moves/movement-map";
import { MapCollisionGeometry } from "../MapEnvironment";
import { holdPlay } from "../play-readiness";
import type { PracticeMapDefinition } from "../practice-maps";
import { buildAheadOfPlay } from "../runtime/build-ahead";

const PIPE_COLOR = "#1f343c";
const ROOF_COLOR = "#14181a";
const WATER_COLOR = "#07161a";
/** How round a pipe is. */
const PIPE_SIDES = 24;

/** The hall of a movement map: its blocks, the pipes, the roof and the water. Made when the map is picked, freed when it is left; play waits for its shaders. */
export function MovesStatic({ map, practiceMap, shadows, blockShadows }: {
  map: MovementMap;
  practiceMap: PracticeMapDefinition;
  /** Part of every shader: whether the light casts in play. */
  shadows: boolean;
  blockShadows: boolean;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  const made = useMemo(() => ({
    paint: new THREE.MeshStandardMaterial({ color: PIPE_COLOR, roughness: 0.8 }),
    roof: new THREE.MeshStandardMaterial({ color: ROOF_COLOR, roughness: 0.95 }),
    water: new THREE.MeshStandardMaterial({ color: WATER_COLOR, roughness: 1 }),
    plane: new THREE.PlaneGeometry(1, 1),
    pipe: new THREE.CylinderGeometry(1, 1, 1, PIPE_SIDES, 1, true),
  }), []);
  useEffect(() => () => {
    for (const it of Object.values(made)) it.dispose();
  }, [made]);

  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    let left = false;
    const letGo = holdPlay();
    void buildAheadOfPlay(gl, group, camera, scene, shadows, () => left)
      .catch((error: unknown) => console.warn("[Scene] Getting the movement map ready failed", error))
      .finally(letGo);
    return () => {
      left = true;
      letGo();
    };
  }, [camera, gl, map, scene, shadows]);

  const { minX, maxX, minZ, maxZ, roofY } = map.hall;
  const middle: [number, number] = [(minX + maxX) / 2, (minZ + maxZ) / 2];
  const size: [number, number, number] = [maxX - minX + 1, maxZ - minZ + 1, 1];
  const high = roofY - bedOf(map);
  return (
    <group ref={groupRef} name="moves-static">
      <MapCollisionGeometry
        blockingVolumes={practiceMap.blockingVolumes}
        walkableSurfaces={practiceMap.walkableSurfaces}
        castShadows={blockShadows}
        receiveShadows={blockShadows}
      />
      {map.pipes.map(({ x, z, radius }) => (
        <mesh
          key={`${x} ${z}`}
          geometry={made.pipe}
          material={made.paint}
          position={[x, bedOf(map) + high / 2, z]}
          scale={[radius, high, radius]}
          castShadow={blockShadows}
          receiveShadow={blockShadows}
        />
      ))}
      <mesh geometry={made.plane} material={made.roof} position={[middle[0], roofY, middle[1]]} rotation-x={Math.PI / 2} scale={size} />
      <mesh geometry={made.plane} material={made.water} position={[middle[0], map.waterY, middle[1]]} rotation-x={-Math.PI / 2} scale={size} />
    </group>
  );
}
