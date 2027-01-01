// How a hand plays the movement maps (tests/moves-player.mjs). Numbers are places on the map where a key is pressed.
const z = (at, dir = -1) => ({ z: at, dir });
const x = (at, dir = 1) => ({ x: at, dir });
const landed = (after = 0.2) => ({ mode: "ground", after });

export const INLET_ROUTE = [
  // Gaps at z -5, -16 and -28.
  { gate: 0, yaw: 0, next: z(-4.6) }, { jump: 1, yaw: 0, next: landed() }, { yaw: 0, next: z(-15.6) },
  { jump: 1, yaw: 0, next: landed() }, { yaw: 0, next: z(-27.6) }, { jump: 1, yaw: 0, next: landed() },
  { gate: 1, yaw: 0, next: z(-37.4) }, { jump: 1, yaw: 0, next: z(-41) }, { yaw: 0, next: z(-58) },
  { gate: 2, yaw: -90, next: x(7.2) }, { yaw: -90, crouch: true, next: x(26) }, { to: [33, -60], next: x(31.5) },
  { gate: 3, to: [34, -50], next: z(-56.3, 1) }, { jump: 1, to: [34, -50], next: landed() },
  { to: [34, 0], next: z(-46.3, 1) }, { jump: 1, to: [34, 0], next: landed() },
  { to: [34, 0], next: z(-39.4, 1) }, { jump: 1, to: [34, 0], next: landed() },
  { to: [34, 0], next: z(-32.4, 1) }, { jump: 1, to: [34, 0], next: landed() },
  { to: [34, -18], next: z(-25.4, 1) }, { jump: 1, to: [34, -18], next: landed() },
  { gate: 4, to: [34, 0], next: z(-16.4, 1) }, { jump: 1, yaw: 180, next: landed(0.25) },
  { to: [34, 5], next: z(-6.3, 1) }, { jump: 1, to: [34, 5], next: landed() }, { yaw: 180 },
  { gate: 5, yaw: 180 },
];

/** The same map in a rhythm: a slide before some of the jumps, never sooner than the push is back. */
export const INLET_FAST = INLET_ROUTE.flatMap((s, i) => {
  const line = s.next?.z;
  if (!INLET_ROUTE[i + 1]?.jump || ![-4.6, -27.6, -6.3].includes(line)) return [s];
  const { dir } = s.next;
  return [{ ...s, next: { z: line - dir * 2.4, dir } }, { ...s, gate: undefined, crouch: true }];
});

export const STANDPIPE_ROUTE = [
  // 1 slide-jump
  { gate: 0, yaw: 0, next: z(10.8) }, { yaw: 0, crouch: true, next: z(8) }, { jump: 1, yaw: 0, next: landed(0.3) }, { yaw: 0, next: z(-11) },
  // 2 over the thin wall, and the boost on its top
  { gate: 1, yaw: 0, next: z(-10.5) }, { to: [-5, -12.5], next: x(-7.2) }, { jump: 1, yaw: -90, next: { top: true } }, { jump: 1, yaw: -90, next: landed(0.25) }, { to: [13, -12.5], next: x(10) },
  // 3 high kick off the yellow wall
  { gate: 2, to: [13.6, -11.5], next: x(11.8) }, { to: [13.1, -2], next: z(-7, 1) }, { yaw: 220, next: z(-6, 1) }, { jump: 1, yaw: 225, next: { mode: "wall" } }, { jump: 1, yaw: 130, crouch: true, next: { s: 0.18 } }, { yaw: 110, next: landed() }, { to: [14, 12.8], next: z(7, 1) },
  // 4 hops
  { gate: 3, to: [14, 12.8], next: z(10.6, 1) }, { to: [4.7, 12.5], next: x(11.6, -1) }, { jump: 1, to: [4.7, 12.5], next: landed() }, { to: [3, 12.5], next: x(5, -1) },
  { jump: 1, to: [-0.5, 12.5], next: landed() }, { to: [-2, 12.5], next: x(-0.2, -1) }, { jump: 1, to: [-5.7, 12.5], next: landed() }, { to: [-8, 12.5], next: x(-5.4, -1) }, { jump: 1, to: [-12, 12.5], next: landed() }, { to: [-9.8, 12.5] },
  // 5 past the fin, and round to the left through the door: the view 50 degrees, W and a fresh A
  { gate: 4, w: false, to: [-8.9, 8], next: { s: 0.2 } }, { to: [-8.9, 10], next: z(10.5) }, { yaw: 0, next: z(8.6) }, { jump: 1, yaw: 0, next: z(7.3) }, { yaw: 40, next: z(6.7) }, { yaw: 50, a: true, next: landed() }, { yaw: 0 },
  // 6 climb
  { gate: 5, to: [-14.5, -4], next: z(-2.6) }, { jump: 1, yaw: 0, next: landed(0.5) }, { yaw: 0, next: z(-8) },
  // 7 slide under the gate, jump
  { gate: 6, to: [-14.8, -12.8], next: z(-11.4) }, { to: [10, -12.5], next: x(-12.6) }, { yaw: -90, crouch: true, next: x(-7.4) }, { jump: 1, yaw: -90, next: landed(0.3) }, { yaw: -90, next: x(10) },
  // 8 over the thin wall, the boost, and off the yellow wall
  { gate: 7, to: [11.4, -13.5], next: x(8.8) }, { yaw: 202, next: z(-11.2, 1) }, { jump: 1, yaw: 204, next: { top: true } }, { jump: 1, yaw: 204, next: { mode: "wall" } }, { jump: 1, yaw: 175, next: landed() }, { yaw: 180 },
  { gate: 8, yaw: 180 },
];
