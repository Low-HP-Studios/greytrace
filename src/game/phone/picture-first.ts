import { isPhone } from "./phone-profile";

/**
 * On a phone a tap in the menu gives two jobs at once: the picture on the page, and the range behind it, which gets
 * the same gun or body ready for play. The page comes first, or one tap takes three times as long to be seen.
 */

/** The range waits no longer than this (ms). */
const LONGEST_MS = 800;

const showing = new Set<Promise<unknown>>();
let hasPicture = false;
/** Whether the menu has a 3D picture at the moment. */
export function setHasPicture(has: boolean) {
  hasPicture = has;
}

/** The page is getting this into its picture. */
export function showFirst<T>(work: Promise<T>): Promise<T> {
  if (!isPhone) return work;
  showing.add(work);
  const done = () => void showing.delete(work);
  work.then(done, done);
  return work;
}

/** For what the range does after a tap in the menu. Resolves at once on a PC and before the menu's first 3D picture. */
export async function afterPicture(): Promise<void> {
  if (!isPhone || !hasPicture) return;
  // The page may hear of the tap after the range.
  await new Promise((resolve) => { setTimeout(resolve); });
  if (showing.size === 0) return;
  let timer: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([Promise.allSettled([...showing]), new Promise((resolve) => { timer = setTimeout(resolve, LONGEST_MS); })]);
  clearTimeout(timer);
}
