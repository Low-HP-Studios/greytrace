import { type PointerEvent, useState } from "react";
import { getWeapon, hitsToKill, type WeaponId } from "../weapons/catalog";
import { type GunRules, shotKick } from "../weapons/gun-rules";
import { RecoilSpring } from "../weapons/recoil-spring";
import { shotTimeMs, todaysGun, valuesForPathEnd } from "./gun-values";
import type { Tuner } from "./tuner-store";

const STEP_MS = 1000 / 240;
const RAD = 180 / Math.PI;
/** Drawn wider than high, in degrees; the picture grows with the path. */
const SIDE_ROOM = 1.5;
const LEAST_TOP = 3;
const BELOW = 1.2;
/** A long magazine of a slow gun says nothing new after this. */
const MOST_MS = 12_000;
/** A standing target at 20 m, aimed at the chest: head, shoulders and legs in degrees from there. */
const HEAD_TOP = 1.5;
const FEET = -3.6;
/** The lines run on where the picture is wider than the path. */
const GRID_SIDE = 90;

type Spot = readonly [right: number, up: number];
type Spray = { line: Spot[]; shots: Spot[] };

/** Where the sight goes over a magazine fired as fast as the gun can, with the mouse left alone: the game's own spring. */
function fireMagazine(gun: GunRules): Spray {
  const spring = new RecoilSpring();
  const line: Spot[] = [[0, 0]];
  const shots: Spot[] = [];
  let pitch = 0;
  let yaw = 0;
  const lastShotMs = Math.min(MOST_MS, shotTimeMs(gun, gun.magazine));
  for (let now = 0; now <= lastShotMs + 60; now += STEP_MS) {
    while (shots.length < gun.magazine && shotTimeMs(gun, shots.length + 1) <= now) {
      shots.push(line[line.length - 1]);
      spring.addKick(shotKick(gun, shots.length - 1), now);
    }
    spring.step(STEP_MS / 1000, now);
    pitch += spring.aimPitch;
    yaw += spring.aimYaw;
    line.push([-(yaw + spring.punchYaw) * RAD, (pitch + spring.punchPitch) * RAD]);
  }
  return { line, shots };
}

function reach({ line }: Spray) {
  let side = 0;
  let top = 0;
  for (const [right, up] of line) {
    side = Math.max(side, Math.abs(right));
    top = Math.max(top, up);
  }
  return { side, top };
}

const points = (line: readonly Spot[]) => line.map(([right, up]) => `${right.toFixed(3)},${(-up).toFixed(3)}`).join(" ");

type RecoilDrawingProps = { gun: WeaponId; tuner: Tuner };

/**
 * The path of a whole magazine on a target 20 m away, over today's in grey.
 * The end of an automatic gun's path can be dragged.
 */
export function RecoilDrawing({ gun, tuner }: RecoilDrawingProps) {
  const rules = getWeapon(gun);
  const now = fireMagazine(rules);
  const before = fireMagazine(todaysGun(gun));
  const [frame, setFrame] = useState<{ side: number; top: number } | null>(null);
  const [nowReach, todayReach] = [reach(now), reach(before)];
  // Room to grow, so that a slider moves the path and not the scale. Held still under the mouse.
  const { side, top } = frame ?? {
    side: Math.max(todayReach.side * 1.4, nowReach.side) + SIDE_ROOM,
    top: Math.max(LEAST_TOP, todayReach.top * 1.4, nowReach.top + 0.4),
  };
  const width = side * 2;
  const height = top + BELOW;
  const unit = Math.max(width, height) / 100;
  const kill = hitsToKill(gun, "body", 0);
  const end = now.shots[now.shots.length - 1];
  const canDrag = rules.fireMode === "auto" && now.shots.length > 1;

  const drag = (event: PointerEvent<SVGCircleElement>) => {
    if (!frame) return;
    const matrix = event.currentTarget.ownerSVGElement?.getScreenCTM()?.inverse();
    if (!matrix) return;
    const spot = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix);
    tuner.put(valuesForPathEnd(gun, Math.max(0, -spot.y), spot.x), undefined, `${gun}.path`);
  };

  return (
    <figure className="gt-tune-recoil">
      <svg viewBox={`${-side} ${-top} ${width} ${height}`} role="img" aria-label={`Recoil path of the ${rules.name}, today's in grey`}>
        <g className="gt-tune-recoil-man">
          <circle cx={0} cy={-(HEAD_TOP - 0.36)} r={0.36} />
          <rect x={-0.7} y={-(HEAD_TOP - 0.85)} width={1.4} height={HEAD_TOP - 0.85 - FEET} rx={0.35} />
        </g>
        {Array.from({ length: Math.floor(top) }, (_, index) => (
          <line key={index} className="gt-tune-recoil-grid" x1={-GRID_SIDE} x2={GRID_SIDE} y1={-(index + 1)} y2={-(index + 1)} />
        ))}
        <g className="gt-tune-recoil-today">
          <polyline points={points(before.line)} strokeWidth={unit * 0.8} />
          {before.shots.map(([right, up], index) => <circle key={index} cx={right} cy={-up} r={unit * 1} />)}
        </g>
        <g className="gt-tune-recoil-now">
          <polyline points={points(now.line)} strokeWidth={unit * 0.6} />
          {now.shots.map(([right, up], index) => (
            <circle
              key={index}
              className={index < kill ? "is-kill" : ""}
              cx={right}
              cy={-up}
              r={unit * (index < kill ? 1.5 : 0.9)}
            />
          ))}
        </g>
        {canDrag
          ? (
            <circle
              className="gt-tune-recoil-handle"
              cx={end[0]}
              cy={-end[1]}
              r={unit * 4}
              strokeWidth={unit * 0.8}
              onPointerDown={(event) => {
                event.currentTarget.setPointerCapture(event.pointerId);
                setFrame({ side, top });
              }}
              onPointerMove={drag}
              onPointerUp={() => setFrame(null)}
              onPointerCancel={() => setFrame(null)}
            />
          )
          : null}
      </svg>
      <figcaption>
        <span className="is-now">Now</span>
        <span className="is-today">Today</span>
        <span>One magazine, mouse not moved</span>
        <span>White: shots to kill</span>
        <span title="One line is 1°">Target at 20 m</span>
        {canDrag ? <span>Drag the ring</span> : null}
      </figcaption>
    </figure>
  );
}
