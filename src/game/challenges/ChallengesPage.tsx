import { useRef, useState } from "react";
import { bestOf, getRecord, wasReset } from "../career/career-data";
import { count, usualScore } from "../career/career-numbers";
import { useCareer } from "../career/career-store";
import { whyNotCounted } from "../career/counting";
import { DeviceSwitch } from "../career/DeviceSwitch";
import { useShownDevice } from "../career/shown-device";
import { assistNote } from "../input/device-words";
import { BigButton } from "../menu/kit/Buttons";
import { PageHead } from "../menu/kit/Pieces";
import { getModeForMap } from "../menu/menu-modes";
import { stepOnArrow } from "../menu/step-on-arrow";
import { ClosedPlay } from "../phone/closed-play";
import { useIsPlayClosed } from "../phone/play-closed";
import { getWeapon, type WeaponId, type WeaponLoadout } from "../weapons/catalog";
import { type ChallengeId, CHALLENGES, getChallenge, RUN_SECONDS } from "./challenges";
import { RunGunList, RunGunPicture } from "./RunGun";
import { ScoreBars } from "./ScoreBars";
import "../menu/challenges.css";

export type LoadoutPlace = "primary" | "sidearm";
export type ChallengePick = { challenge: ChallengeId; place: LoadoutPlace };

/** The challenges with the best scores, the gun for the run, and Start. The hall stands behind it, on the right. */
export function ChallengesPage({ loadout, onLoadoutChange, pick, onPick, onStart }: {
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  /** Kept outside: the page is gone while a run is on. */
  pick: ChallengePick;
  onPick: (pick: ChallengePick) => void;
  onStart: () => void;
}) {
  const { device, devices, setDevice } = useShownDevice();
  const { data } = useCareer(device);
  const [showsGuns, setShowsGuns] = useState(false);
  const gunButtonRef = useRef<HTMLButtonElement>(null);
  const isClosed = useIsPlayClosed();
  const challenge = getChallenge(pick.challenge);
  const record = getRecord(data, challenge.id, device);
  const gun = loadout[pick.place];
  const gunName = getWeapon(gun).name;
  const runs = record?.guns[gun];
  const usual = usualScore(runs);
  const notCounted = whyNotCounted();

  const closeGuns = () => {
    setShowsGuns(false);
    gunButtonRef.current?.focus({ preventScroll: true });
  };
  /** It is the one he carries from now on, as if he had taken it in play: so all of it is ready when he presses Start. */
  const takeGun = (next: WeaponId) => {
    const { slot } = getWeapon(next);
    if (loadout[slot] !== next) onLoadoutChange({ ...loadout, [slot]: next });
    onPick({ ...pick, place: slot });
    closeGuns();
  };

  return (
    <section className={`gt-ch${showsGuns ? " shows-guns" : ""}`} aria-labelledby="gt-ch-title">
      <div className="gt-ch-head">
        <PageHead id="gt-ch-title" title="Challenges">{RUN_SECONDS} seconds each. Your score is kills times accuracy.</PageHead>
        <DeviceSwitch device={device} devices={devices} onPick={setDevice} />
      </div>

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
              className="gt-ch-row"
              onClick={() => onPick({ ...pick, challenge: id })}
              onDoubleClick={isClosed ? undefined : onStart}
            >
              <span>
                <b>{name}</b>
                <span className="gt-ch-what">{what}</span>
                <span className="gt-ch-what is-short">{task}</span>
              </span>
              <em className={best ? undefined : "is-none"}>
                {best ? count(best.run.score) : "None"}
                <small>
                  {best ? `Best, ${getWeapon(best.gun).name}` : wasReset(data, id, device) ? "Score reset" : "No run yet"}
                </small>
              </em>
            </button>
          );
        })}
      </div>

      {showsGuns
        ? <RunGunList gun={gun} loadout={loadout} record={record} onPick={takeGun} onClose={closeGuns} />
        : (
          <div className="gt-ch-facts">
            <h2 className="gt-display">{challenge.name}</h2>
            <p className="gt-ch-with">With the {gunName}</p>
            {runs ? <ScoreBars scores={runs.last} best={runs.best.score} /> : null}
            {runs
              ? (
                <dl>
                  <div><dt>Best{assistNote(runs.best.help)}</dt><dd>{count(runs.best.score)}</dd></div>
                  {usual === null ? null : <div><dt>Usual</dt><dd>{count(usual)}</dd></div>}
                  <div><dt>Runs</dt><dd>{count(runs.count)}</dd></div>
                </dl>
              )
              : (
                <p>
                  {wasReset(data, challenge.id, device)
                    ? "The guns have changed, so your old scores no longer count."
                    : "No run with this gun yet. Your last 10 show here."}
                </p>
              )}
            <ul>
              <li>{getModeForMap(challenge.area).name}. Stay behind the line, or the run ends.</li>
              <li>One gun for the whole run.</li>
              <li>A pause starts the run over.</li>
            </ul>
            {notCounted ? <p className="gt-ch-problem">Nothing counts right now: {notCounted}.</p> : null}
          </div>
        )}

      <div className="gt-ch-go">
        {isClosed ? <ClosedPlay /> : <BigButton size="go" label="Start" onClick={onStart} />}
        <button
          ref={gunButtonRef}
          type="button"
          className="gt-ch-gun"
          aria-expanded={showsGuns}
          // While the list is open it is the way out of it, too.
          onClick={() => showsGuns ? closeGuns() : setShowsGuns(true)}
        >
          <RunGunPicture gun={gun} loadout={loadout} />
          <span>
            <small>Your gun</small>
            <b>{gunName}</b>
            <small className="is-change">{showsGuns ? "Close the list" : "Change"}</small>
          </span>
        </button>
      </div>
    </section>
  );
}
