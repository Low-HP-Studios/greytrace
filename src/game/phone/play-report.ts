/**
 * What `?report` writes down while somebody plays on a phone: how even the
 * frames are, minute by minute, because a warm phone gets slower. Pure
 * numbers; Report.tsx feeds them and makes the page. Times are real ones.
 */

const BIN_MS = 0.5;
/** Longer frames count in the last bin; their length is kept in `longestMs`. */
const BINS = 400;
const MINUTE_MS = 60_000;
/** Seen as a jerk. */
const LONG_MS = 50;
const MOST_LONGEST = 6;
const MOST_MINUTES = 20;

export type Minute = {
  minute: number;
  seconds: number;
  /** Frames a second: over all, of the middle frame, of the slowest 1%. */
  fps: number;
  middle: number;
  low: number;
  longestMs: number;
  /** Frames over 50 ms. */
  jerks: number;
  /** Script of the middle frame. */
  scriptMs: number;
  /** The smallest picture dynamic resolution went to, 1: all of it. */
  picture: number;
};

/** One long frame: when, in seconds of play. */
export type LongFrame = { atS: number; ms: number };

export type SavedReport = {
  minutes: Minute[];
  longest: LongFrame[];
  playedMs: number;
  /** The page was loaded again by its player / while he played / while it lay in the background. */
  reloads: { asked: number; inPlay: number; away: number };
};

export const emptyReport = (): SavedReport => ({ minutes: [], longest: [], playedMs: 0, reloads: { asked: 0, inPlay: 0, away: 0 } });

/** The value under which `share` of all counted ones lie, from equal bins. */
function valueAt(bins: Uint32Array, count: number, share: number): number {
  let left = count * share;
  for (let bin = 0; bin < bins.length; bin += 1) {
    left -= bins[bin];
    if (left <= 0) return (bin + 0.5) * BIN_MS;
  }
  return bins.length * BIN_MS;
}

export class PlayReport {
  private readonly frames = new Uint32Array(BINS);
  private readonly scripts = new Uint32Array(BINS);
  private count = 0;
  private ms = 0;
  private longestMs = 0;
  private jerks = 0;
  private picture = 1;

  constructor(readonly saved: SavedReport = emptyReport()) {}

  /** One frame of play. True when a minute is full. */
  frame(intervalMs: number, scriptMs: number, picture: number): boolean {
    const { saved } = this;
    this.count += 1;
    this.ms += intervalMs;
    saved.playedMs += intervalMs;
    this.frames[Math.min(BINS - 1, Math.floor(intervalMs / BIN_MS))] += 1;
    this.scripts[Math.min(BINS - 1, Math.floor(scriptMs / BIN_MS))] += 1;
    this.longestMs = Math.max(this.longestMs, intervalMs);
    this.picture = Math.min(this.picture, picture);
    if (intervalMs > LONG_MS) {
      this.jerks += 1;
      this.noteLong({ atS: saved.playedMs / 1000, ms: intervalMs });
    }
    if (this.ms < MINUTE_MS) return false;
    const minute = this.now();
    if (minute && saved.minutes.length < MOST_MINUTES) saved.minutes.push(minute);
    this.frames.fill(0);
    this.scripts.fill(0);
    this.count = this.ms = this.longestMs = this.jerks = 0;
    this.picture = 1;
    return true;
  }

  /** The minute that runs; null before its first frame. */
  now(): Minute | null {
    const { count, ms, frames, scripts } = this;
    if (count === 0) return null;
    const slowest = Math.max(1, Math.floor(count / 100));
    let left = slowest;
    let slowMs = 0;
    for (let bin = BINS - 1; bin >= 0 && left > 0; bin -= 1) {
      const taken = Math.min(left, frames[bin]);
      slowMs += taken * (bin === BINS - 1 ? this.longestMs : (bin + 0.5) * BIN_MS);
      left -= taken;
    }
    return {
      minute: this.saved.minutes.length + 1,
      seconds: ms / 1000,
      fps: (1000 * count) / ms,
      middle: 1000 / valueAt(frames, count, 0.5),
      low: (1000 * slowest) / slowMs,
      longestMs: this.longestMs,
      jerks: this.jerks,
      scriptMs: valueAt(scripts, count, 0.5),
      picture: this.picture,
    };
  }

  private noteLong(frame: LongFrame) {
    const { longest } = this.saved;
    longest.push(frame);
    longest.sort((a, b) => b.ms - a.ms);
    longest.length = Math.min(longest.length, MOST_LONGEST);
  }
}

const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

const lineOf = ({ minute, seconds, fps, middle, low, longestMs, jerks, scriptMs, picture }: Minute, isRunning: boolean) =>
  `minute ${minute}${isRunning ? ` (${Math.round(seconds)} s so far)` : ""}: ${fps.toFixed(1)} a second, middle ${middle.toFixed(0)}, ` +
  `worst 1% ${low.toFixed(0)}, longest ${longestMs.toFixed(0)} ms, ${jerks} over ${LONG_MS} ms, script ${scriptMs.toFixed(1)} ms, ` +
  `picture down to ${Math.round(picture * 100)}%`;

/** The whole text. `facts`: lines about the phone and the page. */
export function writeReport(report: PlayReport, facts: readonly string[]): string {
  const { minutes, longest, playedMs, reloads } = report.saved;
  const running = report.now();
  return [
    "Greytrace on a phone",
    ...facts,
    "",
    `Played: ${clock(playedMs / 1000)}`,
    ...minutes.map((minute) => lineOf(minute, false)),
    ...(running ? [lineOf(running, true)] : []),
    ...(minutes.length === 0 && !running ? ["Nothing played yet."] : []),
    `Longest frames: ${longest.map(({ atS, ms }) => `${ms.toFixed(0)} ms at ${clock(atS)}`).join(", ") || "none over 50 ms"}`,
    `Loaded again: ${reloads.asked} by the player, ${reloads.inPlay} by itself in play, ${reloads.away} by itself in the background`,
  ].join("\n");
}

/** What was kept of the same tab; an empty one for anything unknown. */
export function readReport(text: string | null): SavedReport {
  try {
    const saved = JSON.parse(text ?? "") as Partial<SavedReport> | null;
    if (saved && Array.isArray(saved.minutes) && Array.isArray(saved.longest) && typeof saved.playedMs === "number" && saved.reloads) {
      return saved as SavedReport;
    }
  } catch {
    // Nothing there, or not ours.
  }
  return emptyReport();
}
