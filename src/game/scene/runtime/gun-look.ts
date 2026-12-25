import * as THREE from "three";
import type { GunLook, LookCue, LookInspect } from "../../weapons/collections";
import type { ReloadFrame } from "../../weapons/reload-choreography";
import { clamp01, MAG, type Plan, smooth } from "../../weapons/reloads/plan";
import { viewModelOnBeforeCompile } from "./view-model";

/**
 * What moves on a gun of a collection (weapons/collections/): the plates that open while the magazine
 * is out, and the lit line, which is as long as the magazine is full. A picture only: it reads the
 * reload that is played and never changes it.
 */

const LIGHT = "skin_light";
/** The light behind the plates: on only while they are open. */
const INNER_LIGHT = "skin_light_in";

/** The line this much darker with the sight up, and on the gun on the back. */
const AIMED = 0.25;
const ON_THE_BACK = 0.35;
/** What is left of a line that is out. */
const OUT_LEVEL = 0.05;
/** A shot runs along the line in this time. */
const PULSE_MS = 110;
/** The line follows the rounds this softly. */
const FOLLOW_MS = 60;
/** Around the moment the magazine starts to leave: the plates open. */
const OPEN_BEFORE_MS = 45;
const OPEN_MS = 125;
/** From the moment the rounds are in: they shut, and the line runs forward again. */
const SHUT_MS = 120;
const REFILL_MS = 320;
/** A reload that is cut: they snap shut. */
const SNAP_MS = 90;
/** Not stepped for longer than this: it was not in the hands. */
const AWAY_MS = 500;
/** A plate takes this share of the time the whole set needs. */
const PLATE_SHARE = 0.7;

type LightUniforms = Record<"uFull" | "uPulse" | "uFrom" | "uTo" | "uLevel" | "uOpen", { value: number }>;

/** When the magazine starts to move, when its rounds count and when the slide starts home, as shares of the plan. Null: it has none of that. */
type Moments = { leaves: number; seats: number; home: number };
const momentsOf = new WeakMap<Plan, Moments | null>();

export function getMoments(plan: Plan): Moments | null {
  let moments = momentsOf.get(plan);
  if (moments === undefined) {
    const keys = plan.things.find(({ node }) => node === MAG)?.keys ?? [];
    const moved = keys.findIndex(({ mode, at, turn }) => mode !== "track" || [...at, ...turn].some((v) => v !== 0));
    const [seats] = plan.seats;
    const { bolt } = plan.parts;
    const home = bolt.findIndex(({ v }, i) => i > 0 && v === 0 && bolt[i - 1].v > 0 && bolt[i].t > seats);
    moments = moved > 0 && seats !== undefined && plan.kind !== "action" ? { leaves: keys[moved - 1].t, seats, home: home > 0 ? bolt[home - 1].t : seats } : null;
    momentsOf.set(plan, moments);
  }
  return moments;
}

/** The value at `ms` of a list of [ms, value], softly from one to the next. */
function along(keys: LookInspect["open"], ms: number): number {
  const last = keys.length - 1;
  if (ms <= keys[0][0]) return keys[0][1];
  for (let i = 1; i <= last; i += 1) {
    const [at, value] = keys[i];
    if (ms < at) {
      const [before, from] = keys[i - 1];
      return from + (value - from) * smooth((ms - before) / (at - before));
    }
  }
  return keys[last][1];
}

function lightUp(root: THREE.Object3D, uniforms: LightUniforms, held: boolean) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.name.startsWith(LIGHT)) return;
    mesh.castShadow = false;
    const material = mesh.material as THREE.Material;
    material.onBeforeCompile = (shader) => {
      if (held) viewModelOnBeforeCompile(shader);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 gtLight;\nvarying float gtAlong;")
        // The first of the two texture numbers: 1 on the line, 0 where its glow on the wall ends; the second: 1 behind the plates.
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ngtLight = uv;\ngtAlong = position.z;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
varying vec2 gtLight;
varying float gtAlong;
uniform float uFull, uPulse, uFrom, uTo, uLevel, uOpen;`)
        .replace("#include <emissivemap_fragment>", `
float gtAt = (gtAlong - uFrom) / (uTo - uFrom);
float gtLit = 1.0 - smoothstep(uFull - 0.02, uFull + 0.02, gtAt);
float gtRun = exp(-pow((gtAt - uPulse) * 9.0, 2.0));
float gtLine = ${OUT_LEVEL} + ${(1 - OUT_LEVEL).toFixed(2)} * gtLit + 1.4 * gtRun;
float gtFall = gtLight.x > 0.999 ? 1.0 : 0.42 * gtLight.x * gtLight.x;
totalEmissiveRadiance *= mix(gtLine, uOpen, step(0.5, gtLight.y)) * gtFall * uLevel;`);
    };
    material.customProgramCacheKey = () => held ? "gt-look-light-held" : "gt-look-light";
  });
}

const newUniforms = ({ light }: GunLook): LightUniforms => ({
  uFull: { value: 1 }, uPulse: { value: 9 }, uFrom: { value: light.from }, uTo: { value: light.to }, uLevel: { value: 1 }, uOpen: { value: 0 },
});

type Plate = { nodes: [THREE.Object3D, 1 | -1][]; turn: number; out: number; after: number };

/** One gun of a collection. Belongs to its LoadedGun. */
export class GunLookMotion {
  /** What is to be heard in this frame, or null. */
  cue: LookCue | null = null;
  private readonly held: LightUniforms;
  private readonly slung: LightUniforms;
  private readonly plates: Plate[];
  private readonly inner: THREE.Object3D[] = [];
  private open = 0;
  private opened = false;
  private lastMs = -Infinity;
  private lastShotMs = -Infinity;

  /** After the held gun has its view-model materials and the back one its own. */
  constructor(readonly look: GunLook, hand: THREE.Object3D, back: THREE.Object3D) {
    this.held = newUniforms(look);
    this.slung = newUniforms(look);
    this.slung.uLevel.value = ON_THE_BACK;
    lightUp(hand, this.held, true);
    lightUp(back, this.slung, false);
    for (const root of [hand, back]) {
      root.traverse((object) => {
        if (object.name !== INNER_LIGHT) return;
        object.visible = false;
        if (root === hand) this.inner.push(object);
      });
    }
    this.plates = look.plates.map(({ node, turnDeg, out, after }) => ({
      nodes: (["l", "r"] as const).flatMap((side): Plate["nodes"] => {
        const found = hand.getObjectByName(`${node}${side}`);
        return found ? [[found, side === "l" ? 1 : -1]] : [];
      }),
      turn: THREE.MathUtils.degToRad(turnDeg),
      out,
      after,
    }));
  }

  /**
   * Once a frame for the gun in the hands. `rounds`: how full its magazine is, 0 to 1; `aim`: how far
   * the sight is up. In a still step `nowMs` stands and nothing here moves.
   */
  step(nowMs: number, frame: ReloadFrame, rounds: number, shot: boolean, aim: number) {
    const passed = Math.max(0, nowMs - this.lastMs);
    /** Another gun was in the hands for a while: this one is simply there. */
    const back = passed > AWAY_MS;
    if (back) this.opened = false;
    this.lastMs = nowMs;
    if (shot) this.lastShotMs = nowMs;
    this.cue = null;
    const { plan } = frame;
    let full = rounds;
    let open: number | null = null;
    if (frame.active && plan && frame.release === 0) {
      const ms = frame.progress * plan.ms;
      const { inspect } = this.look;
      const moments = plan.kind === "inspect" ? null : getMoments(plan);
      if (plan.kind === "inspect" && inspect) {
        const written = frame.progress * inspect.ms;
        open = along(inspect.open, written);
        full = rounds * along(inspect.light, written);
      } else if (moments) {
        const leaving = clamp01((ms - moments.leaves * plan.ms + OPEN_BEFORE_MS) / OPEN_MS);
        const since = ms - moments.seats * plan.ms;
        open = leaving * (1 - clamp01(since / SHUT_MS));
        const filling = ms - (this.look.fillsWithSlide ? moments.home : moments.seats) * plan.ms;
        full = rounds * (filling < 0 ? 1 - smooth(leaving) : smooth(clamp01(filling / REFILL_MS)));
      }
    }
    // Over, or cut short: they shut by themselves.
    open ??= Math.max(0, this.open - passed / SNAP_MS);
    if (this.plates.length > 0) {
      if (!this.opened && open > this.open) {
        this.opened = true;
        this.cue = "platesOpen";
      } else if (this.opened && open < this.open) {
        this.opened = false;
        this.cue = "platesClose";
      }
    }
    const { uFull, uPulse, uLevel } = this.held;
    uFull.value += (full - uFull.value) * (back ? 1 : 1 - Math.exp(-passed / FOLLOW_MS));
    uPulse.value = Math.min(9, (nowMs - this.lastShotMs) / PULSE_MS);
    uLevel.value = 1 - (1 - AIMED) * aim;
    this.setOpen(open);
  }

  /** Once a frame, whether it is in the hands or not: the line of the gun on the back or thigh. `rounds` as in `step`. */
  sling(rounds: number) {
    this.slung.uFull.value = rounds;
  }

  /** For a menu that shows the gun: the line and the plates as they are told. */
  show({ full = 1, open = 0 }: { full?: number; open?: number } = {}) {
    this.held.uFull.value = full;
    this.held.uPulse.value = 9;
    this.held.uLevel.value = 1;
    this.setOpen(open);
  }

  /** For the same menu: shows what it does, `ms` after the start. False once that is over. */
  demo(ms: number): boolean {
    const { inspect } = this.look;
    if (!inspect) return false;
    const { open, light } = inspect;
    const from = Math.min(open[0][0], light[0][0]);
    this.show({ open: along(open, from + ms), full: along(light, from + ms) });
    return from + ms < Math.max(open[open.length - 1][0], light[light.length - 1][0]);
  }

  /** Dev (behaviour probe). */
  probe() {
    const { uFull, uPulse, uLevel } = this.held;
    return {
      finish: this.look.finish, slung: this.slung.uFull.value, open: this.open, full: uFull.value, pulse: uPulse.value, level: uLevel.value,
      plates: this.plates.map(({ nodes }) => nodes.map(([node]) => [node.rotation.x, node.position.x])),
    };
  }

  private setOpen(open: number) {
    this.open = open;
    this.held.uOpen.value = smooth(open);
    for (const node of this.inner) node.visible = open > 0;
    for (const { nodes, turn, out, after } of this.plates) {
      const amount = smooth(clamp01((open - after) / PLATE_SHARE));
      for (const [node, side] of nodes) {
        node.rotation.x = amount * turn;
        // Its origin is on the gun's middle plane.
        node.position.x = amount * out * side;
      }
    }
  }
}
