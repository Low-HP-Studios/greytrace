import * as THREE from "three";
import { IRON_SIGHTS, type MarkOutline } from "../../weapons/iron-sights";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import { sightLook } from "./sight-look";
import { VIEW_MODEL_DEPTH_VERTEX, viewModelDepth, viewModelScale } from "./view-model";

/**
 * The bright mark of an iron sight: a flat plate on the front post and a dark
 * line round all of it, unlit, so it is the same in sun and shade, in every
 * finish and at every resolution. The line keeps its width on the screen (one
 * pixel of a picture 1080 high, and never less than one drawn pixel). Its top
 * edge lies on `sight_mark`, where the bullet goes; the plate hangs below it,
 * also with another size from the settings.
 * Away from the eye (hip, third person) the line shrinks with the plate.
 */
/** The plate lies this far in front of its line, metres. */
const LINE_BEHIND_M = 0.00025;

const pictureHeight = { value: 1080 };

const VERTEX = /* glsl */ `
attribute vec3 gtOut;
uniform float gtViewModelScale;
uniform float gtViewModelDepth;
uniform float uHeight;
uniform float uAimed;
uniform float uSize;
flat varying float vCore;
void main() {
  vec4 seen = modelViewMatrix * vec4(position.xy * uSize, position.z, 1.0);
  gl_Position = projectionMatrix * seen;
  gl_Position.xy *= gtViewModelScale;
  ${VIEW_MODEL_DEPTH_VERTEX}
  vCore = gtOut.z;
  // One metre on the plate, in half screen heights, against what it is while aiming.
  float size = projectionMatrix[1][1] * gtViewModelScale / gl_Position.w;
  float line = 2.0 * max(1.0, uHeight / 1080.0) / uHeight * min(1.0, size / uAimed);
  // The plate hangs one line below the hit line, its dark edge grows round it.
  vec2 off = gtOut.xy * (1.0 - gtOut.z) - vec2(0.0, 1.0);
  vec2 push = mat2(normalize(modelViewMatrix[0].xy + 1e-9), normalize(modelViewMatrix[1].xy + 1e-9)) * off * line;
  gl_Position.xy += push * vec2(projectionMatrix[0][0] / projectionMatrix[1][1], 1.0) * gl_Position.w;
}`;

const FRAGMENT = /* glsl */ `
uniform vec3 uColor;
flat varying float vCore;
void main() {
  gl_FragColor = vec4(vCore > 0.5 ? uColor : vec3(0.012, 0.013, 0.015), 1.0);
  #include <colorspace_fragment>
}`;

/** Which way each corner goes when the outline grows by 1, seen as in `outline`. */
export function cornerDirections(outline: MarkOutline): [number, number][] {
  const count = outline.length;
  let area = 0;
  outline.forEach(([x, y], i) => {
    const [nextX, nextY] = outline[(i + 1) % count];
    area += x * nextY - nextX * y;
  });
  const side = Math.sign(area);
  const normal = (from: readonly [number, number], to: readonly [number, number]) => {
    const length = Math.hypot(to[0] - from[0], to[1] - from[1]);
    return [(side * (to[1] - from[1])) / length, (-side * (to[0] - from[0])) / length] as const;
  };
  return outline.map((point, i) => {
    const before = normal(outline[(i + count - 1) % count], point);
    const after = normal(point, outline[(i + 1) % count]);
    const sum = [before[0] + after[0], before[1] + after[1]];
    const grow = 2 / Math.max(0.2, sum[0] ** 2 + sum[1] ** 2);
    return [sum[0] * grow, sum[1] * grow];
  });
}

/** Metres across one pixel of a picture 1080 high, at `distance` from the eye. */
export const metresPerPixel = (gunFov: number, distance: number) =>
  (Math.tan((gunFov * Math.PI) / 360) * distance) / 540;

function markGeometry(marks: readonly MarkOutline[], pixel: number) {
  const position: number[] = [];
  const out: number[] = [];
  const index: number[] = [];
  for (const core of [0, 1]) {
    for (const outline of marks) {
      const first = position.length / 3;
      const directions = cornerDirections(outline);
      outline.forEach(([x, y], i) => {
        // The eye looks along +Z: what is right on the screen is -X on the gun.
        position.push(-x * pixel, y * pixel, core ? -LINE_BEHIND_M : 0);
        out.push(-directions[i][0], directions[i][1], core);
      });
      const triangles = THREE.ShapeUtils.triangulateShape(outline.map(([x, y]) => new THREE.Vector2(x, y)), []);
      for (const corners of triangles) index.push(...corners.map((corner) => first + corner));
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("gtOut", new THREE.Float32BufferAttribute(out, 3));
  geometry.setIndex(index);
  return geometry;
}

/**
 * Puts the mark on a gun that aims with its irons. `root` is the rig's, in its
 * own frame; the mark rides on the part that carries the sight, so on the slide
 * of the Wren and the Hornet. Null if the model has no `sight_mark`.
 */
export function addSightMark(root: THREE.Object3D, id: WeaponId): THREE.Mesh | null {
  const post = root.getObjectByName("sight_mark");
  const rear = root.getObjectByName("sight_eye_iron");
  if (!post || !rear) return null;
  const { marks, eyeRelief, view } = IRON_SIGHTS[id];
  const distance = post.position.z - rear.position.z + eyeRelief;
  const gunFov = (view ?? getWeapon(id)).adsGunFov;
  const mark = new THREE.Mesh(
    markGeometry(marks, metresPerPixel(gunFov, distance)),
    new THREE.ShaderMaterial({
      name: "sight-mark",
      uniforms: {
        gtViewModelScale: viewModelScale,
        gtViewModelDepth: viewModelDepth,
        uHeight: pictureHeight,
        uAimed: { value: 1 / (Math.tan((gunFov * Math.PI) / 360) * distance) },
        uColor: sightLook.color,
        uSize: sightLook.markSize,
      },
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      side: THREE.DoubleSide,
      toneMapped: false,
    }),
  );
  mark.name = "sight-mark";
  mark.frustumCulled = false;
  mark.onBeforeRender = (renderer) => {
    pictureHeight.value = renderer.domElement.height;
  };
  root.updateMatrixWorld(true);
  root.add(mark);
  mark.position.copy(post.position);
  const slide = id === "wren" || id === "hornet" ? root.getObjectByName("part_bolt") : null;
  slide?.attach(mark);
  return mark;
}
