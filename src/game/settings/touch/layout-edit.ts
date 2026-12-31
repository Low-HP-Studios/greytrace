import { coveredShare, type GlassArea, type Placed, placeSpot, spotAt } from "../../../sim/input/touch/layout";
import { HAND_ACTIONS } from "../../input/actions";
import { getSeenShare, getTouchLayout, placePlates, PLATES_SIZE, READY_LAYOUTS } from "../../input/touch/layouts";
import { TOUCH } from "../../input/touch/touch-numbers";
import {
  cleanLayoutName, DEFAULT_TOUCH_SETTINGS, getSizeLimits, isOwnLayout, NEEDED_PLACES, OWN_NAMES, type OwnLayout, type ReadyLayout,
  TOUCH_LIMITS, TOUCH_PLACES, type TouchButton, type TouchLayout, type TouchPlace, type TouchSettings,
} from "./touch-settings";

/** The rules of the player's own layouts, without a page: phone/editor/ draws them and brings the fingers. */

/** What the editor may change. One object is one step of the undo. */
export type LayoutParts = Pick<TouchSettings, "layout" | "own" | "ownAbout" | "size" | "opacity" | "mirror">;

export const partsOf = ({ layout, own, ownAbout, size, opacity, mirror }: TouchSettings): LayoutParts =>
  ({ layout, own, ownAbout, size, opacity, mirror });

const isSame = (a: LayoutParts, b: LayoutParts) => (Object.keys(a) as (keyof LayoutParts)[]).every((key) => a[key] === b[key]);

/** The names of the actions are those of the settings, but where they are too long for a button. */
const SHORT_NAMES: Partial<Record<TouchPlace, string>> = {
  stick: "Stick", fire: "Fire", fireLeft: "Second fire", more: "More", plates: "Guns", aim: "Sight", crouch: "Crouch",
  otherGun: "Other gun", reset: "Reset targets", inspect: "Inspect gun",
};
export const getPlaceName = (place: TouchPlace): string =>
  SHORT_NAMES[place] ?? (place in HAND_ACTIONS ? HAND_ACTIONS[place as keyof typeof HAND_ACTIONS].name : place);

/** The stick sprints, the plates take the guns, a finger has zoom and camera apart, and the help speaks of keys. */
const NOT_ON_GLASS: readonly TouchPlace[] = ["sprint", "primary", "sidearm", "zoomOrView", "help"];
/** A finger on these cannot turn the aim: they lead away from play, are no button, or turn the view alone. */
const NEVER_TURN: readonly TouchPlace[] = ["stick", "plates", "more", "pause", "guns", "lookAround"];

/** Every place but those: a new one in the list of places is here by itself. What the ready layouts have comes first. */
export function getMissing(layout: TouchLayout): TouchPlace[] {
  const missing = TOUCH_PLACES.filter((place) => !layout[place] && place !== "plates" && !NOT_ON_GLASS.includes(place));
  const isReady = (place: TouchPlace) => place in READY_LAYOUTS.two;
  return [...missing.filter(isReady), ...missing.filter((place) => !isReady(place))];
}
export const canRemove = (place: TouchPlace) => !NEEDED_PLACES.includes(place) && place !== "plates";
export const canTurnView = (place: TouchPlace) => !NEVER_TURN.includes(place);

/** From this share on two buttons are in each other's way. */
const COVERED_FROM = 0.5;

/** What the page draws. A new object for every change. */
export type EditView = Readonly<{
  parts: LayoutParts;
  placed: readonly Placed<TouchPlace>[];
  selected: TouchPlace | null;
  page: "buttons" | "add" | "layouts";
  /** Two buttons each that lie on each other by half or more. */
  covered: readonly (readonly [TouchPlace, TouchPlace])[];
  canUndo: boolean;
  /** All three places are taken and he wants to change a ready layout. */
  isFull: boolean;
}>;

const MOST_STEPS = 100;
/** A new button goes near the middle, in the lower half, and not where he aims (points). */
const LOOKED_FOR_FROM = 0.66;
const OFF_THE_AIM = 70;

export class LayoutEdit {
  view: EditView;
  private area: GlassArea = { left: 0, top: 0, right: 0, bottom: 0 };
  private readonly history: LayoutParts[] = [];
  /** The change under way: a slider gives many numbers, and all of them are one step back. */
  private changing: string | null = null;
  private readonly listeners = new Set<() => void>();

  constructor(parts: LayoutParts) {
    this.view = { parts, placed: [], selected: null, page: "buttons", covered: [], canUndo: false, isFull: false };
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };
  readonly getView = () => this.view;

  get perMm(): number {
    return TOUCH.perMm * this.view.parts.size;
  }

  get layout(): TouchLayout {
    return this.layoutOf(this.view.parts);
  }

  private layoutOf(parts: Pick<LayoutParts, "layout" | "own" | "size">): TouchLayout {
    return getTouchLayout(parts, (this.area.bottom - this.area.top) / (TOUCH.perMm * parts.size));
  }

  lay(area: GlassArea) {
    this.area = area;
    this.show({});
  }

  get glass(): GlassArea {
    return this.area;
  }

  /** The button as it is now; the plates have none until he moves them. */
  buttonOf(place: TouchPlace): TouchButton | null {
    const button = this.layout[place];
    if (button || place !== "plates") return button ?? null;
    const { x, y } = placePlates(this.area, this.perMm, this.view.parts);
    return { ...spotAt(x, y, this.area, this.perMm, this.view.parts.mirror), size: PLATES_SIZE, opacity: 1, look: false, press: "tap" };
  }

  // ── What he does ──────────────────────────────────────────

  select(selected: TouchPlace | null) {
    if (selected === this.view.selected && this.view.page === "buttons") return;
    this.settle();
    this.show({ selected, page: "buttons", isFull: false });
  }

  open(page: EditView["page"]) {
    this.show({ page, isFull: false });
  }

  /** Millimetres, share of what all have, view, press. `key` joins what one slider gives. */
  setButton(place: TouchPlace, part: Partial<TouchButton>, key: string | null = null): boolean {
    const button = this.buttonOf(place);
    if (!button) return false;
    const [least, most] = getSizeLimits(place);
    const next = { ...button, ...part };
    next.size = Math.min(most, Math.max(least, next.size));
    return this.changeOwn((layout) => ({ ...layout, [place]: next }), key && `${key} ${place}`);
  }

  /** The middle in points, and the size if two fingers have changed it. */
  put(place: TouchPlace, x: number, y: number, size?: number): boolean {
    const { mirror } = this.view.parts;
    return this.setButton(place, { ...spotAt(x, y, this.area, this.perMm, mirror), ...(size !== undefined && { size }) });
  }

  setAll(part: Partial<Pick<LayoutParts, "size" | "opacity" | "mirror">>, key: string | null = null) {
    this.change({ ...this.view.parts, ...part }, key);
  }

  add(place: TouchPlace) {
    const ready = this.layoutOf({ ...this.view.parts, layout: this.from })[place] ?? READY_LAYOUTS.two[place];
    const action = place in HAND_ACTIONS ? HAND_ACTIONS[place as keyof typeof HAND_ACTIONS] : null;
    const button: TouchButton = ready ??
      { fromX: "right", x: 0, fromY: "top", y: 0, size: 8, opacity: 1, look: false, press: action?.held ? "hold" : "tap" };
    const spot = this.findRoom(place, button, ready !== undefined);
    if (this.changeOwn((layout) => ({ ...layout, [place]: { ...button, ...spot } }))) this.show({ selected: place, page: "buttons" });
  }

  remove(place: TouchPlace) {
    if (!canRemove(place)) return;
    this.changeOwn((layout) => Object.fromEntries(Object.entries(layout).filter(([name]) => name !== place)));
    this.show({ selected: null });
  }

  pick(layout: LayoutParts["layout"]) {
    const { parts } = this.view;
    if (isOwnLayout(layout) && !parts.own[layout]) {
      // An empty place begins as a copy of what he sees.
      this.change({
        ...parts, layout, own: { ...parts.own, [layout]: this.layout },
        ownAbout: { ...parts.ownAbout, [layout]: { name: "", from: this.from } },
      });
    } else {
      this.change({ ...parts, layout });
    }
    this.show({ selected: null, isFull: false });
  }

  rename(own: OwnLayout, name: string) {
    const { parts } = this.view;
    const clean = cleanLayoutName(name);
    if (clean === parts.ownAbout[own].name) return;
    this.change({ ...parts, ownAbout: { ...parts.ownAbout, [own]: { ...parts.ownAbout[own], name: clean } } });
  }

  erase(own: OwnLayout) {
    const { parts } = this.view;
    const { from } = parts.ownAbout[own];
    this.change({
      ...parts, layout: parts.layout === own ? from : parts.layout, own: { ...parts.own, [own]: null },
      ownAbout: { ...parts.ownAbout, [own]: { name: "", from } },
    });
    this.show({ selected: null });
  }

  /** As it was when he began with it; size and opacity of all buttons, too. */
  reset() {
    const { parts } = this.view;
    const { size, opacity } = DEFAULT_TOUCH_SETTINGS;
    const { layout, own } = parts;
    this.change({ ...parts, size, opacity, own: isOwnLayout(layout) ? { ...own, [layout]: this.layoutOf({ layout: this.from, own, size }) } : own });
    this.show({ selected: null });
  }

  undo() {
    const parts = this.history.pop();
    if (!parts) return;
    this.settle();
    const { selected } = this.view;
    this.show({ parts, isFull: false });
    if (selected && !this.buttonOf(selected)) this.show({ selected: null });
  }

  /** What a slider was at is done: the next number is a step of its own. */
  settle() {
    this.changing = null;
  }

  // ── Inside ────────────────────────────────────────────────

  private get from(): ReadyLayout {
    const { layout, ownAbout } = this.view.parts;
    return isOwnLayout(layout) ? ownAbout[layout].from : layout;
  }

  /** A ready layout stays as it is: his change goes into a copy in the first free place. False: there is none. */
  private changeOwn(change: (layout: TouchLayout) => TouchLayout, key: string | null = null): boolean {
    const { parts } = this.view;
    const { layout, own, ownAbout } = parts;
    if (isOwnLayout(layout)) {
      this.change({ ...parts, own: { ...own, [layout]: change(this.layout) } }, key);
      return true;
    }
    const free = OWN_NAMES.find((name) => own[name] === null);
    if (!free) {
      this.show({ page: "layouts", isFull: true, selected: null });
      return false;
    }
    this.change({
      ...parts, layout: free, own: { ...own, [free]: change(this.layout) }, ownAbout: { ...ownAbout, [free]: { name: "", from: layout } },
    }, key);
    return true;
  }

  private change(parts: LayoutParts, key: string | null = null) {
    if (isSame(parts, this.view.parts)) return;
    if (key === null || key !== this.changing) {
      this.history.push(this.view.parts);
      if (this.history.length > MOST_STEPS) this.history.shift();
    }
    this.changing = key;
    this.show({ parts });
  }

  /** Its own place in the ready layout if nobody is there, else the free place nearest to the lower middle of the glass. */
  private findRoom(place: TouchPlace, button: TouchButton, hasPlace: boolean): Partial<TouchButton> {
    const { area, perMm, view: { parts: { mirror }, placed } } = this;
    const isFree = (it: Placed<TouchPlace>) => placed.every((other) => coveredShare(it, other) === 0);
    if (hasPlace && isFree(placeSpot(place, button, area, perMm, mirror))) return {};
    const [middleX, middleY] = [(area.left + area.right) / 2, area.top + (area.bottom - area.top) * LOOKED_FOR_FROM];
    const [aimX, aimY] = [(area.left + area.right) / 2, (area.top + area.bottom) / 2];
    const half = (button.size * perMm) / 2;
    let best = { x: middleX, y: middleY };
    let nearest = Number.POSITIVE_INFINITY;
    for (let x = area.left + half; x <= area.right - half; x += half) {
      for (let y = area.top + half; y <= area.bottom - half; y += half) {
        const away = Math.hypot(x - middleX, y - middleY);
        if (away >= nearest || Math.hypot(x - aimX, y - aimY) < OFF_THE_AIM || !isFree({ place, x, y, halfW: half + 3, halfH: half + 3, round: true })) continue;
        nearest = away;
        best = { x, y };
      }
    }
    return spotAt(best.x, best.y, area, perMm, mirror);
  }

  private show(part: Partial<EditView>) {
    const parts = part.parts ?? this.view.parts;
    this.view = { ...this.view, ...part, canUndo: this.history.length > 0 };
    if (part.parts || Object.keys(part).length === 0) {
      const placed = this.placeAll(parts);
      this.view = { ...this.view, placed, covered: findCovered(placed) };
    }
    for (const listener of this.listeners) listener();
  }

  private placeAll(parts: LayoutParts): Placed<TouchPlace>[] {
    const { area, perMm } = this;
    const buttons = (Object.entries(this.layoutOf(parts)) as [TouchPlace, TouchButton][]).filter(([place]) => place !== "plates");
    return [
      placePlates(area, perMm, parts),
      ...buttons.map(([place, spot]) => placeSpot(place, spot, area, perMm, parts.mirror)),
    ];
  }
}

/** The zoom is there only with the sight up, the eye only without it. */
const areNeverBoth = (a: TouchPlace, b: TouchPlace) => (a === "zoom" && b === "lookAround") || (a === "lookAround" && b === "zoom");

function findCovered(placed: readonly Placed<TouchPlace>[]) {
  const found: [TouchPlace, TouchPlace][] = [];
  placed.forEach((one, at) => {
    for (const other of placed.slice(at + 1)) {
      if (coveredShare(one, other) >= COVERED_FROM && !areNeverBoth(one.place, other.place)) found.push([one.place, other.place]);
    }
  });
  return found;
}

/** What the sliders show: the size on the glass in millimetres, and how clearly a button is seen in percent. */
export const shownSize = ({ size }: TouchButton, parts: LayoutParts) => Math.round(size * parts.size * 2) / 2;
export const sizeFromShown = (shown: number, parts: LayoutParts) => shown / parts.size;
export const shownOpacity = (place: TouchPlace, parts: LayoutParts) => Math.round(getSeenShare(parts, place) * 100);
export function opacityFromShown(shown: number, place: TouchPlace, parts: LayoutParts) {
  const [least, most] = TOUCH_LIMITS.buttonOpacity;
  return Math.min(most, Math.max(least, shown / 100 / (place === "plates" ? 1 : parts.opacity)));
}
