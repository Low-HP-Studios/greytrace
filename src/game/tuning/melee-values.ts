import { FLINCH } from "../melee/flinch-data";
import { MELEE, type MeleeKind, type MeleeRow } from "../melee/melee-data";
import type { TunedValue, TuningTab } from "./values";

/** The Melee tab: what a punch does, where it gets to and how long it takes (melee/melee-data.ts). */

type About = Omit<TunedValue, "key" | "get" | "set" | "code" | "name"> & { name: string };
const FILE = "src/game/melee/melee-data.ts";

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

const DAMAGE = { unit: "", min: 0, max: 150, step: 1 } as const;
const TIME = { unit: "ms", step: 10 } as const;

function rowValues(kind: MeleeKind): TunedValue[] {
  const one = (field: keyof MeleeRow, scale: number, about: About) =>
    valueOf<keyof MeleeRow>(MELEE[kind], field, `melee.${kind}.${field}`, `MELEE.${kind}`, scale, about);
  const flies = kind === "flying";
  return [
    one("head", 1, { ...DAMAGE, name: "Damage: head", hint: "A target has 100." }),
    one("body", 1, { ...DAMAGE, name: "Damage: body", hint: "Chest, stomach and arms." }),
    one("leg", 1, { ...DAMAGE, name: "Damage: leg", hint: "Less than the body." }),
    one("reach", 100, {
      name: "Reach", hint: `From your eyes to the front of the fist. The arm you see gets as far as ${flies ? 120 : 105} cm.`, unit: "cm", min: 60, max: 300, step: 5,
    }),
    one("landMs", 1, { ...TIME, name: "Lands after", hint: "From the press to the hit.", min: 30, max: 400 }),
    one("openMs", 1, {
      ...TIME, name: "Can still hit for", hint: "For this long after that the fist takes somebody who comes into it.", min: 0, max: 200,
    }),
    one("wholeMs", 1, { ...TIME, name: "Whole time", hint: "Until the hand is back. A reload that was cut starts then.", min: 200, max: 1500 }),
    one("nextMs", 1, {
      ...TIME, name: flies ? "Next punch after" : "Next one after", hint: "From press to press, also with the button held.", min: 200, max: 2000,
    }),
    one("fireMs", 1, { ...TIME, name: "Gun fires again after", hint: "With a gun in your hand. A click before that waits.", min: 0, max: 1500 }),
  ];
}

export const MELEE_TAB: TuningTab = {
  id: "melee",
  name: "Melee",
  sources: [MELEE, MELEE.punch, MELEE.flying, FLINCH],
  presets: [],
  groups: [
    { id: "melee-punch", name: "Punch", values: rowValues("punch") },
    { id: "melee-flying", name: "Punch in the air", values: rowValues("flying") },
    {
      id: "melee-fist",
      name: "The fist",
      values: [
        valueOf<"fist" | "forgives">(MELEE, "fist", "melee.fist", "MELEE", 100, {
          name: "Half as wide as", hint: "How big the fist is that has to touch somebody.", unit: "cm", min: 1, max: 30, step: 0.5,
        }),
        valueOf<"fist" | "forgives">(MELEE, "forgives", "melee.forgives", "MELEE", 100, {
          name: "Forgives", hint: "This much on top, all round. It never makes the fist longer.", unit: "cm", min: 0, max: 30, step: 0.5,
        }),
        valueOf<"fist" | "forgives" | "viewPush">(MELEE, "viewPush", "melee.viewPush", "MELEE", 1, {
          name: "View nods at a hit", hint: "A short push of the picture. Your aim stays where it is. 0 is none.", unit: "°", min: 0, max: 2, step: 0.1,
        }),
        {
          key: "melee.flinch", name: "Flinch", hint: "How far a dummy or a bot gives way when your fist or your knife lands. 0 is not at all.",
          unit: "%", min: 0, max: 200, step: 5,
          code: { at: "src/game/melee/flinch-data.ts: FLINCH.amount", text: () => `amount: ${Number(FLINCH.amount.toFixed(4))}` },
          // A save with a punch in it and without this is from before anybody flinched.
          before: { beside: "melee.fist", was: 0 },
          get: () => FLINCH.amount * 100,
          set: (value) => {
            FLINCH.amount = value / 100;
          },
        },
      ],
    },
  ],
};
