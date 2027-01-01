import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { sharedAudioManager, type AudioVolumeSettings } from "../Audio";
import { voiceOf } from "../audio/fight-voice";
import { normalizePlayableCharacterId } from "../characters";
import type {
  GameSettings,
  HudOverlayToggles,
  MapId,
  StressModeCount,
} from "../types";
import type { Wear } from "../menu/customize/looking-at";
import type { SuitChoice } from "../suits/catalog";
import { FIRST_HAIR, type HairId } from "../suits/hair-catalog";
import type { WeaponLoadout } from "../weapons/catalog";
import {
  isNewPlayer,
  loadPersistedSettings,
  type PersistedSettings,
  readSettingsProfile,
  savePersistedSettings,
  SAVED_VERSIONS,
  SETTINGS_STORAGE_KEY,
} from "./settings-storage";
import { nextStatsBarMode } from "./stats-bar-mode";

/** Where P is a letter, or picks an entry of a list. */
const TYPING = "textarea, select, input:not([type='range'], [type='checkbox'], [type='radio'])";

/**
 * Everything the browser remembers between visits: loaded once, saved on every
 * change, and copied or imported as one JSON profile. What another tab saves is
 * taken over here too, or the next change here would undo it.
 */
export function usePersistedSettings() {
  /** On the first visit, until hair is picked: each body then comes with its own (`FIRST_HAIR`). A saved choice is never touched. */
  const [firstVisit] = useState(isNewPlayer);
  const hairIsPicked = useRef(!firstVisit);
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

  /** The hair a body brings with it, or null once he has picked some. */
  const getFirstHair = useCallback((characterId: string): HairId | null =>
    hairIsPicked.current ? null : FIRST_HAIR[characterId.startsWith("f-") ? "f" : "m"], []);

  const handleCharacterSelect = useCallback((characterId: string) => {
    const id = normalizePlayableCharacterId(characterId);
    setSelectedCharacterId(id);
    const hair = getFirstHair(id);
    if (hair) setSettings((prev) => (prev.suit.hair === hair ? prev : { ...prev, suit: { ...prev.suit, hair } }));
  }, [getFirstHair]);

  const handleLoadoutChange = useCallback((next: WeaponLoadout) => {
    setSettings((prev) => ({ ...prev, loadout: next }));
  }, []);

  const handleSuitChange = useCallback((next: SuitChoice) => {
    setSettings((prev) => {
      if (next.hair !== prev.suit.hair) hairIsPicked.current = true;
      return { ...prev, suit: next };
    });
  }, []);

  /** Equip: whatever he looked at is worn from now on, in one go and so with one save. */
  const handleWear = useCallback(({ loadout, characterId, suit }: Wear) => {
    // The body first: hair he looked at goes over the one it brings.
    if (characterId !== undefined) handleCharacterSelect(characterId);
    if (suit?.hair !== undefined) hairIsPicked.current = true;
    if (!loadout && !suit) return;
    setSettings((prev) => ({
      ...prev,
      loadout: loadout ?? prev.loadout,
      suit: suit ? { ...prev.suit, ...suit } : prev.suit,
    }));
  }, [handleCharacterSelect]);

  const profile = useMemo<PersistedSettings>(
    () => ({
      settings,
      hudPanels,
      stressCount,
      audioVolumes,
      selectedCharacterId,
      selectedMapId,
    }),
    [
      settings,
      hudPanels,
      stressCount,
      audioVolumes,
      selectedCharacterId,
      selectedMapId,
    ],
  );

  const settingsProfileJson = useMemo(
    () => JSON.stringify({ ...SAVED_VERSIONS, ...profile }, null, 2),
    [profile],
  );

  const takeProfile = useCallback((next: PersistedSettings) => {
    hairIsPicked.current = true;
    setSettings(next.settings);
    setHudPanels(next.hudPanels);
    setStressCount(next.stressCount);
    setAudioVolumes(next.audioVolumes);
    setSelectedCharacterId(next.selectedCharacterId);
    setSelectedMapId(next.selectedMapId);
  }, []);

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
    takeProfile(next);
    toast.success("Settings profile imported.");
  }, [takeProfile]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "KeyP" || event.repeat) {
        return;
      }
      if (event.target instanceof Element && event.target.matches(TYPING)) {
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

  /** What another tab saved last. It is not saved again from here: two tabs would answer each other for ever. */
  const fromOtherTabRef = useRef<PersistedSettings | null>(null);
  useEffect(() => {
    // The browser tells only the tabs that did not write.
    const onStorage = ({ key, newValue }: StorageEvent) => {
      const next = key === SETTINGS_STORAGE_KEY && newValue ? readSettingsProfile(newValue) : null;
      if (!next) return;
      fromOtherTabRef.current = next;
      takeProfile(next);
    };
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, [takeProfile]);

  useEffect(() => {
    if (!isSameProfile(profile, fromOtherTabRef.current)) savePersistedSettings(profile);
  }, [profile]);

  useEffect(() => {
    sharedAudioManager.setVolumes(audioVolumes);
  }, [audioVolumes]);

  useEffect(() => {
    sharedAudioManager.setVoice(settings.voice ? voiceOf(selectedCharacterId) : null);
  }, [settings.voice, selectedCharacterId]);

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
    getFirstHair,
    handleWear,
    settingsProfileJson,
    handleCopySettingsProfile,
    importSettingsProfile,
    takeProfile,
  };
}

function isSameProfile(profile: PersistedSettings, other: PersistedSettings | null): boolean {
  return other !== null &&
    (Object.keys(profile) as (keyof PersistedSettings)[]).every((key) => profile[key] === other[key]);
}

export type PersistedSettingsState = ReturnType<typeof usePersistedSettings>;
