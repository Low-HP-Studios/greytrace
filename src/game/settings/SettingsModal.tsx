import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { type PadHint, PadHints, PadPicturePrint } from "../hud/PadPrint";
import { padFocus } from "../input/focus/focus-move";
import { useFocusLayer } from "../input/focus/use-focus-layer";
import { hands, useDevice } from "../input/hands";
import { FullscreenButton } from "../menu/FullscreenButton";
import { menuTitle } from "../settings-labels";
import { findKeyConflicts } from "./key-conflicts";
import { type BindingCapture, bindKey, getActionKeys, type KeyMove, MOUSE_KEYS, WHEEL_DOWN, WHEEL_UP } from "./bindings";
import { useHasKeys } from "../phone/has-keys";
import { useLowGlass } from "../phone/low-glass";
import { isPhone } from "../phone/phone-profile";
import { getPhoneTabs, MENU_TABS } from "./settings-constants";
import { AudioTab } from "./tabs/AudioTab";
import { ControllerTab } from "./tabs/ControllerTab";
import { ControlsTab } from "./tabs/ControlsTab";
import { CrosshairTab } from "./tabs/CrosshairTab";
import { GraphicsTab } from "./tabs/GraphicsTab";
import { ImportsTab } from "./tabs/ImportsTab";
import { SensitivityTab } from "./tabs/SensitivityTab";
import { TouchTab } from "./tabs/TouchTab";
import { setPlaygroundHelp } from "../scene/playground/playground-store";
import type { PersistedSettingsState } from "./use-persisted-settings";
import type { SettingsModalState } from "./use-settings-modal-state";

/** One turn of the wheel is several notches: the rest of it must not scroll the list away. */
function swallowRestOfWheel() {
  const stop = new AbortController();
  let timer = window.setTimeout(() => stop.abort(), 250);
  window.addEventListener("wheel", (event) => {
    event.preventDefault();
    window.clearTimeout(timer);
    timer = window.setTimeout(() => stop.abort(), 250);
  }, { capture: true, passive: false, signal: stop.signal });
}

type SettingsModalProps = {
  state: SettingsModalState;
  saved: PersistedSettingsState;
  /** Opened over a range as the pause menu; otherwise from the main menu. */
  isPauseMenu: boolean;
  mapLabel: string;
  resuming: boolean;
  resumeKey: string;
  onResume: () => void;
  onReturnToLobby: () => void;
  /** Behind the pause menu a challenge or a run on a movement map waits, which has no free play to end it for; null: none. */
  run: { onRestart: () => void; onEnd: (() => void) | null } | null;
  onClose: () => void;
};

const getHints = (isPauseMenu: boolean, capturing: boolean): PadHint[] =>
  capturing
    ? [{ pictures: ["east"], text: "Cancel" }]
    : [
      { pictures: ["south"], text: "Select" },
      { pictures: ["dpad"], text: "Move, change" },
      { pictures: ["l1", "r1"], text: "Pages" },
      { pictures: ["rightStick"], text: "Scroll" },
      { pictures: ["east"], text: isPauseMenu ? "Resume" : "Close" },
    ];

/**
 * The settings window and the pause menu. Mounted only while open, so a key
 * capture never outlives it; the open tab and the import text are kept outside
 * (useSettingsModalState). Must stay inside the app shell, which plays the
 * button sounds.
 */
export function SettingsModal({
  state,
  saved,
  isPauseMenu,
  mapLabel,
  resuming,
  resumeKey,
  onResume,
  onReturnToLobby,
  run,
  onClose,
}: SettingsModalProps) {
  const {
    menuTab: chosenTab,
    setMenuTab,
    crosshairSubTab,
    setCrosshairSubTab,
    settingsImportDraft,
    setSettingsImportDraft,
  } = state;
  const {
    settings,
    setSettings,
    hudPanels,
    setHudPanels,
    audioVolumes,
    setAudioVolumes,
    settingsProfileJson,
    handleCopySettingsProfile,
    importSettingsProfile,
  } = saved;
  const { keybinds, secondKeys } = settings;
  const hasKeys = useHasKeys();
  const tabs = useLowGlass() ? getPhoneTabs(hasKeys) : MENU_TABS;
  // The mouse may be gone, and its tab with it.
  const menuTab = tabs.some(({ id }) => id === chosenTab) ? chosenTab : tabs[0].id;
  const [bindingCapture, setBindingCapture] = useState<BindingCapture | null>(null);
  /** What a key that was in use has done to the action it came from. */
  const [keyMove, setKeyMove] = useState<KeyMove | null>(null);
  const modalRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLElement | null>(null);
  const wasResumingRef = useRef(false);

  useEffect(() => {
    const focusModal = () => {
      window.focus();
      // The controller stands on a control already.
      if (hands.device === "pad") return;
      modalRef.current?.focus({ preventScroll: true });
    };

    focusModal();
    const frameId = window.requestAnimationFrame(focusModal);
    return () => {
      window.cancelAnimationFrame(frameId);
    };
  }, []);

  // From the menu Esc closes it wherever the focus is (inside, onKeyDown is
  // first). As the pause menu Esc and Enter belong to session.ts.
  useEffect(() => {
    if (isPauseMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [isPauseMenu, onClose]);

  // Still open after a request for the mouse: the browser refused it, and
  // asking had moved the focus to the range.
  useEffect(() => {
    if (wasResumingRef.current && !resuming) {
      modalRef.current?.focus({ preventScroll: true });
    }
    wasResumingRef.current = resuming;
  }, [resuming]);

  useEffect(() => {
    if (!bindingCapture) {
      return;
    }

    const take = (code: string) => {
      const { keys, moved } = bindKey({ keybinds, secondKeys }, bindingCapture, code);
      setSettings((prev) => ({ ...prev, ...keys }));
      setKeyMove(moved);
      setBindingCapture(null);
    };
    const stop = (event: Event) => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    const listening = new AbortController();
    const options = { capture: true, passive: false, signal: listening.signal } as const;
    window.addEventListener("keydown", (event) => {
      stop(event);
      // Enter still held from opening this place, and keys without a name.
      if (event.repeat || event.code === "") return;
      if (event.code === "Escape") setBindingCapture(null);
      else take(event.code === "Delete" ? "" : event.code);
    }, options);
    window.addEventListener("mousedown", (event) => {
      if (!(event.button in MOUSE_KEYS)) return;
      stop(event);
      // Its way up would take the browser back a page.
      window.addEventListener("mouseup", stop, { capture: true, once: true });
      take(MOUSE_KEYS[event.button]);
    }, options);
    window.addEventListener("wheel", (event) => {
      stop(event);
      const turn = event.deltaY || event.deltaX;
      if (turn === 0) return;
      swallowRestOfWheel();
      take(turn < 0 ? WHEEL_UP : WHEEL_DOWN);
    }, options);
    return () => listening.abort();
  }, [bindingCapture, keybinds, secondKeys, setSettings]);

  const clearKey = (place: BindingCapture) => {
    setSettings((prev) => ({ ...prev, ...bindKey(prev, place, "").keys }));
    setKeyMove(null);
    setBindingCapture(null);
  };

  const device = useDevice();
  const byPad = device === "pad";
  const leave = isPauseMenu ? onResume : onClose;
  const stepTab = (by: number) => {
    const index = tabs.findIndex((tab) => tab.id === menuTab);
    flushSync(() => setMenuTab(tabs[(index + by + tabs.length) % tabs.length].id));
    padFocus.goTo(".gt-settings-content");
  };
  useFocusLayer({
    id: "settings",
    level: 3,
    root: () => modalRef.current,
    start: isPauseMenu ? ".gt-play--compact" : ".gt-settings-content",
    scroll: ".gt-settings-content",
    buttons: { east: leave, menu: leave, l1: () => stepTab(-1), r1: () => stepTab(1) },
  }, true);
  // A row waits for a key of the keyboard: a controller can only give up.
  useFocusLayer({
    id: "key-capture",
    level: 4,
    root: () => null,
    start: "",
    buttons: { east: () => setBindingCapture(null) },
  }, bindingCapture !== null);

  const keyConflicts = useMemo(() => findKeyConflicts(getActionKeys({ keybinds, secondKeys })), [keybinds, secondKeys]);

  // Every tab opens at its top, not where the one before was left.
  useLayoutEffect(() => {
    if (contentRef.current) contentRef.current.scrollTop = 0;
    // The strip of a phone slides sideways.
    if (isPhone) document.getElementById(`gt-settings-tab-${menuTab}`)?.scrollIntoView({ block: "nearest", inline: "center" });
  }, [menuTab]);

  return (
    <div
      className={`gt-settings-overlay${isPauseMenu ? " is-pause" : ""}`}
      onClick={isPauseMenu
        ? (e) => e.stopPropagation()
        : onClose}
      onMouseDown={isPauseMenu
        ? (e) => e.stopPropagation()
        : onClose}
    >
      <div
        className="gt-settings"
        ref={modalRef}
        onClick={(event) => {
          event.stopPropagation();
          // After a mouse click the keyboard goes back to the menu
          // itself, so Enter resumes instead of repeating the click.
          if (
            isPauseMenu &&
            event.detail > 0 &&
            (event.target as Element).closest("button")
          ) {
            event.currentTarget.focus({ preventScroll: true });
          }
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onKeyDown={(event) => {
          const escape = event.code === "Escape";
          const enter = event.code === "Enter" || event.code === "NumpadEnter";
          // Esc and Enter only leave a number field (Enter keeps the
          // value), and Esc leaves a text box. The next press acts
          // on the menu.
          const target = event.target as HTMLElement;
          if (
            (escape && target.matches("input[type='number'], textarea")) ||
            (enter && target.matches("input[type='number']"))
          ) {
            event.preventDefault();
            event.stopPropagation();
            event.currentTarget.focus({ preventScroll: true });
            return;
          }
          if (!escape || isPauseMenu) {
            return;
          }
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="gt-settings-title"
        tabIndex={-1}
      >
        <aside className="gt-settings-rail">
          <div className="gt-settings-rail-head">
            <p className="gt-settings-kicker">
              {isPauseMenu ? `${mapLabel}, paused` : "Greytrace"}
            </p>
            <h2 id="gt-settings-title" className="gt-display gt-settings-title">
              {isPauseMenu ? "Paused" : "Settings"}
            </h2>
          </div>
          {isPauseMenu ? (
            <button
              type="button"
              className="gt-play gt-play--compact"
              onClick={onResume}
            >
              <span className="gt-play-label">Resume</span>
              <span className="gt-play-detail">
                {resuming ? "One moment" : byPad ? <PadPicturePrint picture="menu" /> : device === "touch" ? null : resumeKey}
              </span>
            </button>
          ) : null}
          <div
            className="gt-settings-tabs"
            role="tablist"
            aria-orientation="vertical"
            aria-label="Settings sections"
            onKeyDown={(event) => {
              const step = event.key === "ArrowDown"
                ? 1
                : event.key === "ArrowUp"
                ? -1
                : 0;
              if (step === 0) {
                return;
              }
              event.preventDefault();
              const index = tabs.findIndex((tab) => tab.id === menuTab);
              const next = tabs[(index + step + tabs.length) % tabs.length];
              setMenuTab(next.id);
              setBindingCapture(null);
              event.currentTarget
                .querySelector<HTMLButtonElement>(`#gt-settings-tab-${next.id}`)
                ?.focus();
            }}
          >
            {tabs.map((tab) => (
              <button
                key={tab.id}
                id={`gt-settings-tab-${tab.id}`}
                type="button"
                role="tab"
                aria-selected={menuTab === tab.id}
                aria-controls="gt-settings-panel"
                tabIndex={menuTab === tab.id ? 0 : -1}
                className={`gt-settings-tab${
                  menuTab === tab.id ? " is-active" : ""
                }`}
                onClick={() => {
                  setMenuTab(tab.id);
                  setBindingCapture(null);
                }}
              >
                <span className="gt-settings-tab-label">{tab.label}</span>
                <span className="gt-settings-tab-hint">{tab.hint}</span>
              </button>
            ))}
          </div>
          <div className="gt-settings-rail-foot">
            {isPauseMenu ? (
              <>
                {/* On a phone Play and Resume see to it. */}
                {isPhone ? null : <FullscreenButton />}
                {run
                  ? (
                    <div className="gt-settings-run">
                      <button type="button" className="gt-btn" onClick={run.onRestart}>Restart run</button>
                      {run.onEnd
                        ? (
                          <button type="button" className="gt-btn gt-btn--quiet" onClick={run.onEnd}>
                            End run{hasKeys && device === "mouse" ? <small>Backspace</small> : null}
                          </button>
                        )
                        : null}
                    </div>
                  )
                  : (
                    // The list over the range, as H shows it; a challenge has none.
                    <button
                      type="button"
                      className="gt-btn"
                      onClick={() => {
                        setPlaygroundHelp(true);
                        onResume();
                      }}
                    >
                      {hasKeys && device === "mouse" ? "Help (H)" : "Help"}
                    </button>
                  )}
                <button
                  type="button"
                  className="gt-btn gt-btn--quiet"
                  onClick={onReturnToLobby}
                >
                  Back to menu
                </button>
              </>
            ) : (
              <button
                type="button"
                className="gt-btn"
                onClick={onClose}
              >
                Done
              </button>
            )}
          </div>
        </aside>
        <div className="gt-settings-main">
          <header className="gt-settings-head">
            <h3 className="gt-display gt-settings-section-title">
              {menuTitle(menuTab)}
            </h3>
            <button
              type="button"
              className="gt-settings-close"
              aria-label={isPauseMenu ? "Resume game" : "Close settings"}
              onClick={isPauseMenu
                ? onResume
                : onClose}
            >
              {byPad
                ? <PadPicturePrint picture="east" />
                : device === "touch" || !hasKeys ? null : <span className="gt-key">{isPauseMenu ? resumeKey : "Esc"}</span>}
              <span>{isPauseMenu ? "Resume" : "Close"}</span>
            </button>
          </header>
          <section
            id="gt-settings-panel"
            ref={contentRef}
            role="tabpanel"
            aria-labelledby={`gt-settings-tab-${menuTab}`}
            className="gt-settings-content"
          >
            {menuTab === "sensitivity"
              ? (
                <SensitivityTab
                  settings={settings}
                  setSettings={setSettings}
                />
              )
              : null}

            {menuTab === "imports"
              ? (
                <ImportsTab
                  handleCopySettingsProfile={handleCopySettingsProfile}
                  setSettingsImportDraft={setSettingsImportDraft}
                  settingsProfileJson={settingsProfileJson}
                  settingsImportDraft={settingsImportDraft}
                  handleImportSettingsProfile={() => importSettingsProfile(settingsImportDraft)}
                />
              )
              : null}

            {menuTab === "audio"
              ? (
                <AudioTab
                  settings={settings}
                  setSettings={setSettings}
                  audioVolumes={audioVolumes}
                  setAudioVolumes={setAudioVolumes}
                />
              )
              : null}

            {menuTab === "controls"
              ? (
                <ControlsTab
                  settings={settings}
                  setSettings={setSettings}
                  keyConflicts={keyConflicts}
                  bindingCapture={bindingCapture}
                  setBindingCapture={setBindingCapture}
                  keyMove={keyMove}
                  onClearKey={clearKey}
                />
              )
              : null}

            {menuTab === "graphics"
              ? (
                <GraphicsTab
                  settings={settings}
                  setSettings={setSettings}
                  hudPanels={hudPanels}
                  setHudPanels={setHudPanels}
                />
              )
              : null}

            {menuTab === "crosshair"
              ? (
                <CrosshairTab
                  crosshairSubTab={crosshairSubTab}
                  settings={settings}
                  setCrosshairSubTab={setCrosshairSubTab}
                  setSettings={setSettings}
                />
              )
              : null}

            {menuTab === "controller" ? <ControllerTab settings={settings} setSettings={setSettings} /> : null}
            {menuTab === "touch" ? <TouchTab settings={settings} setSettings={setSettings} /> : null}
          </section>
          <PadHints hints={getHints(isPauseMenu, bindingCapture !== null)} />
        </div>
      </div>
    </div>
  );
}
