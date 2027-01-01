import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import "./menu/menu.css";
import type { MovementMapId } from "../sim/maps/moves/movement-map";
import { type PadHint, PadHints } from "./hud/PadPrint";
import { padFocus } from "./input/focus/focus-move";
import { padModel } from "./input/focus/pad-model";
import { useFocusLayer } from "./input/focus/use-focus-layer";
import { hands, useDevice } from "./input/hands";
import { CareerPage } from "./career/CareerPage";
import { type ChallengePick, ChallengesPage } from "./challenges/ChallengesPage";
import { CharacterPage } from "./menu/CharacterPage";
import { FullscreenPrompt } from "./menu/FullscreenPrompt";
import { useFullscreen } from "./menu/fullscreen";
import { type GunSlot, GunsPage, type ShownSlot } from "./menu/GunsPage";
import { holdInspector } from "./menu/inspector/use-inspector";
import type { SuitChoice } from "./suits/catalog";
import {
  getListedMenuModes,
  getModeForMap,
  isModePlayable,
  type MenuMode,
} from "./menu/menu-modes";
import { MovementPage } from "./menu/movement/MovementPage";
import { StillGun } from "./menu/StillGun";
import { ClosedPlay } from "./phone/closed-play";
import { useIsPlayClosed } from "./phone/play-closed";
import type { ControlBindings, MapId } from "./types";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "./weapons/catalog";
import { getLoadoutSight } from "./weapons/sight-choice";

type ExperienceMenuOverlayProps = {
  /** Kept outside: the menu is gone during play, and a run comes back to Challenges. */
  tab: MenuTab;
  onTabChange: (tab: MenuTab) => void;
  onEnterPractice: () => void;
  challengePick: ChallengePick;
  onChallengePick: (pick: ChallengePick) => void;
  onStartChallenge: () => void;
  movementPick: MovementMapId;
  onMovementPick: (map: MovementMapId) => void;
  onStartMovement: (map: MovementMapId) => void;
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

/** `movement` has no tab of its own: one gets there from Movement under Play, and back to it. */
export type MenuTab = "movement" | "play" | "challenges" | "guns" | "character" | "career";

const NAV_ITEMS: ReadonlyArray<{ id: MenuTab; label: string }> = [
  { id: "play", label: "Play" },
  { id: "challenges", label: "Challenges" },
  { id: "guns", label: "Guns" },
  { id: "character", label: "Character" },
  { id: "career", label: "Career" },
];

const BUILD_VERSION = "0.3.0";

/** Where a controller begins on each page. */
const STARTS: Record<MenuTab, string> = {
  play: ".gt-home .gt-play",
  movement: '.gt-mv [role="radio"][aria-checked="true"]',
  challenges: '.gt-ch [role="radio"][aria-checked="true"]',
  guns: ".gt-gun-row.is-shown",
  character: '.gt-pages-left [aria-checked="true"]',
  career: '.gt-cr-kinds [role="radio"]',
};

const TABS_HINT: PadHint = { pictures: ["l1", "r1"], text: "Pages" };
const getHints = (tab: MenuTab): PadHint[] => [
  { pictures: ["south"], text: "Select" },
  ...(tab === "play" ? [] : [{ pictures: ["east"], text: "Back" }] satisfies PadHint[]),
  ...(tab === "career" ? [{ pictures: ["rightStick"], text: "Scroll" }] satisfies PadHint[] : []),
  TABS_HINT,
  { pictures: ["menu"], text: "Settings" },
];

/** The line at the foot: with a controller its buttons stand where the build number is. */
function Footer({ tab }: { tab: MenuTab }) {
  return (
    <footer className="gt-footer">
      <span>Low HP Studios</span>
      {useDevice() === "pad"
        ? <PadHints hints={getHints(tab)} />
        : <span className="gt-footer-build">Beta build {BUILD_VERSION}</span>}
    </footer>
  );
}

function SettingsIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="square"
      aria-hidden="true"
    >
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10" />
      <path d="M14 4v6M6 14v6" />
    </svg>
  );
}

function FullscreenIcon({ active }: { active: boolean }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="square"
      aria-hidden="true"
    >
      {active
        ? <path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5" />
        : <path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5" />}
    </svg>
  );
}

function PlayButton({
  onClick,
  detail,
  disabled,
}: {
  onClick: () => void;
  detail: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className="gt-play"
      onClick={onClick}
      disabled={disabled}
    >
      <span className="gt-play-label">Play</span>
      <span className="gt-play-detail">{detail}</span>
    </button>
  );
}

function ModeSelector({
  modes,
  selectedId,
  onSelect,
  onEnter,
}: {
  modes: readonly MenuMode[];
  selectedId: string;
  onSelect: (mode: MenuMode) => void;
  onEnter: () => void;
}) {
  return (
    <div className="gt-mode-select" role="radiogroup" aria-label="Mode">
      {modes.map((mode) => {
        const playable = isModePlayable(mode);
        const selected = mode.id === selectedId;
        return (
          <button
            key={mode.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-disabled={!playable}
            className={`gt-mode-option${selected ? " is-selected" : ""}${
              playable ? "" : " is-locked"
            }`}
            onClick={() => {
              if (playable) onSelect(mode);
            }}
            onDoubleClick={() => {
              if (playable) {
                onSelect(mode);
                onEnter();
              }
            }}
          >
            <span className="gt-display gt-mode-option-name">{mode.name}</span>
            <span className="gt-mode-option-focus">
              {playable ? mode.focus.join(" · ") : "In development"}
            </span>
          </button>
        );
      })}
    </div>
  );
}

function KitCard({ slot, id, loadout, onClick }: {
  slot: GunSlot;
  id: WeaponId;
  loadout: WeaponLoadout;
  onClick: () => void;
}) {
  return (
    <button type="button" className={`gt-kit-card is-${slot}`} onClick={onClick}>
      <span className="gt-kit-preview">
        <StillGun id={id} finish={getLoadoutFinish(loadout, id)} sight={getLoadoutSight(loadout, id)} className="gt-kit-gun" />
      </span>
      <span className="gt-kit-text">
        <span className="gt-kit-role">{slot === "primary" ? "Primary" : "Sidearm"}</span>
        <span className="gt-kit-name">{getWeapon(id).name}</span>
      </span>
    </button>
  );
}

function HomePanel({
  modes,
  mode,
  loadout,
  onSelectMode,
  onEnter,
  onShowGun,
  onShowMovement,
}: {
  modes: readonly MenuMode[];
  mode: MenuMode;
  loadout: WeaponLoadout;
  onSelectMode: (mode: MenuMode) => void;
  onEnter: () => void;
  onShowGun: (slot: GunSlot) => void;
  onShowMovement: () => void;
}) {
  const isClosed = useIsPlayClosed();
  return (
    <section className="gt-home" aria-labelledby="gt-home-title">
      <div className="gt-home-main">
        <p className="gt-home-kicker">Aim and movement trainer</p>
        <h1 id="gt-home-title" className="gt-display gt-home-title">
          {mode.name}
        </h1>
        <p className="gt-home-lede">{mode.summary}</p>

        <ModeSelector
          modes={modes}
          selectedId={mode.id}
          onSelect={onSelectMode}
          onEnter={isClosed ? () => {} : onEnter}
        />

        {isClosed ? <ClosedPlay /> : (
          <PlayButton
            onClick={onEnter}
            detail={`Enter ${mode.isPlace ? mode.name : mode.name.toLowerCase()}`}
            disabled={!isModePlayable(mode)}
          />
        )}
        {mode.mapId === "lab"
          ? (
            <button type="button" className="gt-btn gt-home-maps" onClick={onShowMovement}>
              Maps against the clock
            </button>
          )
          : null}
      </div>

      <div className="gt-home-kit" aria-label="Loadout">
        <KitCard slot="primary" id={loadout.primary} loadout={loadout} onClick={() => onShowGun("primary")} />
        <KitCard slot="sidearm" id={loadout.sidearm} loadout={loadout} onClick={() => onShowGun("sidearm")} />
      </div>
    </section>
  );
}

export function ExperienceMenuOverlay({
  tab: activeTab,
  onTabChange: setActiveTab,
  onEnterPractice,
  challengePick,
  onChallengePick,
  onStartChallenge,
  movementPick,
  onMovementPick,
  onStartMovement,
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
  const [selectedModeId, setSelectedModeId] = useState(
    () => getModeForMap(selectedMapId).id,
  );
  const tabRefs = useRef<Partial<Record<MenuTab, HTMLButtonElement | null>>>({});
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const fullscreen = useFullscreen();

  // The keyboard goes on where it was before the settings window.
  useEffect(() => {
    if (!behindSettings) return;
    const button = settingsButtonRef.current;
    // A controller stands on a control again already.
    return () => {
      if (hands.device !== "pad") button?.focus({ preventScroll: true });
    };
  }, [behindSettings]);

  /** Which of the two carried guns the Guns page shows, or his empty hands. */
  const [gunSlot, setGunSlot] = useState<ShownSlot>("primary");

  // The 3D view of the Guns and Character pages stays ready while the menu is up and goes when play starts.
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

  const selectTab = useCallback((tab: MenuTab, focus = false) => {
    setActiveTab(tab);
    if (focus) {
      tabRefs.current[tab]?.focus();
    }
  }, [setActiveTab]);

  const shownTab = activeTab === "movement" ? "play" : activeTab;
  const menuRef = useRef<HTMLDivElement>(null);
  const stepTab = (by: number) => {
    const index = NAV_ITEMS.findIndex((item) => item.id === shownTab);
    selectTab(NAV_ITEMS[(index + by + NAV_ITEMS.length) % NAV_ITEMS.length].id);
  };
  useFocusLayer({
    id: `page-${activeTab}`,
    level: 0,
    root: () => menuRef.current,
    start: STARTS[activeTab],
    scroll: activeTab === "career" ? ".gt-stage" : undefined,
    model: () => padModel.current?.view ?? null,
    buttons: {
      l1: () => stepTab(-1),
      r1: () => stepTab(1),
      east: () => selectTab("play"),
      menu: onOpenSettings,
      r3: () => padModel.current?.front(),
      // "Work the action", on the page that has it.
      north: () => menuRef.current?.querySelector<HTMLElement>(".gt-view.is-act")?.click(),
    },
  }, true);
  useEffect(() => () => padFocus.forgetPages(), []);

  const handleModeSelect = useCallback((mode: MenuMode) => {
    if (!isModePlayable(mode)) {
      return;
    }
    setSelectedModeId(mode.id);
    onMapSelect(mode.mapId);
  }, [onMapSelect]);

  // Escape steps back to the Play tab. The settings window has its own Escape.
  useEffect(() => {
    if (behindSettings) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || event.defaultPrevented) {
        return;
      }
      // Always handled: Safari leaves fullscreen on an Escape the page ignores.
      event.preventDefault();
      if (activeTab !== "play") {
        selectTab("play", true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [activeTab, behindSettings, selectTab]);

  const handleNavKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const index = NAV_ITEMS.findIndex((item) => item.id === shownTab);
    let next = -1;
    if (event.key === "ArrowRight") next = (index + 1) % NAV_ITEMS.length;
    if (event.key === "ArrowLeft") next = (index - 1 + NAV_ITEMS.length) % NAV_ITEMS.length;
    if (event.key === "Home") next = 0;
    if (event.key === "End") next = NAV_ITEMS.length - 1;
    if (next >= 0) {
      event.preventDefault();
      selectTab(NAV_ITEMS[next].id, true);
    }
  };

  return (
    <div ref={menuRef} className={`gt-menu gt-menu--${activeTab}`} inert={behindSettings}>
      <div className="gt-menu-backdrop" aria-hidden="true" />

      <header className="gt-topbar">
        <div className="gt-brand">
          <span className="gt-display gt-brand-word">Greytrace</span>
          <span className="gt-brand-build">Beta</span>
        </div>

        <nav
          className="gt-nav"
          role="tablist"
          aria-label="Main menu"
          onKeyDown={handleNavKeyDown}
        >
          {NAV_ITEMS.map((item) => {
            const active = item.id === shownTab;
            return (
              <button
                key={item.id}
                ref={(node) => {
                  tabRefs.current[item.id] = node;
                }}
                type="button"
                role="tab"
                id={`gt-tab-${item.id}`}
                aria-selected={active}
                aria-controls="gt-menu-panel"
                tabIndex={active ? 0 : -1}
                className={`gt-nav-tab${active ? " is-active" : ""}`}
                onClick={() => selectTab(item.id)}
              >
                <span className="gt-display">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="gt-topbar-actions">
          {fullscreen.supported
            ? (
              <button
                type="button"
                className="gt-icon-btn"
                onClick={fullscreen.toggle}
                aria-pressed={fullscreen.active}
                title={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
              >
                <FullscreenIcon active={fullscreen.active} />
                <span className="gt-visually-hidden">
                  {fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
                </span>
              </button>
            )
            : null}
          <button ref={settingsButtonRef} type="button" className="gt-settings-btn" onClick={onOpenSettings}>
            <SettingsIcon />
            <span>Settings</span>
          </button>
        </div>
      </header>

      <div className="gt-trace" aria-hidden="true" />

      <main
        key={activeTab}
        id="gt-menu-panel"
        className={`gt-stage${activeTab === "career" ? " gt-stage--scroll" : ""}`}
        role="tabpanel"
        aria-labelledby={`gt-tab-${shownTab}`}
      >
        {activeTab === "play" ? (
          <HomePanel
            modes={modes}
            mode={selectedMode}
            loadout={loadout}
            onSelectMode={handleModeSelect}
            onEnter={onEnterPractice}
            onShowGun={(slot) => {
              setGunSlot(slot);
              // To this gun, not to where he was on that page.
              padFocus.forgetPages("page-guns");
              selectTab("guns", true);
            }}
            onShowMovement={() => selectTab("movement")}
          />
        ) : null}

        {activeTab === "guns" ? (
          <GunsPage
            slot={gunSlot}
            onSlotChange={setGunSlot}
            loadout={loadout}
            onLoadoutChange={onLoadoutChange}
            characterId={selectedCharacterId}
            suit={suit}
            keys={shownKeys}
          />
        ) : null}

        {activeTab === "character" ? (
          <CharacterPage
            characterId={selectedCharacterId}
            onCharacterPick={onCharacterSelect}
            suit={suit}
            onSuitPick={onSuitChange}
            loadout={loadout}
          />
        ) : null}

        {activeTab === "challenges" ? (
          <ChallengesPage
            loadout={loadout}
            pick={challengePick}
            onPick={onChallengePick}
            onStart={onStartChallenge}
          />
        ) : null}

        {activeTab === "movement"
          ? <MovementPage pick={movementPick} onPick={onMovementPick} onStart={onStartMovement} onBack={() => selectTab("play", true)} />
          : null}

        {activeTab === "career" ? <CareerPage onShowChallenges={() => selectTab("challenges", true)} /> : null}
      </main>

      <Footer tab={activeTab} />

      {fullscreen.promptVisible && activeTab === "play"
        ? (
          <FullscreenPrompt
            playOpensFullscreen={playOpensFullscreen}
            onEnter={fullscreen.enter}
            onDismiss={fullscreen.dismissPrompt}
          />
        )
        : null}
    </div>
  );
}
