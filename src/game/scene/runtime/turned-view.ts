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

/** From the neck, about which the head turns, to the eye: so far ahead (metres). */
const NECK_TO_EYE = 0.09;
/** Over the last part of the way back it goes over to the place of the aim's own camera. */
const HOME_FROM = 0.35;

const _aim = new THREE.Vector3();
const _look = new THREE.Vector3();
const _way = new THREE.Vector3();
const _spot = new THREE.Vector3();
const _aimTurn = new THREE.Quaternion();
const _lookTurn = new THREE.Quaternion();
const _euler = new THREE.Euler(0, 0, 0, "YXZ");

const turnTo = (out: THREE.Quaternion, yaw: number, pitch: number) => out.setFromEuler(_euler.set(pitch, yaw, 0));

export class TurnedView {
  readonly look = new LookAround();
  /** The camera behind the shoulder, for the way he looks. */
  private readonly behind = new ThirdCamera();
  private goesOn = false;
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
    const home = 1 - look.share;
    if (home > 0) this.behind.comeTo(aimCamera, home);
    // A peek has moved the body, not the line he looks along.
    view.x += Math.cos(yaw) * view.side;
    view.z -= Math.sin(yaw) * view.side;
    view.side = 0;
    view.yaw = yaw + look.yaw;
    view.pitch = pitch + look.pitch;
    this.behind.place(view, volumes, dt, _spot);
    if (look.share < HOME_FROM) _spot.lerp(aimPlace, 1 - look.share / HOME_FROM);
    at.lerpVectors(_spot, at, share);
  }

  /** In first person the eye goes round the neck with the head, as far as there is room. */
  private placeEye(eye: THREE.Vector3, camera: THREE.Camera, volumes: readonly BlockingVolume[]) {
    const { yaw, pitch, look, at } = this;
    _aim.set(0, 0, -NECK_TO_EYE).applyQuaternion(turnTo(_aimTurn, yaw, pitch));
    _look.set(0, 0, -NECK_TO_EYE).applyQuaternion(turnTo(_lookTurn, yaw + look.yaw, pitch + look.pitch));
    _way.subVectors(_look, _aim);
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
