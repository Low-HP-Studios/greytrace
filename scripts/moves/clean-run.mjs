// The hand that plays the clean runs: for make-clean-runs.mjs, and for the test that plays the kept one again.
import { playMap } from "../../tests/moves-player.mjs";
import { INLET_FAST, STANDPIPE_ROUTE } from "../../tests/moves-routes.mjs";

const ROUTES = { inlet: INLET_FAST, standpipe: STANDPIPE_ROUTE };
/** Presses a little early or late, a look a little off, and a view that turns as fast as a wrist. */
const HAND = { press: 0.012, look: 0.8, turn: 420 };

/** The same seed gives the same run, to the tick. */
export const playCleanly = (map, seed) => playMap(map, ROUTES[map.id], { seed, hand: HAND, maxS: 60, tries: 1 });
export const roundSplits = (splits) => splits.map((s) => Math.round(s * 1000) / 1000);
