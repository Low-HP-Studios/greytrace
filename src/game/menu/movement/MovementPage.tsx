import { useEffect, useRef } from "react";
import { getMovementMap, MOVEMENT_MAPS } from "../../../sim/maps/moves";
import type { MovementMap, MovementMapId } from "../../../sim/maps/moves/movement-map";
import { nextMedal } from "../../../sim/maps/moves/movement-map";
import { DeviceSwitch } from "../../career/DeviceSwitch";
import { useShownDevice } from "../../career/shown-device";
import { MOVEMENT_MAP_OPEN } from "../../internal";
import { getCleanRun, GHOST_CHOICES, type GhostChoice } from "../../moves/ghost-choice";
import { MedalIcon } from "../../moves/MedalIcon";
import { bestMedal, bestTime, getMapRecord, legsOf, type MapRecord, type MovesData, wasReset } from "../../moves/moves-data";
import { hasMoves, useMoves } from "../../moves/moves-store";
import { MEDAL_NAMES, MEDAL_ORDER, medalTime, missing, runTime } from "../../moves/moves-words";
import { worstLeg } from "../../moves/work-on";
import { closeOnBack } from "../../phone/close-on-back";
import { ClosedPlay } from "../../phone/closed-play";
import { useIsPlayClosed } from "../../phone/play-closed";
import { BigButton, PlainButton } from "../kit/Buttons";
import { ArrowIcon } from "../kit/icons";
import { PageHead, Panel, SectionLabel } from "../kit/Pieces";
import { stepOnArrow } from "../step-on-arrow";
import { RouteLine } from "./RouteLine";
import "./movement.css";

/** A map against the clock, or the stations, where one learns the moves one by one. */
export type MovementPick = MovementMapId | "lab";

const STATIONS = { id: "lab", name: "Stations", idea: "Eighteen stations, one move each. Each sign says what to press." } as const;

const ENTRIES: readonly { id: MovementPick }[] = MOVEMENT_MAP_OPEN ? [...MOVEMENT_MAPS, STATIONS] : MOVEMENT_MAPS;

const capital = (word: string) => `${word[0].toUpperCase()}${word.slice(1)}`;
const howMany = (count: number, what: string) => `${count} ${what}${count === 1 ? "" : "s"}`;

/** The movement maps against the clock: where one picks a map, and what he has done there. */
export function MovementPage({ pick, onPick, onStart, onBack, ghost, onGhost }: {
  /** Kept outside: the page is gone in play, and the map shown here is built meanwhile. */
  pick: MovementPick;
  onPick: (pick: MovementPick) => void;
  onStart: (pick: MovementPick) => void;
  /** To Play, from where he came. */
  onBack: () => void;
  ghost: GhostChoice;
  onGhost: (ghost: GhostChoice) => void;
}) {
  const { device, devices, setDevice } = useShownDevice(hasMoves);
  const { data } = useMoves(device);
  const isClosed = useIsPlayClosed();
  const map = pick === "lab" ? null : getMovementMap(pick);
  // A phone's own way back leads to Play, too, and not off the site.
  const back = useRef(onBack);
  useEffect(() => {
    back.current = onBack;
  });
  useEffect(() => closeOnBack(() => back.current()), []);
  return (
    <section className="gt-mv" aria-labelledby="gt-mv-title">
      <div className="gt-mv-head">
        <PlainButton className="gt-mv-back" onClick={onBack} title="Back to Play">
          <ArrowIcon back />
          Back
        </PlainButton>
        <PageHead id="gt-mv-title" title="Movement">Get to the end. Fall, and you go on from the last checkpoint.</PageHead>
        <DeviceSwitch device={device} devices={devices} onPick={setDevice} />
      </div>

      <div
        className="gt-mv-list"
        role="radiogroup"
        aria-label="Map"
        onKeyDown={(event) => stepOnArrow(event, ENTRIES, pick, ({ id }) => onPick(id))}
      >
        {ENTRIES.map(({ id }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === pick}
            tabIndex={id === pick ? 0 : -1}
            data-option={id}
            className="gt-mv-row"
            onClick={() => onPick(id)}
            onDoubleClick={isClosed ? undefined : () => onStart(id)}
          >
            {id === "lab" ? <RowText name={STATIONS.name} idea={STATIONS.idea} /> : <MapRow map={getMovementMap(id)} data={data} />}
          </button>
        ))}
      </div>

      {map ? <MapPanel map={map} data={data} ghost={ghost} onGhost={onGhost} /> : (
        <Panel className="gt-mv-panel is-stations" title={STATIONS.name} line="No medals. Try a move as often as you like.">
          <p>The last stations are a course against the clock, a turn in the air and a jump off a ledge.</p>
        </Panel>
      )}

      <div className="gt-mv-go">
        {isClosed ? <ClosedPlay /> : (
          <>
            <BigButton size="go" label="Start" onClick={() => onStart(pick)} />
            <p>{map ? "The clock starts when you leave the start. Empty hands, the same speed for everybody." : "Walk from station to station, in any order."}</p>
          </>
        )}
      </div>
    </section>
  );
}

const RowText = ({ name, idea }: { name: string; idea: string }) => (
  <span className="gt-mv-name">
    <b className="gt-display">{name}</b>
    <span>{idea}</span>
  </span>
);

function MapRow({ map, data }: { map: MovementMap; data: MovesData }) {
  const best = bestTime(getMapRecord(data, map));
  return (
    <>
      <RowText name={map.name} idea={map.idea} />
      <RouteLine map={map} />
      <span className="gt-mv-kind">
        <b>{capital(map.level)}</b>
        <span>{capital(map.size)}</span>
      </span>
      <span className="gt-mv-best">
        <b className="gt-display">{best === null ? "--" : runTime(best)}</b>
        {best === null ? <span>{wasReset(data, map) ? "Time reset" : "No time yet"}</span> : null}
      </span>
      <MedalIcon medal={bestMedal(data, map)} />
    </>
  );
}

function MapPanel({ map, data, ghost, onGhost }: {
  map: MovementMap;
  data: MovesData;
  ghost: GhostChoice;
  onGhost: (ghost: GhostChoice) => void;
}) {
  const record = getMapRecord(data, map);
  const best = bestTime(record);
  const next = nextMedal(map, best);
  return (
    <Panel
      className="gt-mv-panel"
      title={map.name}
      line={`${capital(map.level)}, ${map.size}. ${howMany(map.gates.length - 2, "checkpoint")}`}
    >
      <dl className="gt-mv-medals" aria-label="Times for a medal">
        {MEDAL_ORDER.map((medal) => {
          const has = best !== null && best <= map.medalsS[medal];
          return (
            <div key={medal} className={has ? "is-won" : undefined}>
              <dt><MedalIcon medal={medal} />{MEDAL_NAMES[medal]}{has ? <span className="gt-visually-hidden">, yours</span> : null}</dt>
              <dd className="gt-display">{medalTime(map.medalsS[medal])}</dd>
            </div>
          );
        })}
      </dl>

      <div className="gt-mv-mine">
        {record && best !== null
          ? (
            <>
              <p>
                <span>Your best</span>
                <b className="gt-display">{runTime(best)}</b>
                <span>{next ? `${missing(best, map.medalsS[next])} to ${MEDAL_NAMES[next].toLowerCase()}` : "The best medal there is"}</span>
              </p>
              <Splits map={map} record={record} />
            </>
          )
          : <p className="is-none">{wasReset(data, map) ? "This map has changed, so your old time no longer counts." : "No time yet. Your best run shows here, leg by leg."}</p>}
      </div>

      <GhostSwitch map={map} ghost={ghost} onGhost={onGhost} hasRun={!!record?.best.path} />
    </Panel>
  );
}

/** His best run as one bar: how long each leg took him, and which one has the most to give. */
function Splits({ map, record: { best } }: { map: MovementMap; record: MapRecord }) {
  const legs = legsOf(best.splitsS);
  const worst = worstLeg(best.splitsS, getCleanRun(map)?.splitsS);
  const nameOf = (leg: number) => map.gates[leg + 1].name;
  return (
    <>
      <ol className="gt-mv-splits" aria-label="Your best run, leg by leg">
        {legs.map((s, leg) => (
          <li key={leg} className={leg === worst?.leg ? "is-worst" : undefined} style={{ flexGrow: s }} title={`${nameOf(leg)}: ${s.toFixed(2)} s`}>
            <span className="gt-visually-hidden">{nameOf(leg)}</span>
            {s.toFixed(1)}
          </li>
        ))}
      </ol>
      <p className="gt-mv-work">{worst ? <>Most time is left in <b>{nameOf(worst.leg)}</b>: {worst.lostS.toFixed(1)} s</> : "Every leg is close to a clean run."}</p>
    </>
  );
}

const GHOST_NAMES: Readonly<Record<GhostChoice, string>> = { off: "Off", best: "My best", maker: "Clean run" };
const GHOSTS = GHOST_CHOICES.map((id) => ({ id }));

function GhostSwitch({ map, ghost, onGhost, hasRun }: {
  map: MovementMap;
  ghost: GhostChoice;
  onGhost: (ghost: GhostChoice) => void;
  /** There is a best run to race. */
  hasRun: boolean;
}) {
  const clean = getCleanRun(map);
  const lines: Record<GhostChoice, string> = {
    off: "You run alone.",
    best: hasRun ? "Your best run runs with you, as a figure of light." : "Your best run runs with you once you have one.",
    maker: clean ? `Played by the computer in ${runTime(clean.splitsS[clean.splitsS.length - 1])}, with your moves and speed.` : "There is none for this map yet.",
  };
  return (
    <div className="gt-mv-ghost">
      <SectionLabel id="gt-mv-ghost">Ghost</SectionLabel>
      <div role="radiogroup" aria-labelledby="gt-mv-ghost" onKeyDown={(event) => stepOnArrow(event, GHOSTS, ghost, ({ id }) => onGhost(id))}>
        {GHOSTS.map(({ id }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === ghost}
            tabIndex={id === ghost ? 0 : -1}
            data-option={id}
            className={`gt-plain${id === ghost ? " is-on" : ""}`}
            onClick={() => onGhost(id)}
          >
            {GHOST_NAMES[id]}
          </button>
        ))}
      </div>
      <p>{lines[ghost]}</p>
    </div>
  );
}
