import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { CrosshairSettings } from "../types";
import { Crosshair, GunCrosshairs } from "./Crosshair";
import { BoostMark, BoostMarkAhead } from "./BoostMark";
import { subscribeHits, type Hit } from "./hit-events";
import type { HitMarkerKind } from "../scene/runtime/types";

/**
 * Hit marker, damage numbers and the kill pulse. Hits come straight from the
 * game loop (hit-events.ts); nothing outside these components renders for
 * them, and the animations belong to the browser, so each hit starts its own.
 */

/** How long the marker stands before it fades. */
const MARKER_MS: Record<HitMarkerKind, number> = { body: 90, head: 120, kill: 170 };
const MARKER_POP_MS = 60;
const MARKER_FADE_MS = 80;
const MARKER_POP_SCALE = 1.6;
const KILL_PULSE_MS = 450;
const NUMBER_MS = 800;

const KINDS: HitMarkerKind[] = ["body", "head", "kill"];
const KIND_RANK: Record<HitMarkerKind, number> = { body: 0, head: 1, kill: 2 };
const EASE_IN_OUT = "cubic-bezier(0.65, 0, 0.35, 1)";

/** Long enough to reach the screen while the range is still fading in. */
const WARMUP_MS = 400;
let warmedUp = false;

function useHits(onHit: (hit: Hit) => void) {
  const onHitRef = useRef(onHit);
  onHitRef.current = onHit;
  useEffect(() => subscribeHits((hit) => onHitRef.current(hit)), []);
}

/** Two strokes of one shape: a dark edge under the coloured core (App.css). */
const MARKER_PATH = "M4 4L9 9M-4 4L-9 9M4-4L9-9M-4-4L-9-9";

function MarkerShape() {
  return (
    <svg viewBox="-10 -10 20 20" aria-hidden="true">
      <path className="edge" d={MARKER_PATH} />
      <path className="core" d={MARKER_PATH} />
    </svg>
  );
}

function HitMarker() {
  const ref = useRef<HTMLDivElement | null>(null);
  const shown = useRef<{ kind: HitMarkerKind; at: number; animation: Animation } | null>(null);

  useHits(({ kind }) => {
    const element = ref.current;
    if (!element) return;
    // eslint-disable-next-line no-restricted-properties -- real time: the marker is a browser animation, gone while paused
    const now = performance.now();
    const last = shown.current;
    // Pellets of one shot land together: the best one is shown.
    if (last && now - last.at < 5 && KIND_RANK[kind] <= KIND_RANK[last.kind]) return;
    last?.animation.cancel();

    const total = MARKER_MS[kind] + MARKER_FADE_MS;
    const at = (scale: number) => `translate(-50%, -50%) scale(${scale})`;
    element.className = `hit-marker visible ${kind}`;
    const animation = element.animate(
      [
        { opacity: 1, transform: at(MARKER_POP_SCALE), easing: "ease-out" },
        { opacity: 1, transform: at(1), offset: MARKER_POP_MS / total },
        { opacity: 1, transform: at(1), offset: MARKER_MS[kind] / total },
        { opacity: 0, transform: at(1) },
      ],
      { duration: total },
    );
    animation.onfinish = () => {
      element.className = `hit-marker ${kind}`;
    };
    shown.current = { kind, at: now, animation };
  });

  return (
    <div ref={ref} className="hit-marker body">
      <MarkerShape />
    </div>
  );
}

type DamageNumber = Hit & { id: number; hits: number };

function DamageNumbers() {
  const [numbers, setNumbers] = useState<DamageNumber[]>([]);
  const nextId = useRef(0);
  const timers = useRef(new Map<string, number>());

  useEffect(() => {
    const running = timers.current;
    return () => {
      for (const timer of running.values()) window.clearTimeout(timer);
      running.clear();
    };
  }, []);

  useHits((hit) => {
    const { targetId } = hit;
    const id = ++nextId.current;
    setNumbers((previous) =>
      previous.some((entry) => entry.targetId === targetId)
        ? previous.map((entry) =>
          entry.targetId === targetId
            ? {
              ...entry,
              damage: entry.damage + hit.damage,
              kind: hit.kind,
              hits: entry.hits + 1,
            }
            : entry
        )
        : [...previous, { ...hit, id, hits: 1 }]
    );
    window.clearTimeout(timers.current.get(targetId));
    timers.current.set(
      targetId,
      window.setTimeout(() => {
        timers.current.delete(targetId);
        setNumbers((previous) => previous.filter((entry) => entry.targetId !== targetId));
      }, NUMBER_MS),
    );
  });

  if (numbers.length === 0) return null;
  return (
    <div className="damage-numbers-container">
      {numbers.map((entry) => (
        <div
          // A new key per hit: the sum pops and starts its fade again.
          key={`${entry.id}-${entry.hits}`}
          className={`damage-number ${entry.kind}`}
          style={
            {
              "--dmg-font-size": `${Math.min(48, 18 + entry.damage * 0.2)}px`,
            } as CSSProperties
          }
        >
          {Math.round(entry.damage)}
        </div>
      ))}
    </div>
  );
}

/**
 * Shows every marker and number once, too faint to see, as play starts. The
 * first time the browser draws their glow it builds that effect on the GPU,
 * and the game waits for it: about 30 ms in the middle of the first hit.
 */
function HitFeedbackWarmup() {
  const [done, setDone] = useState(warmedUp);

  useEffect(() => {
    if (done) return;
    const timer = window.setTimeout(() => {
      warmedUp = true;
      setDone(true);
    }, WARMUP_MS);
    return () => window.clearTimeout(timer);
  }, [done]);

  if (done) return null;
  return (
    <div className="hit-feedback-warmup" aria-hidden="true">
      {KINDS.map((kind) => (
        <div key={kind}>
          <div className={`hit-marker ${kind}`}>
            <MarkerShape />
          </div>
          <div className="damage-numbers-container">
            <div className={`damage-number ${kind}`}>0123456789</div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** The same behind the menu, so nothing is left for the start of play. */
export function HitFeedbackAhead({ crosshair }: { crosshair: CrosshairSettings }) {
  return (
    <div className="hit-feedback-ahead">
      <HitFeedbackWarmup />
      <KillPulse />
      <BoostMarkAhead />
      {/* The glow round its lines: 60 ms of the graphics card's time. */}
      <div className="crosshair-ahead">
        <Crosshair crosshair={crosshair} />
        {crosshair.special ? <GunCrosshairs crosshair={crosshair} /> : null}
      </div>
    </div>
  );
}

export function HitFeedback({ jumpKey }: { jumpKey: string }) {
  return (
    <>
      <HitFeedbackWarmup />
      <HitMarker />
      <DamageNumbers />
      <BoostMark jumpKey={jumpKey} />
    </>
  );
}

/** Screen edge flash on a kill (App.css: everything follows `--kill-pulse`). */
export function KillPulse() {
  const ref = useRef<HTMLDivElement | null>(null);
  const running = useRef<Animation | null>(null);

  // See HitFeedbackWarmup: the pulse, too, is drawn once.
  useEffect(() => {
    if (warmedUp || !ref.current) return;
    const faint = { "--kill-pulse": 0.03, visibility: "visible" } as Keyframe;
    const animation = ref.current.animate([faint, faint], { duration: WARMUP_MS });
    running.current = animation;
    return () => animation.cancel();
  }, []);

  useHits(({ kind }) => {
    if (kind !== "kill" || !ref.current) return;
    running.current?.cancel();
    running.current = ref.current.animate(
      [
        { "--kill-pulse": 0, visibility: "visible", easing: EASE_IN_OUT },
        { "--kill-pulse": 1, visibility: "visible", offset: 0.35, easing: EASE_IN_OUT },
        { "--kill-pulse": 0, visibility: "visible" },
      ] as Keyframe[],
      { duration: KILL_PULSE_MS },
    );
  });

  return <div ref={ref} className="kill-pulse-overlay" />;
}
