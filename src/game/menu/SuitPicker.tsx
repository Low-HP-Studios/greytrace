import { type CSSProperties, useEffect, useState } from "react";
import { CHARACTER_REGISTRY, getCharacterById } from "../characters";
import {
  getOutfit,
  getSuitColors,
  getSuitPattern,
  OUTFITS,
  SUIT_COLORS,
  SUIT_PATTERNS,
  type SuitChoice,
  type SuitColors,
} from "../suits/catalog";
import { stepOnArrow } from "./step-on-arrow";
import { getOutfitCards, getSheetStyle, getSuitPicture, getSuitSwatches } from "./suit-pictures";

const BODIES = CHARACTER_REGISTRY.map(({ id, displayName }) => ({ id, name: displayName }));

/** The switch for the hat: what an outfit has on its head may be a hood. */
function hatOptions(name = "Hat") {
  return [{ id: "on", name: `${name} on` }, { id: "off", name: `${name} off` }];
}

/** The outfit's line for the loadout screen, without a hat that is off. */
function getLine({ outfit, pattern, hat }: SuitChoice): string {
  const { line, lineBare } = getOutfit(outfit);
  if (outfit === "fitted") return getSuitPattern(pattern).description;
  return hat ? line : lineBare ?? line;
}

function describe({ outfit, pattern, color }: SuitChoice): string {
  const { name } = getOutfit(outfit);
  return outfit === "none" ? name : `${name}, ${getSuitPattern(pattern).name}, ${getSuitColors(color).name}`;
}

function getColorStyle({ main, panel, accent }: SuitColors): CSSProperties {
  return {
    backgroundImage: `linear-gradient(115deg, ${main} 0 56%, ${accent} 56% 62%, ${panel} 62% 100%)`,
  };
}

/** `cardName`: a shorter name, where a card is too narrow for the whole one. */
type Option = { id: string; name: string; cardName?: string };

/** A few words to choose from, side by side. */
function Chips<T extends Option>({ label, options, current, onPick }: {
  label: string;
  options: readonly T[];
  current: string;
  onPick: (option: T) => void;
}) {
  return (
    <div
      className="gt-chip-row"
      role="radiogroup"
      aria-label={label}
      onKeyDown={(event) => stepOnArrow(event, options, current, onPick)}
    >
      {options.map((option) => (
        <button
          key={option.id}
          type="button"
          role="radio"
          aria-checked={option.id === current}
          tabIndex={option.id === current ? 0 : -1}
          data-option={option.id}
          className={`gt-chip${option.id === current ? " is-active" : ""}`}
          onClick={() => onPick(option)}
        >
          {option.name}
        </button>
      ))}
    </div>
  );
}

/** Small pictures to choose from. `current` is where Tab lands; it counts as picked unless `idle`. */
function Swatches<T extends Option>({ kind, label, options, current, idle = false, getStyle, onPick, onLook }: {
  kind: "outfit" | "cloth" | "color";
  label: string;
  options: readonly T[];
  current: string;
  idle?: boolean;
  getStyle: (option: T) => CSSProperties | undefined;
  onPick: (option: T) => void;
  onLook: (option: T) => void;
}) {
  const headingId = `gt-suit-${kind}`;
  return (
    <>
      <h3 id={headingId} className="gt-suit-label">{label}</h3>
      <div
        className={`gt-suit-grid is-${kind}`}
        role="radiogroup"
        aria-labelledby={headingId}
        onKeyDown={(event) => stepOnArrow(event, options, current, onPick)}
      >
        {options.map((option) => {
          const picked = !idle && option.id === current;
          return (
            <button
              key={option.id}
              type="button"
              role="radio"
              aria-checked={picked}
              tabIndex={option.id === current ? 0 : -1}
              data-option={option.id}
              aria-label={option.cardName && option.name}
              className={`gt-finish-swatch${picked ? " is-picked" : ""}`}
              onClick={() => onPick(option)}
              onPointerEnter={() => onLook(option)}
            >
              <span className="gt-finish-chip" style={getStyle(option)} aria-hidden="true" />
              <span className="gt-finish-name">{option.cardName ?? option.name}</span>
            </button>
          );
        })}
      </div>
    </>
  );
}

type Sheet = { key: string; url: string | null };

/**
 * A sheet of small pictures, asked for again with every pick, in case a file was missing; until a new one is drawn the last one stays, unless it shows another body.
 */
function useSheet(characterId: string, key: string, picks: number, draw: () => Promise<string | null>): string | null {
  const [sheet, setSheet] = useState<Sheet | null>(null);
  useEffect(() => {
    let cancelled = false;
    void draw().then((url) => {
      if (!cancelled) setSheet({ key, url });
    });
    return () => {
      cancelled = true;
    };
    // `key` names everything `draw` goes by.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, picks]);
  return sheet?.key.startsWith(`${characterId}|`) ? sheet.url : null;
}

/** A picture of the chosen body in its clothes, and the body, hat, outfit, cloth and colour to choose from. */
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
  const [picks, setPicks] = useState(0);
  const [picture, setPicture] = useState<{ key: string; url: string | null; alt: string } | null>(null);
  const shown = hovered ?? suit;
  const { outfit, pattern, color, hat, hair, hairColor } = shown;
  const shownKey = `${characterId}|${outfit}|${pattern}|${color}|${hat}|${hair}|${hairColor}`;

  useEffect(() => {
    let cancelled = false;
    const wanted = { outfit, pattern, color, hat, hair, hairColor };
    const alt = `${getCharacterById(characterId).displayName} body, front and back: ${describe(wanted)}`;
    void getSuitPicture(characterId, wanted).then((url) => {
      if (!cancelled) setPicture({ key: `${characterId}|${outfit}|${pattern}|${color}|${hat}|${hair}|${hairColor}`, url, alt });
    });
    return () => {
      cancelled = true;
    };
    // Asked for again with every pick: kept, unless a file was missing.
  }, [characterId, color, hair, hairColor, hat, outfit, pattern, picks]);

  // A cloth or a colour alone says nothing: with the T-shirt on, picking one puts on the fitted suit.
  const undressed = suit.outfit === "none";
  const dressed: SuitChoice = undressed ? { ...suit, outfit: "fitted" } : suit;
  const worn = getOutfit(suit.outfit);
  const pick = (next: SuitChoice) => {
    setHovered(null);
    setPicks((count) => count + 1);
    onSuitPick(next);
  };

  // The big picture is asked for first: these wait behind it.
  const cards = useSheet(characterId, `${characterId}|${suit.pattern}|${suit.color}|${suit.hat}|${suit.hair}|${suit.hairColor}`, picks, () =>
    getOutfitCards(characterId, suit));
  const cloths = useSheet(characterId, `${characterId}|${dressed.outfit}|${suit.color}`, picks, () =>
    getSuitSwatches(characterId, dressed));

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
            <strong>{describe(shown)}</strong>
            <span>{getLine(shown)}</span>
          </p>
        </div>

        <div className="gt-suit-options" onPointerLeave={() => setHovered(null)}>
          <div className="gt-suit-switches">
            <Chips label="Body" options={BODIES} current={characterId} onPick={({ id }) => onCharacterPick(id)} />
            {worn.files ? (
              <Chips
                label={worn.hatName ?? "Hat"}
                options={hatOptions(worn.hatName)}
                current={suit.hat ? "on" : "off"}
                onPick={({ id }) => pick({ ...suit, hat: id === "on" })}
              />
            ) : null}
          </div>
          <Swatches
            kind="outfit"
            label="Outfit"
            options={OUTFITS}
            current={suit.outfit}
            getStyle={({ id }) => cards ? getSheetStyle(cards, OUTFITS, id) : undefined}
            onPick={({ id }) => pick({ ...suit, outfit: id })}
            onLook={({ id }) => setHovered({ ...suit, outfit: id })}
          />
          <Swatches
            kind="cloth"
            label="Cloth"
            options={SUIT_PATTERNS}
            current={suit.pattern}
            idle={undressed}
            getStyle={({ id }) => cloths ? getSheetStyle(cloths, SUIT_PATTERNS, id) : undefined}
            onPick={({ id }) => pick({ ...dressed, pattern: id })}
            onLook={({ id }) => setHovered({ ...dressed, pattern: id })}
          />
          <Swatches
            kind="color"
            label="Color"
            options={SUIT_COLORS}
            current={suit.color}
            idle={undressed}
            getStyle={getColorStyle}
            onPick={({ id }) => pick({ ...dressed, color: id })}
            onLook={({ id }) => setHovered({ ...dressed, color: id })}
          />
        </div>
      </div>
    </section>
  );
}
