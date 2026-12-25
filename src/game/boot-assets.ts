import { loadGlbAsset, type PreloadManifestEntry } from "./AssetLoader";
import type { AudioBufferKey, AudioManager } from "./Audio";
import type { PracticeMapDefinition } from "./scene/practice-maps";
import { loadCharacterClipSet } from "./scene/character-clip-set";

export const TARGET_CHARACTER_MODEL_URL =
  "/assets/models/character/base/gt_m_body_noedge.glb";
// The target body's own clip set (idle + death); see scene/character-clip-set.ts.
export const TARGET_CHARACTER_ANIMATION_URL =
  "/assets/models/character/base/gt_m_anims_noedge.glb";

const DEFERRED_AUDIO_KEYS: readonly AudioBufferKey[] = [
  "rifleShot",
  "sniperShot",
  "sniperShell",
  "rifleReload",
  "sniperReload",
  "dryFire",
  "footstepLeft",
  "footstepRight",
  "footstepSometimes",
  "crouchEnter",
  "slide1",
  "slide2",
  "slide3",
  "hit",
  "uiHover",
  "uiPress",
];

const AUDIO_LABELS: Record<AudioBufferKey, string> = {
  rifleShot: "Rifle shot audio",
  sniperShot: "Sniper shot audio",
  sniperShell: "Sniper shell audio",
  rifleReload: "Rifle reload audio",
  sniperReload: "Sniper reload audio",
  dryFire: "Dry fire audio",
  footstepLeft: "Left footstep audio",
  footstepRight: "Right footstep audio",
  footstepSometimes: "Rare footstep audio",
  crouchEnter: "Crouch enter audio",
  slide1: "Slide audio 1",
  slide2: "Slide audio 2",
  slide3: "Slide audio 3",
  hit: "Hit sound",
  uiHover: "UI hover audio",
  uiPress: "UI press audio",
};

const AUDIO_WEIGHTS: Record<AudioBufferKey, number> = {
  rifleShot: 1.4,
  sniperShot: 1.4,
  sniperShell: 1.1,
  rifleReload: 1.1,
  sniperReload: 1.1,
  dryFire: 0.9,
  footstepLeft: 0.8,
  footstepRight: 0.8,
  footstepSometimes: 0.8,
  crouchEnter: 0.8,
  slide1: 0.9,
  slide2: 0.9,
  slide3: 0.9,
  hit: 0.8,
  uiHover: 0.45,
  uiPress: 0.45,
};

export function createDeferredBootPreloadManifest(
  audioManager: AudioManager,
): PreloadManifestEntry[] {
  return [
    {
      id: "target:character",
      label: "Target character",
      weight: 6,
      bucket: "asset",
      load: () => loadGlbAsset(TARGET_CHARACTER_MODEL_URL),
    },
    {
      id: "target:animations",
      label: "Target animations",
      weight: 4,
      bucket: "asset",
      load: () => loadCharacterClipSet(TARGET_CHARACTER_ANIMATION_URL),
    },
    ...DEFERRED_AUDIO_KEYS.map((key) => ({
      id: `audio:${key}`,
      label: AUDIO_LABELS[key],
      weight: AUDIO_WEIGHTS[key],
      bucket: "audio" as const,
      load: () => audioManager.prepareBuffer(key),
    })),
    {
      id: "audio:kill",
      label: "Kill sound",
      weight: 1,
      bucket: "audio",
      load: () => audioManager.prepareKillSound(),
    },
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
      break;
  }

  await Promise.all(requests);
}
