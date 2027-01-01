import { type CareerData, dayOf, isDay, readCareer } from "../../career/career-data";
import { longDay, playTime } from "../../career/career-numbers";
import { CAREER_PLACES, type CareerStore, hasNumbersIn } from "../../career/career-store";
import { DEVICE_NAMES } from "../../input/device-words";
import { type Device, DEVICES } from "../../input/hands";
import { type PersistedSettings, readSettingsProfile } from "../../settings/settings-storage";

/**
 * Everything this browser keeps of a player as one file: his settings with all he wears, and the career of each
 * device. The rules are here, without a page: what goes in, what a file is, what the question says before anything is
 * replaced, and that it is all of it or nothing.
 */

const GAME = "greytrace";
const FILE_VERSION = 1;

type Careers = Partial<Record<Device, CareerData>>;
type StoreOf = (device: Device) => Pick<CareerStore, "get" | "exportText" | "replaceWith">;

/** What a file can put in place of what is here. */
export type Loaded = { savedOn: string | null; settings: PersistedSettings | null; careers: Careers };
export type FileReading = { state: "ok"; loaded: Loaded } | { state: "foreign" | "broken" | "newer" };

type Fields = Record<string, unknown>;
const isFields = (value: unknown): value is Fields => typeof value === "object" && value !== null && !Array.isArray(value);

/** `greytrace-2027-01-01.json` */
export const nameSaveFile = (now: Date) => `${GAME}-${dayOf(now)}.json`;

export function writeSaveFile(settingsJson: string, storeOf: StoreOf, now: Date): string {
  const careers: Partial<Record<Device, unknown>> = {};
  for (const device of DEVICES) {
    const store = storeOf(device);
    // Those of a newer version do not show, but they are there.
    if (store.get().problem === "newer" || hasNumbersIn(store.get().data)) careers[device] = JSON.parse(store.exportText());
  }
  return JSON.stringify({ game: GAME, version: FILE_VERSION, savedOn: dayOf(now), settings: JSON.parse(settingsJson), careers }, null, 1);
}

/** A file of the Career page as it was until January 1, 2027. Its name tells whose numbers they are, no device is the mouse. */
function readCareerFile(parsed: Fields, text: string, fileName: string, today: string): FileReading {
  if (![parsed.guns, parsed.days, parsed.runs].every(isFields)) return { state: "foreign" };
  const reading = readCareer(text, today);
  if (reading.state !== "ok") return reading;
  const device = DEVICES.find((one) => one !== "mouse" && fileName.startsWith(CAREER_PLACES[one].fileName)) ?? "mouse";
  return { state: "ok", loaded: { savedOn: null, settings: null, careers: { [device]: reading.data } } };
}

export function readSaveFile(text: string, fileName: string, today: string): FileReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { state: "foreign" };
  }
  if (!isFields(parsed)) return { state: "foreign" };
  if (parsed.game !== GAME) {
    // A settings profile copied from the settings, kept as a file. Two names of ours: "settings" alone many have.
    if (isFields(parsed.settings) && isFields(parsed.settings.keybinds) && isFields(parsed.settings.sensitivity)) {
      const settings = readSettingsProfile(text);
      return settings ? { state: "ok", loaded: { savedOn: null, settings, careers: {} } } : { state: "foreign" };
    }
    return readCareerFile(parsed, text, fileName, today);
  }
  const { version, savedOn } = parsed;
  if (typeof version !== "number" || version < 1) return { state: "broken" };
  if (version > FILE_VERSION) return { state: "newer" };
  const settings = readSettingsProfile(JSON.stringify(parsed.settings ?? null));
  if (!settings || !isFields(parsed.careers)) return { state: "broken" };
  const careers: Careers = {};
  for (const device of DEVICES) {
    const career = parsed.careers[device];
    if (career === undefined) continue;
    const reading = readCareer(JSON.stringify(career), today);
    if (reading.state !== "ok") return reading;
    careers[device] = reading.data;
  }
  const day = typeof savedOn === "string" && isDay(savedOn) && savedOn <= today ? savedOn : null;
  return { state: "ok", loaded: { savedOn: day, settings, careers } };
}

/** "6 h 20 min of play", or null without any numbers. */
function tellPlay(careers: readonly CareerData[]): string | null {
  const seconds = careers.reduce((sum, career) => sum + career.seconds, 0);
  if (!careers.some(hasNumbersIn)) return null;
  return seconds < 60 ? "under a minute of play" : `${playTime(seconds)} of play`;
}

const join = (parts: readonly (string | null)[]) => parts.filter((part) => part !== null).join(" and ");

/** What he is asked before anything is replaced: what is in the file, what goes, and what stays because the file does not have it. */
export function askBeforeLoading({ savedOn, settings, careers }: Loaded, storeOf: StoreOf, today: string) {
  const inFile = DEVICES.filter((device) => careers[device]);
  const ours = settings ? "your settings and skins" : null;
  const filled = DEVICES.filter((device) => hasNumbersIn(storeOf(device).get().data));
  const staying = filled.filter((device) => !careers[device]);
  const stays = staying.map((device) => DEVICE_NAMES[device].toLowerCase());
  const numbers = (data: string | null, none: string) => inFile.length === 0 ? null : data ?? none;
  return {
    file: `The file${savedOn ? ` from ${longDay(savedOn, today)}` : ""} has ${
      join([ours, numbers(tellPlay(inFile.map((device) => careers[device]!)), "an empty career")])}.`,
    here: `It replaces what is saved here: ${
      join([ours, numbers(tellPlay(inFile.map((device) => storeOf(device).get().data)), "an empty career")])}.`,
    stays: [
      settings ? null : "Your settings and skins stay.",
      stays.length > 0 ? `Your ${stays.join(" and ")} career ${stays.length > 1 ? "numbers stay" : "stays"}.` : null,
    ].filter((line) => line !== null).join(" ") || null,
  };
}

/** All of it or nothing: false when the browser had no room, then everything is as it was. */
export function loadSaveFile({ settings, careers }: Loaded, storeOf: StoreOf, takeSettings: (settings: PersistedSettings) => void): boolean {
  const before: [Device, CareerData][] = [];
  for (const device of DEVICES) {
    const career = careers[device];
    if (!career) continue;
    const store = storeOf(device);
    const { data } = store.get();
    if (!store.replaceWith(career)) {
      for (const [earlier, kept] of before) storeOf(earlier).replaceWith(kept);
      return false;
    }
    before.push([device, data]);
  }
  if (settings) takeSettings(settings);
  return true;
}
