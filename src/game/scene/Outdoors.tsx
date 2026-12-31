import { useThree } from "@react-three/fiber";
import { type ComponentProps, useEffect, useRef } from "react";
import type * as THREE from "three";
import { PracticeMapEnvironment } from "./MapEnvironment";
import { holdPlay } from "./play-readiness";
import type { PracticeMapDefinition } from "./practice-maps";
import { buildAheadOfPlay } from "./RebuiltScenePreparation";

/**
 * Sand, sea, sky and palms round the maps that lie outdoors, with their blocks.
 * Made when the first of these maps is picked in the menu; play waits until its
 * shaders are built. The range is indoors and needs none of it.
 */
export function Outdoors({ map, ...look }: { map: PracticeMapDefinition } & Omit<ComponentProps<typeof PracticeMapEnvironment>, "practiceMap">) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  const { shadows } = look;
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    let left = false;
    const letGo = holdPlay();
    void buildAheadOfPlay(gl, group, camera, scene, shadows, () => left)
      .catch((error: unknown) => console.warn("[Scene] Getting the map ready failed", error))
      .finally(letGo);
    return () => {
      left = true;
      letGo();
    };
  }, [camera, gl, map, scene, shadows]);
  return <group ref={groupRef}><PracticeMapEnvironment practiceMap={map} {...look} /></group>;
}
