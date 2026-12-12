/**
 * Counts the asset requests AssetLoader starts (models, clips, textures,
 * audio) and how far each one has got, so the loading screen can show a real
 * percentage. A request counts as one item; while it downloads, its byte
 * progress (when the server sends a length) moves it from 0 to 1.
 */

const fractions = new Map<number, number>();
let nextId = 0;

export type AssetLoadHandle = {
  progress: (loaded: number, total: number) => void;
  done: () => void;
};

export function beginAssetLoad(): AssetLoadHandle {
  const id = nextId++;
  fractions.set(id, 0);
  return {
    progress: (loaded, total) => {
      if (total > 0 && fractions.has(id)) {
        // Hold a little back until the request has also parsed.
        fractions.set(id, Math.min(0.9, (loaded / total) * 0.9));
      }
    },
    done: () => {
      fractions.set(id, 1);
    },
  };
}

/** Wraps a request so it counts towards the loading percentage. */
export function trackAssetLoad<T>(request: Promise<T>): Promise<T> {
  const handle = beginAssetLoad();
  request.then(handle.done, handle.done);
  return request;
}

export type AssetLoadSnapshot = {
  started: number;
  completed: number;
  /** 0 to 1: items done plus byte progress of those in flight, over items started. */
  ratio: number;
};

export function getAssetLoadSnapshot(): AssetLoadSnapshot {
  let sum = 0;
  let completed = 0;
  for (const fraction of fractions.values()) {
    sum += fraction;
    if (fraction >= 1) completed += 1;
  }
  const started = fractions.size;
  return { started, completed, ratio: started > 0 ? sum / started : 0 };
}
