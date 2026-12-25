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
  readSettingsProfile,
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
    try {
      await navigator.clipboard.writeText(settingsProfileJson);
      toast.success("Settings profile copied.");
    } catch {
      toast.error("Your browser did not let the game copy.", {
        description: "Select the text under Current profile and copy it with Ctrl+C.",
      });
    }
  }, [settingsProfileJson]);

  const importSettingsProfile = useCallback((json: string) => {
    if (!json.trim()) {
      toast.error("Paste a settings profile into the box first.");
      return;
    }
    const next = readSettingsProfile(json);
    if (!next) {
      toast.error("This text is not a settings profile.", {
        description: "Nothing was changed. Copy a whole profile, from the first { to the last }, and try again.",
      });
      return;
    }
    setSettings(next.settings);
    setHudPanels(next.hudPanels);
    setStressCount(next.stressCount);
    setAudioVolumes(next.audioVolumes);
    setSelectedCharacterId(next.selectedCharacterId);
    setSelectedMapId(next.selectedMapId);
    toast.success("Settings profile imported.");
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

  useEffect(() => {
    sharedAudioManager.setKillSound(settings.killSound, settings.killRise);
  }, [settings.killSound, settings.killRise]);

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
