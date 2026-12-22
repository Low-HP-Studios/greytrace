import { type RefObject, useEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { sharedAudioManager } from "../../Audio";
import { gameNow } from "../../game-clock";
import { INTERNAL_CONTENT } from "../../internal";
import type { ExperiencePhase } from "../../types";
import type { GameplayRuntimeHandle } from "../runtime/types";
import {
  BOT_ARENA,
  type CourseGate,
  DRONE_FIELD,
  MOVEMENT_COURSE,
  PLAYGROUND_SECTION_IDS,
  PLAYGROUND_SECTIONS,
  type PlaygroundAreaId,
  type PlaygroundSectionId,
  rectContains,
  SECTION_EXIT_MARGIN,
  sectionContains,
  VISIBLE_PLAYGROUND_AREAS,
} from "./layout";
import {
  formatCourseTime,
  getPlaygroundHud,
  recordCourseTime,
  resetPlaygroundSections,
  setCourseHud,
  setGunPickerOpen,
  setPlaygroundActive,
  setPlaygroundArea,
  setPlaygroundSection,
  showPlaygroundToast,
  togglePlaygroundHelp,
} from "./playground-store";
import { startPlaygroundArea, stepBotDifficulty, switchPlaygroundSection } from "./sections";

/**
 * Playground glue inside the canvas: the hotkeys (H list, 3-5 teleport, N bot
 * difficulty, B gun picker; with internal content 6 and G for the course),
 * the sections (the spawn's section starts on; teleporting to an area turns
 * its section on, and so does walking back onto the range; leaving a section's
 * area turns it off; shots on the activator plates switch it by hand,
 * PlaygroundActivators) and the movement-course run (internal only: start, ordered checkpoints,
 * fall respawns, finish and best time). Reads the player's feet position
 * each frame; writes the store only on events.
 */

const COURSE = MOVEMENT_COURSE;
const _teleportTarget = new THREE.Vector3();

type CourseRun = {
  status: "idle" | "ready" | "running" | "finished";
  startMs: number;
  /** Checkpoints passed (the next one to reach is checkpoints[checkpoint]). */
  checkpoint: number;
  /** Debounce for the finish/missed-checkpoint message. */
  finishWarnUntil: number;
};

function inGate(gate: CourseGate, x: number, y: number, z: number) {
  return y >= gate.minY && rectContains(gate, x, z);
}

function areaAt(x: number, z: number): PlaygroundAreaId {
  if (INTERNAL_CONTENT && rectContains(COURSE.bounds, x, z)) return "course";
  if (rectContains(BOT_ARENA.floor, x, z)) return "bots";
  if (rectContains(DRONE_FIELD.floor, x, z)) return "drones";
  return "range";
}

export function PlaygroundController({
  runtimeRef,
  enabled,
  phase,
  spawnSection,
}: {
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  phase: ExperiencePhase;
  /** The section the selected map spawns in; on at the start of play. */
  spawnSection: PlaygroundSectionId | null;
}) {
  const runRef = useRef<CourseRun>({ status: "idle", startMs: 0, checkpoint: 0, finishWarnUntil: 0 });
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;
  /** Sections the player is in (with the exit margin), for the enter hint. */
  const insideRef = useRef<Record<PlaygroundSectionId, boolean>>({ range: false, bots: false, drones: false });

  useEffect(() => {
    setPlaygroundActive(enabled);
    return () => setPlaygroundActive(false);
  }, [enabled]);

  // Each run starts with only the spawn's section on (also behind the menu,
  // so the entry transition shows it).
  useEffect(() => {
    // "playing" too: the lighter menu goes straight from the menu to play, and
    // the menu pose may sit outside the spawn's area (which turns it off).
    if (phase !== "entering" && phase !== "menu" && phase !== "playing") return;
    resetPlaygroundSections(spawnSection);
    insideRef.current = { range: false, bots: false, drones: false };
    if (spawnSection) insideRef.current[spawnSection] = true;
  }, [phase, spawnSection]);

  useEffect(() => () => {
    resetPlaygroundSections(null);
    setGunPickerOpen(false);
  }, []);

  useEffect(() => {
    setCourseHud({ checkpointCount: COURSE.checkpoints.length });
    if (!import.meta.env.DEV) return;
    // Dev: scripted runs read the HUD state (course status, checkpoint, times)
    // and switch sections without shooting (perf comparisons).
    const target = window as unknown as { __playground?: unknown };
    target.__playground = { hud: getPlaygroundHud, setSection: setPlaygroundSection };
    return () => {
      delete target.__playground;
    };
  }, []);

  useEffect(() => {
    const teleport = (position: readonly number[], yaw: number, pitch?: number) => {
      _teleportTarget.set(position[0], position[1], position[2]);
      runtimeRef.current?.teleportPlayer(_teleportTarget, yaw, pitch);
    };
    // The frame loop then sees no change of area: it neither reports the old
    // section as left nor the new one as entered.
    const startArea = (id: PlaygroundAreaId) => {
      startPlaygroundArea(id);
      for (const sectionId of PLAYGROUND_SECTION_IDS) insideRef.current[sectionId] = sectionId === id;
    };
    const setRun = (status: CourseRun["status"]) => {
      const run = runRef.current;
      run.status = status;
      if (status !== "running") run.checkpoint = 0;
      setCourseHud({ status, checkpoint: run.checkpoint, newBest: false });
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!enabledRef.current || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return;
      if (event.code === "KeyH") {
        togglePlaygroundHelp();
        return;
      }
      if (event.code === "KeyB") {
        // GameRoot pauses gameplay and releases the pointer while it is open.
        setGunPickerOpen(true);
        return;
      }
      if (event.code === "KeyN") {
        stepBotDifficulty();
        return;
      }
      if (event.code === "KeyG" && INTERNAL_CONTENT) {
        teleport(COURSE.start.respawn, COURSE.start.yaw, -0.05);
        startArea("course");
        setRun("ready");
        showPlaygroundToast("Course reset");
        return;
      }
      const area = VISIBLE_PLAYGROUND_AREAS.find((entry) => entry.hotkey === event.code);
      if (area) {
        teleport(area.spawn.position, area.spawn.yaw, area.spawn.pitch);
        if (runRef.current.status === "running") setRun("idle");
        startArea(area.id);
        showPlaygroundToast(area.name);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [runtimeRef]);

  useFrame(() => {
    if (!enabledRef.current) return;
    const position = runtimeRef.current?.getPlayerPosition();
    if (!position) return;
    const { x, y, z } = position;
    setPlaygroundArea(areaAt(x, z));

    // Sections: off once the player leaves the area. Walking onto the range
    // turns it on, so it is never found empty; the other areas give a hint.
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
      } else if (inside && id === "range") {
        switchPlaygroundSection(id, true, "entered");
      } else if (inside && !sections[id]) {
        showPlaygroundToast(`${section.name}: shoot the plate to start`, 2200);
      }
    }

    if (!INTERNAL_CONTENT) return;
    const run = runRef.current;
    const nowMs = gameNow();

    // Falls into a gap: back to the last checkpoint during a run, otherwise to
    // the gap's own takeoff platform (practice one jump over and over).
    if (rectContains(COURSE.bounds, x, z)) {
      for (const zone of COURSE.failZones) {
        if (y >= zone.belowY || !rectContains(zone, x, z)) continue;
        const running = run.status === "running";
        const gate = running
          ? run.checkpoint > 0 ? COURSE.checkpoints[run.checkpoint - 1] : COURSE.start
          : zone.retry;
        _teleportTarget.set(gate.respawn[0], gate.respawn[1], gate.respawn[2]);
        runtimeRef.current?.teleportPlayer(_teleportTarget, gate.yaw);
        sharedAudioManager.playPlaygroundCue("fail");
        if (running) {
          showPlaygroundToast(run.checkpoint > 0 ? "Fell: back to the checkpoint" : "Fell: back to the start", 1200);
          if (run.checkpoint === 0) {
            run.status = "ready";
            setCourseHud({ status: "ready", checkpoint: 0 });
          }
        }
        return;
      }
    }
    const inStart = inGate(COURSE.start, x, y, z);
    const inBounds = rectContains(COURSE.bounds, x, z);

    switch (run.status) {
      case "idle":
      case "finished":
        if (inStart) {
          run.status = "ready";
          run.checkpoint = 0;
          setCourseHud({ status: "ready", checkpoint: 0, newBest: false });
        } else if (run.status === "finished" && !inBounds) {
          run.status = "idle";
          setCourseHud({ status: "idle" });
        }
        return;
      case "ready":
        if (inStart) return;
        if (inBounds) {
          run.status = "running";
          run.startMs = nowMs;
          run.checkpoint = 0;
          setCourseHud({ status: "running", startMs: nowMs, checkpoint: 0, newBest: false });
        } else {
          run.status = "idle";
          setCourseHud({ status: "idle" });
        }
        return;
      case "running":
        break;
    }

    // Running.
    if (inStart) {
      run.status = "ready";
      run.checkpoint = 0;
      setCourseHud({ status: "ready", checkpoint: 0 });
      return;
    }
    if (!inBounds) {
      run.status = "idle";
      run.checkpoint = 0;
      setCourseHud({ status: "idle", checkpoint: 0 });
      showPlaygroundToast("Run cancelled: left the course");
      return;
    }

    const next = COURSE.checkpoints[run.checkpoint];
    if (next && inGate(next, x, y, z)) {
      run.checkpoint += 1;
      setCourseHud({ checkpoint: run.checkpoint });
      showPlaygroundToast(
        `Checkpoint ${run.checkpoint}/${COURSE.checkpoints.length}  ${formatCourseTime(nowMs - run.startMs)}`,
        1400,
      );
      sharedAudioManager.playPlaygroundCue("checkpoint");
    }

    if (inGate(COURSE.finish, x, y, z)) {
      if (run.checkpoint >= COURSE.checkpoints.length) {
        const timeMs = nowMs - run.startMs;
        run.status = "finished";
        const newBest = recordCourseTime(timeMs);
        showPlaygroundToast(
          newBest ? `New best  ${formatCourseTime(timeMs)}` : `Finish  ${formatCourseTime(timeMs)}`,
          3000,
        );
        sharedAudioManager.playPlaygroundCue("finish");
      } else if (nowMs > run.finishWarnUntil) {
        run.finishWarnUntil = nowMs + 2500;
        const missing = COURSE.checkpoints[run.checkpoint];
        showPlaygroundToast(`Missed checkpoint: ${missing.label}`, 2000);
      }
    }
  });

  return null;
}

