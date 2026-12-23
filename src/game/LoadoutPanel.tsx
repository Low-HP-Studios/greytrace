import { useState, type CSSProperties } from "react";
import { CHARACTER_REGISTRY, isCharacterSelectable } from "./characters";
import { FinishPicker } from "./menu/FinishPicker";
import { GunPreview } from "./menu/GunPreview";
import { getWeaponStats } from "./menu/weapon-stats";
import {
  getLoadoutFinish,
  getWeapon,
  PRIMARY_WEAPON_IDS,
  SIDEARM_WEAPON_IDS,
  WEAPON_CLASS_LABELS,
  type FireMode,
  type WeaponId,
  type WeaponLoadout,
  withLoadoutFinish,
} from "./weapons/catalog";

type LoadoutPanelProps = {
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  selectedCharacterId: string;
  onCharacterSelect: (characterId: string) => void;
};

const FIRE_MODE_LABELS: Record<FireMode, string> = {
  auto: "Full auto",
  semi: "Semi auto",
  burst: "Burst",
  bolt: "Bolt action",
};

function formatRangeStep(from: number, upTo: number) {
  if (!Number.isFinite(upTo)) {
    return from === 0 ? "Any range" : `${from} m +`;
  }
  return `${from}–${upTo} m`;
}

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
          const damage = getWeaponStats(id)[0];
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
              <span
                className="gt-gun-meter"
                style={{ "--amount": damage.amount } as CSSProperties}
                aria-hidden="true"
              />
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
}: LoadoutPanelProps) {
  const [focusedId, setFocusedId] = useState<WeaponId>(loadout.primary);
  const [previewId, setPreviewId] = useState<WeaponId | null>(null);
  const shownId = previewId ?? focusedId;
  const shown = getWeapon(shownId);
  const stats = getWeaponStats(shownId);
  const isEquipped = loadout[shown.slot] === shownId;

  const pick = (id: WeaponId) => {
    setFocusedId(id);
    const slot = getWeapon(id).slot;
    if (loadout[slot] !== id) {
      onLoadoutChange({ ...loadout, [slot]: id });
    }
  };

  let stepStart = 0;
  const damageRows = shown.damage.map((step) => {
    const row = { ...step, label: formatRangeStep(stepStart, step.upTo) };
    stepStart = step.upTo;
    return row;
  });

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
          onPick={(finish) => onLoadoutChange(withLoadoutFinish(loadout, focusedId, finish))}
        />
        {CHARACTER_REGISTRY.length > 1 ? (
          <section className="gt-slot" aria-labelledby="gt-slot-character">
            <header className="gt-slot-head">
              <h2 id="gt-slot-character" className="gt-slot-title">Character</h2>
            </header>
            <div className="gt-chip-row" role="radiogroup" aria-labelledby="gt-slot-character">
              {CHARACTER_REGISTRY.map((character) => {
                const active = character.id === selectedCharacterId;
                return (
                  <button
                    key={character.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={`gt-chip${active ? " is-active" : ""}`}
                    onClick={() => {
                      if (isCharacterSelectable(character.id)) {
                        onCharacterSelect(character.id);
                      }
                    }}
                  >
                    {character.displayName}
                  </button>
                );
              })}
            </div>
          </section>
        ) : null}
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
                <GunPreview id={id} finish={getLoadoutFinish(loadout, id)} />
                <span className="gt-loadout-preview-label">
                  <span>{slot === "primary" ? "Primary" : "Sidearm"}</span>
                  <strong>{getWeapon(id).name}</strong>
                </span>
              </div>
            );
          })}
        </div>
        <div aria-live="polite">
          <p className="gt-gun-detail-class">
            {WEAPON_CLASS_LABELS[shown.class]}, {shown.slot === "primary" ? "primary" : "sidearm"}
          </p>
          <h2 key={shownId} className="gt-display gt-gun-detail-name">{shown.name}</h2>
          <p className="gt-gun-detail-trains">Trains {shown.trains.toLowerCase()}.</p>
        </div>

        <dl className="gt-stat-list">
          {stats.map((stat) => (
            <div key={stat.id} className="gt-stat">
              <dt>{stat.label}</dt>
              <dd>
                <span
                  className="gt-stat-bar"
                  style={{ "--amount": stat.amount } as CSSProperties}
                  aria-hidden="true"
                />
                <span className="gt-stat-value">{stat.value}</span>
              </dd>
            </div>
          ))}
        </dl>

        <div className="gt-fact-row">
          <div className="gt-fact">
            <span>Fire mode</span>
            <strong>
              {FIRE_MODE_LABELS[shown.fireMode]}
              {shown.burst ? ` ×${shown.burst.count}` : ""}
            </strong>
          </div>
          <div className="gt-fact">
            <span>Magazine</span>
            <strong>{shown.magazine}</strong>
          </div>
          <div className="gt-fact">
            <span>Equip</span>
            <strong>{(shown.equipMs / 1000).toFixed(2)} s</strong>
          </div>
        </div>

        <table className="gt-damage-table">
          <caption>Damage{shown.pellets ? ` per pellet, ${shown.pellets} pellets` : ""}</caption>
          <thead>
            <tr>
              <th scope="col">Range</th>
              <th scope="col">Head</th>
              <th scope="col">Body</th>
              <th scope="col">Leg</th>
            </tr>
          </thead>
          <tbody>
            {damageRows.map((row) => (
              <tr key={row.label}>
                <th scope="row">{row.label}</th>
                <td>{row.head}</td>
                <td>{row.body}</td>
                <td>{row.leg}</td>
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
