import { useEffect, useRef, useState } from "react";
import { getWeapon, type WeaponId } from "../weapons/catalog";
import {
  type FinishId,
  getFinish,
  WEAPON_FINISHES,
} from "../weapons/finishes/catalog";
import { getSightChoices, SIGHT_NAMES, type SightId } from "../weapons/sight-choice";
import { getPlainSwatchStyle } from "./finish-swatch";
import { GunPreview } from "./GunPreview";
import { getFinishSwatches, getSwatchStyle } from "./gun-thumbnails";
import { stepOnArrow } from "./step-on-arrow";

/**
 * The finishes and sights of one gun: a large picture of it, a close-up swatch
 * per finish and a button per sight. Pointing at one shows it on the gun;
 * picking it keeps it. A gun with only one sight has no row for them.
 */
export function FinishPicker({
  weapon,
  finish,
  sight,
  onPick,
  onSightPick,
}: {
  weapon: WeaponId;
  finish: FinishId;
  sight: SightId;
  onPick: (finish: FinishId) => void;
  onSightPick: (sight: SightId) => void;
}) {
  const [hovered, setHovered] = useState<FinishId | null>(null);
  const [hoveredSight, setHoveredSight] = useState<SightId | null>(null);
  const [sheet, setSheet] = useState<{ weapon: WeaponId; url: string | null } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const shown = getFinish(hovered ?? finish);
  const sights = getSightChoices(weapon).map((id) => ({ id, name: SIGHT_NAMES[id] }));

  useEffect(() => {
    let cancelled = false;
    void getFinishSwatches(weapon).then((url) => {
      if (!cancelled) setSheet({ weapon, url });
    });
    return () => {
      cancelled = true;
    };
  }, [weapon]);

  // One Tab stop for the group, arrows to move and pick, as in any radio group.
  const step = (by: number) => {
    const at = WEAPON_FINISHES.findIndex((entry) => entry.id === finish);
    const next = WEAPON_FINISHES[(at + by + WEAPON_FINISHES.length) % WEAPON_FINISHES.length];
    onPick(next.id);
    gridRef.current?.querySelector<HTMLButtonElement>(`[data-finish="${next.id}"]`)?.focus();
  };

  return (
    <section className="gt-slot" aria-labelledby="gt-slot-finish">
      <header className="gt-slot-head">
        <h2 id="gt-slot-finish" className="gt-slot-title">{sights.length > 0 ? "Finish and sight" : "Finish"}</h2>
        <span className="gt-slot-equipped">
          {getWeapon(weapon).name}: {getFinish(finish).name}{sights.length > 0 ? `, ${SIGHT_NAMES[sight].toLowerCase()}` : ""}
        </span>
      </header>
      <div className="gt-finish">
        <div className="gt-finish-stage">
          <GunPreview id={weapon} finish={shown.id} sight={hoveredSight ?? sight} />
          <p className="gt-finish-text">
            <strong>{shown.name}</strong>
            <span>{shown.description}</span>
          </p>
        </div>
        <div className="gt-finish-options">
          <div
            ref={gridRef}
            className="gt-finish-grid"
            role="radiogroup"
            aria-label="Finish"
            onPointerLeave={() => setHovered(null)}
            onKeyDown={(event) => {
              const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
              if (!by) return;
              event.preventDefault();
              setHovered(null);
              step(by);
            }}
          >
            {WEAPON_FINISHES.map((entry) => {
              const picked = entry.id === finish;
              return (
                <button
                  key={entry.id}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  tabIndex={picked ? 0 : -1}
                  data-finish={entry.id}
                  className={`gt-finish-swatch${picked ? " is-picked" : ""}`}
                  onClick={() => onPick(entry.id)}
                  onPointerEnter={() => setHovered(entry.id)}
                >
                  <span
                    className="gt-finish-chip"
                    style={sheet?.weapon === weapon && sheet.url
                      ? getSwatchStyle(sheet.url, entry.id)
                      : getPlainSwatchStyle(entry)}
                    aria-hidden="true"
                  />
                  <span className="gt-finish-name">{entry.name}</span>
                </button>
              );
            })}
          </div>
          {sights.length > 0
            ? (
              <>
                <h3 id="gt-finish-sight" className="gt-suit-label">Sight</h3>
                <div
                  className="gt-chip-row"
                  role="radiogroup"
                  aria-labelledby="gt-finish-sight"
                  onPointerLeave={() => setHoveredSight(null)}
                  onKeyDown={(event) =>
                    stepOnArrow(event, sights, sight, ({ id }) => {
                      setHoveredSight(null);
                      onSightPick(id);
                    })}
                >
                  {sights.map(({ id, name }) => (
                    <button
                      key={id}
                      type="button"
                      role="radio"
                      aria-checked={id === sight}
                      tabIndex={id === sight ? 0 : -1}
                      data-option={id}
                      className={`gt-chip${id === sight ? " is-active" : ""}`}
                      onClick={() => onSightPick(id)}
                      onPointerEnter={() => setHoveredSight(id)}
                    >
                      {name}
                    </button>
                  ))}
                </div>
              </>
            )
            : null}
        </div>
      </div>
    </section>
  );
}
