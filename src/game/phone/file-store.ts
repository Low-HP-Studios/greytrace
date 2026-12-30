/**
 * The files of the game on a phone: fetched ahead, kept on its disk and handed out from there. Nothing stays in the
 * page's memory. Each file has its checksum on the list that comes with this version of the game, and is kept under
 * it: what an older version left behind is never handed out and goes at the next visit.
 *
 * A file somebody waits for comes first; those fetched ahead wait until nobody does. Without a disk to keep them on
 * (a private window, no space) every file is fetched when it is needed, as before.
 *
 * No timers of the game in here: all of it is real time.
 */

/** By address: start of its checksum (SHA-256, hex), bytes, and bytes of the packed copy if there is one. */
export type FileList = Readonly<Record<string, readonly [checksum: string, bytes: number, packed?: number]>>;

/** As much of the browser's Cache as is used. */
export type Disk = {
  match: (key: string) => Promise<Response | undefined>;
  put: (key: string, response: Response) => Promise<void>;
  delete: (key: string) => Promise<boolean>;
  keys: () => Promise<readonly { url: string }[]>;
};

export type StoreParts = {
  list: () => Promise<FileList>;
  fetch: (url: string, init: RequestInit) => Promise<Response>;
  /** Rejects where there is none. */
  openDisk: () => Promise<Disk>;
  /** Null: this browser cannot unpack, so it takes the whole file. */
  unpack: ((bytes: ArrayBuffer) => Promise<ArrayBuffer>) | null;
  /** Null: no checksums here, so nothing is kept. */
  checksum: ((bytes: ArrayBuffer) => Promise<string>) | null;
  /** A picture for the page itself: it is kept by the page's own cache, not here. False: it did not come. */
  loadPicture: (url: string) => Promise<boolean>;
  wait: (ms: number) => Promise<void>;
  /** Most files side by side: most are small, and what costs time is the way there and back. */
  most: number;
};

/** What is fetched ahead: a file, or a picture that the page shows by its address. */
export type Wanted = { url: string; isPicture?: boolean };

export type StoreProgress = {
  /** Bytes on the way over the line, of all that is wanted: there, and in all. */
  there: number;
  total: number;
  /** Files that are still to come. */
  left: number;
};

/** So many files are fetched ahead side by side in play. In the menu `StoreParts.most`, as long as their bytes stay under the second number. */
const AHEAD_IN_PLAY = 2;
const MOST_BYTES_AHEAD = 1_000_000;
/** A file fetched ahead is tried this often, with a wait before each new try. */
const MOST_TRIES = 4;
const AGAIN_AFTER_MS = 2500;
/** The line says nothing for this long: it is given up, and tried again. */
const SILENT_MS = 20_000;

const PICTURE = "&picture";
/** Pictures are asked for with a version of their own. */
const pathOf = (url: string) => url.split("?")[0];

type Way = {
  bytes: Promise<ArrayBuffer | null>;
  loaded: number;
  listeners: Set<(loaded: number, total: number) => void>;
  /** Somebody waits for it. */
  first: boolean;
  /** The line is at work on it. */
  onLine: boolean;
  /** The line has nothing more to do for it. */
  onArrived?: () => void;
};

export class FileStore {
  private files: FileList = {};
  private disk: Disk | null = null;
  /** On the disk, in this version. */
  private readonly kept = new Set<string>();
  /** Came at this visit or another one, in this version. The page's own cache has them, the disk only says so. */
  private readonly pictures = new Set<string>();
  private readonly ready: Promise<void>;
  private readonly under = new Map<string, Way>();
  private queue: Wanted[] = [];
  private readonly wanted = new Map<string, Wanted>();
  /** Of what is wanted: there, or given up. */
  private readonly over = new Set<string>();
  private readonly tries = new Map<string, number>();
  private missed: Wanted[] = [];
  private ahead = 0;
  private aheadBytes = 0;
  private playing = false;
  private readonly listeners = new Set<() => void>();

  constructor(private readonly parts: StoreParts) {
    this.ready = this.open();
  }

  private async open() {
    const [files, disk] = await Promise.all([
      this.parts.list().catch(() => ({}) as FileList),
      this.parts.checksum ? this.parts.openDisk().catch(() => null) : null,
    ]);
    this.files = files;
    if (!disk || Object.keys(files).length === 0) return;
    try {
      for (const { url } of await disk.keys()) {
        const { pathname, search } = new URL(url);
        const key = pathname + search;
        if (key === this.keyOf(pathname)) this.kept.add(pathname);
        else if (key === this.keyOf(pathname) + PICTURE) this.pictures.add(pathname);
        // Of an older version.
        else void disk.delete(url).catch(() => false);
      }
      this.disk = disk;
    } catch {
      this.kept.clear();
    }
  }

  private keyOf(url: string) {
    return `${url}?v=${this.files[url]?.[0]}`;
  }

  /** The file, from the disk or else from the line. Null: it cannot be had. */
  async read(url: string, onProgress?: (loaded: number, total: number) => void): Promise<ArrayBuffer | null> {
    await this.ready;
    const kept = this.kept.has(url) ? await this.fromDisk(url) : null;
    if (kept) return kept;
    const under = this.under.get(url);
    const way = under ?? this.start(url, true);
    if (onProgress) way.listeners.add(onProgress);
    const wasAhead = !way.first;
    way.first = true;
    const bytes = await way.bytes;
    // One fetched ahead that failed: once more, for him.
    return bytes ?? (wasAhead ? (this.under.get(url) ?? this.start(url, true)).bytes : null);
  }

  private async fromDisk(url: string): Promise<ArrayBuffer | null> {
    if (!this.disk) return null;
    try {
      const response = await this.disk.match(this.keyOf(url));
      const bytes = await response?.arrayBuffer();
      if (bytes) return await this.unpackFor(bytes, url);
    } catch {
      // The browser made room, or the file is broken.
    }
    this.kept.delete(url);
    void this.disk.delete(this.keyOf(url)).catch(() => false);
    return null;
  }

  /** As it is used. Files are kept as they came over the line. */
  private async unpackFor(bytes: ArrayBuffer, url: string): Promise<ArrayBuffer> {
    if (!this.files[url]?.[2] || !this.parts.unpack || !isPacked(bytes)) return bytes;
    return this.parts.unpack(bytes);
  }

  private start(url: string, first: boolean, onArrived?: () => void): Way {
    const way: Way = { loaded: 0, listeners: new Set(), bytes: Promise.resolve(null), first, onLine: true, onArrived };
    way.bytes = this.load(url, first, way).catch(() => null).then((bytes) => {
      this.under.delete(url);
      way.onLine = false;
      if (bytes) this.settle(url);
      this.tell();
      this.work();
      return bytes;
    });
    this.under.set(url, way);
    return way;
  }

  private async load(url: string, first: boolean, way: Way): Promise<ArrayBuffer | null> {
    const [checksum, , packed] = this.files[url] ?? [];
    if (packed && this.parts.unpack) {
      const small = await this.fetchBytes(`/assets/packed/${checksum}.bin`, first, way, packed).catch(() => null);
      if (small) this.arrive(way);
      const bytes = small && await this.unpackFor(small, url).catch(() => null);
      if (small && bytes && await this.isRight(bytes, checksum)) {
        await this.keep(url, small);
        return bytes;
      }
      way.loaded = 0;
    }
    const bytes = await this.fetchBytes(url, first, way);
    this.arrive(way);
    if (!bytes) return null;
    // Another one than on the list, as when a new version went live meanwhile: better than nothing, but not to keep.
    if (await this.isRight(bytes, checksum)) await this.keep(url, bytes);
    return bytes;
  }

  private arrive(way: Way) {
    way.onLine = false;
    way.onArrived?.();
    this.work();
  }

  /** Somebody waits for a file that is still on the line. */
  private isAsked() {
    for (const { first, onLine } of this.under.values()) if (first && onLine) return true;
    return false;
  }

  private async isRight(bytes: ArrayBuffer, checksum: string | undefined) {
    if (!checksum) return false;
    // Without checksums nothing is kept, but what unpacked well is good.
    if (!this.parts.checksum) return true;
    return (await this.parts.checksum(bytes)).startsWith(checksum);
  }

  private async keep(url: string, bytes: ArrayBuffer) {
    if (!this.disk) return;
    try {
      await this.disk.put(this.keyOf(url), new Response(bytes));
      this.kept.add(url);
    } catch {
      // No space left: the browser's own cache still has it.
      this.disk = null;
      this.kept.clear();
    }
  }

  private keepPicture(path: string) {
    if (this.pictures.has(path)) return;
    this.pictures.add(path);
    if (path in this.files) void this.disk?.put(this.keyOf(path) + PICTURE, new Response("")).catch(() => undefined);
  }

  /** Null: not there. A host may answer with its page instead, and say that all is well. */
  private async fetchBytes(url: string, first: boolean, way: Way, size?: number): Promise<ArrayBuffer | null> {
    const stop = new AbortController();
    let quiet = setTimeout(() => stop.abort(), SILENT_MS);
    try {
      const response = await this.parts.fetch(url, {
        signal: stop.signal,
        priority: first ? "high" : "low",
        // It is kept here: twice on his disk is once too often.
        ...(this.disk && url in this.files ? { cache: "no-store" } : null),
      } as RequestInit);
      if (!response.ok || response.headers.get("content-type")?.includes("text/html")) return null;
      const total = size ?? (Number(response.headers.get("content-length")) || 0);
      if (!response.body) return await response.arrayBuffer();
      const pieces: Uint8Array[] = [];
      for (const reader = response.body.getReader();;) {
        const { done, value } = await reader.read();
        if (done) break;
        clearTimeout(quiet);
        quiet = setTimeout(() => stop.abort(), SILENT_MS);
        pieces.push(value);
        way.loaded += value.length;
        for (const listener of way.listeners) listener(way.loaded, total);
        this.tell();
      }
      return await new Blob(pieces as BlobPart[]).arrayBuffer();
    } finally {
      clearTimeout(quiet);
    }
  }

  /** Fetches all of these, in this order, whenever nobody waits for a file. A later list takes the place of the one before. */
  fetchAhead(files: readonly Wanted[]): void {
    void this.ready.then(() => {
      for (const file of files) {
        this.wanted.set(file.url, file);
        if (file.isPicture ? this.pictures.has(pathOf(file.url)) : this.kept.has(file.url)) this.over.add(file.url);
      }
      // A picture that came at another visit is in the browser's cache. It is taken into the page last, and nobody waits for it.
      this.queue = [
        ...files.filter(({ url }) => !this.over.has(url) && !this.under.has(url)),
        ...files.filter(({ url, isPicture }) => isPicture && this.over.has(url)),
      ];
      this.tell();
      this.work();
    });
  }

  /** In play the line and the processor belong to the game. */
  setPlaying(playing: boolean): void {
    this.playing = playing;
    this.work();
  }

  private work() {
    while (!this.isAsked() && this.queue.length > 0 && this.ahead < (this.playing ? AHEAD_IN_PLAY : this.parts.most)) {
      const [next] = this.queue;
      const bytes = this.bytesOf(next);
      if (this.ahead > 0 && this.aheadBytes + bytes > MOST_BYTES_AHEAD) return;
      this.queue.shift();
      if (!next.isPicture && (this.over.has(next.url) || this.under.has(next.url))) continue;
      this.ahead += 1;
      this.aheadBytes += bytes;
      let onLine = true;
      const free = () => {
        if (!onLine) return;
        onLine = false;
        this.aheadBytes -= bytes;
        this.work();
      };
      void this.fetchOne(next, free).finally(() => {
        this.ahead -= 1;
        free();
        this.work();
      });
    }
  }

  private async fetchOne(file: Wanted, onArrived: () => void) {
    const { url } = file;
    const came = file.isPicture
      ? await this.parts.loadPicture(url).catch(() => false)
      : await this.start(url, false, onArrived).bytes !== null;
    if (came) {
      if (file.isPicture) this.keepPicture(pathOf(url));
      this.settle(url);
      return;
    }
    const tries = (this.tries.get(url) ?? 0) + 1;
    this.tries.set(url, tries);
    if (tries >= MOST_TRIES) {
      this.settle(url);
      this.missed.push(file);
      return;
    }
    await this.parts.wait(AGAIN_AFTER_MS * tries);
    this.queue.push(file);
  }

  /** What did not come, once more: the line may be back. */
  tryAgain(): void {
    for (const { url } of this.missed) this.tries.delete(url);
    this.queue.push(...this.missed.splice(0).filter(({ url }) => {
      if (!this.kept.has(url)) this.over.delete(url);
      return !this.kept.has(url);
    }));
    this.work();
  }

  private settle(url: string) {
    if (!this.wanted.has(url) || this.over.has(url)) return;
    this.over.add(url);
    this.tell();
  }

  private bytesOf({ url }: Wanted) {
    const [, bytes, packed] = this.files[pathOf(url)] ?? [];
    return (this.parts.unpack ? packed : undefined) ?? bytes ?? 0;
  }

  get progress(): StoreProgress {
    let there = 0;
    let total = 0;
    for (const file of this.wanted.values()) {
      const bytes = this.bytesOf(file);
      total += bytes;
      there += this.over.has(file.url) ? bytes : Math.min(bytes, this.under.get(file.url)?.loaded ?? 0);
    }
    return { there, total, left: this.wanted.size - this.over.size };
  }

  /** Resolves with whether everything wanted is there (or was given up); false after `limitMs`. */
  async whenAllThere(limitMs: number): Promise<boolean> {
    await this.ready;
    if (this.progress.left === 0) return true;
    return new Promise((resolve) => {
      const end = (all: boolean) => {
        this.listeners.delete(look);
        clearTimeout(timer);
        resolve(all);
      };
      const look = () => {
        if (this.over.size === this.wanted.size) end(true);
      };
      const timer = setTimeout(() => end(false), limitMs);
      this.listeners.add(look);
    });
  }

  private tell() {
    for (const listener of [...this.listeners]) listener();
  }
}

/** The first two bytes of a gzip file. A line may have unpacked it on the way. */
function isPacked(bytes: ArrayBuffer): boolean {
  const [a, b] = new Uint8Array(bytes, 0, Math.min(2, bytes.byteLength));
  return a === 0x1f && b === 0x8b;
}
