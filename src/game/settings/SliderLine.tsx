import { type PointerEvent, type ReactNode, useRef } from "react";
import { isPhone } from "../phone/phone-profile";
import { FingerSlide, numberAt, type SliderScale, type SlideAsks } from "./finger-slide";

/** As wide as the knob in phone.css, in points. */
const KNOB = 20.8;

type SliderLineProps = SliderScale & {
  value: number;
  onChange: (value: number) => void;
};

/** The line with the knob of a slider in the settings. */
export function SliderLine(props: SliderLineProps) {
  const { value, onChange, ...scale } = props;
  const line = <input type="range" {...scale} value={value} onChange={(event) => onChange(Number(event.currentTarget.value))} />;
  return isPhone ? <FingerSlider {...props}>{line}</FingerSlider> : line;
}

/**
 * On a phone the browser's slider takes its number where the finger lands, also when it only wants to slide the
 * list. So the finger belongs to this cover, and the slider under it keeps the keys and the controller.
 */
function FingerSlider({ min, max, step, value, onChange, children }: SliderLineProps & { children: ReactNode }) {
  const finger = useRef<{ id: number; slide: FingerSlide; before: number; given: number } | null>(null);
  /** Where the last finger landed, if it was a tap. It rolls a little on its way off. */
  const tapAt = useRef<number | null>(null);

  const give = (next: number) => {
    const now = finger.current;
    if (next === (now?.given ?? value)) return;
    if (now) now.given = next;
    onChange(next);
  };
  const giveAt = (cover: HTMLElement, x: number) => give(numberAt(x, cover.getBoundingClientRect(), KNOB, { min, max, step }));
  const answer = (asks: SlideAsks, { currentTarget, clientX }: PointerEvent<HTMLElement>) => {
    if (asks === "take") giveAt(currentTarget, clientX);
    if (asks === "putBack" && finger.current) give(finger.current.before);
  };
  const end = (event: PointerEvent<HTMLElement>, isCancelled: boolean) => {
    const now = finger.current;
    if (now?.id !== event.pointerId) return;
    if (isCancelled) answer(now.slide.cancel(), event);
    tapAt.current = now.slide.isTap(event.timeStamp) ? now.slide.fromX : null;
    finger.current = null;
  };

  return (
    <span
      className="finger-slider"
      onPointerDown={(event) => {
        // The first finger of a new touch: whoever was here before is gone.
        if (finger.current && !event.isPrimary) return;
        finger.current = { id: event.pointerId, slide: new FingerSlide(event.clientX, event.clientY, event.timeStamp), before: value, given: value };
        event.currentTarget.setPointerCapture(event.pointerId);
      }}
      onPointerMove={(event) => {
        const now = finger.current;
        if (now?.id === event.pointerId) answer(now.slide.moveTo(event.clientX, event.clientY), event);
      }}
      onPointerUp={(event) => end(event, false)}
      onPointerCancel={(event) => end(event, true)}
      onClick={(event) => {
        // A controller presses the slider itself, at no place.
        if (event.target !== event.currentTarget) return;
        // The arrow keys of a keyboard on a tablet go on from here.
        event.currentTarget.querySelector("input")?.focus({ preventScroll: true });
        if (tapAt.current !== null) giveAt(event.currentTarget, tapAt.current);
        tapAt.current = null;
      }}
    >
      {children}
    </span>
  );
}
