import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import type * as THREE from "three";
import type { ControlBindings } from "../../types";
import { FloorMarkings, SignFrames } from "../playground/MapDressing";
import { compileInPlayLights } from "../runtime/compile-for-play";
import { LAB_FRAMES, LAB_MARKINGS } from "./lab-layout";
import { createLabSigns, LAB_SIGN_FONT } from "./lab-signs";
import { LabArches } from "./LabArches";

/**
 * What stands and lies on the movement map without collision: floor paint, the
 * signs with their frames, the arches of the course, and all that is written, in
 * one mesh. It is made when the map is first picked in the menu. Its shaders and
 * the picture of the writing go to the graphics card then, not in the first frame
 * of play or in the one in which the player first turns round.
 */
export function LabStatic({ keybinds, shadows }: {
  keybinds: ControlBindings;
  /** Part of every shader: whether the sun casts in play. */
  shadows: boolean;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  const signs = useMemo(createLabSigns, []);
  useEffect(() => {
    if (groupRef.current) void compileInPlayLights(gl, groupRef.current, camera, scene, shadows);
  }, [camera, gl, scene, shadows]);
  useEffect(() => {
    if (!signs) return;
    const show = () => {
      signs.paint(keybinds);
      signs.texture.needsUpdate = true;
      gl.initTexture(signs.texture);
    };
    show();
    // The first painting uses a fallback font if the game's own has not loaded yet.
    let cancelled = false;
    void document.fonts.load(LAB_SIGN_FONT).then(() => {
      if (!cancelled) show();
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [gl, keybinds, signs]);
  useEffect(() => () => {
    signs?.geometry.dispose();
    signs?.texture.dispose();
  }, [signs]);
  return (
    <group ref={groupRef} name="lab-static">
      <FloorMarkings markings={LAB_MARKINGS} shadows={shadows} />
      <SignFrames frames={LAB_FRAMES} shadows={shadows} />
      <LabArches shadows={shadows} />
      {signs
        ? (
          <mesh name="lab-signs" geometry={signs.geometry} renderOrder={2 /* over the paint */}>
            <meshBasicMaterial map={signs.texture} transparent toneMapped={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-4} />
          </mesh>
        )
        : null}
    </group>
  );
}
