import { useEffect, useRef } from "react";
import { padReader } from "../../input/poll";
import type { PadSettings } from "../../input/pad/pad-settings";

/** Both sticks as they stand now, each with its dead zone as a ring. */
export function StickFields({ pad }: { pad: PadSettings }) {
  const leftRef = useRef<SVGCircleElement>(null);
  const rightRef = useRef<SVGCircleElement>(null);
  const { deadLeft, deadRight, swapSticks } = pad;

  // Written straight into the drawing: React hears nothing of a thumb.
  useEffect(() => {
    const put = (dot: SVGCircleElement | null, x: number, y: number, dead: number) => {
      if (!dot) return;
      // The browser's corners reach past the rim.
      const length = Math.max(1, Math.hypot(x, y));
      dot.setAttribute("cx", (x / length).toFixed(3));
      dot.setAttribute("cy", (-y / length).toFixed(3));
      dot.classList.toggle("is-out", Math.hypot(x, y) > dead);
    };
    let frame = 0;
    const draw = () => {
      frame = requestAnimationFrame(draw);
      const state = padReader.pad?.state;
      put(leftRef.current, state?.leftX ?? 0, state?.leftY ?? 0, deadLeft);
      put(rightRef.current, state?.rightX ?? 0, state?.rightY ?? 0, deadRight);
    };
    draw();
    return () => cancelAnimationFrame(frame);
  }, [deadLeft, deadRight]);

  return (
    <div className="pad-sticks">
      <figure>
        <svg viewBox="-1.12 -1.12 2.24 2.24" aria-hidden="true">
          <circle r="1" className="pad-stick-rim" />
          <circle r={deadLeft} className="pad-stick-dead" />
          <circle ref={leftRef} r="0.09" className="pad-stick-dot" />
        </svg>
        <figcaption>Left stick: {swapSticks ? "look" : "move"}</figcaption>
      </figure>
      <figure>
        <svg viewBox="-1.12 -1.12 2.24 2.24" aria-hidden="true">
          <circle r="1" className="pad-stick-rim" />
          <circle r={deadRight} className="pad-stick-dead" />
          <circle ref={rightRef} r="0.09" className="pad-stick-dot" />
        </svg>
        <figcaption>Right stick: {swapSticks ? "move" : "look"}</figcaption>
      </figure>
    </div>
  );
}
