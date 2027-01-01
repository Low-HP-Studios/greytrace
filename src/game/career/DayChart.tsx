import { type KeyboardEvent, useState } from "react";
import { type Chart, CHART_DAYS, count, percent, shortDay } from "./career-numbers";
import { shiftDay } from "./career-data";

/**
 * Accuracy by day over the last 14 days, a bar for each day he played, from 0 up. The newest is white, a day with few
 * shots is hollow. Without a chart only the line of the days stands there.
 */
export function DayChart({ chart, today, label }: { chart: Chart | null; today: string; label: string }) {
  const bars = chart?.bars ?? [];
  const [shown, setShown] = useState<number | null>(null);
  const told = shown === null ? null : bars[Math.min(shown, bars.length - 1)];
  const [first] = bars;
  const last = bars[bars.length - 1];

  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    setShown(Math.max(0, Math.min(bars.length - 1, (shown ?? bars.length - 1) + by)));
  };
  const words = { role: "group", "aria-label": `${label}, accuracy by day. Arrow keys go through the days.`, tabIndex: 0 };

  return (
    <div
      className="gt-cr-chart"
      {...(chart ? words : {})}
      onKeyDown={chart ? onKeyDown : undefined}
      onFocus={() => setShown(bars.length - 1)}
      onBlur={() => setShown(null)}
      onPointerLeave={() => setShown(null)}
    >
      <div className="gt-cr-days" aria-hidden="true">
        {Array.from({ length: CHART_DAYS }, (_, place) => {
          const at = bars.findIndex((bar) => bar.place === place);
          const bar = bars[at];
          if (!chart || !bar) return <div key={place} />;
          // The first and the last say how far he has come, and the one he points at.
          const says = told ? bar === told : bar === first || bar === last;
          return (
            <div key={place} onPointerEnter={() => setShown(at)}>
              <span>{says ? percent(bar.share) : ""}</span>
              <i
                className={`${bar.few ? "is-few" : ""}${bar === last ? " is-last" : ""}${bar === told ? " is-told" : ""}`}
                style={{ height: `${(100 * bar.share) / chart.high}%` }}
              />
            </div>
          );
        })}
      </div>
      <p className="gt-cr-dates" aria-live="polite">
        {told
          ? <span className="is-told">{told.day === today ? "Today" : shortDay(told.day)}: {percent(told.share)} of {count(told.shots)} shots</span>
          : <><span>{shortDay(shiftDay(today, 1 - CHART_DAYS))}</span><span>Today</span></>}
      </p>
      {chart
        ? (
          <table className="gt-visually-hidden">
            <caption>{label}, accuracy by day</caption>
            <tbody>
              {bars.map(({ day, share, shots }) => (
                <tr key={day}>
                  <th scope="row">{shortDay(day)}</th>
                  <td>{percent(share)}</td>
                  <td>{count(shots)} shots</td>
                </tr>
              ))}
            </tbody>
          </table>
        )
        : null}
    </div>
  );
}
