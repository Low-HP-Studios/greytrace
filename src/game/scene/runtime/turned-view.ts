import * as THREE from "three";
import { LookAround } from "../../../sim/input/look-around";
import type { BlockingVolume } from "../../map-layout";
import { cameraRoomFor, freeShare, ThirdCamera, type ThirdView } from "./third-camera";

/**
 * The picture while the player looks round (sim/input/look-around.ts). Body,
 * gun, shots, steps and sound all go by the camera of the aim, which stands in
 * every frame where it always stood. Only at the end of the player's frame,
 * when nobody asks for it any more, the camera is turned to where he looks. So
 * the aim cannot hear of it, and with nobody looking round nothing runs here.
 */

/**
 * Where his own eye goes, in metres. A head turned by 90 degrees sees its own shoulder from close by: it comes up
 * over it and a little out, away from the neck (`up` and `aside`, all of it from `upAt` degrees on). Looking further
 * down than the aim it goes ahead of the chest.
 */
export const OWN_EYE = { up: 0.09, aside: 0.07, upAt: 70, ahead: 0.2, aheadFrom: 10, aheadAt: 45 };
/** Over the last part of the way back it goes over to the place of the aim's own camera. */
const HOME_FROM = 0.2;

const _way = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _aimTurn = new THREE.Quaternion();
const _lookTurn = new THREE.Quaternion();
const DEG = Math.PI / 180;
const _euler = new THREE.Euler(0, 0, 0, "YXZ");

const turnTo = (out: THREE.Quaternion, yaw: number, pitch: number) => out.setFromEuler(_euler.set(pitch, yaw, 0));

export class TurnedView {
  readonly look = new LookAround();
  /** The camera behind the shoulder, for the way he looks. */
  private readonly behind = new ThirdCamera();
  private goesOn = false;
  private lastShare = 1;
  private readonly at = new THREE.Vector3();
  private yaw = 0;
  private pitch = 0;

  /**
   * After the camera of the aim was placed: where the turned one stands. `view` is what that one was placed with, and
   * is changed here; null in the eye. `share`: 0 behind the shoulder to 1 in the eye, as the aim's camera has it.
   */
  place(
    yaw: number, pitch: number, view: ThirdView | null, aimCamera: ThirdCamera, aimPlace: THREE.Vector3, eye: THREE.Vector3,
    share: number, camera: THREE.Camera, volumes: readonly BlockingVolume[], dt: number,
  ) {
    const { look, at } = this;
    if (!look.active) {
      this.goesOn = false;
      return;
    }
    this.yaw = yaw;
    this.pitch = pitch;
    this.placeEye(eye, camera, volumes);
    if (!view) {
      this.goesOn = false;
      return;
    }
    if (!this.goesOn) this.behind.goOnFrom(aimCamera);
    this.goesOn = true;
    // On the way back it is off the aim's camera by as much less as the view is.
    if (look.share < this.lastShare) this.behind.comeTo(aimCamera, 1 - look.share / this.lastShare);
    this.lastShare = look.share;
    // A peek has moved the body, not the line he looks along.
    view.x += Math.cos(yaw) * view.side;
    view.z -= Math.sin(yaw) * view.side;
    view.side = 0;
    view.yaw = yaw + look.yaw;
    view.pitch = pitch + look.pitch;
    this.behind.place(view, volumes, dt, _spot);
    if (look.share < HOME_FROM) {
      _spot.lerp(aimPlace, 1 - look.share / HOME_FROM);
      this.behind.bringIn(view, _spot);
    }
    at.lerpVectors(_spot, at, share);
  }

  /** As far as there is room. */
  private placeEye(eye: THREE.Vector3, camera: THREE.Camera, volumes: readonly BlockingVolume[]) {
    const { yaw, pitch, look, at } = this;
    const { up, aside, upAt, ahead, aheadFrom, aheadAt } = OWN_EYE;
    const down = (angle: number) => THREE.MathUtils.smoothstep(-angle, aheadFrom * DEG, aheadAt * DEG);
    const turned = THREE.MathUtils.smoothstep(Math.abs(look.yaw), 0, upAt * DEG);
    const out = ahead * Math.max(0, down(pitch + look.pitch) - down(pitch)) + aside * turned;
    const seen = yaw + look.yaw;
    _way.set(-Math.sin(seen) * out, up * turned, -Math.cos(seen) * out);
    at.copy(eye).addScaledVector(_way, freeShare(eye, _way, volumes, cameraRoomFor(camera)));
  }

  /** Last in the player's frame: the camera of the aim becomes the one he looks through. */
  turn(camera: THREE.Camera) {
    const { look, yaw, pitch } = this;
    if (!look.active) return;
    camera.position.copy(this.at);
    // On top of the turn it has: the tilt of the head stays that of the body.
    turnTo(_aimTurn, yaw, pitch).invert();
    camera.quaternion.multiply(_aimTurn).multiply(turnTo(_lookTurn, yaw + look.yaw, pitch + look.pitch));
    camera.updateMatrixWorld();
  }

  reset() {
    this.look.reset();
    this.goesOn = false;
  }
}
