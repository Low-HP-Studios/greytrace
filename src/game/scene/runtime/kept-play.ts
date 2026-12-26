import { useState } from "react";
import type { MapId } from "../../types";

/**
 * What belongs to the run on the range and not to its picture: the player, his
 * guns and rounds, bullets in the air, bots, drones, the course clock. The
 * scene holds one outside the canvas, because the canvas is made anew when
 * antialiasing changes or the browser loses the WebGL context, and everything
 * in it with it. What mounts then takes the same objects and goes on.
 *
 * Only plain things may be in here: a mesh or a material of the old canvas
 * would keep it alive.
 */
export class KeptPlay {
  /** The map that is being played, or null. While it is set, what mounts goes on with what it finds instead of starting anew. */
  playing: MapId | null = null;
  private readonly things = new Map<string, unknown>();
  private readonly results = new Map<string, { from: readonly unknown[]; result: unknown }>();

  /** This map was being played when the caller was mounted: the canvas was rebuilt. With another map set, a new run starts. */
  goesOnWith(map: MapId): boolean {
    return this.playing === map;
  }

  /** The thing of this name; made at the first call. */
  get<T>(name: string, make: () => T): T {
    if (!this.things.has(name)) this.things.set(name, make());
    return this.things.get(name) as T;
  }

  /** As `useMemo`, also from one canvas to the next. */
  memo<T>(name: string, make: () => T, from: readonly unknown[]): T {
    const last = this.results.get(name);
    if (last && last.from.length === from.length && last.from.every((value, i) => Object.is(value, from[i]))) return last.result as T;
    const result = make();
    this.results.set(name, { from: [...from], result });
    return result;
  }
}

/** `useRef` for a value that has to outlive the canvas. */
export function useKeptRef<T>(kept: KeptPlay, name: string, start: T): { current: T } {
  return useState(() => kept.get(name, () => ({ current: start })))[0];
}
