import { useThree } from "@react-three/fiber";
import { useEffect, useMemo, useState } from "react";
import type { MovementMap } from "../../../sim/maps/moves/movement-map";
import { useDevice } from "../../input/hands";
import { type GhostChoice, getGhostPath } from "../../moves/ghost-choice";
import { useMoves } from "../../moves/moves-store";
import { holdPlay } from "../play-readiness";
import { whenIdle } from "../gun-readiness";
import { readAhead } from "../runtime/compile-ahead";
import { compileInPlayLights } from "../runtime/compile-for-play";
import { useRangeFrame } from "../runtime/range-frame";
import { type GhostFigure, loadGhost } from "./ghost-figure";
import { movesPlay } from "./moves-play";

/** The run one races, as a figure of light. Loaded only when somebody is raced; play waits for it. */
export function MovesGhost({ map, choice, modelUrl, shadows }: {
  map: MovementMap;
  choice: GhostChoice;
  modelUrl: string;
  /** Part of every shader: whether the light casts in play. */
  shadows: boolean;
}) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const { data } = useMoves(useDevice());
  const path = useMemo(() => getGhostPath(choice, map, data), [choice, data, map]);
  const [ghost, setGhost] = useState<GhostFigure | null>(null);
  const wanted = path !== null;

  useEffect(() => {
    if (!wanted) return;
    let left = false;
    let made: GhostFigure | null = null;
    const letGo = holdPlay();
    void loadGhost(modelUrl)
      .then(async (figure) => {
        made = figure;
        if (left || !figure) return figure?.dispose();
        await compileInPlayLights(gl, figure.group, camera, scene, shadows);
        // The first use of a shader costs, too: not in the frame in which he sets off.
        await readAhead(gl, whenIdle, () => left);
        if (!left) setGhost(figure);
      })
      .catch((error: unknown) => console.warn("[Scene] The ghost could not be made", error))
      .finally(letGo);
    return () => {
      left = true;
      letGo();
      setGhost(null);
      made?.dispose();
    };
  }, [camera, gl, modelUrl, scene, shadows, wanted]);

  useRangeFrame((_, dt) => {
    const { run, timeS } = movesPlay;
    ghost?.step(path, timeS, run?.phase === "running", dt, camera);
  });

  return ghost ? <primitive object={ghost.group} /> : null;
}
