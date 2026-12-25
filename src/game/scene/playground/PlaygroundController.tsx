import { type RefObject, useEffect, useRef } from "react";
import { dispatchRun, isRunCardUp, isRunUp } from "../../challenges/run-store";
import { INTERNAL_CONTENT } from "../../internal";
import { openGunRack } from "../../session";
import type { ExperiencePhase } from "../../types";
import { LAB_BOUNDS } from "../lab/lab-layout";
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
  setPlaygroundActive,
  setPlaygroundArea,
  setPlaygroundSection,
  togglePlaygroundHelp,
} from "./playground-store";
import { stepBotDifficulty, switchPlaygroundSection } from "./sections";

/**
 * Playground glue inside the canvas: the keys (H help, B gun rack, N bot
 * difficulty) and the sections (the spawn's section starts on; walking into an
 * area turns its section on, leaving it turns it off; shots on the activator
 * plates switch it by hand, PlaygroundActivators). Reads the player's feet
 * position each frame; writes the store only on events. The movement lab has
 * its own (scene/lab/LabController.tsx).
 */

function areaAt(x: number, z: number): PlaygroundAreaId {
  if (INTERNAL_CONTENT && rectContains(LAB_BOUNDS, x, z)) return "lab";
  if (rectContains(BOT_ARENA.floor, x, z)) return "bots";
  if (rectContains(DRONE_FIELD.floor, x, z)) return "drones";
  return "range";
}

export function PlaygroundController({
  kept,
  runtimeRef,
  enabled,
  phase,
  spawnSection,
}: {
  kept: KeptPlay;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  phase: ExperiencePhase;
  /** The section the selected map spawns in; on at the start of play. */
  spawnSection: PlaygroundSectionId | null;
}) {
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  /** Sections the player is in (with the exit margin), to act once on entering. */
  const insideRef = useRef(kept.get<Record<PlaygroundSectionId, boolean>>("sections.inside", () => ({ range: false, bots: false, drones: false })));
  /** Mounted in the middle of a run (the canvas was rebuilt): its sections stay as they are until another run starts. */
  const goesOnRef = useRef(kept.playing ? `${phase} ${spawnSection}` : null);

  useEffect(() => {
    setPlaygroundActive(enabled);
    return () => setPlaygroundActive(false);
  }, [enabled]);

  // Each run starts with only the spawn's section on. Again at the start of
  // play: the menu pose may sit outside the spawn's area (which turns it off).
  useEffect(() => {
    if (goesOnRef.current === `${phase} ${spawnSection}`) return;
    goesOnRef.current = null;
    resetPlaygroundSections(spawnSection);
    for (const id of PLAYGROUND_SECTION_IDS) insideRef.current[id] = id === spawnSection;
  }, [phase, spawnSection]);

  useEffect(() => () => {
    if (!kept.playing) resetPlaygroundSections(null);
  }, [kept]);

  useEffect(() => {
    if (!import.meta.env.DEV) return;
    // Dev: scripted runs read the HUD state and switch sections without shooting (perf comparisons).
    const target = window as unknown as { __playground?: unknown };
    target.__playground = { hud: getPlaygroundHud, setSection: setPlaygroundSection };
    return () => {
      delete target.__playground;
    };
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!enabledRef.current || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.code === "KeyH") {
        // From the card of a challenge it leads to free practice.
        if (isRunCardUp()) dispatchRun({ type: "end" });
        else if (!isRunUp()) togglePlaygroundHelp();
        return;
      }
      if (event.code === "KeyB") {
        openGunRack();
        return;
      }
      // A challenge has its own level.
      if (event.code === "KeyN" && !isRunUp()) {
        stepBotDifficulty();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useRangeFrame(() => {
    if (!enabledRef.current) return;
    const position = runtimeRef.current?.getPlayerPosition();
    if (!position) return;
    const { x, z } = position;
    setPlaygroundArea(areaAt(x, z));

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

