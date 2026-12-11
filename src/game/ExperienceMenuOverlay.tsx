import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import "./menu/menu.css";
import { LoadoutPanel } from "./LoadoutPanel";
import {
  getModeForMap,
  isModePlayable,
  MENU_MODES,
  type MenuMode,
} from "./menu/menu-modes";
import type { MapId } from "./types";
import { getWeapon, type WeaponLoadout } from "./weapons/catalog";

type ExperienceMenuOverlayProps = {
  onEnterPractice: () => void;
  onOpenSettings: () => void;
  selectedCharacterId: string;
  onCharacterSelect: (characterId: string) => void;
  selectedMapId: MapId;
  onMapSelect: (mapId: MapId) => void;
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
};

type MenuTab = "play" | "loadout" | "playground" | "career";

const NAV_ITEMS: ReadonlyArray<{ id: MenuTab; label: string; soon?: boolean }> = [
  { id: "play", label: "Play" },
  { id: "loadout", label: "Loadout" },
  { id: "playground", label: "Playground" },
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

function LobbyFpsCounter() {
  const [fps, setFps] = useState(0);

  useEffect(() => {
    let frames = 0;
    let last = performance.now();
    let rafId = 0;
    const loop = () => {
      frames += 1;
      const now = performance.now();
      if (now - last >= 1000) {
        setFps(Math.round((frames * 1000) / (now - last)));
        frames = 0;
        last = now;
      }
      rafId = requestAnimationFrame(loop);
    };
    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, []);

  return <span className="gt-footer-fps">{fps} fps</span>;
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

function HomePanel({
  mode,
  loadout,
  onEnter,
  onShowLoadout,
  onShowModes,
}: {
  mode: MenuMode;
  loadout: WeaponLoadout;
  onEnter: () => void;
  onShowLoadout: () => void;
  onShowModes: () => void;
}) {
  return (
    <section className="gt-home" aria-labelledby="gt-home-title">
      <p className="gt-home-kicker">Aim and movement trainer</p>
      <h1 id="gt-home-title" className="gt-display gt-home-title">
        {mode.name}
      </h1>
      <p className="gt-home-lede">{mode.summary}</p>

      <div className="gt-home-kit">
        <button type="button" className="gt-kit-slot" onClick={onShowLoadout}>
          <span className="gt-kit-role">Primary</span>
          <span className="gt-kit-name">{getWeapon(loadout.primary).name}</span>
        </button>
        <button type="button" className="gt-kit-slot" onClick={onShowLoadout}>
          <span className="gt-kit-role">Sidearm</span>
          <span className="gt-kit-name">{getWeapon(loadout.sidearm).name}</span>
        </button>
        <button type="button" className="gt-kit-slot gt-kit-slot--mode" onClick={onShowModes}>
          <span className="gt-kit-role">Mode</span>
          <span className="gt-kit-name">Change</span>
        </button>
      </div>

      <PlayButton onClick={onEnter} detail={`Enter ${mode.name.toLowerCase()}`} />
    </section>
  );
}

function PlaygroundPanel({
  selectedModeId,
  onSelect,
  onEnter,
}: {
  selectedModeId: string;
  onSelect: (mode: MenuMode) => void;
  onEnter: () => void;
}) {
  const selected = MENU_MODES.find((mode) => mode.id === selectedModeId) ??
    MENU_MODES[0];
  return (
    <section className="gt-playground" aria-labelledby="gt-playground-title">
      <header className="gt-page-head">
        <h1 id="gt-playground-title" className="gt-display gt-page-title">
          Playground
        </h1>
        <p className="gt-page-copy">
          Pick what to train. Modes still in development unlock as they ship.
        </p>
      </header>

      <div className="gt-mode-grid" role="radiogroup" aria-label="Training modes">
        {MENU_MODES.map((mode) => {
          const playable = isModePlayable(mode);
          const isSelected = mode.id === selected.id;
          return (
            <button
              key={mode.id}
              type="button"
              role="radio"
              aria-checked={isSelected}
              aria-disabled={!playable}
              className={`gt-mode-card${isSelected ? " is-selected" : ""}${
                playable ? "" : " is-locked"
              }`}
              onClick={() => {
                if (playable) {
                  onSelect(mode);
                }
              }}
              onDoubleClick={() => {
                if (playable) {
                  onSelect(mode);
                  onEnter();
                }
              }}
            >
              <span className="gt-mode-status">
                {playable ? (isSelected ? "Selected" : "Ready") : "In development"}
              </span>
              <span className="gt-display gt-mode-name">{mode.name}</span>
              <span className="gt-mode-summary">{mode.summary}</span>
              <span className="gt-mode-tags">
                {mode.focus.map((tag) => (
                  <span key={tag} className="gt-tag">{tag}</span>
                ))}
              </span>
            </button>
          );
        })}
      </div>

      <div className="gt-playground-foot">
        <PlayButton
          onClick={onEnter}
          detail={`Enter ${selected.name.toLowerCase()}`}
          disabled={!isModePlayable(selected)}
        />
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
          Session history is not recorded yet. Once it is, your accuracy,
          time to kill and best course runs will collect here.
        </p>
      </header>
      <div className="gt-career-grid" aria-hidden="true">
        {["Accuracy", "Headshot rate", "Time to kill", "Best course run"].map((label) => (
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
  selectedMapId,
  onMapSelect,
  loadout,
  onLoadoutChange,
}: ExperienceMenuOverlayProps) {
  const [activeTab, setActiveTab] = useState<MenuTab>("play");
  const [selectedModeId, setSelectedModeId] = useState(
    () => getModeForMap(selectedMapId).id,
  );
  const tabRefs = useRef<Partial<Record<MenuTab, HTMLButtonElement | null>>>({});

  const selectedMode = useMemo(() => {
    const mode = MENU_MODES.find((entry) => entry.id === selectedModeId);
    return mode && mode.mapId === selectedMapId
      ? mode
      : getModeForMap(selectedMapId);
  }, [selectedMapId, selectedModeId]);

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
      if (activeTab !== "play") {
        event.preventDefault();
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
      <div className="gt-menu-scrim" aria-hidden="true" />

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

        <button type="button" className="gt-settings-btn" onClick={onOpenSettings}>
          <SettingsIcon />
          <span>Settings</span>
        </button>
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
            mode={selectedMode}
            loadout={loadout}
            onEnter={onEnterPractice}
            onShowLoadout={() => selectTab("loadout", true)}
            onShowModes={() => selectTab("playground", true)}
          />
        ) : null}

        {activeTab === "loadout" ? (
          <LoadoutPanel
            loadout={loadout}
            onLoadoutChange={onLoadoutChange}
            selectedCharacterId={selectedCharacterId}
            onCharacterSelect={onCharacterSelect}
          />
        ) : null}

        {activeTab === "playground" ? (
          <PlaygroundPanel
            selectedModeId={selectedMode.id}
            onSelect={handleModeSelect}
            onEnter={onEnterPractice}
          />
        ) : null}

        {activeTab === "career" ? <CareerPanel /> : null}
      </main>

      <footer className="gt-footer">
        <span>Low HP Studios</span>
        <span className="gt-footer-build">Beta build {BUILD_VERSION}</span>
        <LobbyFpsCounter />
      </footer>
    </div>
  );
}
