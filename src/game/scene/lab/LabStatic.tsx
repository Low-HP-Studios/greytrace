import { useEffect, useMemo, useRef } from "react";
import { useThree } from "@react-three/fiber";
import type * as THREE from "three";
import { isGameFrozen, onGameFreeze } from "../../game-clock";
import { getPadPictures } from "../../input/action-word";
import { handSettings, onHandSettings } from "../../input/hand-settings";
import { hands } from "../../input/hands";
import { getPadPicture, padShortName, type PicturedAction } from "../../input/pad/pad-names";
import { getSession, subscribeSession } from "../../session";
import { formatKeyCode } from "../../settings-labels";
import type { ControlBindings } from "../../types";
import { FloorMarkings, SignFrames } from "../playground/MapDressing";
import { compileInPlayLights } from "../runtime/compile-for-play";
import { LAB_FRAMES, LAB_MARKINGS, LAB_TOUCH_WORDS, type SignKey } from "./lab-layout";
import { createLabSigns, LAB_SIGN_FONT, type SignWords } from "./lab-signs";
import { LabArches } from "./LabArches";

const SIGN_KEYS: readonly SignKey[] = [
  "moveForward", "moveLeft", "moveRight", "sprint", "crouch", "jump", "peekLeft", "peekRight",
];
const WALK_WAYS: Partial<Record<SignKey, string>> = { moveForward: "", moveLeft: " left", moveRight: " right" };

/** The keys, or while the controller or a finger is in use its buttons. */
function getSignWords(keybinds: ControlBindings): SignWords {
  const by = hands.device;
  return {
    by,
    of: (key) => {
      if (by === "touch") return LAB_TOUCH_WORDS[key] ?? "";
      if (by === "mouse") return formatKeyCode(keybinds[key]);
      const way = WALK_WAYS[key];
      const action = way === undefined ? key as PicturedAction : "move";
      return padShortName(getPadPicture(action, handSettings.pad), getPadPictures()) + (way ?? "");
    },
  };
}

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
    let painted = "";
    const textOf = ({ by, of }: SignWords) => [by, ...SIGN_KEYS.map(of)].join();
    const show = (words = getSignWords(keybinds)) => {
      painted = textOf(words);
      signs.paint(words);
      signs.texture.needsUpdate = true;
      gl.initTexture(signs.texture);
    };
    show();
    // Another device or other buttons. In play it would cost a long frame, so it waits for the next pause.
    const follow = () => {
      if (getSession().phase === "playing" && !isGameFrozen()) return;
      const words = getSignWords(keybinds);
      if (textOf(words) !== painted) show(words);
    };
    const stopFollowing = [hands.onDevice(follow), onHandSettings(follow), onGameFreeze(follow), subscribeSession(follow)];
    // The first painting uses a fallback font if the game's own has not loaded yet.
    let cancelled = false;
    void document.fonts.load(LAB_SIGN_FONT).then(() => {
      if (!cancelled) show();
    }, () => undefined);
    return () => {
      cancelled = true;
      for (const stop of stopFollowing) stop();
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
