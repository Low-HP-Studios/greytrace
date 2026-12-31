import { isPhone } from "../phone/phone-profile";
import { type ChangeEvent, type ReactNode, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { CHALLENGES } from "../challenges/challenges";
import { ScoreBars } from "../challenges/ScoreBars";
import { ASSIST_NAMES, assistNote, DEVICE_NAMES } from "../input/device-words";
import type { Device } from "../input/hands";
import { stepOnArrow } from "../menu/step-on-arrow";
import { getWeapon } from "../weapons/catalog";
import { bestOf, type CareerData, countRuns, dayOf, getRecord, type Kind, wasReset } from "./career-data";
import {
  askToReplace,
  count,
  dayChart,
  daysPlayed,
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
import { careerOf, type CareerProblem, useCareer } from "./career-store";
import { whyNotCounted } from "./counting";
import { DayChart } from "./DayChart";
import { DeviceSwitch } from "./DeviceSwitch";
import { useAssistOf, useShownDevice } from "./shown-device";
import "../menu/career.css";

/** What the player's own shots add up to. No points, no levels: only what he can check himself. */

const KIND_NAMES: readonly { id: Kind; name: string }[] = [
  { id: "standing", name: "Standing targets" },
  { id: "moving", name: "Moving bots" },
  { id: "air", name: "Drones" },
];

const PROBLEMS: Record<CareerProblem, string> = {
  broken: "Your saved numbers could not be read. They are kept aside, and counting starts over.",
  newer: "These numbers are from a newer version of the game. Nothing is saved over them.",
  full: "Your browser has no room to save this. Use Save to file.",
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

  return (
    <section className="gt-cr" aria-labelledby="gt-career-title">
      <CareerHead device={device} devices={devices} onDevice={setDevice} data={data} today={today} problem={problem} />

      <div className="gt-cr-col">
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

        <section className="gt-cr-box">
          <h2 className="gt-display gt-cr-title">
            Accuracy by day
            {chart?.dots.some(({ few }) => few)
              ? <small>Hollow dot: fewer than {ENOUGH_FOR_KIND} shots that day</small>
              : null}
          </h2>
          <div className="gt-cr-days">
            {chart
              ? <DayChart key={kind} chart={chart} today={today} label={kindName} />
              : (
                <p className="gt-cr-text">
                  {data.since === today
                    ? `Your line starts on your second day.${whyNotCounted() ? "" : " Play whatever you like: every shot at a target counts by itself."}`
                    : "There is a line here once two of the last 14 days have at least 10 shots at these targets."}
                </p>
              )}
            <dl className="gt-cr-facts">
              {kind === "air" ? null : (
                <>
                  <Fact name="Head hits" value={orNone(numbers.heads, percent)} note={numbers.heads === null ? "" : "of hits"} />
                  <Fact
                    name="Hits to kill"
                    value={orNone(numbers.hitsToKill, tenths)}
                    note={numbers.bestPossible === null ? "" : `best possible ${tenths(numbers.bestPossible)}`}
                  />
                </>
              )}
              <Fact name="Kills" value={count(numbers.kills)} />
            </dl>
          </div>
        </section>

        <GunTable key={kind} data={data} kind={kind} kindName={kindName} />
      </div>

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
  const career = careerOf(device);
  const assist = useAssistOf(device);
  /** With others beside it, it has to be told whose. */
  const whose = devices.length > 1 ? `${DEVICE_NAMES[device].toLowerCase()} ` : "";
  const fileRef = useRef<HTMLInputElement>(null);
  const [asked, setAsked] = useState<"startOver" | CareerData | null>(null);

  const saveToFile = () => {
    const url = URL.createObjectURL(new Blob([career.exportText()], { type: "application/json" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = career.exportName();
    link.click();
    URL.revokeObjectURL(url);
  };

  const readFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    if (!file) return;
    const read = career.readFile(await file.text().catch(() => ""));
    // The same file can be picked again.
    input.value = "";
    if (read) setAsked(read);
    else toast.error("This file holds no career numbers of this game.", { description: "Nothing was changed." });
  };

  const answer = (yes: boolean) => {
    if (yes && asked === "startOver") {
      career.startOver();
    } else if (yes && asked) {
      if (career.replaceWith(asked as CareerData)) toast.success("Career loaded from the file.");
    }
    setAsked(null);
  };

  const days = daysPlayed(data);
  // It changes only during play, so not while this page is open.
  const notCounted = whyNotCounted();
  return (
    <header className="gt-cr-head">
      <h1 id="gt-career-title" className="gt-display">Career</h1>
      <div className="gt-cr-since">
        <DeviceSwitch
          device={device}
          devices={devices}
          onPick={(next) => {
            setAsked(null);
            onDevice(next);
          }}
        />
        {data.seconds === 0
          ? notCounted ? null : <p>Every shot at a target counts from now on.</p>
          : data.since === today
          ? <p><strong>{playTime(data.seconds)}</strong> on the range, since today.</p>
          : (
            <p>
              <strong>{playTime(data.seconds)}</strong> on the range,{" "}
              <strong>{count(days)} {days === 1 ? "day" : "days"}</strong> since {longDay(data.since, today)}.
            </p>
          )}
        {assist ? <p>{assist === "off" ? "Without aim assist." : `With aim assist ${ASSIST_NAMES[assist]}.`}</p> : null}
        {notCounted ? <p className="gt-cr-problem">Nothing counts right now: {notCounted}.</p> : null}
        {problem ? <p className="gt-cr-problem" role="status">{PROBLEMS[problem]}</p> : null}
      </div>
      {asked
        ? (
          <div className="gt-cr-data gt-cr-question" role="alertdialog" aria-label="Are you sure?">
            <p>
              {asked === "startOver"
                ? `Delete all ${whose}numbers and best scores? This cannot be undone.`
                : askToReplace(asked, whose)}
            </p>
            <button type="button" className="gt-btn gt-btn--quiet" onClick={() => answer(true)}>
              {asked === "startOver" ? "Delete" : "Replace"}
            </button>
            <button type="button" className="gt-btn" autoFocus onClick={() => answer(false)}>Keep them</button>
          </div>
        )
        : (
          <div className="gt-cr-data">
            <button type="button" className="gt-btn gt-btn--quiet" onClick={saveToFile}>Save to file</button>
            <button type="button" className="gt-btn gt-btn--quiet" data-needs-mouse onClick={() => fileRef.current?.click()}>
              Load file
            </button>
            <button type="button" className="gt-btn gt-btn--quiet" onClick={() => setAsked("startOver")}>
              Start over
            </button>
            <input ref={fileRef} type="file" accept=".json,application/json" hidden onChange={(event) => void readFile(event)} />
          </div>
        )}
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
      <span className="gt-cr-kind-name">{name}</span>
      <span className="gt-display gt-cr-kind-value">
        {accuracy === null ? NONE : <>{Math.round(accuracy * 100)}<small>%</small></>}
      </span>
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
  { id: "hitsToKill", name: "Hits to kill", show: (row) => orNone(row.hitsToKill, tenths), canBeFew: true, of: ON_FOOT },
  { id: "bestPossible", name: "Best possible", show: (row) => orNone(row.bestPossible, tenths), of: ON_FOOT },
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
    <section className="gt-cr-box">
      <h2 className="gt-display gt-cr-title">
        Guns
        <small>{rows.length > 0 ? `${kindName}, ${isPhone ? "tap" : "click"} a column to sort` : kindName}</small>
      </h2>
      {rows.length === 0
        ? <p className="gt-cr-text">No shots at these targets yet.</p>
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
    </section>
  );
}

function BestScores({ device, data, today, onShowChallenges }: {
  device: Device;
  data: CareerData;
  today: string;
  onShowChallenges: () => void;
}) {
  const records = CHALLENGES.map((challenge) => ({ challenge, record: getRecord(data, challenge.id, device) }));
  return (
    <aside className="gt-cr-box">
      <h2 className="gt-display gt-cr-title">
        Best scores
        {records.some(({ record }) => record) ? <small>last 10 runs</small> : null}
      </h2>
      <div className="gt-cr-runs">
        {records.map(({ challenge: { id, name }, record }) => {
          const best = bestOf(record);
          const runs = countRuns(record);
          const day = best ? dayOf(new Date(best.run.at)) : today;
          return (
            <div key={id} className="gt-cr-run">
              <span className="gt-display gt-cr-run-name">{name}</span>
              <span className="gt-display gt-cr-run-score">{best ? count(best.run.score) : NONE}</span>
              <span className="gt-cr-run-note">
                {best
                  ? `${getWeapon(best.gun).name}${assistNote(best.run.help)}, ${day === today ? "today" : shortDay(day)}. ${count(runs)} ${runs === 1 ? "run" : "runs"}`
                  : wasReset(data, id, device)
                  ? "Reset, because the guns have changed"
                  : "No runs yet"}
              </span>
              {best && record
                ? <ScoreBars scores={record.last.map(({ score }) => score)} best={best.run.score} />
                : null}
            </div>
          );
        })}
      </div>
      <button type="button" className="gt-btn gt-cr-go" onClick={onShowChallenges}>Go to challenges</button>
    </aside>
  );
}
