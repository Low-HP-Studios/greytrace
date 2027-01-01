/**
 * Every number that shapes how the player moves, in one place. Metres,
 * seconds, m/s, m/s²; heights are over the feet unless the line says otherwise.
 * "Share" is a part of the player's OWN jog or sprint, so saved speeds and
 * empty hands keep every move. Change numbers here only, then `pnpm lab --all`.
 */
export const MOVE = {
  // ---- speeds on foot ----
  walk: 1.0,
  jog: 5.6,
  sprint: 8.6,
  crouch: 2.7,
  /** Forward and to the side at once, sideways, and backwards, as a share of straight ahead. */
  diagonalShare: 1,
  sideShare: 5.0 / 5.6,
  backShare: 4.5 / 5.6,
  /** Peeking: 1 is no slower, as the game has always been. */
  peekShare: 1,
  /** Sprint and jog with nothing in the hands. */
  handsFree: 1.19,
  handsFreeJog: 1.13,
  /** Speeding up, stopping, turning round, and slowing to a lower speed with the keys still down. */
  accel: 60,
  decel: 64,
  reverse: 95,
  slow: 20,
  /** Slowing down to the sprint with the sprint keys held, after something faster. As much as `slow`: the same rule. */
  glide: 9,
  /** Speed kept while the way on foot turns: 0 goes straight from one speed to the other, 1 round without a loss. */
  turnKeep: 1,

  // ---- sprint ----
  /** The last speed comes in over this time, once at `runUpFrom` of the jog. */
  runUpS: 0.32,
  runUpFrom: 0.7,
  /** Shift or W may slip this long without a loss; then the run-up is gone in `runUpLossS`. */
  runUpGraceS: 0.25,
  runUpLossS: 0.15,
  /** Run-up that is left after a shot or aiming, with the sprint keys still held. */
  shotKeeps: 1,
  /** It counts as a sprint (carry, slide) from this far between jog and sprint. */
  sprintOnShare: 0.467,

  // ---- presses ----
  /** A jump pressed this long too early still counts: before a landing, a wall, in a slide. */
  bufferS: 0.15,
  /** A jump still works this long after walking off an edge. */
  coyoteS: 0.15,
  /** A crouch pressed while the run-up builds waits this long for the sprint, then only crouches. */
  slideMemoryS: 0.3,
  /** A press that reaches the core later than this is dropped; only the key's state counts. */
  pressTooOldS: 0.25,

  // ---- air ----
  airAccel: 6,
  /** The same across the way one flies: side key and mouse bend it. */
  airBend: 15,
  /**
   * A fresh direction key after leaving the ground turns the speed one has
   * toward it: this share of the way round until `airTurnFullS`, fading to
   * nothing at `airTurnS`, within `airTurnEaseS`. A quarter turn costs
   * `airTurnCost` of the speed.
   */
  airTurn: 0.85,
  airTurnFullS: 0.2,
  airTurnS: 0.4,
  airTurnEaseS: 0.05,
  airTurnCost: 0.12,
  /**
   * The wheel as a direction key: every notch is a short press of its own, held for
   * `wheelHoldS`. In the air each one swings the whole speed up to `wheelSwing` degrees
   * toward where he looks, a side key beside it only leans that by `wheelSide`. What a jump
   * has swung already takes its part: a whole notch leaves `swingNext` for the next one. In
   * full until `swingFullS`, fading to nothing at `swingS`. It costs no speed.
   */
  wheelSwing: 50,
  wheelSide: 0.3,
  wheelHoldS: 0.05,
  /** A flick of a stick, ahead or to the side, does the work of several notches, toward the stick. It costs `flickCost` a quarter turn. */
  flickSwing: 110,
  flickCost: 0.05,
  swingNext: 0.9,
  swingFullS: 0.35,
  swingS: 0.65,
  /** Air control never adds speed over the take-off speed, or this if that was less. */
  airFloor: 3.2,
  jumpV: 7.35,
  /** Gravity on the way up, near the top (slower than `peakV`) and on the way down. */
  gUp: -25,
  gPeak: -13,
  gDown: -34,
  peakV: 1.4,
  maxFall: 30,
  /** Tired legs: a jump right after a landing reaches this share of the height, all of it after `tiredS`. */
  tiredS: 0.6,
  tiredHeight: 0.5,
  /** A hop within `hopTaxS` of a landing takes back at most this much of what is over the sprint. */
  hopTax: 3.0,
  hopTaxS: 0.3,

  // ---- slide ----
  /** Speed the push adds, and how far over the sprint it may bring the player. */
  boost: 3.0,
  boostOver: 3.2,
  /** The next push is ready this long after a pushed slide began ... */
  boostWaitS: 1.9,
  /** ... and at least this long after a slide that came too early. */
  boostEarlyS: 1.5,
  /** Run-up that is left after a slide without the push (or a slope behind it): the sprint builds up again. */
  earlyKeeps: 0,
  /** Sliding on a landing needs this share of the jog and this hard a landing. */
  slideLandShare: 0.9,
  slideLandImpact: 4,
  /** A slide off an edge that lands within this time is still the same slide. */
  slideGoesOnS: 0.8,
  slideMinS: 0.25,
  slideMaxS: 3.0,
  slideJumpFromS: 0.08,
  slideTop: 14,
  /** The slide ends below this share of the jog. */
  slideExitShare: 0.6,
  /** Friction: base + drag x speed; a pushed slide has only `earlyShare` of it for `earlyS`. */
  slideBase: 3.6,
  slideDrag: 0.34,
  earlyS: 0.4,
  earlyBlendS: 0.25,
  earlyShare: 0.1,
  /** Pull of a slope; downhill at `reliefGrade` the friction is down to `reliefMin` of itself. */
  slopePull: 21,
  reliefGrade: 0.22,
  reliefMin: 0.25,
  /** The slope is taken from the ground this far ahead and behind. */
  slopeSpan: 0.35,
  /** Speed gained from a slope before it counts as earned (kept into a jump). */
  slopeCredit: 1.0,
  /** Loss on flat ground for a slide faster than the sprint that did not earn it. */
  overDrag: 14,
  /** How fast the keys turn a slide (radians a second), and how hard S brakes it. */
  steer: 1.6,
  brake: 8,

  // ---- body, steps, edges ----
  radius: 0.35,
  stand: 1.78,
  low: 1.16,
  /** Steps walked up, and down, without leaving the ground. */
  stepUp: 0.3,
  dropDown: 0.5,
  /** A top narrower than this either way is gone over, never stood on. */
  topMin: 1.1,
  /** A body that already overlaps a block (just off its edge) is let out at this speed, never thrown. */
  edgePush: 2.5,
  /** For the view: what the ramp over the stairs leaves of a step or a landing goes this fast (`src/game/footing.ts`). */
  softStep: 30,

  // ---- over: step-up, vault, mantle ----
  /** Highest top a jump goes over or onto, over the feet at that moment. With crouch held `overCrouch`. */
  overMax: 1.6,
  overCrouch: 1.2,
  /** Time to rise: base + per metre. */
  overRiseBase: 0.1,
  overRisePerM: 0.16,
  /** How close the body must be for a high one (over 1.0). */
  overReach: 0.6,
  /** Speed kept: all of it up to this height, falling to `overKeepLeast` at `overMax`. */
  overKeepFull: 0.4,
  overKeepLeast: 0.65,
  /** The feet pass this far over a thin top. */
  overClear: 0.05,
  overAccel: 60,
  /**
   * The boost: jump pressed again in the moment he comes onto the top throws him on.
   * Good from `ledgeS` before that moment to `ledgeLateS` after it, perfect from
   * `ledgePerfectS` before to `ledgePerfectLateS` after: so much faster than his sprint.
   */
  ledgeS: 0.16,
  ledgeLateS: 0.12,
  ledgePerfectS: 0.055,
  ledgePerfectLateS: 0.045,
  ledgeBoost: 3.9,
  ledgePerfect: 6.9,
  /** The fastest throw there is, with empty hands and every speed turned up. */
  ledgeTop: 17.5,
  /** Only the first press on the way counts, and only one this long after the press before it: hammering throws nobody. */
  ledgeFreshS: 0.1,
  /** Only off something at least this high. */
  ledgeFrom: 0.7,
  /** Off a thin top, where no whole jump is left, it still lifts him this far. */
  ledgeRise: 0.3,
  /** After landing from a jump right in front of a low thing the jump still carries on over it. */
  landGraceS: 0.15,
  /** The speed and way a face took away in the air stay good for this long. */
  faceS: 0.25,
  /** Thin things this low are stepped over in any run, like a step is walked up. All else takes a jump. */
  kerb: 0.3,
  /** Closed blocks (`noClimb`) up to this far over the last ground can still be gone over. */
  closedOver: 1.1,
  /** Landed in front of it he still goes over up to this angle (degrees); up to `landAngleFar` only well inside the face. */
  landAngle: 35,
  landAngleFar: 50,
  landInset: 1.0,
  landWidth: 1.1,

  // ---- wall ----
  /** A face counts as a wall when its top is at least this far over the feet. */
  wallTop: 1.2,
  wallReach: 0.06,
  /** Speed into it that makes a touch, and the time in the air before one can happen. */
  wallInto: 2.5,
  wallMinAirS: 0.08,
  /** The beat: how long the touch lasts, its gravity and its fastest rise. */
  beatS: 0.25,
  beatG: -9,
  beatRise: 3.0,
  /** Kick: perfect up to `kickFullS` after the touch, down to `kickLeastQ` at `kickEndS`. */
  kickFullS: 0.15,
  kickEndS: 0.3,
  kickLeastQ: 0.5,
  kickAwayMin: 4.5,
  /** Fastest kick, as a share of the sprint; with crouch times `kickCrouchAway`. */
  kickMaxShare: 1.16,
  kickCrouchAway: 0.9,
  /** How far over the place of the touch a kick lifts the feet. */
  liftPlain: 1.0,
  liftCrouch: 1.35,
  /** Kicks off closed walls (`noClimb`) lift the feet at most this far over the last ground: the lowest wall that has to hold is 3 m. */
  closedFeet: 2.9,
  /** A crouch pressed in the air this long ago still makes a high kick. */
  crouchMemoryS: 0.35,
  /** A or D turns the way out by this much (degrees). */
  kickSteer: 30,
  /** W toward the wall is ignored for this long after a kick. */
  wIgnoreS: 0.35,
  /** The same face can be used again only this much lower. */
  sameWallLower: 1.0,
  climbAfterS: 0.12,
  /** The climb lifts the feet at most this far over the last ground, from fast to slow. */
  climbFeet: 2.0,
  climbFrom: 4.6,
  climbTo: 1.6,
  /** Hanging at a top that has no room for the body ends after this. */
  reachWaitS: 0.5,

  // ---- jump pads, map ----
  padWaitS: 1.5,
  padSpeed: 6,
  /** This far under everything that can be stood on the player has fallen out of the map. */
  fellOut: 20,
} as const;
