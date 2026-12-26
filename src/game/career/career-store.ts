import { useSyncExternalStore } from "react";
import type { WeaponId } from "../weapons/catalog";
import {
  CAREER_BROKEN_KEY,
  CAREER_KEY,
  type CareerData,
  type CareerDelta,
  dayOf,
  dayTallyOf,
  emptyCareer,
  emptyDelta,
  type FinishedRun,
  isEmptyDelta,
  type Kind,
  readCareer,
  tallyOf,
  withDelta,
} from "./career-data";

/**
 * The one owner of the career numbers. It holds what was last read from the
 * browser and what came in since; a save reads the stored text again and adds
 * only the new part, so two open tabs do not wipe each other's shots.
 *
 * `add...` are called for shots and must stay cheap: they tell nobody. The page
 * hears of a save or a finished run (`subscribe`). Saves never come from the
 * frame loop, see CareerCounter.tsx.
 */

/** What the page has to say about the storage. */
export type CareerProblem =
  /** The stored text could not be read and is kept aside. */
  | "broken"
  /** Written by a later version: nothing is written over it. */
  | "newer"
  /** The browser took no more. */
  | "full";

export type CareerView = Readonly<{ data: CareerData; problem: CareerProblem | null }>;

export type SettledShot = {
  hit: boolean;
  head: boolean;
  kills: number;
  cleanKills: number;
  cleanHits: number;
  cleanBest: number;
};

type TextStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export class CareerStore {
  private saved: CareerData;
  private delta: CareerDelta = emptyDelta();
  private view: CareerView;
  /** The player's date, looked up now and then and not at every shot. */
  private day: string;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly storage: TextStorage | null, private readonly now: () => Date = () => new Date()) {
    this.day = this.today();
    this.saved = emptyCareer(this.day);
    const problem = this.load();
    this.view = { data: this.saved, problem };
  }

  readonly get = (): CareerView => this.view;

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  addShot(gun: WeaponId, kind: Kind, shot: SettledShot) {
    const tally = tallyOf(this.delta.guns, gun, kind);
    tally[0] += 1;
    if (shot.hit) tally[1] += 1;
    if (shot.head) tally[2] += 1;
    tally[3] += shot.kills;
    tally[4] += shot.cleanKills;
    tally[5] += shot.cleanHits;
    tally[6] += shot.cleanBest;
    const day = dayTallyOf(this.delta.days, this.day)[kind];
    day[0] += 1;
    if (shot.hit) day[1] += 1;
  }

  /** Whole seconds only. */
  addSeconds(seconds: number) {
    this.day = this.today();
    if (seconds <= 0) return;
    this.delta.seconds += seconds;
    dayTallyOf(this.delta.days, this.day).seconds += seconds;
  }

  addRun(run: Omit<FinishedRun, "day" | "at">) {
    const now = this.now();
    this.delta.runs.push({ ...run, day: dayOf(now), at: now.getTime() });
    this.save();
  }

  /** Writes what is new; true when all of it is in the browser. */
  save(): boolean {
    if (isEmptyDelta(this.delta)) return true;
    // The other tab may have written since.
    let problem = this.load();
    if (problem === "broken") this.saved = emptyCareer(this.today());
    const data = withDelta(this.saved, this.delta);
    if (problem !== "newer") {
      try {
        if (!this.storage) throw new Error("no storage");
        this.storage.setItem(CAREER_KEY, JSON.stringify(data));
        this.saved = data;
        this.delta = emptyDelta();
        problem ??= this.view.problem === "broken" ? "broken" : null;
      } catch {
        // What is new stays in `delta` and goes with the next save.
        problem = "full";
      }
    }
    this.show(data, problem);
    return problem !== "newer" && problem !== "full";
  }

  /** The other tab has written: its numbers and what is new here. */
  readAgain() {
    const problem = this.load();
    if (problem === "broken") this.saved = emptyCareer(this.today());
    // What the newer version wrote is gone; the other two still hold.
    const before = this.view.problem === "newer" ? null : this.view.problem;
    this.show(withDelta(this.saved, this.delta), problem ?? before);
  }

  /** The numbers as text for a file, with everything that is not saved yet; those of a newer version as they are. */
  exportText(): string {
    if (this.view.problem === "newer") {
      const text = this.storage?.getItem(CAREER_KEY);
      if (text) return text;
    }
    return JSON.stringify(withDelta(this.saved, this.delta), null, 1);
  }

  /** `greytrace-career-2026-12-25.json` */
  exportName(): string {
    return `greytrace-career-${this.today()}.json`;
  }

  /** What is in a file, before it takes the place of anything; null when it is no career. */
  readFile(text: string): CareerData | null {
    const reading = readCareer(text, this.today());
    return reading.state === "ok" ? reading.data : null;
  }

  /** In place of all numbers there are. False when the browser refused it: then nothing changed. */
  replaceWith(data: CareerData): boolean {
    try {
      if (!this.storage) throw new Error("no storage");
      this.storage.setItem(CAREER_KEY, JSON.stringify(data));
    } catch {
      this.show(this.view.data, "full");
      return false;
    }
    this.saved = data;
    this.delta = emptyDelta();
    this.show(data, null);
    return true;
  }

  startOver() {
    try {
      this.storage?.removeItem(CAREER_KEY);
      this.storage?.removeItem(CAREER_BROKEN_KEY);
    } catch {
      // No storage at all: there is nothing to delete either.
    }
    this.saved = emptyCareer(this.today());
    this.delta = emptyDelta();
    this.show(this.saved, null);
  }

  private today() {
    return dayOf(this.now());
  }

  /** Reads the stored text into `saved`. */
  private load(): CareerProblem | null {
    let text: string | null;
    try {
      text = this.storage?.getItem(CAREER_KEY) ?? null;
    } catch {
      return "full";
    }
    if (text === null) {
      // Nothing yet, or deleted in the other tab.
      this.saved = emptyCareer(this.today());
      return null;
    }
    const reading = readCareer(text, this.today());
    if (reading.state === "ok") {
      this.saved = reading.data;
      return null;
    }
    if (reading.state === "newer") return "newer";
    try {
      this.storage?.setItem(CAREER_BROKEN_KEY, text);
      this.storage?.removeItem(CAREER_KEY);
    } catch {
      // No room for a second copy: it stays where it is until the next save.
    }
    return "broken";
  }

  private show(data: CareerData, problem: CareerProblem | null) {
    this.view = { data, problem };
    for (const listener of this.listeners) listener();
  }
}

function browserStorage(): TextStorage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    // Blocked by the browser: the numbers live until the page is closed.
    return null;
  }
}

export const career = new CareerStore(browserStorage());

if (typeof window !== "undefined") {
  // Heard only by the tabs that did not write. Without a key everything was deleted.
  window.addEventListener("storage", ({ key }) => {
    if (key === CAREER_KEY || key === null) career.readAgain();
  });
}

export const useCareer = () => useSyncExternalStore(career.subscribe, career.get);
