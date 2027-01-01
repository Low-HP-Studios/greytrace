import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
// First: the styles of the pages go over those of the frame.
import { MenuFrame } from "./menu/MenuFrame";
import { CareerPage } from "./career/CareerPage";
import { type ChallengePick, ChallengesPage } from "./challenges/ChallengesPage";
import { hands } from "./input/hands";
import { padFocus } from "./input/focus/focus-move";
import { askToLook } from "./menu/customize/ask-to-look";
import { CharacterPart } from "./menu/customize/CharacterPart";
import { CustomizePage } from "./menu/customize/CustomizePage";
import { GunsPart } from "./menu/customize/GunsPart";
import { KnifePart } from "./menu/customize/KnifePart";
import type { Wear } from "./menu/customize/looking-at";
import "./menu/customize/customize.css";
import { holdInspector } from "./menu/inspector/use-inspector";
import { getListedMenuModes, getModeForMap, isModePlayable, type MenuMode } from "./menu/menu-modes";
import { getBackdrop } from "./menu/menu-pictures";
import type { CustomizePart, MenuTab } from "./menu/menu-tabs";
import { MovementPage, type MovementPick } from "./menu/movement/MovementPage";
import type { GhostChoice } from "./moves/ghost-choice";
import { Figure } from "./menu/play/Figure";
import { PlayPage } from "./menu/play/PlayPage";
import { type StorePiece, StorePage } from "./menu/store/StorePage";
import type { SuitChoice } from "./suits/catalog";
import type { HairId } from "./suits/hair-catalog";
import type { ControlBindings, MapId } from "./types";
import type { WeaponId, WeaponLoadout } from "./weapons/catalog";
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
  movementPick: MovementPick;
  onMovementPick: (pick: MovementPick) => void;
  onStartMovement: (pick: MovementPick) => void;
  movesGhost: GhostChoice;
  onMovesGhost: (ghost: GhostChoice) => void;
  onOpenSettings: () => void;
  /** The settings window covers it: no key or Tab reaches the menu. */
  behindSettings: boolean;
  selectedCharacterId: string;
  suit: SuitChoice;
  /** The hair a body brings as long as he has picked none. */
  hairOf: (characterId: string) => HairId | null;
  /** Equip under Customize: everything it changes at once. */
  onWear: (wear: Wear) => void;
  selectedMapId: MapId;
  onMapSelect: (mapId: MapId) => void;
  /** What the range needs first is loaded. */
  deferredAssetsEnabled: boolean;
  loadout: WeaponLoadout;
  playOpensFullscreen: boolean;
  /** The one key of each action that is shown. */
  shownKeys: ControlBindings;
};

/** Where a controller begins on each page. */
const STARTS: Record<Exclude<MenuTab, "customize"> | CustomizePart, string> = {
  play: ".gt-playpage .gt-play",
  challenges: '.gt-ch-list [aria-checked="true"]',
  movement: '.gt-mv [role="radio"][aria-checked="true"]',
  store: ".gt-locker .gt-play",
  career: '.gt-cr-kinds [role="radio"]',
  guns: '.gt-cz-list [aria-checked="true"]',
  knife: '.gt-cz-tiles [aria-checked="true"]',
  character: '.gt-cz-tiles [role="radio"][aria-checked="true"]',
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
  movementPick,
  onMovementPick,
  onStartMovement,
  movesGhost,
  onMovesGhost,
  onOpenSettings,
  behindSettings,
  selectedCharacterId,
  suit,
  hairOf,
  onWear,
  selectedMapId,
  onMapSelect,
  deferredAssetsEnabled,
  loadout,
  playOpensFullscreen,
  shownKeys,
}: ExperienceMenuOverlayProps) {
  const modes = useMemo(getListedMenuModes, []);
  const [selectedModeId, setSelectedModeId] = useState(() => getModeForMap(selectedMapId).id);
  const [part, setPart] = useState<CustomizePart>("guns");
  /** The gun he sees there; at first the one he carried last. */
  const [gun, setGun] = useState<WeaponId>(loadout.primary);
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

  /** To the page of the movement maps and back, with the button he pressed gone. A controller finds its place by itself. */
  const goTo = (page: "play" | "movement") => {
    onTabChange(page);
    if (hands.device !== "pad") document.getElementById("gt-tab-play")?.focus();
  };

  const place = selectedMode.mapId ?? "range";

  /** From the store: he only looks at it, on the gun he has looked at there. */
  const showUnderCustomize = (finish: FinishId, piece: StorePiece) => {
    if (piece.gun) {
      askToLook({ gun: piece.gun, look: { finish } });
      setGun(piece.gun);
    } else if (piece.melee) askToLook({ look: { melee: piece.melee } });
    showPart(piece.gun ? "guns" : "knife");
    onTabChange("customize");
    document.getElementById("gt-tab-customize")?.focus();
  };

  return (
    <MenuFrame
      tab={tab}
      onTabChange={onTabChange}
      pageId={`page-${page}`}
      start={STARTS[page]}
      backdrop={getBackdrop(tab, tab === "movement" ? movementPick : place, part)}
      figure={tab === "play"
        ? <Figure place={place} characterId={selectedCharacterId} suit={suit} loadout={loadout} canLoad={deferredAssetsEnabled} />
        : null}
      account={account}
      onOpenSettings={onOpenSettings}
      behindSettings={behindSettings}
      playOpensFullscreen={playOpensFullscreen}
    >
      {tab === "play" ? <PlayPage modes={modes} mode={selectedMode} onSelectMode={handleModeSelect} onEnter={onEnterPractice} onShowMovement={() => goTo("movement")} /> : null}

      {tab === "challenges"
        ? (
          <ChallengesPage
            loadout={loadout}
            onLoadoutChange={(next) => onWear({ loadout: next })}
            pick={challengePick}
            onPick={onChallengePick}
            onStart={onStartChallenge}
          />
        )
        : null}

      {tab === "movement"
        ? (
          <MovementPage
            pick={movementPick}
            onPick={onMovementPick}
            onStart={onStartMovement}
            onBack={() => goTo("play")}
            ghost={movesGhost}
            onGhost={onMovesGhost}
          />
        )
        : null}

      {tab === "customize"
        ? (
          <CustomizePage part={part} onPartChange={showPart}>
            {part === "guns" ? <GunsPart gun={gun} onGunChange={setGun} loadout={loadout} onWear={onWear} /> : null}
            {part === "knife"
              ? <KnifePart loadout={loadout} onWear={onWear} characterId={selectedCharacterId} suit={suit} keys={shownKeys} />
              : null}
            {part === "character"
              ? <CharacterPart characterId={selectedCharacterId} suit={suit} hairOf={hairOf} loadout={loadout} onWear={onWear} />
              : null}
          </CustomizePage>
        )
        : null}

      {tab === "store" ? <StorePage loadout={loadout} onSee={showUnderCustomize} /> : null}
      {tab === "career" ? <CareerPage onShowChallenges={showChallenges} /> : null}
    </MenuFrame>
  );
}
