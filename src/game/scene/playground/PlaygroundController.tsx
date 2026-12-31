import { type RefObject, useEffect, useRef } from "react";
import { sharedAudioManager } from "../../Audio";
import { echoAt } from "../../audio/hall-echo";
import { isRunUp } from "../../challenges/run-store";
import type { ExperiencePhase, MapId } from "../../types";
import type { KeptPlay } from "../runtime/kept-play";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import {
  BOT_ARENA,
  DRONE_FIELD,
  PLAYGROUND_SECTION_IDS,
  PLAYGROUND_SECTIONS,
  type PlaygroundAreaId,
  type PlaygroundSectionId,
  rectContains,
  SECTION_EXIT_MARGIN,
  sectionContains,
} from "./layout";
import {
  getPlaygroundHud,
  resetPlaygroundSections,
  setPlaygroundArea,
} from "./playground-store";
import { switchPlaygroundSection } from "./sections";

/**
 * The sections of the range, inside the canvas: the spawn's section starts on;
 * walking into an area turns its section on, leaving it turns it off; shots on
 * the activator plates switch it by hand (PlaygroundActivators). Reads the
 * player's feet position each frame; writes the store only on events. Mounted
 * only while a map of the range is picked. The movement map has its own
 * (scene/lab/LabController.tsx); the keys are in PlayKeys.tsx.
 */

function areaAt(x: number, z: number): PlaygroundAreaId {
  if (rectContains(BOT_ARENA.floor, x, z)) return "bots";
  if (rectContains(DRONE_FIELD.floor, x, z)) return "drones";
  return "range";
}

export function PlaygroundController({
  kept,
  map,
  runtimeRef,
  enabled,
  phase,
  spawnSection,
}: {
  kept: KeptPlay;
  map: MapId;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  phase: ExperiencePhase;
  /** The section the selected map spawns in; on at the start of play. */
  spawnSection: PlaygroundSectionId;
}) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  /** Sections the player is in (with the exit margin), to act once on entering. */
  const insideRef = useRef(kept.get<Record<PlaygroundSectionId, boolean>>("sections.inside", () => ({ range: false, bots: false, drones: false })));
  /** Mounted in the middle of a run (the canvas was rebuilt): its sections stay as they are until another run starts. */
  const goesOnRef = useRef(kept.goesOnWith(map) ? `${phase} ${spawnSection}` : null);

  // Each run starts with only the spawn's section on. Again at the start of
  // play: the menu pose may sit outside the spawn's area (which turns it off).
  useEffect(() => {
    if (goesOnRef.current === `${phase} ${spawnSection}`) return;
    goesOnRef.current = null;
    resetPlaygroundSections(spawnSection);
    // The room of its hall is opened behind the menu, not in the first frame of play.
    sharedAudioManager.setHall(spawnSection);
    for (const id of PLAYGROUND_SECTION_IDS) insideRef.current[id] = id === spawnSection;
  }, [phase, spawnSection]);

  useEffect(() => () => {
    if (!kept.playing) resetPlaygroundSections(null);
  }, [kept]);
  // Only the range has halls: the other maps are outdoors.
  useEffect(() => () => sharedAudioManager.setHall(null), []);

  useRangeFrame(() => {
    if (!enabledRef.current) return;
    const position = runtimeRef.current?.getPlayerPosition();
    if (!position) return;
    const { x, z } = position;
    setPlaygroundArea(areaAt(x, z));
    sharedAudioManager.setHall(echoAt(x));

    // Sections: on when the player walks into the area, so none is ever found
    // empty; off once the player has left it. Not during a challenge: it ends off its line.
    if (isRunUp()) return;
    const sections = getPlaygroundHud().sections;
    for (const id of PLAYGROUND_SECTION_IDS) {
      const section = PLAYGROUND_SECTIONS[id];
      const inside = insideRef.current[id]
        ? sectionContains(section, x, z, SECTION_EXIT_MARGIN)
        : sectionContains(section, x, z);
      if (inside === insideRef.current[id]) continue;
      insideRef.current[id] = inside;
      if (!inside && sections[id]) {
        switchPlaygroundSection(id, false, "left");
      } else if (inside) {
        switchPlaygroundSection(id, true, "entered");
      }
    }
  });

  return null;
}

