import { useState } from "react";
import { WEAPON_CLASS_LABELS } from "../src/game/weapons/catalog";
import { manifest, resolveOptions, REVIEW_GUNS, useAssetFiles, useAssetJson } from "./data";
import { ModelSection } from "./ModelSection";
import { gunPick, usePicks, type SaveStatus } from "./picks";
import { SoundSection } from "./SoundSection";

const SAVE_LABELS: Record<SaveStatus, string> = {
  loading: "Loading picks",
  idle: "No changes",
  dirty: "Saving",
  saving: "Saving",
  saved: "Saved",
  error: "Not saved: is the dev server running?",
};

export function ReviewApp() {
  const { files, ready, offline } = useAssetFiles();
  const styles = resolveOptions(
    useAssetJson(files, manifest.styleDirection.infoFile),
    manifest.styleDirection.options,
    "Style",
  );
  const { picks, status, update, updateGun } = usePicks();
  const [gunId, setGunId] = useState(REVIEW_GUNS[0]?.id ?? "");
  const gun = REVIEW_GUNS.find((entry) => entry.id === gunId) ?? REVIEW_GUNS[0];

  if (!gun) {
    return <main className="review"><p>review/manifest.json lists no guns.</p></main>;
  }

  const pick = gunPick(picks, gun.id);
  const weapon = gun.weapon;
  const stats = weapon
    ? [
      WEAPON_CLASS_LABELS[weapon.class],
      `${weapon.fireMode === "auto" ? "full auto" : weapon.fireMode}`,
      `${weapon.fireIntervalMs} ms between ${weapon.burst ? "bursts" : "shots"}`,
      `${weapon.magazine} rounds`,
    ]
    : [gun.class, "not in the weapon catalog"];
  return (
    <main className="review">
      <header className="review-head">
        <div>
          <p className="eyebrow">Greytrace gun review</p>
          <h1>{manifest.title}</h1>
        </div>
        <p className={`save-status save-${status}`} role="status">{SAVE_LABELS[status]}</p>
      </header>

      {offline ? (
        <p className="banner">
          The dev server is not answering. Picks will not save and new assets will not appear.
        </p>
      ) : null}

      <nav className="gun-tabs" aria-label="Gun">
        {REVIEW_GUNS.map((entry) => {
          const entryPick = gunPick(picks, entry.id);
          return (
            <button
              key={entry.id}
              type="button"
              className={entry.id === gun.id ? "is-on" : ""}
              aria-pressed={entry.id === gun.id}
              onClick={() => setGunId(entry.id)}
            >
              <strong>{entry.name}</strong>
              <span>
                Model {entryPick.model?.toUpperCase() ?? "?"} · Sound{" "}
                {entryPick.sound?.toUpperCase() ?? "?"}
              </span>
            </button>
          );
        })}
        <p className="gun-stats">{stats.join(" · ")}</p>
      </nav>

      {ready ? (
        <>
          <ModelSection
            key={`model-${gun.id}`}
            gun={gun}
            files={files}
            pickedStyle={pick.model}
            pickedSight={pick.optic ?? null}
            onPickSight={(optic) => updateGun(gun.id, { optic })}
            onPick={(model) => updateGun(gun.id, { model })}
          />
          <SoundSection
            key={`sound-${gun.id}`}
            gun={gun}
            files={files}
            pickedOption={pick.sound}
            onPick={(sound) => updateGun(gun.id, { sound })}
          />
        </>
      ) : (
        <section className="panel"><p className="muted">Checking what has been built</p></section>
      )}

      <section className="panel">
        <header className="panel-head">
          <h2>{gun.name} picks</h2>
          <p>
            Model: {pick.model?.toUpperCase() ?? "none"} · Sound: {pick.sound?.toUpperCase() ?? "none"}
            {gun.sights.optics.length + (gun.sights.iron ? 1 : 0) > 1
              ? ` · Sight: ${pick.optic ?? "none"}`
              : ""}
          </p>
        </header>
        <label className="notes">
          <span>Notes on the {gun.name}</span>
          <textarea
            rows={3}
            value={pick.notes}
            placeholder="What to keep, what to change"
            onChange={(event) => updateGun(gun.id, { notes: event.target.value })}
          />
        </label>
      </section>

      <section className="panel">
        <header className="panel-head">
          <h2>Overall direction</h2>
          <p>The style every gun should follow from here on.</p>
        </header>
        <div className="direction">
          {styles.map((style) => {
            const picked = picks.styleDirection === style.id;
            return (
              <button
                key={style.id}
                type="button"
                className={`direction-option${picked ? " is-on" : ""}`}
                aria-pressed={picked}
                onClick={() =>
                  update((current) => ({
                    ...current,
                    styleDirection: picked ? null : style.id,
                  }))}
              >
                <strong>
                  <span className="option-letter">{style.id.toUpperCase()}</span>
                  {style.name}
                </strong>
                {style.description ? <span>{style.description}</span> : null}
              </button>
            );
          })}
        </div>
        <label className="notes">
          <span>Overall notes</span>
          <textarea
            rows={4}
            value={picks.overallNotes}
            placeholder="Mixes of styles, sound direction, anything for the next round"
            onChange={(event) =>
              update((current) => ({ ...current, overallNotes: event.target.value }))}
          />
        </label>
        <p className="muted">Saved to review/picks.json.</p>
      </section>
    </main>
  );
}
