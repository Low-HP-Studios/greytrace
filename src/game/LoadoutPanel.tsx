import { useState } from "react";
import {
  getWeapon,
  PRIMARY_WEAPON_IDS,
  SIDEARM_WEAPON_IDS,
  WEAPON_CLASS_LABELS,
  weaponRpm,
  type FireMode,
  type WeaponId,
  type WeaponLoadout,
} from "./weapons/catalog";

type LoadoutPanelProps = {
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
};

const FIRE_MODE_LABELS: Record<FireMode, string> = {
  auto: "Full-auto",
  semi: "Semi-auto",
  burst: "Burst",
  bolt: "Bolt-action",
};

function formatRange(upTo: number) {
  return Number.isFinite(upTo) ? `0–${upTo} m` : "Any range";
}

function WeaponGroup({
  title,
  ids,
  equipped,
  onPick,
}: {
  title: string;
  ids: readonly WeaponId[];
  equipped: WeaponId;
  onPick: (id: WeaponId) => void;
}) {
  return (
    <>
      <div className="lobby-collection-list-header-v2">
        <h2>{title}</h2>
        <span className="lobby-collection-count-v2">{ids.length}</span>
      </div>
      <div className="lobby-collection-grid-v2 loadout-grid">
        {ids.map((id) => {
          const weapon = getWeapon(id);
          const isEquipped = equipped === id;
          return (
            <button
              key={id}
              type="button"
              className={`lobby-char-card-v2 loadout-card ${isEquipped ? "equipped" : ""}`.trim()}
              onClick={() => onPick(id)}
              aria-pressed={isEquipped}
            >
              <span className="loadout-card-name">{weapon.name}</span>
              <span className="loadout-card-meta">
                {isEquipped ? "Equipped" : WEAPON_CLASS_LABELS[weapon.class]}
              </span>
            </button>
          );
        })}
      </div>
    </>
  );
}

export function LoadoutPanel({ loadout, onLoadoutChange }: LoadoutPanelProps) {
  const [focusedId, setFocusedId] = useState<WeaponId>(loadout.primary);
  const focused = getWeapon(focusedId);
  const firstStep = focused.damage[0];

  const pick = (id: WeaponId) => {
    setFocusedId(id);
    const slot = getWeapon(id).slot;
    if (loadout[slot] !== id) {
      onLoadoutChange({ ...loadout, [slot]: id });
    }
  };

  return (
    <div className="lobby-collection-v2 lobby-collection-v3 loadout-panel">
      <div className="lobby-collection-list-v2 lobby-panel-v3 loadout-list">
        <WeaponGroup
          title="Primary"
          ids={PRIMARY_WEAPON_IDS}
          equipped={loadout.primary}
          onPick={pick}
        />
        <WeaponGroup
          title="Sidearm"
          ids={SIDEARM_WEAPON_IDS}
          equipped={loadout.sidearm}
          onPick={pick}
        />
      </div>
      <section className="lobby-panel-v3 lobby-character-dossier-v3">
        <span className="lobby-section-label-v3">
          {WEAPON_CLASS_LABELS[focused.class]} · {focused.slot === "primary" ? "Primary" : "Sidearm"}
        </span>
        <h2 className="lobby-character-title-v3">{focused.name}</h2>
        <p className="lobby-character-copy-v3">
          Trains {focused.trains.toLowerCase()}. Placeholder model until the gun is modelled.
        </p>
        <div className="lobby-character-facts-v3">
          <article className="lobby-meta-card-v3">
            <span>Fire</span>
            <strong>{FIRE_MODE_LABELS[focused.fireMode]}</strong>
          </article>
          <article className="lobby-meta-card-v3">
            <span>Rate</span>
            <strong>{weaponRpm(focused)} rpm</strong>
          </article>
          <article className="lobby-meta-card-v3">
            <span>Magazine</span>
            <strong>{focused.magazine}</strong>
          </article>
          <article className="lobby-meta-card-v3">
            <span>Head{focused.pellets ? " ×pellet" : ""}</span>
            <strong>{firstStep.head}</strong>
          </article>
          <article className="lobby-meta-card-v3">
            <span>Body</span>
            <strong>{firstStep.body}</strong>
          </article>
          <article className="lobby-meta-card-v3">
            <span>Range</span>
            <strong>{formatRange(firstStep.upTo)}</strong>
          </article>
        </div>
      </section>
    </div>
  );
}
