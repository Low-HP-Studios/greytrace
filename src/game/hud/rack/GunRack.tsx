import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { gameNow } from "../../game-clock";
import type { ActionKeys } from "../../settings/bindings";
import { getLoadoutFinish, getWeapon, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { getLoadoutSight, SIGHT_NAMES } from "../../weapons/sight-choice";
import { KeyPrint } from "../KeyPrint";
import { useKeyNames } from "./key-names";
import { getGunInHand, getSlotKeys, GUN_BY_KEY, LOADOUT_SLOT, RACK_COLUMNS, RACK_KEY, SIGHT_KEY } from "./rack-places";
import { describeGun, getHitsToKill, getKick, getTestDistance } from "./gun-facts";
import { GunTile } from "./GunTile";
import { ARROW_OF, findNeighbour, isArrow } from "../../input/focus/find-neighbour";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { useLowGlass } from "../../phone/low-glass";
import { isPhone } from "../../phone/phone-profile";
import { PadPicturePrint } from "../PadPrint";
import { useRackAhead, useRackPicks } from "./use-rack-picks";
import { getWalkKeys, WalkingGuard } from "./walking-guard";
import "./gun-rack.css";

/**
 * The gun menu (B): sidearms on the left, the long guns beside them by kind, in the middle of the screen. A pick goes
 * into the hand and closes it. The sights of a gun are small buttons on its tile, V goes through them; a sight alone
 * closes nothing. Finishes are chosen in the main menu. One menu for everybody: a controller sees its own buttons, and
 * on a phone (`is-low`) the tiles are laid out for fingers.
 *
 * It stays in the page, only hidden, and is drawn once unseen behind the menu:
 * the first B then costs one frame, and the start of play none.
 */

type GunRackProps = {
  open: boolean;
  loadout: WeaponLoadout;
  keys: ActionKeys;
  onLoadoutChange: (next: WeaponLoadout) => void;
  onClose: () => void;
};

export const GunRack = memo(function GunRack({
  open,
  loadout,
  keys,
  onLoadoutChange,
  onClose,
}: GunRackProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const warming = useRackAhead(loadout);
  const { hand, look, stepLook, take, pick, chooseSight, shownGun, nextSight } =
    useRackPicks(open, loadout, onLoadoutChange, onClose);
  const device = useDevice();
  const byPad = device === "pad";
  const byTouch = device === "touch";
  const isLow = useLowGlass();
  const keyNames = useKeyNames();
  const slotKeys = useMemo(() => getSlotKeys(keys), [keys]);
  const inHand = getGunInHand(loadout, hand);
  const first = loadout[LOADOUT_SLOT[hand ?? "slotA"]];

  /** Moves the focus to the next gun in the direction of an arrow key. */
  const moveFocus = useCallback((code: string) => {
    const root = rootRef.current;
    if (!root) return;
    const from = root.contains(document.activeElement)
      ? document.activeElement?.closest(".gt-rack-gun")?.querySelector<HTMLButtonElement>("[data-gun]")
      : null;
    const next = from
      ? findNeighbour(root.querySelectorAll<HTMLButtonElement>("[data-gun]"), from, code)
      : root.querySelector<HTMLButtonElement>(`[data-gun="${first}"]`);
    next?.focus({ preventScroll: true });
  }, [first]);

  const stepSight = () => {
    stepLook({ type: "key" });
    nextSight();
  };
  useFocusLayer({
    id: "rack",
    level: 2,
    root: () => rootRef.current,
    start: `[data-gun="${first}"]`,
    move: (direction) => moveFocus(ARROW_OF[direction]),
    buttons: {
      north: stepSight,
      l1: () => take("slotA"),
      r1: () => take("slotB"),
      view: onClose,
      east: onClose,
      menu: onClose,
    },
  }, open);

  const walkKeys = useRef<string[]>([]);
  const [guard] = useState(() => new WalkingGuard((code) => walkKeys.current.includes(code)));
  const actions = useRef({ open, pick, take, nextSight, moveFocus, slotKeys, onClose });
  useEffect(() => {
    walkKeys.current = getWalkKeys(keys);
    actions.current = { open, pick, take, nextSight, moveFocus, slotKeys, onClose };
  });

  useEffect(() => {
    if (open) {
      guard.open(gameNow());
      rootRef.current?.focus({ preventScroll: true });
    } else if (rootRef.current?.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
  }, [guard, open]);

  // Capture phase, so the range's own B (open the menu) does not hear the B that
  // closes it. Esc closes it too: session.ts owns that key. Also listens while
  // it is closed, to know which keys were already down when it opened.
  useEffect(() => {
    const listening = new AbortController();
    const { signal } = listening;
    /** The key that took a gun is still down: play must not hear it as a press of its own. */
    let holding = "";
    window.addEventListener("keydown", (event) => {
      const { code } = event;
      if (event.repeat && code === holding) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      holding = "";
      const mayPick = event.repeat ? false : guard.press(code, gameNow());
      const now = actions.current;
      if (!now.open || event.ctrlKey || event.altKey || event.metaKey) return;
      if (isArrow(code)) {
        now.moveFocus(code);
      } else if (code === RACK_KEY) {
        if (!event.repeat) now.onClose();
      } else if (event.repeat) {
        return;
      } else if (code === SIGHT_KEY) {
        if (mayPick) {
          stepLook({ type: "key" });
          now.nextSight();
        }
      } else if (now.slotKeys.primary.includes(code) || now.slotKeys.sidearm.includes(code)) {
        holding = code;
        now.take(now.slotKeys.primary.includes(code) ? "slotA" : "slotB");
      } else {
        const gun = GUN_BY_KEY.get(code);
        if (!gun) return;
        holding = code;
        if (mayPick) now.pick(gun);
      }
      event.preventDefault();
      event.stopPropagation();
    }, { capture: true, signal });
    window.addEventListener("keyup", (event) => guard.release(event.code, gameNow()), {
      capture: true,
      signal,
    });
    window.addEventListener("blur", () => guard.forget(), { signal });
    return () => listening.abort();
  }, [guard, stepLook]);

  const keyCap = (code: string) => <kbd><KeyPrint code={code} print={keyNames(code)} /></kbd>;

  return (
    <div
      ref={rootRef}
      className={`gt-rack${isLow ? " is-low" : ""}${open ? " is-open" : warming ? " is-warming" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Guns"
      aria-hidden={!open}
      tabIndex={-1}
      onMouseDown={(event) => {
        // Beside the menu is the range: back to it. No shot: the range never hears this button go down.
        if (event.button === 0 && !(event.target as Element).closest("[data-solid]")) onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <section className="gt-rack-panel" data-solid data-shown-gun={shownGun}>
        <header>
          <h1>Pick a gun</h1>
          {byTouch
            ? <button type="button" className="gt-rack-done" onClick={onClose}>Back to play</button>
            : (
              <p>
                <span>{byPad ? <><PadPicturePrint picture="l1" /><PadPicturePrint picture="r1" /></> : <>{keyCap(slotKeys.primary[0])}{keyCap(slotKeys.sidearm[0])}</>} Carried guns</span>
                <span>{byPad ? <PadPicturePrint picture="north" /> : keyCap(SIGHT_KEY)} Sight</span>
                <span>{byPad ? <PadPicturePrint picture="east" /> : keyCap(RACK_KEY)} Close</span>
              </p>
            )}
        </header>
        <div className="gt-rack-columns" onPointerLeave={() => stepLook({ type: "mouseLeaveWall" })}>
          {RACK_COLUMNS.map(({ id, head, places }) => (
            <section key={head} className={`gt-rack-column is-${id}`}>
              <h2>{head}</h2>
              <div>
                {places.map(({ code, gun }) => (
                  <GunTile
                    key={gun}
                    gun={gun}
                    finish={getLoadoutFinish(loadout, gun)}
                    sight={getLoadoutSight(loadout, gun)}
                    keyName={byPad || byTouch ? null : keyNames(code)}
                    tag={inHand === gun ? "In hand" : loadout[id] === gun ? "Carried" : ""}
                    inHand={inHand === gun}
                    looked={byTouch ? look.gun === gun : shownGun === gun}
                    oneSight={isPhone}
                    stepLook={stepLook}
                    onPick={pick}
                    onSight={chooseSight}
                  />
                ))}
              </div>
            </section>
          ))}
        </div>
        {isLow ? null : <GunLine gun={shownGun} sight={SIGHT_NAMES[getLoadoutSight(loadout, shownGun)]} />}
      </section>
    </div>
  );
});

/** What the gun looked at is good for, in one line: only what helps to choose. */
function GunLine({ gun, sight }: { gun: WeaponId; sight: string }) {
  const { name, job, bestRange: [from, to] } = getWeapon(gun);
  const { body, head } = getHitsToKill(gun, getTestDistance(gun));
  return (
    <footer>
      <h3>{name}</h3>
      <p><b>{job}</b>{describeGun(gun)}, {sight.toLowerCase()}</p>
      <dl>
        <div><dt>Best range</dt><dd>{from === 0 ? "Up to" : `${from} to`} {to} m</dd></div>
        <div><dt>Hits to kill</dt><dd>{body ?? "Too far"}{head ? <small>{head} to the head</small> : null}</dd></div>
        <div><dt>Kick</dt><dd className="kick">{getKick(gun).word}</dd></div>
      </dl>
    </footer>
  );
}
