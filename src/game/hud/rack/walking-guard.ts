import type { ActionKeys } from "../../settings/bindings";

/** Letters do nothing for this long after the rack opened. */
const DEAF_MS = 200;

/** The keys that walk. */
export const getWalkKeys = ({ moveForward, moveBackward, moveLeft, moveRight }: ActionKeys) =>
  [...moveForward, ...moveBackward, ...moveLeft, ...moveRight];

/**
 * W, A, S and D pick guns in the rack, so a player who opened it by mistake
 * and walks on must not change what he carries. Two rules:
 * - no letter counts in the first moments;
 * - if he was walking when it opened, the walking keys do not count until he
 *   has let go of all of them for a moment. The other letters do.
 */
export class WalkingGuard {
  private readonly held = new Set<string>();
  private openedAtMs = 0;
  private walking = false;
  private lastStepMs = Number.NEGATIVE_INFINITY;

  constructor(private readonly isWalkKey: (code: string) => boolean) {}

  open(nowMs: number) {
    this.openedAtMs = nowMs;
    this.walking = !this.hasStopped(nowMs);
  }

  /** The key went down; also hears it while the rack is closed. Returns whether it may pick a gun. */
  press(code: string, nowMs: number): boolean {
    const walkKey = this.isWalkKey(code);
    if (this.hasStopped(nowMs)) this.walking = false;
    if (walkKey) this.held.add(code);
    if (nowMs - this.openedAtMs < DEAF_MS) {
      if (walkKey) this.walking = true;
      return false;
    }
    return !(walkKey && this.walking);
  }

  private hasStopped(nowMs: number) {
    return this.held.size === 0 && nowMs - this.lastStepMs >= DEAF_MS;
  }

  release(code: string, nowMs: number) {
    if (this.held.delete(code)) this.lastStepMs = nowMs;
  }

  /** The window lost its focus: no more key releases will come. */
  forget() {
    this.held.clear();
  }
}
