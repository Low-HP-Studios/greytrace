import { PerspectiveCamera } from "three";
import { sharedAudioManager as audio } from "../../src/game/Audio";
import type { FeltMove, TriggerFeel } from "../../src/game/feel/feel-data";
import { FeelPlayer } from "../../src/game/feel/feel-player";
import { actuatorOf, connectPs5, type FireSide, getHid, type HidReport, isPs5Pad, PadOutlet, type Ps5Problem } from "../../src/game/feel/outlets";
import type { Ps5Outlet } from "../../src/game/feel/ps5-outlet";
import { gameNow } from "../../src/game/game-clock";
import { WeaponSystem } from "../../src/game/Weapon";
import { getWeapon, WEAPON_IDS, type WeaponId } from "../../src/game/weapons/catalog";
import { ReloadChoreographer } from "../../src/game/weapons/reload-choreography";
import type { ReloadCue } from "../../src/game/weapons/reloads/plan";
import { BUTTON, describePad, type PadInfo } from "./names";
import { settings, TRIAL } from "./numbers";

/** What the page draws; a new object with every change. What moves all the time goes to `onFrame` instead. */
export type TrialState = Readonly<{
  pads: readonly PadInfo[];
  /** The one played with: it last pressed something. */
  mine: number | null;
  gun: WeaponId;
  ps5: "off" | "asking" | "on" | "lost" | Ps5Problem;
  newMotors: boolean;
  /** One push held by hand instead of the gun's. */
  held: TriggerFeel | null;
  sound: boolean;
  /** Another window is in front: nothing shakes, as in the game. */
  resting: boolean;
}>;

/** What is written straight into the page, once per frame. */
export type TrialFrame = {
  pad: Gamepad | null;
  rounds: number;
  magazine: number;
  gunWord: string;
  /** Messages to the controller in the last second. */
  messages: number;
  /** The PS5 controller's own word on its right trigger: 0 before the pressure point, 1 in it, 2 past it; null: it has not said. */
  wallWord: number | null;
  /** Where the right trigger was when the pressure point gave way last, 0 to 1. */
  gaveWayAt: number | null;
};

const STICK_USED = 0.5;
const FRAME_S = 1 / 60;
/** Places in the PS5 controller's report by cable, from memory of public descriptions: a real one has to confirm the second. */
const REPORT = { id: 0x01, rightPull: 5, rightWall: 41, length: 42 };
const PAST_WALL = 2;

const GUN_WORDS = {
  none: "Ready", noWeapon: "No gun", switching: "Coming up", reloading: "Reloading", empty: "Empty", sniperRechamber: "Working the bolt",
};

/**
 * The game's own guns, reloads and feel without the game around them: the right
 * trigger of a real controller fires, or a button of the page does.
 */
export class Trial {
  state: TrialState = {
    pads: [], mine: null, gun: "forge", ps5: getHid() ? "off" : "browser", newMotors: false, held: null, sound: true, resting: false,
  };
  readonly player = new FeelPlayer(settings);
  onFrame: (frame: TrialFrame) => void = () => {};

  private readonly listeners = new Set<() => void>();
  private readonly camera = new PerspectiveCamera();
  private readonly weapon = new WeaponSystem();
  private readonly reload = new ReloadChoreographer();
  private readonly frame: TrialFrame = {
    pad: null, rounds: 0, magazine: 0, gunWord: "", messages: 0, wallWord: null, gaveWayAt: null,
  };
  private readonly wasDown = new Set<number>();
  private padFires = false;
  /** A trigger that was held through a break fires only once it has been let go. */
  private mustLetGo = false;
  private pageFires = false;
  private triggerDown = false;
  /** The page fires a whole magazine by itself. */
  private emptying = false;
  private pad: PadOutlet | null = null;
  private ps5: Ps5Outlet | null = null;
  /** The times of the messages of the last second. */
  private readonly sentAt: number[] = [];
  private sends = 0;
  private request = 0;

  start(): () => void {
    this.camera.updateMatrixWorld();
    this.weapon.equipSlotWithWeapon("slotA", this.state.gun, { infiniteReserveAmmo: true });
    audio.preloadGunSounds([this.state.gun]);
    const wake = () => {
      audio.ensureStarted();
      window.removeEventListener("pointerdown", wake, true);
    };
    const left = () => this.rest();
    const lookedAway = () => {
      if (!document.hasFocus() || document.hidden) this.rest();
    };
    window.addEventListener("gamepadconnected", this.readPads);
    window.addEventListener("gamepaddisconnected", this.readPads);
    window.addEventListener("pointerdown", wake, true);
    window.addEventListener("blur", lookedAway);
    window.addEventListener("pagehide", left);
    document.addEventListener("visibilitychange", lookedAway);
    this.readPads();
    void this.connect(false);
    this.request = requestAnimationFrame(this.step);
    return () => {
      cancelAnimationFrame(this.request);
      window.removeEventListener("gamepadconnected", this.readPads);
      window.removeEventListener("gamepaddisconnected", this.readPads);
      window.removeEventListener("pointerdown", wake, true);
      window.removeEventListener("blur", lookedAway);
      window.removeEventListener("pagehide", left);
      document.removeEventListener("visibilitychange", lookedAway);
      this.player.stop();
      void this.disconnect();
    };
  }

  readonly subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  readonly getState = () => this.state;

  set(change: Partial<TrialState>): void {
    this.state = { ...this.state, ...change };
    for (const listener of this.listeners) listener();
  }

  // Buttons of the page.

  takeGun(gun: WeaponId): void {
    if (gun === this.state.gun) return;
    this.emptying = false;
    this.weapon.takeInHand("slotA", gun, gameNow(), { infiniteReserveAmmo: true });
    this.reload.reset();
    audio.endGunRun(true);
    audio.stopReloadCues();
    audio.preloadGunSounds([gun]);
    this.set({ gun });
  }

  pull(isDown: boolean): void {
    this.emptying = false;
    this.pageFires = isDown;
  }

  emptyMagazine(): void {
    this.emptying = true;
  }

  reloadGun(): void {
    this.emptying = false;
    this.weapon.beginReload(gameNow());
  }

  kill(head: boolean, count = 1): void {
    for (let i = 0; i < count; i += 1) this.player.kill(head, gameNow());
    if (this.state.sound) audio.playHit(head ? "head" : "body");
  }

  hit = () => this.player.hit(gameNow());
  dryFire = () => this.player.dryFire(gameNow());
  touch = (cue: ReloadCue) => this.player.cue(cue, 1, gameNow());
  move = (event: Partial<FeltMove> & Pick<FeltMove, "type">) =>
    this.player.moved({ impact: 0, quality: 1, pushed: false, goesOn: false, boosted: false, ...event }, gameNow());

  countDown(): void {
    for (let i = 0; i < 4; i += 1) this.player.count(i === 3, gameNow() + i * 600);
  }

  setNewMotors(newMotors: boolean): void {
    if (this.ps5) this.ps5.newMotors = newMotors;
    this.set({ newMotors });
  }

  // The PS5 controller's own way.

  async connect(ask: boolean): Promise<void> {
    if (this.ps5 || this.state.ps5 === "asking" || !getHid()) return;
    if (ask) this.set({ ps5: "asking" });
    const { outlet, problem } = await connectPs5(ask, (why) => {
      this.ps5 = null;
      this.set({ ps5: why });
    });
    if (!outlet) {
      // Without a question "none" only says that nothing was allowed before.
      if (ask || problem !== "none") this.set({ ps5: problem });
      return;
    }
    outlet.newMotors = this.state.newMotors;
    outlet.device.addEventListener("inputreport", this.readReport);
    this.ps5 = outlet;
    this.set({ ps5: "on" });
  }

  async disconnect(forget = false): Promise<void> {
    const { ps5 } = this;
    if (!ps5) return;
    this.ps5 = null;
    ps5.device.removeEventListener("inputreport", this.readReport);
    this.frame.wallWord = null;
    this.set({ ps5: "off" });
    await ps5.close();
    if (forget) await ps5.device.forget?.().catch(() => {});
  }

  private readonly readReport = ({ reportId, data }: HidReport) => {
    if (reportId !== REPORT.id || data.byteLength < REPORT.length) return;
    const word = data.getUint8(REPORT.rightWall) >> 4;
    if (word === PAST_WALL && this.frame.wallWord !== null && this.frame.wallWord < PAST_WALL) {
      this.frame.gaveWayAt = data.getUint8(REPORT.rightPull) / 255;
    }
    this.frame.wallWord = word;
  };

  // The frame.

  private readonly readPads = () => {
    const pads = [...navigator.getGamepads()].flatMap((pad) => pad?.connected ? [describePad(pad)] : []);
    const mine = pads.some(({ index }) => index === this.state.mine) ? this.state.mine : pads[0]?.index ?? null;
    this.set({ pads });
    this.play(mine);
    // One that was allowed before and has just been plugged in.
    if (pads.some(({ isPs5 }) => isPs5)) void this.connect(false);
  };

  /** This pad is the one to play with from now on. */
  private play(index: number | null): void {
    this.player.stop();
    this.wasDown.clear();
    this.padFires = false;
    this.mustLetGo = true;
    const pad = index === null ? null : navigator.getGamepads()[index];
    const actuator = pad && actuatorOf(pad);
    this.pad = actuator && new PadOutlet(actuator);
    this.set({ mine: index });
  }

  private rest(): void {
    this.pageFires = this.padFires = this.emptying = false;
    this.mustLetGo = true;
    this.weapon.cancelTrigger();
    this.player.stop();
  }

  private readonly step = () => {
    this.request = requestAnimationFrame(this.step);
    const { frame, state } = this;
    const resting = !document.hasFocus();
    if (resting !== state.resting) this.set({ resting });
    frame.pad = state.pads.length > 0 ? this.readPad() : null;
    if (!resting) this.playFrame(gameNow());
    this.onFrame(frame);
  };

  private readPad(): Gamepad | null {
    const pads = navigator.getGamepads();
    for (const { index } of this.state.pads) {
      const other = pads[index];
      if (!other || index === this.state.mine) continue;
      if (other.buttons.some(({ value }) => value > STICK_USED) || other.axes.slice(0, 4).some((value) => Math.abs(value) > STICK_USED)) {
        this.play(index);
        break;
      }
    }
    const pad = this.state.mine === null ? null : pads[this.state.mine];
    if (pad?.mapping === "standard") this.useButtons(pad);
    return pad;
  }

  private useButtons({ buttons }: Gamepad): void {
    const pull = buttons[BUTTON.r2]?.value ?? 0;
    if (pull <= TRIAL.fireOff) this.mustLetGo = false;
    this.padFires = !this.mustLetGo && (this.padFires ? pull > TRIAL.fireOff : pull >= TRIAL.fireOn);
    if (this.padFires) this.emptying = false;
    if (this.pressed(buttons, BUTTON.west)) this.reloadGun();
    const way = Number(this.pressed(buttons, BUTTON.r1)) - Number(this.pressed(buttons, BUTTON.l1));
    if (way) {
      const count = WEAPON_IDS.length;
      this.takeGun(WEAPON_IDS[(WEAPON_IDS.indexOf(this.state.gun) + way + count) % count]);
    }
  }

  private pressed(buttons: readonly GamepadButton[], index: number): boolean {
    const isDown = (buttons[index]?.value ?? 0) >= STICK_USED;
    const isNew = isDown && !this.wasDown.has(index);
    if (isDown) this.wasDown.add(index);
    else this.wasDown.delete(index);
    return isNew;
  }

  private playFrame(nowMs: number): void {
    const { weapon, player, state, frame } = this;
    const gun = getWeapon(state.gun);
    const isDown = this.padFires || this.pageFires || this.emptying;
    // A gun that fires shot by shot is clicked again as soon as it can.
    if ((isDown && !this.triggerDown) || (this.emptying && gun.fireMode !== "auto")) {
      if (isDown && !this.triggerDown) audio.ensureStarted();
      weapon.pressTrigger(nowMs);
    }
    if (!isDown && this.triggerDown) {
      weapon.releaseTrigger();
      player.letGo();
    }
    this.triggerDown = isDown;

    player.pad = this.pad;
    // With another controller in the hands nothing goes to this one.
    player.ps5 = this.usesPs5() ? this.ps5Outlet : null;
    player.hold(gun);
    audio.updateGunSounds(isDown);
    for (const shot of weapon.update(FRAME_S, nowMs, this.camera)) {
      if (shot.pelletIndex > 0) continue;
      player.shot(gun, nowMs, shot.lastRound);
      if (state.sound) audio.playGunShot(shot.weaponId, shot.weaponType, !shot.lastRound);
      if (shot.lastRound) this.emptying = false;
    }
    for (const { weaponId } of weapon.getDryFireEvents()) {
      player.dryFire(nowMs);
      if (state.sound) audio.playDryFire(weaponId);
    }
    const reloading = weapon.getReloadState(nowMs);
    const touches = this.reload.update(reloading.active ? reloading : null, weapon.getCompletedReloadSerial(), nowMs).cues;
    for (const { cue, gain, rate, leadMs } of touches) {
      player.cue(cue, gain, nowMs + leadMs);
      if (state.sound) audio.playReloadCue(state.gun, cue, gain, rate);
    }
    const { blocked, reason } = weapon.getFireState(nowMs);
    player.step(nowMs, !blocked);

    const { magAmmo, maxMagAmmo } = weapon.getLoadoutState().slotA;
    frame.rounds = magAmmo;
    frame.magazine = maxMagAmmo;
    frame.gunWord = GUN_WORDS[reason];
    this.countMessages(nowMs);
  }

  private usesPs5(): boolean {
    if (!this.ps5 || this.ps5.broken) return false;
    const pad = this.state.pads.find(({ index }) => index === this.state.mine);
    return !pad || isPs5Pad(pad.id);
  }

  /** The real one, with the push held by hand in place of the gun's. */
  private readonly ps5Outlet = {
    motors: true,
    step: (level: Parameters<Ps5Outlet["step"]>[0], right: TriggerFeel, nowMs: number, side: FireSide) => {
      if (!this.ps5) return true;
      this.ps5.motors = this.ps5Outlet.motors;
      return this.ps5.step(level, this.state.held ?? right, nowMs, side);
    },
    stop: () => this.ps5?.stop(),
  };

  private countMessages(nowMs: number): void {
    const sends = (this.pad?.sends ?? 0) + (this.ps5?.sends ?? 0);
    for (let i = this.sends; i < sends; i += 1) this.sentAt.push(nowMs);
    this.sends = sends;
    while (this.sentAt.length > 0 && this.sentAt[0] < nowMs - 1000) this.sentAt.shift();
    this.frame.messages = this.sentAt.length;
  }
}
