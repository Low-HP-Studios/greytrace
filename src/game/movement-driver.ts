import type { MoveButton, MoveSettings, MovementView } from "../sim/movement/movement-sim";
import { MovementSim } from "../sim/movement/movement-sim";
import type { EventList } from "../sim/movement/state";
import { MOVE } from "../sim/movement/tuning";
import type { MoveWorld } from "../sim/movement/world";
import { Footing } from "./footing";
import { hands } from "./input/hands";
import { resolveLandingDip, sampleLandingDip, VIEW_TUNING } from "./movement";
import type { MovementActionKind, MovementActionState, SlideState } from "./PlayerController";
import { MovingRecoil } from "./weapons/moving-recoil";
import type { ActionKeys, BindingKey } from "./settings/bindings";
import { DEFAULT_MOVEMENT_SETTINGS, type MovementProfileSettings } from "./types";

/** The view and the body lean into a slide and come out of it over this long. */
const SLIDE_ENTRY_S = 0.12;
const SLIDE_RECOVER_S = 0.14;
/** How long the clips of a wall kick and of a hard landing play. */
const KICK_ACTION_S = 0.36;
const LAND_ACTION_S = 0.3;
/** The landing clip is for landings this hard, by someone who then stands (m/s). */
const LAND_ACTION_MIN_IMPACT = 7;
const LAND_ACTION_MAX_SPEED = 2.5;
/** Behind the gun rack nobody calls: that time does not count for the view (seconds). */
const MOST_STEP_S = 0.05;

const BUTTONS: readonly (readonly [MoveButton, BindingKey])[] = [
  ["forward", "moveForward"],
  ["back", "moveBackward"],
  ["left", "moveLeft"],
  ["right", "moveRight"],
  ["sprint", "sprint"],
  ["crouch", "crouch"],
  ["crouchToggle", "crouchToggle"],
  ["jump", "jump"],
];
/** What counts is the press: with one key held, the other one is a press too. */
const PRESSED: readonly MoveButton[] = ["jump", "crouchToggle"];

type HeldKeys = Readonly<Record<string, boolean>>;
/** One of the keys of an action is down. `but`: not counting this one. */
export function isAnyDown(codes: readonly string[], held: HeldKeys, but = ""): boolean {
  for (let i = 0; i < codes.length; i += 1) if (codes[i] !== but && held[codes[i]]) return true;
  return false;
}

const isHeldByHand = (button: MoveButton) =>
  (button === "sprint" || button === "crouch" || button === "jump") && hands.held(button);

/**
 * Joins MovementSim (src/sim/movement), which moves the player, to
 * PlayerController and GameplayRuntime: hands it the keys and what holds for a
 * frame, and keeps what the camera, the body and the sounds take from its
 * events. All times are game time (ms).
 */
export class MovementDriver {
  readonly sim: MovementSim;
  /** For view and body, with a way out after the slide. Used again. */
  readonly slide: SlideState = {
    active: false, phase: "none", progress: 0, headingYaw: 0,
  };
  /** How much of a shot's kick his way over the ground takes away. */
  readonly recoil = new MovingRecoil();
  /** How high he stands for the view, his own and from outside. */
  readonly footing = new Footing();
  /** The player fell out of the map in the last frame. */
  fellOut = false;
  private lastMs = NaN;
  private slideLeftAtMs = -Infinity;
  private dipDepth = 0;
  private landedAtMs = -Infinity;
  /** The push of a kick off a wall, a small dip of its own. */
  private kickDepth = 0;
  private kickedAtMs = -Infinity;
  private actionKind: MovementActionKind = "none";
  private actionAtMs = 0;

  constructor(world: MoveWorld) {
    this.sim = new MovementSim(world);
  }

  get view(): MovementView {
    return this.sim.view;
  }

  get events(): EventList {
    return this.sim.events;
  }

  /**
   * A key as it went down or up, at the time the browser saw it. One key may do several
   * things, and two keys the same: that is held while either is down (`held`).
   * What a controller or a finger still holds does not end with the key.
   */
  key(code: string, down: boolean, keys: ActionKeys, held: HeldKeys, atMs: number, nowMs: number) {
    for (const [button, action] of BUTTONS) {
      if (!keys[action].includes(code) || (!down && isHeldByHand(button))) continue;
      if (!isAnyDown(keys[action], held, code)) this.sim.button(button, down, atMs, nowMs);
      else if (down && PRESSED.includes(button)) this.sim.tap(button, atMs, nowMs);
    }
  }

  /** A notch of the wheel: a press that is over at once. */
  tap(code: string, keys: ActionKeys, atMs: number, nowMs: number) {
    for (const [button, action] of BUTTONS) if (keys[action].includes(code)) this.sim.tap(button, atMs, nowMs);
  }

  /**
   * A key that has been down for a while: it repeats, or the mouse came after it.
   * It moves the player again after a pause, but is no fresh press of jump or crouch.
   */
  hold(code: string, keys: ActionKeys, nowMs: number) {
    for (const [button, action] of BUTTONS) {
      if (button === "crouch" || PRESSED.includes(button)) continue;
      if (keys[action].includes(code)) this.sim.button(button, true, nowMs, nowMs, false);
    }
  }

  /**
   * A button of a controller or a finger went down or up. A key that is still down keeps
   * its action: letting go of the other device does not end it.
   */
  press(button: MoveButton, down: boolean, held: HeldKeys, keys: ActionKeys, atMs: number, nowMs: number) {
    if (!down) {
      for (const [other, action] of BUTTONS) if (other === button && isAnyDown(keys[action], held)) return;
    }
    this.sim.button(button, down, atMs, nowMs);
  }

  /**
   * The crouch button of a controller may switch instead of hold. Whoever switches with a key
   * too stays down when he goes back to the keys; with a key to hold, that key says it again.
   */
  tapCrouch(on: boolean, keysSwitch: boolean) {
    const { settings, state } = this.sim;
    if (settings.crouchToggle && !on && keysSwitch) state.staysLow = state.wantCrouch;
    settings.crouchToggle = on;
  }

  /** The saved speeds against their defaults, and whether the gun fires (it ends a sprint). */
  setFromGame(saved: MovementProfileSettings, fire: boolean) {
    const { settings } = this.sim;
    settings.walkScale = saved.rifleWalkSpeedScale / DEFAULT_MOVEMENT_SETTINGS.rifleWalkSpeedScale;
    settings.jogScale = saved.rifleJogSpeedScale / DEFAULT_MOVEMENT_SETTINGS.rifleJogSpeedScale;
    settings.sprintScale = saved.rifleRunSpeedScale / DEFAULT_MOVEMENT_SETTINGS.rifleRunSpeedScale;
    settings.crouchScale = saved.crouchSpeedScale / DEFAULT_MOVEMENT_SETTINGS.crouchSpeedScale;
    settings.fire = fire;
  }

  get settings(): MoveSettings {
    return this.sim.settings;
  }

  /** Spawn or teleport. `keepKeys`: held keys and crouch stay. */
  place(x: number, y: number, z: number, yaw: number, keepKeys: boolean) {
    this.sim.reset(x, y, z, yaw, keepKeys);
    this.forget();
  }

  /** Nothing of the way here counts for the view any more. */
  private forget() {
    this.slideLeftAtMs = -Infinity;
    this.dipDepth = this.kickDepth = 0;
    this.actionKind = "none";
    this.fellOut = false;
    this.recoil.reset();
    this.footing.reset();
    this.fillSlide(0);
  }

  /**
   * Behind the gun rack the player stands still where he is, also in the air.
   * The game clock runs on there: called every frame, this takes the time out.
   * (Behind the pause menu the clock stands, and nobody calls anything.)
   */
  stand(nowMs: number) {
    this.sim.events.count = 0;
    this.sim.restartClock(nowMs);
  }

  /** Once per frame, when the look and the settings of the frame are final. */
  advance(nowMs: number, yaw: number): MovementView {
    const wasSliding = this.sim.view.slide.active;
    const view = this.sim.advance(nowMs, yaw);
    this.fellOut = false;
    // The rules of a map put him somewhere else (a fall on a movement map).
    if (this.sim.placedYaw !== null) this.forget();
    const { items, count } = this.sim.events;
    for (let i = 0; i < count; i += 1) {
      const event = items[i];
      if (event.type === "landed") {
        const dip = resolveLandingDip(event.impact);
        if (dip > 0) {
          this.dipDepth = dip;
          this.landedAtMs = event.atMs;
        }
        if (event.impact >= LAND_ACTION_MIN_IMPACT) this.startAction("land", event.atMs);
      } else if (event.type === "kicked") {
        this.startAction("wallKick", event.atMs);
        this.kickDepth = VIEW_TUNING.kickDip * event.quality;
        this.kickedAtMs = event.atMs;
      } else if (event.type === "fellOut") {
        this.fellOut = true;
      }
    }
    this.footing.step(this.sim.world, view, Number.isNaN(this.lastMs) ? 0 : Math.min(MOST_STEP_S, (nowMs - this.lastMs) / 1000));
    this.lastMs = nowMs;
    if (wasSliding && !view.slide.active) this.slideLeftAtMs = nowMs;
    this.fillSlide(nowMs);
    return view;
  }

  /** The speed the keys ask for now, for whatever looks a moment ahead. `aimT`: 0 to 1, how far the gun is up. */
  wishSpeed(aimT: number): number {
    const { settings: s, view } = this;
    if (view.sprinting) return MOVE.sprint * s.sprintScale * (s.freeHands ? MOVE.handsFree : 1);
    if (view.crouched) return MOVE.crouch * s.crouchScale;
    const jog = this.jogSpeed;
    const pushed = jog * this.sim.pushed;
    const onFoot = view.tier === "walk" ? MOVE.walk * s.walkScale : pushed;
    return onFoot + (Math.min(onFoot, jog * s.aimShare) - onFoot) * aimT;
  }

  private get jogSpeed(): number {
    const { settings: s } = this;
    return MOVE.jog * s.jogScale * (s.freeHands ? MOVE.handsFreeJog : 1);
  }

  /** After `advance`, once per frame. `speed`: as the game has it, 0 while he is held still. */
  stepRecoil(speed: number, aimT: number, dt: number) {
    const { view } = this;
    const full = this.jogSpeed * MOVE.sideShare * (1 + (this.settings.aimShare - 1) * aimT);
    this.recoil.step(speed, full, view.grounded, dt);
  }

  /** How far the eye is down from the last landing and the last kick off a wall (m). Only its place, never where he aims. */
  landingDip(nowMs: number): number {
    return sampleLandingDip(this.dipDepth, (nowMs - this.landedAtMs) / 1000) +
      sampleLandingDip(this.kickDepth, (nowMs - this.kickedAtMs) / 1000);
  }

  /** The move the body plays a clip for, where clips move it. Going over things and climbing have none. */
  readAction(action: MovementActionState, bodyYaw: number, nowMs: number) {
    const { slide } = this;
    action.headingYaw = bodyYaw;
    if (slide.active) {
      action.kind = "slide";
      action.progress = 1;
      action.headingYaw = slide.headingYaw;
      return;
    }
    const lasts = this.actionKind === "land" ? LAND_ACTION_S : KICK_ACTION_S;
    const progress = Math.max(0, (nowMs - this.actionAtMs) / (lasts * 1000));
    if (progress >= 1 || (this.actionKind === "land" && this.view.speed > LAND_ACTION_MAX_SPEED)) {
      this.actionKind = "none";
    }
    action.kind = this.actionKind;
    action.progress = this.actionKind === "none" ? 0 : progress;
  }

  private startAction(kind: MovementActionKind, atMs: number) {
    this.actionKind = kind;
    this.actionAtMs = atMs;
  }

  private fillSlide(nowMs: number) {
    const { slide, view } = this;
    if (view.slide.active) {
      const entry = view.slide.ageS / SLIDE_ENTRY_S;
      slide.active = true;
      slide.phase = entry < 1 ? "entry" : "glide";
      slide.progress = entry < 1 ? entry : 0;
      slide.headingYaw = view.slide.yaw;
      return;
    }
    const left = (nowMs - this.slideLeftAtMs) / (SLIDE_RECOVER_S * 1000);
    slide.active = left < 1;
    slide.phase = left < 1 ? "recover" : "none";
    slide.progress = left < 1 ? left : 0;
  }
}
