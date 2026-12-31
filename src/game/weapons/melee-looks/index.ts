import type { SkinKillSoundId } from "../../audio/kill-sounds";
import type { FinishId } from "../finishes/catalog";
import { look as fantail } from "./fantail";
import { look as rigger } from "./rigger";

/**
 * What can be in the right hand in place of the bare fist. A look over the rules of the punch and nothing
 * else: damage, reach and times are the punch's, so none of its numbers are ever named here.
 *
 * Everything is in the knife's own frame, metres: the middle of the grip at the origin, +X its left flat,
 * +Y the spine (the edge looks down), +Z the tip. The models come from scripts/blender/make_knife.py, the
 * holds from make_knife_grips.py (read them through `holds.ts`), the pictures from scripts/weapons/make-melee-pictures.cjs.
 * No three.js: tests, settings and menus read this file.
 */

export type Place = readonly [x: number, y: number, z: number];

export type MeleeLookId = "rigger" | "fantail";

/** The hand's fixed poses on a knife: what they are is told in `holds.ts`. */
export const MELEE_HOLDS = ["fist", "reverse", "axle", "axleReverse", "roll"] as const;
export type MeleeHold = (typeof MELEE_HOLDS)[number];

/** Where the knife is before the player's own eyes: metres from the camera, and the ways its blade and its spine look. [right, up, back] */
export type MeleeRest = { at: Place; blade: Place; spine: Place };

export type MeleeLook = {
  id: MeleeLookId;
  name: string;
  /** The gun collection it belongs to. */
  collection: FinishId;
  /** What it is, for the menu. */
  line: string;
  model: string;
  /** Still pictures: the whole knife for a tile, and the outline for the HUD. */
  picture: string;
  mark: string;
  /** For the outline: where the front of its collar is ahead of the middle of the grip, metres, and how far it leans (metres back for one up). */
  collar: { at: number; leans: number };
  /** What its kills sound like, for whoever wants skins to have a sound of their own. */
  killSound: SkinKillSoundId;
  /** The hold it is carried in when nothing goes on. */
  carried: Extract<MeleeHold, "fist" | "reverse">;
  /** Empties of the model. `ring` hangs on the shackle and goes with it. */
  sockets: Record<"ring" | "edgeHeel" | "edgeEnd" | "tip", { node: string; at: Place }>;
  /**
   * The finger ring, a part that turns about its own +Y (the pin). Inside the hole, half of it, is room for the finger: the
   * knife spins about its own +X through `sockets.ring`. `turns`: this many degrees to each side before it meets the grip; 0: it is fixed.
   */
  ring: { node: string; hole: number; turns: number };
  /**
   * Boards that stand open over the back, each on a pin of its own (the origin of its node). They are built shut; `readFan` says how far
   * they are turned about their own +X. At every opening from 0 to 2 they are free of the claw, of each other and of both hands.
   */
  fan?: {
    /** Degrees at rest and wide open. */
    boards: readonly { node: string; rest: number; wide: number }[];
    /** How bright the slot between them is at least: shut, at rest and wide. */
    light: { shut: number; rest: number; wide: number };
  };
  /** The bars that count the hits, the first one next to the hand, and the slot that is lit by a kill alone. */
  light: {
    bars: readonly string[];
    slot: string;
    /** How bright a bar is that waits, one that counts a hit, and all of it at a kill. */
    rest: number;
    lit: number;
    flash: number;
    /** A kill runs from bar to bar to the slot, stays, and goes out, ms. */
    apartMs: number;
    holdMs: number;
    outMs: number;
  };
  /** A place in the picture for each hold, by body (characters.ts): there the wrist is bent by 24 degrees at the most. */
  rest: Record<string, Record<MeleeHold, MeleeRest>>;
};

export const MELEE_LOOKS: readonly MeleeLook[] = [rigger, fantail];

/** A saved choice: anything unknown is the bare fist. */
export function getMeleeLook(id: unknown): MeleeLook | null {
  return MELEE_LOOKS.find((look) => look.id === id) ?? null;
}

/** How far a fan is open: shut on a catch and at a hit, as it stands at rest, and wide in a fast turn. In between is in between. */
export const FAN_OPEN = { shut: 0, rest: 1, wide: 2 } as const;

const between = (shut: number, rest: number, wide: number, opening: number) =>
  opening <= FAN_OPEN.rest ? shut + (rest - shut) * Math.max(0, opening) : rest + (wide - rest) * Math.min(1, opening - FAN_OPEN.rest);

/** For an opening (`FAN_OPEN`): how far each board is turned about its own +X, radians, into `out`. Gives how bright the slot is at least. */
export function readFan({ boards, light }: NonNullable<MeleeLook["fan"]>, opening: number, out: number[]): number {
  for (let i = 0; i < boards.length; i += 1) out[i] = -between(0, boards[i].rest, boards[i].wide, opening) * Math.PI / 180;
  return between(light.shut, light.rest, light.wide, opening);
}

/** The clap of a fan at a hit or a catch: shut at once, a moment so, then it springs open a little past its rest and settles there, ms. */
const CLAP = { shutMs: 35, stayMs: 45, openMs: 260, past: 0.35 };
export const FAN_CLAP_MS = CLAP.shutMs + CLAP.stayMs + CLAP.openMs;

/** How far a fan is open so long after it clapped; `from`: how far it was open before. */
export function clapFan(sinceMs: number, from: number = FAN_OPEN.rest): number {
  if (sinceMs < CLAP.shutMs) return from * (1 - Math.max(0, sinceMs) / CLAP.shutMs);
  const t = Math.min(1, Math.max(0, sinceMs - CLAP.shutMs - CLAP.stayMs) / CLAP.openMs);
  const eased = 1 - (1 - t) ** 3;
  return FAN_OPEN.rest * eased + CLAP.past * Math.sin(Math.PI * t) * t;
}

/**
 * How bright each bar and, last, the slot is. `hits`: how many bars count one. `sinceKillMs`: null without a kill.
 * After it the bars wait again. Writes into `out`, one longer than there are bars.
 */
export function readLights({ bars, rest, lit, flash, apartMs, holdMs, outMs }: MeleeLook["light"], hits: number, sinceKillMs: number | null, out: number[]): number[] {
  for (let i = 0; i <= bars.length; i += 1) {
    const waits = i < bars.length ? (i < hits ? lit : rest) : 0;
    out[i] = waits;
    if (sinceKillMs === null || sinceKillMs < i * apartMs) continue;
    const over = sinceKillMs - bars.length * apartMs - holdMs;
    const after = i < bars.length ? rest : 0;
    out[i] = over <= 0 ? flash : over >= outMs ? after : after + (flash - after) * (1 - over / outMs) ** 2;
  }
  return out;
}
