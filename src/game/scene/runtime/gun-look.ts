import * as THREE from "three";
import type { GunLook, LookCue, LookInspect, LookPlate } from "../../weapons/collections";
import type { ReloadFrame } from "../../weapons/reload-choreography";
import { clamp01, MAG, type Plan, smooth } from "../../weapons/reloads/plan";
import { viewModelOnBeforeCompile } from "./view-model";

/**
 * What moves on a gun of a collection (weapons/collections/): the plates that open while the magazine
 * is out or go with a part of the gun, and the lit line, which is as long as the magazine is full. A
 * picture only: it reads the reload that is played and never changes it.
 *
 * The same rules hold for every kind of reload:
 *  - a magazine or a box of belt: the plates open and the line goes out as it leaves; from the moment
 *    the rounds count they shut and the line fills;
 *  - a cylinder: they open with it. The rounds that were not fired stay in it, so the line stays as it
 *    is and grows from there;
 *  - shells one by one: nothing leaves the gun, so the plates stay shut and the line goes up with each shell.
 */

const LIGHT = "skin_light";
/** The light behind the plates: on only while they are open. */
const INNER_LIGHT = "skin_light_in";

/** The line this much darker with the sight up, and on the gun on the back. */
const AIMED = 0.25;
const ON_THE_BACK = 0.35;
/** The dark part at each end of a step, as a share of it. */
const STEP_GAP = 0.08;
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
/** Shots closer together than this belong to one burst, with room for a slow frame. */
const BURST_MS = 130;
/** A plate takes this share of the time the whole set needs, if its look does not say. */
const PLATE_SHARE = 0.7;

export type LightUniforms = Record<"uFull" | "uPulse" | "uFrom" | "uTo" | "uLevel" | "uOpen" | "uRound" | "uGap" | "uSteps" | "uBeat", { value: number }>;

/**
 * When the magazine starts to move or the cylinder to open, when the rounds count and when the slide
 * starts home, as shares of the plan. `keeps`: the rounds that are left stay in the gun. Null: it has none of that.
 */
type Moments = { leaves: number; seats: number; home: number; keeps: boolean };
const momentsOf = new WeakMap<Plan, Moments | null>();

export function getMoments(plan: Plan): Moments | null {
  let moments = momentsOf.get(plan);
  if (moments === undefined) {
    const { bolt, crane } = plan.parts;
    const keeps = crane.length > 0;
    const keys = plan.things.find(({ node }) => node === MAG)?.keys ?? [];
    const moved = keeps
      ? crane.findIndex(({ v }) => v > 0)
      : keys.findIndex(({ mode, at, turn }) => mode !== "track" || [...at, ...turn].some((v) => v !== 0));
    const [seats] = plan.seats;
    const home = bolt.findIndex(({ v }, i) => i > 0 && v === 0 && bolt[i - 1].v > 0 && bolt[i].t > seats);
    // A reload that a click can end brings shells one by one.
    moments = moved > 0 && seats !== undefined && plan.kind !== "action" && !plan.stop
      ? { leaves: (keeps ? crane : keys)[moved - 1].t, seats, home: home > 0 ? bolt[home - 1].t : seats, keeps }
      : null;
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

/** Gives the lit lines under `root` their shader and these numbers. One shader for all, also for the lights of a knife (melee-light.ts). */
export function lightUp(root: THREE.Object3D, uniforms: LightUniforms, held: boolean) {
  root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    if (!mesh.isMesh || !mesh.name.startsWith(LIGHT)) return;
    mesh.castShadow = false;
    const material = mesh.material as THREE.Material;
    material.onBeforeCompile = (shader) => {
      if (held) viewModelOnBeforeCompile(shader);
      Object.assign(shader.uniforms, uniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec2 gtLight;\nvarying vec3 gtPlace;")
        // The first of the two texture numbers: 1 on the line, 0 where its glow on the wall ends; the second: 1 behind the plates.
        .replace("#include <begin_vertex>", "#include <begin_vertex>\ngtLight = uv;\ngtPlace = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", `#include <common>
varying vec2 gtLight;
varying vec3 gtPlace;
uniform float uFull, uPulse, uFrom, uTo, uLevel, uOpen, uRound, uGap, uSteps, uBeat;`)
        .replace("#include <emissivemap_fragment>", `
float gtTurn = fract(atan(-gtPlace.x, gtPlace.y) / 6.2831853);
float gtAt = ((uRound > 0.5 ? gtTurn - uGap * step(0.5, gtTurn) : gtPlace.z) - uFrom) / (uTo - uGap - uFrom);
float gtLit = 1.0 - smoothstep(uFull - 0.02, uFull + 0.02, gtAt);
float gtRun = exp(-pow((gtAt - uPulse) * 9.0, 2.0));
if (uSteps > 0.5) {
  float gtStep = clamp(floor(gtAt * uSteps), 0.0, uSteps - 1.0);
  float gtShown = 1.0 - smoothstep(${(0.5 - STEP_GAP).toFixed(3)}, ${(0.5 - STEP_GAP * 0.6).toFixed(3)}, abs(gtAt * uSteps - gtStep - 0.5));
  gtLit = clamp(uFull * uSteps - gtStep, 0.0, 1.0) * gtShown;
  gtRun = gtShown * (uBeat < -0.5 ? gtRun : abs(gtStep - uBeat) < 0.5 ? exp(-2.5 * uPulse) : 0.0);
}
float gtLine = ${OUT_LEVEL} + ${(1 - OUT_LEVEL).toFixed(2)} * gtLit + 1.4 * gtRun;
float gtFall = gtLight.x > 0.999 ? 1.0 : 0.42 * gtLight.x * gtLight.x;
totalEmissiveRadiance *= mix(gtLine, uOpen, step(0.5, gtLight.y)) * gtFall * uLevel;`);
    };
    material.customProgramCacheKey = () => held ? "gt-look-light-held" : "gt-look-light";
  });
}

export const newUniforms = ({ from, to, round, gap, steps, stepPerShot, level }: Required<GunLook["light"]>): LightUniforms => ({
  uFull: { value: 1 }, uPulse: { value: 9 }, uFrom: { value: from }, uTo: { value: to }, uLevel: { value: level }, uOpen: { value: 0 },
  uRound: { value: round ? 1 : 0 }, uGap: { value: gap }, uSteps: { value: steps }, uBeat: { value: stepPerShot ? 0 : -1 },
});

type Plate = Required<Pick<LookPlate, "out" | "up" | "forward" | "after" | "takes">> & {
  nodes: { node: THREE.Object3D; side: 1 | -1; rest: THREE.Vector3 }[];
  turn: number;
  swing: number;
  /** How far the part it goes with has moved, 0 to 1; null: it opens in a reload. */
  followed: (() => number) | null;
};

/** How far a part has moved from where it is now. Called with every part at rest. */
function follow(root: THREE.Object3D, { part, over }: NonNullable<LookPlate["follows"]>): () => number {
  const node = root.getObjectByName(part);
  if (!node) return () => 0;
  if (part === "part_cover" || part === "part_crane") {
    const rest = node.quaternion.clone();
    const most = THREE.MathUtils.degToRad(over);
    return () => clamp01(node.quaternion.angleTo(rest) / most);
  }
  const rest = node.position.z;
  return () => clamp01(Math.abs(node.position.z - rest) / over);
}

/** One gun of a collection. Belongs to its LoadedGun. */
export class GunLookMotion {
  /** What is to be heard in this frame, or null. */
  cue: LookCue | null = null;
  private readonly held: LightUniforms;
  private readonly slung: LightUniforms;
  private readonly plates: Plate[];
  private readonly inner: THREE.Object3D[] = [];
  /** Some plates open in a reload: only then it is heard. */
  private readonly opens: boolean;
  private readonly light: Required<GunLook["light"]>;
  private open = 0;
  private opened = false;
  /** How full the gun was when the reload began that is on now. */
  private before: number | null = null;
  private lastMs = -Infinity;
  private lastShotMs = -Infinity;

  /** After the held gun has its view-model materials and the back one its own. */
  constructor(readonly look: GunLook, hand: THREE.Object3D, back: THREE.Object3D) {
    this.light = { round: false, gap: 0, steps: 0, stepPerShot: false, level: 1, ...look.light };
    this.held = newUniforms(this.light);
    this.slung = newUniforms(this.light);
    this.slung.uLevel.value = ON_THE_BACK * this.light.level;
    lightUp(hand, this.held, true);
    lightUp(back, this.slung, false);
    for (const root of [hand, back]) {
      root.traverse((object) => {
        if (object.name !== INNER_LIGHT) return;
        object.visible = false;
        if (root === hand) this.inner.push(object);
      });
    }
    this.plates = look.plates.map(({ node: name, turnDeg, swingDeg = 0, out, up = 0, forward = 0, after = 0, takes = PLATE_SHARE, follows }) => ({
      nodes: (["l", "r"] as const).flatMap((side): Plate["nodes"] => {
        const node = hand.getObjectByName(`${name}${side}`);
        return node ? [{ node, side: side === "l" ? 1 : -1, rest: node.position.clone() }] : [];
      }),
      turn: THREE.MathUtils.degToRad(turnDeg),
      swing: THREE.MathUtils.degToRad(swingDeg),
      out, up, forward, after, takes,
      followed: follows ? follow(hand, follows) : null,
    }));
    this.opens = look.plates.some(({ follows }) => !follows);
  }

  /**
   * Once a frame for the gun in the hands. `rounds`: how full its magazine is, 0 to 1; `aim`: how far
   * the sight is up. In a still step `nowMs` stands and nothing here moves. After the gun's parts are
   * posed: some plates go with them.
   */
  step(nowMs: number, frame: ReloadFrame, rounds: number, shot: boolean, aim: number) {
    const passed = Math.max(0, nowMs - this.lastMs);
    /** Another gun was in the hands for a while: this one is simply there. */
    const back = passed > AWAY_MS;
    if (back) this.opened = false;
    this.lastMs = nowMs;
    if (shot) {
      const { uBeat } = this.held;
      if (this.light.stepPerShot) uBeat.value = nowMs - this.lastShotMs < BURST_MS ? (uBeat.value + 1) % this.light.steps : 0;
      this.lastShotMs = nowMs;
    }
    this.cue = null;
    const { plan } = frame;
    let full = rounds;
    let open: number | null = null;
    let before: number | null = null;
    if (frame.active && plan && frame.release === 0) {
      const ms = frame.progress * plan.ms;
      const { inspect } = this.look;
      const moments = plan.kind === "inspect" ? null : getMoments(plan);
      if (plan.kind === "inspect" && inspect) {
        const written = frame.progress * inspect.ms;
        open = along(inspect.open, written);
        full = rounds * along(inspect.light, written);
      } else if (moments) {
        const sinceLeft = ms - moments.leaves * plan.ms + OPEN_BEFORE_MS;
        const since = ms - moments.seats * plan.ms;
        open = clamp01(sinceLeft / (this.look.openMs ?? OPEN_MS)) * (1 - clamp01(since / SHUT_MS));
        const filling = ms - (this.look.fillsWithSlide ? moments.home : moments.seats) * plan.ms;
        const filled = smooth(clamp01(filling / REFILL_MS));
        if (moments.keeps) {
          before = this.before ?? rounds;
          full = before + (rounds - before) * filled;
        } else {
          full = rounds * (filling < 0 ? 1 - smooth(clamp01(sinceLeft / OPEN_MS)) : filled);
        }
      }
    }
    this.before = before;
    // Over, or cut short: they shut by themselves.
    open ??= Math.max(0, this.open - passed / SNAP_MS);
    if (this.opens) {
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
    uLevel.value = this.light.level * (1 - (1 - AIMED) * aim);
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
    this.held.uLevel.value = this.light.level;
    this.setOpen(open);
  }

  /** For the same menu, after it has moved a part of the gun: the plates that go with it. */
  followParts() {
    this.setOpen(this.open);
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
    const { uFull, uPulse, uLevel, uBeat } = this.held;
    return {
      finish: this.look.finish, slung: this.slung.uFull.value, open: this.open, full: uFull.value, pulse: uPulse.value, level: uLevel.value, beat: uBeat.value,
      plates: this.plates.map(({ nodes }) => nodes.map(({ node }) => [node.rotation.x, node.position.x])),
    };
  }

  private setOpen(open: number) {
    this.open = open;
    /** The widest gap the light behind the plates is seen through. */
    let widest = open;
    for (const { nodes, turn, swing, out, up, forward, after, takes, followed } of this.plates) {
      const share = followed ? followed() : clamp01((open - after) / takes);
      if (followed) widest = Math.max(widest, share);
      const amount = smooth(share);
      for (const { node, side, rest } of nodes) {
        node.rotation.x = amount * turn;
        node.rotation.z = amount * swing * side;
        node.position.set(rest.x + amount * out * side, rest.y + amount * up, rest.z + amount * forward);
      }
    }
    this.held.uOpen.value = smooth(widest);
    for (const node of this.inner) node.visible = widest > 0;
  }
}
