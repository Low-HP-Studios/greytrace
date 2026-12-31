/**
 * How a controller feels, but for what the player sets himself (`pad-settings.ts`).
 * Start values, to be judged by hand. Read at each use, never copied: the
 * tuning menu changes them. Shares are of a stick's or a trigger's whole way.
 */
export const PAD = {
  /** Fire and aim on the triggers: by their value, never by `pressed`. */
  triggerOn: 0.25,
  triggerOff: 0.15,
  /** All other buttons. */
  buttonOn: 0.5,
  buttonOff: 0.35,

  /** The rim of the right stick that already counts as full. */
  lookOuter: 0.04,
  /** The left stick is a full jog from here on. */
  moveFull: 0.9,
  /** The push just outside the dead zone: about 1 m/s, a slow walk. */
  movePushFrom: 0.18,
  /** "Stick feel": the power of the way. */
  curveFine: 2.5,
  curveNormal: 2,
  curveQuick: 1.5,
  curveStraight: 1,

  /** When the left stick counts as a newly pressed direction (degrees, degrees, ms): the turn in the air. */
  freshTurn: 30,
  freshRestTurn: 5,
  freshRestMs: 14,

  /** The sprint: starts within so many degrees from ahead, ends past the second, below this push, after so long (ms). */
  sprintIn: 50,
  sprintOut: 60,
  sprintPush: 0.5,
  sprintLostMs: 100,
  /** "Sprint: at full push" starts by itself from here. */
  sprintFullPush: 0.95,

  /** Holding the button for the other gun this long empties the hands (ms). */
  unarmHoldMs: 300,
  /** The same for the button of the bot level: from here on it is the help, before that a tap (ms). */
  helpHoldMs: 300,

  /**
   * With two connected: the other one is his after a button or a stick pushed past `takeStick`, once his own has
   * rested for `takeRestMs` (no button, no stick past `keepStick`) and still does `takeWaitMs` later. Steam and
   * its like list one controller twice, and the copy does everything again a little later.
   */
  takeStick: 0.6,
  keepStick: 0.4,
  takeRestMs: 500,
  takeWaitMs: 100,
  /** While the mouse holds the game the sticks count for so long after he really used the controller. */
  besideMouseMs: 1000,

  /** The left stick as an arrow in menus. */
  menuOn: 0.6,
  menuOff: 0.4,
  /** A held direction: the first wait, then from step to step (ms). */
  repeatFirstMs: 350,
  repeatMs: 110,
  /** A slider held this long goes so many steps at once. */
  sliderFastAfterMs: 1000,
  sliderFast: 5,
  /** The 3D view of the menu: degrees a second, and the share of the zoom a second. */
  modelTurn: 150,
  modelZoom: 1.5,
  /** Long pages (pixels a second). */
  scrollSpeed: 900,
};
