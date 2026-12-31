import { useLowGlass } from "../phone/low-glass";
import { bestOf, getRecord, wasReset } from "../career/career-data";
import { count, usualScore } from "../career/career-numbers";
import { useCareer } from "../career/career-store";
import { DeviceSwitch } from "../career/DeviceSwitch";
import { useShownDevice } from "../career/shown-device";
import { assistNote } from "../input/device-words";
import { StillGun } from "../menu/StillGun";
import { getModeForMap } from "../menu/menu-modes";
import { stepOnArrow } from "../menu/step-on-arrow";
import { ClosedPlay } from "../phone/closed-play";
import { useIsPlayClosed } from "../phone/play-closed";
import { getLoadoutFinish, getWeapon, type WeaponLoadout } from "../weapons/catalog";
import { getLoadoutSight } from "../weapons/sight-choice";
import { type ChallengeId, CHALLENGES, getChallenge, RUN_SECONDS } from "./challenges";
import { ScoreBars } from "./ScoreBars";
import "../menu/challenges.css";

export type LoadoutPlace = "primary" | "sidearm";
export type ChallengePick = { challenge: ChallengeId; place: LoadoutPlace };

const GUN_PLACES: readonly { id: LoadoutPlace }[] = [{ id: "primary" }, { id: "sidearm" }];

export function ChallengesPage({ loadout, pick, onPick, onStart }: {
  loadout: WeaponLoadout;
  /** Kept outside: the page is gone while a run is on. */
  pick: ChallengePick;
  onPick: (pick: ChallengePick) => void;
  onStart: () => void;
}) {
  const { device, devices, setDevice } = useShownDevice();
  const { data } = useCareer(device);
  const challenge = getChallenge(pick.challenge);
  const record = getRecord(data, challenge.id, device);
  const runs = record?.guns[loadout[pick.place]];
  const usual = usualScore(runs);
  const isClosed = useIsPlayClosed();
  const isLowGlass = useLowGlass();

  return (
    <section className="gt-ch" aria-labelledby="gt-ch-title">
      <div className="gt-ch-main">
        <div className="gt-ch-head">
          <h1 id="gt-ch-title" className="gt-display">Challenges</h1>
          <DeviceSwitch device={device} devices={devices} onPick={setDevice} />
        </div>
        <p>
          {RUN_SECONDS} seconds each. Your score is your kills times your accuracy, so a missed shot costs you.
        </p>
        <div
          className="gt-ch-list"
          role="radiogroup"
          aria-label="Challenge"
          onKeyDown={(event) =>
            stepOnArrow(event, CHALLENGES, challenge.id, ({ id }) => onPick({ ...pick, challenge: id }))}
        >
          {CHALLENGES.map(({ id, name, what, task }) => {
            const best = bestOf(getRecord(data, id, device));
            const picked = id === challenge.id;
            return (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={picked}
                tabIndex={picked ? 0 : -1}
                data-option={id}
                className={`gt-ch-row${picked ? " is-picked" : ""}`}
                onClick={() => onPick({ ...pick, challenge: id })}
                onDoubleClick={isClosed ? undefined : onStart}
              >
                <span className="gt-display gt-ch-row-name">{name}</span>
                <span className="gt-ch-row-what">{what}</span>
                {isLowGlass ? <span className="gt-ch-row-what is-short">{task}</span> : null}
                <span className="gt-ch-row-best">
                  <b className="gt-display">{best ? count(best.run.score) : "--"}</b>
                  <span>{best ? getWeapon(best.gun).name : wasReset(data, id, device) ? "Score reset" : "No runs yet"}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="gt-ch-panel">
        <p className="gt-ch-meta">{getModeForMap(challenge.area).name}, {RUN_SECONDS} seconds</p>
        <h2 className="gt-display">{challenge.name}</h2>
        <ul className="gt-ch-how">
          <li>Stay behind the line. The run ends if you leave it.</li>
          <li>You keep one gun for the whole run.</li>
          <li>Pausing starts the run over.</li>
        </ul>

        <p className="gt-ch-label" id="gt-ch-guns">Your gun for this run, each has its own best</p>
        <div
          className="gt-ch-guns"
          role="radiogroup"
          aria-labelledby="gt-ch-guns"
          onKeyDown={(event) => stepOnArrow(event, GUN_PLACES, pick.place, ({ id }) => onPick({ ...pick, place: id }))}
        >
          {GUN_PLACES.map(({ id: place }) => {
            const id = loadout[place];
            const best = record?.guns[id]?.best;
            const picked = place === pick.place;
            return (
              <button
                key={place}
                type="button"
                role="radio"
                aria-checked={picked}
                tabIndex={picked ? 0 : -1}
                data-option={place}
                className={`gt-ch-gun${picked ? " is-picked" : ""}`}
                onClick={() => onPick({ ...pick, place })}
              >
                <span className="gt-ch-picture">
                  <StillGun id={id} finish={getLoadoutFinish(loadout, id)} sight={getLoadoutSight(loadout, id)} className="gt-ch-still" />
                </span>
                <b className="gt-display">{getWeapon(id).name}</b>
                <span>{best ? `Best ${count(best.score)}` : "No runs yet"}</span>
              </button>
            );
          })}
        </div>

        <div className="gt-ch-last">
          <ScoreBars scores={runs?.last ?? []} best={runs?.best.score ?? 0} />
          <p>
            {runs
              ? (
                <>
                  Best <b>{count(runs.best.score)}</b>{assistNote(runs.best.help)}
                  <br />
                  {usual === null ? `${runs.count} ${runs.count === 1 ? "run" : "runs"}` : <>Usual <b>{count(usual)}</b></>}
                </>
              )
              : wasReset(data, challenge.id, device)
              ? "The guns have changed, so your old scores no longer count"
              : "Your last 10 runs show here"}
          </p>
        </div>
        {isClosed ? <ClosedPlay /> : (
          <button type="button" className="gt-play gt-play--compact" onClick={onStart}>
            <span className="gt-play-label">Start</span>
            <span className="gt-play-detail">{runs ? `Beat ${count(runs.best.score)}` : "First run with this gun"}</span>
          </button>
        )}
      </div>
    </section>
  );
}
