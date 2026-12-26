import { Repeat } from "../../../sim/input/repeat";
import { handSettings } from "../hand-settings";
import { type Device, hands } from "../hands";
import { isInPlay, type PadMenus, padMenus } from "../pad/pad-menus";
import { PAD } from "../pad/pad-numbers";
import { PAD_BUTTON_INDEX, type PadButton, type PadState } from "../pad/pad-state";
import { askedBy } from "../who-asks";
import {
  bringIntoView,
  findPlace,
  findSafe,
  findStart,
  isControl,
  listControls,
  type Place,
  placeOf,
  rowOf,
  scrollerOf,
  stepSideways,
  usesLeftRight,
} from "./controls";
import { type Direction, findNext } from "./find-neighbour";

/**
 * Menus by controller: the browser's own focus goes from control to control,
 * and a press is a real click. So a page needs nothing for it but to say that
 * it is open (`useFocusLayer`) and where to start.
 *
 * With the mouse none of this touches the page.
 */

/** 0: a page, 1: the card of a challenge, 2: the gun rack, 3: settings and pause, 4: a question. The highest open one gets everything. */
export type FocusLevel = 0 | 1 | 2 | 3 | 4;
const CARD: FocusLevel = 1;

export type FocusLayer = {
  id: string;
  level: FocusLevel;
  /** null: there is nothing to stand on, only `buttons`. */
  root: () => HTMLElement | null;
  /** Where the focus begins: a control, or a part of the page whose first control it is. */
  start: string;
  /** Moves by itself, like the gun rack. */
  move?: (direction: Direction) => void;
  buttons?: Partial<Record<PadButton, () => void>>;
  /** What the right stick scrolls; without it the part the focus is in. */
  scroll?: string;
  /** What the right stick turns instead, and the triggers bring nearer. */
  model?: () => TurnedModel | null;
};

/** The part of the menu's 3D view that is needed here (`LiveView`). */
export type TurnedModel = {
  turnBy: (yaw: number, tilt: number) => void;
  zoomBy: (factor: number) => void;
};

/** A question on a page, whoever asks it. Its harmless answer has `data-safe`, or is the last one. */
const QUESTION = '[role="alertdialog"]';

/** The other way of a stick has to be so much further out before it counts. */
const CLEARLY = 1.3;
const RADIANS = Math.PI / 180;

type Entry = {
  readonly layer: FocusLayer;
  /** Where the focus was last, and how to find it when the page was built anew. */
  last: HTMLElement | null;
  place: Place | null;
};

export class PadFocus implements PadMenus {
  private readonly entries: Entry[] = [];
  /** Where he was on the pages of the menu that are not shown now. */
  private readonly pages = new Map<string, Place>();
  /** What has the focus; null: nothing is open, or he did not use the controller yet. */
  private shown: Entry | null = null;
  private question: Entry | null = null;
  /** A direction still held from before does not count. */
  private armed = false;
  private held: Direction | null = null;
  private readonly repeat = new Repeat<Direction>();
  private steppedAt = 0;
  /** After the focus went to another control. */
  onMove: () => void = () => undefined;

  constructor(private readonly getDevice: () => Device) {}

  add(layer: FocusLayer): Entry {
    const entry = { layer, last: null, place: layer.level === 0 ? this.pages.get(layer.id) ?? null : null };
    this.entries.push(entry);
    return entry;
  }

  remove(entry: Entry) {
    this.entries.splice(this.entries.indexOf(entry), 1);
    if (entry.layer.level === 0 && entry.place) this.pages.set(entry.layer.id, entry.place);
  }

  /** This page, or all when the menu is gone: the next time it begins at its start. */
  forgetPages(id?: string) {
    if (id) this.pages.delete(id);
    else this.pages.clear();
  }

  private top(): Entry | null {
    let top: Entry | null = null;
    for (const entry of this.entries) if (!top || entry.layer.level >= top.layer.level) top = entry;
    const box = top?.layer.root()?.querySelector<HTMLElement>(QUESTION);
    if (!box) {
      this.question = null;
      return top;
    }
    if (this.question?.layer.root() !== box) {
      this.question = {
        layer: { id: "question", level: 4, root: () => box, start: "", buttons: { east: () => findSafe(box)?.click() } },
        last: null,
        place: null,
      };
    }
    return this.question;
  }

  open(): "none" | "buttons" | "all" {
    if (!isInPlay()) return "all";
    return this.entries.length > 0 ? "buttons" : "none";
  }

  /** The control that has the focus, if it is one of this layer. */
  private at({ layer }: Entry): HTMLElement | null {
    const { activeElement } = document;
    return activeElement && layer.root()?.contains(activeElement) && isControl(activeElement) ? activeElement : null;
  }

  private stand(entry: Entry, control: HTMLElement) {
    control.focus({ preventScroll: true });
    bringIntoView(control);
    this.keep(entry, control);
  }

  private keep(entry: Entry, control: HTMLElement) {
    if (entry.last === control) return;
    entry.last = control;
    const root = entry.layer.root();
    if (root) entry.place = placeOf(listControls(root), control);
  }

  /** Brings the focus to what is open now: to where he left it, or to the start. */
  private arrive(): Entry | null {
    const top = this.getDevice() === "pad" ? this.top() : null;
    if (top !== this.shown) {
      // He had the mouse here and goes on with the controller: from the control he clicked.
      const goesOn = this.shown === null && top !== null && this.at(top) !== null;
      this.shown = top;
      this.armed = false;
      if (top && !goesOn) this.goTo();
    } else if (top && !this.at(top)) {
      this.goTo();
    }
    const at = top && this.at(top);
    if (at) this.keep(top, at);
    return top;
  }

  /** To the first control in `selector`; without one to where he was on this layer, or to its start. */
  goTo(selector?: string) {
    const { shown } = this;
    const root = shown?.layer.root();
    if (!shown || !root) return;
    const { last, place } = shown;
    let control: HTMLElement | null = null;
    if (!selector) {
      if (last && root.contains(last) && isControl(last)) control = last;
      else if (place) control = findPlace(listControls(root), place);
      control ??= shown === this.question ? findSafe(root) : null;
    }
    control ??= findStart(root, selector || shown.layer.start || "*") ?? findStart(root, "*");
    if (control) this.stand(shown, control);
  }

  press(button: PadButton) {
    const top = this.arrive();
    if (!top) return;
    const own = top.layer.buttons?.[button];
    const at = this.at(top);
    // Clicked by code, so it has to be said whose click it is: nobody asks for the mouse then.
    if (own) askedBy("pad", own);
    else if (button === "south" && at) askedBy("pad", () => at.click());
  }

  step(state: PadState, nowMs: number) {
    const top = this.arrive();
    const seconds = Math.min(100, nowMs - this.steppedAt) / 1000;
    this.steppedAt = nowMs;
    if (!top) return;
    // While the card is up both sticks are still the player's.
    const hasSticks = top.layer.level !== CARD;
    const direction = this.readDirection(state, hasSticks);
    if (this.repeat.step(direction, nowMs, PAD.repeatFirstMs, PAD.repeatMs) > 0 && direction) this.move(top, direction, nowMs);
    if (hasSticks) this.lookAround(top, state, seconds);
  }

  private readDirection({ values, leftX, leftY }: PadState, withStick: boolean): Direction | null {
    let direction: Direction | null = null;
    for (const name of DIRECTIONS) if (values[PAD_BUTTON_INDEX[name]] >= PAD.menuOn) direction = name;
    if (!direction && withStick) {
      const x = Math.abs(leftX);
      const y = Math.abs(leftY);
      if (Math.max(x, y) >= (this.held ? PAD.menuOff : PAD.menuOn)) {
        // Nobody pushes a stick quite straight, and near the corner it must not go to and fro.
        const wasAcross = this.held === "left" || this.held === "right";
        const across = this.held === null ? x > y : wasAcross ? y <= x * CLEARLY : x > y * CLEARLY;
        direction = across ? (leftX > 0 ? "right" : "left") : (leftY > 0 ? "up" : "down");
      }
    }
    if (direction === null) this.armed = true;
    else if (!this.armed) return null;
    this.held = direction;
    return direction;
  }

  private move(top: Entry, direction: Direction, nowMs: number) {
    if (top.layer.move) {
      top.layer.move(direction);
      this.onMove();
      return;
    }
    const root = top.layer.root();
    const from = this.at(top);
    if (!root || !from) return;
    if ((direction === "left" || direction === "right") && usesLeftRight(from)) {
      const isLong = this.repeat.heldFor(nowMs) >= PAD.sliderFastAfterMs;
      askedBy("pad", () => stepSideways(from, direction === "right" ? 1 : -1, isLong ? PAD.sliderFast : 1));
      return;
    }
    const scroller = scrollerOf(from);
    const next = findNext(
      listControls(root).filter((control) => control !== from),
      from.getBoundingClientRect(),
      direction,
      (control) => scroller !== null && scroller.contains(control),
      { row: rowOf(from), rowOf },
    );
    if (!next) return;
    this.stand(top, next);
    this.onMove();
  }

  private lookAround({ layer }: Entry, { values, rightX, rightY }: PadState, seconds: number) {
    const dead = handSettings.pad.deadRight;
    const way = Math.hypot(rightX, rightY);
    const share = way <= dead ? 0 : Math.min(1, (way - dead) / (1 - dead)) / way;
    const model = layer.model?.();
    if (model) {
      const turn = PAD.modelTurn * RADIANS * share * seconds;
      if (turn > 0) model.turnBy(rightX * turn, rightY * turn);
      const nearer = values[PAD_BUTTON_INDEX.r2] - values[PAD_BUTTON_INDEX.l2];
      if (Math.abs(nearer) > PAD.triggerOff) model.zoomBy(Math.exp(PAD.modelZoom * nearer * seconds));
      return;
    }
    if (share === 0) return;
    const { activeElement } = document;
    const scrolled = layer.scroll ? layer.root()?.querySelector(layer.scroll) : activeElement && scrollerOf(activeElement);
    scrolled?.scrollBy(0, -rightY * share * PAD.scrollSpeed * seconds);
  }
}

const DIRECTIONS: readonly Direction[] = ["up", "down", "left", "right"];

export const padFocus = new PadFocus(() => hands.device);
padMenus.current = padFocus;
