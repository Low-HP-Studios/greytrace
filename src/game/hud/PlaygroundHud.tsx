import { useEffect, useState, useSyncExternalStore } from "react";
import { useRun } from "../challenges/run-store";
import { gameNow } from "../game-clock";
import { type PlaygroundAreaId, SECTION_LIGHT, VISIBLE_PLAYGROUND_AREAS } from "../scene/playground/layout";
import {
  BOT_DIFFICULTIES,
  BOT_SPEEDS,
  getPlaygroundHud,
  subscribePlaygroundHud,
} from "../scene/playground/playground-store";
import type { ControlBindings } from "../types";
import { getWeapon, type WeaponLoadout } from "../weapons/catalog";
import { getLoadoutSight, getSightView } from "../weapons/sight-choice";
import { KeyPrint } from "./KeyPrint";
import "./playground-hud.css";

/**
 * Playground overlay: short toasts, and the help list (H): which areas are on,
 * the moves nobody would look for, the gun rack, the key to inspect the gun and
 * the bot settings. Reads the playground store.
 */

type HelpMove = { keys: readonly (keyof ControlBindings)[]; text: string; onlyIn?: PlaygroundAreaId };
const MOVES: readonly HelpMove[] = [
  { keys: ["sprint", "crouch"], text: "Slide" },
  { keys: ["jump"], text: "Go over low cover, or just sprint at it" },
  { keys: ["jump"], text: "Jump off a wall, just as you touch it" },
  { keys: ["moveLeft", "moveRight"], text: "Right after a jump: turn in the air" },
  { keys: ["jump"], text: "As you get onto a block: jump on" },
  { keys: ["unarm"], text: "Empty hands: you run faster" },
  // The high blocks of the other areas are closed for it (`noClimb`).
  { keys: ["moveForward"], text: "Hold in the air at a high block: climb it", onlyIn: "lab" },
];

/** Same colours as the plates in the world: lit while the area is on. */
const DOT_OFF = "#5b636d";

function areaState(id: PlaygroundAreaId, sections: { range: boolean; bots: boolean; drones: boolean }) {
  if (id === "lab") return null;
  return sections[id] ? "on" : "off";
}

export function PlaygroundHud({ keybinds, loadout }: { keybinds: ControlBindings; loadout: WeaponLoadout }) {
  const hud = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundHud);
  const [, forceToastRefresh] = useState(0);
  // A challenge has its own words and keys on the screen.
  const inRun = useRun().phase !== "idle";

  // Hide the toast when it expires; behind the pause menu its time stands.
  const { toast, active } = hud;
  useEffect(() => {
    if (!toast || !active) return;
    const remaining = toast.untilMs - gameNow();
    if (remaining <= 0) return;
    const timer = window.setTimeout(() => forceToastRefresh((value) => value + 1), remaining + 20);
    return () => window.clearTimeout(timer);
  }, [active, toast]);

  if (!active) return null;
  const zooms = getSightView(getWeapon(loadout.primary), getLoadoutSight(loadout, loadout.primary)).adsZoom;
  const toastVisible = toast !== null && toast.untilMs > gameNow();

  return (
    <div className="pg-hud" aria-live="polite">
      {toastVisible ? <div key={toast.id} className="pg-hud__toast">{toast.text}</div> : null}

      {inRun ? null : hud.helpOpen
        ? (
          <div className="pg-hud__help pg-hud__help--open">
            <div className="pg-hud__help-title">Help</div>
            <div className="pg-hud__note">Walk along the firing line to change areas. Entering one turns it on, leaving turns it off. Shoot its plate to switch it by hand.</div>
            {VISIBLE_PLAYGROUND_AREAS.map((area) => {
              const state = areaState(area.id, hud.sections);
              return (
                <div
                  key={area.id}
                  className={`pg-hud__row${hud.area === area.id ? " pg-hud__row--here" : ""}`}
                >
                  <span className="pg-hud__dot" style={{ background: state === "on" ? SECTION_LIGHT : state === "off" ? DOT_OFF : area.accent }} />
                  {area.name}
                  {state ? <span className={`pg-hud__state pg-hud__state--${state}`}>{state}</span> : null}
                </div>
              );
            })}
            {MOVES.filter(({ keys, onlyIn }) => keys.every((key) => keybinds[key] !== "") && (!onlyIn || onlyIn === hud.area))
              .map(({ keys, text }) => (
                <div key={text} className="pg-hud__row">
                  {keys.map((key) => <span key={key} className="pg-hud__key"><KeyPrint code={keybinds[key]} /></span>)}
                  {text}
                </div>
              ))}
            <div className="pg-hud__row">
              <span className="pg-hud__key">B</span>
              Guns
            </div>
            {keybinds.inspect === ""
              ? null
              : (
                <div className="pg-hud__row">
                  <span className="pg-hud__key"><KeyPrint code={keybinds.inspect} /></span>
                  Inspect gun
                </div>
              )}
            {zooms.length > 1
              ? (
                <div className="pg-hud__row">
                  <span className="pg-hud__key">Wheel</span>
                  While you aim: {zooms.map((zoom) => `${zoom}x`).join(" or ")}
                </div>
              )
              : null}
            <div className="pg-hud__row">
              <span className="pg-hud__key">N</span>
              Bot level: {BOT_DIFFICULTIES[hud.botDifficulty].label}
            </div>
            <div className="pg-hud__row pg-hud__row--plain">
              Bot speed: {BOT_SPEEDS[hud.botSpeed].label} (shoot the speed plate)
            </div>
            <div className="pg-hud__row">
              <span className="pg-hud__key">H</span>
              Hide
            </div>
          </div>
        )
        : (
          <div className="pg-hud__help pg-hud__help--closed">
            <div className="pg-hud__row">
              <span className="pg-hud__key">B</span>
              Guns
            </div>
            <div className="pg-hud__row">
              <span className="pg-hud__key">H</span>
              Help
            </div>
          </div>
        )}
    </div>
  );
}
