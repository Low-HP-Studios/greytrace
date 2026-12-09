import { useEffect, useState } from "react";
import "./maintenance.css";

const MESSAGES = [
  "Teaching the bots to stand still more convincingly.",
  "Recalibrating recoil. The guns have been kicking a little too hard.",
  "Our targets unionised. Negotiations are going well.",
  "Polishing every bullet by hand. There are a lot of bullets.",
  "Explaining to the sniper why it can't be a shotgun.",
  "Counting all thirteen guns. We keep getting fourteen.",
  "Moving the sky slightly to the left.",
];

function remainingParts(untilMs: number, nowMs: number) {
  const total = Math.max(0, untilMs - nowMs);
  const seconds = Math.floor(total / 1000);
  return {
    done: total <= 0,
    days: Math.floor(seconds / 86_400),
    hours: Math.floor((seconds % 86_400) / 3_600),
    minutes: Math.floor((seconds % 3_600) / 60),
    seconds: seconds % 60,
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

export function MaintenanceScreen({ until }: { until: Date }) {
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [messageIndex, setMessageIndex] = useState(0);

  useEffect(() => {
    const tick = window.setInterval(() => setNowMs(Date.now()), 1000);
    const rotate = window.setInterval(
      () => setMessageIndex((index) => (index + 1) % MESSAGES.length),
      4500,
    );
    return () => {
      window.clearInterval(tick);
      window.clearInterval(rotate);
    };
  }, []);

  const left = remainingParts(until.getTime(), nowMs);
  const units = [
    { label: "Days", value: left.days },
    { label: "Hours", value: left.hours },
    { label: "Minutes", value: left.minutes },
    { label: "Seconds", value: left.seconds },
  ];

  return (
    <main className="maintenance">
      <header className="maintenance__topbar">
        <h1 className="maintenance__logo">GrayTrace</h1>
        <span className="maintenance__chip">β</span>
      </header>
      <div className="maintenance__center">
        <div className="maintenance__card">
          <p className="maintenance__brand">Upgrade in progress</p>
          <h2 className="maintenance__title">Upgrading. Please hold your fire.</h2>
          <p className="maintenance__lead">
            We're rebuilding the guns, the recoil and the range, and testing all of
            it. The game is closed until we're done.
          </p>

          {left.done ? (
            <p className="maintenance__late">
              The timer ran out and we're still at it. The timer was optimistic.
              Check back soon.
            </p>
          ) : (
            <div className="maintenance__timer" role="timer" aria-label="Time until reopening">
              {units.map((unit) => (
                <div key={unit.label} className="maintenance__unit">
                  <span className="maintenance__value">{pad(unit.value)}</span>
                  <span className="maintenance__label">{unit.label}</span>
                </div>
              ))}
            </div>
          )}

          <p className="maintenance__status" aria-live="polite">
            <span className="maintenance__dot" aria-hidden="true" />
            {MESSAGES[messageIndex]}
          </p>
        </div>
      </div>
    </main>
  );
}
