import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { MovesRun } from "../../../sim/maps/moves/moves-run";
import { medalFor, type MovementMap } from "../../../sim/maps/moves/movement-map";
import type { MovementSim } from "../../../sim/movement/movement-sim";
import { sharedAudioManager } from "../../Audio";
import type { ExperiencePhase, MapId } from "../../types";
import { formatLabTime } from "../lab/lab-store";
import { showPlaygroundToast } from "../playground/playground-store";
import type { KeptPlay } from "../runtime/kept-play";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import { movesPlay, NO_MOVES, setMovesHud } from "./moves-play";
import { splashes } from "./moves-splash";

/** Joins the rules of a run to the player: they count in the ticks of his movement, and this says what happened. Mounted only on a movement map. */
export function MovesController({ kept, map, runtimeRef, phase }: {
  kept: KeptPlay;
  map: MovementMap;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  phase: ExperiencePhase;
}) {
  const [run] = useState(() => kept.get(`moves.${map.id}`, () => new MovesRun(map)));
  /** Mounted in the middle of a run (the canvas was rebuilt): it goes on. */
  const [goesOn] = useState(() => kept.goesOnWith(map.id satisfies MapId));

  /** The movement that plays by these rules just now. */
  const joinedRef = useRef<MovementSim | null>(null);

  useLayoutEffect(() => {
    if (phase !== "playing") return;
    if (!goesOn) run.reset();
    run.events.length = 0;
    movesPlay.run = run;
    setMovesHud({ ...NO_MOVES, map: map.id, phase: run.phase, gate: run.gate, falls: run.falls, splitsS: [...run.splitsS] });
    return () => {
      movesPlay.run = null;
      movesPlay.timeS = 0;
      splashes.clear();
      if (joinedRef.current) joinedRef.current.rules = null;
      joinedRef.current = null;
      setMovesHud(NO_MOVES);
    };
  }, [goesOn, map, phase, run]);

  useEffect(() => {
    // Back in the menu the next start is a new one.
    if (phase === "menu") run.reset();
  }, [phase, run]);

  /** Where he was in the frame before: a fall has put him back already when this hears of it. */
  const lastRef = useRef({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });

  useRangeFrame(() => {
    const sim = runtimeRef.current?.getMover()?.sim;
    if (!sim || movesPlay.run !== run) return;
    sim.rules = run;
    joinedRef.current = sim;
    movesPlay.timeS = run.timeAt(sim.nowS);
    const { x, y, z, vx, vy, vz } = sim.state;
    const was = { ...lastRef.current };
    Object.assign(lastRef.current, { x, y, z, vx, vy, vz });
    if (run.events.length === 0) return;
    for (const { type, timeS, fell } of run.events) {
      if (type === "back" && fell) splashes.fell(was, -was.vy, map.waterY);
      if (type === "passed") sharedAudioManager.playPlaygroundCue("checkpoint");
      if (type !== "finished") continue;
      const medal = medalFor(map, timeS);
      showPlaygroundToast(`Finish  ${formatLabTime(timeS * 1000)}${medal ? `  ${medal[0].toUpperCase()}${medal.slice(1)}` : ""}`, 4000);
      sharedAudioManager.playPlaygroundCue("finish");
    }
    run.events.length = 0;
    const timeS = run.phase === "finished" ? run.splitsS[run.splitsS.length - 1] : null;
    setMovesHud({
      map: map.id, phase: run.phase, gate: run.gate, falls: run.falls, splitsS: [...run.splitsS],
      timeS, medal: timeS === null ? null : medalFor(map, timeS),
    });
  });

  return null;
}
