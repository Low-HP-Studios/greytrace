import { type RefObject, useEffect, useLayoutEffect, useRef, useState } from "react";
import { type MovesEvent, MovesRun } from "../../../sim/maps/moves/moves-run";
import { medalFor, type MovementMap } from "../../../sim/maps/moves/movement-map";
import type { MovementSim } from "../../../sim/movement/movement-sim";
import { sharedAudioManager } from "../../Audio";
import { whyNotCounted } from "../../career/counting";
import { gameNow } from "../../game-clock";
import { type Device, hands } from "../../input/hands";
import { type BestRun, getMapRecord, timeOf } from "../../moves/moves-data";
import { movesOf } from "../../moves/moves-store";
import type { ExperiencePhase, MapId } from "../../types";
import type { KeptPlay } from "../runtime/kept-play";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import { type GateNote, movesPlay, type MovesResult, NO_MOVES, setMovesHud } from "./moves-play";
import { splashes } from "./moves-splash";

/** He sees himself come through the finish before the card covers it. */
const CARD_AFTER_MS = 700;

/** What belongs to the run under way beside its rules. */
type Notes = {
  /** Who started it; `mixed`: somebody else has played in it, too. */
  device: Device;
  mixed: boolean;
  /** His best when he set off. */
  best: BestRun | null;
  fallsHere: number;
  note: GateNote | null;
  result: MovesResult | null;
  cardAt: number;
  card: boolean;
};

const newNotes = (): Notes =>
  ({ device: "mouse", mixed: false, best: null, fallsHere: 0, note: null, result: null, cardAt: Infinity, card: false });

/** Joins the rules of a run to the player: they count in the ticks of his movement, and this says and keeps what happened. Mounted only on a movement map. */
export function MovesController({ kept, map, runtimeRef, phase }: {
  kept: KeptPlay;
  map: MovementMap;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  phase: ExperiencePhase;
}) {
  const [run] = useState(() => kept.get(`moves.${map.id}`, () => new MovesRun(map)));
  const [notes] = useState(() => kept.get(`moves.${map.id}.notes`, newNotes));
  /** Mounted in the middle of a run (the canvas was rebuilt): it goes on. */
  const [goesOn] = useState(() => kept.goesOnWith(map.id satisfies MapId));

  /** The movement that plays by these rules just now. */
  const joinedRef = useRef<MovementSim | null>(null);

  useLayoutEffect(() => {
    if (phase !== "playing") return;
    if (!goesOn) {
      run.reset();
      Object.assign(notes, newNotes());
    }
    run.events.length = 0;
    movesPlay.run = run;
    show(map, run, notes);
    return () => {
      movesPlay.run = null;
      movesPlay.timeS = 0;
      splashes.clear();
      if (joinedRef.current) joinedRef.current.rules = null;
      joinedRef.current = null;
      setMovesHud(NO_MOVES);
    };
  }, [goesOn, map, notes, phase, run]);

  useEffect(() => void sharedAudioManager.prepareMovesSounds(), []);

  useEffect(() => {
    if (phase !== "menu") return;
    // Back in the menu the next start is a new one, also when this was mounted in the middle of a run.
    run.reset();
    Object.assign(notes, newNotes());
  }, [notes, phase, run]);

  /** Where he was in the frame before: a fall has put him back already when this hears of it. */
  const lastRef = useRef({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0 });

  useRangeFrame(() => {
    const sim = runtimeRef.current?.getMover()?.sim;
    if (!sim || movesPlay.run !== run) return;
    sim.rules = run;
    joinedRef.current = sim;
    movesPlay.timeS = run.timeAt(sim.nowS);
    const { x, y, z, vx, vy, vz } = sim.state;
    const { current: last } = lastRef;
    for (const { type, fell } of run.events) if (type === "back" && fell) splashes.fell(last, -last.vy, map.waterY);
    Object.assign(last, { x, y, z, vx, vy, vz });
    if (run.phase === "running" && hands.device !== notes.device) notes.mixed = true;
    const cardDue = notes.result !== null && !notes.card && gameNow() >= notes.cardAt;
    if (run.events.length === 0 && !cardDue) return;
    if (cardDue) notes.card = true;
    for (const event of run.events) take(map, run, notes, event);
    run.events.length = 0;
    show(map, run, notes);
  });

  return null;
}

function take(map: MovementMap, run: MovesRun, notes: Notes, { type, gate, timeS, fell }: MovesEvent) {
  switch (type) {
    case "restarted":
      Object.assign(notes, newNotes());
      return;
    case "started": {
      const { device } = hands;
      Object.assign(notes, newNotes(), { device, best: getMapRecord(movesOf(device).get().data, map)?.best ?? null });
      return;
    }
    case "back":
      // Past the finish it only brings him back onto the map.
      if (fell && run.phase === "running") notes.fallsHere += 1;
      if (fell) sharedAudioManager.playMovesCue("fall");
      return;
    case "passed":
    case "finished": {
      const before = notes.best?.splitsS[gate - 1];
      notes.fallsHere = 0;
      notes.note = { gate, deltaS: before === undefined ? null : timeS - before, atMs: gameNow() };
      sharedAudioManager.playMovesCue(type === "passed" ? "gate" : "finish");
      if (type === "finished") finish(map, run, notes, timeS);
    }
  }
}

// eslint-disable-next-line no-restricted-properties -- real time: the day he did it
const today = () => Date.now();

function finish(map: MovementMap, run: MovesRun, notes: Notes, timeS: number) {
  const { device, best, mixed } = notes;
  let notSaved = mixed ? "two devices played in this run" : whyNotCounted();
  const splitsS = [...run.splitsS];
  const { falls } = run;
  if (notSaved === null) {
    const isBest = !best || timeS < timeOf(best);
    const kept = movesOf(device).add({
      map: map.id, splitsS, falls, at: today(), path: isBest && !run.path.isCut ? run.path.encode() : null,
    });
    if (!kept) notSaved = "your browser did not take it";
  }
  notes.result = {
    device, timeS, splitsS, falls, medal: medalFor(map, timeS),
    bestBefore: best && { timeS: timeOf(best), splitsS: best.splitsS }, notSaved,
  };
  notes.cardAt = gameNow() + CARD_AFTER_MS;
}

function show(map: MovementMap, run: MovesRun, { fallsHere, note, result, card }: Notes) {
  setMovesHud({ map: map.id, phase: run.phase, gate: run.gate, falls: run.falls, fallsHere, note, result, card });
}
