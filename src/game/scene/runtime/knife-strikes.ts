import * as THREE from "three";
import { smoothstep } from "../../anim/ease";
import { PunchBeat, variation, wayOf } from "../../anim/punch";
import type { MeleeView } from "../../melee/melee";
import { MELEE, type MeleeBlow, type MeleeRow } from "../../melee/melee-data";
import type { MeleeModel } from "./melee-model";
import { type KnifeFrame, type KnifePose, turnTo } from "./knife-pose";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth, viewModelKnife } from "./view-model";

/**
 * The strikes of the knife: slash, slash back, stab, and the one in the air, and the trail of its edge. The trunk's
 * share is `anim/knife.ts`; both go by the same `PunchBeat`, whose numbers are there too.
 *
 * A strike is four places of the knife: how it is carried, drawn back, at the hit, and past it. Before his own eyes the
 * one drawn back is measured from his eye, from outside from his shoulder. A wrist does not bend much toward the little
 * finger: the blade stands at 40 degrees or more to the forearm, so it lies across the way of a slash, and in a stab it
 * looks up a little.
 */
const DEG = Math.PI / 180;
const { clamp, lerp } = THREE.MathUtils;

type Way = readonly [right: number, up: number, back: number];
type Looks = {
  /** Which way the blade and its spine look. For a knife turned over in the hand: as if it were not. */
  blade: Way;
  spine: Way;
  elbow: Way;
};
type Place = Looks & { at: Way };
type Strike = {
  /** Drawn back. `at`: the grip, from his eye or from his shoulder. */
  wind: Place;
  land: Looks;
  /** Past the hit. `at`: from where the grip was there. */
  past: Place;
  /** So far the way back, the way out and the way home go round. */
  draws: Way;
  round: Way;
  home: Way;
};
export type Blow = {
  own: Strike;
  seen: Strike;
  /** This far along the blade from the middle of the grip is what meets him (metres): a slash has the tip a little in him. */
  meets: number;
  /** So far it goes on into a body, and on at the air, along the blade (metres). */
  sinks: number;
  /** It goes on past the hit in about this time (ms), and so much of that way is done once it struck something. */
  pastMs: number;
  struckPast: number;
  /** The way home: from and to (ms after the landing, with `HOME_IN` for all of it), and how much of it is done by then. `KnifeHand` does what is left. */
  homeFrom: number;
  homeTo: number;
  homeShare: number;
  /** The knife turns over in the hand, the blade down, and comes back into the fist on the way home. */
  over: boolean;
};

const RIGGER: Record<Exclude<MeleeBlow, "hook" | "talon">, Blow> = {
  // From the upper right to the lower left.
  slash: {
    own: {
      wind: { at: [0.25, 0.05, -0.38], blade: [0.25, 0.92, 0.31], spine: [0.56, -0.4, 0.73], elbow: [0.8, -0.6, 0.1] },
      land: { blade: [-0.86, 0.36, -0.36], spine: [-0.02, 0.68, 0.74], elbow: [0.6, -0.8, 0.1] },
      past: { at: [-0.27, -0.2, 0.12], blade: [-0.91, -0.21, -0.36], spine: [-0.4, 0.21, 0.89], elbow: [0.5, -0.85, 0] },
      draws: [0.03, 0, 0],
      round: [0.1, 0.08, 0],
      home: [0, -0.05, 0.04],
    },
    seen: {
      wind: { at: [0.16, 0.06, -0.24], blade: [0.2, 0.91, 0.35], spine: [0.54, -0.41, 0.73], elbow: [0.9, -0.3, 0.3] },
      land: { blade: [-0.82, 0.41, -0.41], spine: [0.17, 0.85, 0.5], elbow: [0.8, -0.6, 0.1] },
      past: { at: [-0.3, -0.34, 0.22], blade: [-0.97, -0.23, -0.11], spine: [-0.25, 0.83, 0.5], elbow: [0.6, -0.8, 0] },
      draws: [0, 0, -0.1],
      round: [0.12, 0.1, 0],
      home: [0, -0.04, -0.06],
    },
    meets: 0.125, sinks: 0, pastMs: 38, struckPast: 0.85, homeFrom: 130, homeTo: 385, homeShare: 0.6, over: false,
  },
  // Back from the left, flatter, the back of the hand up.
  back: {
    own: {
      wind: { at: [-0.16, -0.06, -0.4], blade: [-0.94, 0.11, 0.32], spine: [0.34, 0.35, 0.87], elbow: [0.7, -0.6, 0.1] },
      land: { blade: [-0.86, -0.05, -0.51], spine: [-0.51, -0.07, 0.86], elbow: [0.8, -0.5, 0.1] },
      past: { at: [0.3, -0.02, 0.14], blade: [-0.66, -0.24, -0.71], spine: [-0.74, 0.06, 0.67], elbow: [0.9, -0.4, 0.1] },
      draws: [0, -0.04, 0],
      round: [-0.1, 0.02, 0],
      home: [0.03, -0.03, 0],
    },
    seen: {
      wind: { at: [-0.3, -0.05, -0.24], blade: [-0.52, 0.78, 0.36], spine: [0.68, 0.12, 0.72], elbow: [0.8, -0.5, -0.3] },
      land: { blade: [-0.84, 0.11, -0.53], spine: [-0.44, 0.43, 0.79], elbow: [0.9, -0.4, 0] },
      past: { at: [0.42, -0.06, 0.2], blade: [0, 0.65, -0.76], spine: [-0.68, 0.56, 0.48], elbow: [0.9, -0.4, 0.2] },
      draws: [0, 0, -0.06],
      round: [-0.08, 0.03, -0.04],
      home: [0.05, -0.05, 0],
    },
    meets: 0.125, sinks: 0, pastMs: 42, struckPast: 0.85, homeFrom: 110, homeTo: 370, homeShare: 1, over: false,
  },
  // Straight ahead from beside the ribs.
  stab: {
    own: {
      wind: { at: [0.17, -0.1, -0.24], blade: [0.05, 0.71, -0.71], spine: [0.72, 0.47, 0.52], elbow: [0.95, 0.1, 0.3] },
      land: { blade: [0.2, 0.55, -0.81], spine: [0.66, 0.54, 0.53], elbow: [0.98, 0.15, 0.1] },
      past: { at: [0, -0.012, 0.03], blade: [0.2, 0.45, -0.87], spine: [0.68, 0.57, 0.45], elbow: [0.98, 0.15, 0.1] },
      draws: [0.02, -0.02, 0],
      round: [0.02, -0.02, 0],
      home: [0.02, -0.05, 0],
    },
    seen: {
      wind: { at: [0.07, -0.24, -0.02], blade: [0, 0.47, -0.88], spine: [0.39, 0.81, 0.43], elbow: [0.45, -0.35, 0.85] },
      land: { blade: [0.1, 0.35, -0.93], spine: [0.54, 0.77, 0.35], elbow: [0.98, 0.1, 0.1] },
      past: { at: [0, -0.012, 0.03], blade: [0.1, 0.28, -0.95], spine: [0.55, 0.78, 0.29], elbow: [0.98, 0.1, 0.1] },
      draws: [0.03, 0, 0],
      round: [0.02, -0.03, 0],
      home: [0.02, -0.06, 0],
    },
    meets: 0.152, sinks: 0.05, pastMs: 30, struckPast: 1, homeFrom: 70, homeTo: 330, homeShare: 1, over: false,
  },
  // From behind the shoulder over the top, the blade down out of the fist.
  flying: {
    own: {
      wind: { at: [0.17, 0.14, -0.36], blade: [0.1, 0.75, 0.65], spine: [0.52, -0.6, 0.61], elbow: [0.6, -0.75, 0.2] },
      land: { blade: [0.12, 0.72, 0.68], spine: [0.33, -0.68, 0.66], elbow: [0.5, -0.85, 0.1] },
      past: { at: [-0.09, -0.26, 0.2], blade: [0.1, 0.99, -0.1], spine: [0.67, 0.01, 0.74], elbow: [0.5, -0.85, 0.1] },
      draws: [0.02, 0, 0],
      round: [0.02, 0.1, 0],
      home: [0.03, -0.06, 0.03],
    },
    seen: {
      wind: { at: [0.24, 0.22, -0.16], blade: [0, -0.53, 0.85], spine: [0.18, -0.83, -0.52], elbow: [1, -0.15, -0.2] },
      land: { blade: [0.11, 0.87, 0.49], spine: [0.35, -0.49, 0.8], elbow: [0.95, 0.1, 0] },
      past: { at: [-0.14, -0.4, 0.2], blade: [0.1, 0.99, 0.1], spine: [0.51, -0.14, 0.85], elbow: [0.9, -0.3, 0.1] },
      draws: [0.12, 0, -0.16],
      round: [0.05, 0.2, 0],
      home: [0.04, -0.06, -0.04],
    },
    meets: 0.152, sinks: 0.07, pastMs: 80, struckPast: 0.55, homeFrom: 130, homeTo: 470, homeShare: 1, over: true,
  },
};
/** Its heavy ones are the stab and the one in the air, with the times of theirs. */
export const BLOWS: Record<MeleeBlow, Blow> = { ...RIGGER, hook: RIGGER.stab, talon: RIGGER.flying };

/** From the landing until the hand is back, as `homeFrom` and `homeTo` were made for it (ms): they go along with the rules' own times. */
const HOME_IN: Record<MeleeKindOf, number> = { punch: 380, flying: 530 };
/** At the air: so far ahead of his eye the blade goes, as he sees it, and from outside where that is (metres). */
const OWN_AIR: Record<MeleeKindOf, number> = { punch: 0.8, flying: 0.86 };
type MeleeKindOf = MeleeView["kind"];
const SEEN_AIR: Record<MeleeBlow, Way> = {
  slash: [-0.02, -0.16, -0.74], back: [0.02, -0.18, -0.74], stab: [0.02, -0.16, -0.86], flying: [0, -0.24, -0.84], hook: [0.02, -0.16, -0.86], talon: [0, -0.24, -0.84],
};
/** This much of the way from there to the crosshair's line, where somebody met late will stand. */
const TO_THE_LINE: Record<MeleeKindOf, number> = { punch: 0.2, flying: 0.3 };
/** The place it goes to may move by itself: followed over about this time (seconds), and at most this fast (m/s), once it struck as
 * fast as a strike is anyway. */
const AIM = { seconds: 0.012, pace: 7, struck: 18 };
/** The pace at which it goes on while it can still meet somebody, and a frame more than the rules give it (ms). */
const OPEN_PACE = 0.35;
const OPEN_FRAME_MS = 17;
/** Turned over in the hand about its spine: from the hold of the fist to the other one (radians). */
const OVER = -175.5 * DEG;
/** Something hard throws it back this far, and it shakes there (metres, ms). */
const HARD = { back: 0.022, ms: 18 };
const SHAKE = { body: 0.005, wall: 0.009, flying: 1.6, ms: 26, everyMs: 41, turns: 9 };
/** It stands this long in what it struck (ms). */
const STOPS: Record<MeleeBlow, number> = { slash: 28, back: 28, stab: 50, flying: 80, hook: 50, talon: 80 };
/** It is all the way in after about this time (ms). */
const SINK_MS = 14;
/** No two are quite the same: the slope of its way (radians), and where it is drawn back to (metres). */
const VARIES = { slope: 8 * DEG, wind: 0.025 };
/** How far his shoulder comes ahead for it. */
const SHOULDER: Record<MeleeKindOf, number> = { punch: 1, flying: 1.3 };

const AHEAD = new THREE.Vector3(0, 0, -1);
const ORIGIN = new THREE.Vector3();
const SPINE = new THREE.Vector3(0, 1, 0);
const _way = new THREE.Vector3();
const _target = new THREE.Vector3();
const _homeAt = new THREE.Vector3();
const _homeTurn = new THREE.Quaternion();
const _elbow = new THREE.Vector3();
const _slope = new THREE.Quaternion();
const _q = new THREE.Quaternion();

/** One way through a strike, before his own eyes or from outside. */
class Drawn {
  readonly at = new THREE.Vector3();
  readonly turn = new THREE.Quaternion();
  readonly elbow = new THREE.Vector3();
  private readonly hit = new THREE.Vector3();
  private readonly wind = new THREE.Quaternion();
  private readonly land = new THREE.Quaternion();
  private readonly past = new THREE.Quaternion();

  /** `from`: where the place it is drawn back to is measured from, `went` 0-1 of the way past the hit, `home` 0-1. */
  work(way: Strike, blow: Blow, beat: PunchBeat, serial: number, from: THREE.Vector3, target: THREE.Vector3, went: number, home: number): void {
    const { at, turn, elbow, hit, wind, land, past } = this;
    const { drawn, out } = beat;
    turnTo(way.wind.blade, way.wind.spine, wind);
    turnTo(way.land.blade, way.land.spine, land);
    turnTo(way.past.blade, way.past.spine, past);
    _slope.setFromAxisAngle(AHEAD, variation(serial, 1) * VARIES.slope);
    land.premultiply(_slope);
    past.premultiply(_slope);
    // The grip when the blade is there. Turned over it is on the other side of the hand.
    hit.set(0, -0.015, blow.over ? -blow.meets : blow.meets).applyQuaternion(land).negate().add(target);
    if (out < 1) {
      _way.fromArray(way.wind.at).add(from);
      _way.x += variation(serial, 2) * VARIES.wind;
      _way.y += variation(serial, 3) * VARIES.wind;
      at.lerpVectors(_homeAt, _way, drawn).addScaledVector(_way.fromArray(way.draws), 4 * drawn * (1 - drawn)).lerp(hit, out);
      at.addScaledVector(_way.fromArray(way.round).applyQuaternion(_slope), 4 * out * (1 - out));
      // The wrist comes last, and then fast.
      turn.copy(_homeTurn).slerp(wind, drawn).slerp(land, out * (0.55 + 0.45 * out));
      elbow.fromArray(way.wind.elbow).lerp(_way.fromArray(way.land.elbow), out);
      return;
    }
    at.copy(hit).addScaledVector(_way.fromArray(way.past.at).applyQuaternion(_slope), went);
    turn.copy(land).slerp(past, went).slerp(_homeTurn, home);
    at.lerp(_homeAt, home).addScaledVector(_way.fromArray(way.home), 4 * home * (1 - home) * wayOf(serial));
    elbow.fromArray(way.land.elbow).lerp(_way.fromArray(way.past.elbow), went);
  }
}

export class KnifeStrikes {
  private readonly beat = new PunchBeat();
  private readonly own = new Drawn();
  private readonly seen = new Drawn();
  /** Where it goes, in the frame of his aim, followed softly. */
  private readonly aim = new THREE.Vector3();
  private serial = -1;

  /** Another run. */
  reset(): void {
    this.serial = -1;
  }

  /**
   * Once per frame while a strike is on. `out` comes as the knife is carried in this very frame and leaves as the strike has
   * it, so what it writes at the start and the end has to be that. `KnifeHand` softens whatever is cut short.
   */
  pose(view: MeleeView, row: Readonly<MeleeRow>, frame: Readonly<KnifeFrame>, out: KnifePose): void {
    const { beat, own: mine, seen, aim } = this;
    const { own, dt } = frame;
    beat.read(view, row);
    const { drawn, out: goes, since } = beat;
    const blow = BLOWS[view.blow];
    const struck = view.landed ? view.strike.kind : "none";

    _target.copy(frame.aim);
    if (frame.meets === "none") {
      // From outside the line of the crosshair passes over his head.
      _target.multiplyScalar(Math.min(1, OWN_AIR[view.kind] / Math.max(0.1, _target.length())));
      if (own < 1) _target.lerp(_way.fromArray(SEEN_AIR[view.blow]).lerp(_target, TO_THE_LINE[view.kind]), 1 - own);
    }
    if (this.serial !== view.serial) aim.copy(_target);
    // Somebody he ran into late may be somewhere else than the air it was going to.
    else if (struck !== "none") aim.add(_target.sub(aim).clampLength(0, AIM.struck * dt));
    else aim.add(_target.sub(aim).multiplyScalar(1 - Math.exp(-dt / AIM.seconds)).clampLength(0, AIM.pace * dt));
    this.serial = view.serial;

    // How far past the hit it is, and how far home.
    const stop = struck === "none" ? 0 : STOPS[view.blow];
    const whole = Math.max(row.wholeMs, row.landMs);
    // While it can still meet somebody it goes on slowly: at the air it never stands.
    const open = clamp(view.phase * whole - Math.max(0, since) - row.landMs, 0, row.openMs + OPEN_FRAME_MS) * OPEN_PACE;
    const slowly = 1 - Math.exp(-open / blow.pastMs);
    const went = lerp(slowly, struck === "none" ? 1 : Math.max(slowly, blow.struckPast), since < 0 ? 0 : 1 - Math.exp(-Math.max(0, since - stop) / blow.pastMs));
    const pace = Math.max(1, whole - row.landMs) / HOME_IN[view.kind];
    const home = since < 0 ? 0 : smoothstep((since - stop * 0.5 - blow.homeFrom * pace) / ((blow.homeTo - blow.homeFrom) * pace)) * blow.homeShare;

    _homeAt.copy(out.at);
    _homeTurn.copy(out.turn);
    if (own > 0) mine.work(blow.own, blow, beat, view.serial, ORIGIN, aim, went, home);
    if (own < 1) seen.work(blow.seen, blow, beat, view.serial, frame.shoulder, aim, went, home);
    const first = own > 0 ? mine : seen;
    out.at.copy(first.at);
    out.turn.copy(first.turn);
    _elbow.copy(first.elbow);
    if (own > 0 && own < 1) {
      out.at.lerp(seen.at, 1 - own);
      out.turn.slerp(seen.turn, 1 - own);
      _elbow.lerp(seen.elbow, 1 - own);
    }

    // Into the hand's other hold and back.
    const over = blow.over ? (since < 0 ? smoothstep(drawn * 1.1 - 0.05) : 1 - smoothstep((home - 0.1) / 0.7)) : 0;
    const share = smoothstep(view.share);
    if (since >= 0) this.feel(view, blow, since, over, 1 - home, out);
    if (share < 1) {
      out.at.lerpVectors(_homeAt, out.at, share);
      out.turn.slerpQuaternions(_homeTurn, _q.copy(out.turn), share);
    }
    // (Last, or the way home would be more than half a turn.)
    if (over > 0) {
      out.toHold = "reverse";
      out.toShare = over * share;
      out.turn.multiply(_q.setFromAxisAngle(SPINE, OVER * over * share));
    }
    const there = (since < 0 ? smoothstep(drawn * 0.6 + goes * 1.4) : 1 - smoothstep(home)) * share;
    out.shoulder = SHOULDER[view.kind] * there;
    out.real = there;
    out.elbow.copy(_elbow);
    out.elbowShare = (since < 0 ? smoothstep(drawn) : 1 - smoothstep(home)) * share;
  }

  /** What it struck: it goes in, or is thrown back, and trembles. */
  private feel(view: MeleeView, blow: Blow, since: number, over: number, left: number, out: KnifePose): void {
    const { kind } = view.strike;
    const fades = Math.exp(-since / 90) * left;
    _way.set(0, 0, over > 0.5 ? -1 : 1).applyQuaternion(out.turn);
    if (kind !== "wall") out.at.addScaledVector(_way, blow.sinks * (1 - Math.exp(-since / SINK_MS)) * fades);
    if (kind === "none") return;
    if (kind === "wall") out.at.z += HARD.back * (1 - Math.exp(-since / HARD.ms)) * left;
    const size = (kind === "wall" ? SHAKE.wall : SHAKE.body) * (view.kind === "flying" ? SHAKE.flying : 1);
    const shake = size * Math.exp(-since / SHAKE.ms) * Math.sin((since / SHAKE.everyMs) * Math.PI * 2);
    out.at.x += shake * 0.6;
    out.at.y += shake;
    out.turn.premultiply(_q.setFromAxisAngle(AHEAD, shake * SHAKE.turns));
  }
}

// ── The trail ──

/** Gone after this time (ms), and drawn from this share of the way out until this long after the landing. */
const TRAIL_MS = 105;
const TRAIL_FROM = 0.12;
const TRAIL_UNTIL_MS: Record<MeleeBlow, number> = { slash: 70, back: 70, stab: 1, flying: 1, hook: 1, talon: 1 };
/** A claw cuts with all of them, and tears on after the stop. */
const CLAW_TRAIL_UNTIL_MS: Record<MeleeBlow, number> = { slash: 90, back: 90, stab: 90, flying: 130, hook: 190, talon: 210 };
/** It stands: no new place of it (metres). */
const TRAIL_STANDS = 0.012;
/** Of the edge, from its end on: this much of it. */
const TRAIL_WIDE = 0.7;
/** Drawn places of the edge that are kept, and pieces the ribbon is made of. */
const KEPT = 32;
const PIECES = 56;
/** Nearer than this to the camera it is seen by himself (metres). */
const OWN_NEAR = 1.3;
/** One frame further apart than this is another place. */
const FAR = 0.8;

const vertexShader = /* glsl */ `
  attribute vec2 trail; // from the end of the edge to its inside, and how much of it is left
  uniform float gtViewModelScale;
  uniform float gtViewModelDepth;
  varying vec2 vTrail;
  void main() {
    vTrail = trail;
    gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
    gl_Position.xy *= gtViewModelScale;
    ${VIEW_MODEL_DEPTH_VERTEX}
  }
`;
const fragmentShader = /* glsl */ `
  varying vec2 vTrail;
  void main() {
    // A pale line where the end of the edge went, in the green of its bars: seen on sand by its edge, on the sky by its core.
    float line = 1.0 - smoothstep(0.05, 0.2, vTrail.x);
    vec3 color = mix(vec3(0.01, 0.2, 0.17), vec3(0.62, 1.0, 0.86), line);
    float alpha = mix(0.5 * (1.0 - vTrail.x) * (1.0 - vTrail.x), 0.85, line) * smoothstep(0.0, 0.03, vTrail.x) * vTrail.y;
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

const _heel = new THREE.Vector3();
const _end = new THREE.Vector3();
const _camera = new THREE.Matrix4();
const _was = new THREE.Matrix4();
const ONE = new THREE.Vector3(1, 1, 1);

/**
 * The trail of the edge: one ribbon through the places where the edge was drawn. Made with the model and built, drawn once
 * unseen and thrown away with it; its size never changes. It lies in the world, but goes along
 * with him, or in a run it would fly into his face.
 */
export class KnifeTrail {
  readonly root = new THREE.Group();
  private readonly geometry = new THREE.BufferGeometry();
  private readonly material = new THREE.ShaderMaterial({
    // Drawn as large as the knife is, and before the walls with it.
    uniforms: { gtViewModelScale: viewModelKnife, gtViewModelDepth: viewModelDepth },
    vertexShader, fragmentShader, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide,
  });
  private readonly position = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 2 * 3), 3).setUsage(THREE.DynamicDrawUsage);
  private readonly trail = new THREE.BufferAttribute(new Float32Array((PIECES + 1) * 2 * 2), 2).setUsage(THREE.DynamicDrawUsage);
  /** The oldest first: the end of the edge, its inside, and when (ms). */
  private readonly places = new Float32Array(KEPT * 6);
  private readonly times = new Float64Array(KEPT);
  private count = 0;
  private readonly beat = new PunchBeat();
  private camera: THREE.Camera | null = null;
  /** From the world to where that was in the frame before. */
  private readonly stood = new THREE.Matrix4();

  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- one trail belongs to one model, whose edge comes with every `step`
  constructor(_model: MeleeModel, private readonly claw = false) {
    const index: number[] = [];
    for (let i = 0; i < PIECES; i += 1) index.push(i * 2, i * 2 + 1, i * 2 + 2, i * 2 + 1, i * 2 + 3, i * 2 + 2);
    this.geometry.setAttribute("position", this.position);
    this.geometry.setAttribute("trail", this.trail);
    this.geometry.setIndex(index);
    const mesh = new THREE.Mesh(this.geometry, this.material);
    mesh.frustumCulled = false;
    mesh.renderOrder = 3;
    // Whose picture it is. Asked for in every frame, also with nothing to draw.
    mesh.onBeforeRender = (_renderer, _scene, camera) => {
      this.camera = camera;
    };
    this.root.add(mesh);
  }

  /**
   * Once per frame, last of all: the knife is where it is drawn in this frame and its matrices are up to date
   * (`sockets.edgeHeel`, `edgeEnd` and `tip` of the model). `shown` false: it is not drawn. `nowMs` stands in a pause.
   */
  step(view: MeleeView, model: MeleeModel, shown: boolean, nowMs: number): void {
    const { beat, times, places } = this;
    const strikes = shown && view.active && view.item !== "fists";
    if (this.count === 0 && !strikes) return;
    const last = this.count > 0 ? times[this.count - 1] : Number.NEGATIVE_INFINITY;
    if (nowMs < last) this.clear();
    if (this.camera) {
      _camera.compose(this.camera.position, this.camera.quaternion, ONE);
      if (this.count > 0) this.follow(model, this.camera);
      this.stood.copy(_camera).invert();
    }
    if (strikes && nowMs !== last) {
      beat.read(view, MELEE[view.row]);
      if (view.share === 1 && beat.out > TRAIL_FROM && beat.since < (this.claw ? CLAW_TRAIL_UNTIL_MS : TRAIL_UNTIL_MS)[view.blow]) this.add(model, nowMs);
    }
    // The oldest ones are over; one of them stays as the end of what is still seen.
    let over = 0;
    while (over < this.count - 1 && nowMs - times[over + 1] >= TRAIL_MS) over += 1;
    if (this.count > 0 && nowMs - times[this.count - 1] >= TRAIL_MS) over = this.count;
    if (over > 0) {
      places.copyWithin(0, over * 6, this.count * 6);
      times.copyWithin(0, over, this.count);
      this.count -= over;
    }
    this.write(nowMs);
  }

  /** Before his own eyes all of it stays where it is in the picture, and from outside it goes on with him. */
  private follow(model: MeleeModel, camera: THREE.Camera): void {
    const { places, stood } = this;
    // V in one frame is another picture.
    if (_heel.copy(camera.position).applyMatrix4(stood).length() > FAR) return;
    if (_end.setFromMatrixPosition(model.root.matrixWorld).distanceTo(camera.position) < OWN_NEAR) stood.premultiply(_camera);
    else {
      _end.setFromMatrixPosition(_was.copy(stood).invert());
      _heel.subVectors(camera.position, _end);
      stood.makeTranslation(_heel);
    }
    for (let i = 0; i < this.count * 2; i += 1) _end.fromArray(places, i * 3).applyMatrix4(stood).toArray(places, i * 3);
  }

  private add({ sockets }: MeleeModel, nowMs: number): void {
    const { places, times } = this;
    _heel.setFromMatrixPosition(sockets.edgeHeel.matrixWorld);
    _end.setFromMatrixPosition(sockets.edgeEnd.matrixWorld);
    _heel.lerpVectors(_end, _heel, TRAIL_WIDE);
    if (this.count > 0) {
      const i = (this.count - 1) * 6;
      const far = Math.hypot(_end.x - places[i], _end.y - places[i + 1], _end.z - places[i + 2]);
      if (far > FAR) this.count = 0;
      else if (far < TRAIL_STANDS) return;
    }
    if (this.count === KEPT) {
      places.copyWithin(0, 6);
      times.copyWithin(0, 1);
      this.count -= 1;
    }
    _end.toArray(places, this.count * 6);
    _heel.toArray(places, this.count * 6 + 3);
    times[this.count] = nowMs;
    this.count += 1;
  }

  /** The ribbon through them. */
  private write(nowMs: number): void {
    const { count, places, times, position, trail } = this;
    if (count < 2) {
      if (this.geometry.drawRange.count !== 0) this.geometry.setDrawRange(0, 0);
      return;
    }
    for (let piece = 0; piece <= PIECES; piece += 1) {
      const along = (piece / PIECES) * (count - 1);
      const i = Math.min(Math.floor(along), count - 2);
      const t = along - i;
      const left = clamp(1 - (nowMs - lerp(times[i], times[i + 1], t)) / TRAIL_MS, 0, 1);
      for (let side = 0; side < 2; side += 1) {
        const to = piece * 2 + side;
        for (let axis = 0; axis < 3; axis += 1) {
          const at = side * 3 + axis;
          position.array[to * 3 + axis] = through(
            places[Math.max(i - 1, 0) * 6 + at], places[i * 6 + at], places[(i + 1) * 6 + at], places[Math.min(i + 2, count - 1) * 6 + at], t,
          );
        }
        trail.array[to * 2] = side;
        trail.array[to * 2 + 1] = left * left;
      }
    }
    position.needsUpdate = trail.needsUpdate = true;
    this.geometry.setDrawRange(0, PIECES * 6);
  }

  /** Another place or another run: nothing may be left of it. */
  clear(): void {
    this.count = 0;
    this.geometry.setDrawRange(0, 0);
  }

  /** Geometry and materials that are its own. */
  dispose(): void {
    this.geometry.dispose();
    this.material.dispose();
  }
}

/** A smooth way through four places, between the middle two. */
function through(a: number, b: number, c: number, d: number, t: number): number {
  return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}
