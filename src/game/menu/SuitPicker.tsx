import { type CSSProperties, type KeyboardEvent, useEffect, useState } from "react";
import { CHARACTER_REGISTRY, getCharacterById } from "../characters";
import {
  getSuitColors,
  getSuitPattern,
  SUIT_COLORS,
  SUIT_PATTERNS,
  type SuitChoice,
  type SuitColors,
} from "../suits/catalog";
import { getSuitPicture, getSuitSwatches, getSuitSwatchStyle } from "./suit-pictures";

function describe({ pattern, color }: SuitChoice): string {
  const { name } = getSuitPattern(pattern);
  return pattern === "none" ? name : `${name}, ${getSuitColors(color).name}`;
}

function getColorStyle({ main, panel, accent }: SuitColors): CSSProperties {
  return {
    backgroundImage: `linear-gradient(115deg, ${main} 0 56%, ${accent} 56% 62%, ${panel} 62% 100%)`,
  };
}

/** One Tab stop for a radio group, arrows to move and pick. */
function stepOnArrow<T extends { id: string }>(
  event: KeyboardEvent<HTMLElement>,
  options: readonly T[],
  current: string,
  pick: (option: T) => void,
) {
  const by = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
  if (!by) return;
  event.preventDefault();
  const at = options.findIndex(({ id }) => id === current);
  const next = options[(at + by + options.length) % options.length];
  pick(next);
  event.currentTarget.querySelector<HTMLButtonElement>(`[data-option="${next.id}"]`)?.focus();
}

/** A picture of the chosen body in its suit, and the body, suit and colour to choose from. */
export function SuitPicker({
  characterId,
  suit,
  onCharacterPick,
  onSuitPick,
}: {
  characterId: string;
  suit: SuitChoice;
  onCharacterPick: (characterId: string) => void;
  onSuitPick: (suit: SuitChoice) => void;
}) {
  const [hovered, setHovered] = useState<SuitChoice | null>(null);
  const [picture, setPicture] = useState<{ key: string; url: string | null; alt: string } | null>(null);
  const [sheet, setSheet] = useState<{ key: string; url: string | null } | null>(null);
  const { pattern, color } = hovered ?? suit;
  const shownKey = `${characterId}|${pattern}|${color}`;
  const sheetKey = `${characterId}|${suit.color}`;

  useEffect(() => {
    let cancelled = false;
    const alt = `${getCharacterById(characterId).displayName} body, front and back: ${describe({ pattern, color })}`;
    void getSuitPicture(characterId, { pattern, color }).then((url) => {
      if (!cancelled) setPicture({ key: `${characterId}|${pattern}|${color}`, url, alt });
    });
    return () => {
      cancelled = true;
    };
  }, [characterId, color, pattern]);

  useEffect(() => {
    let cancelled = false;
    void getSuitSwatches(characterId, suit.color).then((url) => {
      if (!cancelled) setSheet({ key: `${characterId}|${suit.color}`, url });
    });
    return () => {
      cancelled = true;
    };
  }, [characterId, suit.color]);

  // A colour alone says nothing: with no suit on, picking one puts on the plain suit.
  const inColor = (id: SuitColors["id"]): SuitChoice => ({
    pattern: suit.pattern === "none" ? "drill" : suit.pattern,
    color: id,
  });
  const pick = (next: SuitChoice) => {
    setHovered(null);
    onSuitPick(next);
  };

  return (
    <section className="gt-slot" aria-labelledby="gt-slot-character">
      <header className="gt-slot-head">
        <h2 id="gt-slot-character" className="gt-slot-title">Character</h2>
        <span className="gt-slot-equipped">
          {getCharacterById(characterId).displayName}: {describe(suit)}
        </span>
      </header>
      <div className="gt-suit">
        <div className="gt-finish-stage gt-suit-stage">
          <div className={`gt-suit-picture${picture?.key === shownKey ? "" : " is-loading"}`}>
            {picture?.url ? <img src={picture.url} alt={picture.alt} draggable={false} /> : null}
          </div>
          <p className="gt-finish-text">
            <strong>{describe({ pattern, color })}</strong>
            <span>{getSuitPattern(pattern).description}</span>
          </p>
        </div>

        <div className="gt-suit-options" onPointerLeave={() => setHovered(null)}>
          <div className="gt-chip-row" role="radiogroup" aria-label="Body">
            {CHARACTER_REGISTRY.map(({ id, displayName }) => (
              <button
                key={id}
                type="button"
                role="radio"
                aria-checked={id === characterId}
                className={`gt-chip${id === characterId ? " is-active" : ""}`}
                onClick={() => onCharacterPick(id)}
              >
                {displayName}
              </button>
            ))}
          </div>

          <h3 id="gt-suit-pattern" className="gt-suit-label">Suit</h3>
          <div
            className="gt-suit-grid"
            role="radiogroup"
            aria-labelledby="gt-suit-pattern"
            onKeyDown={(event) =>
              stepOnArrow(event, SUIT_PATTERNS, suit.pattern, ({ id }) => pick({ ...suit, pattern: id }))}
          >
            {SUIT_PATTERNS.map(({ id, name }) => {
              const picked = id === suit.pattern;
              return (
                <button
                  key={id}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  tabIndex={picked ? 0 : -1}
                  data-option={id}
                  className={`gt-finish-swatch${picked ? " is-picked" : ""}`}
                  onClick={() => pick({ ...suit, pattern: id })}
                  onPointerEnter={() => setHovered({ ...suit, pattern: id })}
                >
                  <span
                    className="gt-finish-chip"
                    style={sheet?.key === sheetKey && sheet.url ? getSuitSwatchStyle(sheet.url, id) : undefined}
                    aria-hidden="true"
                  />
                  <span className="gt-finish-name">{name}</span>
                </button>
              );
            })}
          </div>

          <h3 id="gt-suit-color" className="gt-suit-label">Colour</h3>
          <div
            className="gt-suit-grid"
            role="radiogroup"
            aria-labelledby="gt-suit-color"
            onKeyDown={(event) => stepOnArrow(event, SUIT_COLORS, suit.color, ({ id }) => pick(inColor(id)))}
          >
            {SUIT_COLORS.map((colors) => {
              const picked = suit.pattern !== "none" && colors.id === suit.color;
              return (
                <button
                  key={colors.id}
                  type="button"
                  role="radio"
                  aria-checked={picked}
                  tabIndex={colors.id === suit.color ? 0 : -1}
                  data-option={colors.id}
                  className={`gt-finish-swatch gt-suit-color${picked ? " is-picked" : ""}`}
                  onClick={() => pick(inColor(colors.id))}
                  onPointerEnter={() => setHovered(inColor(colors.id))}
                >
                  <span className="gt-finish-chip" style={getColorStyle(colors)} aria-hidden="true" />
                  <span className="gt-finish-name">{colors.name}</span>
                </button>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
