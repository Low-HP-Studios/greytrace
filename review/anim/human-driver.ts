import * as THREE from "three";
import { HumanBody } from "../../src/game/anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../src/game/anim/human-motion";
import { StanceEasing, type StanceKeys } from "../../src/game/anim/stance-easing";
import type { CharacterDefinition } from "../../src/game/characters";
import { createWeaponHandAttach } from "../../src/game/scene/runtime/weapon-visuals";
import type { EyePose, MotionDriver, MotionInput } from "./motion";

/** The camera from the head joint, as fp-body.ts places the body under the camera. */
const EYE_BELOW_HEAD = 0.085;
/** The view tilts less than the head does: the eyes keep the horizon. */
const PEEK_ROLL = THREE.MathUtils.degToRad(5);

/** The lab's side of our own body motion (src/game/anim). */
export class HumanDriver implements MotionDriver {
  private readonly human: HumanBody;
  private readonly motion: HumanMotion;
  private readonly easing = new StanceEasing();
  private readonly keys: StanceKeys = { crouch: 0, lean: 0, sprint: 0, aim: 0 };
  private readonly input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, verticalSpeed: 0, grounded: true, sliding: false, crouch: 0, lean: 0,
    sprint: 0, aim: 0, aimPitch: 0, aimYaw: 0, firstPerson: 0, pistol: 0, empty: 0,
  };

  constructor(model: THREE.Object3D, definition: CharacterDefinition) {
    this.human = new HumanBody(model, definition.weaponAttach ? createWeaponHandAttach(definition.weaponAttach) : null);
    this.motion = new HumanMotion(this.human);
  }

  private press({ command, sliding }: MotionInput): StanceKeys {
    const { keys } = this;
    keys.crouch = command.crouched || sliding ? 1 : 0;
    keys.lean = command.lean;
    keys.sprint = command.tier === "sprint" && !keys.crouch ? 1 : 0;
    keys.aim = command.aiming ? 1 : 0;
    return keys;
  }

  private request(from: MotionInput): HumanMotionInput {
    const { input, easing } = this;
    input.velocityRight = from.velocityRight;
    input.velocityForward = from.velocityForward;
    input.verticalSpeed = from.verticalSpeed;
    input.grounded = from.grounded;
    input.sliding = from.sliding;
    input.aimPitch = from.aimPitch;
    input.aimYaw = from.aimYaw;
    input.firstPerson = from.firstPerson ? 1 : 0;
    input.pistol = from.pistol && !from.command.empty ? 1 : 0;
    input.empty = from.command.empty ? 1 : 0;
    input.crouch = easing.crouch;
    input.lean = easing.lean;
    input.sprint = easing.sprint;
    input.aim = easing.aim;
    return input;
  }

  settle(input: MotionInput): void {
    this.easing.snap(this.press(input));
    this.motion.reset();
    this.motion.update(this.request(input), 0);
  }

  step(input: MotionInput, dt: number): void {
    // From the keys: the game's own easing starts at full speed, which jerks the head.
    this.easing.step(this.press(input), dt);
    this.motion.update(this.request(input), dt);
  }

  /** The camera sits on the head the others see. */
  eye(_input: MotionInput, out: EyePose): void {
    const { head } = this.human;
    out.right = -head.x;
    out.height = head.y - EYE_BELOW_HEAD;
    out.roll = -this.easing.lean * PEEK_ROLL;
  }

  cycleSeconds(): number {
    return this.motion.cycleSeconds();
  }
}
