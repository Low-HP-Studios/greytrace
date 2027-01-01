import * as THREE from "three";
import { sharedAudioManager } from "../../Audio";
import { shotVisuals } from "../runtime/shot-visuals";

/**
 * Somebody falls into the water of a movement map. He stands at his checkpoint again before he gets
 * there, so the splash comes where and when he would have gone in: one sees and hears it from there.
 */

/** As his jump has it (sim/movement/tuning.ts). */
const GRAVITY = 25;
const _at = new THREE.Vector3();

class Splashes {
  private x = 0;
  private z = 0;
  private y = 0;
  /** Seconds of the range's clock; Infinity: nothing comes. */
  private atS = Infinity;
  private nowS = 0;

  /** He was last seen at `from` with this speed (m/s) downward. */
  fell(from: { x: number; y: number; z: number; vx: number; vz: number }, down: number, waterY: number) {
    const high = Math.max(0, from.y - waterY);
    const lasts = (Math.sqrt(down * down + 2 * GRAVITY * high) - down) / GRAVITY;
    this.x = from.x + from.vx * lasts;
    this.z = from.z + from.vz * lasts;
    this.y = waterY;
    this.atS = this.nowS + lasts;
  }

  /** Once per frame. `rings`: where the water's shader draws the last one, and when it was. */
  step(nowS: number, rings: THREE.Vector4) {
    this.nowS = nowS;
    if (nowS < this.atS) return;
    this.atS = Infinity;
    rings.set(this.x, this.y, this.z, nowS);
    shotVisuals.fallIn(_at.set(this.x, this.y + 0.04, this.z), nowS * 1000);
    sharedAudioManager.playLanding("water");
  }

  clear() {
    this.atS = Infinity;
  }
}

export const splashes = new Splashes();
