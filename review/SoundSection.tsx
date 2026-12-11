import { useEffect, useMemo, useState } from "react";
import {
  assetDiskPath,
  assetUrl,
  manifest,
  soundOptionDir,
  type AssetFiles,
  type ReviewGun,
} from "./data";
import { ReloadPreview } from "./ReloadPreview";
import { Segmented } from "./Segmented";
import {
  buildShotPattern,
  ReviewAudio,
  shotsPerPull,
  shotsWithin,
  type SoundExtras,
  type SoundSet,
} from "./sound";

/** Key of the "current game sound" reference in the option switcher. */
const REFERENCE_OPTION = "game";
const SPRAY_MS = 1500;

type OptionState = {
  name: string;
  description: string;
  sources: string[];
  /** File names the option still lacks. */
  missing: string[];
  /** Has at least one close shot. */
  playable: boolean;
  hasFar: boolean;
  hasExtras: boolean;
  extrasSources: string[];
  /** Extras files named in info.json that are not there (skipped in playback). */
  extrasMissing: string[];
  loading: boolean;
};

const FILES = manifest.soundFiles;
const ALL_SOUND_FILES = [...FILES.shots, FILES.tail, FILES.farShot, FILES.farTail, FILES.info];

function describeSource(source: unknown): string {
  if (typeof source === "string") return source;
  if (source && typeof source === "object") {
    return Object.values(source as Record<string, unknown>)
      .filter((value) => typeof value === "string" || typeof value === "number")
      .join(" · ");
  }
  return String(source);
}

const stringList = (value: unknown): string[] =>
  Array.isArray(value) ? value.filter((entry): entry is string => typeof entry === "string") : [];
const stringOrNull = (value: unknown) => (typeof value === "string" ? value : null);
const numberOr = (value: unknown, fallback: number) =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

function isTyping(target: EventTarget | null): boolean {
  return target instanceof HTMLElement &&
    (target.tagName === "TEXTAREA" || target.tagName === "INPUT" || target.isContentEditable);
}

export function SoundSection({
  gun,
  files,
  pickedOption,
  onPick,
}: {
  gun: ReviewGun;
  files: AssetFiles;
  pickedOption: string | null;
  onPick: (option: string | null) => void;
}) {
  const [audio, setAudio] = useState<ReviewAudio | null>(null);
  const [options, setOptions] = useState<Record<string, OptionState>>({});
  const [referenceReady, setReferenceReady] = useState<boolean | null>(null);
  const [active, setActive] = useState(gun.soundOptions[0] ?? REFERENCE_OPTION);
  const [far, setFar] = useState(false);
  const [extrasOn, setExtrasOn] = useState(true);
  const [loop, setLoop] = useState(false);
  const [volume, setVolume] = useState(0.7);
  const [playing, setPlaying] = useState(false);

  useEffect(() => {
    const engine = new ReviewAudio();
    engine.onPlayingChange = setPlaying;
    setAudio(engine);
    return () => engine.dispose();
  }, []);

  useEffect(() => {
    if (!audio) return;
    audio.activeOption = active;
    audio.far = far;
    audio.extrasEnabled = extrasOn;
    audio.setVolume(volume);
  }, [audio, active, far, extrasOn, volume]);

  // Only this gun's sound files: a rebuilt model must not reload the sounds.
  const soundFilesKey = useMemo(() => {
    const own: Record<string, number> = {};
    // Everything in the option folders: info.json names the extras files.
    const dirs = gun.soundOptions.map((option) => `${soundOptionDir(gun, option)}/`);
    for (const [path, modified] of Object.entries(files)) {
      if (dirs.some((dir) => path.startsWith(dir))) own[path] = modified;
    }
    return JSON.stringify(own);
  }, [gun, files]);

  useEffect(() => {
    if (!audio) return;
    let disposed = false;
    const own = JSON.parse(soundFilesKey) as AssetFiles;

    const loadOption = async (option: string) => {
      const dir = soundOptionDir(gun, option);
      const buffer = (file: string) => {
        const url = assetUrl(own, `${dir}/${file}`);
        return url ? audio.loadBuffer(url) : Promise.resolve(null);
      };
      const infoUrl = assetUrl(own, `${dir}/${FILES.info}`);
      const info = infoUrl
        ? await (fetch(infoUrl)
          .then((response) => (response.ok ? response.json() : null))
          .catch(() => null) as Promise<Record<string, unknown> | null>)
        : null;
      const rawExtras = info?.extras && typeof info.extras === "object"
        ? (info.extras as Record<string, unknown>)
        : null;
      const extrasFiles = {
        casings: stringList(rawExtras?.casings),
        links: stringList(rawExtras?.links ?? info?.links),
        casingCascade: stringOrNull(rawExtras?.casingCascade),
        hissShort: stringOrNull(rawExtras?.hissShort),
        hissLong: stringOrNull(rawExtras?.hissLong),
        // The sound build may put these at the top level or under extras.
        bolt: stringOrNull(info?.bolt) ?? stringOrNull(rawExtras?.bolt),
        pump: stringOrNull(info?.pump) ?? stringOrNull(rawExtras?.pump),
        cylinder: stringList(info?.cylinder ?? rawExtras?.cylinder),
      };
      const optional = (file: string | null) => (file ? buffer(file) : Promise.resolve(null));
      const [shots, tail, farShot, farTail, casings, casingCascade, hissShort, hissLong, bolt, cylinder, pump, links] =
       
        await Promise.all([
          Promise.all(FILES.shots.map(buffer)),
          buffer(FILES.tail),
          buffer(FILES.farShot),
          buffer(FILES.farTail),
          Promise.all(extrasFiles.casings.map(buffer)),
          optional(extrasFiles.casingCascade),
          optional(extrasFiles.hissShort),
          optional(extrasFiles.hissLong),
          optional(extrasFiles.bolt),
          Promise.all(extrasFiles.cylinder.map(buffer)),
          optional(extrasFiles.pump),
          Promise.all(extrasFiles.links.map(buffer)),
        ]);
      if (disposed) return;

      const loaded: Record<string, unknown> = {
        ...Object.fromEntries(FILES.shots.map((file, index) => [file, shots[index]])),
        [FILES.tail]: tail,
        [FILES.farShot]: farShot,
        [FILES.farTail]: farTail,
        [FILES.info]: info,
      };
      const closeShots = shots.filter((shot): shot is AudioBuffer => shot !== null);
      let extras: SoundExtras | null = null;
      const extrasMissing: string[] = [];
      if (extrasFiles.bolt && !bolt) extrasMissing.push(extrasFiles.bolt);
      if (extrasFiles.pump && !pump) extrasMissing.push(extrasFiles.pump);
      extrasFiles.cylinder.forEach((file, index) => {
        if (!cylinder[index]) extrasMissing.push(file);
      });
      extrasFiles.links.forEach((file, index) => {
        if (!links[index]) extrasMissing.push(file);
      });
      // Links may sit at the top level of an info.json that has no extras object.
      if (rawExtras || extrasFiles.links.length > 0) {
        extrasFiles.casings.forEach((file, index) => {
          if (!casings[index]) extrasMissing.push(file);
        });
        if (extrasFiles.casingCascade && !casingCascade) extrasMissing.push(extrasFiles.casingCascade);
        if (extrasFiles.hissShort && !hissShort) extrasMissing.push(extrasFiles.hissShort);
        if (extrasFiles.hissLong && !hissLong) extrasMissing.push(extrasFiles.hissLong);
        const delay = Array.isArray(rawExtras?.casingDelayMs) ? rawExtras.casingDelayMs : [];
        const minDelay = numberOr(delay[0], 380);
        extras = {
          casings: casings.filter((casing): casing is AudioBuffer => casing !== null),
          links: links.filter((link): link is AudioBuffer => link !== null),
          casingCascade,
          casingDelayMs: [minDelay, Math.max(minDelay, numberOr(delay[1], 520))],
          hissShort,
          hissLong,
          hissMinShots: numberOr(rawExtras?.hissMinShots, 6),
          hissLongShots: numberOr(rawExtras?.hissLongShots, 15),
        };
        if (extras.casings.length === 0 && extras.links.length === 0 && !casingCascade && !hissShort && !hissLong) extras = null;
      }
      const set: SoundSet = {
        shots: closeShots,
        tail,
        farShot,
        farTail,
        tailDelayMs: typeof info?.tailDelayMs === "number" ? info.tailDelayMs : 0,
        farFallsBackToClose: false,
        bolt,
        pump,
        cylinder: cylinder.filter((entry): entry is AudioBuffer => entry !== null),
        extras,
      };
      audio.setSoundSet(option, closeShots.length > 0 || farShot ? set : null);
      const state: OptionState = {
        name: typeof info?.name === "string" ? info.name : `Option ${option.toUpperCase()}`,
        description: typeof info?.description === "string" ? info.description : "",
        sources: Array.isArray(info?.sources) ? info.sources.map(describeSource) : [],
        missing: ALL_SOUND_FILES.filter((file) => !loaded[file]),
        playable: closeShots.length > 0,
        hasFar: farShot !== null,
        hasExtras: extras !== null,
        extrasSources: Array.isArray(rawExtras?.sources) ? rawExtras.sources.map(describeSource) : [],
        extrasMissing,
        loading: false,
      };
      setOptions((current) => ({ ...current, [option]: state }));
    };

    for (const option of gun.soundOptions) void loadOption(option);
    return () => {
      disposed = true;
    };
  }, [audio, gun, soundFilesKey]);

  useEffect(() => {
    if (!audio) return;
    let disposed = false;
    void audio.loadBuffer(manifest.referenceSound.url).then((buffer) => {
      if (disposed) return;
      audio.setSoundSet(
        REFERENCE_OPTION,
        buffer
          ? {
            shots: [buffer],
            tail: null,
            farShot: null,
            farTail: null,
            tailDelayMs: 0,
            farFallsBackToClose: true,
            bolt: null,
            pump: null,
            cylinder: [],
            extras: null,
          }
          : null,
      );
      setReferenceReady(buffer !== null);
    });
    return () => {
      disposed = true;
    };
  }, [audio]);

  // 1/2/3 switch the option (0: the game reference), also while a loop repeats.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (isTyping(event.target) || event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key === "0") {
        setActive(REFERENCE_OPTION);
        return;
      }
      const option = gun.soundOptions[Number(event.key) - 1];
      if (option) setActive(option);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [gun]);

  const semi = gun.weapon ? gun.weapon.fireMode !== "auto" : false;
  const magazine = gun.weapon?.magazine ?? 30;
  const perPull = shotsPerPull(gun.weapon);
  const sprayShots = shotsWithin(gun.weapon, SPRAY_MS);

  const play = (shots: number) => {
    audio?.play(buildShotPattern(gun.weapon, shots), loop);
  };
  const toggleLoop = () => {
    audio?.setLoop(!loop);
    setLoop(!loop);
  };

  const activeState = active === REFERENCE_OPTION ? null : options[active];
  const activePlayable = active === REFERENCE_OPTION ? referenceReady === true : activeState?.playable === true;
  const activeHasExtras = activeState?.hasExtras === true;
  const farUnavailable = far && (active === REFERENCE_OPTION || (activeState && !activeState.hasFar));

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Sound</h2>
        <p>
          Keys 1 to {gun.soundOptions.length} switch the option, 0 the current game sound. Turn
          Repeat on and switch while it plays to compare.
        </p>
      </header>

      <div className="toolbar">
        <div className="toolbar-group">
          <span className="toolbar-label">Play</span>
          <div className="toolbar-buttons">
            <button type="button" disabled={!activePlayable} onClick={() => play(perPull)}>
              {perPull > 1 ? `Single burst (${perPull})` : "Single tap"}
            </button>
            <button type="button" disabled={!activePlayable} onClick={() => play(sprayShots)}>
              {perPull > 1 ? "Bursts" : semi ? "Rapid taps" : "Spray"} 1.5 s ({sprayShots})
            </button>
            <button type="button" disabled={!activePlayable} onClick={() => play(magazine)}>
              Full magazine ({magazine})
            </button>
            <button
              type="button"
              className={loop ? "is-on" : ""}
              aria-pressed={loop}
              onClick={toggleLoop}
            >
              Repeat
            </button>
            <button type="button" disabled={!playing} onClick={() => audio?.stop()}>
              Stop
            </button>
          </div>
        </div>
        <Segmented
          label="Distance"
          value={far ? "far" : "close"}
          options={[
            { value: "close", label: "Close" },
            { value: "far", label: "Far" },
          ]}
          onChange={(value) => setFar(value === "far")}
        />
        <div className="toolbar-group">
          <span className="toolbar-label">Extras</span>
          <div className="toolbar-buttons">
            <button
              type="button"
              className={extrasOn && activeHasExtras && !far ? "is-on" : ""}
              aria-pressed={extrasOn}
              disabled={!activeHasExtras || far}
              title={!activeHasExtras
                ? "This option has no casing or hiss sounds"
                : far
                ? "Off in Far: not audible at that distance"
                : undefined}
              onClick={() => setExtrasOn((value) => !value)}
            >
              Casings & heat hiss
            </button>
          </div>
        </div>
        <ReloadPreview gunId={gun.id} />
        <label className="toolbar-group">
          <span className="toolbar-label">Volume {Math.round(volume * 100)}%</span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(event) => setVolume(Number(event.target.value))}
          />
        </label>
        <div className="toolbar-group toolbar-status" aria-live="polite">
          {gun.weapon ? (
            <span>
              {gun.weapon.fireMode} · {gun.weapon.fireIntervalMs} ms between shots
            </span>
          ) : (
            <span>Not in the weapon catalog: using 150 ms between shots</span>
          )}
          {!activeHasExtras ? (
            <span>No casings or hiss for this option</span>
          ) : far ? (
            <span>Casings and hiss are off in Far</span>
          ) : null}
          {farUnavailable ? (
            <span className="warn">
              {active === REFERENCE_OPTION
                ? "The game sound has no far version: close shot plays"
                : "This option has no far files yet"}
            </span>
          ) : null}
        </div>
      </div>

      <div className="sound-options">
        {gun.soundOptions.map((option, index) => {
          const state = options[option];
          const picked = pickedOption === option;
          const isActive = active === option;
          const built = state ? state.missing.length < ALL_SOUND_FILES.length : false;
          return (
            <article
              key={option}
              className={`option-card sound-card${isActive ? " is-active" : ""}${picked ? " is-picked" : ""}`}
            >
              <button type="button" className="sound-select" onClick={() => setActive(option)}>
                <span className="key-hint">{index + 1}</span>
                <span className="option-text">
                  <h3>
                    <span className="option-letter">{option.toUpperCase()}</span>
                    {state?.name ?? `Option ${option.toUpperCase()}`}
                  </h3>
                  {isActive ? <span className="listening">{playing ? "Playing" : "Selected"}</span> : null}
                </span>
              </button>
              <div className="sound-body">
                {!state ? (
                  <p className="muted">Loading</p>
                ) : !built ? (
                  <div className="not-built">
                    <strong>Not built yet</strong>
                    <code>{assetDiskPath(soundOptionDir(gun, option))}/</code>
                  </div>
                ) : (
                  <>
                    {state.description ? <p>{state.description}</p> : null}
                    {state.sources.length > 0 ? (
                      <ul className="sources">
                        {state.sources.map((source) => <li key={source}>{source}</li>)}
                      </ul>
                    ) : null}
                    {state.extrasSources.length > 0 ? (
                      <>
                        <p>Casings and hiss:</p>
                        <ul className="sources">
                          {state.extrasSources.map((source) => <li key={source}>{source}</li>)}
                        </ul>
                      </>
                    ) : null}
                    {state.extrasMissing.length > 0 ? (
                      <p className="warn">Skipped (missing): {state.extrasMissing.join(", ")}</p>
                    ) : null}
                    {state.missing.length > 0 ? (
                      <p className="warn">Missing: {state.missing.join(", ")}</p>
                    ) : null}
                  </>
                )}
              </div>
              <footer className="option-foot">
                <button
                  type="button"
                  className={`pick-button${picked ? " is-on" : ""}`}
                  aria-pressed={picked}
                  onClick={() => onPick(picked ? null : option)}
                >
                  {picked ? "Picked" : "Pick"}
                </button>
              </footer>
            </article>
          );
        })}
        <article className={`option-card sound-card${active === REFERENCE_OPTION ? " is-active" : ""}`}>
          <button type="button" className="sound-select" onClick={() => setActive(REFERENCE_OPTION)}>
            <span className="key-hint">0</span>
            <span className="option-text">
              <h3>{manifest.referenceSound.name}</h3>
              {active === REFERENCE_OPTION
                ? <span className="listening">{playing ? "Playing" : "Selected"}</span>
                : null}
            </span>
          </button>
          <div className="sound-body">
            <p>The rifle shot the game plays today, for comparison. One file, no tail, no far version.</p>
            {referenceReady !== false ? null : <p className="warn">Could not load {manifest.referenceSound.url}</p>}
          </div>
        </article>
      </div>
    </section>
  );
}
