import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { SALTERN_BOUNDS, SALTERN_PANS } from "../../../sim/maps/saltern";
import { beachHeight } from "../beach/beach-layout";
import { seededRandom } from "../beach/beach-props-layout";
import { SALTERN_LAND } from "../beach/land";
import { GREYBOX_SURFACE, TriangleSink } from "../greybox-geometry";
import { MAP_COLORS } from "../map-palette";
import { SHED_ROOF, SHED_TRUSSES, STORE_ROOF, timberAt } from "./saltern-map";

/**
 * What makes the blocks of Saltern a salt works: roofs, doors and beams, sluice
 * wheels and pipes, the wind pump, and the heaps behind the wall. None of it has
 * collision, so all of it is out of reach or lies within a few centimetres of a
 * block. Two merged meshes, and the wheel, which turns.
 */

type Point = readonly [x: number, y: number, z: number];
const at = ([x, y, z]: Point) => new THREE.Vector3(x, y, z);
const SIDES = [-1, 1] as const;

/** The middle of the wind pump's wheel; it looks west and east along the map. */
export const WHEEL_AT: Point = [0.42, 9.3, 0];
const WHEEL_RADIUS = 1.75;

/** A box from its middle and half its three sides. */
function orientedBox(sink: TriangleSink, middle: THREE.Vector3, x: THREE.Vector3, y: THREE.Vector3, z: THREE.Vector3, color: THREE.Color) {
  const v = (sx: number, sy: number, sz: number) => middle.clone().addScaledVector(x, sx).addScaledVector(y, sy).addScaledVector(z, sz);
  sink.quad(v(-1, 1, -1), v(-1, 1, 1), v(1, 1, 1), v(1, 1, -1), color);
  sink.quad(v(-1, -1, -1), v(1, -1, -1), v(1, -1, 1), v(-1, -1, 1), color);
  sink.quad(v(1, -1, 1), v(1, -1, -1), v(1, 1, -1), v(1, 1, 1), color);
  sink.quad(v(-1, -1, -1), v(-1, -1, 1), v(-1, 1, 1), v(-1, 1, -1), color);
  sink.quad(v(-1, -1, 1), v(1, -1, 1), v(1, 1, 1), v(-1, 1, 1), color);
  sink.quad(v(1, -1, -1), v(-1, -1, -1), v(-1, 1, -1), v(1, 1, -1), color);
}

/** A beam between two points; `high` is its side that stands nearest to upright. */
function beam(sink: TriangleSink, from: Point, to: Point, wide: number, high: number, color: THREE.Color) {
  const a = at(from);
  const b = at(to);
  const along = b.clone().sub(a);
  const x = along.clone().multiplyScalar(0.5);
  along.normalize();
  const side = Math.abs(along.y) > 0.99 ? new THREE.Vector3(0, 0, 1) : new THREE.Vector3().crossVectors(along, new THREE.Vector3(0, 1, 0)).normalize();
  const up = new THREE.Vector3().crossVectors(side, along);
  orientedBox(sink, a.add(b).multiplyScalar(0.5), x, up.multiplyScalar(high / 2), side.multiplyScalar(wide / 2), color);
}

/** A flat shape seen from both sides. */
function sheet(sink: TriangleSink, a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, color: THREE.Color) {
  sink.triangle(a, b, c, color);
  sink.triangle(a, c, b, color);
}

const { painted, timber, salt } = GREYBOX_SURFACE;
const FRAME = new THREE.Color(MAP_COLORS.frame);
const ROOF = new THREE.Color(MAP_COLORS.roof);
const SALT = new THREE.Color(MAP_COLORS.salt);
/** Beams and trims, a shade darker than the boards beside them. */
const beamColor = (x: number) => new THREE.Color(timberAt(x)).multiplyScalar(x < 0 ? 0.72 : 0.84);

function addStore(sink: TriangleSink, side: number, end: number) {
  const { eaves, ridge, over } = STORE_ROOF;
  const x0 = side * 32.5;
  const x1 = side * 40;
  const middle = (x0 + x1) / 2;
  const zs = [end * 13, end * 25] as const;
  const boards = new THREE.Color(timberAt(side));
  const beams = beamColor(side);
  sink.surface = timber;
  for (const z of zs) sheet(sink, at([x0, eaves, z]), at([x1, eaves, z]), at([middle, ridge, z]), boards);
  // Two roof slopes with their overhang, in sheets.
  sink.surface = painted;
  const slope = (ridge - eaves) / 3.75;
  for (const way of SIDES) {
    const foot: Point = [middle + way * (3.75 + over), eaves - slope * over + 0.06, 0];
    for (let i = 0; i < 5; i += 1) {
      const from = zs[0] - end * over + ((zs[1] - zs[0] + end * over * 2) * i) / 5;
      const to = from + (zs[1] - zs[0] + end * over * 2) / 5;
      beam(sink, [middle, ridge + 0.06, (from + to) / 2], [foot[0], foot[1], (from + to) / 2], Math.abs(to - from), 0.1, ROOF);
    }
  }
  beam(sink, [middle, ridge + 0.13, zs[0] - end * over], [middle, ridge + 0.13, zs[1] + end * over], 0.34, 0.1, FRAME);
  // A hoist beam over the big doors, which look to the yard, and a small door to the team's own ground.
  sink.surface = timber;
  const doorZ = end * 19;
  const face = x0 - side * 0.03;
  for (const half of SIDES) {
    sink.box([face, 1.45, doorZ + half * 0.86], [0.06, 2.9, 1.68], beams);
    beam(sink, [face - side * 0.045, 0.2, doorZ + half * 1.6], [face - side * 0.045, 2.7, doorZ + half * 0.12], 0.12, 0.03, boards);
  }
  sink.surface = painted;
  sink.box([face - side * 0.02, 3, doorZ], [0.1, 0.14, 4], FRAME);
  sink.surface = timber;
  const near = end * 13 - end * 0.03;
  sink.box([side * 38.6, 1.1, near], [1.2, 2.2, 0.06], beams);
  sink.surface = painted;
  sink.box([side * 38.6, 2.26, near], [1.44, 0.12, 0.08], FRAME);
  sink.box([side * 38.6 - side * 0.42, 1.05, near - end * 0.05], [0.05, 0.24, 0.05], FRAME);
}

function addShed(sink: TriangleSink, side: number) {
  const { eaves, ridge } = SHED_ROOF;
  const beams = beamColor(side);
  const boards = new THREE.Color(timberAt(side));
  sink.surface = timber;
  SHED_TRUSSES.forEach((inner, i) => {
    const x = side * inner;
    beam(sink, [x, eaves + 0.08, 11], [x, eaves + 0.08, 25], 0.16, 0.16, beams);
    beam(sink, [x, eaves + 0.1, 11.1], [x, ridge, 18], 0.14, 0.2, beams);
    beam(sink, [x, eaves + 0.1, 24.9], [x, ridge, 18], 0.14, 0.2, beams);
    beam(sink, [x, eaves + 0.16, 18], [x, ridge - 0.1, 18], 0.14, 0.14, beams);
    // Closed gables at both ends, one bay of boards each side of the post.
    if (i === 0 || i === SHED_TRUSSES.length - 1) {
      for (const z of [11.2, 24.8]) sheet(sink, at([x, eaves + 0.16, z]), at([x, eaves + 0.16, 18]), at([x, ridge - 0.1, 18]), boards);
    }
  });
  // Battens along the roof: air and light come through, that is what dries the salt.
  for (const share of [0.02, 0.34, 0.67, 1]) {
    const y = eaves + 0.22 + (ridge - eaves - 0.1) * share;
    for (const z of share === 1 ? [18] : [11 + 7 * share, 25 - 7 * share]) {
      beam(sink, [side * 28.1, y, z], [side * 10.9, y, z], 0.14, 0.1, beams);
    }
  }
}

function addPumpHouse(sink: TriangleSink) {
  const beams = beamColor(1);
  // A hipped roof over the little house on the deck, then the legs of the wind pump.
  const top = at([0, 5.65, 0]);
  const corners = [[-1.5, -2.1], [1.5, -2.1], [1.5, 2.1], [-1.5, 2.1]].map(([x, z]) => at([x, 4.66, z]));
  sink.surface = painted;
  corners.forEach((corner, i) => sheet(sink, corner, corners[(i + 1) % 4], top, ROOF));
  sink.box([0, 4.68, 0], [3.04, 0.08, 4.24], FRAME);
  sink.surface = timber;
  for (const side of SIDES) sink.box([side * 1.22, 3.38, -0.9], [0.05, 1.94, 0.95], beams);
  sink.surface = painted;
  const legs = [[-1, -1], [1, -1], [1, 1], [-1, 1]] as const;
  const legAt = (leg: readonly [number, number], y: number): Point => {
    const out = 0.85 - ((y - 4.7) / 4.4) * 0.67;
    return [leg[0] * out, y, leg[1] * out];
  };
  legs.forEach((leg, i) => {
    beam(sink, legAt(leg, 4.7), legAt(leg, 9.1), 0.07, 0.07, FRAME);
    const next = legs[(i + 1) % 4];
    [6.1, 7.6].forEach((y) => beam(sink, legAt(leg, y), legAt(next, y), 0.05, 0.05, FRAME));
    beam(sink, legAt(leg, 6.1), legAt(next, 7.6), 0.04, 0.04, FRAME);
  });
  // The head with its tail vane.
  sink.box([0.1, 9.3, 0], [0.75, 0.28, 0.28], FRAME);
  beam(sink, [-0.2, 9.3, 0], [-2.1, 9.45, 0], 0.05, 0.05, FRAME);
  sink.box([-2.45, 9.5, 0], [0.95, 0.7, 0.04], new THREE.Color(MAP_COLORS.marker));
}

/** Boards along the rims of the pans, level with the ground, and the salt on the drying table. */
function addWork(sink: TriangleSink) {
  sink.surface = timber;
  for (const { minX, maxX, minZ, maxZ } of SALTERN_PANS) {
    const wood = beamColor((minX + maxX) / 2);
    for (const z of [minZ, maxZ]) sink.box([(minX + maxX) / 2, -0.143, z], [maxX - minX + 0.16, 0.306, 0.16], wood);
    for (const x of [minX, maxX]) sink.box([x, -0.144, (minZ + maxZ) / 2], [0.16, 0.304, maxZ - minZ - 0.16], wood);
  }
  sink.surface = salt;
  sink.box([0, 1.6, 15.5], [12, 0.03, 2.6], SALT);
  sink.surface = painted;
  // Hoops round the brine tank, and a band on each sluice gate.
  for (const y of [0.35, 1.2, 2.05]) sink.box([0, y, -19], [2.46, 0.1, 3.06], FRAME);
  for (const side of SIDES) for (const x of [23.8, 8.2]) sink.box([side * x, 0.98, x > 20 ? -19.9 : -17.7], [0.68, 0.08, 3.06], FRAME);
}

/** All that is made of flat faces, for the material of the blocks. */
export function buildSalternJoinery(): THREE.BufferGeometry {
  const sink = new TriangleSink();
  for (const side of SIDES) {
    for (const end of SIDES) addStore(sink, side, end);
    addShed(sink, side);
  }
  addPumpHouse(sink);
  addWork(sink);
  return sink.build();
}

// ── Round things ─────────────────────────────────────────────

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const UP = new THREE.Vector3(0, 1, 0);

function painter() {
  const parts: THREE.BufferGeometry[] = [];
  const add = (source: THREE.BufferGeometry, matrix: THREE.Matrix4, color: string) => {
    const geometry = source.index ? source.toNonIndexed() : source.clone();
    geometry.deleteAttribute("uv");
    geometry.applyMatrix4(matrix);
    const tint = new THREE.Color(color);
    const { count } = geometry.getAttribute("position");
    geometry.setAttribute("color", new THREE.BufferAttribute(Float32Array.from({ length: count * 3 }, (_, i) => [tint.r, tint.g, tint.b][i % 3]), 3));
    parts.push(geometry);
    source.dispose();
  };
  const done = () => {
    const merged = mergeGeometries(parts, false);
    for (const part of parts) part.dispose();
    merged.computeBoundingSphere();
    return merged;
  };
  const pipe = (from: Point, to: Point, radius: number, color: string) => {
    const a = at(from);
    const b = at(to);
    const way = b.clone().sub(a);
    const length = way.length();
    _m.compose(a.add(b).multiplyScalar(0.5), _q.setFromUnitVectors(UP, way.normalize()), new THREE.Vector3(1, 1, 1));
    add(new THREE.CylinderGeometry(radius, radius, length, 10), _m, color);
  };
  /** A hand wheel on a face that looks along x (`lookX`) or z. */
  const wheel = ([x, y, z]: Point, radius: number, lookX: boolean, color: string) => {
    _q.setFromAxisAngle(UP, lookX ? Math.PI / 2 : 0);
    add(new THREE.TorusGeometry(radius, 0.025, 6, 20), _m.compose(at([x, y, z]), _q, new THREE.Vector3(1, 1, 1)), color);
    for (let i = 0; i < 3; i += 1) {
      const angle = (i * Math.PI) / 3 + 0.3;
      const [across, up] = [Math.cos(angle) * radius, Math.sin(angle) * radius];
      const [dx, dz] = lookX ? [0, across] : [across, 0];
      pipe([x - dx, y - up, z - dz], [x + dx, y + up, z + dz], 0.016, color);
    }
  };
  return { add, done, pipe, wheel };
}

/** A heap of loose salt: a cone with a slope of about 32 degrees, broken up a little. */
function heapGeometry(radius: number, height: number, seed: number) {
  const geometry = new THREE.ConeGeometry(radius, height, 40, 9);
  const position = geometry.getAttribute("position");
  const random = seededRandom(seed);
  const [a, b, c] = [random() * 6, random() * 6, random() * 6];
  for (let i = 0; i < position.count; i += 1) {
    const [x, y, z] = [position.getX(i), position.getY(i), position.getZ(i)];
    const angle = Math.atan2(z, x);
    const share = Math.hypot(x, z) / radius;
    const bulge = 1 + (Math.sin(angle * 3 + a) * 0.07 + Math.sin(angle * 7 + b + y) * 0.03 + Math.sin(angle * 13 + c) * 0.015) * Math.min(1, share * 3);
    // The tip is round, the foot runs out flat.
    position.setXYZ(i, x * bulge, y - height * 0.09 * Math.exp(-((share * 5) ** 2)) - height * 0.05 * Math.sin(share * Math.PI), z * bulge);
  }
  geometry.computeVertexNormals();
  return geometry;
}

/** x, z, radius and height; clear of the palms on the dunes. */
const HEAPS: readonly (readonly [number, number, number, number])[] = [
  [-28, 35, 7, 5], [-15, 37, 9.5, 6.8], [-3, 34.5, 6, 4.3], [6, 36.5, 6.2, 4.6], [19, 36, 9, 6.6], [31, 34.5, 6.5, 4.6],
];

export function buildSalternRoundWork(): THREE.BufferGeometry {
  const { add, done, pipe, wheel } = painter();
  const { frame, salt: white } = MAP_COLORS;
  HEAPS.forEach(([x, z, radius, height], i) => {
    const y = beachHeight(SALTERN_LAND, x, z) - 0.6 + height / 2;
    add(heapGeometry(radius, height, 31 + i), _m.makeTranslation(x, y, z), white);
  });
  for (const side of SIDES) {
    // The brine main runs along the sluice walls, with a tap into each pan and a wheel beside it.
    for (const [from, to, tap] of [[28, 18.5, 23.2], [14, 4.5, 9.2]]) {
      pipe([side * from, 2, -10.09], [side * to, 2, -10.09], 0.075, frame);
      pipe([side * tap, 2, -10.09], [side * tap, 0.1, -10.09], 0.06, frame);
      wheel([side * (tap - 0.55), 1.35, -10.09], 0.2, false, frame);
      for (const x of [from - 0.5, to + 0.5]) add(new THREE.CylinderGeometry(0.11, 0.11, 0.08, 10), _m.makeRotationZ(Math.PI / 2).setPosition(side * x, 2, -10.09), frame);
    }
    // Hand wheels on both faces of the sluice gates.
    for (const [x, z] of [[23.8, -19.9], [8.2, -17.7]]) for (const face of SIDES) wheel([side * x + face * 0.34, 0.6, z], 0.24, true, frame);
    // From the pumps down the deck to the brine main.
    pipe([side * 7.4, 0, -5.09], [side * 7.4, 2.25, -5.09], 0.075, frame);
    pipe([side * 7.4, 2.2, -5.09], [side * 1.6, 2.2, -5.09], 0.075, frame);
  }
  // The rope on the sea side: here he stops.
  const ropeZ = SALTERN_BOUNDS.minZ - 0.3;
  const wood = "#8a7358";
  const rope = "#d6c39c";
  for (let x = -40; x <= 40; x += 4) {
    pipe([x, -0.1, ropeZ], [x, 1, ropeZ], 0.06, wood);
    if (x === 40) continue;
    for (const y of [0.55, 0.9]) {
      pipe([x, y, ropeZ], [x + 2, y - 0.07, ropeZ], 0.014, rope);
      pipe([x + 2, y - 0.07, ropeZ], [x + 4, y, ropeZ], 0.014, rope);
    }
  }
  return done();
}

/** The wheel of the wind pump round its own middle; it turns about x. */
export function buildSalternWheel(): THREE.BufferGeometry {
  const { add, done, pipe } = painter();
  const { frame, signStrip } = MAP_COLORS;
  const BLADES = 14;
  for (let i = 0; i < BLADES; i += 1) {
    const turn = new THREE.Matrix4().makeRotationX((i / BLADES) * Math.PI * 2);
    const blade = new THREE.BoxGeometry(0.02, WHEEL_RADIUS * 0.62, 0.42);
    // Wider outside, and set at an angle to the wind.
    const position = blade.getAttribute("position");
    for (let k = 0; k < position.count; k += 1) if (position.getY(k) < 0) position.setZ(k, position.getZ(k) * 0.45);
    add(blade, turn.multiply(new THREE.Matrix4().makeTranslation(0, WHEEL_RADIUS * 0.68, 0)).multiply(new THREE.Matrix4().makeRotationY(0.6)), signStrip);
  }
  for (const radius of [WHEEL_RADIUS * 0.42, WHEEL_RADIUS * 0.9]) {
    add(new THREE.TorusGeometry(radius, 0.022, 5, 36), new THREE.Matrix4().makeRotationY(Math.PI / 2), frame);
  }
  for (let i = 0; i < 3; i += 1) {
    const [y, z] = [Math.cos((i * Math.PI) / 3) * WHEEL_RADIUS * 0.9, Math.sin((i * Math.PI) / 3) * WHEEL_RADIUS * 0.9];
    pipe([0, -y, -z], [0, y, z], 0.018, frame);
  }
  pipe([-0.16, 0, 0], [0.1, 0, 0], 0.13, frame);
  return done();
}
