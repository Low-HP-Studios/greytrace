import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import "./menu/menu.css";
import { CharacterPage } from "./menu/CharacterPage";
import { FullscreenPrompt } from "./menu/FullscreenPrompt";
import { useFullscreen } from "./menu/fullscreen";
import { type GunSlot, GunsPage } from "./menu/GunsPage";
import { holdInspector } from "./menu/inspector/use-inspector";
import type { SuitChoice } from "./suits/catalog";
import {
  getListedMenuModes,
  getModeForMap,
  isModePlayable,
  type MenuMode,
} from "./menu/menu-modes";
import { StillGun } from "./menu/StillGun";
import type { MapId } from "./types";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "./weapons/catalog";
import { getLoadoutSight } from "./weapons/sight-choice";

type ExperienceMenuOverlayProps = {
  onEnterPractice: () => void;
  onOpenSettings: () => void;
  selectedCharacterId: string;
  onCharacterSelect: (characterId: string) => void;
  suit: SuitChoice;
  onSuitChange: (next: SuitChoice) => void;
  selectedMapId: MapId;
  onMapSelect: (mapId: MapId) => void;
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  playOpensFullscreen: boolean;
};

type MenuTab = "play" | "guns" | "character" | "career";

const NAV_ITEMS: ReadonlyArray<{ id: MenuTab; label: string; soon?: boolean }> = [
  { id: "play", label: "Play" },
  { id: "guns", label: "Guns" },
  { id: "character", label: "Character" },
  { id: "career", label: "Career", soon: true },
];

const BUILD_VERSION = "0.3.0";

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
}: {
  modes: readonly MenuMode[];
  mode: MenuMode;
  loadout: WeaponLoadout;
  onSelectMode: (mode: MenuMode) => void;
  onEnter: () => void;
  onShowGun: (slot: GunSlot) => void;
}) {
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
          onEnter={onEnter}
        />

        <PlayButton
          onClick={onEnter}
          detail={`Enter ${mode.name.toLowerCase()}`}
          disabled={!isModePlayable(mode)}
        />
      </div>

      <div className="gt-home-kit" aria-label="Loadout">
        <KitCard slot="primary" id={loadout.primary} loadout={loadout} onClick={() => onShowGun("primary")} />
        <KitCard slot="sidearm" id={loadout.sidearm} loadout={loadout} onClick={() => onShowGun("sidearm")} />
      </div>
    </section>
  );
}

function CareerPanel() {
  return (
    <section className="gt-career" aria-labelledby="gt-career-title">
      <header className="gt-page-head">
        <h1 id="gt-career-title" className="gt-display gt-page-title">Career</h1>
        <p className="gt-page-copy">
          Your results are not saved yet. Once they are, you will find your
          accuracy, headshot rate and time to kill here.
        </p>
      </header>
      <div className="gt-career-grid" aria-hidden="true">
        {["Accuracy", "Headshot rate", "Time to kill", "Shots fired"].map((label) => (
          <div key={label} className="gt-career-cell">
            <span className="gt-career-label">{label}</span>
            <span className="gt-display gt-career-value">--</span>
          </div>
        ))}
      </div>
    </section>
  );
}

export function ExperienceMenuOverlay({
  onEnterPractice,
  onOpenSettings,
  selectedCharacterId,
  onCharacterSelect,
  suit,
  onSuitChange,
  selectedMapId,
  onMapSelect,
  loadout,
  onLoadoutChange,
  playOpensFullscreen,
}: ExperienceMenuOverlayProps) {
  const [activeTab, setActiveTab] = useState<MenuTab>("play");
  const modes = useMemo(getListedMenuModes, []);
  const [selectedModeId, setSelectedModeId] = useState(
    () => getModeForMap(selectedMapId).id,
  );
  const tabRefs = useRef<Partial<Record<MenuTab, HTMLButtonElement | null>>>({});
  const fullscreen = useFullscreen();

  /** Which of the two carried guns the Guns page shows. */
  const [gunSlot, setGunSlot] = useState<GunSlot>("primary");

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
  }, []);

  const handleModeSelect = useCallback((mode: MenuMode) => {
    if (!isModePlayable(mode)) {
      return;
    }
    setSelectedModeId(mode.id);
    onMapSelect(mode.mapId);
  }, [onMapSelect]);

  // Escape steps back to the Play tab. The settings modal handles its own
  // Escape and stops it first, so this only runs when no modal is open.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || event.defaultPrevented) {
        return;
      }
      const target = event.target as HTMLElement | null;
      if (target?.closest(".gt-settings")) {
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
  }, [activeTab, selectTab]);

  const handleNavKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const index = NAV_ITEMS.findIndex((item) => item.id === activeTab);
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
    <div className={`gt-menu gt-menu--${activeTab}`}>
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
            const active = item.id === activeTab;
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
                {item.soon ? <span className="gt-nav-soon">Soon</span> : null}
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
          <button type="button" className="gt-settings-btn" onClick={onOpenSettings}>
            <SettingsIcon />
            <span>Settings</span>
          </button>
        </div>
      </header>

      <div className="gt-trace" aria-hidden="true" />

      <main
        key={activeTab}
        id="gt-menu-panel"
        className="gt-stage"
        role="tabpanel"
        aria-labelledby={`gt-tab-${activeTab}`}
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
              selectTab("guns", true);
            }}
          />
        ) : null}

        {activeTab === "guns" ? (
          <GunsPage slot={gunSlot} onSlotChange={setGunSlot} loadout={loadout} onLoadoutChange={onLoadoutChange} />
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

        {activeTab === "career" ? <CareerPanel /> : null}
      </main>

      <footer className="gt-footer">
        <span>Low HP Studios</span>
        <span className="gt-footer-build">Beta build {BUILD_VERSION}</span>
      </footer>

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
