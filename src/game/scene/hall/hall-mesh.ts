import * as THREE from "three";
import { GREYBOX_SURFACE, TriangleSink } from "../greybox-geometry";
import type { WalkableRamp } from "../../map-layout";
import { type Hall, hallAt } from "./halls";
import type { Box, LightAt, LightSource, Vec3 } from "./hall-light";

/** What a face is made of, as the shader of the halls knows it (hall-shader.ts). */
export const LOOK = {
  floor: 0, mat: 1, panel: 2, slats: 3, rear: 4, trap: 5, cover: 6, steel: 7, duct: 8, deck: 9, foam: 10, wood: 11,
  lamp: 12, glow: 13, screen: 14, window: 15, locker: 16, rubber: 17, sign: 18, crate: 19, warning: 20,
} as const;
export type Look = keyof typeof LOOK;

/** What a bullet finds there (greybox-geometry.ts). */
const HIT_AS: Partial<Record<Look, number>> = {
  cover: GREYBOX_SURFACE.painted, steel: GREYBOX_SURFACE.painted, duct: GREYBOX_SURFACE.painted, locker: GREYBOX_SURFACE.painted,
  screen: GREYBOX_SURFACE.painted, warning: GREYBOX_SURFACE.painted, sign: GREYBOX_SURFACE.painted, crate: GREYBOX_SURFACE.painted, window: GREYBOX_SURFACE.painted,
  mat: GREYBOX_SURFACE.rubber, trap: GREYBOX_SURFACE.rubber, foam: GREYBOX_SURFACE.rubber, rubber: GREYBOX_SURFACE.rubber,
  wood: GREYBOX_SURFACE.timber,
};

export type Face = "x-" | "x+" | "y-" | "y+" | "z-" | "z+";
export const FACES: Record<Face, { n: Vec3; u: Vec3; v: Vec3 }> = {
  "x+": { n: [1, 0, 0], u: [0, 0, -1], v: [0, 1, 0] },
  "x-": { n: [-1, 0, 0], u: [0, 0, 1], v: [0, 1, 0] },
  "y+": { n: [0, 1, 0], u: [1, 0, 0], v: [0, 0, -1] },
  "y-": { n: [0, -1, 0], u: [1, 0, 0], v: [0, 0, 1] },
  "z+": { n: [0, 0, 1], u: [1, 0, 0], v: [0, 1, 0] },
  "z-": { n: [0, 0, -1], u: [-1, 0, 0], v: [0, 1, 0] },
};
const ALL_FACES = Object.keys(FACES) as Face[];

export type BoxOptions = {
  color?: string;
  /** Only these; the others touch something and are never seen. */
  faces?: readonly Face[];
  /** Texels of light a metre for faces large enough to have a place in the texture. */
  fine?: number;
  /** Light at the corners, however large it is. */
  corners?: boolean;
  /** Paint through a stencil: which one (hall-writing.ts), its middle on the face in metres, its width and height. */
  stencil?: { on: readonly Face[]; which: number; at: readonly [number, number]; size: readonly [number, number] };
  /** Bullets go through (thin or high things). */
  thin?: boolean;
  /** A piece of the picture of all writing (hall-writing.ts), on the one face given: u0, v0, u1, v1. */
  writing?: readonly [number, number, number, number];
  /** The solid thing it is a part of: that throws no shade on it. */
  part?: Box | null;
  /** Over the pattern of its look, instead of the metres of the world. */
  uv?: readonly [number, number];
  /** A place in the texture of light, however small it is. */
  large?: boolean;
  /** A whole number for the shader (`light.w`), on faces with a place in the texture and on what shines by itself. */
  marks?: number;
  /** How much of its height it has at its left and its right end: its upper edge runs aslant. */
  taper?: readonly [number, number];
};

/** Faces smaller than this have their light at the corners. */
const SMALL_M2 = 1.2;
/** A corner-lit face is cut into pieces no longer than this. */
const LONGEST_PIECE = 2.5;
/** Texels round a face's place in the texture that repeat its rim. */
const RIM = 1;
export const ATLAS_WIDTH = 1024;

type Patch = { hall: Hall; at: Vec3; n: Vec3; u: Vec3; v: Vec3; w: number; h: number; columns: number; rows: number; x: number; y: number; part: Box | null; taper?: readonly [number, number]; first: number };

const white = new THREE.Color("#ffffff");
const encode = (value: number) => Math.round(Math.min(1, Math.sqrt(Math.max(0, value) / 4)) * 255);

/**
 * Collects what a hall is drawn of, with its light: large faces get a place in
 * one texture of light, small ones carry it at their corners. Beside it grows the
 * plain shape bullets are tested against.
 */
export class HallMesh<Name extends string = Look> {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly uvs: number[] = [];
  private readonly colors: number[] = [];
  private readonly faces: number[] = [];
  private readonly lights: number[] = [];
  private readonly writing: number[] = [];
  private readonly indices: number[] = [];
  private readonly patches: Patch[] = [];
  private readonly hits = new TriangleSink();
  private readonly color = new THREE.Color();
  private readonly out: LightAt = [0, 0, 0, 1];

  /** `looks` and `hitAs`: those of the range, unless somebody else builds with it (scene/moves/). "lamp" and "glow" shine by themselves. */
  constructor(
    private readonly lightOf: (hall: Hall) => LightSource,
    private readonly looks: Readonly<Record<string, number>> = LOOK,
    private readonly hitAs: Readonly<Partial<Record<string, number>>> = HIT_AS,
  ) {}

  box(look: Name, min: Vec3, max: Vec3, options: BoxOptions = {}) {
    const { faces = ALL_FACES, thin = false } = options;
    this.color.set(options.color ?? "#ffffff");
    const middle: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
    for (const name of faces) {
      const { n, u, v } = FACES[name];
      const along = (d: Vec3) => Math.abs(d[0]) * size[0] + Math.abs(d[1]) * size[1] + Math.abs(d[2]) * size[2];
      const deep = along(n) / 2;
      this.face(look, [middle[0] + n[0] * deep, middle[1] + n[1] * deep, middle[2] + n[2] * deep], n, u, v, along(u), along(v), options.stencil && !options.stencil.on.includes(name) ? { ...options, stencil: undefined } : options);
    }
    if (thin) return;
    this.hits.surface = this.hitAs[look] ?? GREYBOX_SURFACE.concrete;
    this.hits.box(middle, size, white);
  }

  /** A plain shape for bullets that is drawn by others. */
  solid(look: Name, min: Vec3, max: Vec3) {
    this.hits.surface = this.hitAs[look] ?? GREYBOX_SURFACE.concrete;
    this.hits.box([(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2], [max[0] - min[0], max[1] - min[1], max[2] - min[2]], white);
  }

  /** The same for a slope that others draw. */
  slope(look: Name, ramp: WalkableRamp) {
    this.hits.surface = this.hitAs[look] ?? GREYBOX_SURFACE.concrete;
    this.hits.ramp(ramp, white);
  }

  /** A pipe, a rope or a leg from `a` to `b`, lit at its corners; bullets go through. */
  rod(look: Name, a: Vec3, b: Vec3, radius: number, color: string, sides = 8) {
    this.color.set(color);
    const way = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const length = Math.hypot(...way);
    const axis = way.findIndex((part) => Math.abs(part) > length * 0.9);
    const [p, q] = [0, 1, 2].filter((other) => other !== axis);
    const pieces = Math.max(1, Math.ceil(length / 4));
    const light = this.lightOf(hallAt((a[0] + b[0]) / 2));
    const first = this.positions.length / 3;
    for (let i = 0; i <= pieces; i += 1) {
      const middle = [0, 1, 2].map((k) => a[k] + (way[k] * i) / pieces);
      for (let side = 0; side <= sides; side += 1) {
        const turn = (side / sides) * Math.PI * 2;
        const n: [number, number, number] = [0, 0, 0];
        n[p] = Math.cos(turn);
        n[q] = Math.sin(turn);
        const at: Vec3 = [middle[0] + n[0] * radius, middle[1] + n[1] * radius, middle[2] + n[2] * radius];
        // The nearest of the six directions is near enough for something this thin.
        const main: [number, number, number] = [0, 0, 0];
        const most = Math.abs(n[p]) > Math.abs(n[q]) ? p : q;
        main[most] = Math.sign(n[most]);
        light.at(at, main, null, this.out);
        this.corner(look, at, n, [turn * radius, (length * i) / pieces], [0, 0, 1000, 1000], this.out, [0, 0, 0]);
      }
    }
    for (let i = 0; i < pieces; i += 1) {
      for (let side = 0; side < sides; side += 1) {
        const [c, d] = [first + i * (sides + 1) + side, first + (i + 1) * (sides + 1) + side];
        // Which way round is outward hangs on the axis and its direction.
        const flip = (axis === 1) !== way[axis] < 0;
        if (flip) this.indices.push(c, d, c + 1, c + 1, d, d + 1);
        else this.indices.push(c, c + 1, d, c + 1, d + 1, d);
      }
    }
  }

  private corner(look: Name, p: Vec3, n: Vec3, uv: readonly number[], face: readonly number[], light: readonly number[], writing: readonly number[]) {
    this.positions.push(...p);
    this.normals.push(n[0] * 127, n[1] * 127, n[2] * 127);
    this.uvs.push(uv[0], uv[1]);
    // Its root, or the darkest colors would be a few steps only.
    this.colors.push(Math.sqrt(this.color.r) * 255, Math.sqrt(this.color.g) * 255, Math.sqrt(this.color.b) * 255, this.looks[look]);
    this.faces.push(...face);
    this.lights.push(...light);
    this.writing.push(...writing);
  }

  /** One face alone, which bullets do not meet. `at`: its middle. `u` and `v`: its two sides, `w` and `h` metres long. */
  plate(look: Name, at: Vec3, n: Vec3, u: Vec3, v: Vec3, w: number, h: number, options: BoxOptions = {}) {
    this.color.set(options.color ?? "#ffffff");
    this.face(look, at, n, u, v, w, h, options);
  }

  private face(look: Name, at: Vec3, n: Vec3, u: Vec3, v: Vec3, w: number, h: number, { fine, corners, part = null, writing, stencil, uv, large, marks = 0, taper }: BoxOptions) {
    if (w < 1e-4 || h < 1e-4) return;
    const hall = hallAt(at[0] + n[0] * 0.3);
    const shines = look === "lamp" || look === "glow";
    const inTexture = !corners && (large || w * h >= SMALL_M2) && !shines;
    const place = (a: number, b: number): Vec3 => [at[0] + u[0] * a + v[0] * b, at[1] + u[1] * a + v[1] * b, at[2] + u[2] * a + v[2] * b];
    // Metres of the world on the face, so joints of neighbours meet.
    const metres = (p: Vec3) => (uv ? [uv[0], uv[1]] : Math.abs(n[1]) > 0.5 ? [p[0], p[2]] : Math.abs(n[0]) > 0.5 ? [p[2], p[1]] : [p[0], p[1]]);
    const across = inTexture ? 1 : Math.max(1, Math.ceil(w / LONGEST_PIECE));
    const up = inTexture ? 1 : Math.max(1, Math.ceil(h / LONGEST_PIECE));
    const first = this.positions.length / 3;
    const light = this.lightOf(hall);
    for (let j = 0; j <= up; j += 1) {
      for (let i = 0; i <= across; i += 1) {
        const [s, t] = [i / across, j / up];
        const high = taper ? taper[0] + (taper[1] - taper[0]) * s : 1;
        const [a, b] = [(s - 0.5) * w, (t * high - 0.5) * h];
        const p = place(a, b);
        if (!inTexture && !shines) {
          // A little in from the edge, or it would lie in the thing beside it.
          const inner = place(a * (1 - Math.min(0.4, 0.04 / w)), b * (1 - Math.min(0.4, 0.04 / h)));
          light.at([inner[0] + n[0] * 0.02, inner[1] + n[1] * 0.02, inner[2] + n[2] * 0.02], n, part, this.out);
        }
        const drawn = writing ? [writing[0] + (writing[2] - writing[0]) * s, writing[1] + (writing[3] - writing[1]) * t, 1]
          : stencil ? [(a - stencil.at[0]) / stencil.size[0] + 0.5, (b - stencil.at[1]) / stencil.size[1] + 0.5, 2 + stencil.which] : [0, 0, 0];
        this.corner(look, p, n, metres(p), [a, b + (h - h * high) / 2, w / 2, (h * high) / 2], inTexture ? [s, t, -1, marks] : shines ? [0, 0, 0, marks] : this.out, drawn);
      }
    }
    for (let j = 0; j < up; j += 1) {
      for (let i = 0; i < across; i += 1) {
        const c = first + j * (across + 1) + i;
        const d = c + across + 1;
        this.indices.push(c, c + 1, d + 1, c, d + 1, d);
      }
    }
    if (!inTexture) return;
    const texels = fine ?? 3;
    this.patches.push({
      hall, at, n, u, v, w, h, part, taper, first, x: 0, y: 0,
      columns: Math.min(ATLAS_WIDTH - RIM * 2, Math.max(2, Math.ceil(w * texels))), rows: Math.max(2, Math.ceil(h * texels)),
    });
  }

  /** Places all large faces in one texture and works out their light; stops after every row of it. */
  private *bake(): Generator<void, THREE.DataTexture> {
    let [x, y, tall] = [0, 0, 0];
    for (const patch of [...this.patches].sort((a, b) => b.rows - a.rows)) {
      if (x + patch.columns + RIM * 2 > ATLAS_WIDTH) {
        x = 0;
        y += tall;
        tall = 0;
      }
      patch.x = x + RIM;
      patch.y = y + RIM;
      x += patch.columns + RIM * 2;
      tall = Math.max(tall, patch.rows + RIM * 2);
    }
    const height = Math.ceil((y + tall) / 4) * 4;
    const data = new Uint8Array(ATLAS_WIDTH * height * 4);
    const p: [number, number, number] = [0, 0, 0];
    for (const { hall, at, n, u, v, w, h, columns, rows, x: left, y: low, part, taper, first } of this.patches) {
      const light = this.lightOf(hall);
      // Texel middles lie on the corners of the face, so nothing beside it is ever read.
      for (let row = 0; row < rows; row += 1) {
        for (let column = 0; column < columns; column += 1) {
          const a = (column / (columns - 1) - 0.5) * w * 0.999;
          const high = taper ? taper[0] + ((taper[1] - taper[0]) * column) / (columns - 1) : 1;
          const b = ((row / (rows - 1)) * high - 0.5) * h * 0.999;
          for (let k = 0; k < 3; k += 1) p[k] = at[k] + u[k] * a + v[k] * b + n[k] * 0.02;
          light.at(p, n, part, this.out);
          const i = ((low + row) * ATLAS_WIDTH + left + column) * 4;
          for (let k = 0; k < 3; k += 1) data[i + k] = encode(this.out[k]);
          data[i + 3] = Math.round(this.out[3] * 255);
        }
        yield;
      }
      for (let corner = 0; corner < 4; corner += 1) {
        const i = (first + corner) * 4;
        this.lights[i] = (left + 0.5 + this.lights[i] * (columns - 1)) / ATLAS_WIDTH;
        this.lights[i + 1] = (low + 0.5 + this.lights[i + 1] * (rows - 1)) / height;
      }
    }
    const texture = new THREE.DataTexture(data, ATLAS_WIDTH, height, THREE.RGBAFormat);
    texture.magFilter = texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
  }

  build() {
    const work = this.buildSlowly();
    for (;;) {
      const step = work.next();
      if (step.done) return step.value;
    }
  }

  /** The same with a stop now and then, for whoever must not hold up a page. */
  *buildSlowly() {
    const light = yield* this.bake();
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute("position", new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute("normal", new THREE.Int8BufferAttribute(this.normals, 3, true));
    geometry.setAttribute("uv", new THREE.Float32BufferAttribute(this.uvs, 2));
    geometry.setAttribute("tint", new THREE.Uint8BufferAttribute(this.colors.map(Math.round), 4));
    geometry.setAttribute("face", new THREE.Float32BufferAttribute(this.faces, 4));
    geometry.setAttribute("light", new THREE.Float32BufferAttribute(this.lights, 4));
    geometry.setAttribute("writing", new THREE.Float32BufferAttribute(this.writing, 3));
    geometry.setIndex(this.indices);
    geometry.computeBoundingSphere();
    geometry.computeBoundingBox();
    return { geometry, light, hits: this.hits.build() };
  }
}
