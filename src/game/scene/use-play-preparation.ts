import { useThree } from "@react-three/fiber";
import { type RefObject, useEffect, useLayoutEffect, useRef } from "react";
import type * as THREE from "three";
import type { SuitChoice } from "../suits/catalog";
import { afterPicture } from "../phone/picture-first";
import { getLoadoutFinish, type WeaponLoadout } from "../weapons/catalog";
import { compileForStage, readyGunForPlay, whenIdle } from "./gun-readiness";
import { holdPlay } from "./play-readiness";
import { buildShadowShaders } from "./runtime/compile-for-play";
import { readyCharacter } from "./use-character-readiness";
import type { LoadoutGuns } from "./WeaponModels";

/**
 * Behind the menu: what the player has just picked is made ready for play, and play is held back until it is
 * (play-readiness.ts). Without it the first frame of the range compiles the shader of a finish, which freezes
 * it for half a second. Call it after the effects that load the body and dress it.
 */
export function usePlayPreparation({ inMenu, guns, loadout, model, modelReady, suit, worn, shadows }: {
  inMenu: boolean;
  guns: LoadoutGuns;
  loadout: WeaponLoadout;
  model: THREE.Object3D | null;
  /** `model` is the body picked last. */
  modelReady: boolean;
  suit: SuitChoice;
  /** Resolves once `suit` is on. */
  worn: RefObject<Promise<unknown> | null>;
  /** The setting: whether the sun casts in play. */
  shadows: boolean;
}): void {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const { slotA, slotB } = guns;
  const loaded = guns.ready && modelReady;
  const letGo = useRef(() => {});

  // In the commit of the pick, so a click on Play right after it already waits.
  useLayoutEffect(() => {
    if (!inMenu) return;
    letGo.current = holdPlay();
    return () => letGo.current();
  }, [camera, gl, inMenu, loaded, loadout, model, scene, shadows, slotA, slotB, suit]);

  useEffect(() => {
    if (!inMenu || !loaded) return;
    let left = false;
    const { current: ready } = letGo;
    const stage = { gl, camera, scene, shadows };
    const stopped = () => left;
    void (async () => {
      await afterPicture();
      if (left) return;
      if (shadows) await buildShadowShaders(gl, scene, whenIdle, stopped);
      await Promise.all([slotA, slotB].map(async (gun) => {
        if (!gun) return;
        const { hand, back, finish, id } = gun;
        await finish.wear(getLoadoutFinish(loadout, id), [hand, back], (objects) =>
          compileForStage(stage, objects));
        if (!left) await readyGunForPlay(stage, gun, whenIdle, stopped);
      }));
      await worn.current;
      if (model && !left) await readyCharacter(stage, model, stopped);
    })().catch((error: unknown) => console.warn("[Scene] Getting ready for play failed", error)).finally(ready);
    return () => {
      left = true;
    };
  }, [camera, gl, inMenu, loaded, loadout, model, scene, shadows, slotA, slotB, suit, worn]);
}
