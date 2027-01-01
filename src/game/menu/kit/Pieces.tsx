import type { ButtonHTMLAttributes, ReactNode } from "react";
import { TickIcon } from "./icons";

/*
 * The pieces every page of the menu is made of. How they look is in kit.css, and /review/menu/ on the dev server
 * shows all of them. They are only looks: what a press does, and the arrow keys of a list (`stepOnArrow`), is the page's.
 */

/** A small line over a column or a group. */
export const SectionLabel = ({ children, id }: { children: ReactNode; id?: string }) => <h2 id={id} className="gt-label">{children}</h2>;

/** The name of a page and one sentence beside it. */
export const PageHead = ({ title, children, id }: { title: string; children?: ReactNode; id?: string }) => (
  <header className="gt-pagehead">
    <h1 id={id} className="gt-display">{title}</h1>
    {children ? <p>{children}</p> : null}
  </header>
);

/** A board on the wall: what is only to be read. */
export const Panel = ({ title, line, children, className = "" }: { title?: string; line?: string; children: ReactNode; className?: string }) => (
  <section className={`gt-panel ${className}`.trimEnd()}>
    {title ? <h2 className="gt-display">{title}</h2> : null}
    {line ? <p className="gt-soft">{line}</p> : null}
    {children}
  </section>
);

/** One of several to pick from: `picked` is the one the page shows. */
type PickProps = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "name"> & { name: string; picked: boolean };

const getPick = (picked: boolean) => ({ type: "button" as const, role: "radio", "aria-checked": picked, tabIndex: picked ? 0 : -1 });

/** A row of a list: a picture, a name and a line under it. `lit`: the line names a collection. */
export const ListRow = ({ name, note, lit, worn, picture, picked, className = "", ...rest }: PickProps & {
  note?: string;
  lit?: boolean;
  worn?: boolean;
  picture?: ReactNode;
}) => (
  <button {...getPick(picked)} className={`gt-row${picture ? "" : " is-text"} ${className}`.trimEnd()} {...rest}>
    {picture}
    <span>
      <b>{name}</b>
      {note ? <small className={lit ? "is-lit" : undefined}>{note}</small> : null}
    </span>
    {worn ? <WornMark /> : null}
  </button>
);

/** What he wears, at the end of a row: in a word and with a tick, for it may be another one than the row that is lit. */
const WornMark = () => <em className="gt-is-worn"><span>Equipped</span><TickIcon /></em>;

/** A lower row with a swatch or a sign before its name. */
export const ChoiceRow = ({ name, before, worn, picked, className = "", ...rest }: PickProps & { before?: ReactNode; worn?: boolean }) => (
  <button {...getPick(picked)} className={`gt-pick ${className}`.trimEnd()} {...rest}>
    {before}
    <span>{name}</span>
    {worn ? <WornMark /> : null}
  </button>
);

/** A large tile with a picture. `worn` puts "Equipped" on it, `collection` the teal and the lit line of a collection. */
export const Tile = ({ name, note, worn, collection, picture, picked, className = "", ...rest }: PickProps & {
  note?: string;
  worn?: boolean;
  collection?: boolean;
  picture?: ReactNode;
}) => (
  <button {...getPick(picked)} className={`gt-card${collection ? " is-collection" : ""} ${className}`.trimEnd()} {...rest}>
    <span className="gt-card-picture">{picture}</span>
    <span className="gt-card-text">
      <b>{name}</b>
      {note ? <small>{note}</small> : null}
    </span>
    {worn ? <span className="gt-worn">Equipped</span> : null}
  </button>
);

/**
 * The bar at the foot of Customize: what he wears, what he looks at, and the one button that changes it.
 * Without `looking` he sees what he wears, and there is nothing to press.
 */
export const SentenceBar = ({ on, worn, looking, onEquip }: {
  /** "On your Forge" */
  on: string;
  /** "Factory, dot sight" */
  worn: string;
  /** "Strake" */
  looking: string | null;
  onEquip: () => void;
}) => (
  <div className={`gt-sentence${looking === null ? " is-worn" : ""}`} role="group" aria-label="What you wear">
    <p>
      <TickIcon />
      <span><em>{on}</em> <b>{worn}</b></span>
    </p>
    <p aria-live="polite">{looking === null ? null : <span>Looking at <b>{looking}</b></span>}</p>
    {/* One button all the time, so the focus stays on it when he has pressed it. */}
    <button
      type="button"
      className={looking === null ? "gt-done" : "gt-play is-wide"}
      aria-disabled={looking === null}
      onClick={looking === null ? undefined : onEquip}
    >
      {looking === null ? <TickIcon /> : null}
      <span className="gt-play-label">{looking === null ? "Equipped" : "Equip"}</span>
    </button>
  </div>
);
