import type { ReactNode } from "react";
import type { WeaponSlotId } from "../../Weapon";
import { getLoadoutFinish, getWeapon, type WeaponId, type WeaponLoadout } from "../../weapons/catalog";
import { getFinishChoices, isCollection } from "../../weapons/collections";
import { type FinishId, getFinish } from "../../weapons/finishes/catalog";
import { getLoadoutSight, getSightChoices, SIGHT_NAMES, type SightId } from "../../weapons/sight-choice";
import { describeGun, getHitsPerBurst, getHitsToKill, getKick, getTestDistance, type Kick } from "./gun-facts";
import { getSwatchBackground } from "./gun-pictures";
import { LOADOUT_SLOTS, WEAPON_SLOT } from "./rack-places";
import { SightIcon } from "./SightIcon";

/** The distance lines of the target range, metres: the same boards stand there. */
const RANGE_MARKS = [10, 20, 30, 50, 70];
const RANGE_END = 70;

const along = (metres: number) => `${(Math.min(metres, RANGE_END) / RANGE_END) * 100}%`;

function rangeStyle(gun: WeaponId) {
  const [from, to] = getWeapon(gun).bestRange;
  return { left: along(from), right: `calc(100% - ${along(to)})` };
}

function RangeRuler({ gun, compare }: { gun: WeaponId; compare: WeaponId | null }) {
  const [from, to] = getWeapon(gun).bestRange;
  return (
    <div className="gt-rack-ruler" role="img" aria-label={`${from} to ${to} metres`}>
      <i className="gt-rack-ruler-ground" />
      <i className="gt-rack-ruler-best" style={rangeStyle(gun)} />
      {compare ? <i className="gt-rack-ruler-yours" style={rangeStyle(compare)} /> : null}
      {RANGE_MARKS.map((metres) => (
        <b key={metres} style={{ left: along(metres) }}>
          {metres === RANGE_END ? `${metres} m` : metres}
        </b>
      ))}
    </div>
  );
}

const counted = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

/** One mark a hit; the ones that come with one burst stand together. */
function Hits({ label, count, perBurst }: { label: string; count: number; perBurst: number | null }) {
  const inGroup = perBurst ?? count;
  const bursts = Math.ceil(count / inGroup);
  return (
    <div className="gt-rack-hits">
      <span>{label}</span>
      <p>
        {Array.from({ length: bursts }, (_, burst) => (
          <span key={burst}>
            {Array.from({ length: Math.min(inGroup, count - burst * inGroup) }, (_, i) => <i key={i} />)}
          </span>
        ))}
        <b>{counted(count, "hit")}{perBurst ? <small>{counted(bursts, "burst")}</small> : null}</b>
      </p>
    </div>
  );
}

/** Drawn units per degree: the same for every gun, so the drawings compare. */
const KICK_SCALE = 9.3;
/** Room around the start of the path. */
const KICK_ROOM = { left: 70, right: 26, up: 60 };

function KickDrawing({ kick, compare }: { kick: Kick; compare: Kick | null }) {
  // Only a kick made stronger in the tuning menu does not fit at the usual scale.
  const scale = Math.min(KICK_SCALE, ...[...kick.path, ...compare?.path ?? []].flatMap(([right, up]) => [
    KICK_ROOM.up / Math.max(up, 0.1),
    (right < 0 ? KICK_ROOM.left : KICK_ROOM.right) / Math.max(Math.abs(right), 0.1),
  ]));
  const toPoint = ([right, up]: Kick["path"][number]) =>
    `${(right * scale).toFixed(1)},${(-up * scale).toFixed(1)}`;
  return (
    <div className="gt-rack-kick">
      {/* The path starts right of the middle, clear of the words. */}
      <svg viewBox="-72 -62 100 66" preserveAspectRatio="xMidYMax meet" aria-hidden="true">
        {compare ? <polyline className="is-yours" points={compare.path.map(toPoint).join(" ")} /> : null}
        <polyline points={kick.path.map(toPoint).join(" ")} />
        {kick.path.map((step, index) => {
          const [cx, cy] = toPoint(step).split(",");
          return <circle key={index} cx={cx} cy={cy} r="1.6" />;
        })}
      </svg>
      <p>
        Kick
        <b>{kick.word}</b>
      </p>
      <small>
        {kick.shots}
        {kick.jumps && <span>each jumps</span>}
      </small>
    </div>
  );
}

type SightRowProps = {
  gun: WeaponId;
  loadout: WeaponLoadout;
  /** The cap of the key that takes the next one. */
  sightKey: ReactNode;
  onSight: (gun: WeaponId, sight: SightId) => void;
};

/** The sights that fit the gun, as one sees through them; nothing for a gun with only one. */
function SightRow({ gun, loadout, sightKey, onSight }: SightRowProps) {
  const choices = getSightChoices(gun);
  if (choices.length === 0) return null;
  const sight = getLoadoutSight(loadout, gun);
  return (
    <div className="gt-rack-sight">
      <h3>Sight {sightKey}</h3>
      <div role="radiogroup" aria-label={`${getWeapon(gun).name} sight`}>
        {choices.map((id) => (
          <button
            key={id}
            type="button"
            role="radio"
            data-sight={id}
            aria-checked={id === sight}
            className={`gt-rack-choice${id === sight ? " is-on" : ""}`}
            onClick={() => onSight(gun, id)}
          >
            <SightIcon sight={id} />
            {SIGHT_NAMES[id]}
          </button>
        ))}
      </div>
    </div>
  );
}

type RackPanelProps = SightRowProps & {
  /** Shows the carried gun of this slot. */
  onShowSlot: (slot: WeaponSlotId) => void;
  onFinish: (gun: WeaponId, finish: FinishId) => void;
};

/** What a gun is for, beside the wall. A gun he does not carry is set against the one he does. */
export function RackPanel({ gun, loadout, sightKey, onShowSlot, onFinish, onSight }: RackPanelProps) {
  const { name, slot, job, magazine } = getWeapon(gun);
  const carried = loadout[slot];
  const yours = carried === gun ? null : carried;
  const distance = getTestDistance(gun);
  const hits = getHitsToKill(gun, distance);
  const perBurst = getHitsPerBurst(gun);
  const yourHits = yours && getHitsToKill(yours, distance);
  const finish = getLoadoutFinish(loadout, gun);

  return (
    <aside className="gt-rack-panel" data-solid data-shown-gun={gun}>
      <div>
        <div className="gt-rack-title">
          <h2>{name}</h2>
          <p>
            {describeGun(gun)}
            <br />
            {magazine} rounds
          </p>
        </div>
        <p className="gt-rack-job">{job}.</p>
        <div className="gt-rack-range">
          <span>Best range</span>
          <RangeRuler gun={gun} compare={yours} />
        </div>
        <div className="gt-rack-facts">
          <div>
            <h3>To kill at {distance} m</h3>
            {hits.body ? <Hits label="Body" count={hits.body} perBurst={perBurst} /> : null}
            {hits.head ? <Hits label="Head" count={hits.head} perBurst={perBurst} /> : null}
            {yours && yourHits
              ? (
                <div className="gt-rack-hits is-yours">
                  <span>Your {getWeapon(yours).name}</span>
                  <p>
                    {yourHits.body
                      ? `${yourHits.body} body${yourHits.head ? `, ${yourHits.head} head` : ""}`
                      : "too far"}
                  </p>
                </div>
              )
              : null}
          </div>
          <KickDrawing kick={getKick(gun)} compare={yours && getKick(yours)} />
        </div>
      </div>
      <div className="gt-rack-finish">
        <div className="gt-rack-finish-head">
          <h3>Finish</h3>
          {LOADOUT_SLOTS.map((entry) => (
            <button
              key={entry}
              type="button"
              className="gt-rack-tab"
              aria-pressed={loadout[entry] === gun}
              onClick={() => onShowSlot(WEAPON_SLOT[entry])}
            >
              {getWeapon(loadout[entry]).name}
            </button>
          ))}
          <b>{getFinish(finish).name}</b>
        </div>
        <div className="gt-rack-tiles" role="radiogroup" aria-label={`${name} finish`}>
          {getFinishChoices(gun).map((entry) => (
            <button
              key={entry.id}
              type="button"
              role="radio"
              aria-checked={entry.id === finish}
              aria-label={entry.name}
              title={entry.name}
              // Only a gun he carries can be painted.
              disabled={yours !== null}
              className={`gt-rack-tile${isCollection(entry.id) ? " is-wide" : ""}${entry.id === finish ? " is-on" : ""}`}
              style={getSwatchBackground(gun, entry.id)}
              onClick={() => onFinish(gun, entry.id)}
            />
          ))}
        </div>
        {/* Below the finishes, so those keep their place whether there is a row or not. */}
        <SightRow gun={gun} loadout={loadout} sightKey={sightKey} onSight={onSight} />
      </div>
    </aside>
  );
}
