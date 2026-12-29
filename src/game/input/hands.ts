import { useSyncExternalStore } from "react";
import { HAND_ACTIONS, type HandAction } from "./actions";

/**
 * The player's hands: what a controller or a finger holds, where the stick
 * stands and how far the view is to turn. Those devices write here, the game
 * reads; they never talk to PlayerController. The mouse and the keys keep the
 * code they always had and write here only that they were used.
 */

/** "mouse" means mouse and keyboard. */
export type Device = "mouse" | "pad" | "touch";
export type OtherDevice = Exclude<Device, "mouse">;
export const DEVICES: readonly Device[] = ["mouse", "pad", "touch"];

/** What the hands ask for in one live frame. One object, used again. */
export type HandFrame = {
  /** Right and forward with length 1, or 0 0 at rest; `push` 0 to 1. `fresh`: a newly pressed direction. */
  moveX: number;
  moveY: number;
  push: number;
  fresh: boolean;
  /** A stick: radians a second from the hip, after dead zone and curve. Yaw to the left, pitch up. */
  turnYaw: number;
  turnPitch: number;
  /** A finger: radians from the hip since the last live frame. */
  dragYaw: number;
  dragPitch: number;
  /** The tilt of a phone: radians a second from the hip. Aim assist never touches it. */
  tiltYaw: number;
  tiltPitch: number;
  /** Looking round while the aim stays: radians since the last live frame. They count only while "lookAround" is held. */
  aroundYaw: number;
  aroundPitch: number;
};

/** What the player does, for helpers and pictures of the other devices: as it was in the last live frame. */
export type HandsSeen = {
  /** 0 to 1, how far the sight is up; the zoom on screen; how many zooms the sight has. */
  raise: number;
  zoom: number;
  zoomSteps: number;
  /** He aims: the button is held, a gun is in the hands and free for it. */
  aims: boolean;
  /** The gun in the hands is being reloaded. */
  reloads: boolean;
  onGround: boolean;
  sliding: boolean;
  /** Until a slide gets its push again (ms), 0 when it is ready. */
  slideReadyIn: number;
  /** His hand is on a wall, and whether he can get up there. */
  wall: boolean;
  canClimb: boolean;
  /** A jump now throws him off the ledge. */
  throwOpen: boolean;
};

/** What a held trigger or sight may do at the moment a run says Go: with the mouse a held aim goes on too. */
export const GO_KEEPS: readonly HandAction[] = ["aim", "lookAround"];

type ActionListener = (action: HandAction, down: boolean, atMs: number) => void;

const BIT: Record<OtherDevice, number> = { pad: 1, touch: 2 };
const ALL_ACTIONS = Object.keys(HAND_ACTIONS) as HandAction[];

export class Hands {
  readonly frame: HandFrame = {
    moveX: 0, moveY: 0, push: 0, fresh: false,
    turnYaw: 0, turnPitch: 0, dragYaw: 0, dragPitch: 0, tiltYaw: 0, tiltPitch: 0, aroundYaw: 0, aroundPitch: 0,
  };
  readonly seen: HandsSeen = {
    raise: 0, zoom: 1, zoomSteps: 1, aims: false, reloads: false, onGround: true, sliding: false, slideReadyIn: 0, wall: false,
    canClimb: false, throwOpen: false,
  };
  /** Who pulled the trigger last: a shot belongs to him. */
  triggerBy: Device = "mouse";
  /** How far each device has turned the view since `clearTurned` (radians, both ways added up). */
  readonly turnedBy: Record<Device, number> = { mouse: 0, pad: 0, touch: 0 };
  /**
   * Counts every `letGo`, with what stayed up in the last one. Whoever writes here goes by it: what is really
   * held at that moment counts again only once it was let go (`LetGoGuard`).
   */
  letGoes = 0;
  lastKept: readonly HandAction[] = [];

  /** For each action, who holds it, as bits. */
  private readonly holders = Object.fromEntries(ALL_ACTIONS.map((action) => [action, 0])) as Record<HandAction, number>;
  private heldCount = 0;
  private inUse: Device = "mouse";
  private readonly actionListeners = new Set<ActionListener>();
  private readonly deviceListeners = new Set<() => void>();

  /** The device in use: it was the last to do something real. For pictures, sentences and boards. */
  get device(): Device {
    return this.inUse;
  }

  /** A real press, stick, key, click or finger. */
  used(device: Device) {
    if (device === this.inUse) return;
    this.inUse = device;
    for (const listener of this.deviceListeners) listener();
  }

  readonly onDevice = (listener: () => void) => {
    this.deviceListeners.add(listener);
    return () => {
      this.deviceListeners.delete(listener);
    };
  };

  held(action: HandAction): boolean {
    return this.holders[action] !== 0;
  }

  /** `atMs`: game time. The game hears of it at once, so a tap between two frames is not lost. */
  press(device: OtherDevice, action: HandAction, atMs: number) {
    const was = this.holders[action];
    if (was & BIT[device]) return;
    this.holders[action] = was | BIT[device];
    if (action === "fire") this.triggerBy = device;
    if (was !== 0) return;
    this.heldCount += 1;
    for (const listener of this.actionListeners) listener(action, true, atMs);
  }

  release(device: OtherDevice, action: HandAction, atMs: number) {
    const was = this.holders[action];
    if (!(was & BIT[device])) return;
    this.holders[action] = was & ~BIT[device];
    if (this.holders[action] === 0) this.up(action, atMs);
  }

  /** Once per reading, also 0 0 0 at rest. */
  stick(x: number, y: number, push: number, fresh: boolean) {
    const { frame } = this;
    frame.moveX = x;
    frame.moveY = y;
    frame.push = push;
    // Two readings in one frame must not swallow it.
    frame.fresh = push > 0 && (fresh || frame.fresh);
  }

  /** Once per reading, also 0 0 at rest. */
  turn(yaw: number, pitch: number) {
    this.frame.turnYaw = yaw;
    this.frame.turnPitch = pitch;
  }

  /** Adds up until the next live frame. */
  drag(yaw: number, pitch: number) {
    this.frame.dragYaw += yaw;
    this.frame.dragPitch += pitch;
  }

  tilt(yaw: number, pitch: number) {
    this.frame.tiltYaw = yaw;
    this.frame.tiltPitch = pitch;
  }

  /** Turns the view while "lookAround" is held, never the aim. Adds up until the next live frame. */
  around(yaw: number, pitch: number) {
    this.frame.aroundYaw += yaw;
    this.frame.aroundPitch += pitch;
  }

  /** Something turns the aim in this frame. */
  get turns(): boolean {
    const { frame } = this;
    return frame.turnYaw !== 0 || frame.turnPitch !== 0 || frame.dragYaw !== 0 || frame.dragPitch !== 0 ||
      frame.tiltYaw !== 0 || frame.tiltPitch !== 0;
  }

  /**
   * Everything up, but for `kept`, and nothing waits. No shot and no jump comes of it. `sticksStay`: the range
   * runs on, and he goes on walking and turning as with keys still held.
   */
  letGo(atMs: number, kept: readonly HandAction[] = [], sticksStay = false) {
    this.letGoes += 1;
    this.lastKept = kept;
    const { frame } = this;
    if (!sticksStay) {
      frame.moveX = frame.moveY = frame.push = 0;
      frame.fresh = false;
      frame.turnYaw = frame.turnPitch = frame.dragYaw = frame.dragPitch = frame.tiltYaw = frame.tiltPitch = 0;
      frame.aroundYaw = frame.aroundPitch = 0;
    }
    if (this.heldCount === 0) return;
    for (const action of ALL_ACTIONS) {
      if (this.holders[action] === 0 || kept.includes(action)) continue;
      this.holders[action] = 0;
      this.up(action, atMs);
    }
  }

  /** PlayerController, once per live frame, after he has read it. */
  endFrame() {
    this.frame.fresh = false;
    this.frame.dragYaw = this.frame.dragPitch = 0;
    this.frame.aroundYaw = this.frame.aroundPitch = 0;
  }

  /** At Go: from here on it is asked who turned the view. */
  clearTurned() {
    for (const device of DEVICES) this.turnedBy[device] = 0;
  }

  onAction(listener: ActionListener) {
    this.actionListeners.add(listener);
    return () => {
      this.actionListeners.delete(listener);
    };
  }

  private up(action: HandAction, atMs: number) {
    this.heldCount -= 1;
    for (const listener of this.actionListeners) listener(action, false, atMs);
  }
}

export const hands = new Hands();

/** The device in use, for what React draws. It changes on events, never per frame. */
export const useDevice = (): Device => useSyncExternalStore(hands.onDevice, () => hands.device);
