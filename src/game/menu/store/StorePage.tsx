import { useState } from "react";
import { getWeapon, type WeaponLoadout } from "../../weapons/catalog";
import { getGunLook } from "../../weapons/collections";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getMeleeLook } from "../../weapons/melee-looks";
import { getDefaultSight } from "../../weapons/sight-choice";
import { BigButton } from "../kit/Buttons";
import { PageHead } from "../kit/Pieces";
import { stepOnArrow } from "../step-on-arrow";
import { StillGun } from "../StillGun";
import { getPieces, LINES, type SkinLine, type StorePiece } from "./lines";
import { ownsLine } from "./owned";
import "./store.css";

export type { StorePiece };
type OnSee = (finish: FinishId, piece: StorePiece) => void;

/** The store: a wall of lockers, one for each skin line (lines.ts). */
export function StorePage({ loadout, onSee }: { loadout: WeaponLoadout; onSee: OnSee }) {
  const [first, ...others] = LINES;
  return (
    <section className="gt-store" aria-labelledby="gt-store-title">
      <PageHead id="gt-store-title" title="Store">Nothing costs money. Skins change looks and sounds, never how a gun shoots.</PageHead>
      <div className={`gt-lockers${others.length > 0 ? " has-more" : ""}`}>
        <LargeLocker line={first} loadout={loadout} onSee={onSee} />
        {others.map((line) => <SmallLocker key={line.finish} line={line} onSee={onSee} />)}
      </div>
    </section>
  );
}

const idOf = (piece: StorePiece): string => piece.gun ?? piece.melee ?? "";

function describe(piece: StorePiece, finish: FinishId): { name: string; line: string } {
  const knife = getMeleeLook(piece.melee);
  if (knife) return knife;
  return piece.gun ? { name: getWeapon(piece.gun).name, line: getGunLook(piece.gun, finish)?.line ?? "" } : { name: "", line: "" };
}

const Picture = ({ piece: { gun, melee }, finish }: { piece: StorePiece; finish: FinishId }) => gun
  ? <StillGun id={gun} finish={finish} sight={getDefaultSight(gun)} className="gt-locker-gun" />
  : <img className="gt-locker-knife" src={getMeleeLook(melee)?.picture} alt="" draggable={false} />;

/** All of a line on the wall. A click looks at one piece and tells about it; the button leads to it under Customize. */
function LargeLocker({ line, loadout, onSee }: { line: SkinLine; loadout: WeaponLoadout; onSee: OnSee }) {
  const { finish, name, text, has, how } = line;
  const pieces = getPieces(line).map((piece) => ({ id: idOf(piece), piece, ...describe(piece, finish) }));
  const [picked, setPicked] = useState<string>(() => (pieces.find(({ id }) => id === loadout.primary) ?? pieces[0]).id);
  const shown = pieces.find(({ id }) => id === picked) ?? pieces[0];
  return (
    <article className={`gt-locker is-large is-${finish}`} aria-labelledby={`gt-locker-${finish}`}>
      <div
        className="gt-locker-wall"
        role="radiogroup"
        aria-label={`What ${name} has`}
        onKeyDown={(event) => stepOnArrow(event, pieces, picked, ({ id }) => setPicked(id))}
      >
        {pieces.map(({ id, piece, name: label }) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={id === picked}
            tabIndex={id === picked ? 0 : -1}
            data-option={id}
            className={`gt-locker-piece${piece.gun && getWeapon(piece.gun).slot === "primary" ? " is-long" : ""}`}
            onClick={() => setPicked(id)}
          >
            <span><Picture piece={piece} finish={finish} /></span>
            <b>{label}</b>
          </button>
        ))}
      </div>
      <div className="gt-locker-text">
        <div>
          <h2 id={`gt-locker-${finish}`} className="gt-display">{name}</h2>
          <p className="gt-locker-how">{how}</p>
          <p className="gt-locker-line">{text}</p>
          <ul>
            {has.map((special) => <li key={special.name}><b>{special.name}</b>{special.line}</li>)}
          </ul>
        </div>
        <div className="gt-locker-shown">
          <div aria-live="polite">
            <h3 className="gt-display">{shown.name}</h3>
            <p>{shown.line}</p>
          </div>
          {ownsLine(finish)
            ? <BigButton size="wide" label={shown.piece.gun ? "See it on your gun" : "See the knife"} onClick={() => onSee(finish, shown.piece)} />
            : null}
        </div>
      </div>
    </article>
  );
}

/** A line beside the first one: one gun of it, upright, and how one gets it. */
function SmallLocker({ line, onSee }: { line: SkinLine; onSee: OnSee }) {
  const { finish, name, text, how } = line;
  const [piece] = getPieces(line);
  return (
    <article className={`gt-locker is-${finish}`} aria-labelledby={`gt-locker-${finish}`}>
      <div className="gt-locker-hook"><Picture piece={piece} finish={finish} /></div>
      <div className="gt-locker-text">
        <div>
          <h2 id={`gt-locker-${finish}`} className="gt-display">{name}</h2>
          <p className="gt-locker-how">{how}</p>
          <p className="gt-locker-line">{text}</p>
        </div>
        {ownsLine(finish) ? <BigButton size="wide" label="See it" onClick={() => onSee(finish, piece)} /> : null}
      </div>
    </article>
  );
}
