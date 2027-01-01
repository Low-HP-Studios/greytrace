import { loadGlbAsset, type PreloadManifestEntry } from "./AssetLoader";
import { ROBOT } from "./characters";
import type { AudioManager } from "./Audio";
import type { PracticeMapDefinition } from "./scene/practice-maps";

export function createDeferredBootPreloadManifest(
  audioManager: AudioManager,
): PreloadManifestEntry[] {
  return [
    {
      id: "target:character",
      label: "Target character",
      weight: 6,
      bucket: "asset",
      load: () => loadGlbAsset(ROBOT.modelUrl),
    },
    { id: "audio:buttons", label: "Button sounds", weight: 0.9, bucket: "audio", load: () => audioManager.prepareUi() },
    { id: "audio:hits", label: "Hit sounds", weight: 0.8, bucket: "audio", load: () => audioManager.prepareHits() },
    { id: "audio:steps", label: "Footsteps", weight: 2, bucket: "audio", load: () => audioManager.prepareSteps() },
  ];
}

export async function preloadPracticeMapAssets(
  practiceMap: PracticeMapDefinition,
): Promise<void> {
  const requests: Array<Promise<unknown>> = [];

  switch (practiceMap.world) {
    case "range":
    case "movement":
    case "saltern":
    case "moves":
      break;
  }

  await Promise.all(requests);
}
