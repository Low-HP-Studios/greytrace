import type { MovementMap, MovementMapId } from "../../../sim/maps/moves/movement-map";
import { createPathSample, PATH_HZ, RunPath } from "../../../sim/maps/moves/run-path";
import { getCleanRun } from "../../moves/ghost-choice";

/** The box it is drawn in. */
const WIDE = 200;
const HIGH = 54;
/** Heights count this much more than lengths, or a short map would be a flat line. */
const STEEPER = 2.4;

type Route = { way: string; hands: string; gates: readonly { x: number; y: number }[] };
const routes: Partial<Record<MovementMapId, Route | null>> = {};

/** The way of a run without a fault, from the side and pulled straight: how long, how high, where hands or feet go on a wall. */
function getRoute(map: MovementMap): Route | null {
  const known = routes[map.id];
  if (known !== undefined) return known;
  const run = getCleanRun(map);
  const path = RunPath.decode(run?.path);
  if (!run || !path) return routes[map.id] = null;
  const at = createPathSample();
  const points: { x: number; y: number; hands: boolean }[] = [];
  let x = 0;
  let before: { x: number; z: number } | null = null;
  for (let i = 0; i < path.count && path.at(i / PATH_HZ, at); i += 1) {
    if (before) x += Math.hypot(at.x - before.x, at.z - before.z);
    before = { x: at.x, z: at.z };
    points.push({ x, y: at.y, hands: at.mode === "wall" || at.mode === "over" });
  }
  const low = Math.min(...points.map(({ y }) => y));
  const high = Math.max(...points.map(({ y }) => y));
  const byX = (WIDE - 8) / x;
  const byY = Math.min(byX * STEEPER, (HIGH - 10) / (high - low));
  const spot = (point: { x: number; y: number }) => ({ x: 4 + point.x * byX, y: HIGH - 5 - (point.y - low) * byY });
  const text = ({ x: px, y: py }: { x: number; y: number }) => `${px.toFixed(1)} ${py.toFixed(1)}`;
  let hands = "";
  points.forEach((point, i) => {
    if (i > 0 && point.hands) hands += `M${text(spot(points[i - 1]))}L${text(spot(point))}`;
  });
  return routes[map.id] = {
    way: `M${points.map((point) => text(spot(point))).join("L")}`,
    hands,
    gates: [0, ...run.splitsS].map((s) => spot(points[Math.min(points.length - 1, Math.round(s * PATH_HZ))])),
  };
}

export function RouteLine({ map }: { map: MovementMap }) {
  const route = getRoute(map);
  if (!route) return null;
  return (
    <svg className="gt-mv-route" viewBox={`0 0 ${WIDE} ${HIGH}`} aria-hidden="true">
      <path className="is-way" d={route.way} />
      <path className="is-hands" d={route.hands} />
      {route.gates.map(({ x, y }, i) => <circle key={i} cx={x.toFixed(1)} cy={y.toFixed(1)} r="2.6" />)}
    </svg>
  );
}
