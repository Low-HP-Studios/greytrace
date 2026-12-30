import type { PointerEvent, ReactNode, Ref } from "react";
import { ButtonFace } from "../../hud/touch/ButtonFace";
import type { GlassPlace } from "../../input/touch/touch-play";
import { SliderLine } from "../../settings/SliderLine";
import {
  canRemove, canTurnView, type EditView, getMissing, getPlaceName, type LayoutEdit,
  opacityFromShown, shownOpacity, shownSize, sizeFromShown,
} from "../../settings/touch/layout-edit";
import {
  getLayoutName, getSizeLimits, isOwnLayout, LATCHING_PLACES, LONGEST_LAYOUT_NAME, OWN_NAMES, READY_LABELS, READY_NAMES, TOUCH_LIMITS, type TouchPlace,
} from "../../settings/touch/touch-settings";

/** The panel of the editor: what one button is like, all of them at once, those that can be added, and the layouts. */

const PRESSES = [{ value: "tap", label: "Tap" }, { value: "hold", label: "Hold" }, { value: "mixed", label: "Mixed" }] as const;
const PRESS_HINTS = {
  tap: "A tap switches it on, the next one off.",
  hold: "On for as long as your finger is there.",
  mixed: "A short tap stays on, a long press ends when you lift.",
} as const;
const percent = (share: number) => Math.round(share * 100);
const ALL_SIZE = { min: percent(TOUCH_LIMITS.size[0]), max: percent(TOUCH_LIMITS.size[1]), step: 5 };
const OPACITY = { min: percent(TOUCH_LIMITS.opacity[0]), max: percent(TOUCH_LIMITS.opacity[1]), step: 5 };

function Line({ label, unit, ...line }: {
  label: string;
  unit: string;
  value: number;
  min: number;
  max: number;
  step: number;
  onChange: (value: number) => void;
}) {
  return (
    <div className="gt-le-line" role="group" aria-label={label}>
      <span>{label}</span>
      <SliderLine {...line} />
      <output>{line.value}{unit}</output>
    </div>
  );
}

/** `quiet`: a warning stands under it, and a low glass has no room for both. */
function OneButton({ edit, view, place, quiet }: { edit: LayoutEdit; view: EditView; place: TouchPlace; quiet: boolean }) {
  const { parts } = view;
  const button = edit.buttonOf(place);
  if (!button) return null;
  const [least, most] = getSizeLimits(place);
  return (
    <>
      <Line
        label="Size" unit=" mm" min={least} max={most} step={0.5} value={shownSize(button, parts)}
        onChange={(value) => edit.setButton(place, { size: sizeFromShown(value, parts) }, "size")}
      />
      <Line
        label="Visible" unit="%" {...OPACITY} value={shownOpacity(place, parts)}
        onChange={(value) => edit.setButton(place, { opacity: opacityFromShown(value, place, parts) }, "opacity")}
      />
      <div className="gt-le-row">
        {canTurnView(place)
          ? (
            <button type="button" className="gt-le-chip is-switch" aria-pressed={button.look} onClick={() => edit.setButton(place, { look: !button.look })}>
              Turns view
            </button>
          )
          : null}
        {LATCHING_PLACES.includes(place)
          ? (
            <div className="gt-le-group" role="group" aria-label="Press">
              {PRESSES.map(({ value, label }) => (
                <button
                  key={value} type="button" className="gt-le-chip" aria-pressed={button.press === value}
                  onClick={() => edit.setButton(place, { press: value })}
                >
                  {label}
                </button>
              ))}
            </div>
          )
          : null}
        {canRemove(place) ? <button type="button" className="gt-le-chip is-last" onClick={() => edit.remove(place)}>Remove</button> : null}
      </div>
      {quiet ? null : LATCHING_PLACES.includes(place)
        ? <p>{PRESS_HINTS[button.press]}</p>
        : canTurnView(place) || canRemove(place) ? null : <p>{place === "plates" ? "Both guns move together." : "This one always stays."}</p>}
    </>
  );
}

function AllButtons({ edit, view: { parts } }: { edit: LayoutEdit; view: EditView }) {
  return (
    <>
      <Line label="Size" unit="%" {...ALL_SIZE} value={percent(parts.size)} onChange={(value) => edit.setAll({ size: value / 100 }, "size")} />
      <Line label="Visible" unit="%" {...OPACITY} value={percent(parts.opacity)} onChange={(value) => edit.setAll({ opacity: value / 100 }, "opacity")} />
      <div className="gt-le-row">
        <button type="button" className="gt-le-chip" onClick={() => edit.open("add")}>Add</button>
        <button type="button" className="gt-le-chip" onClick={() => edit.open("layouts")}>Layouts</button>
        <button type="button" className="gt-le-chip is-switch" aria-pressed={parts.mirror} onClick={() => edit.setAll({ mirror: !parts.mirror })}>
          Mirrored
        </button>
        <button type="button" className="gt-le-chip is-last" onClick={() => edit.reset()}>Reset</button>
      </div>
    </>
  );
}

function AddButtons({ edit }: { edit: LayoutEdit }) {
  const missing = getMissing(edit.layout);
  if (missing.length === 0) return <p>Every button is on the glass.</p>;
  return (
    <div className="gt-le-adds">
      {missing.map((place) => (
        <button key={place} type="button" className="gt-le-add" onClick={() => edit.add(place)}>
          <span className="touch-button"><ButtonFace place={place as GlassPlace} withWord={false} /></span>
          {getPlaceName(place)}
        </button>
      ))}
    </div>
  );
}

function Layouts({ edit, view: { parts, isFull } }: { edit: LayoutEdit; view: EditView }) {
  const { layout, own } = parts;
  return (
    <>
      <div className="gt-le-row is-even" role="group" aria-label="Ready layouts">
        {READY_NAMES.map((name) => (
          <button key={name} type="button" className="gt-le-chip" aria-pressed={layout === name} onClick={() => edit.pick(name)}>
            {READY_LABELS[name]}
          </button>
        ))}
      </div>
      <div className="gt-le-row is-even" role="group" aria-label="My layouts">
        {OWN_NAMES.map((name) => (
          <button key={name} type="button" className="gt-le-chip" aria-pressed={layout === name} onClick={() => edit.pick(name)}>
            {own[name] ? getLayoutName(parts, name) : "New"}
          </button>
        ))}
      </div>
      {isOwnLayout(layout)
        ? (
          <div className="gt-le-row">
            <input
              key={`${layout} ${parts.ownAbout[layout].name}`} type="text" className="gt-le-name" aria-label="Name of this layout" maxLength={LONGEST_LAYOUT_NAME}
              defaultValue={parts.ownAbout[layout].name} placeholder={getLayoutName(parts, layout)} autoComplete="off" enterKeyHint="done"
              onBlur={(event) => edit.rename(layout, event.currentTarget.value)}
              onKeyDown={(event) => {
                event.stopPropagation();
                if (event.key === "Enter" || event.key === "Escape") event.currentTarget.blur();
              }}
            />
            <button type="button" className="gt-le-chip is-last" onClick={() => edit.erase(layout)}>Delete</button>
          </div>
        )
        : <p>{isFull ? "All three of yours are in use. Pick one to change it, or delete one." : "Change this one and it becomes your own copy."}</p>}
    </>
  );
}

const TITLES = { add: "Add a button", layouts: "Layouts" } as const;

export function EditorPanel({ edit, view, box, isFolded, onFold, onGrab, onTry, onDone }: {
  edit: LayoutEdit;
  view: EditView;
  box: Ref<HTMLElement>;
  /** Only its head is there: so one reaches the buttons under it. A tap on the head does it, a drag moves the panel. */
  isFolded: boolean;
  onFold: () => void;
  onGrab: (event: PointerEvent<HTMLElement>) => void;
  onTry: () => void;
  onDone: () => void;
}) {
  const { page, selected, covered, parts } = view;
  const isOverview = page === "buttons" && !selected;
  // Of several pairs the one with the button he has just moved.
  const pair = page === "buttons" ? covered.find((two) => selected && two.includes(selected)) ?? covered[0] : undefined;
  let body: ReactNode;
  if (page === "add") body = <AddButtons edit={edit} />;
  else if (page === "layouts") body = <Layouts edit={edit} view={view} />;
  else if (selected) body = <OneButton edit={edit} view={view} place={selected} quiet={pair !== undefined} />;
  else body = <AllButtons edit={edit} view={view} />;
  return (
    <section ref={box} className="gt-le-panel" onPointerDownCapture={() => edit.settle()}>
      <header>
        {isOverview ? null : (
          <button type="button" className="gt-le-chip is-back" aria-label="Back to all buttons" onClick={() => edit.select(null)}>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="M12.5 4 6.5 10l6 6" /></svg>
          </button>
        )}
        <h2>
          <button type="button" className="gt-le-head gt-display" aria-expanded={!isFolded} onPointerDown={onGrab} onClick={onFold}>
            <span>{page !== "buttons" ? TITLES[page] : selected ? getPlaceName(selected) : getLayoutName(parts, parts.layout)}</span>
            <svg viewBox="0 0 20 20" aria-hidden="true"><path d="m4 7.5 6 6 6-6" /></svg>
          </button>
        </h2>
        <button type="button" className="gt-le-chip" disabled={!view.canUndo} onClick={() => edit.undo()}>Undo</button>
        <button type="button" className="gt-le-chip" onClick={onTry}>Try it</button>
        <button type="button" className="gt-le-chip is-accent" onClick={onDone}>Done</button>
      </header>
      {isFolded ? null : body}
      {isFolded ? null : pair
        ? <p className="is-warning" role="status">{getPlaceName(pair[0])} and {getPlaceName(pair[1])} lie on each other. The nearer one gets your finger.</p>
        : isOverview ? <p>Drag a button to move it. Two fingers change its size.</p> : null}
    </section>
  );
}
