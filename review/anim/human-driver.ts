import * as THREE from "three";
import { createEased, easeTowards, setEased } from "../../src/game/anim/ease";
import { HumanBody } from "../../src/game/anim/human-body";
import { HumanMotion, type HumanMotionInput } from "../../src/game/anim/human-motion";
import type { CharacterDefinition } from "../../src/game/characters";
import { loadCharacterClipSet } from "../../src/game/scene/character-clip-set";
import { createWeaponHandAttach } from "../../src/game/scene/runtime/weapon-visuals";
import type { EyePose, MotionBody, MotionInput } from "./motion";
import type { NewMotion } from "./new-motion";

/** The camera from the head joint, as fp-body.ts places the body under the camera. */
const EYE_BELOW_HEAD = 0.085;
/** The view tilts less than the head does: the eyes keep the horizon. */
const PEEK_ROLL = THREE.MathUtils.degToRad(5);
/** Half the time to get there, seconds. */
const SPRINT_SECONDS = 0.16;
const LEAN_SECONDS = 0.11;
const CROUCH_DOWN_SECONDS = 0.13;
const CROUCH_UP_SECONDS = 0.16;

const FINGER = /Hand(Thumb|Index|Middle|Ring|Pinky)\d/;

/** The fingers' hold on a gun, from the first frame of one of our own clips. */
async function loadGripFingers(definition: CharacterDefinition): Promise<Map<string, THREE.Quaternion>> {
  const fingers = new Map<string, THREE.Quaternion>();
  const clips = definition.animationUrl ? await loadCharacterClipSet(definition.animationUrl) : null;
  for (const track of clips?.get("rifleIdle")?.tracks ?? []) {
    const [bone, property] = track.name.split(".");
    if (property === "quaternion" && FINGER.test(bone)) {
      fingers.set(bone, new THREE.Quaternion().fromArray(track.values));
    }
  }
  return fingers;
}

/** The lab's side of our own body motion (src/game/anim). */
export class HumanDriver implements NewMotion {
  private readonly human: HumanBody;
  private readonly motion: HumanMotion;
  private readonly lean = createEased();
  private readonly crouch = createEased();
  private readonly sprint = createEased();
  private readonly input: HumanMotionInput = {
    velocityRight: 0, velocityForward: 0, crouch: 0, lean: 0, sprint: 0, aimPitch: 0, firstPerson: false, pistol: false,
  };

  private constructor(human: HumanBody) {
    this.human = human;
    this.motion = new HumanMotion(human);
  }

  static async create({ model }: MotionBody, definition: CharacterDefinition): Promise<HumanDriver> {
    const attach = definition.weaponAttach ? createWeaponHandAttach(definition.weaponAttach) : null;
    return new HumanDriver(new HumanBody(model, attach, await loadGripFingers(definition)));
  }

  covers(): boolean {
    return true;
  }

  describe(): string {
    return "made by code (src/game/anim)";
  }

  private request(input: MotionInput): void {
    this.input.velocityRight = input.velocityRight;
    this.input.velocityForward = input.velocityForward;
    this.input.sprint = this.sprint.value;
    this.input.aimPitch = input.aimPitch;
    this.input.firstPerson = input.firstPerson;
    this.input.pistol = input.pistol;
    this.input.lean = this.lean.value;
    this.input.crouch = this.crouch.value;
  }

  settle(input: MotionInput): void {
    setEased(this.lean, input.command.lean);
    setEased(this.crouch, input.command.crouched ? 1 : 0);
    setEased(this.sprint, input.command.tier === "sprint" ? 1 : 0);
    this.motion.reset();
    this.request(input);
    this.motion.update(this.input, 0);
  }

  step(input: MotionInput, dt: number): void {
    const { command } = input;
    // From the keys: the game's own easing starts at full speed, which jerks the head.
    easeTowards(this.lean, command.lean, LEAN_SECONDS, dt);
    easeTowards(this.sprint, command.tier === "sprint" ? 1 : 0, SPRINT_SECONDS, dt);
    easeTowards(this.crouch, command.crouched ? 1 : 0, command.crouched ? CROUCH_DOWN_SECONDS : CROUCH_UP_SECONDS, dt);
    this.request(input);
    this.motion.update(this.input, dt);
  }

  bodyYaw(): number {
    return 0;
  }

  /** The camera sits on the head the others see. */
  eye(_input: MotionInput, out: EyePose): void {
    const { head } = this.human;
    out.right = -head.x;
    out.height = head.y - EYE_BELOW_HEAD;
    out.roll = -this.lean.value * PEEK_ROLL;
  }

  cycleSeconds(): number {
    return this.motion.cycleSeconds();
  }
}
