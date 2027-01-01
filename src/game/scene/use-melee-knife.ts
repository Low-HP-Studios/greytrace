import { useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../AssetLoader";
import { getMeleeLook, type MeleeLookId } from "../weapons/melee-looks";
import { compileForStage, type Pause, type Stage, uploadTextures, whenIdle } from "./gun-readiness";
import { holdPlay } from "./play-readiness";
import { readAhead } from "./runtime/compile-ahead";
import { drawForPlay } from "./runtime/compile-for-play";
import type { LoadedKnife } from "./runtime/knife-hand";
import { createKnifeSheath } from "./runtime/knife-sheath";
import { createMeleeModel } from "./runtime/melee-model";
import { requestStillStep } from "./runtime/range-frame";
import { SpinTrail } from "./runtime/spin-trail";
import { followRightArm } from "./runtime/view-model";

export type MeleeKnife = {
  /** To be put into the scene, hidden: `KnifeHand` shows it. */
  knife: LoadedKnife | null;
  /** "loading": chosen, and not to be drawn yet. "none": not chosen, or its file did not come: the bare fists. */
  state: "none" | "loading" | "there";
};

/** Whose model it is: thrown away with the choice. The loaded file stays in the cache of `AssetLoader`, without its place on the graphics card. */
function letGo({ model, trail, sheath }: LoadedKnife): void {
  trail.dispose();
  sheath?.dispose();
  model.root.traverse((object) => {
    const { isMesh, geometry, material } = object as THREE.Mesh;
    if (!isMesh) return;
    geometry.dispose();
    for (const one of [material].flat()) {
      for (const value of Object.values(one)) if (value instanceof THREE.Texture) value.dispose();
      one.dispose();
    }
  });
}

/** Its textures, its shaders and one draw that nobody sees, of the knife, its trail and its sheath. */
async function readyKnife(stage: Stage & { shadows: boolean }, { model, trail, sheath }: LoadedKnife, pause: Pause, stopped: () => boolean): Promise<void> {
  const { gl, scene, shadows } = stage;
  await uploadTextures(gl, model.root, pause, stopped);
  for (const root of [model.root, trail.root, ...(sheath ? [sheath.root] : [])]) {
    if (stopped()) return;
    // If this fails the shaders are built at the first draw instead.
    await compileForStage(stage, root).catch(() => undefined);
    if (!stopped()) await drawForPlay(gl, root, scene, shadows, pause, stopped);
  }
  if (!stopped()) await readAhead(gl, pause, stopped);
}

/**
 * The knife he has chosen, ready to be drawn. Nothing is loaded without one. Behind the menu play waits for it, from the
 * commit of the pick on (play-readiness.ts); in play, on a new canvas or after a pasted profile, his hand is empty until
 * it is there. `shadows`: the setting, as for the guns.
 */
export function useMeleeKnife(id: MeleeLookId | undefined, shadows: boolean): MeleeKnife {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const look = getMeleeLook(id);
  const [knife, setKnife] = useState<LoadedKnife | null>(null);
  const [ready, setReady] = useState<{ knife: LoadedKnife | null; gl: THREE.WebGLRenderer; shadows: boolean } | null>(null);
  const [failed, setFailed] = useState<MeleeLookId | null>(null);
  const isThere = look !== null && knife?.look === look && ready?.knife === knife && ready.gl === gl && ready.shadows === shadows;
  const waits = look !== null && !isThere && failed !== look.id;
  const release = useRef(() => {});

  useLayoutEffect(() => {
    if (!waits) return;
    release.current = holdPlay();
    return () => release.current();
  }, [waits]);

  useEffect(() => {
    setFailed(null);
    if (!look) return;
    let left = false;
    let made: LoadedKnife | null = null;
    void (async () => {
      const source = await loadGlbAsset(look.model);
      if (left) return;
      const model = source && createMeleeModel(look, source, true);
      if (!model) {
        console.warn(`[Knife] Could not load ${look.model}`);
        setFailed(look.id);
        return;
      }
      followRightArm(model.root);
      model.root.traverse((object) => {
        const mesh = object as THREE.Mesh;
        if (!mesh.isMesh) return;
        mesh.castShadow = mesh.receiveShadow = true;
        // Held right in front of the camera: never let a stale bound cull it.
        mesh.frustumCulled = false;
      });
      model.root.visible = false;
      made = { look, model, trail: new SpinTrail(), sheath: createKnifeSheath(look, source) };
      setKnife(made);
    })();
    return () => {
      left = true;
      setKnife(null);
      if (made) letGo(made);
    };
  }, [look]);

  useEffect(() => {
    if (!knife) return;
    let left = false;
    void readyKnife({ gl, camera, scene, shadows }, knife, whenIdle, () => left)
      .catch((error: unknown) => console.warn("[Knife] Getting ready failed", error))
      .finally(() => {
        if (left) return;
        setReady({ knife, gl, shadows });
        requestStillStep();
      });
    return () => {
      left = true;
    };
  }, [camera, gl, knife, scene, shadows]);

  const state = isThere ? "there" : waits ? "loading" : "none";
  return useMemo(() => ({ knife: look ? knife : null, state }), [knife, look, state]);
}
