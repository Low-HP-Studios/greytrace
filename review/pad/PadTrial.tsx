import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { shotFeel } from "../../src/game/feel/feel-data";
import { getHid } from "../../src/game/feel/outlets";
import type { PushBack } from "../../src/game/feel/trigger-state";
import { WEAPON_CATALOG, WEAPON_CLASS_LABELS, WEAPON_IDS } from "../../src/game/weapons/catalog";
import type { TunedValue } from "../../src/game/tuning/values";
import { Segmented } from "../Segmented";
import { drawPad, type PadParts } from "./draw-pad";
import { buttonName, whatItCan } from "./names";
import { changesAsText, GROUPS, loadNumbers, resetNumbers, saveNumbers, settings, shown, startOf, TRIAL } from "./numbers";
import { PadPicture } from "./PadPicture";
import { Trial, type TrialFrame, type TrialState } from "./trial";

loadNumbers();
const trial = new Trial();

const FIRE_MODES = { auto: "automatic", semi: "single shots", burst: "bursts", bolt: "bolt" };
const WALL_WORDS = ["before the pressure point", "in the pressure point", "past the pressure point"];

const percent = (value: number) => `${Math.round(value * 100)}%`;

export function PadTrial() {
  const state = useSyncExternalStore(trial.subscribe, trial.getState);
  const parts = useRef<PadParts>({ buttons: {}, sticks: [], words: {}, fireLine: null });
  const raw = useRef<HTMLPreElement>(null);
  const live = useRef<Record<string, HTMLElement | null>>({});
  /** Counted up when a number changes, so that what is worked out from it is drawn again. */
  const [, redraw] = useState(0);

  useEffect(() => {
    const write = (key: string, text: string) => {
      const element = live.current[key];
      if (element && element.textContent !== text) element.textContent = text;
    };
    trial.onFrame = (frame: TrialFrame) => {
      drawPad(parts.current, frame.pad, TRIAL.fireOn);
      if (raw.current?.offsetParent) raw.current.textContent = rawNumbers(frame.pad);
      write("rounds", `${frame.rounds} / ${frame.magazine}`);
      write("gunWord", frame.gunWord);
      write("messages", String(frame.messages));
      write("wallWord", frame.wallWord === null ? "nothing yet" : WALL_WORDS[frame.wallWord] ?? `state ${frame.wallWord}`);
      write("gaveWay", frame.gaveWayAt === null ? "not yet" : percent(frame.gaveWayAt));
    };
    return trial.start();
  }, []);

  const changed = () => {
    saveNumbers();
    trial.player.refresh();
    redraw((count) => count + 1);
  };
  const keep = (key: string) => (element: HTMLElement | null) => { live.current[key] = element; };
  const mine = state.pads.find(({ index }) => index === state.mine);

  return (
    <main className="pad-page">
      <header className="pad-head">
        <h1>Controller trial</h1>
        <p>Feel the 13 guns on a real controller. Nothing here changes the game.</p>
        <button type="button" className={state.sound ? "is-on" : ""} aria-pressed={state.sound} onClick={() => trial.set({ sound: !state.sound })}>
          Sound {state.sound ? "on" : "off"}
        </button>
      </header>
      {state.resting ? <p className="pad-note" role="status">Another window is in front, so nothing shakes. Click this page to go on.</p> : null}

      <div className="pad-columns">
        <div className="pad-column">
          <section>
            <h2>Your controller</h2>
            {mine ? (
              <>
                <p className="pad-name"><b>{mine.name}</b> {whatItCan(mine, state.ps5 === "on" ? "yes" : state.ps5 === "browser" ? "no" : "ask")}</p>
                {mine.isStandard ? <PadPicture pad={mine} parts={parts.current} /> : (
                  <p className="pad-note">
                    This controller has a layout the browser does not know, so it cannot fire here. Its numbers stand below.
                  </p>
                )}
                {state.pads.length > 1 ? (
                  <p className="muted">
                    {state.pads.length} controllers are connected. The one that presses something is used.
                  </p>
                ) : null}
                <details open={!mine.isStandard}>
                  <summary>All numbers as the browser reports them</summary>
                  <p className="muted">{mine.id}</p>
                  <pre ref={raw} />
                </details>
              </>
            ) : (
              <p className="pad-empty">
                Plug in a controller or connect it by Bluetooth, then press any button on it. The browser shows a page no controller before that.
              </p>
            )}
          </section>

          <Ps5Section state={state} keep={keep} hasPs5={state.pads.some(({ isPs5 }) => isPs5)} onChange={changed} />

          <section>
            <h2>What this browser can do</h2>
            <BrowserList />
          </section>

          <section>
            <h2>What only your hands can tell</h2>
            <ol className="pad-questions">
              <li>Does the shot break in the very moment the trigger gives way? If not, move "The gun fires at".</li>
              <li>Kick of a single shot (Anvil, Tally, Kestrel): is Beat or Push better?</li>
              <li>Forge and Hush: is every shot a beat of its own, or does it smear? Then raise "Steady run below".</li>
              <li>Viper and Grinder: does the steady run feel like fast fire?</li>
              <li>Does a kill come through while the Viper fires?</li>
              <li>PS5 controller: do the sticks above still move after Connect?</li>
            </ol>
          </section>
        </div>

        <div className="pad-column">
          <GunSection state={state} keep={keep} padId={mine?.id ?? ""} />
          <section>
            <h2>Everything else you feel</h2>
            <EventButtons />
          </section>
          <Numbers onChange={changed} />
        </div>
      </div>
    </main>
  );
}

type Keep = (key: string) => (element: HTMLElement | null) => void;

function GunSection({ state, keep, padId }: { state: TrialState; keep: Keep; padId: string }) {
  const gun = WEAPON_CATALOG[state.gun];
  const { strong, weak, ms, run, gapMs } = shotFeel(gun);
  const perSecond = 1000 / gapMs;
  return (
    <section>
      <h2>Guns</h2>
      <div className="pad-guns">
        {WEAPON_IDS.map((id) => (
          <button key={id} type="button" className={id === state.gun ? "is-on" : ""} aria-pressed={id === state.gun} onClick={() => trial.takeGun(id)}>
            <b>{WEAPON_CATALOG[id].name}</b>
            <span>{WEAPON_CLASS_LABELS[WEAPON_CATALOG[id].class]}, {FIRE_MODES[WEAPON_CATALOG[id].fireMode]}</span>
          </button>
        ))}
      </div>
      <div className="pad-fire">
        <button
          type="button" className="pad-main"
          onPointerDown={(event) => {
            event.currentTarget.setPointerCapture(event.pointerId);
            trial.pull(true);
          }}
          onPointerUp={() => trial.pull(false)}
          onPointerCancel={() => trial.pull(false)}
        >
          Fire, hold it down
        </button>
        <button type="button" onClick={() => trial.emptyMagazine()}>Whole magazine</button>
        <button type="button" onClick={() => trial.reloadGun()}>Reload</button>
        <output className="pad-rounds"><b ref={keep("rounds")} /> <span ref={keep("gunWord")} /></output>
      </div>
      <p>
        On the controller: {buttonName("r2", padId)} fires, {buttonName("west", padId)} reloads,
        {" "}{buttonName("l1", padId)} and {buttonName("r1", padId)} change the gun.
      </p>
      <p className="muted">
        {gun.name}: heavy motor {percent(strong)}, light motor {percent(weak)},{" "}
        {run
          ? `one steady run with a hard first ${Math.round(ms)} ms (${perSecond.toFixed(1)} shots a second)`
          : `${Math.round(ms)} ms for each shot (${perSecond.toFixed(1)} a second)`}
        . All of it times your vibration setting. Messages to the controller in the last second: <span ref={keep("messages")}>0</span>.
      </p>
    </section>
  );
}

const PS5_WORDS: Record<TrialState["ps5"], string> = {
  off: "Not connected",
  asking: "Pick the controller in the browser's window",
  on: "Connected by cable",
  lost: "Unplugged. Plug it in and connect again: by cable the browser forgets it each time",
  browser: "Your browser cannot do this. Chrome, Edge and Opera on a computer can",
  none: "No controller was picked",
  click: "Click this button with the mouse",
  bluetooth: "It is connected by Bluetooth. This works by cable for now: plug it in",
  busy: "It could not be opened. Another program may hold it: close Steam and try again",
  load: "Could not load. Check your connection and try again, or reload the page",
};

type HeldKind = "gun" | "off" | "wall" | "push" | "beat";

function Ps5Section({ state, keep, hasPs5, onChange }: { state: TrialState; keep: Keep; hasPs5: boolean; onChange: () => void }) {
  const [push, setPush] = useState({ from: 2, to: 3, strength: 6, hz: 12 });
  const kind: HeldKind = state.held?.kind ?? "gun";
  const hold = (next: HeldKind, numbers = push) => {
    setPush(numbers);
    trial.set({ held: next === "gun" ? null : { kind: next, ...numbers } });
  };
  const isOn = state.ps5 === "on";
  return (
    <section>
      <h2>PS5 controller: push back of the triggers</h2>
      <p>
        Chrome asks once. Needed for the push back of the triggers and, on Windows, for vibration.
        {hasPs5 || isOn ? "" : " Only a PS5 controller has such triggers."}
      </p>
      <div className="pad-row">
        {isOn ? (
          <>
            <button type="button" onClick={() => void trial.disconnect()}>Disconnect</button>
            <button type="button" onClick={() => void trial.disconnect(true)}>Forget</button>
          </>
        ) : (
          <button type="button" className={hasPs5 || state.pads.length === 0 ? "pad-main" : ""} disabled={state.ps5 === "browser" || state.ps5 === "asking"} onClick={() => void trial.connect(true)}>
            Connect PS5 controller
          </button>
        )}
        <span role="status" className={isOn ? "is-good" : ""}>{PS5_WORDS[state.ps5]}.</span>
      </div>
      {isOn ? (
        <>
          <div className="pad-row">
            <Segmented<PushBack>
              label="Push back" value={settings.triggers}
              options={[{ value: "off", label: "Off" }, { value: "light", label: "Light: only the kick" }, { value: "full", label: "Full: pressure point and kick" }]}
              onChange={(value) => {
                settings.triggers = value;
                onChange();
              }}
            />
          </div>
          <div className="pad-row">
            <Segmented<HeldKind>
              label="Hold one push" value={kind}
              options={[
                { value: "gun", label: "The gun's own" }, { value: "off", label: "Loose" }, { value: "wall", label: "Pressure point" },
                { value: "push", label: "Push" }, { value: "beat", label: "Beat" },
              ]}
              onChange={(next) => hold(next)}
            />
          </div>
          {state.held && kind !== "off" ? (
            <div className="pad-sliders">
              <Slider name="From" min={kind === "wall" ? 2 : 0} max={kind === "wall" ? 7 : 9} value={push.from} onChange={(from) => hold(kind, { ...push, from })} />
              {kind === "wall" ? <Slider name="Gives way at" min={3} max={8} value={push.to} onChange={(to) => hold(kind, { ...push, to })} /> : null}
              <Slider name="Strength" min={1} max={8} value={push.strength} onChange={(strength) => hold(kind, { ...push, strength })} />
              {kind === "beat" ? <Slider name="Beats a second" min={1} max={40} value={push.hz} onChange={(hz) => hold(kind, { ...push, hz })} /> : null}
            </div>
          ) : null}
          <p>
            The controller says about its right trigger: <b ref={keep("wallWord")}>nothing yet</b>.
            It gave way at: <b ref={keep("gaveWay")}>not yet</b>. The gun fires at: <b>{percent(TRIAL.fireOn)}</b>.
          </p>
          <label className="pad-check">
            <input type="checkbox" checked={state.newMotors} onChange={(event) => trial.setNewMotors(event.target.checked)} />
            Drive the motors the newer way (try it if vibration is weak or missing)
          </label>
          <p className="muted">Nothing to feel? Close Steam, or switch off its PlayStation controller support.</p>
        </>
      ) : null}
    </section>
  );
}

function BrowserList() {
  const list: readonly (readonly [boolean, string, string])[] = [
    ["getGamepads" in navigator, "Reads controllers", "This browser cannot read a controller."],
    [
      "GamepadHapticActuator" in window && "playEffect" in GamepadHapticActuator.prototype,
      "Makes controllers vibrate, Xbox and PS4 ones without asking",
      "This browser cannot make a controller vibrate. Chrome and Edge can.",
    ],
    [
      getHid() !== null,
      "Reaches the triggers of a PS5 controller, after asking you once",
      window.isSecureContext
        ? "This browser cannot reach the triggers of a PS5 controller. Chrome, Edge and Opera on a computer can."
        : "The triggers of a PS5 controller need a secure address: open this page through localhost or https.",
    ],
  ];
  return (
    <ul className="pad-can">
      {list.map(([can, yes, no]) => <li key={yes} className={can ? "is-good" : "is-bad"}><b>{can ? "Yes" : "No"}</b> {can ? yes : no}</li>)}
    </ul>
  );
}

function EventButtons() {
  const groups: readonly (readonly [string, readonly (readonly [string, () => void])[]])[] = [
    ["Kills", [
      ["Kill", () => trial.kill(false)], ["Head kill", () => trial.kill(true)], ["Three with one shot", () => trial.kill(false, 3)],
      ["Hit (off in the game)", trial.hit],
    ]],
    ["Gun", [
      ["Empty gun", trial.dryFire], ["Magazine out", () => trial.touch("magOut")], ["Magazine in", () => trial.touch("magIn")],
      ["Bolt shut", () => trial.touch("boltDown")],
    ]],
    ["Moving", [
      ["Land from a jump", () => trial.move({ type: "landed", impact: 7.4 })], ["Land from high up", () => trial.move({ type: "landed", impact: 14 })],
      ["Slide", () => trial.move({ type: "slideStarted", pushed: true })], ["Slide without push", () => trial.move({ type: "slideStarted" })],
      ["Wall kick", () => trial.move({ type: "kicked" })], ["Off a ledge", () => trial.move({ type: "jumped", boosted: true })],
      ["Jump pad", () => trial.move({ type: "padLaunched" })],
    ]],
    ["Challenge", [["3, 2, 1, Go", () => trial.countDown()]]],
  ];
  return groups.map(([name, buttons]) => (
    <div key={name} className="pad-events" role="group" aria-label={name}>
      <span>{name}</span>
      <div>{buttons.map(([label, run]) => <button key={label} type="button" onClick={run}>{label}</button>)}</div>
    </div>
  ));
}

function Numbers({ onChange }: { onChange: () => void }) {
  const [copied, setCopied] = useState(false);
  const text = changesAsText();
  return (
    <section>
      <h2>Numbers</h2>
      <p>All of them are first guesses. Change what feels wrong: it counts at once and is kept in this browser.</p>
      {GROUPS.map((group, index) => (
        <details key={group.id} open={index < 2}>
          <summary>{group.name}</summary>
          <div className="pad-sliders">
            {group.values.map((value) => <NumberRow key={value.key} value={value} onChange={() => { setCopied(false); onChange(); }} />)}
          </div>
        </details>
      ))}
      <h3>What you changed</h3>
      <pre className="pad-changes">{text || "Nothing yet."}</pre>
      <div className="pad-row">
        <button type="button" disabled={!text} onClick={() => void navigator.clipboard.writeText(text).then(() => setCopied(true), () => setCopied(false))}>
          {copied ? "Copied" : "Copy the changed numbers"}
        </button>
        <button type="button" disabled={!text} onClick={() => { resetNumbers(); setCopied(false); onChange(); }}>Back to the start values</button>
      </div>
    </section>
  );
}

function NumberRow({ value, onChange }: { value: TunedValue; onChange: () => void }) {
  const now = shown(value);
  const set = (next: number) => {
    value.set(next);
    onChange();
  };
  if (value.options) {
    return (
      <div className="pad-slider">
        <span>{value.name}</span>
        <div className="pad-row">
          {value.options.map((label, index) => (
            <button key={label} type="button" className={index === now ? "is-on" : ""} aria-pressed={index === now} onClick={() => set(index)}>{label}</button>
          ))}
        </div>
        <small>{value.hint}</small>
      </div>
    );
  }
  return (
    <Slider
      name={value.name} hint={value.hint} unit={value.unit} min={value.min} max={value.max} step={value.step} value={now}
      isChanged={now !== startOf(value)} onChange={set}
    />
  );
}

function Slider({ name, hint, unit = "", min, max, step = 1, value, isChanged = false, onChange }: {
  name: string; hint?: string; unit?: string; min: number; max: number; step?: number; value: number; isChanged?: boolean;
  onChange: (value: number) => void;
}) {
  return (
    <label className="pad-slider">
      <span>{name}</span>
      <b className={isChanged ? "is-changed" : ""}>{value}{unit === "%" ? "%" : unit && ` ${unit}`}</b>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(event) => onChange(Number(event.target.value))} />
      {hint ? <small>{hint}</small> : null}
    </label>
  );
}

const rawNumbers = (pad: Gamepad | null) => pad
  ? [
    `Layout: ${pad.mapping || "unknown to the browser"}`,
    ...pad.axes.map((value, index) => `Axis ${index}: ${value.toFixed(3)}`),
    ...pad.buttons.map(({ value, pressed }, index) => `Button ${index}: ${value.toFixed(2)}${pressed ? " pressed" : ""}`),
  ].join("\n")
  : "";
