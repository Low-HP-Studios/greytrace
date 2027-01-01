import * as THREE from "three";
import type { MoveWorld } from "../../../sim/movement/world";
import type { AudioManager } from "../../Audio";
import { isPhone } from "../../phone/phone-profile";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import { type ReloadFrame, thingOf } from "../../weapons/reload-choreography";
import type { LoadedGun } from "../WeaponModels";
import { recordEvent } from "./behaviour-probe";
import { mirrored, mirrorPoint, mirrorWay } from "./gun-side";
import type { CaseSurface } from "./shot-fx/casing-flight";
import { type Case, type CaseKind, clearCasings, stepCasings, throwCase, waitingTouches } from "./shot-fx/casings";
import { letSmokeOut } from "./shot-fx/gun-smoke";
import { sprayFromSurface } from "./shot-fx/impact-particles";
import { toViewModelPoint } from "./view-model";

/**
 * What a gun leaves behind besides its bullet: the empty case when its action throws it (with the
 * shot, when the bolt or the pump is back, or all at once out of the Anvil's cylinder), and thin
 * smoke with the sound of steam after a spray. What is heard here is always seen, and at the same
 * moment: a case sounds as it touches, the steam as the smoke begins.
 */

type Thrown = Case & { /** Metres a second: to the right, up and ahead. */ way: readonly [right: number, up: number, ahead: number] };

const PISTOL = { kind: "straight", radius: 0.0049, length: 0.021 } as const;
const RIFLE = { kind: "bottleneck", radius: 0.0055, length: 0.044 } as const;

/** Real sizes, by the round that shows in the gun during its reload. */
export const CASES: Readonly<Record<WeaponId, Thrown>> = {
  wren: { ...PISTOL, way: [0.9, 1.9, 1] },
  hornet: { ...PISTOL, length: 0.019, way: [0.95, 1.9, 1.1] },
  lancer: { ...PISTOL, way: [1, 1.9, 1.1] },
  viper: { ...PISTOL, way: [0.95, 1.9, 1.5] },
  // Out of the cylinder; how it falls is worked out from the gun.
  anvil: { kind: "straight", radius: 0.0062, length: 0.034, way: [0, 0, -0.85] },
  hush: { ...RIFLE, length: 0.036, way: [1.1, 1.9, 1.4] },
  breach: { kind: "shell", radius: 0.0104, length: 0.06, way: [0.9, 1.9, 1.6] },
  // Its port is behind the grip, beside the shoulder.
  arc: { ...RIFLE, radius: 0.005, length: 0.042, way: [1.2, 1.7, 3] },
  forge: { ...RIFLE, way: [1.2, 2, 1.5] },
  tally: { ...RIFLE, radius: 0.0057, length: 0.05, way: [1.2, 2.1, 1.5] },
  pike: { ...RIFLE, radius: 0.0059, length: 0.052, way: [0.95, 1.9, 0.9] },
  kestrel: { ...RIFLE, radius: 0.0078, length: 0.072, way: [0.95, 1.9, 0.9] },
  grinder: { ...RIFLE, way: [0.9, 2, 1.7] },
};
/** The belt of the Grinder falls apart into these. */
const LINK: Thrown = { kind: "link", radius: 0.0085, length: 0.013, way: [0.8, 1.4, 1.2] };
/** A phone draws a third of them. */
const LINK_EVERY = isPhone ? 3 : 1;

/** The action is this far back when the case leaves. */
const THROWN_AT = 0.88;
const CHAMBERS = [1, 2, 3, 4, 5, 6].map((n) => `part_case_${n}`);
const GONE_SCALE = 1e-4;

/** After so many shots without a rest a gun steams for a moment, and after so many for longer. */
export const STEAM_AFTER: Readonly<Record<WeaponId, readonly [short: number, long: number]>> = {
  wren: [8, 12], hornet: [8, 18], anvil: [4, Infinity], lancer: [6, 15], viper: [8, 20], hush: [6, 15], breach: [3, Infinity],
  arc: [6, 15], forge: [6, 15], tally: [6, Infinity], pike: [3, 5], kestrel: [2, Infinity], grinder: [15, 40],
};
/** How long smoke comes out. */
const SMOKES_MS = { short: 650, long: 1700 };
const PUFF_EVERY_MS = 42;
/** The steam comes this long after the last shot at the earliest. */
const STEAM_AFTER_SHOT_MS = 120;
/** A gun that rests longer than this many times its own pace has stopped firing ... */
const RUN_ENDS = 1.5;
/** ... but nobody taps faster than this. */
const TAPPED_MS = 300;

/** The longest rest between two shots of one spray. */
function restMs(id: WeaponId): number {
  const { burst, fireIntervalMs, fireMode } = getWeapon(id);
  const pace = burst ? fireIntervalMs + (burst.count - 1) * burst.intervalMs : fireIntervalMs;
  return fireMode === "semi" ? Math.max(TAPPED_MS, pace * RUN_ENDS) : pace * RUN_ENDS;
}

/** Counts the shots of a spray and says when it has ended long enough to steam. Runs on the game's clock. */
export class Spray {
  private id: WeaponId | null = null;
  private shots = 0;
  private lastMs = 0;

  shot(id: WeaponId, held: boolean, nowMs: number): void {
    if (this.id !== id || (!held && nowMs - this.lastMs > restMs(id))) this.shots = 0;
    this.id = id;
    this.shots += 1;
    this.lastMs = nowMs;
  }

  /** `over`: whatever follows, no more shots come (a reload). */
  ended(held: boolean, over: boolean, nowMs: number): "short" | "long" | null {
    const { id } = this;
    if (!id || nowMs - this.lastMs < STEAM_AFTER_SHOT_MS) return null;
    if (!over && (held || nowMs - this.lastMs <= restMs(id))) return null;
    const [short, long] = STEAM_AFTER[id];
    const { shots } = this;
    this.forget();
    return shots >= long ? "long" : shots >= short ? "short" : null;
  }

  forget(): void {
    this.id = null;
    this.shots = 0;
  }
}

export type LeavingsSituation = {
  /** The gun in the hands, and the group it hangs in, both as worked out (`gun-side.ts`); null: none, or it is not drawn. All else is real. */
  gun: LoadedGun | null;
  held: THREE.Object3D | null;
  muzzle: THREE.Object3D | null;
  camera: THREE.Camera;
  /** The middle of the player, and how fast he goes. */
  feet: THREE.Vector3;
  velocity: THREE.Vector3;
  world: MoveWorld;
  reload: ReloadFrame | null;
  /** 0 to 1: how far back bolt or pump of a gun that is worked by hand is. */
  open: number;
  triggerHeld: boolean;
  aimed: number;
};

const RIGHT = new THREE.Vector3(0, 0, 1);
const AHEAD = new THREE.Vector3(1, 0, 0);
const UP = new THREE.Vector3(0, 1, 0);
const _port = new THREE.Vector3();
const _along = new THREE.Vector3();
const _way = new THREE.Vector3();
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _turn = new THREE.Quaternion();
const spread = (amount: number) => 1 + (Math.random() * 2 - 1) * amount;

/** Worked by hand: the case stays in until then. */
const isWorked = (id: WeaponId) => id === "breach" || getWeapon(id).fireMode === "bolt";

export class GunLeavings {
  /** Guns with an empty case still in them. */
  private readonly spent = new Set<WeaponId>();
  private readonly wasThrown = CHAMBERS.map(() => false);
  private readonly spray = new Spray();
  private links = 0;
  private smokingId: WeaponId | null = null;
  private smokeUntilMs = 0;
  private nextPuffMs = 0;
  private audio: AudioManager | null = null;
  private nowMs = 0;

  /** One pull of the trigger, after the gun has its place in this frame. */
  shot(id: WeaponId, now: LeavingsSituation, nowMs: number): void {
    this.spray.shot(id, now.triggerHeld, nowMs);
    this.stopSmoke();
    if (id === "anvil") return;
    if (isWorked(id)) {
      this.spent.add(id);
      return;
    }
    this.throwOut(id, CASES[id], now, nowMs);
    if (id === "grinder" && (this.links = (this.links + 1) % LINK_EVERY) === 0) this.throwOut(id, LINK, now, nowMs);
  }

  /** Once per frame, after the shots. A still step only keeps the model's own cases away. */
  step(now: LeavingsSituation, live: boolean, audio: AudioManager, nowMs: number): void {
    this.audio = audio;
    this.nowMs = nowMs;
    const { gun } = now;
    if (gun?.id === "anvil") this.emptyCylinder(gun, now, live, nowMs);
    if (!live) return;
    if (gun && now.open >= THROWN_AT && this.spent.delete(gun.id)) this.throwOut(gun.id, CASES[gun.id], now, nowMs);
    stepCasings(nowMs, this.touch);
    const steam = this.spray.ended(now.triggerHeld, now.reload?.active === true && now.reload.kind !== "inspect", nowMs);
    if (steam && gun) {
      this.smokingId = gun.id;
      this.smokeUntilMs = nowMs + SMOKES_MS[steam];
      this.nextPuffMs = nowMs;
      audio.playSteam(gun.id, steam === "long");
      recordEvent("steam", { gun: gun.id, long: steam === "long" });
    }
    if (this.smokingId) this.smoke(now, nowMs);
  }

  /** Another gun comes up: no smoke, and no steam without it. A case still in its chamber stays there. */
  putAway(): void {
    this.spray.forget();
    this.stopSmoke();
  }

  clear(): void {
    this.putAway();
    this.spent.clear();
    this.wasThrown.fill(false);
    clearCasings();
  }

  probe() {
    return { spent: [...this.spent], smoking: this.smokingId, inTheAir: waitingTouches() };
  }

  private readonly touch = (id: WeaponId, kind: CaseKind, surface: CaseSurface, place: THREE.Vector3) => {
    if (surface === "water") sprayFromSurface("water", place, UP, 0.12, this.nowMs);
    this.audio?.playCasing(id, kind === "link", surface);
    recordEvent("casing", { gun: id, kind, surface, point: place.toArray() });
  };

  private stopSmoke(): void {
    if (this.smokingId) this.audio?.stopSteam();
    this.smokingId = null;
  }

  /** Where the gun is drawn, and how it lies. */
  private throwOut(id: WeaponId, item: Thrown, now: LeavingsSituation, nowMs: number): void {
    const { gun, held, world } = now;
    if (!gun?.eject || !held) return;
    held.updateWorldMatrix(true, false);
    toViewModelPoint(mirrorPoint(_port.copy(gun.eject).applyMatrix4(held.matrixWorld)), now.camera);
    held.getWorldQuaternion(_turn);
    mirrorWay(_along.copy(AHEAD).applyQuaternion(_turn));
    mirrorWay(_right.copy(RIGHT).applyQuaternion(_turn));
    // Half by the gun, half by the world: a gun that lies on its side still throws them up.
    mirrorWay(_up.copy(UP).applyQuaternion(_turn)).add(UP).normalize();
    const [right, up, ahead] = item.way;
    // With the sight up it goes lower and further to the side, out of what he looks at.
    const { aimed } = now;
    _way.copy(now.velocity)
      .addScaledVector(_right, right * spread(0.18) * (1 + 0.8 * aimed))
      .addScaledVector(_up, up * spread(0.15) * (1 - 0.4 * aimed))
      .addScaledVector(_along, ahead * spread(0.3));
    throwCase(id, item, world, now.feet, _port, _along, _way, nowMs);
    recordEvent("case", { gun: id, kind: item.kind });
  }

  /** The Anvil's plan throws the cases of the model; from there on ours fly, so those are not drawn. */
  private emptyCylinder(gun: LoadedGun, now: LeavingsSituation, live: boolean, nowMs: number): void {
    const { reload, world } = now;
    for (let i = 0; i < CHAMBERS.length; i += 1) {
      const thrown = reload?.active === true && thingOf(reload, CHAMBERS[i])?.mode === "thrown";
      if (!thrown) {
        this.wasThrown[i] = false;
        continue;
      }
      const thing = gun.parts.things.find(isCase, CHAMBERS[i]);
      if (!thing) continue;
      const { node } = thing;
      if (live && !this.wasThrown[i]) {
        this.wasThrown[i] = true;
        node.updateWorldMatrix(true, false);
        toViewModelPoint(mirrorPoint(node.getWorldPosition(_port)), now.camera);
        node.getWorldQuaternion(_turn);
        mirrorWay(_along.copy(RIGHT).applyQuaternion(_turn));
        _way.copy(now.velocity).addScaledVector(_along, CASES.anvil.way[2] * spread(0.25));
        _way.x += (Math.random() - 0.5) * 0.7;
        _way.z += (Math.random() - 0.5) * 0.7;
            throwCase("anvil", CASES.anvil, world, now.feet, _port, _along, _way, nowMs);
        recordEvent("case", { gun: "anvil", kind: "straight" });
      }
      if (this.wasThrown[i]) node.scale.setScalar(GONE_SCALE);
    }
  }

  private smoke(now: LeavingsSituation, nowMs: number): void {
    const { gun, held, muzzle } = now;
    if (nowMs >= this.smokeUntilMs || !gun || gun.id !== this.smokingId || !held || !muzzle) {
      if (nowMs < this.smokeUntilMs) this.stopSmoke();
      this.smokingId = null;
      return;
    }
    if (nowMs < this.nextPuffMs) return;
    this.nextPuffMs = Math.max(this.nextPuffMs + PUFF_EVERY_MS, nowMs);
    const left = Math.min(1, (this.smokeUntilMs - nowMs) / 500);
    _right.setFromMatrixColumn(now.camera.matrixWorld, 0);
    // It goes along with him a little; with the sight up it sets off to the side.
    _way.copy(now.velocity).multiplyScalar(0.55).addScaledVector(_right, mirrored(0.9 * now.aimed));
    mirrorPoint(muzzle.getWorldPosition(_port));
    toViewModelPoint(_port, now.camera);
    letSmokeOut(_port, _way, 0.35 + 0.65 * left, nowMs);
    if (gun.eject) {
      held.updateWorldMatrix(true, false);
      toViewModelPoint(mirrorPoint(_port.copy(gun.eject).applyMatrix4(held.matrixWorld)), now.camera);
      letSmokeOut(_port, _way, (0.35 + 0.65 * left) * 0.4 * (1 - now.aimed), nowMs);
    }
  }
}

function isCase(this: string, { node }: { node: THREE.Object3D }) {
  return node.name === this;
}
