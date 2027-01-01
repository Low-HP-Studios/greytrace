/**
 * The player's figure in a picture of a place (menu/play/play-places.ts): the light of that place, what he throws
 * on its floor, and the camera the picture was taken with, cut to the part of it that the canvas covers. In the
 * directions of the map, with his feet at 0. The number of lights stays that of the other pages, so no shader changes.
 */
import * as THREE from "three";
import { isPhone } from "../../phone/phone-profile";
import { DAY_ENVIRONMENT, type SceneLighting } from "../../scene/day-environment";
import { createHallEnvironment, HALL_KEY_DIRECTION, HALL_LIGHTING } from "../../scene/hall/hall-environment";
import { SUN_DIRECTION } from "../../scene/runtime/sun-shadow";
import { PICTURE_SHAPE, type PlayPlace } from "../play/play-places";
import { createGround, type PictureLights } from "./menu-scene";

/** The whole picture as it lies on the page, and the part of it the canvas covers: CSS pixels from the picture's corner. */
export type Cut = { pictureWidth: number; left: number; top: number; width: number; height: number };

const LIGHTS: Record<PlayPlace["light"], { light: Omit<SceneLighting, "exposure">; from: THREE.Vector3; shadow: number; contact: number }> = {
  hall: { light: HALL_LIGHTING, from: HALL_KEY_DIRECTION, shadow: 0.34, contact: 0.5 },
  day: { light: DAY_ENVIRONMENT.lighting, from: SUN_DIRECTION, shadow: 0.5, contact: 0.28 },
};

/** The dark spot under somebody who stands: what the shadow of thin legs leaves out, as in play (BlobShadows.tsx). */
function createContact() {
  const material = new THREE.ShaderMaterial({
    uniforms: { uDark: { value: 0 } },
    vertexShader: "varying vec2 vAt; void main() { vAt = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }",
    fragmentShader: "uniform float uDark; varying vec2 vAt; void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, uDark * (1.0 - smoothstep(0.1, 1.0, length(vAt)))); }",
    transparent: true,
    depthWrite: false,
  });
  const spot = new THREE.Mesh(new THREE.PlaneGeometry(0.95, 0.95).rotateX(-Math.PI / 2), material);
  spot.position.y = 0.004;
  return { spot, material };
}

export class PlaceView {
  private readonly ground = createGround(5, 0);
  private readonly contact = createContact();
  private readonly group = new THREE.Group();
  private hall: THREE.WebGLRenderTarget | null = null;
  private place: PlayPlace | null = null;
  private cut: Cut | null = null;

  constructor(private readonly renderer: THREE.WebGLRenderer, private readonly scene: THREE.Scene, private readonly lights: PictureLights) {
    this.group.add(this.ground, this.contact.spot);
  }

  get active() {
    return this.place !== null;
  }

  /** Radians the body is turned: made, it looks to +Z. */
  get turn() {
    return (this.place?.man.yaw ?? 0) + Math.PI;
  }

  /** null: the light of the other pages again. */
  set(place: PlayPlace | null) {
    if (this.place === place) return;
    this.place = place;
    if (!place) {
      this.scene.remove(this.group);
      this.lights.reset();
      // 6 MB, and a phone has no room for them beside his clothes. It is made again when he comes back to Play.
      if (isPhone) this.letGoOfHall();
      return;
    }
    const { light, from, shadow, contact } = LIGHTS[place.light];
    if (place.light === "hall") this.hall ??= createHallEnvironment(this.renderer);
    this.lights.set(light, from, place.light === "hall" ? this.hall!.texture : null);
    this.ground.material.opacity = shadow;
    this.contact.material.uniforms.uDark.value = contact;
    this.scene.add(this.group);
  }

  setCut(cut: Cut) {
    this.cut = cut;
  }

  aim(camera: THREE.PerspectiveCamera) {
    const { place, cut } = this;
    if (!place || !cut) return;
    const { at, yaw, pitch, fov } = place.hero;
    const { feet } = place.man;
    camera.position.set(at[0] - feet[0], at[1] - feet[1], at[2] - feet[2]);
    camera.rotation.set(pitch, yaw, 0, "YXZ");
    camera.fov = fov;
    camera.aspect = PICTURE_SHAPE;
    camera.near = 1;
    camera.far = 8;
    // Updates the projection, too.
    camera.setViewOffset(cut.pictureWidth, cut.pictureWidth / PICTURE_SHAPE, cut.left, cut.top, cut.width, cut.height);
  }

  private letGoOfHall() {
    this.hall?.dispose();
    this.hall = null;
  }

  dispose() {
    this.set(null);
    this.letGoOfHall();
    this.ground.geometry.dispose();
    this.ground.material.dispose();
    this.contact.spot.geometry.dispose();
    this.contact.material.dispose();
  }
}

/**
 * How a picture lies in a box that it covers, as `background-size: cover` does it, and the strip of it from `from`
 * (a share of its width) to the right edge of the box. `x`, `y`: the shares of `background-position`.
 */
export function cutPicture(box: { width: number; height: number }, x: number, y: number, from: number): Cut & { inBox: number } {
  const pictureWidth = Math.max(box.width, box.height * PICTURE_SHAPE);
  const pictureHeight = pictureWidth / PICTURE_SHAPE;
  const left = (pictureWidth - box.width) * x;
  const top = (pictureHeight - box.height) * y;
  const inBox = Math.max(0, Math.floor(pictureWidth * from - left));
  return { pictureWidth, left: left + inBox, top, width: Math.max(1, box.width - inBox), height: box.height, inBox };
}
