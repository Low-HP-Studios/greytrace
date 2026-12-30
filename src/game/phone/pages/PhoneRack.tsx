import { memo, type ReactNode, useEffect, useRef } from "react";
import { describeGun, getHitsToKill, getKick, getTestDistance } from "../../hud/rack/gun-facts";
import { getSwatchBackground } from "../../hud/rack/gun-pictures";
import { getGunInHand, LOADOUT_SLOT, RACK_BAYS, RACK_KEY } from "../../hud/rack/rack-places";
import { SightIcon } from "../../hud/rack/SightIcon";
import { useRackAhead, useRackPicks } from "../../hud/rack/use-rack-picks";
import { PadPicturePrint } from "../../hud/PadPrint";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { listGuns } from "../../menu/gun-list";
import { StillGun } from "../../menu/StillGun";
import { loadGun } from "../../scene/WeaponModels";
import { getLoadoutFinish, getWeapon, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { getFinishChoices, isCollection } from "../../weapons/collections";
import { getFinish } from "../../weapons/finishes/catalog";
import { getLoadoutSight, getSightChoices, SIGHT_NAMES } from "../../weapons/sight-choice";
import "./phone-pages.css";

/**
 * The gun rack for fingers: long guns and sidearms in two rows that slide sideways, and beside them the gun looked
 * at. A tap takes a gun, holding a finger on it only shows it. What a pick does is the rack's own (use-rack-picks.ts).
 */

/** From here on a finger only looks. */
const LOOK_MS = 350;
/** A finger that slides the row is known as one by then: a gun it only passes is not loaded. */
const LOAD_MS = 60;

const ROW_NAMES = { primary: "Primary", sidearm: "Sidearm" } as const;
/** One kind after the other, as on the Guns page: here no key gives a gun its place. */
const ROWS = RACK_BAYS.map((bay) => ({ id: bay.id, guns: listGuns(bay) }));

type CellProps = {
  gun: WeaponId;
  loadout: WeaponLoadout;
  tag: string;
  isShown: boolean;
  onTake: (gun: WeaponId) => void;
  onLook: (gun: WeaponId) => void;
};

function GunCell({ gun, loadout, tag, isShown, onTake, onLook }: CellProps) {
  const { name } = getWeapon(gun);
  const finish = getLoadoutFinish(loadout, gun);
  const finger = useRef({ load: 0, look: 0, looked: false });
  const lift = () => {
    window.clearTimeout(finger.current.load);
    window.clearTimeout(finger.current.look);
  };
  useEffect(() => lift, []);
  return (
    <button
      type="button"
      data-gun={gun}
      className={`gt-pr-gun${tag ? " is-carried" : ""}${isShown ? " is-shown" : ""}`}
      aria-label={`${name}, ${describeGun(gun)}${tag ? `, ${tag}` : ""}`}
      onPointerDown={() => {
        lift();
        finger.current = {
          looked: false,
          // Only the carried guns are there on a phone: this one gets the time until the finger is up.
          load: window.setTimeout(() => void loadGun(gun, finish), LOAD_MS),
          look: window.setTimeout(() => {
            finger.current.looked = true;
            onLook(gun);
          }, LOOK_MS),
        };
      }}
      onPointerUp={lift}
      // The row slides.
      onPointerCancel={lift}
      onClick={() => {
        const { looked } = finger.current;
        finger.current.looked = false;
        if (!looked) onTake(gun);
      }}
    >
      <StillGun id={gun} finish={finish} sight={getLoadoutSight(loadout, gun)} className="gt-pr-picture" />
      <span className="gt-pr-name">{name}</span>
      {tag ? <span className="gt-pr-tag">{tag}</span> : null}
    </button>
  );
}

const hitsText = ({ body, head }: ReturnType<typeof getHitsToKill>) =>
  body ? `${body} body${head ? `, ${head} head` : ""}` : "too far";

/** What the gun does, in words: the drawings of the wall need more room. */
function Facts({ gun, yours }: { gun: WeaponId; yours: WeaponId | null }) {
  const distance = getTestDistance(gun);
  const [from, to] = getWeapon(gun).bestRange;
  return (
    <dl className="gt-pr-facts">
      <div>
        <dt>Hits to kill at {distance} m</dt>
        <dd>{hitsText(getHitsToKill(gun, distance))}</dd>
        {yours ? <dd className="is-yours">{getWeapon(yours).name}: {hitsText(getHitsToKill(yours, distance))}</dd> : null}
      </div>
      <div>
        <dt>Best range</dt>
        <dd>{from} to {to} m</dd>
      </div>
      <div>
        <dt>Kick</dt>
        <dd>{getKick(gun).word}</dd>
        {yours ? <dd className="is-yours">{getWeapon(yours).name}: {getKick(yours).word}</dd> : null}
      </div>
    </dl>
  );
}

type PhoneRackProps = {
  open: boolean;
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  onClose: () => void;
};

export const PhoneRack = memo(function PhoneRack({ open, loadout, onLoadoutChange, onClose }: PhoneRackProps) {
  const rootRef = useRef<HTMLDivElement>(null);
  const warming = useRackAhead(open, loadout);
  const { hand, stepLook, undo, take, pick, undoLast, chooseFinish, chooseSight, shownGun, nextSight } =
    useRackPicks(open, loadout, onLoadoutChange);
  const byPad = useDevice() === "pad";
  const inHand = getGunInHand(loadout, hand);

  useFocusLayer({
    id: "rack",
    level: 2,
    root: () => rootRef.current,
    start: `[data-gun="${loadout[LOADOUT_SLOT[hand ?? "slotA"]]}"]`,
    buttons: {
      west: undoLast,
      north: nextSight,
      l1: () => take("slotA"),
      r1: () => take("slotB"),
      view: onClose,
      east: onClose,
      menu: onClose,
    },
  }, open);

  // Each row starts at the gun he carries.
  const { primary, sidearm } = loadout;
  const carried = useRef([primary, sidearm]);
  useEffect(() => {
    carried.current = [primary, sidearm];
  }, [primary, sidearm]);
  useEffect(() => {
    if (!open) return;
    for (const gun of carried.current) {
      rootRef.current?.querySelector(`[data-gun="${gun}"]`)?.scrollIntoView({ block: "nearest", inline: "center" });
    }
  }, [open]);

  // With a keyboard on the phone the key that opened it closes it, too. Esc is the session's.
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== RACK_KEY || event.repeat) return;
      event.preventDefault();
      event.stopPropagation();
      onClose();
    };
    window.addEventListener("keydown", onKey, { capture: true });
    return () => window.removeEventListener("keydown", onKey, { capture: true });
  }, [onClose, open]);

  const padPicture = (picture: "west" | "east" | "north"): ReactNode => (byPad ? <PadPicturePrint picture={picture} /> : null);
  const { name, slot, job, magazine } = getWeapon(shownGun);
  const yours = loadout[slot] === shownGun ? null : loadout[slot];
  const finish = getLoadoutFinish(loadout, shownGun);
  const sight = getLoadoutSight(loadout, shownGun);
  const sights = getSightChoices(shownGun);
  const look = (gun: WeaponId) => stepLook({ type: "look", gun });
  const tagOf = (gun: WeaponId) =>
    inHand === gun ? "In hand" : gun === primary ? "Slot 1" : gun === sidearm ? "Slot 2" : "";

  return (
    <div
      ref={rootRef}
      className={`gt-pr${open ? " is-open" : warming ? " is-warming" : ""}`}
      role="dialog"
      aria-modal="true"
      aria-label="Gun rack"
      aria-hidden={!open}
      tabIndex={-1}
      onContextMenu={(event) => event.preventDefault()}
    >
      <header className="gt-pr-head">
        <h1 className="gt-display">Gun rack</h1>
        <p>Tap to take, hold to look</p>
        {undo ? <button type="button" className="gt-btn" onClick={undoLast}>{padPicture("west")}Undo</button> : null}
        <button type="button" className="gt-btn gt-btn--accent" onClick={onClose}>{padPicture("east")}Back to play</button>
      </header>

      <div className="gt-pr-rows">
        {ROWS.map(({ id, guns }) => (
          <section key={id} className={`gt-pr-row is-${id}`} aria-label={ROW_NAMES[id]}>
            {guns.map((gun) => (
              <GunCell
                key={gun}
                gun={gun}
                loadout={loadout}
                tag={tagOf(gun)}
                isShown={shownGun === gun}
                onTake={pick}
                onLook={look}
              />
            ))}
          </section>
        ))}
      </div>

      {/* A new gun starts at its top. */}
      <aside key={shownGun} className="gt-pr-panel" data-shown-gun={shownGun}>
        <header>
          <h2 className="gt-display">{name}</h2>
          <p className="gt-pr-kind">{describeGun(shownGun)}, {magazine} rounds</p>
        </header>
        {yours
          ? <button type="button" className="gt-btn gt-btn--accent gt-pr-take" onClick={() => pick(shownGun)}>Take the {name}</button>
          : null}
        {sights.length > 0
          ? (
            <div className="gt-pr-sights" role="radiogroup" aria-label={`${name} sight`}>
              {sights.map((id) => (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  data-sight={id}
                  aria-checked={id === sight}
                  className={`gt-pr-sight${id === sight ? " is-on" : ""}`}
                  onClick={() => chooseSight(shownGun, id)}
                >
                  <SightIcon sight={id} />
                  {SIGHT_NAMES[id]}
                </button>
              ))}
            </div>
          )
          : null}
        {/* Only a gun he carries can be painted. */}
        {yours
          ? null
          : (
            <>
              <h3>Finish <b>{getFinish(finish).name}</b></h3>
              <div className="gt-pr-tiles" role="radiogroup" aria-label={`${name} finish`}>
                {getFinishChoices(shownGun).map((entry) => (
                  <button
                    key={entry.id}
                    type="button"
                    role="radio"
                    aria-checked={entry.id === finish}
                    aria-label={entry.name}
                    className={`gt-pr-tile${isCollection(entry.id) ? " is-wide" : ""}${entry.id === finish ? " is-on" : ""}`}
                    style={getSwatchBackground(shownGun, entry.id)}
                    onClick={() => chooseFinish(shownGun, entry.id)}
                  />
                ))}
              </div>
            </>
          )}
        <p className="gt-pr-job">{job}.</p>
        <Facts gun={shownGun} yours={yours} />
      </aside>
    </div>
  );
});
