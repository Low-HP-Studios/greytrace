import * as THREE from "three";
import { MAX_TICKS, MovementSim, type MoveButton } from "../../src/sim/movement/movement-sim";
import { createMoveWorld } from "../../src/sim/movement/world";
import { TICK_MS } from "../../src/sim/tick";
import type { LabCommand } from "./states";

/** The keys of a scene's first moment are down this long before it starts: a run is at its full speed (ms). */
const WARM_UP_MS = 1200;

/**
 * Moves the lab's player with the game's own movement (`MovementSim`), on an
 * endless floor that may drop once (a ledge).
 * World frame: +X right and -Z ahead at yaw 0, + yaw turns left.
 */
export class LabPlayer {
  /** Over the ground, x and z. */
  readonly velocity = new THREE.Vector2();
  height = 0;
  verticalSpeed = 0;
  grounded = true;
  sliding = false;
  crouched = false;
  /** Far below every ledge, so a drop is never out of the map. */
  private readonly floor = { minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity, y: 0 };
  private readonly sim = new MovementSim({ ...createMoveWorld({}), floors: [this.floor], lowest: -100 });
  private nowMs = 0;

  /** One pace for as long as the state is shown. */
  hold(command: LabCommand, speed: number): void {
    const sin = Math.sin(command.aimYaw);
    const cos = Math.cos(command.aimYaw);
    this.velocity.set(
      (command.right * cos - command.forward * sin) * speed,
      (-command.right * sin - command.forward * cos) * speed,
    );
    this.height = command.ground;
    this.verticalSpeed = 0;
    this.grounded = true;
    this.sliding = false;
    this.crouched = command.crouched;
  }

  start(command: LabCommand): void {
    this.floor.y = command.ground;
    this.sim.reset(0, command.ground, 0, command.aimYaw);
    // First the crouch, then the run: the other way round it would be a slide.
    this.sim.button("crouch", command.crouched, this.nowMs, this.nowMs);
    this.run({ ...command, right: 0, forward: 0, jump: false }, MAX_TICKS * TICK_MS);
    for (let ms = 0; ms < WARM_UP_MS; ms += MAX_TICKS * TICK_MS) this.run({ ...command, jump: false }, MAX_TICKS * TICK_MS);
  }

  step(command: LabCommand, dt: number): void {
    this.run(command, dt * 1000);
  }

  private run(command: LabCommand, ms: number): void {
    const { sim, nowMs } = this;
    const press = (button: MoveButton, down: boolean) => sim.button(button, down, nowMs, nowMs);
    press("forward", command.forward > 0);
    press("back", command.forward < 0);
    press("right", command.right > 0);
    press("left", command.right < 0);
    press("sprint", command.tier === "sprint");
    press("crouch", command.crouched);
    press("jump", command.jump);
    sim.settings.walk = command.tier === "walk";
    sim.settings.aim = command.aiming;
    sim.settings.peek = command.lean !== 0;
    sim.settings.freeHands = command.empty;
    this.floor.y = command.ground;
    this.nowMs += ms;
    const view = sim.advance(this.nowMs, command.aimYaw);
    this.velocity.set(view.drawnVx, view.drawnVz);
    this.height = view.y;
    this.verticalSpeed = view.vy;
    this.grounded = view.grounded;
    this.sliding = view.slide.active;
    this.crouched = view.crouched;
  }
}
