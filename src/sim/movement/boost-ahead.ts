import { TICK_HZ } from "../tick";
import { canJump, createInput, createState, NEVER, speedOf, within, type MoveInput, type MoveState } from "./state";
import { stepMovement } from "./step";
import { MOVE } from "./tuning";
import type { MoveWorld } from "./world";

const TICK_S = 1 / TICK_HZ;
/** A rise higher than this over the feet takes longer than anybody looks ahead (metres). */
const HIGHEST = 3;
/** What is no further along than he gets in the time, and this. */
const ROOM = 1.5;

type Plain = Record<string, number | boolean | string>;

/** Plain values of `from` into `to`, one object deep: both are made by `createState`, so nothing is made here. */
function copyState(to: MoveState, from: MoveState) {
  copyPlain(to as unknown as Plain, from as unknown as Plain, KEYS);
  for (const part of PARTS) copyPlain(to[part] as unknown as Plain, from[part] as unknown as Plain, PART_KEYS[part]);
  for (let i = 0; i < from.usedCount; i += 1) copyPlain(to.used[i], from.used[i], USED_KEYS);
}

function copyPlain(to: Plain, from: Plain, keys: readonly string[]) {
  for (let i = 0; i < keys.length; i += 1) to[keys[i]] = from[keys[i]];
}

const PARTS = ["slide", "wall", "over", "stepIn"] as const;
const SAMPLE = createState();
const KEYS = Object.keys(SAMPLE).filter((key) => typeof SAMPLE[key as keyof MoveState] !== "object");
const PART_KEYS = Object.fromEntries(PARTS.map((part) => [part, Object.keys(SAMPLE[part])])) as Record<(typeof PARTS)[number], string[]>;
const USED_KEYS = Object.keys(SAMPLE.used[0]);

/**
 * When he comes onto the top he is on his way to, so that a sign can say when to
 * press jump again. It is no guess beside the rules but the rules themselves: a
 * copy of his state goes on with the keys as they are now, until the boost opens.
 * So it is right to the tick while the keys and the view stay, and every frame
 * looks again. He has to be in the air by a jump, at a wall or on his way over.
 */
export class BoostAhead {
  /** He comes up then and jump throws him on (seconds on the clock of the state), or NEVER. */
  upAt = NEVER;
  /** Jump was pressed in time for it already. */
  pressed = false;
  private readonly ahead = createState();
  private readonly keys = createInput();

  /** `seconds`: how far ahead. `jumps`: he is still on foot, and it is asked what a jump in this moment would bring. */
  look(world: MoveWorld, state: MoveState, input: MoveInput, seconds: number, jumps = false) {
    this.upAt = NEVER;
    this.pressed = false;
    const { mode, over } = state;
    // Up already: a late press still counts for a moment.
    if (over.upAt !== NEVER && within(state, over.upAt, MOVE.ledgeLateS)) {
      if (mode !== "wall" && canJump(world, state)) this.upAt = over.upAt;
      return;
    }
    const comes = jumps
      ? (mode === "ground" && state.sprinting) || mode === "slide"
      : mode === "over" || ((mode === "air" || mode === "wall") && state.climbs);
    if (!comes || (mode !== "over" && !isNearSomething(world, state, seconds))) return;
    const { ahead, keys } = this;
    copyState(ahead, state);
    ahead.over.upAt = NEVER;
    Object.assign(keys, input);
    keys.jumpPresses = keys.crouchPresses = keys.togglePresses = keys.movePresses = keys.flicks = 0;
    keys.wheelNotches = keys.wheelX = keys.wheelY = 0;
    if (jumps) {
      keys.jumpPresses = 1;
      keys.jumpAt = state.t + TICK_S;
    }
    const { events } = ahead;
    for (let left = seconds; left > 0; left -= TICK_S) {
      events.count = 0;
      stepMovement(world, ahead, keys, TICK_S);
      keys.jumpPresses = 0;
      if (ahead.over.upAt !== NEVER) {
        if (canJump(world, ahead)) this.upAt = ahead.over.upAt;
        return;
      }
      for (let i = 0; i < events.count; i += 1) {
        if (events.items[i].type !== "jumped" || !events.items[i].boosted) continue;
        this.upAt = ahead.t;
        this.pressed = true;
        return;
      }
      // Down again, or no jump was to be had.
      if (ahead.mode === "ground" || ahead.mode === "slide") return;
    }
  }
}

/** Something high enough for a boost lies near his way. Most jumps are over open ground, and cost nothing more than this. */
function isNearSomething(world: MoveWorld, state: MoveState, seconds: number): boolean {
  const { boxes } = world;
  const reach = Math.max(speedOf(state), state.faceV * (within(state, state.faceAt, MOVE.faceS) ? 1 : 0)) * seconds + ROOM;
  const low = state.lastGroundY + MOVE.ledgeFrom - 1e-6;
  for (let i = 0; i < boxes.length; i += 1) {
    const box = boxes[i];
    if (box.maxY < low || box.maxY > state.y + HIGHEST) continue;
    if (state.x + reach > box.minX && state.x - reach < box.maxX && state.z + reach > box.minZ && state.z - reach < box.maxZ) return true;
  }
  return false;
}
