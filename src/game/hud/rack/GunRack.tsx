import { memo, useCallback, useEffect, useMemo, useReducer, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { gameNow } from "../../game-clock";
import { getSlotInHand, takeInHand } from "../../session";
import type { ActionKeys } from "../../settings/bindings";
import type { WeaponSlotId } from "../../Weapon";
import {
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
  withLoadoutFinish,
} from "../../weapons/catalog";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getLoadoutSight, getNextSight, type SightId, withLoadoutSight } from "../../weapons/sight-choice";
import { KeyPrint } from "../KeyPrint";
import { useKeyNames } from "./key-names";
import { isSightPick, type Pick, PickHistory } from "./pick-history";
import { preloadFinishPictures, preloadRackPictures } from "./preload-pictures";
import {
  getGunInHand,
  getSlotKeys,
  GUN_BY_KEY,
  LOADOUT_SLOT,
  RACK_KEY,
  SIGHT_KEY,
  UNDO_KEY,
  WEAPON_SLOT,
} from "./rack-places";
import { getShownGun, RACK_LOOK_START, stepRackLook } from "./rack-look";
import { RackPanel } from "./RackPanel";
import { RackWall } from "./RackWall";
import { ARROW_OF, findNeighbour, isArrow } from "../../input/focus/find-neighbour";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { PadPicturePrint } from "../PadPrint";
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

/** The unseen first drawing: this many frames, and long enough for the browser to have painted it. */
const WARMUP_FRAMES = 3;
const WARMUP_MS = 250;

const history = new PickHistory();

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
  const [warming, setWarming] = useState(false);
  /** The slot in the hands, or on its way there. */
  const [hand, setHand] = useState<WeaponSlotId | null>(null);
  const [look, stepLook] = useReducer(stepRackLook, RACK_LOOK_START);
  const device = useDevice();
  const byPad = device === "pad";
  const byTouch = device === "touch";
  const keyNames = useKeyNames();
  const slotKeys = useMemo(() => getSlotKeys(keys), [keys]);
  const undo = history.last(loadout);

  // Before paint, so the marks are right in the first frame.
  const [wasOpen, setWasOpen] = useState(open);
  if (wasOpen !== open) {
    setWasOpen(open);
    if (open) {
      const inHand = getSlotInHand();
      setHand(inHand);
      stepLook({ type: "open", slot: inHand ?? "slotA" });
    }
  }

  const firstLoadout = useRef(loadout);
  useEffect(() => {
    let frame = 0;
    let cancelled = false;
    void preloadRackPictures(firstLoadout.current).then(() => {
      if (cancelled) return;
      setWarming(true);
      let left = WARMUP_FRAMES;
      let from: number | null = null;
      const step = (nowMs: number) => {
        from ??= nowMs;
        left -= 1;
        if (left <= 0 && nowMs - from >= WARMUP_MS) setWarming(false);
        else frame = requestAnimationFrame(step);
      };
      frame = requestAnimationFrame(step);
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
    };
  }, []);

  // The carried guns can change their finish: the other pictures of these two.
  const { primary, sidearm } = loadout;
  useEffect(() => {
    if (!open) return;
    const timer = window.setTimeout(() => {
      preloadFinishPictures(primary);
      preloadFinishPictures(sidearm);
    }, 100);
    return () => window.clearTimeout(timer);
  }, [open, primary, sidearm]);

  const take = useCallback((slot: WeaponSlotId, gun?: WeaponId) => {
    takeInHand(slot, gun);
    setHand(slot);
    stepLook({ type: "showSlot", slot });
  }, []);

  const pick = useCallback((gun: WeaponId) => {
    const slot = getWeapon(gun).slot;
    const carried = loadout[slot];
    const weaponSlot = WEAPON_SLOT[slot];
    if (carried === gun) {
      take(weaponSlot);
      return;
    }
    history.add({ slot: weaponSlot, from: carried, to: gun, hand: getSlotInHand() });
    take(weaponSlot, gun);
    onLoadoutChange({ ...loadout, [slot]: gun });
  }, [loadout, onLoadoutChange, take]);

  const undoPick = useCallback((last: Pick) => {
    history.drop();
    if (isSightPick(last)) {
      onLoadoutChange(withLoadoutSight(loadout, last.gun, last.from));
      return;
    }
    const { slot, from, hand: before } = last;
    take(slot, from);
    if (before && before !== slot) take(before);
    onLoadoutChange({ ...loadout, [LOADOUT_SLOT[slot]]: from });
  }, [loadout, onLoadoutChange, take]);

  const chooseFinish = useCallback((gun: WeaponId, finish: FinishId) => {
    onLoadoutChange(withLoadoutFinish(loadout, gun, finish));
  }, [loadout, onLoadoutChange]);

  const chooseSight = useCallback((gun: WeaponId, sight: SightId) => {
    const from = getLoadoutSight(loadout, gun);
    if (sight === from) return;
    history.add({ gun, from, to: sight });
    onLoadoutChange(withLoadoutSight(loadout, gun, sight));
  }, [loadout, onLoadoutChange]);

  const shownGun = getShownGun(look, loadout);
  const nextSight = useCallback(() => {
    const next = getNextSight(shownGun, getLoadoutSight(loadout, shownGun));
    if (next) chooseSight(shownGun, next);
  }, [chooseSight, loadout, shownGun]);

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
  }, [hand, loadout, look.slot]);

  const undoLast = () => {
    if (!undo) return;
    stepLook({ type: "key" });
    undoPick(undo);
  };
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
  }, [guard]);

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
