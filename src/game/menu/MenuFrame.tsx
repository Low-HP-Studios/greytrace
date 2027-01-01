import {
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { type PadHint, PadHints } from "../hud/PadPrint";
import { padFocus } from "../input/focus/focus-move";
import { padModel } from "../input/focus/pad-model";
import { useFocusLayer } from "../input/focus/use-focus-layer";
import { hands, useDevice } from "../input/hands";
import { stepBack } from "./back";
import { FullscreenPrompt } from "./FullscreenPrompt";
import { useFullscreen } from "./fullscreen";
import { FullscreenIcon, SettingsIcon } from "./kit/icons";
import { MENU_TABS, type MenuTab, tabOf } from "./menu-tabs";
import { useLean } from "./play/use-lean";
import "./menu.css";
import "./hall.css";
import "./kit/kit.css";

const BUILD_VERSION = "0.3.0";

const getHints = (tab: MenuTab): PadHint[] => [
  { pictures: ["south"], text: "Select" },
  ...(tab === "play" ? [] : [{ pictures: ["east"], text: "Back" }] satisfies PadHint[]),
  ...(tab === "career" ? [{ pictures: ["rightStick"], text: "Scroll" }] satisfies PadHint[] : []),
  { pictures: ["l1", "r1"], text: "Pages" },
  { pictures: ["menu"], text: "Settings" },
];

/** The picture behind the page. A new one comes over the one before it, so nothing is dark in between. */
function Backdrop({ tab, picture, figure }: { tab: MenuTab; picture: string; figure: ReactNode }) {
  const view = useRef<HTMLDivElement>(null);
  useLean(view, tab === "play");
  const [shown, setShown] = useState<{ now: string; before: string | null }>({ now: picture, before: null });
  // While rendering, so no frame shows the old one alone.
  if (shown.now !== picture) setShown({ now: picture, before: shown.now });
  return (
    <div className={`gt-hall is-${tab}`} aria-hidden="true">
      <div ref={view} className="gt-hall-view">
        {[shown.before, shown.now].map((url) => url === null ? null : (
          <i key={url} className={url === shown.now && shown.before ? "is-new" : undefined} style={{ backgroundImage: `url("${url}")` }} />
        ))}
        {figure}
      </div>
    </div>
  );
}

/**
 * What every page of the menu stands in: the picture of the hall behind it, the bar under the roof with the tabs, and
 * the ways in and out by mouse, keys and controller. The pages know nothing of it.
 */
export function MenuFrame({ tab, onTabChange, pageId, start, backdrop, figure, account, onOpenSettings, behindSettings, playOpensFullscreen, children }: {
  tab: MenuTab;
  onTabChange: (tab: MenuTab) => void;
  /** The page as a controller knows it; a tab can have several. */
  pageId: string;
  /** Where a controller begins on it. */
  start: string;
  backdrop: string;
  /** Whoever stands in that picture, on Play. */
  figure?: ReactNode;
  /** The corner for who plays, left of the two buttons (account/AccountCorner.tsx). */
  account?: ReactNode;
  onOpenSettings: () => void;
  /** The settings window covers it: no key or Tab reaches the menu. */
  behindSettings: boolean;
  playOpensFullscreen: boolean;
  children: ReactNode;
}) {
  const tabRefs = useRef<Partial<Record<MenuTab, HTMLButtonElement | null>>>({});
  const settingsButtonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const fullscreen = useFullscreen();
  const byPad = useDevice() === "pad";

  // The size of all letters while the menu is up (hall.css).
  useLayoutEffect(() => {
    const { dataset } = document.documentElement;
    dataset.hall = "";
    return () => {
      delete dataset.hall;
    };
  }, []);

  // The keyboard goes on where it was before the settings window.
  useEffect(() => {
    if (!behindSettings) return;
    const button = settingsButtonRef.current;
    // A controller stands on a control again already.
    return () => {
      if (hands.device !== "pad") button?.focus({ preventScroll: true });
    };
  }, [behindSettings]);

  const selectTab = useCallback((next: MenuTab, focus = false) => {
    onTabChange(next);
    if (focus) tabRefs.current[next]?.focus();
  }, [onTabChange]);

  const litTab = tabOf(tab);
  const at = MENU_TABS.findIndex((page) => page.id === litTab);
  const tabAt = (index: number) => MENU_TABS[(index + MENU_TABS.length) % MENU_TABS.length].id;

  useFocusLayer({
    id: pageId,
    level: 0,
    root: () => menuRef.current,
    start,
    scroll: tab === "career" ? ".gt-stage" : undefined,
    model: () => padModel.current?.view ?? null,
    buttons: {
      l1: () => selectTab(tabAt(at - 1)),
      r1: () => selectTab(tabAt(at + 1)),
      east: () => {
        if (!stepBack()) selectTab("play");
      },
      menu: onOpenSettings,
      r3: () => padModel.current?.front(),
      // Inspect, on the page that has it.
      north: () => menuRef.current?.querySelector<HTMLElement>(".gt-plain.is-first")?.click(),
    },
  }, true);
  useEffect(() => () => padFocus.forgetPages(), []);

  // Escape takes back what the page is in the middle of, then leads to Play. The settings window has its own Escape.
  useEffect(() => {
    if (behindSettings) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || event.defaultPrevented) return;
      // Always handled: Safari leaves fullscreen on an Escape the page ignores.
      event.preventDefault();
      if (!stepBack() && tab !== "play") selectTab("play", true);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, behindSettings, selectTab]);

  const handleNavKeyDown = (event: ReactKeyboardEvent<HTMLElement>) => {
    const next = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: -1 }[event.key];
    if (next === undefined) return;
    event.preventDefault();
    selectTab(tabAt(next), true);
  };

  return (
    <div ref={menuRef} className={`gt-menu gt-menu--${tab}`} inert={behindSettings}>
      <Backdrop tab={tab} picture={backdrop} figure={figure} />

      <header className="gt-topbar">
        <span className="gt-word" title={`Beta build ${BUILD_VERSION}`}>Greytrace</span>

        <nav className="gt-nav" role="tablist" aria-label="Main menu" onKeyDown={handleNavKeyDown}>
          {MENU_TABS.map(({ id, label }) => (
            <button
              key={id}
              ref={(node) => {
                tabRefs.current[id] = node;
              }}
              type="button"
              role="tab"
              id={`gt-tab-${id}`}
              aria-selected={id === litTab}
              aria-controls="gt-menu-panel"
              tabIndex={id === litTab ? 0 : -1}
              className={`gt-nav-tab${id === litTab ? " is-active" : ""}`}
              onClick={() => selectTab(id)}
            >
              {label}
            </button>
          ))}
        </nav>

        <div className="gt-corner">
          {account}
          {fullscreen.supported
            ? (
              <button
                type="button"
                className="gt-corner-btn is-fullscreen"
                onClick={fullscreen.toggle}
                aria-pressed={fullscreen.active}
                title={fullscreen.active ? "Exit fullscreen" : "Fullscreen"}
              >
                <FullscreenIcon active={fullscreen.active} />
                <span className="gt-visually-hidden">{fullscreen.active ? "Exit fullscreen" : "Fullscreen"}</span>
              </button>
            )
            : null}
          <button ref={settingsButtonRef} type="button" className="gt-corner-btn gt-settings-btn" onClick={onOpenSettings} title="Settings">
            <SettingsIcon />
            <span className="gt-visually-hidden">Settings</span>
          </button>
        </div>
      </header>

      <main
        key={tab}
        id="gt-menu-panel"
        className={`gt-stage${tab === "career" ? " gt-stage--scroll" : ""}`}
        role="tabpanel"
        aria-labelledby={`gt-tab-${litTab}`}
      >
        {children}
      </main>

      {byPad ? <footer className="gt-hints"><PadHints hints={getHints(tab)} /></footer> : null}

      {fullscreen.promptVisible && tab === "play"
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
