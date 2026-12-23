import { numbersOfFirstStorage } from "./first-numbers";
import { numbersIn, type SavedNumbers, type TunedNumbers, type TuningBook } from "./values";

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
  /** The slots before each change, the last one at the end. */
  undo: readonly TunerState["slots"][];
}>;

type Store = Pick<Storage, "getItem" | "setItem">;

/** Each slot with every number it is played with. */
const STORAGE_KEY = "greytrace.tuning.v2";
/** Only the changes; it is read as long as there is no newer one, and left as it is. */
const FIRST_STORAGE_KEY = "greytrace.tuning.v1";
export const TODAY = "Today";
const OWN = "Your own";
const CHANGED = ", changed";
const MOST_UNDO = 100;
const EMPTY: TunerSlot = { values: {}, name: TODAY };

export const otherSlot = (slot: SlotId): SlotId => (slot === "A" ? "B" : "A");
export const countChanges = (slot: TunerSlot) => Object.keys(slot.values).length;

/** What a slot is called once its numbers are no longer the ones it was loaded with. */
const editedName = (name: string) => (name === TODAY ? OWN : name === OWN || name.endsWith(CHANGED) ? name : name + CHANGED);

export function sameNumbers(a: TunedNumbers, b: TunedNumbers): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

type StoredSlot = { name?: unknown; values?: unknown; all?: unknown };

function readSaved(book: TuningBook, storage: Store | null): Pick<TunerState, "active" | "slots"> {
  const slots = { A: EMPTY, B: EMPTY };
  try {
    const text = storage?.getItem(STORAGE_KEY);
    const saved = JSON.parse(text ?? storage?.getItem(FIRST_STORAGE_KEY) ?? "{}") as Partial<Record<string, unknown>>;
    for (const id of ["A", "B"] as const) {
      const { name, values, all } = (saved[id] ?? {}) as StoredSlot;
      const changed = Object.fromEntries(numbersIn(values));
      // A slot without changes is the game itself, whatever that is today.
      if (Object.keys(changed).length === 0) continue;
      const changes = book.changesFor({ changed, all: text ? all : numbersOfFirstStorage(changed) });
      if (Object.keys(changes).length > 0) slots[id] = { values: changes, name: typeof name === "string" ? name : OWN };
    }
    return { active: saved.active === "B" ? "B" : "A", slots };
  } catch {
    return { active: "A", slots };
  }
}

/** The menu's state. Every change of the slot in use goes into the game at once and into the browser's storage. */
export function createTuner(book: TuningBook, storage: Store | null) {
  let state: TunerState = { open: false, blind: false, swaps: 0, undo: [], ...readSaved(book, storage) };
  const listeners = new Set<() => void>();
  /** What the last change was about: a slider on its way is one step to undo. */
  let lastMoved: string | null = null;
  book.apply(state.slots[state.active].values);

  const toStore = (slot: TunerSlot): StoredSlot =>
    countChanges(slot) === 0 ? slot : { ...slot, all: book.everyNumber(slot.values) };
  const update = (change: Partial<TunerState>) => {
    const before = state;
    state = { ...state, ...change };
    if (state.slots !== before.slots || state.active !== before.active) {
      book.apply(state.slots[state.active].values);
      try {
        const { active, slots: { A, B } } = state;
        storage?.setItem(STORAGE_KEY, JSON.stringify({ active, A: toStore(A), B: toStore(B) }));
      } catch {
        // Full or blocked storage: the values still work until the page is closed.
      }
    }
    for (const listener of listeners) listener();
  };
  const setSlot = (id: SlotId, slot: TunerSlot, moved: string | null = null) => {
    const goesOn = moved !== null && moved === lastMoved;
    lastMoved = moved;
    update({
      slots: { ...state.slots, [id]: slot },
      undo: goesOn ? state.undo : [...state.undo.slice(1 - MOST_UNDO), state.slots],
    });
  };
  /** Takes the changes of these keys out of the slot in use. */
  const reset = (keys: readonly string[], moved: string | null = null) => {
    const slot = state.slots[state.active];
    const values = { ...slot.values };
    for (const key of keys) delete values[key];
    if (sameNumbers(values, slot.values)) return;
    setSlot(state.active, Object.keys(values).length === 0 ? EMPTY : { name: editedName(slot.name), values }, moved);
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
      lastMoved = null;
      if (open !== state.open) update({ open, swaps: 0 });
    },
    setValue(key: string, wanted: number) {
      const slot = state.slots[state.active];
      const cleaned = book.clean(key, wanted, slot.values);
      if (cleaned === null) {
        // Not a number at all changes nothing; the number it is by itself takes the change out.
        if (Number.isFinite(wanted)) reset([key], key);
        return;
      }
      if (slot.values[key] === cleaned) return;
      setSlot(state.active, { name: editedName(slot.name), values: { ...slot.values, [key]: cleaned } }, key);
    },
    reset,
    /** Fills the slot in use from a saved file: the game as it was when it was saved. */
    load(name: string, saved: SavedNumbers) {
      const values = book.changesFor(saved);
      setSlot(state.active, Object.keys(values).length === 0 ? EMPTY : { values, name });
    },
    /** Puts some values into the slot in use and leaves the others: a preset (`name`), a copy to other guns, or a drag (`moved`). */
    put(wanted: TunedNumbers, name?: string, moved: string | null = null) {
      const slot = state.slots[state.active];
      const values = book.merge(slot.values, wanted);
      if (sameNumbers(values, slot.values)) return;
      const nothingElse = Object.keys(values).every((key) => key in wanted);
      const next = name === undefined ? editedName(slot.name) : nothingElse ? name : editedName(name);
      setSlot(state.active, Object.keys(values).length === 0 ? EMPTY : { values, name: next }, moved);
    },
    copyToOther() {
      setSlot(otherSlot(state.active), state.slots[state.active]);
    },
    undo() {
      const slots = state.undo[state.undo.length - 1];
      lastMoved = null;
      if (slots) update({ slots, undo: state.undo.slice(0, -1) });
    },
    use(active: SlotId) {
      lastMoved = null;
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
