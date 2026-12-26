import { BUTTON, type ButtonPlace, PLACES } from "./names";

/** Parts that move every frame; the page writes into them itself. */
export type PadParts = {
  buttons: Partial<Record<ButtonPlace, HTMLElement | null>>;
  sticks: (HTMLElement | null)[];
  words: Partial<Record<"l2" | "r2" | "l3" | "r3", HTMLElement | null>>;
  fireLine: HTMLElement | null;
};

const percent = (value: number) => `${Math.round(value * 100)}%`;
const write = (element: HTMLElement | null | undefined, text: string) => {
  if (element && element.textContent !== text) element.textContent = text;
};

/** Once per frame. */
export function drawPad({ buttons, sticks, words, fireLine }: PadParts, pad: Gamepad | null, fireOn: number): void {
  for (const key of PLACES) {
    const { value = 0, pressed = false } = pad?.buttons[BUTTON[key]] ?? {};
    const element = buttons[key];
    if (!element) continue;
    element.style.setProperty("--pull", String(value));
    element.classList.toggle("is-down", pressed || value > 0.5);
    if (key === "l2" || key === "r2") write(words[key], percent(value));
  }
  fireLine?.style.setProperty("left", percent(fireOn));
  for (const index of [0, 1]) {
    const x = pad?.axes[2 * index] ?? 0;
    const y = pad?.axes[2 * index + 1] ?? 0;
    const length = Math.hypot(x, y);
    const dot = sticks[index];
    dot?.style.setProperty("left", percent(0.5 + x / 2));
    dot?.style.setProperty("top", percent(0.5 + y / 2));
    write(words[index === 0 ? "l3" : "r3"], length < 0.001 ? "at rest" : `${percent(length)} out`);
  }
}
