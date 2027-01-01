import type { MovementMapId } from "../../sim/maps/moves/movement-map";
import type { HandAction } from "../input/actions";
import type { ControlBindings } from "../types";

/**
 * The move a leg asks for, in a line on the screen. `[jump]` is drawn as the player's own key or button.
 * In the order of the checkpoints: the first one is for the way from the start to the next one.
 */
export type LegTip = Readonly<{
  text: string;
  /** With a thumb on a stick, where the other text does not fit. */
  stick?: string;
  touch?: string;
}>;

export const LEG_TIPS: Readonly<Record<MovementMapId, readonly LegTip[]>> = {
  inlet: [
    { text: "Hold [sprint] to sprint. [jump] jumps over the gaps.", stick: "[sprint] to sprint. [jump] jumps over the gaps.", touch: "Push the stick far up to sprint. [jump] over the gaps." },
    { text: "Jump over the low wall with [jump], then up the ramp.", touch: "[jump] over the low wall, then up the ramp." },
    { text: "Hold [crouch] down the slope: you slide under the bar." },
    { text: "Jump from stone to stone, a little left, a little right." },
    { text: "Jump at the block and keep [moveForward] held: you pull yourself up.", stick: "Jump at the block and keep pushing: you pull yourself up." },
  ],
  standpipe: [
    { text: "Sprint, slide with [crouch], and jump out of the slide at the edge." },
    { text: "Sprint, jump at the thin wall, and [jump] again as you come over its top." },
    { text: "Jump at the yellow wall, and [jump] again as you touch it. Hold [crouch] to go higher." },
    { text: "From post to post without a stop: [jump] as you land." },
    { text: "Jump past the right end of the wall, then turn left in the air, through the opening behind it." },
    { text: "Run at the wall, jump, and keep [moveForward] held: you run up it.", stick: "Run at the wall, jump, and keep pushing: you run up it." },
    { text: "Slide under the bar with [crouch], and jump out of the slide at the edge." },
    { text: "Three jumps: at the thin wall, over its top, and off the yellow wall." },
  ],
};

/** How often he falls on a leg before he is told what it asks for. */
const FALLS_FOR_A_TIP = 2;

/** On the easy map everybody is told until he has been to the end once; elsewhere, and later, only who keeps falling. */
export const wantsTip = (isEasy: boolean, hasFinished: boolean, fallsHere: number) => (isEasy && !hasFinished) || fallsHere >= FALLS_FOR_A_TIP;

/** What a tip can name. Only keys have `moveForward`: a stick is pushed. */
export type TipAction = (HandAction & keyof ControlBindings) | "moveForward";
export type TipPart = string | { action: TipAction };

/** "[jump] over it" as its parts. */
export const tipParts = (text: string): TipPart[] =>
  text.split(/(\[\w+\])/).filter((part) => part !== "").map((part) => (part[0] === "[" ? { action: part.slice(1, -1) as TipAction } : part));
