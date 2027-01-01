import { useEffect, useRef } from "react";
import { getMovementMap } from "../../../sim/maps/moves";
import { type Medal, medalFor, type MovementMap, nextMedal } from "../../../sim/maps/moves/movement-map";
import { gameNow } from "../../game-clock";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { useDevice } from "../../input/hands";
import { getCleanRun } from "../../moves/ghost-choice";
import { LEG_TIPS, type TipAction, tipParts, wantsTip } from "../../moves/leg-tips";
import { MedalIcon } from "../../moves/MedalIcon";
import { bestTime, getMapRecord } from "../../moves/moves-data";
import { useMoves } from "../../moves/moves-store";
import { clockTime, difference, MEDAL_NAMES, medalTime, missing, runTime } from "../../moves/moves-words";
import { worstLeg } from "../../moves/work-on";
import { DEVICE_NAMES } from "../../input/device-words";
import { type GateNote, type MovesHud, movesCard, movesPlay, type MovesResult, restartMoves, useMovesHud } from "../../scene/moves/moves-play";
import { pauseSession } from "../../session";
import type { ActionKeys } from "../../settings/bindings";
import type { ControlBindings } from "../../types";
import { useEveryFrame, write } from "../every-frame";
import { KeyPrint } from "../KeyPrint";
import { ActionPrint, PadHints } from "../PadPrint";
import "./moves-hud.css";

/**
 * A run on a movement map on the screen: the bar with the checkpoints, the clock,
 * his best time and the medal that is still to be had, what the last checkpoint
 * said, the move of the leg for whoever needs it, and the card at the end.
 */

/** The difference at a checkpoint stands this long. */
const NOTE_MS = 2200;
/** The first press after the finish was meant for the run. */
const CARD_DEAF_MS = 400;

type Ways = { keys: ActionKeys; shownKeys: ControlBindings; onMenu: () => void; onNext: () => void; nextName: string };

export function MovesHudView({ hidden, ...ways }: Ways & { hidden: boolean }) {
  const hud = useMovesHud();
  if (hidden || hud.map === null) return null;
  const map = getMovementMap(hud.map);
  return (
    <div className="mv-hud">
      {hud.card && hud.result ? <Card map={map} result={hud.result} {...ways} /> : <Running map={map} hud={hud} shownKeys={ways.shownKeys} />}
    </div>
  );
}

function Running({ map, hud, shownKeys }: { map: MovementMap; hud: MovesHud; shownKeys: ControlBindings }) {
  const record = getMapRecord(useMoves(useDevice()).data, map);
  const { gate, phase, note, fallsHere } = hud;
  const clockRef = useRef<HTMLDivElement>(null);
  useEveryFrame(() => write(clockRef.current, clockTime(movesPlay.timeS)));
  const tip = phase === "finished" ? undefined : LEG_TIPS[map.id][gate];
  return (
    <>
      <div className="mv-bar">
        <div className="mv-legs" role="img" aria-label={`Checkpoint ${gate} of ${map.gates.length - 1}`}>
          {map.gates.slice(1).map(({ name }, leg) => (
            <i key={name} className={leg < gate ? "is-done" : leg === gate ? "is-on" : undefined} />
          ))}
        </div>
        <div ref={clockRef} className="mv-clock" />
        <div className="mv-goals">
          <div><span>Best</span><b>{record ? runTime(bestTime(record)!) : "--"}</b></div>
          <NextMedal map={map} />
        </div>
      </div>
      {note && phase !== "ready" ? <Note key={note.atMs} map={map} note={note} /> : null}
      {phase === "ready" ? <p className="mv-note">The clock starts when you leave the start</p> : null}
      {tip && wantsTip(map.level === "easy", record !== null, fallsHere) ? <Tip key={gate} {...tip} shownKeys={shownKeys} /> : null}
      <KeyHints shownKeys={shownKeys} />
    </>
  );
}

/** The best medal this run can still get. */
function NextMedal({ map }: { map: MovementMap }) {
  const ref = useRef<HTMLDivElement>(null);
  const shown = useRef<Medal | null | undefined>(undefined);
  useEveryFrame(() => {
    const medal = medalFor(map, movesPlay.timeS);
    if (medal === shown.current || !ref.current) return;
    shown.current = medal;
    ref.current.dataset.medal = medal ?? "none";
  });
  return (
    <div ref={ref} className="mv-next">
      {(["gold", "silver", "bronze"] as const).map((medal) => (
        <div key={medal} data-for={medal}><span><MedalIcon medal={medal} /> {MEDAL_NAMES[medal]}</span><b>{medalTime(map.medalsS[medal])}</b></div>
      ))}
      <div data-for="none"><span>Medal</span><b>--</b></div>
    </div>
  );
}

/** Quicker, slower, or as good as the same. */
const sideOf = (s: number, than: number) => (Math.abs(s - than) < 0.01 ? undefined : s < than ? "is-ahead" : "is-behind");

function Note({ map, note: { gate, deltaS, atMs } }: { map: MovementMap; note: GateNote }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEveryFrame(() => ref.current?.classList.toggle("is-gone", gameNow() - atMs > NOTE_MS));
  return (
    <p ref={ref} className="mv-note" role="status">
      <span>{map.gates[gate].name}</span>
      {deltaS === null ? <b>{runTime(movesPlay.run?.splitsS[gate - 1] ?? 0)}</b> : <b className={sideOf(deltaS, 0)}>{difference(deltaS, 0)}</b>}
    </p>
  );
}

const TOUCH_WORDS: Partial<Record<TipAction, string>> = { jump: "Jump", crouch: "Crouch", sprint: "Sprint" };

function Tip({ text, stick, touch, shownKeys }: { text: string; stick?: string; touch?: string; shownKeys: ControlBindings }) {
  const device = useDevice();
  const line = (device === "touch" ? touch ?? stick : device === "pad" ? stick : null) ?? text;
  return (
    <p className="mv-tip">
      {tipParts(line).map((part, i) => {
        if (typeof part === "string") return <span key={i}>{part}</span>;
        if (device === "touch") return <b key={i}>{TOUCH_WORDS[part.action] ?? ""}</b>;
        return <ActionKey key={i} action={part.action} shownKeys={shownKeys} />;
      })}
    </p>
  );
}

/** The player's own key or button for an action of play. */
function ActionKey({ action, shownKeys }: { action: TipAction; shownKeys: ControlBindings }) {
  const code = shownKeys[action] || (action === "crouch" ? shownKeys.crouchToggle : "");
  const cap = <kbd><KeyPrint code={code} print={code ? undefined : "no key"} /></kbd>;
  return action === "moveForward" ? cap : <ActionPrint action={action}>{cap}</ActionPrint>;
}

/** On the glass both are buttons. */
function KeyHints({ shownKeys }: { shownKeys: ControlBindings }) {
  if (useDevice() === "touch") return null;
  return (
    <div className="mv-keys">
      <span><ActionKey action="reload" shownKeys={shownKeys} />Checkpoint</span>
      <span><ActionKey action="reset" shownKeys={shownKeys} />Restart</span>
    </div>
  );
}

// ── The card ────────────────────────────────────────────────

function Card({ map, result, ...ways }: Ways & { map: MovementMap; result: MovesResult }) {
  const { timeS, splitsS, falls, medal, bestBefore, device } = result;
  return (
    <div className={`run-result mv-card${map.gates.length > 7 ? " is-long" : ""}`} role="status">
      <header>
        <span>{map.name}{device === "mouse" ? "" : `, ${DEVICE_NAMES[device].toLowerCase()}`}</span>
        <span>{falls === 0 ? "No falls" : falls === 1 ? "1 fall" : `${falls} falls`}</span>
      </header>
      <div className="mv-card__time">
        <b>{runTime(timeS)}</b>
        <div>
          <p className="mv-card__medal"><MedalIcon medal={medal} />{medal ? MEDAL_NAMES[medal] : "No medal yet"}</p>
          <Verdict result={result} />
        </div>
      </div>
      <p className="mv-card__next">{whatNext(map, result)}</p>
      <ol className="mv-splits" style={{ gridTemplateRows: `repeat(${Math.ceil(splitsS.length / 2)}, auto)` }}>
        {splitsS.map((s, leg) => {
          const before = bestBefore?.splitsS[leg];
          return (
            <li key={map.gates[leg + 1].name}>
              <span>{map.gates[leg + 1].name}</span>
              <b>{runTime(s)}</b>
              <i className={before === undefined ? undefined : sideOf(s, before)}>{before === undefined ? "" : difference(s, before)}</i>
            </li>
          );
        })}
      </ol>
      <CardWays {...ways} />
    </div>
  );
}

function Verdict({ result: { timeS, bestBefore, notSaved } }: { result: MovesResult }) {
  if (notSaved) return <p>Not saved: {notSaved}.</p>;
  if (!bestBefore) return <p>Your first time here.</p>;
  if (runTime(timeS) === runTime(bestBefore.timeS)) return <p>The same time as your best.</p>;
  if (timeS < bestBefore.timeS) return <p><strong>New best</strong>, {missing(bestBefore.timeS, timeS)} faster</p>;
  return <p>Your best is {runTime(bestBefore.timeS)}.</p>;
}

/** What is missing to the next medal, and where the most time lies. */
function whatNext(map: MovementMap, { timeS, splitsS }: MovesResult): string {
  const next = nextMedal(map, timeS);
  const worst = worstLeg(splitsS, getCleanRun(map)?.splitsS);
  const most = worst ? ` Most time is left in ${map.gates[worst.leg + 1].name}: ${worst.lostS.toFixed(1)} s.` : "";
  return `${next ? `${MEDAL_NAMES[next]} is ${missing(timeS, map.medalsS[next])} away.` : "The best medal there is."}${most}`;
}

function CardWays(ways: Ways) {
  return useDevice() === "mouse" ? <CardKeys {...ways} /> : <CardButtons {...ways} />;
}

function CardKeys({ keys: { reset, reload }, onNext, nextName }: Ways) {
  useEffect(() => {
    movesCard.next = onNext;
    return () => {
      movesCard.next = null;
    };
  }, [onNext]);
  // On the reload key it would only lead back to the checkpoint (PlayerController.ts), and N is the next map.
  const again = reset.find((code) => !reload.includes(code) && code !== "KeyN");
  return (
    <div className="run-keys">
      {again ? <span><kbd><KeyPrint code={again} /></kbd>Again</span> : <span>Again: Esc menu</span>}
      <span><kbd>N</kbd>Next map: {nextName}</span>
      <span><kbd>Esc</kbd>Menu</span>
    </div>
  );
}

function CardButtons({ onMenu, onNext, nextName }: Ways) {
  const rowRef = useRef<HTMLDivElement>(null);
  const upAt = useRef(gameNow());
  const whenOpen = (go: () => void) => () => {
    if (gameNow() - upAt.current >= CARD_DEAF_MS) go();
  };
  useFocusLayer({
    id: "card", level: 1, root: () => rowRef.current, start: "button",
    buttons: { east: whenOpen(onMenu), menu: pauseSession },
  }, true);
  return (
    <>
      <div ref={rowRef} className="run-buttons">
        <button type="button" onClick={whenOpen(restartMoves)}>Again</button>
        <button type="button" onClick={whenOpen(onNext)}>Next map: {nextName}</button>
        <button type="button" onClick={whenOpen(onMenu)}>Menu</button>
      </div>
      <PadHints hints={[{ pictures: ["dpad"], text: "Choose" }, { pictures: ["south"], text: "Select" }, { pictures: ["east"], text: "Menu" }]} />
    </>
  );
}
