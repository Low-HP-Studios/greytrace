/**
 * Where the menu's picture is looked at from: how far the model is turned, how far the camera is
 * tilted, the zoom and the point in the middle. `to` is where it is going, `at` where it is now.
 * Plain numbers, so its rules run without a browser (tests/menu-inspector.test.mjs).
 */
import * as THREE from "three";

export type ViewPose = {
  /** Radians the model is turned about the vertical. */
  yaw: number;
  /** Radians the camera looks down from above. */
  tilt: number;
  zoom: number;
  /** In the model's own frame (metres); the middle of the box when left out. */
  focus?: readonly [number, number, number];
};

export type ViewLimits = {
  /** In the model's own frame (metres): the zoom never leaves it. */
  box: THREE.Box3;
  tilt: readonly [number, number];
  maxZoom: number;
};

type Place = { yaw: number; tilt: number; zoom: number; focus: THREE.Vector3 };

/** 1/s: how fast the picture follows the mouse while it turns the model, the wheel, and a change of view. */
const FOLLOW_DRAG = 29;
const FOLLOW_ZOOM = 18;
const GLIDE = 7;
/** 1/s: how fast a flick runs out. */
const SPIN_STOPS = 5;
/** Zoomed in at least this share of a view and this near to its point (metres), one sees what it shows. */
const SEES = { zoom: 0.5, metres: 0.2 };
/** Less than this away from its place it stands. */
const STILL = 5e-4;

const UP = new THREE.Vector3(0, 1, 0);
const _right = new THREE.Vector3();
const _up = new THREE.Vector3();
const _centre = new THREE.Vector3();
const _half = new THREE.Vector3();
const _low = new THREE.Vector3();

const createPlace = (): Place => ({ yaw: 0, tilt: 0, zoom: 1, focus: new THREE.Vector3() });

export class ViewPoint {
  readonly to = createPlace();
  readonly at = createPlace();
  /** Radians a second it goes on turning after a flick. */
  spin = 0;
  dragging = false;
  /** Goes to its place at once and never by itself. */
  still = false;
  private rate = GLIDE;
  private limits: ViewLimits = { box: new THREE.Box3(new THREE.Vector3(), new THREE.Vector3()), tilt: [0, 0], maxZoom: 1 };

  setLimits(limits: ViewLimits) {
    this.limits = limits;
  }

  /** Where it is going, as a view to come back to. */
  save(): ViewPose {
    const { yaw, tilt, zoom, focus } = this.to;
    return { yaw, tilt, zoom, focus: focus.toArray() };
  }

  /** Whether what a view shows is in the picture as near, from whatever side. */
  sees({ zoom, focus }: ViewPose): boolean {
    const { to } = this;
    const at = focus ? _centre.fromArray(focus) : this.limits.box.getCenter(_centre);
    return to.zoom >= zoom * SEES.zoom && to.focus.distanceTo(at) < SEES.metres;
  }

  /** To a view, the shorter way round. `from`: radians beside it to swing in from, null for where it is now. */
  look(pose: ViewPose, from: number | null = null) {
    const { to, at } = this;
    const turn = Math.PI * 2;
    to.yaw = pose.yaw - turn * Math.round((pose.yaw - at.yaw) / turn);
    to.tilt = pose.tilt;
    to.zoom = pose.zoom;
    if (pose.focus) to.focus.fromArray(pose.focus);
    else this.limits.box.getCenter(to.focus);
    this.rate = GLIDE;
    this.spin = 0;
    if (from !== null || this.still) this.arrive(this.still ? 0 : from!);
  }

  private arrive(beside: number) {
    const { to, at } = this;
    at.yaw = to.yaw + beside;
    at.tilt = to.tilt;
    at.zoom = to.zoom;
    at.focus.copy(to.focus);
  }

  turnBy(yaw: number, tilt: number) {
    const { to, limits } = this;
    to.yaw += yaw;
    to.tilt = THREE.MathUtils.clamp(to.tilt + tilt, limits.tilt[0], limits.tilt[1]);
  }

  /** `x`, `y`: pixels right and down from the middle. What is there stays there. `scale`: pixels a metre at zoom 1. */
  zoomBy(factor: number, x: number, y: number, scale: number) {
    const { to, limits: { box, maxZoom } } = this;
    const zoom = THREE.MathUtils.clamp(to.zoom * factor, 1, maxZoom);
    const move = (1 / to.zoom - 1 / zoom) / scale;
    to.zoom = zoom;
    // The camera looks along +X; its right and up, seen from the turned model.
    _right.set(0, 0, 1).applyAxisAngle(UP, -to.yaw);
    _up.set(Math.sin(to.tilt), Math.cos(to.tilt), 0).applyAxisAngle(UP, -to.yaw);
    to.focus.addScaledVector(_right, x * move).addScaledVector(_up, -y * move);
    // Back at zoom 1 the whole model stands in the middle again.
    box.getCenter(_centre);
    box.getSize(_half).multiplyScalar(0.5 * (1 - 1 / zoom));
    to.focus.clamp(_low.subVectors(_centre, _half), _half.add(_centre));
    this.rate = FOLLOW_ZOOM;
  }

  /** Returns whether it is still on its way. */
  step(dt: number): boolean {
    const { at, to } = this;
    if (!this.dragging) {
      if (this.still) this.spin = 0;
      to.yaw += this.spin * dt;
      this.spin *= Math.exp(-SPIN_STOPS * dt);
    }
    const share = this.still ? 1 : 1 - Math.exp(-(this.dragging ? FOLLOW_DRAG : this.rate) * dt);
    at.yaw += (to.yaw - at.yaw) * share;
    at.tilt += (to.tilt - at.tilt) * share;
    at.zoom += (to.zoom - at.zoom) * share;
    at.focus.lerp(to.focus, share);
    return this.dragging || Math.abs(this.spin) > 0.01 ||
      Math.abs(to.yaw - at.yaw) > STILL || Math.abs(to.tilt - at.tilt) > STILL ||
      Math.abs(to.zoom - at.zoom) > STILL || at.focus.distanceToSquared(to.focus) > STILL * STILL;
  }
}
