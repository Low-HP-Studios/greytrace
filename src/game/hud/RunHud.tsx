import { useEffect, useRef } from "react";
import { getRecord } from "../career/career-data";
import { count, percent } from "../career/career-numbers";
import { careerOf } from "../career/career-store";
import { isTriggerClosed } from "../challenges/run-store";
import { useFocusLayer } from "../input/focus/use-focus-layer";
import { type Device, hands, useDevice } from "../input/hands";
import { openGunRack, pauseSession } from "../session";
import { pressHelp } from "../scene/playground/play-actions";
import { secondsPerKill } from "../challenges/advice";
import { getChallenge, RUN_MS, RUN_SECONDS } from "../challenges/challenges";
import { COUNT_BEAT_MS, COUNT_BEATS } from "../challenges/count";
import { runKeys, type RunResult, type RunState, runTally, useRun } from "../challenges/run-store";
import { ScoreBars } from "../challenges/ScoreBars";
import { gameNow } from "../game-clock";
import type { ControlBindings } from "../types";
import { getWeapon } from "../weapons/catalog";
import { KeyPrint } from "./KeyPrint";
import { PadHints } from "./PadPrint";
import "./run-hud.css";

/**
 * A challenge on the screen: the count, the bar with kills, time and accuracy,
 * and the card at the end. The score is not in the bar: it would jump down with
 * every miss and pull the eye off the target.
 */

const LAST_SECONDS_MS = 10_000;
const NOTHING_YET = "--";

/** Runs `tick` before every picture of the browser. Writes into elements only, no React state. */
function useEveryFrame(tick: () => void) {
  const tickRef = useRef(tick);
  useEffect(() => {
    tickRef.current = tick;
  });
  useEffect(() => {
    let frame = 0;
    const step = () => {
      tickRef.current();
      frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  }, []);
}

/** Changes the text only when it is another one: the browser lays out again otherwise. */
function write(element: HTMLElement | null, text: string) {
  if (element && element.textContent !== text) element.textContent = text;
}

export function RunHud({ keybinds, hidden, onMenu }: {
  keybinds: ControlBindings;
  hidden: boolean;
  /** To the main menu. With the mouse the way there is the pause menu. */
  onMenu: () => void;
}) {
  const run = useRun();
  if (hidden || run.phase === "idle" || run.covered) return null;
  return (
    <div className="run-hud">
      {run.phase === "countdown" ? <RunCount key={run.count} run={run} /> : null}
      {run.phase === "running" || run.phase === "settling" ? <RunBar key={run.count} startedAt={run.startedAt ?? 0} /> : null}
      {run.phase === "result" && run.result ? <ResultCard run={run} result={run.result} keybinds={keybinds} onMenu={onMenu} /> : null}
      {run.phase === "stopped" ? <StoppedCard run={run} keybinds={keybinds} onMenu={onMenu} /> : null}
    </div>
  );
}

function RunCount({ run: { challenge: id, gun, countAt } }: { run: RunState }) {
  const numberRef = useRef<HTMLElement>(null);
  useEveryFrame(() => {
    const beat = countAt === null ? 0 : Math.floor((gameNow() - countAt) / COUNT_BEAT_MS);
    write(numberRef.current, String(Math.max(1, COUNT_BEATS - Math.max(0, beat))));
  });
  if (!id || !gun) return null;
  const { name, task } = getChallenge(id);
  const best = getRecord(careerOf(hands.device).get().data, id, hands.device)?.guns[gun]?.best.score;
  return (
    <div className="run-count" role="status">
      <h2 className="gt-display">{name}</h2>
      <b ref={numberRef}>{COUNT_BEATS}</b>
      <p>{task}{best ? ` Beat ${count(best)}.` : ""}</p>
    </div>
  );
}

function RunBar({ startedAt }: { startedAt: number }) {
  const barRef = useRef<HTMLDivElement>(null);
  const killsRef = useRef<HTMLElement>(null);
  const timeRef = useRef<HTMLDivElement>(null);
  const accuracyRef = useRef<HTMLElement>(null);
  const leftRef = useRef<HTMLElement>(null);
  useEveryFrame(() => {
    const left = Math.max(0, Math.min(RUN_MS, startedAt + RUN_MS - gameNow()));
    const { kills, hits, shots } = runTally;
    write(timeRef.current, `0:${String(Math.ceil(left / 1000)).padStart(2, "0")}`);
    write(killsRef.current, String(kills));
    write(accuracyRef.current, shots > 0 ? percent(hits / shots) : NOTHING_YET);
    if (leftRef.current) leftRef.current.style.transform = `scaleX(${left / RUN_MS})`;
    barRef.current?.classList.toggle("is-ending", left <= LAST_SECONDS_MS);
  });
  return (
    <div ref={barRef} className="run-bar">
      <div className="run-side"><b ref={killsRef} /><span>Kills</span></div>
      <div ref={timeRef} className="run-time" />
      <div className="run-side"><b ref={accuracyRef} /><span>Accuracy</span></div>
      <div className="run-left"><i ref={leftRef} /></div>
    </div>
  );
}

const DEVICE_WORDS: Record<Exclude<Device, "mouse">, string> = { pad: "Controller", touch: "Touch" };

/** What the score was made with: a controller's runs have a board of their own, and the help belongs to them. */
function describeHands({ device, help }: RunResult): string | null {
  if (device === "mouse") return null;
  const strength = help && help !== "off" ? `aim assist ${help[0].toUpperCase()}${help.slice(1)}` : "no aim assist";
  return `${DEVICE_WORDS[device]}, ${strength}`;
}

type CardProps = { run: RunState; keybinds: ControlBindings; onMenu: () => void };

function ResultCard({ run: { challenge: id, gun }, result, keybinds, onMenu }: CardProps & { result: RunResult }) {
  if (!id || !gun) return null;
  const { score, kills, shots, hits, heads, bestBefore, last, advice, notSaved } = result;
  const best = Math.max(score, bestBefore ?? 0);
  const by = describeHands(result);
  return (
    <div className="run-result" role="status">
      <header>
        <span>{getChallenge(id).name}, {getWeapon(gun).name}</span>
        <span>{by ? `${by}, ` : ""}{RUN_SECONDS} seconds</span>
      </header>
      <div className="run-result-score">
        <b>{count(score)}</b>
        <Verdict result={result} />
      </div>
      <div className="run-facts">
        <Fact name="Kills" value={count(kills)} />
        <Fact name="Accuracy" value={shots > 0 ? percent(hits / shots) : NOTHING_YET} />
        {getChallenge(id).target === "drone"
          ? <Fact name="Shots" value={count(shots)} />
          : <Fact name="Head hits" value={hits > 0 && gun !== "breach" ? percent(heads / hits) : NOTHING_YET} />}
        <Fact name="Time per kill" value={kills > 0 ? `${secondsPerKill(kills)} s` : NOTHING_YET} />
      </div>
      <div className="run-next">
        <div>
          <h3 className="gt-display">Work on</h3>
          <p>{advice}</p>
        </div>
        {notSaved ? null : (
          <div>
            <ScoreBars scores={last} best={best} now />
            <small>{last.length === 1 ? "Your first run" : `Your last ${last.length} runs`}</small>
          </div>
        )}
      </div>
      <CardWays keybinds={keybinds} onMenu={onMenu} />
    </div>
  );
}

function Verdict({ result: { score, bestBefore, usualBefore, notSaved } }: { result: RunResult }) {
  if (notSaved) return <p>{notSaved}</p>;
  if (bestBefore === null) return <p>Your first score with this gun.</p>;
  if (score > bestBefore) {
    return (
      <p>
        <strong>New best</strong>
        {count(score - bestBefore)} more than before
      </p>
    );
  }
  return (
    <p>
      Your best is {count(bestBefore)}.
      {usualBefore === null ? null : <><br />Your usual is {count(usualBefore)}.</>}
    </p>
  );
}

function Fact({ name, value }: { name: string; value: string }) {
  return <div><span>{name}</span><b>{value}</b></div>;
}

function StoppedCard({ run: { challenge: id, gun }, keybinds, onMenu }: CardProps) {
  if (!id || !gun) return null;
  return (
    <div className="run-result" role="status">
      <header>
        <span>{getChallenge(id).name}, {getWeapon(gun).name}</span>
        <span>Not saved</span>
      </header>
      <div className="run-stopped">
        <h2 className="gt-display">Run stopped</h2>
        <p>You left the line. Stay within a few steps of where you start.</p>
      </div>
      <CardWays keybinds={keybinds} onMenu={onMenu} />
    </div>
  );
}

/** Where one goes from the card: keys with the mouse, whose hand is on the gun, buttons for everybody else. */
function CardWays({ keybinds, onMenu }: { keybinds: ControlBindings; onMenu: () => void }) {
  return useDevice() === "mouse" ? <RunKeys keybinds={keybinds} /> : <CardButtons onMenu={onMenu} />;
}

/** The first press after the last shot was meant for the gun. */
const whenOpen = (go: () => void) => () => {
  if (!isTriggerClosed(gameNow())) go();
};

function CardButtons({ onMenu }: { onMenu: () => void }) {
  const rowRef = useRef<HTMLDivElement>(null);
  const practice = whenOpen(pressHelp);
  const otherGun = whenOpen(openGunRack);
  useFocusLayer({
    id: "card",
    level: 1,
    root: () => rowRef.current,
    start: "button",
    buttons: { east: practice, view: otherGun, menu: pauseSession },
  }, true);
  return (
    <>
      <div ref={rowRef} className="run-buttons">
        <button type="button" onClick={whenOpen(() => runKeys.current.again())}>Again</button>
        <button type="button" onClick={otherGun}>Other gun</button>
        <button type="button" onClick={practice}>Free practice</button>
        <button type="button" onClick={whenOpen(onMenu)}>Main menu</button>
      </div>
      <PadHints
        hints={[
          { pictures: ["dpad"], text: "Choose" },
          { pictures: ["south"], text: "Select" },
          { pictures: ["east"], text: "Free practice" },
        ]}
      />
    </>
  );
}

function RunKeys({ keybinds: { reset, reload } }: { keybinds: ControlBindings }) {
  // On the reload key it would only reload (PlayerController.ts), and B and H do the other things of this row.
  const again = ["", reload, "KeyB", "KeyH"].includes(reset) ? null : reset;
  return (
    <div className="run-keys">
      {again ? <Key code={again} text="Again" /> : <span>Restart: Esc menu</span>}
      <Key code="KeyB" text="Other gun" />
      <Key code="KeyH" text="Free practice" />
      <Key code="Escape" print="Esc" text="Menu" />
    </div>
  );
}

function Key({ code, print, text }: { code: string; print?: string; text: string }) {
  return <span><kbd><KeyPrint code={code} print={print} /></kbd>{text}</span>;
}
