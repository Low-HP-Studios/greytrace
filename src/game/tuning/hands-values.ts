import { AIM_HELP } from "../../sim/aim/aim-help";
import { FEEL_GROUPS, FEEL_SOURCES } from "../feel/feel-values";
import { handSettings } from "../input/hand-settings";
import { PAD } from "../input/pad/pad-numbers";
import { DEFAULT_PAD_SETTINGS } from "../input/pad/pad-settings";
import { TOUCH_GROUPS, TOUCH_SOURCES } from "./touch-values";
import type { TunedValue, TuningTab } from "./values";

/** The Hands tab: how a controller answers. What the player sets himself is in the settings, not here. */

type About = Omit<TunedValue, "key" | "get" | "set" | "code">;

/** Makes the values of one list of numbers: a field of it, shown `scale` times as large. */
const valuesOf = <K extends string>(live: Record<K, number>, prefix: string, place: string) =>
  (field: K, scale: number, about: About): TunedValue => ({
    ...about,
    key: `${prefix}.${field}`,
    code: {
      at: `${place}.${field}`,
      text: () => `${field}: ${Number(live[field].toFixed(4))}`,
    },
    get: () => live[field] * scale,
    set: (value) => {
      live[field] = value / scale;
    },
  });

const pad = valuesOf<keyof typeof PAD>(PAD, "pad", "src/game/input/pad/pad-numbers.ts: PAD");
const aim = valuesOf<keyof typeof AIM_HELP>(AIM_HELP, "aim", "src/sim/aim/aim-help.ts: AIM_HELP");

const PERCENT = { unit: "%", step: 1 } as const;
const DEGREES = { unit: "°", step: 1 } as const;
const MILLISECONDS = { unit: "ms", step: 1 } as const;

/** What he plays with that is not a start value: the Controller tab holds it, and here it can be read off for the code. */
function tellOwnSettings(): string {
  const { pad } = handSettings;
  const own = (Object.keys(DEFAULT_PAD_SETTINGS) as (keyof typeof DEFAULT_PAD_SETTINGS)[])
    .filter((key) => typeof pad[key] !== "object" && pad[key] !== DEFAULT_PAD_SETTINGS[key])
    .map((key) => `${key}: ${JSON.stringify(pad[key])}, not ${JSON.stringify(DEFAULT_PAD_SETTINGS[key])}`);
  return own.length === 0
    ? "all of the Controller tab as it starts"
    : `${own.join("; ")} (start values: DEFAULT_PAD_SETTINGS in src/game/input/pad/pad-settings.ts)`;
}

export const HANDS_TAB: TuningTab = {
  id: "hands",
  name: "Hands",
  sources: [PAD, AIM_HELP, ...FEEL_SOURCES, ...TOUCH_SOURCES],
  presets: [],
  groups: [
    {
      id: "pad-look",
      name: "Controller: looking",
      live: tellOwnSettings,
      values: [
        pad("lookOuter", 100, { ...PERCENT, name: "Full turn before the rim", hint: "The last bit of the right stick that already counts as full.", min: 0, max: 20 }),
        pad("curveFine", 1, { name: "Curve: Fine", hint: "Higher: slower near the middle of the stick.", unit: "", step: 0.05, min: 1, max: 4 }),
        pad("curveNormal", 1, { name: "Curve: Normal", hint: "The start value of Stick feel.", unit: "", step: 0.05, min: 1, max: 4 }),
        pad("curveQuick", 1, { name: "Curve: Quick", hint: "Closer to the way of the thumb.", unit: "", step: 0.05, min: 1, max: 4 }),
        pad("curveStraight", 1, { name: "Curve: Straight", hint: "1: half the way is half the speed.", unit: "", step: 0.05, min: 1, max: 4 }),
      ],
    },
    {
      id: "pad-move",
      name: "Controller: moving",
      values: [
        pad("moveFull", 100, { ...PERCENT, name: "Full jog from", hint: "How far the left stick has to go for the whole speed.", min: 50, max: 100 }),
        pad("movePushFrom", 100, { ...PERCENT, name: "Slowest walk", hint: "Share of the jog just outside the dead zone.", min: 5, max: 60 }),
        pad("sprintIn", 1, { ...DEGREES, name: "Sprint: starts within", hint: "How far from straight ahead the stick may be. The run itself ends at about 51.", min: 10, max: 51 }),
        pad("sprintOut", 1, { ...DEGREES, name: "Sprint: ends past", hint: "Past this the sprint is over.", min: 51, max: 90 }),
        pad("sprintPush", 100, { ...PERCENT, name: "Sprint: least push", hint: "With the stick further back than this it ends.", min: 10, max: 100 }),
        pad("sprintLostMs", 1, { ...MILLISECONDS, name: "Sprint: grace", hint: "So long the stick may be off its way.", min: 0, max: 500 }),
        pad("sprintFullPush", 100, { ...PERCENT, name: "Sprint at full push from", hint: "Only with \"Sprint: at full push\".", min: 50, max: 100 }),
        pad("freshTurn", 1, { ...DEGREES, name: "New direction: turn", hint: "In the air the stick has to swing at least so far to turn the jump.", min: 5, max: 90 }),
        pad("freshRestTurn", 1, { ...DEGREES, name: "New direction: rest", hint: "It counts as at rest while it moves less than this.", min: 1, max: 30 }),
        pad("freshRestMs", 1, { ...MILLISECONDS, name: "New direction: time", hint: "It has to rest so long before it counts.", min: 0, max: 100 }),
      ],
    },
    {
      id: "pad-buttons",
      name: "Controller: buttons",
      values: [
        pad("triggerOn", 100, { ...PERCENT, name: "Trigger fires at", hint: "How far fire and aim have to be pulled.", min: 5, max: 95 }),
        pad("triggerOff", 100, { ...PERCENT, name: "Trigger lets go at", hint: "Below the one above, or it flutters.", min: 1, max: 90 }),
        pad("buttonOn", 100, { ...PERCENT, name: "Button counts at", hint: "For controllers whose buttons have a way.", min: 5, max: 95 }),
        pad("buttonOff", 100, { ...PERCENT, name: "Button lets go at", hint: "Below the one above, or it flutters.", min: 1, max: 90 }),
        pad("unarmHoldMs", 1, { ...MILLISECONDS, name: "Hold for empty hands", hint: "How long the button for the other gun is held.", min: 100, max: 1500 }),
      ],
    },
    {
      id: "pad-beside",
      name: "Controller: beside another one or the mouse",
      values: [
        pad("takeStick", 100, { ...PERCENT, name: "Take over: stick", hint: "A second controller takes the game with a stick pushed this far, or a button.", min: 20, max: 100 }),
        pad("keepStick", 100, { ...PERCENT, name: "Keep: stick", hint: "With a stick this far out yours keeps the game. Below the one above.", min: 10, max: 90 }),
        pad("takeRestMs", 1, { ...MILLISECONDS, name: "Take over: rest", hint: "Yours has to rest so long before another one can take the game.", min: 0, max: 3000 }),
        pad("takeWaitMs", 1, { ...MILLISECONDS, name: "Take over: wait", hint: "So long yours can still answer. It keeps out a copy that is faster now and then.", min: 0, max: 500 }),
        pad("besideMouseMs", 1, { ...MILLISECONDS, name: "Beside the mouse", hint: "So long after real use the sticks still count while the mouse plays.", min: 100, max: 5000 }),
      ],
    },
    {
      id: "pad-menus",
      name: "Controller: menus",
      values: [
        pad("menuOn", 100, { ...PERCENT, name: "Stick steps at", hint: "How far the stick goes for one step.", min: 20, max: 95 }),
        pad("menuOff", 100, { ...PERCENT, name: "Stick is back at", hint: "Below the one above.", min: 10, max: 90 }),
        pad("repeatFirstMs", 1, { ...MILLISECONDS, name: "Held: first wait", hint: "Before a held direction goes on by itself.", min: 100, max: 1500 }),
        pad("repeatMs", 1, { ...MILLISECONDS, name: "Held: step", hint: "From one step to the next.", min: 30, max: 600 }),
        pad("sliderFastAfterMs", 1, { ...MILLISECONDS, name: "Slider: fast after", hint: "Held so long, a slider goes faster.", min: 200, max: 4000 }),
        pad("sliderFast", 1, { name: "Slider: fast steps", hint: "So many steps at once.", unit: "", step: 1, min: 1, max: 20 }),
        pad("modelTurn", 1, { name: "3D view: turn", hint: "How fast the right stick turns the gun or the body.", unit: "°/s", step: 5, min: 20, max: 600 }),
        pad("modelZoom", 1, { name: "3D view: zoom", hint: "How fast the triggers zoom.", unit: "/s", step: 0.1, min: 0.2, max: 6 }),
        pad("scrollSpeed", 1, { name: "Scrolling", hint: "How fast the right stick moves a long page.", unit: "px/s", step: 10, min: 100, max: 4000 }),
      ],
    },
    {
      id: "aim-strength",
      name: "Aim assist: controller and touch",
      values: [
        aim("light", 100, { ...PERCENT, name: "Light", hint: "What the word stands for, of everything below.", min: 0, max: 100 }),
        aim("standard", 100, { ...PERCENT, name: "Standard", hint: "The start value on a controller.", min: 0, max: 100 }),
        aim("strong", 100, { ...PERCENT, name: "Strong", hint: "All of it.", min: 0, max: 100 }),
        aim("slow", 100, { ...PERCENT, name: "Slows by", hint: "So much of your turn is taken off right on a target.", min: 0, max: 95 }),
        aim("follow", 100, { ...PERCENT, name: "Follows by", hint: "So much of the target's way is added, while you turn yourself.", min: 0, max: 100 }),
        aim("bend", 100, { ...PERCENT, name: "Leads onto him by", hint: "Only while the sight comes up and you already turn toward him.", min: 0, max: 100 }),
      ],
    },
    {
      id: "aim-where",
      name: "Aim assist: where",
      values: [
        aim("edge", 1, { ...DEGREES, step: 0.1, name: "Begins beside the body", hint: "So far outside of him, as you see it on screen.", min: 0.1, max: 5 }),
        aim("bendEdge", 1, { ...DEGREES, step: 0.1, name: "Leads from", hint: "The same while the sight comes up.", min: 0.5, max: 8 }),
        aim("nearTo", 1, { name: "Close targets get less", hint: "Nearer than this. They are large already.", unit: "m", step: 0.5, min: 1, max: 40 }),
        aim("nearLeast", 100, { ...PERCENT, name: "Left right before you", hint: "Of all the help, at no distance.", min: 0, max: 100 }),
        aim("goneAt", 1, { name: "Gone at", hint: "This many times the gun's best distance. It fades from there on.", unit: "x", step: 0.05, min: 1.1, max: 4 }),
        aim("droneSlow", 100, { ...PERCENT, name: "Slows on drones", hint: "They are small and quick: slowed, you lose them.", min: 0, max: 100 }),
        aim("scoped", 100, { ...PERCENT, name: "Slows in a scope", hint: "Of what it does without, from 3x on.", min: 0, max: 100 }),
        aim("scopedFollow", 100, { ...PERCENT, name: "Follows in a scope", hint: "Of what it does without, from 3x on.", min: 0, max: 100 }),
        aim("scopeUp", 100, { ...PERCENT, name: "Scope counts from", hint: "How far it is up by then.", min: 0, max: 95 }),
      ],
    },
    {
      id: "aim-when",
      name: "Aim assist: when",
      values: [
        aim("lateS", 1000, { ...MILLISECONDS, step: 5, name: "Follows late by", hint: "A person needs time to see a turn. Lower feels sticky.", min: 10, max: 400 }),
        aim("comeS", 1000, { ...MILLISECONDS, step: 5, name: "Comes on over", hint: "When somebody steps into sight.", min: 10, max: 600 }),
        aim("kickS", 1000, { ...MILLISECONDS, step: 5, name: "Leaves the pull down alone", hint: "So long after a shot a pull against the recoil is not slowed.", min: 0, max: 600 }),
        aim("gapS", 1000, { ...MILLISECONDS, step: 1, name: "Makes up for gaps", hint: "A thumb on the glass is not heard of in every frame. Up to this it counts.", min: 1, max: 100 }),
        aim("passFrom", 1, { name: "Sweeps: slows less from", hint: "A quick turn goes past a target and does not stick to it.", unit: "°/s", step: 5, min: 10, max: 230 }),
        aim("passTo", 1, { name: "Sweeps: not at all from", hint: "Faster than this it never slows.", unit: "°/s", step: 5, min: 235, max: 900 }),
      ],
    },
    ...FEEL_GROUPS,
    ...TOUCH_GROUPS,
  ],
};
