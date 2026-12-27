import { type RefObject, useEffect, useRef } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import { gameNow } from "../game-clock";
import { hands } from "../input/hands";
import { useRangeFrame } from "../scene/runtime/range-frame";
import type { GameplayRuntimeHandle } from "../scene/runtime/types";
import { getSession, subscribeSession } from "../session";
import { careerOf, saveCareers } from "./career-store";
import { whyNotCounted } from "./counting";
import { shotLedger } from "./shot-ledger";

/**
 * Feeds the career: every settled shot at somebody, and the time on the range.
 * Saves when the player pauses, leaves for the menu or leaves the page; the end
 * of a challenge saves by itself.
 */

const LOOK_EVERY_MS = 10_000;
const MOVED_METRES = 0.5;
const TURNED_RADIANS = 2 * THREE.MathUtils.DEG2RAD;

let shotsSinceLook = 0;

shotLedger.listen((shot) => {
  shotsSinceLook += 1;
  // At nobody: trying a gun out on a wall says nothing about the aim.
  if (shot.kind && whyNotCounted() === null) careerOf(shot.device).addShot(shot.weaponId, shot.kind, shot);
});

export function CareerCounter({
  runtimeRef,
  enabled,
}: {
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  /** Playing, with the mouse in the game. */
  enabled: boolean;
}) {
  const camera = useThree((state) => state.camera);
  /** Adds the time since the last look: when it is due, or in any case (`last`). */
  const lookRef = useRef<((nowMs: number, last?: boolean) => void) | null>(null);

  useEffect(() => {
    let wasPlaying = isPlaying();
    const save = () => {
      // The seconds since the last look belong in this save: the Career page is only a click away.
      lookRef.current?.(gameNow(), true);
      saveCareers();
    };
    const removeSession = subscribeSession(() => {
      const playing = isPlaying();
      if (wasPlaying && !playing) save();
      wasPlaying = playing;
    });
    const onVisibility = () => {
      if (document.visibilityState === "hidden") save();
    };
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", save);
    return () => {
      removeSession();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", save);
    };
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const place = new THREE.Vector3();
    const view = new THREE.Quaternion();
    let lookedAt = gameNow();
    let left = 0;
    shotsSinceLook = 0;
    const remember = () => {
      const position = runtimeRef.current?.getPlayerPosition();
      if (position) place.copy(position);
      view.copy(camera.quaternion);
    };
    remember();
    const look = (now: number) => {
      const position = runtimeRef.current?.getPlayerPosition();
      // Somebody who went away from the desk is not playing.
      const isBusy = shotsSinceLook > 0 ||
        (position && position.distanceTo(place) > MOVED_METRES) ||
        camera.quaternion.angleTo(view) > TURNED_RADIANS;
      if (isBusy && whyNotCounted() === null) {
        const seconds = (now - lookedAt) / 1000 + left;
        left = seconds % 1;
        careerOf(hands.device).addSeconds(Math.floor(seconds));
      }
      lookedAt = now;
      shotsSinceLook = 0;
      remember();
    };
    lookRef.current = (now, last = false) => {
      if (last || now - lookedAt >= LOOK_EVERY_MS) look(now);
    };
    return () => {
      lookRef.current = null;
      look(gameNow());
    };
  }, [camera, enabled, runtimeRef]);

  useRangeFrame(() => lookRef.current?.(gameNow()));

  return null;
}

function isPlaying() {
  const { phase, overlay } = getSession();
  return phase === "playing" && overlay === "none";
}
