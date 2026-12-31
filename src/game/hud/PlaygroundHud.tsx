import { useEffect, useState, useSyncExternalStore } from "react";
import { useRun } from "../challenges/run-store";
import { gameNow } from "../game-clock";
import { useDevice } from "../input/hands";
import type { PicturedAction } from "../input/pad/pad-names";
import { useFistButton } from "../input/touch/use-fist-button";
import { PLAYGROUND_AREAS, SECTION_LIGHT } from "../scene/playground/layout";
import {
  BOT_DIFFICULTIES,
  BOT_SPEEDS,
  getPlaygroundHud,
  subscribePlaygroundHud,
} from "../scene/playground/playground-store";
import type { WorldId } from "../scene/practice-maps";
import { formatKeyCode } from "../settings-labels";
import { type ActionKeys, isKeyInUse, isWheel, WHEEL_DOWN, WHEEL_UP } from "../settings/bindings";
import type { ControlBindings } from "../types";
import { getWeapon, type WeaponLoadout } from "../weapons/catalog";
import { getMeleeLook } from "../weapons/melee-looks";
import { getLoadoutSight, getSightView } from "../weapons/sight-choice";
import { KeyPrint } from "./KeyPrint";
import { ActionPrint } from "./PadPrint";
import "./playground-hud.css";

/**
 * Overlay of play on every map: short toasts, and the help list (H): the moves
 * nobody would look for, the gun rack and the key to inspect the gun, and on the
 * range which areas are on and the bot settings. Reads the playground store.
 */

type MoveKey = "sprint" | "crouch" | "jump" | "moveLeft" | "moveRight" | "moveForward" | "unarm";
/** `padText`: the same for a controller, where it is done in another way. */
type HelpMove = { keys: readonly MoveKey[]; text: string; padText?: string; onlyIn?: WorldId };
const MOVES: readonly HelpMove[] = [
  { keys: ["sprint", "crouch"], text: "Slide" },
  { keys: ["jump"], text: "Go over low cover, or just sprint at it" },
  { keys: ["jump"], text: "Jump off a wall, just as you touch it" },
  { keys: ["moveLeft", "moveRight"], text: "Right after a jump: turn in the air" },
  { keys: ["jump"], text: "As you get onto a block: jump on" },
  { keys: ["unarm"], text: "Empty hands: you run faster", padText: "Hold for empty hands: you run faster" },
  { keys: ["moveForward"], text: "Hold in the air at an end of the pump deck: climb it", onlyIn: "saltern" },
  // The high blocks of the range are closed for it (`noClimb`).
  { keys: ["moveForward"], text: "Hold in the air at a high block: climb it", onlyIn: "movement" },
];

/** A stick walks in every direction. */
const actionOf = (key: MoveKey): PicturedAction => key.startsWith("move") ? "move" : key as PicturedAction;

/** Same colours as the plates in the world: lit while the area is on. */
const DOT_OFF = "#5b636d";

const NOTES: Record<WorldId, string> = {
  range: "Doorways behind the firing line lead to the other halls. Entering one turns it on, leaving turns it off. Shoot the switch on the back wall to do it by hand.",
  movement: "Every sign says what to press. The course is on the left of the start: run through the arches, the next one is green.",
  saltern: "Bots walk the whole map and do not shoot back. In the north the pans, in the middle the pumps with the tunnel under them, in the south the sheds and the court.",
};

export function PlaygroundHud({ keys, keybinds, loadout, world }: {
  keys: ActionKeys;
  /** The one key of each action that is shown. */
  keybinds: ControlBindings;
  loadout: WeaponLoadout;
  world: WorldId;
}) {
  const hud = useSyncExternalStore(subscribePlaygroundHud, getPlaygroundHud);
  const [, forceToastRefresh] = useState(0);
  const device = useDevice();
  const byPad = device === "pad";
  const byTouch = device === "touch";
  const hasFist = useFistButton();
  const withKnife = getMeleeLook(loadout.melee) !== null;
  let emptyHands = withKnife ? "With the knife out: strike" : "With empty hands: punch";
  if (byTouch) emptyHands = `${withKnife ? "With the knife out, Fire strikes" : "With empty hands, Fire punches"}${hasFist ? " too" : ", harder in a jump"}`;
  let heavy = withKnife ? "With the knife out: kick or hook" : "With empty hands: heavy punch";
  if (byTouch) heavy = withKnife ? "With the knife out, Aim is a kick or hook" : "With empty hands, Aim is a heavy punch";
  // A challenge has its own words and keys on the screen.
  const runPhase = useRun().phase;
  const inRun = runPhase !== "idle";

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
  const onRange = world === "range";
  const forwardWheel = keys.moveForward.find(isWheel);
  const zoomKey = keybinds.zoom;
  // With one way of it free the wheel still goes through the zooms.
  const wheelTaken = [WHEEL_UP, WHEEL_DOWN].every((code) => isKeyInUse(keys, code));
  const toastVisible = toast !== null && toast.untilMs > gameNow();

  return (
    <div className="pg-hud" aria-live="polite">
      {toastVisible
        ? (
          <div key={toast.id} className={`pg-hud__toast${runPhase === "countdown" ? " pg-hud__toast--count" : ""}`}>
            {toast.text}
          </div>
        )
        : null}

      {inRun ? null : hud.helpOpen
        ? (
          <div className="pg-hud__help pg-hud__help--open">
            <div className="pg-hud__help-title">Help</div>
            <div className="pg-hud__note">{NOTES[world]}</div>
            {(onRange ? PLAYGROUND_AREAS : []).map((area) => {
              const state = hud.sections[area.id] ? "on" : "off";
              return (
                <div
                  key={area.id}
                  className={`pg-hud__row${hud.area === area.id ? " pg-hud__row--here" : ""}`}
                >
                  <span className="pg-hud__dot" style={{ background: state === "on" ? SECTION_LIGHT : DOT_OFF }} />
                  {area.name}
                  <span className={`pg-hud__state pg-hud__state--${state}`}>{state}</span>
                </div>
              );
            })}
            {MOVES.filter(({ keys: names, onlyIn }) =>
              (byPad || names.every((key) => keybinds[key] !== "")) && (!onlyIn || onlyIn === world)
            ).map(({ keys: names, text, padText }) => (
              <div key={text} className="pg-hud__row">
                {names.filter((key) => !byPad || key !== "moveRight").map((key) => (
                  <ActionPrint key={key} action={actionOf(key)}>
                    <span className="pg-hud__key"><KeyPrint code={keybinds[key]} /></span>
                  </ActionPrint>
                ))}
                {(byPad && padText) || text}
              </div>
            ))}
            {forwardWheel && !byPad
              ? (
                <div className="pg-hud__row">
                  <span className="pg-hud__key"><KeyPrint code={forwardWheel} /></span>
                  In a jump, {formatKeyCode(keybinds.moveLeft)} or {formatKeyCode(keybinds.moveRight)}, no{" "}
                  {formatKeyCode(keybinds.moveForward)}: quick turn
                </div>
              )
              : null}
            <div className="pg-hud__row">
              <ActionPrint action="guns"><span className="pg-hud__key">B</span></ActionPrint>
              Guns
            </div>
            {(device === "mouse" && keybinds.melee === "") || (byTouch && !hasFist)
              ? null
              : (
                <div className="pg-hud__row">
                  <ActionPrint action="melee">
                    <span className="pg-hud__key"><KeyPrint code={keybinds.melee} /></span>
                  </ActionPrint>
                  {byTouch ? "The fist button: punch" : "Punch"}, harder in a jump
                </div>
              )}
            {device === "mouse"
              ? null
              : (
                <div className="pg-hud__row">
                  <ActionPrint action="fire">{null}</ActionPrint>
                  {withKnife ? <ActionPrint action="melee">{null}</ActionPrint> : null}
                  {emptyHands}
                </div>
              )}
            <div className="pg-hud__row">
              <ActionPrint action="aim"><span className="pg-hud__key">Right click</span></ActionPrint>
              {heavy}
            </div>
            {keybinds.inspect === "" && !byPad
              ? null
              : (
                <div className="pg-hud__row">
                  <ActionPrint action="inspect"><span className="pg-hud__key"><KeyPrint code={keybinds.inspect} /></span></ActionPrint>
                  Inspect gun
                </div>
              )}
            {zooms.length > 1 && (zoomKey || !wheelTaken)
              ? (
                <div className="pg-hud__row">
                  <ActionPrint action="zoom">
                    <span className="pg-hud__key">{zoomKey ? <KeyPrint code={zoomKey} /> : "Wheel"}</span>
                  </ActionPrint>
                  While you aim: {zooms.map((zoom) => `${zoom}x`).join(" or ")}
                </div>
              )
              : null}
            {world !== "movement"
              ? (
                <div className="pg-hud__row">
                  <ActionPrint action="botLevel"><span className="pg-hud__key">N</span></ActionPrint>
                  Bot level: {BOT_DIFFICULTIES[hud.botDifficulty].label}
                </div>
              )
              : null}
            {onRange
              ? (
                <div className="pg-hud__row pg-hud__row--plain">
                  Bot speed: {BOT_SPEEDS[hud.botSpeed].label} (shoot Speed on the back wall)
                </div>
              )
              : null}
            <div className="pg-hud__row">
              <ActionPrint action="help"><span className="pg-hud__key">H</span></ActionPrint>
              {byPad ? "Hold: hide" : "Hide"}
            </div>
          </div>
        )
        // A finger has no key for them.
        : device === "touch" ? null : (
          <div className="pg-hud__help pg-hud__help--closed">
            <div className="pg-hud__row">
              <ActionPrint action="guns"><span className="pg-hud__key">B</span></ActionPrint>
              Guns
            </div>
            <div className="pg-hud__row">
              <ActionPrint action="help"><span className="pg-hud__key">H</span></ActionPrint>
              {byPad ? "Hold: help" : "Help"}
            </div>
          </div>
        )}
    </div>
  );
}
