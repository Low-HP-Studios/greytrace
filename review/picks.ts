import { useCallback, useEffect, useRef, useState } from "react";
import { manifest } from "./data";

export type GunPick = {
  model: string | null;
  sound: string | null;
  /** "iron" or an optic id; only for guns with a choice of sights. */
  optic?: string | null;
  notes: string;
};

/** Shape of review/picks.json. */
export type Picks = {
  round: number;
  updatedAt: string | null;
  /** Overall art direction: a model style id. */
  styleDirection: string | null;
  overallNotes: string;
  guns: Record<string, GunPick>;
};

export type SaveStatus = "loading" | "idle" | "dirty" | "saving" | "saved" | "error";

const EMPTY_GUN_PICK: GunPick = { model: null, sound: null, notes: "" };
const SAVE_DEBOUNCE_MS = 600;

const stringOrNull = (value: unknown) => (typeof value === "string" ? value : null);

function normalizePicks(raw: unknown): Picks {
  const source = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rawGuns = source.guns && typeof source.guns === "object"
    ? (source.guns as Record<string, unknown>)
    : {};
  const guns: Record<string, GunPick> = {};
  for (const [id, value] of Object.entries(rawGuns)) {
    const pick = value && typeof value === "object" ? (value as Record<string, unknown>) : {};
    guns[id] = {
      model: stringOrNull(pick.model),
      sound: stringOrNull(pick.sound),
      ...(typeof pick.optic === "string" ? { optic: pick.optic } : {}),
      notes: stringOrNull(pick.notes) ?? "",
    };
  }
  return {
    round: manifest.round,
    updatedAt: stringOrNull(source.updatedAt),
    styleDirection: stringOrNull(source.styleDirection),
    overallNotes: stringOrNull(source.overallNotes) ?? "",
    guns,
  };
}

export function gunPick(picks: Picks, gunId: string): GunPick {
  return picks.guns[gunId] ?? EMPTY_GUN_PICK;
}

/** Loads review/picks.json through the dev server and saves every change (debounced). */
export function usePicks() {
  const [picks, setPicks] = useState<Picks>(() => normalizePicks(null));
  const [status, setStatus] = useState<SaveStatus>("loading");
  const latest = useRef(picks);
  const dirty = useRef(false);
  const timer = useRef<number | null>(null);

  const save = useCallback(async () => {
    timer.current = null;
    if (!dirty.current) return;
    dirty.current = false;
    setStatus("saving");
    try {
      const response = await fetch("/__review/picks", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(latest.current),
      });
      if (!response.ok) throw new Error(String(response.status));
      // A change made while this save was in flight has its own save queued.
      if (!dirty.current) setStatus("saved");
    } catch {
      dirty.current = true;
      setStatus("error");
    }
  }, []);

  useEffect(() => {
    let disposed = false;
    fetch("/__review/picks", { cache: "no-store" })
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((body: unknown) => {
        // Keep anything picked before the load finished.
        if (disposed || dirty.current) return;
        const loaded = normalizePicks(body);
        latest.current = loaded;
        setPicks(loaded);
        setStatus("idle");
      });
    return () => {
      disposed = true;
    };
  }, []);

  useEffect(() => {
    const flush = () => {
      if (!dirty.current) return;
      navigator.sendBeacon(
        "/__review/picks",
        new Blob([JSON.stringify(latest.current)], { type: "application/json" }),
      );
    };
    window.addEventListener("pagehide", flush);
    return () => window.removeEventListener("pagehide", flush);
  }, []);

  const update = useCallback(
    (change: (current: Picks) => Picks) => {
      const next = { ...change(latest.current), updatedAt: new Date().toISOString() };
      latest.current = next;
      dirty.current = true;
      setPicks(next);
      setStatus("dirty");
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => void save(), SAVE_DEBOUNCE_MS);
    },
    [save],
  );

  const updateGun = useCallback(
    (gunId: string, change: Partial<GunPick>) => {
      update((current) => ({
        ...current,
        guns: {
          ...current.guns,
          [gunId]: { ...gunPick(current, gunId), ...change },
        },
      }));
    },
    [update],
  );

  return { picks, status, update, updateGun };
}
