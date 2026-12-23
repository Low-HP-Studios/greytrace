import { useEffect, useRef } from "react";
import { getPlainSwatchStyle } from "../menu/finish-swatch";
import {
  getLoadoutFinish,
  getWeapon,
  PRIMARY_WEAPON_IDS,
  SIDEARM_WEAPON_IDS,
  WEAPON_CLASS_LABELS,
  type WeaponId,
  type WeaponLoadout,
  withLoadoutFinish,
} from "../weapons/catalog";
import { type FinishId, getFinish, WEAPON_FINISHES } from "../weapons/finishes/catalog";
import type { FireMode } from "../weapons/gun-rules";
import "./gun-picker.css";

/**
 * In-range gun picker (B in the playground): every primary and every
 * sidearm as one grid. A pick swaps that slot at once (GameRoot saves it the
 * same way the menu's loadout does); the picker stays open so both slots can
 * be changed. Under each slot are the finishes of its equipped gun, shown on
 * the gun at once. B or Esc closes it and gameplay takes the pointer back.
 *
 * Keyboard: arrow keys move between cards by position, Enter or Space picks,
 * Tab works as usual. Mouse: click a card.
 */

const FIRE_MODE_SHORT: Record<FireMode, string> = {
  auto: "Auto",
  semi: "Semi",
  burst: "Burst",
  bolt: "Bolt",
};

type Direction = "left" | "right" | "up" | "down";

const ARROWS: Record<string, Direction> = {
  ArrowLeft: "left",
  ArrowRight: "right",
  ArrowUp: "up",
  ArrowDown: "down",
};

/** The card nearest to `from` in a direction (by on-screen position). */
function findNeighbour(cards: HTMLButtonElement[], from: HTMLButtonElement, direction: Direction) {
  const a = from.getBoundingClientRect();
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  let best: HTMLButtonElement | null = null;
  let bestScore = Number.POSITIVE_INFINITY;
  for (const card of cards) {
    if (card === from) continue;
    const b = card.getBoundingClientRect();
    const dx = b.left + b.width / 2 - ax;
    const dy = b.top + b.height / 2 - ay;
    const along = direction === "left" ? -dx : direction === "right" ? dx : direction === "up" ? -dy : dy;
    const across = direction === "left" || direction === "right" ? Math.abs(dy) : Math.abs(dx);
    if (along <= 1) continue;
    // Prefer cards straight ahead over ones off to the side.
    const score = along + across * 2.5;
    if (score < bestScore) {
      bestScore = score;
      best = card;
    }
  }
  return best;
}

function GunCard({
  id,
  equipped,
  onPick,
}: {
  id: WeaponId;
  equipped: boolean;
  onPick: (id: WeaponId) => void;
}) {
  const weapon = getWeapon(id);
  return (
    <button
      type="button"
      role="radio"
      aria-checked={equipped}
      data-gun={id}
      className={`gt-picker-card${equipped ? " is-equipped" : ""}`}
      onClick={() => onPick(id)}
    >
      <span className="gt-picker-class">{WEAPON_CLASS_LABELS[weapon.class]}</span>
      <span className="gt-picker-name">{weapon.name}</span>
      <span className="gt-picker-meta">
        {FIRE_MODE_SHORT[weapon.fireMode]} · {weapon.magazine} rds
      </span>
    </button>
  );
}

/** Finishes of an equipped gun: flat colour chips, nothing is drawn in play. */
function FinishRow({
  weapon,
  finish,
  onPick,
}: {
  weapon: WeaponId;
  finish: FinishId;
  onPick: (finish: FinishId) => void;
}) {
  return (
    <div className="gt-picker-finishes">
      <p className="gt-picker-finish-label">
        Finish <span>{getFinish(finish).name}</span>
      </p>
      <div className="gt-picker-finish-row" role="radiogroup" aria-label={`${getWeapon(weapon).name} finish`}>
        {WEAPON_FINISHES.map((entry) => (
          <button
            key={entry.id}
            type="button"
            role="radio"
            aria-checked={entry.id === finish}
            aria-label={entry.name}
            title={entry.name}
            className={`gt-picker-finish${entry.id === finish ? " is-equipped" : ""}`}
            style={getPlainSwatchStyle(entry)}
            onClick={() => onPick(entry.id)}
          />
        ))}
      </div>
    </div>
  );
}

export function GunPicker({
  loadout,
  onLoadoutChange,
  onClose,
}: {
  loadout: WeaponLoadout;
  onLoadoutChange: (next: WeaponLoadout) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Focus the equipped primary on open.
  useEffect(() => {
    const root = rootRef.current;
    const card = root?.querySelector<HTMLButtonElement>(`[data-gun="${loadout.primary}"]`);
    card?.focus({ preventScroll: true });
    // Only on open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // B closes; arrows move. Capture phase, so the playground's own B (open
  // the picker) never sees it. Esc also closes it: session.ts owns that key.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "KeyB") {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) onCloseRef.current();
        return;
      }
      const direction = ARROWS[event.code];
      const root = rootRef.current;
      if (!direction || !root) return;
      event.preventDefault();
      event.stopPropagation();
      const cards = Array.from(root.querySelectorAll<HTMLButtonElement>(".gt-picker-card, .gt-picker-finish"));
      const active = document.activeElement;
      const from = cards.find((card) => card === active);
      const next = from ? findNeighbour(cards, from, direction) : cards[0];
      next?.focus({ preventScroll: true });
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  const pick = (id: WeaponId) => {
    const slot = getWeapon(id).slot;
    if (loadout[slot] !== id) onLoadoutChange({ ...loadout, [slot]: id });
  };

  const finishRow = (id: WeaponId) => (
    <FinishRow
      weapon={id}
      finish={getLoadoutFinish(loadout, id)}
      onPick={(finish) => onLoadoutChange(withLoadoutFinish(loadout, id, finish))}
    />
  );

  return (
    <div className="gt-picker-backdrop" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={rootRef}
        className="gt-picker"
        role="dialog"
        aria-modal="true"
        aria-labelledby="gt-picker-title"
      >
        <header className="gt-picker-head">
          <h2 id="gt-picker-title" className="gt-picker-title">Loadout</h2>
          <p className="gt-picker-hint">
            Pick to swap now <span aria-hidden="true">·</span> <kbd>B</kbd> or <kbd>Esc</kbd> to close
          </p>
        </header>
        <div className="gt-picker-body">
          <section className="gt-picker-slot" aria-labelledby="gt-picker-primary">
            <h3 id="gt-picker-primary" className="gt-picker-slot-title">
              Primary <span>{getWeapon(loadout.primary).name}</span>
            </h3>
            <div className="gt-picker-grid gt-picker-grid--primary" role="radiogroup" aria-labelledby="gt-picker-primary">
              {PRIMARY_WEAPON_IDS.map((id) => (
                <GunCard key={id} id={id} equipped={loadout.primary === id} onPick={pick} />
              ))}
            </div>
            {finishRow(loadout.primary)}
          </section>
          <section className="gt-picker-slot" aria-labelledby="gt-picker-sidearm">
            <h3 id="gt-picker-sidearm" className="gt-picker-slot-title">
              Sidearm <span>{getWeapon(loadout.sidearm).name}</span>
            </h3>
            <div className="gt-picker-grid gt-picker-grid--sidearm" role="radiogroup" aria-labelledby="gt-picker-sidearm">
              {SIDEARM_WEAPON_IDS.map((id) => (
                <GunCard key={id} id={id} equipped={loadout.sidearm === id} onPick={pick} />
              ))}
            </div>
            {finishRow(loadout.sidearm)}
          </section>
        </div>
      </div>
    </div>
  );
}
