import { FLINCH } from "../melee/flinch-data";
import { type FistRowId, type KnifeRowId, MELEE, type MeleeRow, type MeleeTimes } from "../melee/melee-data";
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

function rowValues(id: FistRowId): TunedValue[] {
  const one = (field: keyof MeleeRow, scale: number, about: About) =>
    valueOf<keyof MeleeRow>(MELEE[id], field, `melee.${id}.${field}`, `MELEE.${id}`, scale, about);
  const flies = id === "flying" || id === "flyingHeavy";
  const values = [
    one("head", 1, { ...DAMAGE, name: "Damage: head", hint: "A target has 100." }),
    one("body", 1, { ...DAMAGE, name: "Damage: body", hint: "Chest, stomach and arms." }),
    one("leg", 1, { ...DAMAGE, name: "Damage: leg", hint: "Less than the body." }),
    one("reach", 100, {
      name: "Reach", hint: `From your eyes to the front of the fist. The arm you see gets as far as ${flies ? 120 : 105} cm.`, unit: "cm", min: 60, max: 300, step: 5,
    }),
    one("landMs", 1, { ...TIME, name: "Lands after", hint: "From the press to the hit, if it does not wait.", min: 30, max: 600 }),
    one("openMs", 1, {
      ...TIME, name: "Can still hit for", hint: "For this long after that the fist takes somebody who comes into it.", min: 0, max: 200,
    }),
    one("wholeMs", 1, { ...TIME, name: "Whole time", hint: "Until the hand is back. A reload that was cut starts then.", min: 200, max: 1500 }),
    one("nextMs", 1, {
      ...TIME, name: flies ? "Next punch after" : "Next one after", hint: "From press to press, also with the button held.", min: 200, max: 2000,
    }),
  ];
  // Beside a gun none is heavy.
  if (id === "punch" || id === "flying") {
    values.push(one("fireMs", 1, { ...TIME, name: "Gun fires again after", hint: "With a gun in your hand. A click before that waits.", min: 0, max: 1500 }));
  }
  return values;
}

/** Times of its own, also under a save from before it had them: the fist's, which it went by then, were too fast to follow. */
const knifeValues = (id: KnifeRowId): TunedValue[] => {
  const one = (field: keyof MeleeTimes, about: Omit<About, "unit" | "step">) =>
    valueOf<keyof MeleeTimes>(MELEE[id], field, `melee.${id}.${field}`, `MELEE.${id}`, 1, { ...TIME, ...about });
  return [
    one("landMs", { name: "Lands after", hint: "From the press to the hit. More, and you see the hand draw back. The damage is the fist's.", min: 30, max: 900 }),
    one("openMs", { name: "Can still hit for", hint: "For this long after that the knife takes somebody who comes into it.", min: 0, max: 200 }),
    one("wholeMs", { name: "Whole time", hint: "Until the hand is back at rest.", min: 200, max: 2000 }),
    one("nextMs", { name: "Next one after", hint: "From press to press, also with the button held.", min: 200, max: 2500 }),
  ];
};

type FistField = "fist" | "forgives" | "below" | "sweep" | "waitMs" | "stepIn" | "heavyStepIn" | "viewPush";
/** One of the numbers that hold for every punch. */
const fistValue = (field: FistField, scale: number, about: About): TunedValue =>
  valueOf<FistField>(MELEE, field, `melee.${field}`, "MELEE", scale, about);
/** A save with a punch in it and without these is from before a fist waited, stepped or looked below. */
const NOT_YET = { before: { beside: "melee.fist", was: 0 } } as const;

export const MELEE_TAB: TuningTab = {
  id: "melee",
  name: "Melee",
  sources: [MELEE, MELEE.punch, MELEE.knife, MELEE.knifeHeavy, MELEE.heavy, MELEE.flying, MELEE.flyingHeavy, FLINCH],
  presets: [],
  groups: [
    { id: "melee-punch", name: "Light: left click, melee key", values: rowValues("punch") },
    { id: "melee-knife", name: "Knife: left click, on the ground", values: knifeValues("knife") },
    { id: "melee-knife-heavy", name: "Knife: right click, on the ground", values: knifeValues("knifeHeavy") },
    { id: "melee-heavy", name: "Heavy: right click, empty hands", values: rowValues("heavy") },
    { id: "melee-flying", name: "Light in the air", values: rowValues("flying") },
    { id: "melee-flying-heavy", name: "Heavy in the air", values: rowValues("flyingHeavy") },
    {
      id: "melee-near",
      name: "Getting there",
      values: [
        fistValue("waitMs", 1, {
          ...NOT_YET, name: "Waits up to", hint: "While you close in on somebody near your crosshair the fist stays drawn back. 0 is never.",
          unit: "ms", min: 0, max: 300, step: 10,
        }),
        fistValue("stepIn", 100, {
          ...NOT_YET, name: "Step in: light", hint: "You go this far toward somebody just out of reach. Never off an edge, never faster after it. 0 is no step.",
          unit: "cm", min: 0, max: 150, step: 5,
        }),
        fistValue("heavyStepIn", 100, {
          ...NOT_YET, name: "Step in: heavy", hint: "The same for the heavy one.", unit: "cm", min: 0, max: 200, step: 5,
        }),
        fistValue("below", 100, {
          ...NOT_YET, name: "In the air: below the aim", hint: "A punch in a jump also takes somebody this far under your crosshair.", unit: "cm", min: 0, max: 80, step: 5,
        }),
        fistValue("sweep", 1, {
          ...NOT_YET, name: "Knife: beside the aim", hint: "On the ground a knife goes across and also takes somebody this far to either side of your crosshair.", unit: "°", min: 0, max: 20, step: 1,
        }),
      ],
    },
    {
      id: "melee-fist",
      name: "The fist",
      values: [
        fistValue("fist", 100, {
          name: "Half as wide as", hint: "How big the fist is that has to touch somebody.", unit: "cm", min: 1, max: 30, step: 0.5,
        }),
        fistValue("forgives", 100, {
          name: "Forgives", hint: "This much on top, all round. It never makes the fist longer.", unit: "cm", min: 0, max: 30, step: 0.5,
        }),
        fistValue("viewPush", 1, {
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
