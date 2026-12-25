/**
 * A whole-body pose in plain numbers, in the body frame: +X the body's left,
 * +Y up, +Z forward, metres and radians. `human-body.ts` puts it on the bones.
 */
export type Turn = {
  /** + left. */
  yaw: number;
  /** Tilted towards the body's left (+) and front (+), whatever the yaw. */
  side: number;
  front: number;
};

export type FootPose = {
  /** The ankle joint. */
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Heel up +, toes up -. */
  pitch: number;
  /** The toes' own pitch against the ground: 0 while they lie flat under a raised heel. */
  toePitch: number;
  /** Where the knee points. */
  kneeYaw: number;
};

export type GunPose = {
  /** The butt, from between the shoulders, in the chest's frame (metres on a 1.80 m body). */
  pocket: [number, number, number];
  /** Barrel direction. `front` is muzzle down. */
  turn: Turn;
  /** Top of the gun towards the right (+), radians. */
  roll: number;
  /** Left and right clavicle. */
  shoulderForward: [number, number];
  shoulderUp: [number, number];
  /** Elbow directions in the chest's frame. */
  elbowLeft: [number, number, number];
  elbowRight: [number, number, number];
};

/** One arm of a body with empty hands, from the chest: joint angles, radians. */
export type ArmPose = {
  /** The upper arm, from hanging: forward +, back -; and out to the side. */
  swing: number;
  out: number;
  /** The way the elbow bends, turned in towards the middle of the body. */
  turn: number;
  /** The elbow, 0 straight. */
  bend: number;
  /** The palm, from facing the body: + down or back. */
  palm: number;
};

export type HumanPose = {
  /** The head joint goes here; its height follows from the hips and the spine. */
  head: { x: number; z: number };
  /** Middle of the two hip joints above the ground. */
  hipHeight: number;
  hips: Turn;
  chest: Turn;
  headTurn: Turn;
  feet: [FootPose, FootPose];
  gun: GunPose;
  /** Left and right, for empty hands. */
  arms: [ArmPose, ArmPose];
};

const arm = (): ArmPose => ({ swing: 0, out: 0, turn: 0, bend: 0.3, palm: 0 });
const turn = (): Turn => ({ yaw: 0, side: 0, front: 0 });
const foot = (): FootPose => ({ x: 0, y: 0, z: 0, yaw: 0, pitch: 0, toePitch: 0, kneeYaw: 0 });

export function createHumanPose(): HumanPose {
  return {
    head: { x: 0, z: 0 },
    hipHeight: 1,
    hips: turn(),
    chest: turn(),
    headTurn: turn(),
    feet: [foot(), foot()],
    gun: {
      pocket: [0, 0, 0], turn: turn(), roll: 0, shoulderForward: [0, 0], shoulderUp: [0, 0],
      elbowLeft: [0, 0, 0], elbowRight: [0, 0, 0],
    },
    arms: [arm(), arm()],
  };
}
