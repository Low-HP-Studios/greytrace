import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
// First: the styles of the pages go over those of the frame.
import { MenuFrame } from "./menu/MenuFrame";
import { CareerPage } from "./career/CareerPage";
import { type ChallengePick, ChallengesPage } from "./challenges/ChallengesPage";
import { padFocus } from "./input/focus/focus-move";
import { CharacterPage } from "./menu/CharacterPage";
import { askToLook } from "./menu/customize/ask-to-look";
import { CustomizePage } from "./menu/customize/CustomizePage";
import { type GunSlot, GunsPage } from "./menu/GunsPage";
import { holdInspector } from "./menu/inspector/use-inspector";
import { getListedMenuModes, getModeForMap, isModePlayable, type MenuMode } from "./menu/menu-modes";
import { getBackdrop } from "./menu/menu-pictures";
import type { CustomizePart, MenuTab } from "./menu/menu-tabs";
import { PlayPage } from "./menu/play/PlayPage";
import { type StorePiece, StorePage } from "./menu/store/StorePage";
import type { SuitChoice } from "./suits/catalog";
import type { ControlBindings, MapId } from "./types";
import { getWeapon, type WeaponLoadout } from "./weapons/catalog";
import type { FinishId } from "./weapons/finishes/catalog";

type ExperienceMenuOverlayProps = {
  /** Kept outside: the menu is gone during play, and a run comes back to Challenges. */
  tab: MenuTab;
  onTabChange: (tab: MenuTab) => void;
  /** The corner for who plays. */
  account: ReactNode;
  onEnterPractice: () => void;
  challengePick: ChallengePick;
  onChallengePick: (pick: ChallengePick) => void;
  onStartChallenge: () => void;
  onOpenSettings: () => void;
  /** The settings window covers it: no key or Tab reaches the menu. */
  behindSettings: boolean;
  selectedCharacterId: string;
  onCharacterSelect: (characterId: string) => void;
  suit: SuitChoice;
  onSuitChange: (next: SuitChoice) => void;
  selectedMapId: MapId;
  onMapSelect: (mapId: MapId) => void;
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  playOpensFullscreen: boolean;
  /** The one key of each action that is shown. */
  shownKeys: ControlBindings;
};

/** Where a controller begins on each page. */
const STARTS: Record<Exclude<MenuTab, "customize"> | CustomizePart, string> = {
  play: ".gt-playpage .gt-play",
  challenges: '.gt-ch-list [aria-checked="true"]',
  store: ".gt-locker .gt-play",
  career: '.gt-cr-kinds [role="radio"]',
  guns: ".gt-gun-row.is-shown",
  knife: '.is-melee [aria-checked="true"]',
  character: '.gt-pages-left [aria-checked="true"]',
};

/** The menu: which page is up in its frame, and what the pages share. */
export function ExperienceMenuOverlay({
  tab,
  onTabChange,
  account,
  onEnterPractice,
  challengePick,
  onChallengePick,
  onStartChallenge,
  onOpenSettings,
  behindSettings,
  selectedCharacterId,
  onCharacterSelect,
  suit,
  onSuitChange,
  selectedMapId,
  onMapSelect,
  loadout,
  onLoadoutChange,
  playOpensFullscreen,
  shownKeys,
}: ExperienceMenuOverlayProps) {
  const modes = useMemo(getListedMenuModes, []);
  const [selectedModeId, setSelectedModeId] = useState(() => getModeForMap(selectedMapId).id);
  const [part, setPart] = useState<CustomizePart>("guns");
  /** Which of the two carried guns is shown. */
  const [gunSlot, setGunSlot] = useState<GunSlot>("primary");
  const page = tab === "customize" ? part : tab;

  // The 3D view under Customize stays ready while the menu is up and goes when play starts.
  useEffect(holdInspector, []);

  const selectedMode = useMemo(() => {
    const mode = modes.find((entry) => entry.id === selectedModeId);
    if (mode && mode.mapId === selectedMapId) return mode;
    return modes.find((entry) => entry.mapId === selectedMapId) ??
      modes.find(isModePlayable) ??
      getModeForMap(selectedMapId);
  }, [modes, selectedMapId, selectedModeId]);

  // A saved map whose mode is not listed (an internal mode on the live site)
  // falls back to the first listed mode.
  useEffect(() => {
    if (isModePlayable(selectedMode) && selectedMode.mapId !== selectedMapId) {
      onMapSelect(selectedMode.mapId);
    }
  }, [onMapSelect, selectedMapId, selectedMode]);

  const handleModeSelect = useCallback((mode: MenuMode) => {
    if (!isModePlayable(mode)) return;
    setSelectedModeId(mode.id);
    onMapSelect(mode.mapId);
  }, [onMapSelect]);

  const showPart = (next: CustomizePart) => {
    // A controller begins at what that part shows now, not where it was there before.
    if (next !== part) padFocus.forgetPages(`page-${next}`);
    setPart(next);
  };

  const showChallenges = () => {
    onTabChange("challenges");
    // The button he pressed goes with its page.
    document.getElementById("gt-tab-challenges")?.focus();
  };

  /** From the store: he only looks at it, on the gun he has looked at there. */
  const showUnderCustomize = (finish: FinishId, { gun, melee }: StorePiece) => {
    if (gun) {
      askToLook({ gun, look: { finish } });
      setGunSlot(getWeapon(gun).slot);
    } else if (melee) askToLook({ look: { melee } });
    showPart(gun ? "guns" : "knife");
    onTabChange("customize");
    document.getElementById("gt-tab-customize")?.focus();
  };

  return (
    <MenuFrame
      tab={tab}
      onTabChange={onTabChange}
      pageId={`page-${page}`}
      start={STARTS[page]}
      backdrop={getBackdrop(tab, selectedMode.mapId ?? "range", part)}
      account={account}
      onOpenSettings={onOpenSettings}
      behindSettings={behindSettings}
      playOpensFullscreen={playOpensFullscreen}
    >
      {tab === "play" ? <PlayPage modes={modes} mode={selectedMode} onSelectMode={handleModeSelect} onEnter={onEnterPractice} /> : null}

      {tab === "challenges"
        ? (
          <ChallengesPage
            loadout={loadout}
            onLoadoutChange={onLoadoutChange}
            pick={challengePick}
            onPick={onChallengePick}
            onStart={onStartChallenge}
          />
        )
        : null}

      {tab === "customize"
        ? (
          <CustomizePage part={part} onPartChange={showPart}>
            {part === "character"
              ? (
                <CharacterPage
                  characterId={selectedCharacterId}
                  onCharacterPick={onCharacterSelect}
                  suit={suit}
                  onSuitPick={onSuitChange}
                  loadout={loadout}
                />
              )
              : (
                <GunsPage
                  slot={part === "knife" ? "melee" : gunSlot}
                  onSlotChange={(slot) => {
                    if (slot !== "melee") setGunSlot(slot);
                    showPart(slot === "melee" ? "knife" : "guns");
                  }}
                  loadout={loadout}
                  onLoadoutChange={onLoadoutChange}
                  characterId={selectedCharacterId}
                  suit={suit}
                  keys={shownKeys}
                />
              )}
          </CustomizePage>
        )
        : null}

      {tab === "store" ? <StorePage loadout={loadout} onSee={showUnderCustomize} /> : null}
      {tab === "career" ? <CareerPage onShowChallenges={showChallenges} /> : null}
    </MenuFrame>
  );
}
