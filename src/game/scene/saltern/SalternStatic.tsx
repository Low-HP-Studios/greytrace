import { useEffect, useMemo, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { createBlockMaterial, createBlockShadowMaterial } from "../block-material";
import { compileInPlayLights } from "../runtime/compile-for-play";
import { sceneryTime } from "../scenery-time";
import { buildSalternJoinery, buildSalternRoundWork, buildSalternWheel, WHEEL_AT } from "./saltern-dressing";
import { createSalternSigns, SALTERN_SIGN_FONT } from "./saltern-signs";

/** Radians per second of the wind pump: slow, or it draws the eye away from the targets. */
const WHEEL_SPEED = 0.35;
/** Pipes, ropes and writing let bullets through; doors, beams and roofs stop them, as one sees. */
const SCENERY = { bulletHittable: false };
const JOINERY = { bulletHittable: true };

/**
 * What stands on Saltern without collision. Made when the map is first picked in
 * the menu, with its shaders and the picture of the writing: nothing of it is
 * left for the first frames of play.
 */
export function SalternStatic({ shadows }: {
  /** Part of every shader: whether the sun casts in play. */
  shadows: boolean;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  const wheelRef = useRef<THREE.Mesh>(null);
  const made = useMemo(() => ({
    joinery: buildSalternJoinery(),
    round: buildSalternRoundWork(),
    wheel: buildSalternWheel(),
    boards: createBlockMaterial(),
    boardShadows: createBlockShadowMaterial(),
    // The same as that of the beach's props, so it is the same shader.
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    signs: createSalternSigns(),
  }), []);
  useEffect(() => () => {
    const { signs, ...rest } = made;
    for (const it of Object.values(rest)) it.dispose();
    signs?.geometry.dispose();
    signs?.texture.dispose();
  }, [made]);

  useEffect(() => {
    if (groupRef.current) void compileInPlayLights(gl, groupRef.current, camera, scene, shadows);
  }, [camera, gl, scene, shadows]);

  useEffect(() => {
    const { signs } = made;
    if (!signs) return;
    const show = () => {
      signs.paint();
      signs.texture.needsUpdate = true;
      gl.initTexture(signs.texture);
    };
    show();
    // The first painting uses a fallback font if the game's own has not loaded yet.
    let cancelled = false;
    void document.fonts.load(SALTERN_SIGN_FONT).then(() => {
      if (!cancelled) show();
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [gl, made]);

  useFrame(() => {
    if (wheelRef.current) wheelRef.current.rotation.x = sceneryTime.value * WHEEL_SPEED;
  });

  return (
    <group ref={groupRef} name="saltern-static">
      <mesh
        geometry={made.joinery}
        material={made.boards}
        customDepthMaterial={made.boardShadows}
        castShadow={shadows}
        receiveShadow={shadows}
        userData={JOINERY}
      />
      <mesh geometry={made.round} material={made.paint} castShadow={shadows} receiveShadow={shadows} userData={SCENERY} />
      <mesh ref={wheelRef} geometry={made.wheel} material={made.paint} position={WHEEL_AT as [number, number, number]} castShadow={shadows} receiveShadow={shadows} userData={SCENERY} />
      {made.signs
        ? (
          <mesh name="saltern-signs" geometry={made.signs.geometry} userData={SCENERY} renderOrder={2}>
            <meshBasicMaterial map={made.signs.texture} transparent depthWrite={false} toneMapped={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-4} />
          </mesh>
        )
        : null}
    </group>
  );
}
