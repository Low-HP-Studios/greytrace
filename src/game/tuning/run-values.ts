import { RUN, type GunPlace, type RunHold } from "../anim/run-carry";
import type { TunedGroup, TunedValue, TuningTab } from "./values";

/** The Run tab: how a gun is carried in a run (anim/run-carry.ts). */

type About = Omit<TunedValue, "key" | "get" | "set" | "code">;
const FILE = "src/game/anim/run-carry.ts";

/** One number of `live`, shown `scale` times as large. */
const valueOf = <K extends string>(live: Record<K, number>, field: K, key: string, place: string, scale: number, about: About): TunedValue => ({
  ...about,
  key,
  code: { at: `${FILE}: ${place}.${field}`, text: () => `${field}: ${Number(live[field].toFixed(4))}` },
  get: () => live[field] * scale,
  set: (value) => {
    live[field] = value / scale;
  },
});

const PERCENT = { unit: "%", step: 1 } as const;
const DEGREES = { unit: "°", step: 0.5 } as const;
const CENTIMETRES = { unit: "cm", step: 0.1 } as const;

type OfAll = "amount" | "jog" | "lag" | "barrelLag" | "push" | "pace" | "settles" | "heave" | "drag" | "level" | "sightDrop";
const all = (field: OfAll, scale: number, about: About) => valueOf<OfAll>(RUN, field, `run.${field}`, "RUN", scale, about);

const AXES: readonly { field: keyof GunPlace; name: string; metres: boolean; swing: string }[] = [
  { field: "right", name: "Right", metres: true, swing: "Sideways" },
  { field: "up", name: "Up", metres: true, swing: "Up and down" },
  { field: "ahead", name: "Ahead", metres: true, swing: "Back at a foot" },
  { field: "yaw", name: "Muzzle left", metres: false, swing: "Muzzle left and right" },
  { field: "pitch", name: "Muzzle up", metres: false, swing: "Muzzle up and down" },
  { field: "roll", name: "Canted left", metres: false, swing: "Rolls" },
];

/** `run.a.`: the first saves had a second way beside this one, and a renamed key loses its saved numbers. */
const OWN_KEY = "run.a";

function holdGroup(id: string, name: string, { place, swing }: RunHold): TunedGroup {
  const key = `${OWN_KEY}.${id}`;
  const path = `RUN.${id}`;
  return {
    id: `run-${id}`,
    name: `Run: ${name}`,
    values: [
      ...AXES.map(({ field, name: axis, metres }) => valueOf(place, field, `${key}.${field}`, `${path}.place`, metres ? 100 : 1, {
        ...(metres ? { ...CENTIMETRES, min: -30, max: 30 } : { ...DEGREES, min: -90, max: 90 }),
        name: axis,
        hint: metres ? "From its place on the aim." : "From the aim.",
      })),
      ...AXES.map(({ field, swing: axis, metres }) => valueOf(swing, field, `${key}.swing.${field}`, `${path}.swing`, metres ? 100 : 1, {
        ...(metres ? { ...CENTIMETRES, min: 0, max: 12 } : { ...DEGREES, min: 0, max: 30 }),
        name: `Swing: ${axis.toLowerCase()}`,
        hint: "With the steps, to each side.",
      })),
    ],
  };
}

const body = (field: "chest" | "sway" | "faces" | "shoulders" | "elbows", about: Pick<About, "name" | "hint" | "min" | "max">) =>
  valueOf<typeof field>(RUN, field, `${OWN_KEY}.${field}`, "RUN", 1, { ...DEGREES, ...about });

export const RUN_TAB: TuningTab = {
  id: "run",
  name: "Run",
  sources: [RUN],
  presets: [],
  groups: [
    {
      id: "run-all",
      name: "Run with a gun",
      values: [
        all("amount", 100, { ...PERCENT, name: "How much of it", hint: "Of everything on this page. 0 is the run from before: the gun held still on the aim.", min: 0, max: 150, before: { beside: "move2.jog", was: 0 } }),
        all("jog", 100, { ...PERCENT, name: "In a jog", hint: "This much of the swing. The barrel stays on the aim.", min: 0, max: 100 }),
      ],
    },
    {
      id: "run-weight",
      name: "Run: weight",
      values: [
        all("push", 100, { ...PERCENT, name: "Push at a foot", hint: "Higher: the gun drops hard at each foot and comes up slowly.", min: 0, max: 45 }),
        all("lag", 100, { ...PERCENT, name: "Gun comes late", hint: "Behind the shoulders, in shares of two steps.", min: 0, max: 25 }),
        all("barrelLag", 100, { ...PERCENT, name: "Barrel comes later", hint: "Behind the gun.", min: 0, max: 25 }),
        all("pace", 1, { name: "Into the run", hint: "Higher: the gun is in its place sooner, and back.", unit: "/s", step: 0.1, min: 0.8, max: 6 }),
        all("settles", 100, { ...PERCENT, name: "Settles", hint: "Lower: it swings past its place at a start and a stop.", min: 30, max: 99 }),
        all("heave", 1000, { name: "Late in a jump", hint: "How far it stays behind for each m/s up or down.", unit: "mm", step: 0.5, min: 0, max: 15 }),
        all("drag", 1, { name: "Late in a turn", hint: "How far the barrel stays behind the mouse.", unit: "", step: 0.1, min: 0, max: 3 }),
        all("level", 100, { ...PERCENT, name: "Level in a look up or down", hint: "From outside: he keeps the gun before his chest.", min: 0, max: 100 }),
        all("sightDrop", 100, { ...PERCENT, name: "Lower with a high sight", hint: "First person: keeps scopes out of the middle.", min: 0, max: 150 }),
      ],
    },
    {
      id: "run-body",
      name: "Run: body",
      values: [
        body("chest", { name: "Chest turns", hint: "Against the hips, with every step. Half of it before your own eyes.", min: 0, max: 35 }),
        body("sway", { name: "Chest tips", hint: "Over the foot that stands.", min: 0, max: 12 }),
        body("faces", { name: "Chest faces", hint: "Its middle: + to the left of the way he runs.", min: -30, max: 30 }),
        body("shoulders", { name: "Shoulders reach", hint: "Each goes forward and back.", min: 0, max: 20 }),
        body("elbows", { name: "Elbows work", hint: "Out and in with the steps.", min: 0, max: 40 }),
      ],
    },
    holdGroup("long.own", "long guns, first person", RUN.long.own),
    holdGroup("long.seen", "long guns, from outside", RUN.long.seen),
    holdGroup("pistol.own", "pistols, first person", RUN.pistol.own),
    holdGroup("pistol.seen", "pistols, from outside", RUN.pistol.seen),
  ],
};
