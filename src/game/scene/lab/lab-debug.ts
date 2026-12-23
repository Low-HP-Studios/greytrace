import type { RefObject } from "react";
import * as THREE from "three";
import { getLabStation, LAB_STATIONS } from "../../../sim/movement/lab";
import { LabPilot, rowOf, type LabRun } from "../../../sim/movement/lab-run";
import type { MoveEvent } from "../../../sim/movement/state";
import type { GameplayRuntimeHandle } from "../runtime/types";

const DEG = Math.PI / 180;

/**
 * Dev server with `?move2`: `window.__lab` plays the stations of
 * src/sim/movement/lab.ts in the game, through the same ticks, map, body and
 * sounds as a player, and judges them with the same checks as `pnpm lab`.
 *
 *   __lab.list()              ids, labels and starts
 *   await __lab.run("O4")     every try of a station: { pass, text }
 *   await __lab.play("O4", 0) one try, its rows and events
 *   __lab.go("O4")            puts the player at its start
 */
export function attachLabDebug(runtimeRef: RefObject<GameplayRuntimeHandle | null>) {
  const place = new THREE.Vector3();
  const need = (id: string) => {
    const station = getLabStation(id);
    if (!station) throw new Error(`no station ${id}`);
    return station;
  };
  const go = (id: string, index = 0) => {
    const { start } = need(id).tries[index];
    runtimeRef.current?.teleportPlayer(place.set(start.x, start.y, start.z), start.yaw * DEG);
  };

  const play = (id: string, index = 0) =>
    new Promise<LabRun>((resolve, reject) => {
      const sim = runtimeRef.current?.getMover()?.sim;
      if (!sim) {
        reject(new Error("the lab needs ?move2 and play"));
        return;
      }
      const { drive, maxS } = need(id).tries[index];
      const pilot = new LabPilot(drive, maxS);
      const run: LabRun = { rows: [], events: [] };
      go(id, index);
      const from = sim.state.t;
      const seen = new Set<string>();
      let ticks = 0;
      let framesLeft = 2;
      sim.autopilot = (state, input) => {
        if (ticks > 0) run.rows.push({ ...rowOf(state), t: state.t - from });
        ticks += 1;
        return pilot.fill(state, input, (dz) => sim.shift(0, dz));
      };
      const collect = () => {
        const { items, count } = sim.events;
        for (let i = 0; i < count; i += 1) {
          const event: MoveEvent = { ...items[i], t: items[i].t - from };
          const key = `${event.type} ${event.t}`;
          if (event.t <= 0 || seen.has(key)) continue;
          seen.add(key);
          run.events.push(event);
        }
        if (!sim.autopilot && (framesLeft -= 1) === 0) {
          const end = run.rows[run.rows.length - 1]?.t ?? 0;
          resolve({ rows: run.rows, events: run.events.filter((event) => event.t <= end + 1e-6) });
        } else requestAnimationFrame(collect);
      };
      requestAnimationFrame(collect);
    });

  const target = window as unknown as { __lab?: unknown };
  target.__lab = {
    list: () => LAB_STATIONS.map(({ id, label, start, tries }) => ({ id, label, start, tries: tries.length })),
    go,
    play,
    run: async (id: string) => {
      const station = need(id);
      const runs: LabRun[] = [];
      for (let i = 0; i < station.tries.length; i += 1) runs.push(await play(id, i));
      return station.check(runs);
    },
  };
  return () => {
    delete target.__lab;
  };
}
