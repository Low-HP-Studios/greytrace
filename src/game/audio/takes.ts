import { loadAudioBuffer } from '../AssetLoader';

/**
 * Several takes in one file, so that a player asks for one file and not for a dozen. Each begins at a whole multiple of
 * `slotS`, in the order of the list; behind it is silence. scripts/audio/make_melee_sounds.py writes such files (`PACKS`).
 */
export type TakesFile<Sound extends string> = { slotS: number; takes: Record<Sound, number> };

/** Null: the file is missing. */
export async function loadTakes<Sound extends string>(
  context: BaseAudioContext, url: string, { slotS, takes }: TakesFile<Sound>,
): Promise<Map<Sound, AudioBuffer[]> | null> {
  const all = await loadAudioBuffer(context, url);
  if (!all) return null;
  const samples = all.getChannelData(0);
  const length = Math.floor(slotS * all.sampleRate);
  const cut = new Map<Sound, AudioBuffer[]>();
  let slot = 0;
  for (const sound of Object.keys(takes) as Sound[]) {
    cut.set(sound, Array.from({ length: takes[sound] }, () => {
      const from = Math.round(slot * slotS * all.sampleRate);
      slot += 1;
      const take = context.createBuffer(1, length, all.sampleRate);
      take.getChannelData(0).set(samples.subarray(from, from + length));
      return take;
    }));
  }
  return cut;
}
