import * as THREE from "three";
import { BOT_ARENA_VOLUMES } from "../playground/layout";

/**
 * Who stands on the polished floor of a hall shows in it, or he seems to hang over
 * it. No second picture of the room: a soft dark strip from his feet toward the eye,
 * exactly as long as his mirror image is, that takes away as much of the shine as
 * the floor has there (hall-shader.ts). One strip a character, from the same places
 * as the blob shadows (BlobShadows.tsx). A cover between him and the floor one looks
 * at hides him there too: the shine must never tell where somebody hides.
 */

const f = (value: number) => value.toFixed(3);
const COUNT = BOT_ARENA_VOLUMES.length;

const vertexShader = /* glsl */ `
  attribute float aShown;
  varying vec2 vAt;      // metres from his middle; his height in the mirror
  varying float vShine;
  varying vec4 vWay;     // the place on the floor, and his feet
  const float TALL = 1.95;
  void main() {
    vec3 feet = instanceMatrix[3].xyz;
    vec2 way = cameraPosition.xz - feet.xz;
    float far = length(way);
    float eye = max(cameraPosition.y - feet.y, 0.2);
    way /= max(far, 1e-3);
    // Where his image ends on the floor, and how much narrower it is there.
    float along = position.y * TALL / (eye + TALL);
    float x = position.x * 1.1;
    vec3 at = vec3(feet.x + way.x * along * far, feet.y, feet.z + way.y * along * far);
    at.xz += vec2(-way.y, way.x) * x * (1.0 - along);
    vAt = vec2(x, eye * along / (1.0 - along));
    vWay = vec4(at.xz, feet.xz + vec2(-way.y, way.x) * x);
    vec3 ray = normalize(cameraPosition - at);
    float shine = min(0.04 + 0.96 * pow(1.0 - clamp(ray.y, 0.0, 1.0), 5.0), 0.5) * 0.85;
    vShine = shine * 0.45 / (0.13 + shine * 0.45) * aShown;
    // Not on the mats behind the line, not on a cover, not under his own eyes.
    if (feet.z > -0.3 || feet.y > 0.12 || far < 0.7) at = vec3(0.0, -50.0, 0.0);
    gl_Position = projectionMatrix * viewMatrix * vec4(at, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  varying vec2 vAt;
  varying float vShine;
  varying vec4 vWay;
  const vec4 COVERS[${COUNT}] = vec4[${COUNT}](${BOT_ARENA_VOLUMES.map(({ center, size }) => `vec4(${f(center[0])}, ${f(center[2])}, ${f(size[0] / 2)}, ${f(size[2] / 2)})`).join(", ")});
  const float TOPS[${COUNT}] = float[${COUNT}](${BOT_ARENA_VOLUMES.map(({ center, size }) => f(center[1] + size[1] / 2)).join(", ")});
  bool isHidden() {
    if (vWay.x < 33.0) return false;
    vec2 way = vWay.zw - vWay.xy;
    way += step(abs(way), vec2(1e-4)) * 1e-4;
    for (int i = 0; i < ${COUNT}; i++) {
      vec2 a = (COVERS[i].xy - COVERS[i].zw - vWay.xy) / way;
      vec2 b = (COVERS[i].xy + COVERS[i].zw - vWay.xy) / way;
      float from = max(max(min(a.x, b.x), min(a.y, b.y)), 0.0);
      float to = min(min(max(a.x, b.x), max(a.y, b.y)), 1.0);
      if (from < to && vAt.y * from < TOPS[i]) return true;
    }
    return false;
  }
  void main() {
    if (isHidden()) discard;
    float half_ = mix(0.13, 0.23, smoothstep(0.3, 1.0, vAt.y)) * (1.0 - 0.45 * smoothstep(1.4, 1.65, vAt.y));
    float soft = 0.05 + 0.07 * vAt.y;
    float body = 1.0 - smoothstep(half_ - soft, half_ + soft, abs(vAt.x));
    body *= 1.0 - smoothstep(1.62, 1.95, vAt.y);
    gl_FragColor = vec4(0.13, 0.1, 0.105, body * vShine * 0.85);
  }
`;

/** `matrices`: the places of the blob shadows; `shown`: how much of each one there is. */
export function createFloorFigures(matrices: THREE.InstancedBufferAttribute, shown: THREE.InstancedBufferAttribute): THREE.InstancedMesh {
  const plane = new THREE.PlaneGeometry(1, 1, 1, 6);
  plane.translate(0, 0.5, 0);
  plane.setAttribute("aShown", shown);
  const material = new THREE.ShaderMaterial({
    name: "floor-figures", vertexShader, fragmentShader, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
  });
  const mesh = new THREE.InstancedMesh(plane, material, 0);
  mesh.instanceMatrix = matrices;
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}
