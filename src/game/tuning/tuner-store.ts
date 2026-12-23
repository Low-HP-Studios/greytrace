import type { TunedNumbers, TuningBook } from "./values";

export type SlotId = "A" | "B";
/** Only the numbers that differ from today's, and what they were loaded from. */
export type TunerSlot = Readonly<{ values: TunedNumbers; name: string }>;

export type TunerState = Readonly<{
  open: boolean;
  /** The slot the game runs on. */
  active: SlotId;
  slots: Readonly<Record<SlotId, TunerSlot>>;
  /** The player compares without being told which slot he is on. */
  blind: boolean;
  /** Goes up with every swap in play, so the mark on the HUD can answer the key. */
  swaps: number;
  /** The slots before the last load, copy or reset of many values. */
  undo: TunerState["slots"] | null;
}>;

type Store = Pick<Storage, "getItem" | "setItem">;

const STORAGE_KEY = "greytrace.tuning.v1";
export const TODAY = "Today";
const OWN = "Your own";
const CHANGED = ", changed";
const EMPTY: TunerSlot = { values: {}, name: TODAY };

export const otherSlot = (slot: SlotId): SlotId => (slot === "A" ? "B" : "A");
export const countChanges = (slot: TunerSlot) => Object.keys(slot.values).length;

/** What a slot is called once its numbers are no longer the ones it was loaded with. */
const editedName = (name: string) => (name === TODAY ? OWN : name === OWN || name.endsWith(CHANGED) ? name : name + CHANGED);

export function sameNumbers(a: TunedNumbers, b: TunedNumbers): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function readSaved(book: TuningBook, storage: Store | null): Pick<TunerState, "active" | "slots"> {
  const slots = { A: EMPTY, B: EMPTY };
  try {
    const saved = JSON.parse(storage?.getItem(STORAGE_KEY) ?? "{}") as Partial<Record<string, unknown>>;
    for (const id of ["A", "B"] as const) {
      const slot = saved[id] as { values?: unknown; name?: unknown } | undefined;
      if (!slot) continue;
      slots[id] = { values: book.cleanAll(slot.values), name: typeof slot.name === "string" ? slot.name : TODAY };
    }
    return { active: saved.active === "B" ? "B" : "A", slots };
  } catch {
    return { active: "A", slots };
  }
}

/** The menu's state. Every change of the slot in use goes into the game at once and into the browser's storage. */
export function createTuner(book: TuningBook, storage: Store | null) {
  let state: TunerState = { open: false, blind: false, swaps: 0, undo: null, ...readSaved(book, storage) };
  const listeners = new Set<() => void>();
  book.apply(state.slots[state.active].values);

  const update = (change: Partial<TunerState>) => {
    const before = state;
    state = { ...state, ...change };
    if (state.slots !== before.slots || state.active !== before.active) {
      book.apply(state.slots[state.active].values);
      try {
        storage?.setItem(STORAGE_KEY, JSON.stringify({ active: state.active, ...state.slots }));
      } catch {
        // Full or blocked storage: the values still work until the page is closed.
      }
    }
    for (const listener of listeners) listener();
  };
  const setSlot = (id: SlotId, slot: TunerSlot, canUndo = false) =>
    update({ slots: { ...state.slots, [id]: slot }, undo: canUndo ? state.slots : null });
  /** Takes the changes of these keys out of the slot in use. */
  const reset = (keys: readonly string[]) => {
    const slot = state.slots[state.active];
    const values = { ...slot.values };
    for (const key of keys) delete values[key];
    if (sameNumbers(values, slot.values)) return;
    setSlot(state.active, Object.keys(values).length === 0 ? EMPTY : { name: editedName(slot.name), values }, keys.length > 1);
  };

  return {
    book,
    get: () => state,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    setOpen(open: boolean) {
      if (open !== state.open) update({ open, swaps: 0 });
    },
    setValue(key: string, wanted: number) {
      const cleaned = book.clean(key, wanted);
      if (cleaned === null) {
        // Not a number at all changes nothing; today's number takes the change out.
        if (Number.isFinite(wanted)) reset([key]);
        return;
      }
      const slot = state.slots[state.active];
      if (slot.values[key] === cleaned) return;
      setSlot(state.active, { name: editedName(slot.name), values: { ...slot.values, [key]: cleaned } });
    },
    reset,
    /** Fills the slot in use from a preset or a saved file. */
    load(name: string, wanted: unknown) {
      const values = book.cleanAll(wanted);
      setSlot(state.active, Object.keys(values).length === 0 ? EMPTY : { values, name }, true);
    },
    copyToOther() {
      setSlot(otherSlot(state.active), state.slots[state.active], true);
    },
    undo() {
      if (state.undo) update({ slots: state.undo, undo: null });
    },
    use(active: SlotId) {
      if (active !== state.active) update({ active });
    },
    swap() {
      update({ active: otherSlot(state.active), swaps: state.swaps + 1 });
    },
    /** Starts on one of the two by chance. */
    startBlind(chance: number) {
      update({ blind: true, active: chance < 0.5 ? "A" : "B" });
    },
    endBlind() {
      update({ blind: false });
    },
  };
}

export type Tuner = ReturnType<typeof createTuner>;
