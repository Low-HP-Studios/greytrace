import { useEffect, useState } from "react";
import { Inspector } from "./inspector";

/** After the driver has taken the canvas away this often it is not asked for again. */
const MAX_LOSSES = 3;

let holders = 0;
let current: Inspector | null = null;
let losses = 0;
const listeners = new Set<() => void>();

function getInspector(): Inspector | null {
  if (current || losses >= MAX_LOSSES) return current;
  try {
    const made = new Inspector();
    made.view.onLost = () => {
      if (current !== made) return;
      losses += 1;
      current = null;
      void made.close();
      for (const listener of listeners) listener();
    };
    current = made;
  } catch (error) {
    console.warn("[Menu] The 3D view could not start", error);
    losses = MAX_LOSSES;
  }
  return current;
}

/** The menu holds it for as long as it is up: the 3D view stays ready between the pages and goes when play starts. */
export function holdInspector(): () => void {
  holders += 1;
  return () => {
    holders -= 1;
    if (holders > 0) return;
    void current?.close();
    current = null;
    losses = 0;
  };
}

/** The menu's 3D view for a page that shows it. undefined: not yet; null: there is no WebGL here. */
export function useInspector(): Inspector | null | undefined {
  const [inspector, setInspector] = useState<Inspector | null>();
  useEffect(() => {
    const update = () => setInspector(getInspector());
    update();
    listeners.add(update);
    return () => void listeners.delete(update);
  }, []);
  return inspector;
}
