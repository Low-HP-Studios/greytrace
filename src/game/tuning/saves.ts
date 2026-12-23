import { getWeapon, type WeaponId } from "../weapons/catalog";
import type { TunerSlot } from "./tuner-store";
import type { TunedNumbers, TuningBook } from "./values";

/** A file in .claude/rebuild-plan/tuning, written through scripts/tuning/saves-plugin.ts. */
export type TuningSave = {
  savedAt: string;
  /** The preset or file the values began from. */
  startedFrom: string;
  /** What felt right, in the player's words. */
  note: string;
  /** Only what differs from the game as it was. */
  changed: {
    where: string;
    gun?: WeaponId;
    name: string;
    key: string;
    value: number;
    today: number;
    unit: string;
    /** The chosen option, for a choice. */
    means?: string;
    /** The number of `MOVE` it becomes. */
    newCore?: string | null;
    /** The number of today's code it belongs to, and what has to stand there. */
    code?: string;
    becomes?: string;
  }[];
  /** Every value of the menu as it was played. */
  all: Record<string, number>;
};

export type SavedFile = { name: string; note: string; values: TunedNumbers };

const tidy = (value: number) => Number(value.toFixed(3));

/** `slot` is the one the game runs on: `becomes` is read from the game. */
export function describeSave(book: TuningBook, slot: TunerSlot, note: string, savedAt: string): TuningSave {
  const save: TuningSave = { savedAt, startedFrom: slot.name, note: note.trim(), changed: [], all: {} };
  for (const tab of book.tabs) {
    for (const group of tab.groups) {
      for (const { key, name, unit, core, code, options, field } of group.values) {
        // Guns can share a value.
        if (key in save.all) continue;
        const today = tidy(book.todayOf(key));
        const value = slot.values[key] ?? tidy(book.byItself(key, slot.values));
        save.all[key] = value;
        if (!(key in slot.values)) continue;
        const gun = field === undefined ? undefined : group.gun;
        save.changed.push({
          where: gun ? `${tab.name}: ${getWeapon(gun).name}, ${group.name}` : `${tab.name}: ${group.name}`,
          ...(gun && { gun }),
          name, key, value, today, unit,
          ...(options && { means: options[value] }),
          ...(core !== undefined && { newCore: core }),
          ...(code && { code: code.at, becomes: code.text() }),
        });
      }
    }
  }
  return save;
}

/** The changed numbers of a file, which may have been edited by hand. */
function valuesOf(save: unknown): TunedNumbers {
  const { changed } = (save ?? {}) as { changed?: unknown };
  const values: Record<string, number> = {};
  if (!Array.isArray(changed)) return values;
  for (const entry of changed as { key?: unknown; value?: unknown }[]) {
    if (typeof entry?.key === "string" && typeof entry.value === "number") values[entry.key] = entry.value;
  }
  return values;
}

async function ask<T>(path: string, options?: RequestInit): Promise<T> {
  const response = await fetch(`/__tuning${path}`, options);
  const body = await response.json() as T & { error?: string };
  if (!response.ok) throw new Error(body.error ?? "The dev server did not take it.");
  return body;
}

export async function listSaves(): Promise<SavedFile[]> {
  const { files } = await ask<{ files: { name: string; save: unknown }[] }>("");
  return files.map(({ name, save }) => {
    const { note } = (save ?? {}) as { note?: unknown };
    return { name, note: typeof note === "string" ? note : "", values: valuesOf(save) };
  });
}

/** Resolves to the path of the file. */
export async function writeSave(name: string, save: TuningSave): Promise<string> {
  const { file } = await ask<{ file: string }>(`/${encodeURIComponent(name)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(save),
  });
  return file;
}
