import { useEffect, useState } from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../src/game/AssetLoader";
import { getCharacterById } from "../src/game/characters";
import { loadCharacterClipSet } from "../src/game/scene/character-clip-set";
import { createWeaponHandAttach } from "../src/game/scene/runtime/weapon-visuals";

const REVIEW_CHARACTER_ID = "m-noedge";
const ARMED_IDLE_CLIP = "rifleIdle";

export type ReviewCharacter = {
  model: THREE.Object3D;
  mixer: THREE.AnimationMixer;
  /**
   * Child of the RightHand bone, at the game's grip point and in the game's
   * weapon-group frame (barrel +X, top +Y). Null if the body has no attach data.
   */
  handMount: THREE.Group | null;
};

export type ReviewCharacterState =
  | { status: "off" | "loading" | "error" }
  | { status: "ready"; character: ReviewCharacter };

/** The Base M body playing the armed idle, with a mount for the gun in its right hand. */
export function useReviewCharacter(enabled: boolean): ReviewCharacterState {
  const [state, setState] = useState<ReviewCharacter | "error" | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    let mixer: THREE.AnimationMixer | null = null;
    const definition = getCharacterById(REVIEW_CHARACTER_ID);

    void (async () => {
      const [source, SkeletonUtils, clips] = await Promise.all([
        loadGlbAsset(definition.modelUrl),
        import("three/examples/jsm/utils/SkeletonUtils.js"),
        definition.animationUrl
          ? loadCharacterClipSet(definition.animationUrl)
          : Promise.resolve(null),
      ]);
      if (disposed) return;
      if (!source) {
        setState("error");
        return;
      }

      const model = SkeletonUtils.clone(source);
      model.updateMatrixWorld(true);
      model.position.y = -new THREE.Box3().setFromObject(model).min.y;
      model.traverse((child) => {
        if ((child as THREE.SkinnedMesh).isSkinnedMesh) child.frustumCulled = false;
      });

      mixer = new THREE.AnimationMixer(model);
      const clip = clips?.get(ARMED_IDLE_CLIP);
      if (clip) mixer.clipAction(clip).play();

      let handMount: THREE.Group | null = null;
      const hand = model.getObjectByName("RightHand");
      if (hand && definition.weaponAttach) {
        // Same attach frame the game uses; the review guns have their origin
        // on the grip, so the mount goes straight onto the frame's grip point.
        handMount = new THREE.Group();
        handMount.position.fromArray(definition.weaponAttach.grip);
        handMount.quaternion.copy(
          createWeaponHandAttach(definition.weaponAttach).quaternion,
        );
        hand.add(handMount);
      }
      setState({ model, mixer, handMount });
    })();

    return () => {
      disposed = true;
      mixer?.stopAllAction();
      setState(null);
    };
  }, [enabled]);

  if (!enabled) return { status: "off" };
  if (state === null) return { status: "loading" };
  if (state === "error") return { status: "error" };
  return { status: "ready", character: state };
}
