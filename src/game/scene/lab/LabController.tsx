import { type RefObject, useEffect, useRef, useState } from "react";
import { CourseClock, LAB_COURSE } from "../../../sim/movement/lab-course";
import { sharedAudioManager } from "../../Audio";
import { gameNow } from "../../game-clock";
import type { ExperiencePhase } from "../../types";
import { showPlaygroundToast } from "../playground/playground-store";
import type { KeptPlay } from "../runtime/kept-play";
import { useRangeFrame } from "../runtime/range-frame";
import type { GameplayRuntimeHandle } from "../runtime/types";
import { stopAt } from "./lab-layout";
import { LabMeter, newestMove, NO_READOUT } from "./lab-meter";
import { finishLabCourse, formatLabTime, getLabHud, setLabCourse, setLabHud, showLabSpeed } from "./lab-store";

/** The speed on the readout changes this often at most: faster, nobody can read it. */
const SPEED_EVERY_MS = 100;

/**
 * The live side of the movement map: which station the player stands at, what
 * his last moves came to, and the clock of the course. Reads the player once
 * per frame and writes the readout's store when something changed.
 */
export function LabController({
  kept,
  runtimeRef,
  enabled,
  phase,
}: {
  kept: KeptPlay;
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  /** Gameplay is live (playing, input enabled). */
  enabled: boolean;
  phase: ExperiencePhase;
}) {
  const [clock] = useState(() => kept.get("lab.clock", () => new CourseClock()));
  const [meter] = useState(() => kept.get("lab.meter", () => new LabMeter()));
  const frameRef = useRef(kept.get("lab.frame", () => ({ lastMs: 0, stopped: true, speedAtMs: 0 })));

  useEffect(() => {
    if (enabled) return;
    frameRef.current.stopped = true;
    setLabHud({ active: false });
  }, [enabled]);

  // Back in the menu a run is over, and the next player starts with an empty readout.
  useEffect(() => {
    if (phase !== "menu") return;
    clock.reset();
    meter.drop();
    meter.readout = NO_READOUT;
    setLabCourse({ status: "idle" });
    setLabHud({ readout: NO_READOUT, lastMove: null });
  }, [clock, meter, phase]);

  useEffect(() => () => setLabHud({ active: false }), []);

  // Dev: `window.__lab` plays the stations of the Node lab in the game.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    let remove = () => {};
    let gone = false;
    void import("./lab-debug").then(({ attachLabDebug }) => {
      if (!gone) remove = attachLabDebug(runtimeRef);
    });
    return () => {
      gone = true;
      remove();
    };
  }, [runtimeRef]);

  useRangeFrame((_, delta) => {
    if (!enabled) return;
    const runtime = runtimeRef.current;
    const position = runtime?.getPlayerPosition();
    if (!runtime || !position) return;
    const { x, y, z } = position;
    const nowMs = gameNow();
    const frame = frameRef.current;
    if (frame.stopped) {
      // Behind the gun rack the player stands while the range runs on: that time is not his.
      frame.stopped = false;
      clock.skip(Math.max(0, nowMs - frame.lastMs - delta * 1000));
      if (clock.status === "running") setLabCourse({ startMs: clock.startMs });
    }
    frame.lastMs = nowMs;

    const hud = getLabHud();
    if (!hud.active) setLabHud({ active: true });
    const stop = stopAt(x, z);
    if (stop !== hud.stop) setLabHud({ stop });
    const mover = runtime.getMover();
    if (mover) {
      const readout = meter.read(mover.view, mover.events);
      if (readout) setLabHud({ readout, lastMove: newestMove(hud.readout, readout) ?? hud.lastMove });
      if (nowMs - frame.speedAtMs >= SPEED_EVERY_MS) {
        frame.speedAtMs = nowMs;
        showLabSpeed(mover.view.speed);
      }
    }

    const was = clock.status;
    const news = clock.step(x, y, z, nowMs);
    switch (news) {
      case "ready":
        setLabCourse({ status: "ready", gate: 0 });
        break;
      case "started":
        setLabCourse({ status: "running", startMs: clock.startMs, gate: 0, newBest: false });
        break;
      case "gate":
        setLabCourse({ gate: clock.gate });
        sharedAudioManager.playPlaygroundCue("checkpoint");
        break;
      case "finished": {
        const newBest = finishLabCourse(clock.timeMs);
        showPlaygroundToast(`${newBest ? "New best" : "Finish"}  ${formatLabTime(clock.timeMs)}`, 3000);
        sharedAudioManager.playPlaygroundCue("finish");
        break;
      }
      case "missed":
        showPlaygroundToast(`No time: you missed ${LAB_COURSE.gates[clock.gate].label}`, 3000);
        sharedAudioManager.playPlaygroundCue("fail");
        break;
      case "left":
        if (was === "running") showPlaygroundToast("Run stopped: you left the course");
        break;
    }
    if (clock.status !== getLabHud().course.status) setLabCourse({ status: clock.status });
  });

  return null;
}
