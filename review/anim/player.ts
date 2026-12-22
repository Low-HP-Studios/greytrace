import * as THREE from "three";
import {
  MOVEMENT_TUNING,
  rechargeSlideBoost,
  resolveAirSpeedCap,
  resolveSlideEntrySpeed,
  stepAirPlanarVelocity,
  stepGroundPlanarVelocity,
  stepSlideSpeed,
} from "../../src/game/movement";
import type { LabCommand } from "./states";

/** PlayerController keeps these to itself: gravity by the vertical speed, and the jump. */
const GRAVITY_UP = -28;
const GRAVITY_PEAK = -16;
const GRAVITY_DOWN = -48;
const PEAK_SPEED = 1.4;
const JUMP_SPEED = 7.8;
/** Ground that drops away further than this is not walked down but fallen off. */
const STEP_DOWN_HEIGHT = 0.5;

/**
 * Moves the lab's player as PlayerController moves the game's: the same ground,
 * air, jump and slide rules, on flat ground that may drop once (a ledge).
 * World frame: +X right and -Z ahead at yaw 0, + yaw turns left.
 */
export class LabPlayer {
  /** Over the ground, x and z. */
  readonly velocity = new THREE.Vector2();
  height = 0;
  verticalSpeed = 0;
  grounded = true;
  sliding = false;
  /** In a slide the key only says when it ends; the body stays down for it. */
  crouched = false;
  private readonly wanted = new THREE.Vector2();
  private slideFor = 0;
  private slideSpeed = 0;
  private boost = 1;
  private jumpWasDown = false;
  private crouchWasDown = false;
  private airCap = 0;

  start(command: LabCommand, speed: number): void {
    this.wish(command, speed);
    this.velocity.copy(this.wanted);
    this.height = command.ground;
    this.verticalSpeed = 0;
    this.grounded = true;
    this.sliding = false;
    this.crouched = command.crouched;
    this.slideFor = this.slideSpeed = 0;
    this.boost = 1;
    this.jumpWasDown = command.jump;
    this.crouchWasDown = command.crouched;
  }

  private wish(command: LabCommand, speed: number): void {
    const sin = Math.sin(command.aimYaw);
    const cos = Math.cos(command.aimYaw);
    this.wanted.set(
      (command.right * cos - command.forward * sin) * speed,
      (-command.right * sin - command.forward * cos) * speed,
    );
  }

  step(command: LabCommand, speed: number, dt: number): void {
    const { velocity, wanted } = this;
    this.wish(command, speed);
    const crouchPressed = command.crouched && !this.crouchWasDown;
    const jumpPressed = command.jump && !this.jumpWasDown;
    this.crouchWasDown = command.crouched;
    this.jumpWasDown = command.jump;
    this.boost = rechargeSlideBoost(this.boost, dt);

    if (this.sliding) {
      this.slideFor += dt;
      const over = !command.crouched || !this.grounded || this.slideSpeed < MOVEMENT_TUNING.slideExitSpeed ||
        this.slideFor > MOVEMENT_TUNING.slideMaxS;
      if (over) this.sliding = false;
    } else if (
      crouchPressed && this.grounded && command.forward > 0.45 && velocity.length() >= MOVEMENT_TUNING.slideMinStartSpeed
    ) {
      this.sliding = true;
      this.slideFor = 0;
      this.slideSpeed = resolveSlideEntrySpeed(velocity.length(), this.boost);
      this.boost = 0;
    }
    this.crouched = this.sliding || command.crouched;

    if (this.sliding) {
      this.slideSpeed = stepSlideSpeed(this.slideSpeed, 0, dt, this.slideFor);
      velocity.setLength(this.slideSpeed);
    } else if (this.grounded) {
      stepGroundPlanarVelocity(velocity, wanted, command.tier !== "still", dt);
    } else {
      stepAirPlanarVelocity(velocity, wanted.x, wanted.y, this.airCap, dt);
    }

    if (jumpPressed && this.grounded && (this.sliding || !command.crouched)) {
      this.sliding = false;
      this.leaveGround(JUMP_SPEED);
    } else if (this.grounded && this.height - command.ground > STEP_DOWN_HEIGHT) {
      this.leaveGround(0);
    }
    if (!this.grounded) this.fly(command.ground, dt);
  }

  private leaveGround(speed: number): void {
    this.grounded = false;
    this.verticalSpeed = speed;
    this.airCap = resolveAirSpeedCap(this.velocity.length());
  }

  private fly(ground: number, dt: number): void {
    const speed = this.verticalSpeed;
    const gravity = speed > PEAK_SPEED ? GRAVITY_UP : speed > -PEAK_SPEED ? GRAVITY_PEAK : GRAVITY_DOWN;
    this.verticalSpeed += gravity * dt;
    this.height += this.verticalSpeed * dt;
    if (this.verticalSpeed <= 0 && this.height <= ground) {
      this.height = ground;
      this.verticalSpeed = 0;
      this.grounded = true;
    }
  }
}
