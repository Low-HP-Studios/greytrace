import { useSyncExternalStore } from "react";
import { getMovementMap } from "../../sim/maps/moves";
import type { Device } from "../input/hands";
import { DEVICES } from "../input/hands";
import { emptyMoves, type FinishedRun, type MovesData, readMoves, withRun } from "./moves-data";

/**
 * The one owner of the times on the movement maps, kept in the browser like the
 * career and by the same rules: each device has its own, a save reads the
 * stored text again first, a text that cannot be read is put aside, and one of
 * a later version is never written over.
 */

export type MovesPlace = Readonly<{ key: string; brokenKey: string }>;

export const MOVES_PLACES: Readonly<Record<Device, MovesPlace>> = {
  mouse: { key: "greytrace.moves.v1", brokenKey: "greytrace.moves.broken" },
  pad: { key: "greytrace.moves.controller.v1", brokenKey: "greytrace.moves.controller.broken" },
  touch: { key: "greytrace.moves.touch.v1", brokenKey: "greytrace.moves.touch.broken" },
};

/** As in the career: could not be read, written by a later version, or the browser took no more. */
export type MovesProblem = "broken" | "newer" | "full";
export type MovesView = Readonly<{ data: MovesData; problem: MovesProblem | null }>;

type TextStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export class MovesStore {
  private saved: MovesData = emptyMoves();
  /** Finished runs the browser has not taken yet. */
  private waiting: FinishedRun[] = [];
  private view: MovesView;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: TextStorage | null, private readonly place: MovesPlace = MOVES_PLACES.mouse) {
    const problem = this.load();
    this.view = { data: this.saved, problem };
  }

  readonly get = (): MovesView => this.view;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  /** A run that came to the end. True when it is in the browser. */
  add(run: FinishedRun): boolean {
    this.waiting.push(run);
    return this.save();
  }

  /** The other tab has written. */
  readAgain() {
    const problem = this.load();
    const before = this.view.problem === "newer" ? null : this.view.problem;
    this.show(this.withWaiting(), problem ?? before);
  }

  private save(): boolean {
    let problem = this.load();
    const data = this.withWaiting();
    if (problem !== "newer") {
      try {
        if (!this.storage) throw new Error("no storage");
        this.storage.setItem(this.place.key, JSON.stringify(data));
        this.saved = data;
        this.waiting = [];
        problem ??= this.view.problem === "broken" ? "broken" : null;
      } catch {
        problem = "full";
      }
    }
    this.show(data, problem);
    return problem !== "newer" && problem !== "full";
  }

  private withWaiting(): MovesData {
    return this.waiting.reduce((data, run) => withRun(data, getMovementMap(run.map), run), this.saved);
  }

  /** Reads the stored text into `saved`. */
  private load(): MovesProblem | null {
    let text: string | null;
    try {
      text = this.storage?.getItem(this.place.key) ?? null;
    } catch {
      return "full";
    }
    this.saved = emptyMoves();
    if (text === null) return null;
    const reading = readMoves(text);
    if (reading.state === "ok") {
      this.saved = reading.data;
      return null;
    }
    if (reading.state === "newer") return "newer";
    try {
      this.storage?.setItem(this.place.brokenKey, text);
      this.storage?.removeItem(this.place.key);
    } catch {
      // No room for a second copy: it stays where it is until the next save.
    }
    return "broken";
  }

  private show(data: MovesData, problem: MovesProblem | null) {
    this.view = { data, problem };
    for (const listener of this.listeners) listener();
  }
}

function browserStorage(): TextStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Blocked by the browser: the times live until the page is closed.
    return null;
  }
}

const stores: Partial<Record<Device, MovesStore>> = {};

/** The times of a device, read when they are first asked for. */
export const movesOf = (device: Device): MovesStore => stores[device] ??= new MovesStore(browserStorage(), MOVES_PLACES[device]);

/** This browser has times of that device. */
export function hasMoves(device: Device): boolean {
  return Object.keys(movesOf(device).get().data.maps).length > 0;
}

if (typeof window !== "undefined") {
  // Heard only by the tabs that did not write. Without a key everything was deleted.
  window.addEventListener("storage", ({ key }) => {
    for (const device of DEVICES) {
      if (key === MOVES_PLACES[device].key || key === null) stores[device]?.readAgain();
    }
  });
}

export function useMoves(device: Device) {
  const store = movesOf(device);
  return useSyncExternalStore(store.subscribe, store.get);
}
