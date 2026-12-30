import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { gameNow } from "../../game-clock";
import type { ActionKeys } from "../../settings/bindings";
import type { WeaponLoadout } from "../../weapons/catalog";
import { KeyPrint } from "../KeyPrint";
import { useKeyNames } from "./key-names";
import {
  getGunInHand,
  getSlotKeys,
  GUN_BY_KEY,
  LOADOUT_SLOT,
  RACK_KEY,
  SIGHT_KEY,
  UNDO_KEY,
} from "./rack-places";
import { RackPanel } from "./RackPanel";
import { RackWall } from "./RackWall";
import { ARROW_OF, findNeighbour, isArrow } from "../../input/focus/find-neighbour";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { PadPicturePrint } from "../PadPrint";
import { useRackAhead, useRackPicks } from "./use-rack-picks";
import { getWalkKeys, WalkingGuard } from "./walking-guard";
import "./gun-rack.css";

/**
 * The gun rack (B): all 13 guns on a wall over the range, each at the place of
 * its key. A pick goes into the hand at once and is saved; the rack stays open
 * until B, Esc or a click beside it. V changes the sight of the gun looked at,
 * U takes the last pick or sight back. With a controller the header and the
 * panel show its buttons, and the wall no keys.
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
  const warming = useRackAhead(open, loadout);
  const { hand, look, stepLook, undo, take, pick, undoPick, undoLast, chooseFinish, chooseSight, shownGun, nextSight } =
    useRackPicks(open, loadout, onLoadoutChange);
  const device = useDevice();
  const byPad = device === "pad";
  const byTouch = device === "touch";
  const keyNames = useKeyNames();
  const slotKeys = useMemo(() => getSlotKeys(keys), [keys]);

  /** Moves the focus to the next gun or tile in the direction of an arrow key. */
  const moveFocus = useCallback((code: string) => {
    const root = rootRef.current;
    if (!root) return;
    const carried = loadout[LOADOUT_SLOT[hand ?? "slotA"]];
    const from = root.contains(document.activeElement) &&
      document.activeElement?.closest<HTMLButtonElement>("button");
    const next = from
      ? findNeighbour(root.querySelectorAll("button"), from, code)
      : root.querySelector<HTMLButtonElement>(`[data-gun="${carried}"]`);
    if (!next) return;
    // The tiles belong to a gun he carries, not to one he only looked at.
    if (!next.dataset.gun) flushSync(() => stepLook({ type: "showSlot", slot: look.slot }));
    // The carried gun may have no row of sights.
    const there = next.isConnected || !from ? next : findNeighbour(root.querySelectorAll("button"), from, code);
    there?.focus({ preventScroll: true });
  }, [hand, loadout, look.slot, stepLook]);

  const stepSight = () => {
    stepLook({ type: "key" });
    nextSight();
  };
  useFocusLayer({
    id: "rack",
    level: 2,
    root: () => rootRef.current,
    start: `[data-gun="${loadout[LOADOUT_SLOT[hand ?? "slotA"]]}"]`,
    move: (direction) => moveFocus(ARROW_OF[direction]),
    buttons: {
      west: undoLast,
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
  const actions = useRef({ open, pick, take, undo, undoPick, nextSight, moveFocus, slotKeys, onClose });
  useEffect(() => {
    walkKeys.current = getWalkKeys(keys);
    actions.current = { open, pick, take, undo, undoPick, nextSight, moveFocus, slotKeys, onClose };
  });

  useEffect(() => {
    if (open) {
      guard.open(gameNow());
      rootRef.current?.focus({ preventScroll: true });
    } else if (rootRef.current?.contains(document.activeElement)) {
      (document.activeElement as HTMLElement).blur();
    }
  }, [guard, open]);

  // Capture phase, so the range's own B (open the rack) does not hear the B that
  // closes it. Esc closes it too: session.ts owns that key. Also listens while
  // the rack is closed, to know which keys were already down when it opened.
  useEffect(() => {
    const listening = new AbortController();
    const { signal } = listening;
    window.addEventListener("keydown", (event) => {
      const { code } = event;
      const mayPick = event.repeat ? false : guard.press(code, gameNow());
      const now = actions.current;
      if (!now.open || event.ctrlKey || event.altKey || event.metaKey) return;
      if (isArrow(code)) {
        now.moveFocus(code);
      } else if (code === RACK_KEY) {
        if (!event.repeat) now.onClose();
      } else if (event.repeat) {
        return;
      } else if (code === UNDO_KEY) {
        if (now.undo) {
          stepLook({ type: "key" });
          now.undoPick(now.undo);
        }
      } else if (code === SIGHT_KEY) {
        if (mayPick) {
          stepLook({ type: "key" });
          now.nextSight();
        }
      } else if (now.slotKeys.primary.includes(code) || now.slotKeys.sidearm.includes(code)) {
        now.take(now.slotKeys.primary.includes(code) ? "slotA" : "slotB");
      } else {
        const gun = GUN_BY_KEY.get(code);
        if (!gun) return;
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
      className={`gt-rack${open ? " is-open" : warming ? " is-warming" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Gun rack"
      aria-hidden={!open}
      tabIndex={-1}
      onMouseDown={(event) => {
        // Beside the wall and the panel is the range: back to it. No shot: the
        // range never hears this button go down.
        if (event.button === 0 && !(event.target as Element).closest("[data-solid]")) onClose();
      }}
      onContextMenu={(event) => event.preventDefault()}
    >
      <section className="gt-rack-wall">
        <header>
          <h1>Gun rack</h1>
          {byPad
            ? (
              <p>
                <span><PadPicturePrint picture="south" /> Take</span>
                <span><PadPicturePrint picture="l1" /> <PadPicturePrint picture="r1" /> Long gun, sidearm</span>
                {undo ? <span><PadPicturePrint picture="west" /> Undo</span> : null}
                <span><PadPicturePrint picture="east" /> Back to the range</span>
              </p>
            )
            : byTouch ? (
              <p>
                {undo ? <button type="button" className="gt-rack-tap" data-solid onClick={undoLast}>Undo</button> : null}
                <button type="button" className="gt-rack-tap gt-rack-done" data-solid onClick={onClose}>Back to the range</button>
              </p>
            ) : (
              <p>
                <span>{keyCap(slotKeys.primary[0])} {keyCap(slotKeys.sidearm[0])} Take in hand</span>
                {undo ? <span>{keyCap(UNDO_KEY)} Undo</span> : null}
                <span>{keyCap(RACK_KEY)} Back to the range</span>
              </p>
            )}
        </header>
        <RackWall
          loadout={loadout}
          hand={getGunInHand(loadout, hand)}
          look={look.gun}
          keyNames={byPad || byTouch ? null : keyNames}
          stepLook={stepLook}
          onPick={pick}
        />
      </section>
      <RackPanel
        gun={shownGun}
        loadout={loadout}
        sightKey={byPad ? <PadPicturePrint picture="north" /> : byTouch ? null : keyCap(SIGHT_KEY)}
        onShowSlot={(slot) => stepLook({ type: "showSlot", slot })}
        onFinish={chooseFinish}
        onSight={chooseSight}
      />
    </div>
  );
});
