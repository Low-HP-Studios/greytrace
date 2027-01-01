import { useEffect, useState } from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../src/game/AssetLoader";
import { getCharacterById } from "../src/game/characters";
import { HumanBody } from "../src/game/anim/human-body";
import { HumanMotion } from "../src/game/anim/human-motion";
import { createWeaponHandAttach } from "../src/game/scene/runtime/weapon-visuals";

const REVIEW_CHARACTER_ID = "m-noedge";

export type ReviewCharacter = {
  model: THREE.Object3D;
  /**
   * Child of the RightHand bone, at the game's grip point and in the game's
   * weapon-group frame (barrel +X, top +Y). Null if the body has no attach data.
   */
  handMount: THREE.Group | null;
};

export type ReviewCharacterState =
  | { status: "off" | "loading" | "error" }
  | { status: "ready"; character: ReviewCharacter };

/** The Base M body, standing with a rifle up, with a mount for the gun in its right hand. */
export function useReviewCharacter(enabled: boolean): ReviewCharacterState {
  const [state, setState] = useState<ReviewCharacter | "error" | null>(null);

  useEffect(() => {
    if (!enabled) return;
    let disposed = false;
    const definition = getCharacterById(REVIEW_CHARACTER_ID);

    void (async () => {
      const [source, SkeletonUtils] = await Promise.all([
        loadGlbAsset(definition.modelUrl),
        import("three/examples/jsm/utils/SkeletonUtils.js"),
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

      // It looks the way the model faces.
      new HumanMotion(new HumanBody(model, definition.weaponAttach ? createWeaponHandAttach(definition.weaponAttach) : null)).update({
        velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
        sprint: 0, aim: 0, aimPitch: 0, aimYaw: Math.PI, firstPerson: 0, pistol: 0, empty: 0,
      }, 0);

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
      setState({ model, handMount });
    })();

    return () => {
      disposed = true;
      setState(null);
    };
  }, [enabled]);

  if (!enabled) return { status: "off" };
  if (state === null) return { status: "loading" };
  if (state === "error") return { status: "error" };
  return { status: "ready", character: state };
}
