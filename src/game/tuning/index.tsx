import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { setCountingBlock } from "../career/counting";
import { requestStillStep } from "../scene/runtime/range-frame";
import { getSession, pauseSession, resumeSession, subscribeSession } from "../session";
import { TUNING_TABS } from "./tabs";
import { countChanges, createTuner } from "./tuner-store";
import { TunerMark } from "./TunerMark";
import { TunerMenu } from "./TunerMenu";
import { TuningBook } from "./values";
import "./tuning.css";

/**
 * The tuning menu: dev server only, loaded by main.tsx behind
 * `import.meta.env.DEV`, so a build holds none of it. It has a React root of
 * its own beside the game's and costs nothing per frame.
 *
 * To the session it is the pause menu: `pauseSession` frees the mouse and
 * `resumeSession` takes it back, with all their rules for focus, fullscreen and
 * refusals. Only the picture differs: while the tuning menu is open, a style
 * hides the pause menu (tuning.css), and any way out of the pause closes it.
 * So the range stands too: a gun given from here goes into the hands, and a
 * changed number into the picture, by a few still steps (range-frame.ts).
 */
/** Under Esc, left of 1; shown as "~". */
const OPEN_KEY = "Backquote";
/** Far from the keys of play: nobody swaps his numbers by accident. */
const SWAP_KEY = "F9";

const tuner = createTuner(new TuningBook(TUNING_TABS), window.localStorage);

// Shots with changed numbers say nothing about the player: they do not count for the career.
setCountingBlock(() => countChanges(tuner.get().slots[tuner.get().active]) > 0);

function openMenu() {
  const { phase, overlay } = getSession();
  // The gun rack has its own way out.
  if (phase !== "playing" || overlay === "guns") return;
  tuner.setOpen(true);
  pauseSession();
}

tuner.subscribe(() => {
  requestStillStep();
  document.documentElement.toggleAttribute("data-tuning-open", tuner.get().open);
});
subscribeSession(() => {
  const { phase, overlay } = getSession();
  if (phase !== "playing" || overlay !== "pause") tuner.setOpen(false);
});

/** Esc closes on the release, like the pause menu: then the browser is done with the key. */
let closeOnRelease = false;
document.addEventListener("fullscreenchange", () => {
  // Holding Esc left fullscreen: letting go of it must not start play.
  closeOnRelease = false;
});

const isEditing = (target: EventTarget | null) =>
  target instanceof Element && target.matches("input:not([type='range']), textarea");

// Before every other listener: these keys are the menu's alone.
window.addEventListener("keydown", (event) => {
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  const { open } = tuner.get();
  const take = () => {
    event.preventDefault();
    event.stopImmediatePropagation();
  };
  if (event.code === OPEN_KEY && getSession().phase === "playing") {
    take();
    if (event.repeat) return;
    if (open) resumeSession();
    else openMenu();
  } else if (event.code === SWAP_KEY && !open && document.pointerLockElement !== null) {
    take();
    if (!event.repeat) tuner.swap();
  } else if (event.code === "Escape" && open && !isEditing(event.target)) {
    take();
    if (!event.repeat) closeOnRelease = true;
  }
}, true);

window.addEventListener("keyup", (event) => {
  if (event.code !== "Escape" || !closeOnRelease) return;
  closeOnRelease = false;
  event.stopImmediatePropagation();
  if (tuner.get().open) resumeSession();
}, true);

const container = document.createElement("div");
container.id = "gt-tuning";
document.body.append(container);
createRoot(container).render(
  <StrictMode>
    <TunerMark tuner={tuner} />
    <TunerMenu tuner={tuner} onPlay={resumeSession} />
  </StrictMode>,
);
