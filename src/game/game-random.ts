import type { RandomSource } from "../sim/contracts";

/** What the game uses where no other source is given. Math.random is looked up on every call. */
export const gameRandom: RandomSource = () => Math.random();
