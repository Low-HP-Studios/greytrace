import { type KeyboardEvent, useState } from "react";
import { type Chart, CHART_DAYS, count, percent, shortDay } from "./career-numbers";
import { shiftDay } from "./career-data";

/**
 * Accuracy by day over the last 14 days. Places are shares of the picture, so
 * it fits any width without stretching dots or writing. Days with few shots
 * are hollow and left out of the line, which would jump about for nothing.
 */

const left = (place: number) => `${(100 * place) / (CHART_DAYS - 1)}%`;

export function DayChart({ chart, today, label }: { chart: Chart; today: string; label: string }) {
  const { dots, low, high } = chart;
  const [shown, setShown] = useState<number | null>(null);
  const top = (share: number) => `${(100 * (high - share * 100)) / (high - low)}%`;
  const line = dots.filter(({ few }) => !few);
  const last = dots[dots.length - 1];
  const told = shown === null ? null : dots[Math.min(shown, dots.length - 1)];

  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    setShown(Math.max(0, Math.min(dots.length - 1, (shown ?? dots.length - 1) + by)));
  };

  return (
    <div
      className="gt-cr-chart"
      tabIndex={0}
      role="group"
      aria-label={`${label}, accuracy by day. Arrow keys go through the days.`}
      onKeyDown={onKeyDown}
      onFocus={() => setShown(dots.length - 1)}
      onBlur={() => setShown(null)}
      onPointerLeave={() => setShown(null)}
    >
      <svg aria-hidden="true">
        {Array.from({ length: (high - low) / 20 + 1 }, (_, i) => low + i * 20).map((value) => (
          <g key={value}>
            <line className="gt-cr-chart-rule" x1="0%" x2="100%" y1={top(value / 100)} y2={top(value / 100)} />
            <text x="0%" dx="-10" y={top(value / 100)} dy="4" textAnchor="end">{value}%</text>
          </g>
        ))}
        {line.slice(1).map((dot, i) => (
          <line
            key={dot.day}
            className="gt-cr-chart-line"
            x1={left(line[i].place)}
            y1={top(line[i].share)}
            x2={left(dot.place)}
            y2={top(dot.share)}
          />
        ))}
        {dots.map((dot) => (
          <circle
            key={dot.day}
            className={`${dot.few ? "is-few" : ""}${dot === told ? " is-told" : ""}`}
            cx={left(dot.place)}
            cy={top(dot.share)}
            r={dot === told ? 6 : dot.few ? 4 : 4.5}
          />
        ))}
        <text className="gt-cr-chart-last" x={left(last.place)} dx="11" y={top(last.share)} dy="5">
          {percent(last.share)}
        </text>
        {[0, 6, CHART_DAYS - 1].map((place) => (
          <text key={place} x={left(place)} y="100%" dy="20" textAnchor="middle">
            {place === CHART_DAYS - 1 ? "Today" : shortDay(shiftDay(today, place - CHART_DAYS + 1))}
          </text>
        ))}
        {dots.map((dot, i) => (
          <rect
            key={dot.day}
            className="gt-cr-chart-touch"
            x={left(dot.place - 0.5)}
            y="-5%"
            width={left(1)}
            height="110%"
            onPointerEnter={() => setShown(i)}
          />
        ))}
      </svg>
      <p className="gt-cr-chart-told" aria-live="polite">
        {told
          ? `${told.day === today ? "Today" : shortDay(told.day)}: ${percent(told.share)} of ${count(told.shots)} shots`
          : ""}
      </p>
      <table className="gt-visually-hidden">
        <caption>{label}, accuracy by day</caption>
        <tbody>
          {dots.map(({ day, share, shots }) => (
            <tr key={day}>
              <th scope="row">{shortDay(day)}</th>
              <td>{percent(share)}</td>
              <td>{count(shots)} shots</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
