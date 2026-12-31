/**
 * Every number of play by touch that is felt, in one place and read at each
 * use. Lengths on the glass are millimetres unless the line says points.
 */
export const TOUCH = {
  /** Points of the page for a millimetre: a phone with 153 points an inch. The size slider corrects the rest. */
  perMm: 6.04,
  /** Fingers that count at the same time. */
  mostFingers: 5,
  /** Nobody hits a smaller field: a small button counts for so much. */
  leastButton: 9.3,
  /** At least so far from the left and right edge, where the systems have gestures of their own (points). */
  sideEdge: 20,
  /** The stick is on this share of the glass, the rest turns the view. */
  stickShare: 0.42,

  // ---- stick ----
  dead: 1.5,
  /** The ring: the full jog from the second. */
  full: 6,
  pushFrom: 0.18,
  /** Up past the rim sprints: within the first angle, until the second, or below this share of `sprintFrom`. */
  sprintFrom: 11.5,
  sprintIn: 50,
  sprintOut: 60,
  sprintPush: 0.9,
  sprintFullPush: 1,
  sprintLostMs: 100,
  /** Lifted this far up it runs on alone; to the side at most this share of the way up. */
  lockFrom: 15.5,
  lockWidth: 0.6,
  /** Further out than this the stick comes along. */
  follow: 17,
  /** A newly pressed direction, for the turn in the air: another by so many degrees, at rest for so long. */
  freshTurn: 30,
  freshRestTurn: 5,
  freshRestMs: 14,
  /** An event may be so late (ms) before the thumb counts as resting. */
  lateMs: 10,

  // ---- view ----
  /** A finger that only looks turns after so many points, one on a button after more. */
  freeFrom: 0.5,
  buttonFrom: 9,
  takeOverMs: 300,
  /** Quick swipes turn further, if he switched it on: mm/s, and how many times at most. */
  boostFrom: 80,
  boostFull: 350,
  boostMost: 1.8,
  boostSmoothMs: 30,
  /** The eye button: so many times as far as the thumb turns the aim, to the side and up and down. */
  aroundTimes: 2.5,
  aroundUpTimes: 1.3,

  // ---- buttons ----
  /** Shorter is a tap (ms): sight, crouch and peek then stay by themselves. */
  tapMs: 250,
  /**
   * A tap on the gun in the hands puts it away. Not in a fight: so long (ms) after the last shot and after that gun
   * was taken, and with the sight up, it does nothing. Nor when the finger goes further than this (mm).
   */
  awayAfterShotMs: 300,
  awayAfterTakeMs: 400,
  awaySlip: 2,
  /** Nor so long after a press of the melee button: a flying punch is over by then. */
  awayAfterMeleeMs: 700,
  /** A tapped crouch goes up so long after the jump that uses it (ms): slide jump and high kick still see it. */
  crouchAfterJumpMs: 20,

  // ---- tilt (sim/input/touch/tilt.ts), degrees and degrees a second ----
  /** So much of a turn like a steering wheel counts as a turn to the side. */
  tiltRoll: 0.5,
  /** Slower than this counts less and less. */
  tiltBand: 0.5,
  tiltOldMs: 60,
  /** At rest: for so long, at most so quick, and so even. A hand is never that still. */
  tiltRestMs: 1500,
  tiltRestMost: 1,
  tiltRestShake: 0.4,
  /** Rolled so far at once he turns the phone to its other side: no aiming until it was slower than the second for so long. */
  tiltTurnFrom: 60,
  tiltTurnCalm: 40,
  tiltTurnMs: 300,
};
