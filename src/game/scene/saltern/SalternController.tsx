import { useEffect, useRef } from "react";
import type { ExperiencePhase, MapId } from "../../types";
import { resetPlaygroundSections } from "../playground/playground-store";
import type { KeptPlay } from "../runtime/kept-play";
import type { SalternBots } from "./saltern-bots";

/** Saltern's side of a run: its bots are always on, and everybody starts from his place. Mounted only while the map is picked. */
export function SalternController({ kept, map, bots, phase }: {
  kept: KeptPlay;
  map: MapId;
  bots: SalternBots;
  phase: ExperiencePhase;
}) {
  /** Mounted in the middle of a run (the canvas was rebuilt): it goes on. */
  const goesOnRef = useRef(kept.goesOnWith(map) ? phase : null);
  useEffect(() => {
    if (goesOnRef.current === phase) return;
    goesOnRef.current = null;
    resetPlaygroundSections("bots");
    bots.restart();
  }, [bots, phase]);
  useEffect(() => () => {
    if (!kept.playing) resetPlaygroundSections(null);
  }, [kept]);
  return null;
}
