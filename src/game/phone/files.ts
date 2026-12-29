import { loadPicture } from "../hud/rack/preload-pictures";
import { type FileList, FileStore, type StoreProgress } from "./file-store";
import { isPhone } from "./phone-profile";

const DISK = "greytrace-files";
/** From the page's first moment on, the loading screen waits this long for all files; the rest comes behind the menu. */
const WAIT_FOR_ALL_MS = 20_000;

const wait = (ms: number) => new Promise<void>((resolve) => { setTimeout(resolve, ms); });

/** The list has a file of its own, which only a phone loads. */
async function loadList(): Promise<FileList> {
  const load = () => import("virtual:phone-files").then((list) => list.default);
  return load().catch(() => wait(1500).then(load));
}

const canUnpack = typeof DecompressionStream === "function";
/** Both are only there on a safe line (https), not when a phone opens the dev server by its number. */
const hasChecksums = typeof crypto !== "undefined" && crypto.subtle !== undefined && typeof caches !== "undefined";

const toHex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** What a phone has of the game's files (file-store.ts); null on a PC, which loads them as ever. */
export const phoneFiles = isPhone
  ? new FileStore({
    list: loadList,
    fetch: (url, init) => fetch(url, init),
    openDisk: () => caches.open(DISK),
    unpack: canUnpack
      ? (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer()
      : null,
    checksum: hasChecksums ? async (bytes) => toHex(await crypto.subtle.digest("SHA-256", bytes)) : null,
    loadPicture,
    wait,
    // The dev server speaks the old way: six at once, and one of them has to be free for what he taps.
    most: import.meta.env.DEV ? 4 : 24,
  })
  : null;

/** For a PC. A file that broke off on its way is asked for once more: a gun would keep a wrong sound for it. */
async function fetchBytes(url: string): Promise<ArrayBuffer | null> {
  const load = async () => {
    const response = await fetch(url);
    return response.ok ? await response.arrayBuffer() : null;
  };
  try {
    return await load().catch(() => wait(300).then(load));
  } catch {
    return null;
  }
}

/** Null: it cannot be had. `onProgress`: only while it comes over the line. */
export async function readFile(url: string, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer | null> {
  return phoneFiles ? phoneFiles.read(url, onProgress) : fetchBytes(url);
}

/** Null: it cannot be had, or is no JSON. */
export async function readJson<T>(url: string): Promise<T | null> {
  try {
    const bytes = await readFile(url);
    return bytes && JSON.parse(new TextDecoder().decode(bytes)) as T;
  } catch {
    return null;
  }
}

/** A picture for a texture, on a phone: as `ImageBitmapLoader` gives it on a PC. */
export async function readBitmap(url: string, options: ImageBitmapOptions): Promise<ImageBitmap | null> {
  const bytes = await readFile(url);
  return bytes && createImageBitmap(new Blob([bytes]), options);
}

/** He has asked his browser to save data: only what is needed is loaded, when it is. */
const savesData = () => (navigator as { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** Fetches everything he can click, and says when the loading screen may go: once all of it is there, or it took too long. */
export async function fetchEverything(choice: Parameters<typeof import("./file-plan").planFiles>[1]): Promise<void> {
  if (!phoneFiles || savesData()) return;
  const [{ planFiles }, list] = await Promise.all([import("./file-plan"), loadList()]).catch(() => [{ planFiles: () => [] }, {}] as const);
  phoneFiles.fetchAhead(planFiles(list, choice));
  window.addEventListener("online", () => phoneFiles?.tryAgain());
  // eslint-disable-next-line no-restricted-properties -- real time: how long the page is open
  await phoneFiles.whenAllThere(Math.max(0, WAIT_FOR_ALL_MS - performance.now()));
}

export const getFileProgress = (): StoreProgress => phoneFiles?.progress ?? { there: 0, total: 0, left: 0 };
