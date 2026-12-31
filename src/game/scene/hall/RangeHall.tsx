import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { isRunOn } from "../../challenges/run-store";
import { isPhone } from "../../phone/phone-profile";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { registerProbeSource } from "../runtime/behaviour-probe";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import { HallLevels } from "./hall-level";
import { buildHalls } from "./hall-pieces";
import { createHallMaterial, HALL_UNIFORMS } from "./hall-shader";
import { createHallWriting, HALL_FONT } from "./hall-writing";
import { WallNote } from "./WallNote";

const DRAWN = { bulletHittable: false };
const SOLID = { bulletHittable: true };
/** Outlives a rebuilt canvas: the same hall stays lit. */
const levels = new HallLevels();

/** The picture gets smaller and larger in play (dynamic resolution). */
const readPicture = (gl: THREE.WebGLRenderer) => {
  gl.getDrawingBufferSize(HALL_UNIFORMS.uPicture.value);
};

/**
 * The three halls of the range (halls.ts): one mesh with one shader, and beside
 * it the plain blocks bullets meet, which are never drawn. All of it is made
 * behind the loading screen.
 */
export function RangeHall({ quality, shadows, startX, playing, runtimeRef }: {
  quality: EnvironmentQuality;
  shadows: boolean;
  /** Where the picked mode starts: that hall is lit when play begins. */
  startX: number;
  playing: boolean;
  runtimeRef?: RefObject<GameplayRuntimeHandle | null>;
}) {
  const gl = useThree((state) => state.gl);
  const made = useMemo(() => {
    const halls = buildHalls(isPhone ? 0.6 : 1);
    const writing = createHallWriting(isPhone);
    return { ...halls, writing, material: createHallMaterial(halls.light, writing.texture), plain: new THREE.MeshBasicMaterial() };
  }, []);
  useEffect(() => () => {
    made.geometry.dispose();
    made.hits.dispose();
    made.light.dispose();
    made.writing.texture.dispose();
    made.material.dispose();
    made.plain.dispose();
  }, [made]);

  useEffect(() => {
    const { light, writing } = made;
    gl.initTexture(light);
    gl.initTexture(writing.texture);
    // The first painting uses a fallback font if the game's own has not loaded yet.
    let left = false;
    void document.fonts.load(HALL_FONT).then(() => {
      if (left) return;
      writing.redraw();
      gl.initTexture(writing.texture);
    }, () => undefined);
    return () => {
      left = true;
    };
  }, [gl, made]);

  useLayoutEffect(() => {
    HALL_UNIFORMS.uFine.value = isPhone || quality === "low" ? 0 : 1;
  }, [quality]);

  useLayoutEffect(() => {
    if (playing) return;
    levels.place(startX);
    HALL_UNIFORMS.uLevel.value.fromArray(levels.level);
  }, [playing, startX]);

  // Dev (?behaviour): which hall is lit.
  useEffect(() => registerProbeSource("effects", "halls", () => [...levels.level]), []);

  const playingRef = useRef(playing);
  playingRef.current = playing;
  useRangeFrame((_, delta) => {
    if (!playingRef.current) return;
    const player = runtimeRef?.current?.getPlayerPosition();
    if (!player) return;
    levels.step(player.x, isRunOn(), delta);
    HALL_UNIFORMS.uLevel.value.fromArray(levels.level);
  });

  return (
    <group name="range-hall">
      <mesh geometry={made.geometry} material={made.material} receiveShadow={shadows} userData={DRAWN} onBeforeRender={readPicture} />
      <mesh geometry={made.hits} material={made.plain} visible={false} userData={SOLID} />
      <WallNote />
    </group>
  );
}
