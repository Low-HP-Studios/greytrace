import * as THREE from "three";
import { SKY_GRADIENT_GLSL, SKY_UNIFORMS } from "./beach/beach-shaders";

/**
 * Image-based light from our own sky: a small blurred cube map of the sky
 * gradient above and sunlit sand below, used as `scene.environment`. It fills
 * shadows with sky light and gives metal parts something to reflect. There are
 * no reflections of the map or characters in it, on purpose: it is made once
 * per renderer and costs one texture lookup.
 */

const vertexShader = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = position;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  ${SKY_GRADIENT_GLSL}
  uniform vec3 uGround;
  varying vec3 vDirection;
  void main() {
    vec3 dir = normalize(vDirection);
    vec3 sky = skyGradient(dir);
    // A broad soft glow round the sun; the sun light itself makes the
    // sharp highlights and the direct light.
    sky += uHalo * pow(max(dot(dir, uSunDir), 0.0), 24.0) * 1.6;
    // Real skies fill shade with less blue than they show: keep walls and
    // guns in shadow close to their own colour.
    sky = mix(vec3(dot(sky, vec3(0.2126, 0.7152, 0.0722))), sky, 0.25);
    vec3 color = mix(uGround, sky, smoothstep(-0.05, 0.03, dir.y));
    gl_FragColor = vec4(color, 1.0);
  }
`;

/** Light coming back up from the sunlit sand (linear). */
const GROUND_BOUNCE = new THREE.Color(0.5, 0.45, 0.36);

/**
 * Renders the sky environment for one renderer. The texture belongs to that
 * renderer: make a new one after a context loss, and dispose the target when
 * done.
 */
export function createSkyEnvironment(renderer: THREE.WebGLRenderer): THREE.WebGLRenderTarget {
  const geometry = new THREE.SphereGeometry(10, 32, 24);
  const material = new THREE.ShaderMaterial({
    uniforms: { ...SKY_UNIFORMS, uGround: { value: GROUND_BOUNCE } },
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
    toneMapped: false,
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
