import { useEffect, useRef, useState } from "react";
import { getWeapon, type WeaponId } from "../weapons/catalog";
import {
  type FinishId,
  getFinish,
  WEAPON_FINISHES,
} from "../weapons/finishes/catalog";
import { getPlainSwatchStyle } from "./finish-swatch";
import { GunPreview } from "./GunPreview";
import { getFinishSwatches, getSwatchStyle } from "./gun-thumbnails";

/**
 * The finishes of one gun: a large picture of it and a close-up swatch per
 * finish. Pointing at a swatch shows it on the gun; picking it keeps it.
 */
export function FinishPicker({
  weapon,
  finish,
  onPick,
}: {
  weapon: WeaponId;
  finish: FinishId;
  onPick: (finish: FinishId) => void;
}) {
  const [hovered, setHovered] = useState<FinishId | null>(null);
  const [sheet, setSheet] = useState<{ weapon: WeaponId; url: string | null } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const shown = getFinish(hovered ?? finish);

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
        <h2 id="gt-slot-finish" className="gt-slot-title">Finish</h2>
        <span className="gt-slot-equipped">{getWeapon(weapon).name}: {getFinish(finish).name}</span>
      </header>
      <div className="gt-finish">
        <div className="gt-finish-stage">
          <GunPreview id={weapon} finish={shown.id} />
          <p className="gt-finish-text">
            <strong>{shown.name}</strong>
            <span>{shown.description}</span>
          </p>
        </div>
        <div
          ref={gridRef}
          className="gt-finish-grid"
          role="radiogroup"
          aria-labelledby="gt-slot-finish"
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
      </div>
    </section>
  );
}
