import { useState } from "react";
import type { SettingsTabId } from "./settings-constants";

/** What the settings window remembers while it is closed. */
export function useSettingsModalState() {
  const [menuTab, setMenuTab] = useState<SettingsTabId>("sensitivity");
  const [crosshairSubTab, setCrosshairSubTab] = useState<"crosshair" | "sights">("crosshair");
  const [settingsImportDraft, setSettingsImportDraft] = useState("");

  return {
    menuTab,
    setMenuTab,
    crosshairSubTab,
    setCrosshairSubTab,
    settingsImportDraft,
    setSettingsImportDraft,
  };
}

export type SettingsModalState = ReturnType<typeof useSettingsModalState>;
