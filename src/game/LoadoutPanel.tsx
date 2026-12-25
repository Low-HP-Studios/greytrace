import { useState } from "react";
import { describeGun } from "./hud/rack/gun-facts";
import { FinishPicker } from "./menu/FinishPicker";
import { GunPreview } from "./menu/GunPreview";
import { SuitPicker } from "./menu/SuitPicker";
import type { SuitChoice } from "./suits/catalog";
import {
  getLoadoutFinish,
  getWeapon,
  hitsToKill,
  PRIMARY_WEAPON_IDS,
  SIDEARM_WEAPON_IDS,
  WEAPON_CLASS_LABELS,
  type WeaponId,
  type WeaponLoadout,
  withLoadoutFinish,
} from "./weapons/catalog";
import { getLoadoutSight, withLoadoutSight } from "./weapons/sight-choice";
import { damageAt, farDistance } from "./weapons/gun-rules";

type LoadoutPanelProps = {
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  selectedCharacterId: string;
  onCharacterSelect: (characterId: string) => void;
  suit: SuitChoice;
  onSuitChange: (next: SuitChoice) => void;
};

function WeaponSlot({
  title,
  ids,
  equipped,
  shown,
  onPick,
  onPreview,
}: {
  title: string;
  ids: readonly WeaponId[];
  equipped: WeaponId;
  shown: WeaponId;
  onPick: (id: WeaponId) => void;
  onPreview: (id: WeaponId | null) => void;
}) {
  const headingId = `gt-slot-${title.toLowerCase()}`;
  return (
    <section className="gt-slot" aria-labelledby={headingId}>
      <header className="gt-slot-head">
        <h2 id={headingId} className="gt-slot-title">{title}</h2>
        <span className="gt-slot-equipped">{getWeapon(equipped).name} equipped</span>
      </header>
      <div
        className="gt-gun-grid"
        role="radiogroup"
        aria-labelledby={headingId}
        onPointerLeave={() => onPreview(null)}
      >
        {ids.map((id) => {
          const weapon = getWeapon(id);
          const isEquipped = equipped === id;
          return (
            <button
              key={id}
              type="button"
              role="radio"
              aria-checked={isEquipped}
              className={`gt-gun-card${isEquipped ? " is-equipped" : ""}${
                shown === id ? " is-shown" : ""
              }`}
              onClick={() => onPick(id)}
              onPointerEnter={() => onPreview(id)}
              onFocus={() => onPreview(id)}
              onBlur={() => onPreview(null)}
            >
              <span className="gt-gun-class">{WEAPON_CLASS_LABELS[weapon.class]}</span>
              <span className="gt-display gt-gun-name">{weapon.name}</span>
              <span className="gt-gun-range">Best {weapon.bestRange[0]} to {weapon.bestRange[1]} m</span>
            </button>
          );
        })}
      </div>
    </section>
  );
}

export function LoadoutPanel({
  loadout,
  onLoadoutChange,
  selectedCharacterId,
  onCharacterSelect,
  suit,
  onSuitChange,
}: LoadoutPanelProps) {
  const [focusedId, setFocusedId] = useState<WeaponId>(loadout.primary);
  const [previewId, setPreviewId] = useState<WeaponId | null>(null);
  const shownId = previewId ?? focusedId;
  const shown = getWeapon(shownId);
  const isEquipped = loadout[shown.slot] === shownId;

  const pick = (id: WeaponId) => {
    setFocusedId(id);
    const slot = getWeapon(id).slot;
    if (loadout[slot] !== id) {
      onLoadoutChange({ ...loadout, [slot]: id });
    }
  };

  const farFrom = farDistance(shown);
  const damageRows = (Number.isFinite(farFrom)
    ? [{ label: `Up to ${farFrom} m`, distance: 0 }, { label: `Past ${farFrom} m`, distance: farFrom + 1 }]
    : [{ label: "Any range", distance: 0 }])
    .map(({ label, distance }) => ({
      label,
      head: Math.round(damageAt(shown, "head", distance)),
      body: damageAt(shown, "body", distance),
    }));

  return (
    <div className="gt-loadout">
      <div className="gt-loadout-lists">
        <WeaponSlot
          title="Primary"
          ids={PRIMARY_WEAPON_IDS}
          equipped={loadout.primary}
          shown={shownId}
          onPick={pick}
          onPreview={setPreviewId}
        />
        <WeaponSlot
          title="Sidearm"
          ids={SIDEARM_WEAPON_IDS}
          equipped={loadout.sidearm}
          shown={shownId}
          onPick={pick}
          onPreview={setPreviewId}
        />
        <FinishPicker
          weapon={focusedId}
          finish={getLoadoutFinish(loadout, focusedId)}
          sight={getLoadoutSight(loadout, focusedId)}
          onPick={(finish) => onLoadoutChange(withLoadoutFinish(loadout, focusedId, finish))}
          onSightPick={(sight) => onLoadoutChange(withLoadoutSight(loadout, focusedId, sight))}
        />
        <SuitPicker
          characterId={selectedCharacterId}
          suit={suit}
          onCharacterPick={onCharacterSelect}
          onSuitPick={onSuitChange}
        />
      </div>

      <aside className="gt-gun-detail" aria-label={`${shown.name} details`}>
        {/* Both slots side by side; the one being looked at shows the hovered gun. */}
        <div className="gt-loadout-previews">
          {(["primary", "sidearm"] as const).map((slot) => {
            const id = shown.slot === slot ? shownId : loadout[slot];
            return (
              <div
                key={slot}
                className={`gt-loadout-preview${shown.slot === slot ? " is-shown" : ""}`}
              >
                <GunPreview
                  id={id}
                  finish={getLoadoutFinish(loadout, id)}
                  sight={getLoadoutSight(loadout, id)}
                />
                <span className="gt-loadout-preview-label">
                  <span>{slot === "primary" ? "Primary" : "Sidearm"}</span>
                  <strong>{getWeapon(id).name}</strong>
                </span>
              </div>
            );
          })}
        </div>
        <div aria-live="polite">
          <p className="gt-gun-detail-class">{describeGun(shownId)}</p>
          <h2 key={shownId} className="gt-display gt-gun-detail-name">{shown.name}</h2>
          <p className="gt-gun-detail-job">{shown.job}.</p>
        </div>

        <div className="gt-fact-row">
          <div className="gt-fact">
            <span>Best range</span>
            <strong>{shown.bestRange[0]} to {shown.bestRange[1]} m</strong>
          </div>
          <div className="gt-fact">
            <span>Hits to kill</span>
            <strong>
              {shown.pellets
                ? `${hitsToKill(shownId, "body", 0)} up close`
                : `${hitsToKill(shownId, "body", 0)} body, ${hitsToKill(shownId, "head", 0)} head`}
            </strong>
          </div>
          <div className="gt-fact">
            <span>Rounds</span>
            <strong>{shown.magazine}</strong>
          </div>
        </div>

        <table className="gt-damage-table">
          <caption>Damage{shown.pellets ? ` per pellet, ${shown.pellets.length} pellets` : ""}</caption>
          <thead>
            <tr>
              <th scope="col">Range</th>
              <th scope="col">Head</th>
              <th scope="col">Body</th>
            </tr>
          </thead>
          <tbody>
            {damageRows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.head}</td>
                <td>{row.body}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="gt-gun-detail-foot">
          {isEquipped ? (
            <span className="gt-equipped-flag">Equipped as {shown.slot}</span>
          ) : (
            <span className="gt-equip-hint">
              Select to replace {getWeapon(loadout[shown.slot]).name}
            </span>
          )}
        </div>
      </aside>
    </div>
  );
}
