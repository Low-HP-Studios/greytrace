import * as THREE from "three";
import { loadPart } from "../parts/load-part";
import { type AssetLoadHandle, beginAssetLoad, trackAssetLoad } from "./load-progress";
import { readFile } from "./phone/files";
import { loadForPhone } from "./phone/load-for-phone";
import { phoneFile } from "./phone/phone-files";
import { isPhone } from "./phone/phone-profile";

export type GltfResult = {
  scene: THREE.Group;
  animations: THREE.AnimationClip[];
};

export type PreloadBucket = "asset" | "audio";

export type PreloadManifestEntry = {
  id: string;
  label: string;
  weight: number;
  bucket: PreloadBucket;
  load: () => Promise<unknown>;
};

export type PreloadManifestProgress = {
  completedWeight: number;
  totalWeight: number;
  completedCount: number;
  totalCount: number;
  ratio: number;
  currentLabel: string;
};

const glbCache = new Map<string, Promise<THREE.Group | null>>();
const gltfFullCache = new Map<string, Promise<GltfResult | null>>();
const audioBufferCache = new Map<string, Promise<AudioBuffer | null>>();

THREE.Cache.enabled = true;

/**
 * Keeps a request for whoever asks next, unless it ends in null: then the next
 * one tries again. For files that have to be there; a sound that may be missing
 * is asked for at every shot, so those keep the null.
 */
export function keepIfLoaded<T>(cache: Map<string, Promise<T | null>>, key: string, request: Promise<T | null>): Promise<T | null> {
  cache.set(key, request);
  void request.then((result) => {
    if (result === null && cache.get(key) === request) cache.delete(key);
  });
  return request;
}

async function readGlb(file: string, tracker: AssetLoadHandle): Promise<GltfResult | null> {
  const { GLTFLoader } = await loadPart("models", () => import("three/examples/jsm/loaders/GLTFLoader.js"));
  const loader = new GLTFLoader();
  if (!isPhone) {
    return new Promise((resolve, reject) => {
      loader.load(encodeURI(file), resolve, (event) => tracker.progress(event.loaded, event.total), reject);
    });
  }
  const bytes = await readFile(file, tracker.progress);
  return bytes && loader.parseAsync(bytes, "");
}

export function loadGlbAsset(url: string): Promise<THREE.Group | null> {
  const cacheKey = encodeURI(phoneFile(url));
  const cached = glbCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const tracker = beginAssetLoad();
  const request = (async () => {
    try {
      const gltf = await loadForPhone(url, (file) => readGlb(file, tracker));
      return gltf && gltf.scene;
    } catch {
      return null;
    }
  })();

  request.then(tracker.done, tracker.done);
  return keepIfLoaded(glbCache, cacheKey, request);
}

export function loadGlbWithAnimations(url: string): Promise<GltfResult | null> {
  const cacheKey = encodeURI(phoneFile(url));
  const cached = gltfFullCache.get(cacheKey);
  if (cached) return cached;

  const tracker = beginAssetLoad();
  const request = (async () => {
    try {
      const gltf = await loadForPhone(url, (file) => readGlb(file, tracker));
      return gltf && { scene: gltf.scene, animations: gltf.animations };
    } catch {
      return null;
    }
  })();

  request.then(tracker.done, tracker.done);
  return keepIfLoaded(gltfFullCache, cacheKey, request);
}

/** A PC takes these packed too, the same samples in a third of the bytes: it loads those of all guns. Not on the dev server, where they are made. */
const PACKED_GUN_SOUNDS = import.meta.env.DEV ? /^$/ : /^\/assets\/audio\/weapons\//;

export function loadAudioBuffer(
  context: BaseAudioContext,
  url: string,
): Promise<AudioBuffer | null> {
  const cacheKey = `${url}::${context.sampleRate}`;
  const cached = audioBufferCache.get(cacheKey);
  if (cached) {
    return cached;
  }

  const request = (async () => {
    const bytes = await readFile(phoneFile(url, isPhone || PACKED_GUN_SOUNDS.test(url)));
    if (!bytes) {
      return null;
    }

    try {
      // decodeAudioData mutates / detaches buffers in some engines, so hand it a copy.
      const cloned = bytes.slice(0);
      return await context.decodeAudioData(cloned);
    } catch {
      return null;
    }
  })();

  trackAssetLoad(request);
  // The line of a phone can be gone for a moment: the next one who wants the sound asks again.
  if (isPhone) return keepIfLoaded(audioBufferCache, cacheKey, request);
  audioBufferCache.set(cacheKey, request);
  return request;
}

type RunPreloadManifestOptions = {
  concurrency?: Partial<Record<PreloadBucket, number>>;
  onProgress?: (progress: PreloadManifestProgress) => void;
};

export async function runPreloadManifest(
  entries: PreloadManifestEntry[],
  options: RunPreloadManifestOptions = {},
): Promise<{ errors: Array<{ id: string; error: unknown }> }> {
  const totalCount = entries.length;
  const totalWeight = entries.reduce(
    (sum, entry) => sum + Math.max(0.0001, entry.weight),
    0,
  );
  let completedCount = 0;
  let completedWeight = 0;
  let currentLabel = entries[0]?.label ?? "Ready";

  const reportProgress = () => {
    options.onProgress?.({
      completedWeight,
      totalWeight,
      completedCount,
      totalCount,
      ratio: totalWeight > 0 ? completedWeight / totalWeight : 1,
      currentLabel,
    });
  };

  reportProgress();

  if (entries.length === 0) {
    return { errors: [] };
  }

  const errors: Array<{ id: string; error: unknown }> = [];
  const concurrency = {
    asset: options.concurrency?.asset ?? 3,
    audio: options.concurrency?.audio ?? 2,
  } satisfies Record<PreloadBucket, number>;

  const runBucket = async (bucket: PreloadBucket) => {
    const bucketEntries = entries.filter((entry) => entry.bucket === bucket);
    if (bucketEntries.length === 0) {
      return;
    }

    let nextIndex = 0;
    const workerCount = Math.max(1, concurrency[bucket]);

    const runNext = async (): Promise<void> => {
      const entry = bucketEntries[nextIndex];
      nextIndex += 1;

      if (!entry) {
        return;
      }

      currentLabel = entry.label;
      reportProgress();

      try {
        await entry.load();
      } catch (error) {
        console.warn("[AssetLoader] Preload entry failed:", entry.id, error);
        errors.push({ id: entry.id, error });
      } finally {
        completedCount += 1;
        completedWeight += Math.max(0.0001, entry.weight);
        currentLabel = completedCount >= totalCount ? "Ready" : entry.label;
        reportProgress();
      }

      await runNext();
    };

    await Promise.all(
      Array.from(
        { length: Math.min(workerCount, bucketEntries.length) },
        () => runNext(),
      ),
    );
  };

  await Promise.all([runBucket("asset"), runBucket("audio")]);

  currentLabel = "Ready";
  reportProgress();

  return { errors };
}
