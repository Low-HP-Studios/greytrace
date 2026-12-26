/** What a controller can stand on: real controls of the page, clicked for real. */

const CONTROLS =
  'button, a[href], input[type="range"], input[type="checkbox"], [role="radio"], [role="tab"], [role="group"][tabindex="0"]';
/** The small buttons beside a slider do what left and right on it do. The browser opens a file only for a mouse or a key. */
const LEFT_OUT = '.range-step-btn, :disabled, [aria-disabled="true"], [data-needs-mouse]';
const HIDDEN = '[inert], [hidden], [aria-hidden="true"]';

const isShown = (element: HTMLElement) =>
  element.getClientRects().length > 0 && getComputedStyle(element).visibility !== "hidden";

export const isControl = (element: Element): element is HTMLElement =>
  element.matches(CONTROLS) && !element.matches(LEFT_OUT) && !element.closest(HIDDEN) && isShown(element as HTMLElement);

export const listControls = (root: Element): HTMLElement[] =>
  [...root.querySelectorAll<HTMLElement>(CONTROLS)].filter(isControl);

/** The first control that fits `selector`, or the first one inside a place that does. */
export function findStart(root: Element, selector: string): HTMLElement | null {
  for (const place of root.querySelectorAll<HTMLElement>(selector)) {
    if (isControl(place)) return place;
    const [first] = listControls(place);
    if (first) return first;
  }
  return null;
}

/** The answer to a question that changes nothing. */
export const findSafe = (question: Element): HTMLElement | null =>
  findStart(question, "[data-safe]") ?? listControls(question).pop() ?? null;

/** The part of the page that scrolls and holds this control. */
export function scrollerOf(element: Element): Element | null {
  for (let at = element.parentElement; at; at = at.parentElement) {
    if (at.scrollHeight > at.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(at).overflowY)) return at;
  }
  return null;
}

/** Left and right belong to the control itself: a slider, or a chart with its days. */
export const usesLeftRight = (element: Element) => element.matches('input[type="range"], [role="group"]');

/** Steps to the left or right. The page hears of it as from the mouse or the arrow keys. */
export function stepSideways(element: HTMLElement, by: -1 | 1, times: number) {
  if (element.matches('input[type="range"]')) {
    const slider = element as HTMLInputElement;
    const before = slider.value;
    if (by > 0) slider.stepUp(times);
    else slider.stepDown(times);
    // React listens to this one, and sees by the value that something changed.
    if (slider.value !== before) slider.dispatchEvent(new Event("input", { bubbles: true }));
    return;
  }
  element.dispatchEvent(new KeyboardEvent("keydown", { key: by > 0 ? "ArrowRight" : "ArrowLeft", bubbles: true, cancelable: true }));
}

/** The line of the settings a control stands in: its name on the left, the control itself often far to the right. */
export const rowOf = (element: Element): DOMRect | null =>
  element.closest(".range-field, .switch-row, .keybind-row, .field-row")?.getBoundingClientRect() ?? null;

/** Into view with its name beside it, not only the slider or switch itself. */
export function bringIntoView(element: HTMLElement) {
  (element.closest(".range-field, .switch-row, .keybind-row") ?? element).scrollIntoView({ block: "nearest", inline: "nearest" });
}

/** To find a control again after its page was built anew: what it says, and its place among the others. */
export type Place = { index: number; name: string };

const nameOf = (element: HTMLElement) =>
  element.id || element.dataset.option || element.getAttribute("aria-label") || element.textContent || "";

export const placeOf = (controls: readonly HTMLElement[], element: HTMLElement): Place => ({
  index: controls.indexOf(element),
  name: nameOf(element),
});

export function findPlace(controls: readonly HTMLElement[], { index, name }: Place): HTMLElement | null {
  const there = controls[index];
  if (there && nameOf(there) === name) return there;
  return (name && controls.find((control) => nameOf(control) === name)) || null;
}
