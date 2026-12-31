import * as THREE from "three";
import { MAP_COLORS } from "../map-palette";
import type { SceneLighting } from "../day-environment";
import { HALL_LAMP_COLOR } from "./hall-shader";

/**
 * The light of the halls for all that moves in them (characters, guns, drones):
 * the lamps as one soft light from above and a little from behind the shooter,
 * so the side of every target he sees is lit, also of those near him at the
 * edge; and what the room gives back.
 */
export const HALL_LIGHTING: Omit<SceneLighting, "exposure"> = {
  background: "#222629",
  fog: "#5e6467",
  fogNear: 45,
  fogFar: 520,
  skyLight: "#eceeee",
  groundLight: "#96989a",
  hemisphereIntensity: 0.5,
  sunIntensity: 2.7,
  // Warmer than the lamps look: black guns and gloves would turn blue between the pale walls.
  sunColor: "#fff7ec",
  environmentIntensity: 1.22,
};

export const HALL_KEY_DIRECTION = new THREE.Vector3(-0.2, 0.8, 0.56).normalize();

const vertexShader = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// A hall as it is seen from its middle: rows of lamps under a dark roof, pale walls below, a grey floor.
const fragmentShader = /* glsl */ `
  uniform vec3 uLamp;
  uniform vec3 uAccent;
  varying vec3 vDirection;
  void main() {
    vec3 dir = normalize(vDirection);
    vec3 color;
    vec2 way = dir.xz / max(max(abs(dir.x) / 22.0, abs(dir.z) / 30.0), 1e-4);
    float high = 1.6 + dir.y * length(way) / max(length(dir.xz), 1e-3);
    if (dir.y > 0.0 && high > 6.0) {
      vec2 at = dir.xz * 4.4 / dir.y;
      float line = abs(fract(at.x / 8.0) - 0.5) * 8.0;
      line = abs(4.0 - line);
      float width = 0.25 + 0.05 * length(at);
      color = vec3(0.052, 0.056, 0.059) + uLamp * 5.5 * (0.1 / width) * (1.0 - smoothstep(width * 0.6, width * 1.4, abs(line - 0.0)));
    } else if (dir.y < 0.0 && high < 0.0) {
      color = vec3(0.156, 0.16, 0.162);
    } else {
      float pale = 1.0 - smoothstep(2.4, 3.0, high);
      vec3 side = mix(vec3(0.106, 0.112, 0.116), vec3(0.51, 0.525, 0.525), pale);
      side += uAccent * 0.4 * (1.0 - smoothstep(0.05, 0.3, abs(high - 5.72)));
      vec3 end = dir.z < 0.0 ? vec3(0.63, 0.645, 0.645) : mix(vec3(0.135, 0.14, 0.144), vec3(0.42, 0.4, 0.37), step(3.4, high) * step(high, 5.3));
      color = mix(end, side, step(abs(way.y), 29.9));
    }
    gl_FragColor = vec4(color, 1.0);
  }
`;

/** Like the sky's (sky-environment.ts), and of the same size: so no shader changes with the map. */
export function createHallEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const geometry = new THREE.SphereGeometry(10, 48, 32);
  const material = new THREE.ShaderMaterial({
    uniforms: { uLamp: { value: new THREE.Color(HALL_LAMP_COLOR) }, uAccent: { value: new THREE.Color(MAP_COLORS.hallControl) } },
    vertexShader, fragmentShader, side: THREE.BackSide, depthWrite: false, toneMapped: false,
  });
  const scene = new THREE.Scene();
  scene.add(new THREE.Mesh(geometry, material));
  const generator = new THREE.PMREMGenerator(renderer);
  const target = generator.fromScene(scene, 0.02);
  generator.dispose();
  geometry.dispose();
  material.dispose();
  return target;
}
