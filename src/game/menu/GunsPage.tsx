import { useEffect, useRef, useState } from "react";
import { PadPicturePrint } from "../hud/PadPrint";
import { describeGun, getHitsToKill } from "../hud/rack/gun-facts";
import { getSwatchBackground } from "../hud/rack/gun-pictures";
import { RACK_BAYS } from "../hud/rack/rack-places";
import { SightIcon } from "../hud/rack/SightIcon";
import { useDevice } from "../input/hands";
import { useLowGlass } from "../phone/low-glass";
import { isPhone } from "../phone/phone-profile";
import { loadGun } from "../scene/WeaponModels";
import {
  getLoadoutFinish,
  getWeapon,
  WEAPON_CLASS_LABELS,
  type WeaponDefinition,
  type WeaponId,
  type WeaponLoadout,
  withLoadoutFinish,
} from "../weapons/catalog";
import { getFinishChoices, getGunLook, isCollection } from "../weapons/collections";
import { type FinishId, getFinish } from "../weapons/finishes/catalog";
import { damageAt, farDistance } from "../weapons/gun-rules";
import { getLoadoutSight, getSightChoices, SIGHT_NAMES, type SightId, withLoadoutSight } from "../weapons/sight-choice";
import { Choices, Tiles } from "./Choices";
import { listGuns } from "./gun-list";
import { InspectorStage } from "./inspector/InspectorStage";
import { followShown, type StageStatus } from "./inspector/stage-status";
import { getFirstStatus, useInspector } from "./inspector/use-inspector";
import { stepOnArrow } from "./step-on-arrow";
import { StillGun } from "./StillGun";
import "./loadout-pages.css";

export type GunSlot = "primary" | "sidearm";

const SLOTS = RACK_BAYS.map((bay) => ({
  slot: bay.id,
  name: bay.id === "primary" ? "Primary" : "Sidearm",
  guns: listGuns(bay).map((id) => ({ id })),
}));

const VIEWS = [
  { id: "right", name: "Right side" },
  { id: "left", name: "Left side" },
  { id: "top", name: "Top" },
  { id: "close", name: "Close up" },
];
/** On a phone they and what else one does with the gun stand in one row under it. */
const LOW_VIEWS = [
  { id: "right", name: "Right" },
  { id: "left", name: "Left" },
  { id: "top", name: "Top" },
  { id: "close", name: "Close" },
];
/** Free above and below the gun for its name and its numbers, rem. */
const ROOM = { top: 5.5, bottom: 11.7 };
/** On a phone the numbers are behind a button; with the bars of the browser the name is smaller, too (phone.css). */
const LOW_ROOM = { top: 4, bottom: 3.9 };
const LOWEST_ROOM = { top: 2.2, bottom: 3.7 };
const LOWEST_WINDOW = 300;
/** A phone narrower than this has the buttons under the gun in two rows. */
const NARROW_ROOM = { top: 4, bottom: 7.2 };
const NARROW_WINDOW = 700;
/** Between the gun and the columns beside it, pixels. */
const ROOM_SIDE = 24;

const damageText = (weapon: WeaponDefinition, distance: number) =>
  `${damageAt(weapon, "body", distance)} body, ${Math.round(damageAt(weapon, "head", distance))} head`;

/** What the page says about a gun, worked out from its rules. */
function getFacts(id: WeaponId) {
  const weapon = getWeapon(id);
  const { body, head } = getHitsToKill(id, 0);
  const far = farDistance(weapon);
  const facts = [
    { name: "Best range", value: `${weapon.bestRange[0]} to ${weapon.bestRange[1]} m` },
    { name: "Hits to kill", value: head === null ? `${body} up close` : `${body} body, ${head} head` },
    { name: weapon.pellets ? `Damage per pellet, ${weapon.pellets.length} pellets` : "Damage", value: damageText(weapon, 0) },
  ];
  if (Number.isFinite(far)) facts.push({ name: `Past ${far} m`, value: damageText(weapon, far + 1) });
  return [...facts, { name: "Rounds", value: `${weapon.magazine}` }];
}

/** The list of guns, one of them live in 3D, and its finish and sight. The one shown is always a carried one: a click equips it. */
export function GunsPage({ slot, onSlotChange, loadout, onLoadoutChange }: {
  /** Which of the two carried guns is shown. */
  slot: GunSlot;
  onSlotChange: (slot: GunSlot) => void;
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
}) {
  const page = useRef<HTMLDivElement>(null);
  const byPad = useDevice() === "pad";
  const inspector = useInspector();
  const isLowGlass = useLowGlass();
  const [showsNumbers, setShowsNumbers] = useState(false);
  const heightRoom = () => {
    if (!isLowGlass) return ROOM;
    if (window.innerWidth <= NARROW_WINDOW) return NARROW_ROOM;
    return window.innerHeight > LOWEST_WINDOW ? LOW_ROOM : LOWEST_ROOM;
  };
  const [status, setStatus] = useState<StageStatus>(getFirstStatus);
  /** A finish or sight the mouse is on. */
  const [look, setLook] = useState<{ finish?: FinishId; sight?: SightId }>({});
  /** Counts the picks: a file that was missing is asked for again. */
  const [picks, setPicks] = useState(0);
  const id = loadout[slot];
  const weapon = getWeapon(id);
  const finish = getLoadoutFinish(loadout, id);
  const sight = getLoadoutSight(loadout, id);
  const shownFinish = look.finish ?? finish;
  const shownSight = look.sight ?? sight;
  const sights = getSightChoices(id).map((choice) => ({ id: choice, name: SIGHT_NAMES[choice] }));

  useEffect(() => {
    if (!inspector) return;
    return followShown(inspector.showGun({ id, finish: shownFinish, sight: shownSight }), setStatus);
  }, [inspector, id, shownFinish, shownSight, picks]);

  // On a phone one gun at a time is unpacked: next the one he sees in its collection, and those beside it in the list.
  useEffect(() => {
    if (!isPhone || !inspector || status !== "shown") return;
    const all = SLOTS.flatMap(({ guns }) => guns.map((gun) => gun.id));
    const at = all.indexOf(id);
    const worn = (gun: WeaponId, itsFinish = getLoadoutFinish(loadout, gun)) => ({ id: gun, finish: itsFinish, sight: getLoadoutSight(loadout, gun) });
    const collections = getFinishChoices(id).filter((choice) => isCollection(choice.id)).map((choice) => worn(id, choice.id));
    void inspector.prepare([...collections, ...[all[at + 1], all[at - 1]].filter(Boolean).map((gun) => worn(gun))]);
  }, [inspector, id, loadout, status, shownFinish, shownSight]);

  const pick = (next: WeaponId) => {
    setLook({});
    setPicks((count) => count + 1);
    const { slot: nextSlot } = getWeapon(next);
    onSlotChange(nextSlot);
    if (loadout[nextSlot] !== next) onLoadoutChange({ ...loadout, [nextSlot]: next });
  };
  const widthOf = (column: string) => page.current?.querySelector<HTMLElement>(column)?.offsetWidth ?? 0;

  return (
    <div className="gt-pages" ref={page}>
      <nav className="gt-pages-left" aria-label="Guns">
        {SLOTS.map(({ slot: listed, name, guns }) => (
          <section key={listed}>
            <h2>{name}</h2>
            <div
              role="radiogroup"
              aria-label={name}
              className={`gt-gun-list is-${listed}`}
              onKeyDown={(event) => stepOnArrow(event, guns, loadout[listed], (gun) => pick(gun.id))}
            >
              {guns.map(({ id: gun }) => {
                const carried = loadout[listed] === gun;
                return (
                  <button
                    key={gun}
                    type="button"
                    role="radio"
                    aria-checked={carried}
                    tabIndex={carried ? 0 : -1}
                    data-option={gun}
                    className={`gt-gun-row${carried ? " is-carried" : ""}${gun === id ? " is-shown" : ""}`}
                    // As in the gun rack: on a phone it loads from the touch on.
                    onPointerDown={isPhone ? () => void loadGun(gun, getLoadoutFinish(loadout, gun)) : undefined}
                    onClick={() => pick(gun)}
                  >
                    <span className="gt-gun-row-text">
                      <span className="gt-display">{getWeapon(gun).name}</span>
                      <small>{WEAPON_CLASS_LABELS[getWeapon(gun).class]}</small>
                    </span>
                    <StillGun
                      id={gun}
                      finish={getLoadoutFinish(loadout, gun)}
                      sight={getLoadoutSight(loadout, gun)}
                      className="gt-still"
                    />
                  </button>
                );
              })}
            </div>
          </section>
        ))}
      </nav>

      <InspectorStage
        inspector={inspector}
        status={inspector === null ? "missing" : status}
        label={`${weapon.name} in 3D`}
        views={isLowGlass ? LOW_VIEWS : VIEWS}
        getRoom={() => ({ ...heightRoom(), left: widthOf(".gt-pages-left") + ROOM_SIDE, right: widthOf(".gt-pages-right") + ROOM_SIDE })}
        fallback={<StillGun id={id} finish={shownFinish} sight={shownSight} className={`gt-still is-large is-${slot}`} />}
        extra={
          <>
            <button type="button" className="gt-view is-act" onClick={() => inspector?.workGun(id)}>
              {byPad ? <PadPicturePrint picture="north" /> : null}
              {isLowGlass ? "Action" : "Work the action"}
            </button>
            {isLowGlass
              ? (
                <button
                  type="button"
                  aria-pressed={showsNumbers}
                  className={`gt-view${showsNumbers ? " is-on" : ""}`}
                  onClick={() => setShowsNumbers(!showsNumbers)}
                >
                  Numbers
                </button>
              )
              : null}
          </>
        }
      >
        <header className="gt-inspect-head" aria-live="polite">
          <p>{describeGun(id)}</p>
          <h1 key={id} className="gt-display">{weapon.name}</h1>
          <p className="is-line">{weapon.job}.</p>
        </header>
        {isLowGlass && !showsNumbers ? null : <dl className="gt-inspect-facts">
          {getFacts(id).map(({ name, value }) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{value}</dd>
            </div>
          ))}
        </dl>}
      </InspectorStage>

      <aside className="gt-pages-right" aria-label={`How the ${weapon.name} looks`}>
        <Tiles
          name="Finish"
          kind="finish"
          options={getFinishChoices(id)}
          current={finish}
          isWide={(entry) => isCollection(entry.id)}
          getStyle={(entry) => getSwatchBackground(id, entry.id)}
          onPick={(entry) => onLoadoutChange(withLoadoutFinish(loadout, id, entry.id))}
          onLook={(entry) => setLook(entry ? { finish: entry.id } : {})}
        >
          <p className="gt-pages-line">{getGunLook(id, shownFinish)?.line ?? getFinish(shownFinish).description}</p>
        </Tiles>
        {sights.length > 0
          ? (
            <Choices
              name="Sight"
              options={sights}
              current={sight}
              getIcon={(entry) => <SightIcon sight={entry.id} />}
              onPick={(entry) => onLoadoutChange(withLoadoutSight(loadout, id, entry.id))}
              onLook={(entry) => setLook(entry ? { sight: entry.id } : {})}
            />
          )
          : null}
      </aside>
    </div>
  );
}
