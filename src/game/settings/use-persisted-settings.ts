import { useCallback, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { sharedAudioManager, type AudioVolumeSettings } from "../Audio";
import { normalizePlayableCharacterId } from "../characters";
import type {
  GameSettings,
  HudOverlayToggles,
  MapId,
  StressModeCount,
} from "../types";
import type { SuitChoice } from "../suits/catalog";
import type { WeaponLoadout } from "../weapons/catalog";
import {
  loadPersistedSettings,
  parsePersistedSettings,
  savePersistedSettings,
  SETTINGS_VERSIONS,
} from "./settings-storage";
import { nextStatsBarMode } from "./stats-bar-mode";

/**
 * Everything the browser remembers between visits: loaded once, saved on every
 * change, and copied or imported as one JSON profile.
 */
export function usePersistedSettings() {
  const persistedSettings = useMemo(loadPersistedSettings, []);
  const [settings, setSettings] = useState<GameSettings>(
    persistedSettings.settings,
  );
  const [hudPanels, setHudPanels] = useState<HudOverlayToggles>(
    persistedSettings.hudPanels,
  );
  const [stressCount, setStressCount] = useState<StressModeCount>(
    persistedSettings.stressCount,
  );
  const [audioVolumes, setAudioVolumes] = useState<AudioVolumeSettings>(
    persistedSettings.audioVolumes,
  );
  const [selectedCharacterId, setSelectedCharacterId] = useState<string>(
    normalizePlayableCharacterId(persistedSettings.selectedCharacterId),
  );
  const [selectedMapId, setSelectedMapId] = useState<MapId>(
    persistedSettings.selectedMapId,
  );

  const handleCharacterSelect = useCallback((characterId: string) => {
    setSelectedCharacterId(normalizePlayableCharacterId(characterId));
  }, []);

  const handleLoadoutChange = useCallback((next: WeaponLoadout) => {
    setSettings((prev) => ({ ...prev, loadout: next }));
  }, []);

  const handleSuitChange = useCallback((next: SuitChoice) => {
    setSettings((prev) => ({ ...prev, suit: next }));
  }, []);

  const settingsProfileJson = useMemo(
    () =>
      JSON.stringify(
        {
          ...SETTINGS_VERSIONS,
          settings,
          hudPanels,
          stressCount,
          audioVolumes,
          selectedCharacterId,
          selectedMapId,
        },
        null,
        2,
      ),
    [
      settings,
      hudPanels,
      stressCount,
      audioVolumes,
      selectedCharacterId,
      selectedMapId,
    ],
  );

  const handleCopySettingsProfile = useCallback(async () => {
    if (!navigator.clipboard) {
      toast.error("Clipboard API is unavailable in this runtime.");
      return;
    }
    try {
      await navigator.clipboard.writeText(settingsProfileJson);
      toast.success("Settings profile copied.");
    } catch (error) {
      toast.error("Failed to copy settings profile.", {
        description: error instanceof Error ? error.message : "Unknown clipboard error.",
      });
    }
  }, [settingsProfileJson]);

  const importSettingsProfile = useCallback((json: string) => {
    const raw = json.trim();
    if (!raw) {
      toast.error("Paste a settings profile JSON before importing.");
      return;
    }

    try {
      const parsed = JSON.parse(raw) as unknown;
      const normalizedInput =
        parsed && typeof parsed === "object" && "settings" in parsed
          ? parsed
          : { settings: parsed };
      const next = parsePersistedSettings(normalizedInput);
      setSettings(next.settings);
      setHudPanels(next.hudPanels);
      setStressCount(next.stressCount);
      setAudioVolumes(next.audioVolumes);
      setSelectedCharacterId(next.selectedCharacterId);
      setSelectedMapId(next.selectedMapId);
      toast.success("Settings profile imported.");
    } catch (error) {
      toast.error("Invalid settings profile JSON.", {
        description: error instanceof Error ? error.message : "Unknown JSON parse error.",
      });
    }
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "KeyP" || event.repeat) {
        return;
      }

      setHudPanels((prev) => ({
        ...prev,
        statsBar: nextStatsBarMode(prev.statsBar),
      }));
    };

    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    savePersistedSettings({
      settings,
      hudPanels,
      stressCount,
      audioVolumes,
      selectedCharacterId,
      selectedMapId,
    });
  }, [
    settings,
    hudPanels,
    stressCount,
    audioVolumes,
    selectedCharacterId,
    selectedMapId,
  ]);

  useEffect(() => {
    sharedAudioManager.setVolumes(audioVolumes);
  }, [audioVolumes]);

  return {
    settings,
    setSettings,
    hudPanels,
    setHudPanels,
    stressCount,
    audioVolumes,
    setAudioVolumes,
    selectedCharacterId,
    handleCharacterSelect,
    selectedMapId,
    setSelectedMapId,
    handleLoadoutChange,
    handleSuitChange,
    settingsProfileJson,
    handleCopySettingsProfile,
    importSettingsProfile,
  };
}

export type PersistedSettingsState = ReturnType<typeof usePersistedSettings>;
