import { type ReactNode, useEffect, useRef, useState } from "react";
import { PadHints } from "../../hud/PadPrint";
import { padModel } from "../../input/focus/pad-model";
import { useDevice } from "../../input/hands";
import { isPhone } from "../../phone/phone-profile";
import type { Inspector } from "./inspector";
import type { Room } from "./live-view";
import type { StageStatus } from "./stage-status";

const TURN_KEYS: Record<string, readonly [yaw: number, tilt: number]> = {
  ArrowLeft: [-0.26, 0],
  ArrowRight: [0.26, 0],
  ArrowUp: [0, 0.16],
  ArrowDown: [0, -0.16],
};
const ZOOM_KEYS: Record<string, number> = { "+": 1.3, "=": 1.3, "-": 1 / 1.3, _: 1 / 1.3 };

/**
 * The live 3D picture in the middle of Customize, with what one can try under it. It reaches up under the tabs and a little
 * under the columns beside it: `getRoom` says how far, in rem. `front` is the view that puts everything back.
 */
export function InspectorStage({ inspector, status, label, front, getRoom, onView, fallback, tries, children }: {
  inspector: Inspector | null | undefined;
  status: StageStatus;
  label: string;
  front: string;
  getRoom: () => Room;
  /** The view he looks from, null once he has turned it by hand. Keep it stable. */
  onView?: (view: string | null) => void;
  /** Stands in while the model is late or missing. */
  fallback: ReactNode;
  tries: ReactNode;
  /** The name over it. */
  children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const latestRoom = useRef(getRoom);
  const [close, setClose] = useState(false);

  useEffect(() => {
    latestRoom.current = getRoom;
  });
  useEffect(() => {
    if (!inspector || !host.current) return;
    const live = inspector.view;
    const place = () => {
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      const { left, right, top, bottom } = latestRoom.current();
      live.setRoom({ left: left * rem, right: right * rem, top: top * rem, bottom: bottom * rem });
    };
    place();
    // Back in its first view. Listened to only then: it may still show the other page's model.
    live.attach(host.current);
    onView?.(front);
    live.onView = (next, near) => {
      onView?.(next);
      setClose(near);
    };
    const watch = new ResizeObserver(place);
    watch.observe(host.current);
    return () => {
      watch.disconnect();
      live.onView = null;
      live.attach(null);
    };
  }, [inspector, front, onView]);

  // The right stick turns what stands here.
  useEffect(() => {
    if (!inspector) return;
    const model = { view: inspector.view, front: () => inspector.view.look(front) };
    padModel.current = model;
    return () => {
      if (padModel.current === model) padModel.current = null;
    };
  }, [front, inspector]);

  const byPad = useDevice() === "pad";
  const hidden = status !== "shown";
  const hint = inspector === null
    ? "The 3D view could not start."
    : isPhone ? "Drag to turn, two fingers to zoom" : "Drag to turn, scroll to zoom";
  return (
    <section className={`gt-inspect${close && !hidden ? " is-close" : ""}`} aria-label={label}>
      <div
        ref={host}
        className={`gt-inspect-view${hidden ? " is-hidden" : ""}`}
        role="application"
        aria-label={`${label}. Arrow keys turn it, plus and minus zoom, 0 puts it back.`}
        tabIndex={0}
        onKeyDown={(event) => {
          if (event.ctrlKey || event.altKey || event.metaKey) return;
          const live = inspector?.view;
          const turn = TURN_KEYS[event.key];
          const zoom = ZOOM_KEYS[event.key];
          if (!live) return;
          if (turn) live.turnBy(...turn);
          else if (zoom) live.zoomBy(zoom);
          else if (event.key === "0") live.look(front);
          else return;
          event.preventDefault();
        }}
      />
      {hidden ? <div className="gt-inspect-fallback">{fallback}</div> : null}
      {children}
      <div className="gt-tries">
        {inspector !== null && byPad
          ? <PadHints hints={[{ pictures: ["rightStick"], text: "Turn" }, { pictures: ["l2", "r2"], text: "Zoom" }]} />
          : <p>{hint}</p>}
        <div role="group" aria-label="Try it">{tries}</div>
      </div>
    </section>
  );
}
