/**
 * What each runtime correction did this frame (always present, written by the
 * stance and arm IK code; read only by the ?ikdebug jitter record, ik-debug.ts).
 * Angles in degrees, lengths in millimetres.
 */
export const ikCorrections = {
  /** weapon-stance.ts solveComfortable: how far the hand was turned on the gun. */
  comfortRight: 0,
  comfortLeft: 0,
  /** arm-ik.ts: clavicle reach assist and safety-net swing, and the safety stretch (% past the arm length). */
  assistRight: 0,
  assistLeft: 0,
  safetyRight: 0,
  safetyLeft: 0,
  stretchRight: 0,
  stretchLeft: 0,
  /** GameplayRuntime: first-person chest turn (deg), gun pulled into reach (mm), third-person swing (deg). */
  chestTurn: 0,
  reachPull: 0,
  swing: 0,
};

/** Clears the per-frame corrections (start of the arm solve). */
export function beginIkCorrections() {
  const c = ikCorrections;
  c.comfortRight = 0;
  c.comfortLeft = 0;
  c.assistRight = 0;
  c.assistLeft = 0;
  c.safetyRight = 0;
  c.safetyLeft = 0;
  c.stretchRight = 0;
  c.stretchLeft = 0;
  c.chestTurn = 0;
  c.reachPull = 0;
  c.swing = 0;
}
