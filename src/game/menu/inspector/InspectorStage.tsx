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
 * The live 3D picture with its views under it, the same on both pages. It reaches under the page's panels:
 * `getRoom` says how far, in rem at the top and bottom. The first view is the one that puts everything back.
 */
export function InspectorStage({ inspector, status, label, views, getRoom, fallback, extra, children }: {
  inspector: Inspector | null | undefined;
  status: StageStatus;
  label: string;
  views: readonly { id: string; name: string }[];
  getRoom: () => Room;
  /** Stands in while the model is late or missing. */
  fallback: ReactNode;
  extra?: ReactNode;
  children?: ReactNode;
}) {
  const host = useRef<HTMLDivElement>(null);
  const roomRef = useRef(getRoom);
  const [view, setView] = useState<string | null>(views[0].id);
  const [close, setClose] = useState(false);

  useEffect(() => {
    if (!inspector || !host.current) return;
    const live = inspector.view;
    const place = () => {
      const room = roomRef.current();
      const rem = parseFloat(getComputedStyle(document.documentElement).fontSize);
      live.setRoom({ ...room, top: room.top * rem, bottom: room.bottom * rem });
    };
    place();
    // Back in its first view, as the buttons are. Listened to only then: it may still show the other page's model.
    live.attach(host.current);
    live.onView = (next, near) => {
      setView(next);
      setClose(near);
    };
    const watch = new ResizeObserver(place);
    watch.observe(host.current);
    return () => {
      watch.disconnect();
      live.onView = null;
      live.attach(null);
    };
  }, [inspector]);

  // The right stick turns what stands here.
  const front = views[0].id;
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
          else if (event.key === "0") live.look(views[0].id);
          else return;
          event.preventDefault();
        }}
      />
      {hidden ? <div className="gt-inspect-fallback">{fallback}</div> : null}
      {children}
      <div className="gt-inspect-bar">
        {inspector === null ? null : (
          <div className="gt-view-row">
            <div role="group" aria-label="View">
              {views.map(({ id, name }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={id === view}
                  className={`gt-view${id === view ? " is-on" : ""}`}
                  onClick={() => inspector?.view.look(id)}
                >
                  {name}
                </button>
              ))}
            </div>
            {extra}
          </div>
        )}
        {inspector !== null && byPad
          ? (
            <PadHints
              hints={[
                { pictures: ["rightStick"], text: "Turn" },
                { pictures: ["l2", "r2"], text: "Zoom" },
                { pictures: ["r3"], text: views[0].name },
              ]}
            />
          )
          : <p>{inspector === null ? "The 3D view could not start." : isPhone ? "Drag to turn, two fingers to zoom" : "Drag to turn, scroll to zoom"}</p>}
      </div>
    </section>
  );
}
