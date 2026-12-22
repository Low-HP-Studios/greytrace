import * as THREE from "three";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_WEAPON_LOADOUT, isWeaponId, WEAPON_IDS, WEAPON_CATALOG, type WeaponId } from "../../src/game/weapons/catalog";
import { Segmented } from "../Segmented";
import { BODY_LABELS, type BodyName, type Lab, SOURCE_LABELS, type SourceName } from "./lab";
import { contactMarks } from "./measure";
import { ReportTable } from "./ReportTable";
import { type Tile, VIEW_LABELS, VIEW_NAMES, type ViewName } from "./stage";
import { getLabState, LAB_STATES, type LabState, type MoveDirection, type SpeedSet } from "./states";
import { useLab } from "./use-lab";

const FRAME_S = 1 / 60;
const PLAY_RATES = [1, 0.5, 0.25, 0.1] as const;
/** The first-person view's share of the picture's height, with other views below it. */
const FIRST_PERSON_SHARE = 0.48;
/** Wider than this, the first-person view shares its row. */
const FIRST_PERSON_WIDEST = 2.4;
/** The direction pad, row by row; the middle is the state without a direction. */
const PAD: Array<MoveDirection | null> = ["fl", "f", "fr", "l", null, "r", "bl", "b", "br"];
/** Scenes with a button each, under their own title. */
const SCENE_GROUPS: ReadonlyArray<readonly [string, LabState["group"]]> = [
  ["Start, stop and change direction", "Change"],
  ["Walk", "Walk"],
  ["Aim down the sights", "Aim"],
  ["Turn on the spot", "Turn"],
  ["Jump, fall and land", "Air"],
  ["Slide", "Slide"],
  ["Keys at random", "Random"],
];
const PAD_SIGNS: Record<MoveDirection, string> = {
  fl: "↖", f: "↑", fr: "↗", l: "←", r: "→", bl: "↙", b: "↓", br: "↘",
};

type Settings = {
  stateId: string;
  views: ViewName[];
  show: "both" | SourceName;
  body: BodyName;
  oldSpeeds: SpeedSet;
  gun: WeaponId;
  pitch: number;
  marks: boolean;
};

/** The page's address opens a state directly: ?state=jog-fr&views=side,front&gun=wren&pitch=-40 */
function settingsFromAddress(): Settings {
  const query = new URLSearchParams(window.location.search);
  const stateId = query.get("state") ?? "";
  const views = (query.get("views") ?? "").split(",").filter((view): view is ViewName =>
    VIEW_NAMES.includes(view as ViewName));
  const gun = query.get("gun");
  return {
    stateId: LAB_STATES.some((state) => state.id === stateId) ? stateId : "jog-f",
    views: views.length > 0 ? views : ["firstPerson", "front", "side", "threeQuarter"],
    show: "both",
    body: query.get("body") === "firstPerson" ? "firstPerson" : "thirdPerson",
    oldSpeeds: query.get("speeds") === "planned" ? "planned" : "today",
    gun: isWeaponId(gun) ? gun : DEFAULT_WEAPON_LOADOUT.primary,
    pitch: Number(query.get("pitch")) || 0,
    marks: true,
  };
}

type LaidTile = Omit<Tile, "rig" | "marks"> & { source: SourceName };

/**
 * Side by side per source: the player's view on top, the outside views in a row
 * under it. The player's view keeps about the game's shape; in a wider block the
 * last outside view takes the room beside it.
 */
function layTiles(sources: SourceName[], views: ViewName[], width: number, height: number): LaidTile[] {
  const gap = 2;
  const block = (width - gap * (sources.length - 1)) / sources.length;
  const first = views.includes("firstPerson");
  const under = views.filter((view) => view !== "firstPerson");
  const top = first ? (under.length > 0 ? Math.round(height * FIRST_PERSON_SHARE) : height) : 0;
  const upper: ViewName[] = first ? ["firstPerson"] : [];
  if (first && under.length > 1 && block / top > FIRST_PERSON_WIDEST) upper.push(under.pop()!);
  return sources.flatMap((source, column) => {
    const left = column * (block + gap);
    const row = (names: ViewName[], y: number, rowHeight: number): LaidTile[] => {
      const lead = names.length > 1 && names[0] === "firstPerson" ? (rowHeight * 16) / 9 : null;
      const each = (block - gap * (names.length - 1)) / names.length;
      return names.map((view, i) => {
        if (lead === null) return { source, view, x: left + i * (each + gap), y, width: each, height: rowHeight };
        return i === 0
          ? { source, view, x: left, y, width: lead, height: rowHeight }
          : { source, view, x: left + lead + gap, y, width: block - lead - gap, height: rowHeight };
      });
    };
    const start = first ? top + gap : 0;
    return [...row(upper, 0, top), ...row(under, start, height - start)];
  });
}

export function LabApp() {
  const [settings, setSettings] = useState(settingsFromAddress);
  const change = useCallback((next: Partial<Settings>) => setSettings((now) => ({ ...now, ...next })), []);
  const [canvas, setCanvas] = useState<HTMLCanvasElement | null>(null);
  const status = useLab(canvas, settings.gun);
  const lab = status.status === "ready" ? status.lab : null;
  const hasNewMotion = status.status === "ready" && status.hasNewMotion;
  const state = getLabState(settings.stateId);

  const [playing, setPlaying] = useState(new URLSearchParams(window.location.search).get("play") !== "0");
  const [rate, setRate] = useState<number>(1);
  // Read and moved by the drawing loop, not by React.
  const time = useRef(0);
  const slider = useRef<HTMLInputElement>(null);
  const clock = useRef<HTMLSpanElement>(null);

  const pick = useCallback((stateId: string) => {
    time.current = 0;
    change({ stateId });
  }, [change]);
  const step = useCallback((frames: number) => {
    setPlaying(false);
    time.current = Math.max(0, (Math.round(time.current / FRAME_S) + frames) * FRAME_S);
  }, []);

  const sources = useMemo<SourceName[]>(() => {
    if (!hasNewMotion) return ["old"];
    return settings.show === "both" ? ["old", "new"] : [settings.show];
  }, [hasNewMotion, settings.show]);
  const speedsOf = useCallback(
    (source: SourceName): SpeedSet => (source === "new" ? "planned" : settings.oldSpeeds),
    [settings.oldSpeeds],
  );

  const [size, setSize] = useState({ width: 0, height: 0 });
  useEffect(() => {
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      setSize({ width: canvas.clientWidth, height: canvas.clientHeight });
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, [canvas]);
  const tiles = useMemo(
    () => (size.width > 0 ? layTiles(sources, settings.views, size.width, size.height) : []),
    [sources, settings.views, size],
  );

  useEffect(() => {
    if (!lab || tiles.length === 0) return;
    let frame = 0;
    let last = performance.now();
    const shown = tiles.filter((tile) => lab.has(tile.source, state.id));
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (playing) time.current += (THREE.MathUtils.clamp(now - last, 0, 100) / 1000) * rate;
      last = now;
      drawTiles(lab, shown, state, settings, speedsOf, time.current, size);
      const period = shown[0] ? lab.rig(shown[0].source, "thirdPerson").period() : 1;
      const inCycle = time.current % period;
      if (slider.current) slider.current.value = String(inCycle / period);
      if (clock.current) {
        clock.current.textContent = `${Math.round(inCycle * 1000)} of ${Math.round(period * 1000)} ms`;
      }
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [lab, tiles, state, settings, speedsOf, playing, rate, size]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement;
      if (target instanceof HTMLInputElement || target instanceof HTMLSelectElement) return;
      if (event.code === "Space") setPlaying((now) => !now);
      else if (event.code === "ArrowRight") step(1);
      else if (event.code === "ArrowLeft") step(-1);
      else return;
      event.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [step]);

  return (
    <main className="lab">
      <aside className="lab-side">
        <h1>Animation lab</h1>
        <StatePicker current={state} onPick={pick} />
        <div className="lab-options">
          <Segmented
            label="Outside views"
            value={settings.body}
            options={(["thirdPerson", "firstPerson"] as const).map((value) => ({ value, label: BODY_LABELS[value] }))}
            onChange={(body) => change({ body })}
          />
          <Segmented
            label="Speeds for today's clips"
            value={settings.oldSpeeds}
            options={[{ value: "today", label: "Today" }, { value: "planned", label: "Planned" }]}
            onChange={(oldSpeeds) => change({ oldSpeeds })}
          />
          {hasNewMotion ? (
            <Segmented
              label="Show"
              value={settings.show}
              options={[{ value: "both", label: "Both" }, { value: "old", label: "Today" }, { value: "new", label: "New" }]}
              onChange={(show) => change({ show })}
            />
          ) : (
            <p className="lab-note">No new motion yet. It appears here beside today's once it is in review/anim/motion.</p>
          )}
          <fieldset>
            <legend>Cameras</legend>
            {VIEW_NAMES.map((view) => (
              <label key={view}>
                <input
                  type="checkbox"
                  checked={settings.views.includes(view)}
                  onChange={(event) => {
                    const views = VIEW_NAMES.filter((name) =>
                      name === view ? event.target.checked : settings.views.includes(name));
                    if (views.length > 0) change({ views });
                  }}
                />
                {VIEW_LABELS[view]}
              </label>
            ))}
            <label>
              <input
                type="checkbox"
                checked={settings.marks}
                onChange={(event) => change({ marks: event.target.checked })}
              />
              Footprints, red where they slide
            </label>
          </fieldset>
          <label className="lab-field">
            Gun
            <select value={settings.gun} onChange={(event) => change({ gun: event.target.value as WeaponId })}>
              {WEAPON_IDS.map((id) => <option key={id} value={id}>{WEAPON_CATALOG[id].name}</option>)}
            </select>
          </label>
          <label className="lab-field">
            Look {settings.pitch === 0 ? "level" : `${Math.abs(settings.pitch)}° ${settings.pitch > 0 ? "up" : "down"}`}
            <input
              type="range"
              min={-75}
              max={45}
              step={5}
              value={settings.pitch}
              onChange={(event) => change({ pitch: Number(event.target.value) })}
            />
          </label>
        </div>
      </aside>

      <section className="lab-main">
        <div className="lab-stage">
          <canvas ref={setCanvas} />
          {lab ? tiles.map((tile) => (
            <p
              key={`${tile.source}-${tile.view}`}
              className="lab-tile"
              style={{ left: tile.x, top: tile.y, width: tile.width }}
            >
              <strong>{SOURCE_LABELS[tile.source]}</strong> {VIEW_LABELS[tile.view]}
              {lab.has(tile.source, state.id) ? null : <span> {tile.source === "old" ? "Today's clips are not played for this one" : "No new motion for this one yet"}</span>}
            </p>
          )) : (
            <p className="lab-wait" role="status">
              {status.status === "failed" ? `Could not start: ${status.message}` : "Loading the characters"}
            </p>
          )}
        </div>
        <div className="lab-transport">
          <button type="button" onClick={() => setPlaying((now) => !now)}>{playing ? "Pause" : "Play"}</button>
          <button type="button" aria-label="One frame back" onClick={() => step(-1)}>−1 frame</button>
          <button type="button" aria-label="One frame on" onClick={() => step(1)}>+1 frame</button>
          <input
            ref={slider}
            type="range"
            min={0}
            max={1}
            step={0.001}
            defaultValue={0}
            aria-label="Position in the cycle"
            onInput={(event) => {
              setPlaying(false);
              const period = lab?.rig(sources[0], "thirdPerson").period() ?? 1;
              time.current = Number(event.currentTarget.value) * period;
            }}
          />
          <span ref={clock} className="lab-clock" />
          <Segmented
            label="Speed"
            value={String(rate)}
            options={PLAY_RATES.map((value) => ({ value: String(value), label: `${value}x` }))}
            onChange={(value) => setRate(Number(value))}
          />
        </div>
        {lab ? (
          <ReportTable
            lab={lab}
            stateId={state.id}
            columns={sources.filter((source) => lab.has(source, state.id)).flatMap((source) =>
              (["firstPerson", "thirdPerson"] as const).map((body) => ({ source, body, speeds: speedsOf(source) })))}
            gun={status.status === "ready" ? status.gun : settings.gun}
            pitch={pitchOf(settings)}
          />
        ) : null}
      </section>
    </main>
  );
}

const pitchOf = (settings: Settings) => (settings.pitch * Math.PI) / 180;

function drawTiles(
  lab: Lab,
  tiles: LaidTile[],
  state: LabState,
  settings: Settings,
  speedsOf: (source: SourceName) => SpeedSet,
  time: number,
  size: { width: number; height: number },
) {
  lab.setPitch(pitchOf(settings));
  const placed = tiles.map((tile): Tile => {
    const speeds = speedsOf(tile.source);
    const body = tile.view === "firstPerson" ? "firstPerson" : settings.body;
    // Written down before the rig is posed: the recording moves it.
    const marks = settings.marks ? contactMarksOf(lab, tile.source, body, state, speeds) : null;
    return { ...tile, rig: lab.rig(tile.source, body), marks };
  });
  const posed = new Set<Tile["rig"]>();
  placed.forEach((tile, i) => {
    if (posed.has(tile.rig)) return;
    posed.add(tile.rig);
    tile.rig.seek(state, speedsOf(tiles[i].source), time);
  });
  lab.stage.setSize(size.width, size.height, Math.min(window.devicePixelRatio, 2));
  lab.stage.render(placed, size.height);
}

const markCache = new WeakMap<object, ReturnType<typeof contactMarks>>();
function contactMarksOf(lab: Lab, source: SourceName, body: BodyName, state: LabState, speeds: SpeedSet) {
  const track = lab.track(source, body, state, speeds);
  let marks = markCache.get(track);
  if (!marks) {
    marks = contactMarks(track);
    markCache.set(track, marks);
  }
  return marks;
}

function StatePicker({ current, onPick }: { current: LabState; onPick: (id: string) => void }) {
  const button = (state: LabState, label = state.label) => (
    <button
      key={state.id}
      type="button"
      className={state === current ? "is-on" : ""}
      aria-pressed={state === current}
      aria-label={state.label}
      title={state.label}
      onClick={() => onPick(state.id)}
    >
      {label}
    </button>
  );
  const pad = (prefix: string, middle: React.ReactNode) => (
    <div className="lab-pad">
      {PAD.map((direction) =>
        direction ? button(getLabState(`${prefix}-${direction}`), PAD_SIGNS[direction]) : middle)}
    </div>
  );
  return (
    <nav className="lab-states" aria-label="What the character does">
      <h2>Jog</h2>
      {pad("jog", button(getLabState("idle"), "Idle"))}
      {button(getLabState("sprint"))}
      <h2>Crouch</h2>
      {pad("crouch", button(getLabState("crouch-idle"), "Idle"))}
      {button(getLabState("crouch-in-out"))}
      {SCENE_GROUPS.map(([title, group]) => (
        <Fragment key={group}>
          <h2>{title}</h2>
          <div className="lab-pair">
            {LAB_STATES.filter((state) => state.group === group).map((state) => button(state))}
          </div>
        </Fragment>
      ))}
      <h2>Peek</h2>
      <div className="lab-pair">
        {["peek-l", "peek-r", "crouch-peek-l", "crouch-peek-r"].map((id) => button(getLabState(id)))}
      </div>
    </nav>
  );
}
