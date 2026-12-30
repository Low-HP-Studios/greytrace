// A made-up glass for the tests of play by touch: fingers with times, the real hands and the real movement, no page.
import { loadModule } from "../scripts/load-module.mjs";

const { TouchPlay } = await loadModule("/src/game/input/touch/touch-play.ts");
const { TOUCH } = await loadModule("/src/game/input/touch/touch-numbers.ts");
const { Hands } = await loadModule("/src/game/input/hands.ts");
const { MovementSim } = await loadModule("/src/sim/movement/movement-sim.ts");
const { createMoveWorld } = await loadModule("/src/sim/movement/world.ts");

export const MM = TOUCH.perMm;
/** A phone of 844 x 390 without its camera and its lower bar. */
export const PHONE = { left: 47, top: 0, right: 797, bottom: 369 };
const START = 50_000;

const worldOf = (blockingVolumes) => createMoveWorld({
  blockingVolumes, walkableSurfaces: [], collisionRects: [], jumpPads: [],
  bounds: { minX: -900, maxX: 900, minZ: -900, maxZ: 900 }, groundLevelY: 0,
});

/** `yaw`: where he looks. Time runs in ms from 0, frames come by `frames`. */
export function makeGlass({ fps = 60, blocks = [], area = PHONE, yaw = 0 } = {}) {
  const hands = new Hands();
  let heldPlate = "longGun";
  const glass = new TouchPlay(hands, () => heldPlate);
  glass.lay(area, [
    { place: "longGun", x: 350, y: 345, halfW: 65, halfH: 23, round: false },
    { place: "shortGun", x: 465, y: 345, halfW: 42, halfH: 23, round: false },
  ]);
  const sim = new MovementSim(worldOf(blocks));
  sim.reset(0, 0, 0, yaw);
  sim.advance(START, yaw);
  const heard = [];
  const moves = [];
  hands.onAction((action, down, atMs) => {
    heard.push(`${action} ${down ? "down" : "up"}`);
    if (["jump", "crouch", "sprint"].includes(action)) sim.button(action, down, atMs, Math.max(atMs, now()));
  });
  let ms = 0;
  let open = true;
  let shown = START;
  const now = () => START + ms;
  const sync = () => glass.sync(open, now());
  const made = {
    glass, hands, sim, heard, moves,
    turned: [0, 0],
    get ms() { return ms; },
    setOpen: (value) => { open = value; sync(); },
    setPlate: (value) => { heldPlate = value; },
    /** The middle of a button. */
    at: (place) => {
      const { x, y } = glass.placed.find((button) => button.place === place);
      return [x, y];
    },
    down: (id, x, y) => { sync(); glass.down(id, x, y, now(), now()); },
    press: (id, place) => made.down(id, ...made.at(place)),
    move: (id, x, y) => { sync(); glass.move(id, x, y, now()); },
    up: (id) => { sync(); glass.up(id, now(), now()); },
    keep: (...ids) => { sync(); glass.keep((id) => ids.includes(id), now(), now()); },
    /** So many ms go by, with their frames. `each` may answer by hand what the movement would say. */
    pass: (span, each) => {
      const end = ms + span;
      while (shown + 1000 / fps <= START + end + 1e-6) {
        shown += 1000 / fps;
        ms = shown - START;
        sync();
        glass.step(now(), now());
        const { frame, seen } = hands;
        made.turned[0] += frame.dragYaw;
        made.turned[1] += frame.dragPitch;
        sim.settings.aim = seen.aims;
        sim.stick(frame.moveX, frame.moveY, frame.push, frame.fresh);
        const view = sim.advance(now(), yaw);
        for (let i = 0; i < sim.events.count; i += 1) moves.push({ ...sim.events.items[i] });
        seen.onGround = view.grounded;
        seen.sliding = view.mode === "slide";
        seen.wall = view.wall.touching;
        seen.canClimb = view.wall.canClimb;
        each?.(view, seen);
        hands.endFrame();
      }
      ms = end;
    },
    kinds: () => moves.map(({ type }) => type),
  };
  made.pass(1000 / fps + 1);
  return made;
}
