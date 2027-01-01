import { isPhone } from "../phone/phone-profile";
import { type ReactNode, useMemo, useState } from "react";
import { CHALLENGES } from "../challenges/challenges";
import { ScoreBars } from "../challenges/ScoreBars";
import { ASSIST_NAMES, assistNote, DEVICE_NAMES } from "../input/device-words";
import type { Device } from "../input/hands";
import { PlainButton } from "../menu/kit/Buttons";
import { PageHead, Panel } from "../menu/kit/Pieces";
import { stepOnArrow } from "../menu/step-on-arrow";
import { getWeapon } from "../weapons/catalog";
import { bestOf, type CareerData, countRuns, dayOf, getRecord, type Kind, wasReset } from "./career-data";
import {
  CHART_DAYS,
  count,
  dayChart,
  daysPlayed,
  ENOUGH_FOR_DAY,
  ENOUGH_FOR_KIND,
  favouriteKind,
  type GunRow,
  gunRows,
  kindNumbers,
  longDay,
  percent,
  playTime,
  shortDay,
  tenths,
  weekTrend,
} from "./career-numbers";
import { careerOf, type CareerProblem, hasNumbersIn, useCareer } from "./career-store";
import { whyNotCounted } from "./counting";
import { DayChart } from "./DayChart";
import { DeviceSwitch } from "./DeviceSwitch";
import { useAssistOf, useShownDevice } from "./shown-device";
import "../menu/career.css";

/** What the player's own shots add up to. No points, no levels: only what he can check himself. */

const KIND_NAMES: readonly { id: Kind; name: string }[] = [
  { id: "standing", name: "Standing robots" },
  { id: "moving", name: "Moving robots" },
  { id: "air", name: "Drones" },
];

const PROBLEMS: Record<CareerProblem, string> = {
  broken: "Your saved numbers could not be read. They are kept aside, and counting starts over.",
  newer: "These numbers are from a newer version of the game. Nothing is saved over them.",
  full: "Your browser has no room to save this. Save it to a file, under Guest.",
};

const NONE = "--";
const orNone = (value: number | null, show: (value: number) => string) => value === null ? NONE : show(value);

export function CareerPage({ onShowChallenges }: { onShowChallenges: () => void }) {
  const { device, devices, setDevice } = useShownDevice();
  const { data, problem } = useCareer(device);
  const [kinds, setKinds] = useState<Partial<Record<Device, Kind>>>({});
  const kind = kinds[device] ?? favouriteKind(data);
  const setKind = (next: Kind) => setKinds({ ...kinds, [device]: next });
  const [today] = useState(() => dayOf(new Date()));
  const kindName = KIND_NAMES.find(({ id }) => id === kind)?.name ?? "";
  const chart = useMemo(() => dayChart(data, kind, today), [data, kind, today]);
  const numbers = kindNumbers(data, kind);
  const hasFew = chart?.bars.some(({ few }) => few);

  return (
    <section className="gt-cr" aria-labelledby="gt-career-title">
      <CareerHead device={device} devices={devices} onDevice={setDevice} data={data} today={today} problem={problem} />

      <Panel title="How often you hit" line="Each shot at a robot or a drone counts by itself." className="gt-cr-hits">
        <div
          className="gt-cr-kinds"
          role="radiogroup"
          aria-label="Targets"
          onKeyDown={(event) => stepOnArrow(event, KIND_NAMES, kind, ({ id }) => setKind(id))}
        >
          {KIND_NAMES.map(({ id, name }) => (
            <KindButton key={id} id={id} name={name} data={data} today={today} picked={id === kind} onPick={setKind} />
          ))}
        </div>
        <DayChart key={kind} chart={chart} today={today} label={kindName} />
        <p className="gt-cr-note">
          {chart
            ? `${kindName}, last ${CHART_DAYS} days${hasFew ? `. Hollow: fewer than ${ENOUGH_FOR_KIND} shots that day` : ""}`
            : whyNotCounted()
            ? `${kindName}, last ${CHART_DAYS} days`
            : `${kindName}, last ${CHART_DAYS} days. A day gets its bar from ${ENOUGH_FOR_DAY} shots on.`}
        </p>
        <dl className="gt-cr-facts">
          <Fact
            name="Hits to kill"
            value={orNone(numbers.hitsToKill, tenths)}
            note={numbers.bestPossible === null ? "" : `best possible ${tenths(numbers.bestPossible)}`}
          />
          {kind === "air"
            ? null
            : <Fact name="Head hits" value={orNone(numbers.heads, percent)} note={numbers.heads === null ? "" : "of your hits"} />}
          <Fact name="Kills" value={count(numbers.kills)} />
        </dl>
      </Panel>

      <GunTable key={kind} data={data} kind={kind} kindName={kindName} />

      <BestScores device={device} data={data} today={today} onShowChallenges={onShowChallenges} />
    </section>
  );
}

function CareerHead({ device, devices, onDevice, data, today, problem }: {
  device: Device;
  devices: readonly Device[];
  onDevice: (device: Device) => void;
  data: CareerData;
  today: string;
  problem: CareerProblem | null;
}) {
  const assist = useAssistOf(device);
  /** With others beside it, it has to be told whose. */
  const whose = devices.length > 1 ? `${DEVICE_NAMES[device].toLowerCase()} ` : "";
  const [asked, setAsked] = useState(false);
  const days = daysPlayed(data);
  // It changes only during play, so not while this page is open.
  const notCounted = whyNotCounted();
  return (
    <header className="gt-cr-head">
      <PageHead id="gt-career-title" title="Career">
        {data.seconds === 0
          ? notCounted ? null : "Every shot at a robot or a drone counts from now on. "
          : data.since === today
          ? <><b>{playTime(data.seconds)}</b> on the range, since today. </>
          : (
            <>
              <b>{playTime(data.seconds)}</b> on the range, <b>{count(days)} {days === 1 ? "day" : "days"}</b>{" "}
              since {longDay(data.since, today)}.{" "}
            </>
          )}
        {assist ? assist === "off" ? "Without aim assist." : `With aim assist ${ASSIST_NAMES[assist]}.` : null}
      </PageHead>
      {asked
        ? (
          <div className="gt-cr-question" role="alertdialog" aria-label="Are you sure?">
            <p>Delete all {whose}numbers and best scores? This cannot be undone.</p>
            <PlainButton
              onClick={() => {
                careerOf(device).startOver();
                setAsked(false);
              }}
            >
              Delete
            </PlainButton>
            <PlainButton on data-safe autoFocus onClick={() => setAsked(false)}>Keep them</PlainButton>
          </div>
        )
        : (
          <div className="gt-cr-data">
            <DeviceSwitch device={device} devices={devices} onPick={onDevice} />
            {hasNumbersIn(data) || problem ? <PlainButton onClick={() => setAsked(true)}>Start over</PlainButton> : null}
          </div>
        )}
      {notCounted ? <p className="gt-cr-problem">Nothing counts right now: {notCounted}.</p> : null}
      {problem ? <p className="gt-cr-problem" role="status">{PROBLEMS[problem]}</p> : null}
    </header>
  );
}

function KindButton({ id, name, data, today, picked, onPick }: {
  id: Kind;
  name: string;
  data: CareerData;
  today: string;
  picked: boolean;
  onPick: (kind: Kind) => void;
}) {
  const { accuracy, shots } = kindNumbers(data, id);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={picked}
      tabIndex={picked ? 0 : -1}
      data-option={id}
      className={`gt-cr-kind${picked ? " is-picked" : ""}`}
      onClick={() => onPick(id)}
    >
      <span className="gt-display gt-cr-kind-value">{accuracy === null ? "None" : percent(accuracy)}</span>
      <span className="gt-cr-kind-name">{name}</span>
      <span className="gt-cr-kind-note">
        {shots === 0
          ? "No shots yet"
          : accuracy === null
          ? `${shots} of the first ${ENOUGH_FOR_KIND} shots`
          : <>of {count(shots)} shots{describeTrend(weekTrend(data, id, today))}</>}
      </span>
    </button>
  );
}

function describeTrend({ trend, points }: ReturnType<typeof weekTrend>): ReactNode {
  switch (trend) {
    case "up":
    case "down":
      return (
        <>
          . <b>{trend === "up" ? "Up" : "Down"} {points} {points === 1 ? "point" : "points"}</b> on last week
        </>
      );
    case "same":
      return <>. <b>About the same</b> as last week</>;
    case "few":
      return ". Too few to compare weeks";
    default:
      return null;
  }
}

function Fact({ name, value, note = "" }: { name: string; value: string; note?: string }) {
  return (
    <div>
      <dt>{name}</dt>
      <dd className="gt-display">{value}{note ? <small> {note}</small> : null}</dd>
    </div>
  );
}

type Column = {
  id: keyof GunRow & string;
  name: string;
  show: (row: GunRow) => string;
  /** Few shots: the number is there, but dim. */
  canBeFew?: boolean;
  of: readonly Kind[];
};

const ON_FOOT: readonly Kind[] = ["standing", "moving"];
const EVERYWHERE: readonly Kind[] = [...ON_FOOT, "air"];
const COLUMNS: readonly Column[] = [
  { id: "shots", name: "Shots", show: ({ shots }) => count(shots), of: EVERYWHERE },
  { id: "accuracy", name: "Accuracy", show: ({ accuracy }) => orNone(accuracy, percent), canBeFew: true, of: EVERYWHERE },
  { id: "heads", name: "Head hits", show: ({ heads }) => orNone(heads, percent), canBeFew: true, of: ON_FOOT },
  { id: "hitsToKill", name: "Hits to kill", show: (row) => orNone(row.hitsToKill, tenths), canBeFew: true, of: EVERYWHERE },
  { id: "bestPossible", name: "Best possible", show: (row) => orNone(row.bestPossible, tenths), of: EVERYWHERE },
  { id: "kills", name: "Kills", show: ({ kills }) => count(kills), of: ["air"] },
];

function GunTable({ data, kind, kindName }: { data: CareerData; kind: Kind; kindName: string }) {
  const [sort, setSort] = useState<{ by: Column["id"]; up: boolean }>({ by: "shots", up: false });
  const columns = COLUMNS.filter(({ of }) => of.includes(kind));
  const rows = useMemo(() => {
    const value = (row: GunRow) => {
      const field = row[sort.by];
      return typeof field === "number" ? field : null;
    };
    return gunRows(data, kind).sort((a, b) => {
      if (sort.by === "gun") return getWeapon(a.gun).name.localeCompare(getWeapon(b.gun).name) * (sort.up ? 1 : -1);
      const [one, two] = [value(a), value(b)];
      // Those without a number stay at the end either way.
      if (one === null || two === null) return Number(one === null) - Number(two === null);
      return (one - two) * (sort.up ? 1 : -1);
    });
  }, [data, kind, sort]);

  const head = (id: Column["id"], name: string) => (
    <th key={id} scope="col" aria-sort={sort.by === id ? sort.up ? "ascending" : "descending" : undefined}>
      <button
        type="button"
        className={sort.by === id ? "is-sorted" : undefined}
        onClick={() => setSort(sort.by === id ? { by: id, up: !sort.up } : { by: id, up: id === "gun" })}
      >
        {name}
      </button>
    </th>
  );

  return (
    <Panel
      title="Your guns"
      line={rows.length > 0 ? `${kindName}. ${isPhone ? "Tap" : "Click"} a column to sort by it.` : kindName}
      className="gt-cr-gunboard"
    >
      {rows.length === 0
        ? <p className="gt-cr-none">A gun gets its line here with its first shot.</p>
        : (
          <table className="gt-cr-guns">
            <thead>
              <tr>
                {head("gun", "Gun")}
                {columns.map(({ id, name }) => head(id, name))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.gun}>
                  <th scope="row">
                    <img src={`/assets/weapons/marks/${row.gun}.png`} alt="" draggable={false} />
                    {getWeapon(row.gun).name}
                  </th>
                  {columns.map(({ id, show, canBeFew }) => (
                    <td key={id} className={canBeFew && row.few ? "is-few" : undefined}>{show(row)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        )}
    </Panel>
  );
}

function BestScores({ device, data, today, onShowChallenges }: {
  device: Device;
  data: CareerData;
  today: string;
  onShowChallenges: () => void;
}) {
  return (
    <Panel className="gt-cr-best">
      <header>
        <h2 className="gt-display">Best scores</h2>
        <PlainButton onClick={onShowChallenges}>Go to challenges</PlainButton>
      </header>
      <div className="gt-cr-runs">
        {CHALLENGES.map(({ id, name }) => {
          const record = getRecord(data, id, device);
          const best = bestOf(record);
          const runs = countRuns(record);
          const day = best ? dayOf(new Date(best.run.at)) : today;
          return (
            <div key={id}>
              <b className="gt-display">{best ? count(best.run.score) : "None"}</b>
              <span className="gt-cr-run-name">{name}</span>
              <span className="gt-cr-run-note">
                {best
                  ? `${getWeapon(best.gun).name}${assistNote(best.run.help)}, ${day === today ? "today" : shortDay(day)}. ${count(runs)} ${runs === 1 ? "run" : "runs"}`
                  : wasReset(data, id, device)
                  ? "Reset, because the guns have changed"
                  : "No run yet"}
              </span>
              {best && record ? <ScoreBars scores={record.last.map(({ score }) => score)} best={best.run.score} /> : null}
            </div>
          );
        })}
      </div>
    </Panel>
  );
}
