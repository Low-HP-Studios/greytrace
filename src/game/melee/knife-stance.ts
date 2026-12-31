import { createEased, easeTowards, setEased } from "../anim/ease";

/** Half the time it takes into each of them and out again (seconds). */
const SECONDS = { crouch: 0.06, slide: 0.05, air: 0.06, dash: 0.07 };
type Way = keyof typeof SECONDS;
const WAYS = Object.keys(SECONDS) as readonly Way[];
/** No fall was the last one: long ago. */
const LONG_AGO = 1e3;

/**
 * How he goes while the knife is in his hand: what the way he carries it, its tricks and its strikes may go by. GameplayRuntime
 * writes the first part once per live frame, `step` works out the rest from the time it is given. The same on New and Classic.
 */
export class KnifeStance {
  // ── Written, at once ──
  /** On his feet and down. Not in a slide. */
  crouched = false;
  sliding = false;
  inAir = false;
  /** He sprints on the ground, with a run-up behind him or not yet. */
  sprinting = false;
  /** Over the ground, also in the air and in a slide; and up (m/s). */
  speed = 0;
  verticalSpeed = 0;
  /** Of his steps, 0 to 1 for two of them: at 0 the left foot comes down, at 0.5 the right one. Stands still when he does, and on Classic. */
  stride = 0;

  // ── Worked out ──
  /** 0-1, eased with a soft start and end. */
  readonly share: Readonly<Record<Way, number>>;
  /** Seconds since each of them began or ended last. */
  readonly since: Readonly<Record<Way, number>>;
  /** Seconds since his feet came down last, and how fast that was (m/s, more than 0). */
  landedS = LONG_AGO;
  fell = 0;
  private readonly shares: Record<Way, number> = { crouch: 0, slide: 0, air: 0, dash: 0 };
  private readonly times: Record<Way, number> = { crouch: LONG_AGO, slide: LONG_AGO, air: LONG_AGO, dash: LONG_AGO };
  private readonly eased = { crouch: createEased(), slide: createEased(), air: createEased(), dash: createEased() };
  private readonly was: Record<Way, boolean> = { crouch: false, slide: false, air: false, dash: false };
  private down = 0;
  private fresh = true;

  constructor() {
    this.share = this.shares;
    this.since = this.times;
  }

  /** The menu: the next frame is simply there. */
  reset(): void {
    this.fresh = true;
    this.landedS = LONG_AGO;
    this.fell = this.down = 0;
  }

  step(dt: number): void {
    const { shares, times, eased, was, fresh } = this;
    if (dt <= 0 && !fresh) return;
    this.landedS += dt;
    if (was.air && !this.inAir && !fresh) {
      this.landedS = 0;
      this.fell = this.down;
    }
    this.down = this.inAir ? Math.max(0, -this.verticalSpeed) : 0;
    for (const way of WAYS) {
      const on = way === "crouch" ? this.crouched : way === "slide" ? this.sliding : way === "air" ? this.inAir : this.sprinting;
      times[way] = fresh ? LONG_AGO : on === was[way] ? times[way] + dt : 0;
      was[way] = on;
      if (fresh) setEased(eased[way], on ? 1 : 0);
      else easeTowards(eased[way], on ? 1 : 0, SECONDS[way], dt);
      shares[way] = eased[way].value;
    }
    this.fresh = false;
  }
}
