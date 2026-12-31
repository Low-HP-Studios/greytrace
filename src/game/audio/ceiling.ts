const level = (db: number) => 10 ** (db / 20);

/**
 * The most the range may send to the ears. With every volume at 100% shots,
 * echo, hits and kills together pass full scale by up to 4 dB, and the device
 * would cut the tops off flat. What is under `from` is not touched: at the
 * default volumes the loudest moment stays under it (-1.8 dB).
 */
export const CEILING = { from: level(-1.5), top: level(-0.3) } as const;

/** The curve knows sounds up to this loud (24 dB over full scale), in even steps with 0 in the middle. */
const REACH = 16;
const POINTS = 8193;

/** What a value becomes: itself, and over `from` it bends softly toward `top`. */
const bend = (value: number) => {
  const { from, top } = CEILING;
  const loud = Math.abs(value);
  return loud <= from ? value : Math.sign(value) * (from + (top - from) * Math.tanh((loud - from) / (top - from)));
};

/** What has to be added to a value to bend it: exactly 0 for everything under `from`. */
export const makeCeilingCurve = (): Float32Array<ArrayBuffer> =>
  Float32Array.from({ length: POINTS }, (_, i) => {
    const value = ((i * 2) / (POINTS - 1) - 1) * REACH;
    return bend(value) - value;
  });

/**
 * Sends `from` to the ears and keeps it under the ceiling. The sound itself
 * goes straight through; only what is too much is taken off beside it, so a
 * sound under the ceiling stays the same to the last digit. Without
 * oversampling, which would come late and shift the two against each other.
 */
export function connectUnderCeiling(context: BaseAudioContext, from: AudioNode): void {
  from.connect(context.destination);
  const quiet = context.createGain();
  quiet.gain.value = 1 / REACH;
  const tooMuch = context.createWaveShaper();
  tooMuch.curve = makeCeilingCurve();
  from.connect(quiet).connect(tooMuch).connect(context.destination);
}
