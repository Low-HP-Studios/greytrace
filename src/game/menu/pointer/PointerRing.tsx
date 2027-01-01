import { useEffect, useRef } from "react";
import { hands } from "../../input/hands";
import { type Box, RING, RingMotion } from "./ring";
import "./pointer.css";

/** What the ring closes round. */
const CLICKABLE = 'button, a[href], select, summary, label, input, [role="button"], [role="radio"], [role="tab"]';
/** There he drags the model, or writes. */
const LEFT_OUT = '.gt-inspect-view, textarea, input[type="text"], input[type="number"], input[type="search"]';
const OFF = ':disabled, [aria-disabled="true"]';
/** These move the focus by the keyboard: the page then shows where he is, and the ring goes until the mouse moves. */
const KEYS = new Set(["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End"]);

const canFollow = () =>
  hands.device === "mouse" && matchMedia("(hover: hover) and (pointer: fine)").matches &&
  !matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * What follows the pointer in the menu, the pause and the gun rack. The pointer itself is a cursor of the system
 * (pointer.css), so it is never late; this ring is only decoration. It is not there during play. It runs on frames of
 * its own, only while something moves, and writes straight into its elements.
 */
export function PointerRing({ active }: { active: boolean }) {
  const ring = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = ring.current;
    if (!active || !element) return;
    const corners = [...element.children] as HTMLElement[];
    const motion = new RingMotion();
    const pointer = { x: 0, y: 0, over: null as Element | null, on: false };
    const target: Box = { x: 0, y: 0, w: RING.free, h: RING.free };
    let frame = 0;
    let last = 0;
    let gone = false;

    const look = (under: Element | null) => {
      const left = under?.closest(LEFT_OUT);
      const over = left ? null : under?.closest(CLICKABLE) ?? null;
      pointer.over = over?.matches(OFF) ? null : over;
      return !left;
    };

    const draw = (time: number) => {
      const seconds = last ? Math.min(0.05, (time - last) / 1000) : 1 / 60;
      last = time;
      frame = 0;
      // What he was on may be gone, or another page has come under the pointer that stands still.
      if (pointer.on && !pointer.over?.isConnected) pointer.on = look(document.elementFromPoint(pointer.x, pointer.y));
      const on = pointer.on && canFollow();
      element.classList.toggle("is-on", on);
      if (!on) {
        motion.reset();
        last = 0;
        return;
      }
      const box = pointer.over?.getBoundingClientRect();
      const locked = box !== undefined && box.width > 0;
      target.x = locked ? box.x + box.width / 2 : pointer.x;
      target.y = locked ? box.y + box.height / 2 : pointer.y;
      target.w = locked ? box.width + RING.room : RING.free;
      target.h = locked ? box.height + RING.room : RING.free;
      const moves = motion.step(seconds, target, locked);
      element.classList.toggle("is-locked", locked);
      const { x, y, w, h } = motion.box;
      for (let at = 0; at < 4; at += 1) {
        const right = at === 1 || at === 2;
        const low = at > 1;
        corners[at].style.transform =
          `translate(${x + (right ? w / 2 - 10 : -w / 2)}px, ${y + (low ? h / 2 - 10 : -h / 2)}px) rotate(${at * 90}deg)`;
      }
      if (moves) frame = requestAnimationFrame(draw);
      else last = 0;
    };
    const wake = () => {
      if (!frame && !gone) frame = requestAnimationFrame(draw);
    };

    const onMove = (event: PointerEvent) => {
      pointer.on = event.pointerType === "mouse" && look(event.target instanceof Element ? event.target : null);
      pointer.x = event.clientX;
      pointer.y = event.clientY;
      wake();
    };
    const onDown = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") pointer.on = false;
      else motion.press();
      wake();
    };
    // The page under it has moved on or is another one: look again, a frame after React has drawn it.
    const onChange = () => {
      if (!pointer.on) return;
      pointer.over = null;
      requestAnimationFrame(wake);
    };
    const hide = () => {
      pointer.on = false;
      wake();
    };
    const onKey = (event: KeyboardEvent) => {
      if (KEYS.has(event.key)) hide();
      else onChange();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onDown, { passive: true });
    window.addEventListener("click", onChange);
    window.addEventListener("scroll", onChange, { passive: true, capture: true });
    window.addEventListener("resize", onChange);
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", hide);
    document.documentElement.addEventListener("pointerleave", hide);
    const forget = hands.onDevice(wake);
    return () => {
      gone = true;
      cancelAnimationFrame(frame);
      element.classList.remove("is-on");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onDown);
      window.removeEventListener("click", onChange);
      window.removeEventListener("scroll", onChange, { capture: true });
      window.removeEventListener("resize", onChange);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", hide);
      document.documentElement.removeEventListener("pointerleave", hide);
      forget();
    };
  }, [active]);

  return (
    <div ref={ring} className="gt-ring" aria-hidden="true">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}
