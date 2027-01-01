import * as THREE from "three";
import { FAN_OPEN, type MeleeLook } from "../../weapons/melee-looks";
import { normalizeBoneName } from "../CharacterModel";
import { createMeleeModel } from "./melee-model";

/**
 * The sheath of the chosen knife on the outside of the left thigh, and the knife in it while it is not in a hand. The shell
 * goes round the claw with its boards shut, in the colors of its collection: a dark case, three lapped boards on the side
 * one sees, a mouth of steel. Two bands hold it, laid round the leg as he is dressed (`fit`), so it sits on every body and
 * in every outfit without a number of its own.
 *
 * All of it is one mesh with one plain material, and the knife a second copy of the model: the one for the hand is drawn
 * before his own eyes with the size and depth of a held gun, this one never.
 */

/** In millimetres of the knife's own side view: its middle line from the grip to the tip, and its back and edge there (scripts/blender/knives/fantail.py). */
const CLAW = {
  start: [22, -0.4], length: 128,
  head: [[0, 0], [18, 5], [48, 26], [90, 57], [128, 84]],
  back: [[0, 10.9], [46, 9.6], [86, 7], [114, 2.8], [128, 0]],
  edge: [[0, -11.8], [11, -12.6], [15, -16.4], [32, -15.7], [68, -12.8], [100, -7], [118, -2], [128, 0]],
} as const;
/** The room round it: over the back (the shut boards), before the edge, and half the width, by the place along it (mm). */
const ROOM = {
  over: [[0, 5.6], [100, 7], [118, 5], [134, 2.6]],
  before: [[0, 3.4], [30, 3], [134, 2.6]],
  wide: [[0, 10.6], [20, 9.9], [60, 7.8], [100, 5.8], [134, 3.6]],
} as const;
const MOUTH = { from: 10, lip: 17 };
const END = 134;

const COLORS = {
  shell: "#1d2125", rim: "#30363b", steel: "#8b9499", board: "#1d5f63", boardLow: "#0f3b40", boardEdge: "#aeb8b4", light: "#b9ef3a",
  band: "#15181a", bandEdge: "#23282b", bone: "#a39e8e",
} as const;

/** How it hangs: the middle of the grip under the hip joint, ahead of it, and how far the claw leans ahead at the mouth, in the character's own frame. */
const HANGS = { down: 0.125, ahead: 0.012, leans: THREE.MathUtils.degToRad(20) };
/** Between the leg and the middle of the shell, and the most it may lean in where the leg gets thinner. */
const OFF = 0.0135;
const MOST_LEAN = THREE.MathUtils.degToRad(13);
/** The bands: how far under the joint, how wide and how thick (metres), and how many pieces round the leg. */
const BANDS = [{ down: 0.168 }, { down: 0.228 }] as const;
const BAND = { high: 0.021, thick: 0.0032, pieces: 36 };
/** Points this far over and under an edge of a band lie under it. */
const BAND_TAKES = 0.03;
/** More of a point's weight than this is the leg's. */
const ON_THE_LEG = 0.3;

type Line = readonly (readonly [number, number])[];
function along(line: Line, s: number): number {
  if (s <= line[0][0]) return line[0][1];
  for (let i = 1; i < line.length; i += 1) {
    const [[a, x], [b, y]] = [line[i - 1], line[i]];
    if (s <= b) return x + (y - x) * THREE.MathUtils.smoothstep(s, a, b) * 0.35 + (y - x) * ((s - a) / (b - a)) * 0.65;
  }
  return line[line.length - 1][1];
}

/** The claw's line: a place `s` along it and `n` from it to the back, in metres of the knife (y, z). */
function createPath(): (s: number, n: number) => readonly [number, number] {
  const points: [number, number][] = [[CLAW.start[0], CLAW.start[1]]];
  for (let s = 0.5; s < END + 2; s += 1) {
    const a = THREE.MathUtils.degToRad(along(CLAW.head, s));
    const [u, v] = points[points.length - 1];
    points.push([u + Math.cos(a), v - Math.sin(a)]);
  }
  return (s, n) => {
    const a = THREE.MathUtils.degToRad(along(CLAW.head, s));
    const i = THREE.MathUtils.clamp(Math.floor(s), 0, points.length - 2);
    const f = s - i;
    const u = points[i][0] + (points[i + 1][0] - points[i][0]) * f + n * Math.sin(a);
    const v = points[i][1] + (points[i + 1][1] - points[i][1]) * f + n * Math.cos(a);
    return [v / 1000, u / 1000];
  };
}

type Point = readonly [number, number, number];
/** Flat faces with a color each. */
class Faces {
  readonly at: number[] = [];
  readonly color: number[] = [];
  private readonly tint = new THREE.Color();

  quad(a: Point, b: Point, c: Point, d: Point, color: string): void {
    this.at.push(...a, ...b, ...c, ...a, ...c, ...d);
    this.tint.set(color);
    for (let i = 0; i < 6; i += 1) this.color.push(this.tint.r, this.tint.g, this.tint.b);
  }

  /** Rings of as many points each, with a color for each side; closed at both ends by a fan. */
  loft(rings: readonly (readonly Point[])[], colors: readonly string[], ends: readonly [string, string]): void {
    for (let k = 1; k < rings.length; k += 1) {
      const [one, two] = [rings[k - 1], rings[k]];
      for (let i = 0; i < one.length; i += 1) {
        const j = (i + 1) % one.length;
        this.quad(one[i], one[j], two[j], two[i], colors[i % colors.length]);
      }
    }
    for (const [ring, color, flips] of [[rings[0], ends[0], true], [rings[rings.length - 1], ends[1], false]] as const) {
      for (let i = 1; i + 1 < ring.length; i += 1) {
        const [a, b, c] = flips ? [ring[0], ring[i + 1], ring[i]] : [ring[0], ring[i], ring[i + 1]];
        this.quad(a, b, c, c, color);
      }
    }
  }

  done(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.at, 3));
    geometry.setAttribute("color", new THREE.Float32BufferAttribute(this.color, 3));
    geometry.computeVertexNormals();
    return geometry;
  }
}

/** The shell in the knife's own frame; +x, its left flat, is the side one sees. */
function createShell(): THREE.BufferGeometry {
  const path = createPath();
  const faces = new Faces();
  const ring = (s: number, grow: number): Point[] => {
    const top = along(CLAW.back, s) + along(ROOM.over, s) + grow;
    const low = along(CLAW.edge, Math.max(s, 15)) - along(ROOM.before, s) - grow;
    const half = along(ROOM.wide, s) + grow;
    const cut = Math.min(4, half * 0.5, (top - low) * 0.22);
    return ([[half - cut, top], [half, top - cut], [half, low + cut], [half - cut, low], [cut - half, low], [-half, low + cut], [-half, top - cut], [cut - half, top]] as const)
      .map(([x, n]) => [x / 1000, ...path(s, n)] as const);
  };
  const { shell, rim, steel, board, boardLow, boardEdge, light, bone } = COLORS;
  const stops = [MOUTH.lip - 1, 24, 32, 40, 48, 56, 64, 72, 80, 88, 96, 104, 112, 120, 127, END];
  faces.loft(stops.map((s) => ring(s, 0)), [rim, shell, rim, shell, shell, shell, shell, shell], [shell, rim]);
  // The mouth, and a dark hole in it.
  faces.loft([ring(MOUTH.from, 1.2), ring(MOUTH.from + 1.2, 2), ring(MOUTH.lip, 2), ring(MOUTH.lip + 1, 1)], [steel, rim, steel, rim, rim, rim, rim, rim], ["#050607", rim]);
  // A steel point at its end.
  faces.loft([ring(122, 0.9), ring(END + 0.6, 0.9), ring(END + 1.8, -1)], [steel, steel, steel, steel, rim, rim, rim, steel], [steel, steel]);
  // Three boards over one another, light between them.
  for (const [from, to] of [[19, 56], [50, 87], [81, 119]] as const) {
    const rings: Point[][] = [];
    const lit: Point[][] = [];
    for (let i = 0; i <= 6; i += 1) {
      const t = i / 6;
      const s = from + (to - from) * t;
      const half = along(ROOM.wide, s);
      const top = along(CLAW.back, s) + along(ROOM.over, s) + 0.4;
      const low = along(CLAW.edge, s) - along(ROOM.before, s);
      // Wide at the mouth and cut off on a slant; each stands off the next one a little.
      const end = THREE.MathUtils.lerp(low + (top - low) * 0.3, top - 3, Math.max(0, t - 0.45) / 0.55);
      const out = half + 0.5 + 1.9 * (1 - t) + 0.9;
      const at = (x: number, n: number): Point => [x / 1000, ...path(s, n)];
      rings.push([at(out - 2.4, top), at(out, top - 1.6), at(out, end + 2.4), at(out - 1.2, end), at(half - 1, end), at(half - 1, top)]);
      lit.push([at(half + 0.5, top - 2), at(half + 0.5, end - 2), at(half - 1, end - 2), at(half - 1, top - 2)]);
    }
    faces.loft(rings, [boardEdge, board, boardLow, boardLow, shell, shell], [boardEdge, boardEdge]);
    faces.loft(lit, [light, light, shell, shell], [light, light]);
  }
  // Two pins of bone where the bands go through.
  for (const s of [30, 92]) {
    const half = along(ROOM.wide, s);
    const rings = [half + 2, half + 4.2].map((x) => Array.from({ length: 8 }, (_, i): Point => {
      const a = -(i / 8) * Math.PI * 2;
      const [y, z] = path(s, 4);
      return [x / 1000, y + Math.cos(a) * 0.0026, z + Math.sin(a) * 0.0026];
    }));
    faces.loft(rings, [bone], [bone, bone]);
  }
  return faces.done();
}

/** The points round which a band lies when it is pulled tight, in order: (x, z). */
function hull(points: [number, number][]): [number, number][] {
  const sorted = points.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const half = (list: [number, number][]) => {
    const out: [number, number][] = [];
    for (const p of list) {
      while (out.length > 1) {
        const [a, b] = [out[out.length - 2], out[out.length - 1]];
        if ((b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]) > 0) break;
        out.pop();
      }
      out.push(p);
    }
    out.pop();
    return out;
  };
  return sorted.length < 3 ? sorted : [...half(sorted), ...half([...sorted].reverse())];
}

/** Where a ray from the middle of the band in each direction meets it, `grow` further out. */
function around(points: readonly [number, number][], [cx, cz]: readonly [number, number], grow: number): [number, number][] {
  return Array.from({ length: BAND.pieces }, (_, i) => {
    const a = (i / BAND.pieces) * Math.PI * 2;
    const [dx, dz] = [Math.cos(a), Math.sin(a)];
    let far = 0;
    for (let k = 0; k < points.length; k += 1) {
      const [x0, z0] = points[k];
      const [x1, z1] = points[(k + 1) % points.length];
      const [ex, ez] = [x1 - x0, z1 - z0];
      const cross = dx * ez - dz * ex;
      if (Math.abs(cross) < 1e-9) continue;
      const t = ((x0 - cx) * ez - (z0 - cz) * ex) / cross;
      const s = ((x0 - cx) * dz - (z0 - cz) * dx) / cross;
      if (t > far && s >= -1e-6 && s <= 1 + 1e-6) far = t;
    }
    return [cx + dx * (far + grow), cz + dz * (far + grow)];
  });
}

/** x, y, z and how much of the point goes with the leg; the rest of it stays with the hips. */
const OF_A_POINT = 4;

type Leg = {
  /** The skin and clothes of the left thigh as one sees them, from its joint, in the character's own frame (`OF_A_POINT`). */
  points: number[];
  rest: THREE.Matrix4;
  hips: THREE.Bone;
  hipsInverse: THREE.Matrix4;
};

function readLeg(model: THREE.Object3D, thigh: THREE.Bone): Leg | null {
  const points: number[] = [];
  const hips = thigh.parent as THREE.Bone;
  const ofLeg = new Set<THREE.Object3D>();
  thigh.traverse((bone) => ofLeg.add(bone));
  let hipsInverse: THREE.Matrix4 | null = null;
  let rest: THREE.Matrix4 | null = null;
  const at = new THREE.Vector3();
  const joint = new THREE.Vector3();
  model.traverse((object) => {
    const mesh = object as THREE.SkinnedMesh;
    // (An outfit hides what it covers.)
    if (!mesh.isSkinnedMesh || !mesh.visible) return;
    const bone = mesh.skeleton.bones.indexOf(thigh);
    const over = mesh.skeleton.bones.indexOf(hips);
    if (bone < 0 || over < 0) return;
    hipsInverse ??= mesh.skeleton.boneInverses[over];
    const goes = mesh.skeleton.bones.map((one) => ofLeg.has(one));
    rest ??= mesh.skeleton.boneInverses[bone].clone().invert();
    joint.setFromMatrixPosition(rest);
    const { position, skinIndex, skinWeight } = mesh.geometry.attributes;
    const { index } = mesh.geometry;
    if (!position || !skinIndex || !skinWeight) return;
    // Only what is drawn: an outfit takes the skin under it out of the index.
    for (let k = 0; k < (index ?? position).count; k += 1) {
      const i = index ? index.getX(k) : k;
      let weight = 0;
      for (let j = 0; j < 4; j += 1) if (goes[skinIndex.getComponent(i, j)]) weight += skinWeight.getComponent(i, j);
      if (weight < ON_THE_LEG) continue;
      at.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix).sub(joint);
      if (at.y > -0.32) points.push(at.x, at.y, at.z, Math.min(1, weight));
    }
  });
  return rest && hipsInverse && points.length > 0 ? { points, rest, hips, hipsInverse } : null;
}

export type KnifeSheath = {
  /** In the world; `place` puts it on the leg. */
  root: THREE.Object3D;
  /** The knife in it. */
  knife: THREE.Object3D;
  materials: readonly THREE.Material[];
  /** Lays it on this body as it is dressed now; nothing for the one it is already laid on. False: no such leg. */
  fit(model: THREE.Object3D): boolean;
  /** On the thigh as that stands now. `holds`: the knife is in it. */
  place(visible: boolean, holds: boolean): void;
  /** Where a knife in it is, in the world. */
  readonly at: THREE.Vector3;
  readonly turn: THREE.Quaternion;
  dispose(): void;
};

/** `source`: the loaded model. Null: a part of it is missing. */
export function createKnifeSheath(look: MeleeLook, source: THREE.Object3D): KnifeSheath | null {
  const made = createMeleeModel(look, source, false);
  if (!made) return null;
  made.fan(FAN_OPEN.shut);
  made.light([...look.light.bars.map(() => look.light.rest), 0]);
  const root = new THREE.Group();
  root.name = "gt-sheath";
  const material = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35, side: THREE.DoubleSide });
  material.name = "gt-sheath";
  const shell = new THREE.Mesh(createShell(), material);
  const bands = new THREE.Mesh(new Faces().done(), material);
  bands.matrixAutoUpdate = false;
  const hung = new THREE.Group();
  hung.add(shell, made.root);
  root.add(hung, bands);
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) mesh.castShadow = mesh.receiveShadow = !mesh.name.startsWith("skin_light");
  });
  root.visible = false;
  const materials: THREE.Material[] = [material];
  made.root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (mesh.isMesh) materials.push(...[mesh.material].flat());
  });

  const at = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const size = new THREE.Vector3();
  /** In the character's own frame from the joint: the knife, and every point of the bands; each with how much goes with the leg. */
  const held = new THREE.Vector3();
  const heldTurn = new THREE.Quaternion();
  let heldShare = 1;
  let laid: Float32Array = new Float32Array(0);
  let shares: Float32Array = new Float32Array(0);
  let bone: THREE.Bone | null = null;
  let leg: Leg | null = null;
  const toLeg = new THREE.Matrix4();
  const ofHips = new THREE.Matrix4();
  const _v = new THREE.Vector3();
  const _q = new THREE.Quaternion();
  let fitted = "";

  const lay = (model: THREE.Object3D, thigh: THREE.Bone): boolean => {
    leg = readLeg(model, thigh);
    if (!leg) return false;
    const { points } = leg;
    /** As the cloth or skin nearest to there. */
    const shareAt = (x: number, y: number, z: number): number => {
      let [best, near] = [1, Number.POSITIVE_INFINITY];
      for (let i = 0; i < points.length; i += OF_A_POINT) {
        const d = (points[i] - x) ** 2 + (points[i + 1] - y) ** 2 + (points[i + 2] - z) ** 2;
        if (d < near) [near, best] = [d, points[i + 3]];
      }
      return best;
    };

    const faces = new Faces();
    const rings = BANDS.map(({ down }) => [-down + BAND.high / 2, -down - BAND.high / 2].map((y) => {
      const near: [number, number][] = [];
      for (let i = 0; i < points.length; i += OF_A_POINT) if (Math.abs(points[i + 1] - y) < BAND_TAKES) near.push([points[i], points[i + 2]]);
      const line = hull(near);
      const middle = [0, 1].map((k) => (Math.min(...line.map((p) => p[k])) + Math.max(...line.map((p) => p[k]))) / 2) as [number, number];
      return { y, line, inner: around(line, middle, 0.0004), outer: around(line, middle, BAND.thick) };
    }));
    if (rings.flat().some(({ line }) => line.length < 3)) return false;
    for (const [top, low] of rings) {
      for (let i = 0; i < BAND.pieces; i += 1) {
        const j = (i + 1) % BAND.pieces;
        const p = ({ y }: { y: number }, [x, z]: [number, number]): Point => [x, y, z];
        const [a, b, c, d] = [p(top, top.outer[i]), p(top, top.outer[j]), p(low, low.outer[j]), p(low, low.outer[i])];
        faces.quad(a, b, c, d, COLORS.band);
        faces.quad(p(top, top.inner[i]), p(top, top.inner[j]), b, a, COLORS.bandEdge);
        faces.quad(d, c, p(low, low.inner[j]), p(low, low.inner[i]), COLORS.bandEdge);
      }
    }
    bands.geometry.dispose();
    bands.geometry = faces.done();
    laid = new Float32Array(faces.at);
    shares = new Float32Array(laid.length / 3);
    for (let i = 0; i < shares.length; i += 1) shares[i] = shareAt(laid[i * 3], laid[i * 3 + 1], laid[i * 3 + 2]);

    // The shell lies on the two bands: as far out as they are there, and leaning in with the leg.
    const outAt = ([top, low]: (typeof rings)[number]) => Math.max(...[top, low].flatMap(({ outer }) => outer.filter(([, z]) => Math.abs(z - HANGS.ahead) < 0.045).map(([x]) => x)));
    const [high, deep] = [outAt(rings[0]), outAt(rings[1])];
    const lean = THREE.MathUtils.clamp(Math.atan2(high - deep, BANDS[1].down - BANDS[0].down), -MOST_LEAN / 2, MOST_LEAN);
    const axis = new THREE.Vector3(0, 0, 1);
    // The knife's tip down, its left flat out to his left, its back ahead: the claw curves to the back.
    turn.setFromRotationMatrix(new THREE.Matrix4().makeBasis(new THREE.Vector3(1, 0, 0), new THREE.Vector3(0, 0, 1), new THREE.Vector3(0, -1, 0)));
    turn.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -HANGS.leans));
    turn.premultiply(new THREE.Quaternion().setFromAxisAngle(axis, -lean));
    at.set(0, -HANGS.down, HANGS.ahead);
    // Out from the line through both bands, square to it.
    at.x = high + (BANDS[0].down - HANGS.down) * Math.tan(lean) + OFF / Math.cos(lean);
    held.copy(at);
    heldTurn.copy(turn);
    const middle = (BANDS[0].down + BANDS[1].down) / 2;
    heldShare = shareAt((high + deep) / 2, -middle, HANGS.ahead);
    bone = thigh;
    return true;
  };

  return {
    root,
    knife: made.root,
    materials,
    at,
    turn,
    fit: (model) => {
      let worn = model.uuid;
      model.traverse((object) => {
        if ((object as THREE.SkinnedMesh).isSkinnedMesh && object.visible) worn += (object as THREE.SkinnedMesh).geometry.uuid;
      });
      if (worn === fitted) return bone !== null;
      fitted = worn;
      bone = null;
      let thigh: THREE.Bone | null = null;
      model.traverse((object) => {
        if ((object as THREE.Bone).isBone && normalizeBoneName(object.name).toLowerCase() === "leftupleg") thigh = object as THREE.Bone;
      });
      return thigh !== null && lay(model, thigh);
    },
    place: (visible, holds) => {
      root.visible = visible && bone !== null;
      made.root.visible = holds;
      if (!bone || !leg) return;
      bone.updateWorldMatrix(true, false);
      // The character's own frame as the leg has it, from the joint; and from there to where the hips would have the same point.
      toLeg.copy(leg.rest).invert().premultiply(bone.matrixWorld).multiply(ofHips.makeTranslation(_v.setFromMatrixPosition(leg.rest)));
      bands.matrix.copy(toLeg);
      ofHips.premultiply(leg.hipsInverse).premultiply(leg.hips.matrixWorld);
      ofHips.decompose(at, _q, size);
      toLeg.decompose(at, turn, size);
      turn.slerp(_q, 1 - heldShare).multiply(heldTurn);
      at.copy(held).applyMatrix4(toLeg).multiplyScalar(heldShare).addScaledVector(_v.copy(held).applyMatrix4(ofHips), 1 - heldShare);
      hung.position.copy(at);
      hung.quaternion.copy(turn);
      if (!root.visible) return;
      ofHips.premultiply(toLeg.invert());
      const { position } = bands.geometry.attributes;
      for (let i = 0; i < shares.length; i += 1) {
        _v.fromArray(laid, i * 3);
        const { x, y, z } = _v;
        const stays = 1 - shares[i];
        _v.applyMatrix4(ofHips);
        position.setXYZ(i, x + (_v.x - x) * stays, y + (_v.y - y) * stays, z + (_v.z - z) * stays);
      }
      position.needsUpdate = true;
    },
    dispose: () => {
      shell.geometry.dispose();
      bands.geometry.dispose();
      for (const one of materials) one.dispose();
    },
  };
}
