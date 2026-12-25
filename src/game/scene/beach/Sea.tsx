import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { EnvironmentQuality } from "../../settings/graphics-presets";
import { WATER_LEVEL } from "./beach-layout";
import {
  createIsletUniform,
  createPansUniform,
  getNoiseTexture,
  SEABED_GLSL,
  SKY_GRADIENT_GLSL,
  SKY_UNIFORMS,
} from "./beach-shaders";
import { sceneryTime } from "../scenery-time";
import type { Land } from "./land";

/** Side of the sea plane; it follows the camera, so it never ends (camera far is 650 m). */
const SEA_SIZE = 1400;

const vertexShader = /* glsl */ `
  uniform float uTime;
  varying vec3 vWorld;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    // A slow swell: the waterline creeps up and down the shelf.
    world.y += 0.025 * sin(uTime * 0.7);
    vWorld = world.xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const fragmentShader = /* glsl */ `
  ${SKY_GRADIENT_GLSL}
  ${SEABED_GLSL}
  uniform float uTime;
  uniform sampler2D uNoise;
  uniform vec3 uDeep;
  uniform vec3 uShallow;
  uniform vec3 uFoam;
  uniform vec3 uBodyLight;
  uniform vec3 uGlint;
  varying vec3 vWorld;

  // Slope of one travelling sine wave (height = amp * sin(phase)).
  vec2 waveSlope(vec2 p, vec2 dir, float freq, float amp, float speed) {
    float phase = dot(p, dir) * freq + uTime * speed;
    return dir * (cos(phase) * freq * amp);
  }

  void main() {
    vec3 toCamera = cameraPosition - vWorld;
    float dist = length(toCamera);
    vec3 V = toCamera / dist;
    vec2 p = vWorld.xz;
    float depth = vWorld.y - seabed(p);

    // Wave normal: a few directional waves and drifting noise ripples, calmer
    // in the shallows and flat from some way out: the far sea is the strip
    // right behind the heads of the range targets, so it stays plain.
    vec2 slope = waveSlope(p, vec2(0.8, 0.6), 0.33, 0.09, 1.1);
    slope += waveSlope(p, vec2(-0.47, 0.88), 0.51, 0.05, 1.45);
    #if WATER_DETAIL > 0
      slope += waveSlope(p, vec2(0.97, -0.24), 1.27, 0.018, 2.2);
      slope += waveSlope(p, vec2(-0.22, -0.97), 2.05, 0.01, 2.8);
      vec2 ripple = texture2D(uNoise, p * 0.09 + uTime * vec2(0.011, 0.007)).ba
        - texture2D(uNoise, p * 0.13 - uTime * vec2(0.008, 0.013)).ab;
      slope += ripple * 0.22;
    #else
      slope += (texture2D(uNoise, p * 0.12 + uTime * vec2(0.012, 0.009)).ba - 0.5) * 0.3;
    #endif
    slope *= (1.0 - smoothstep(30.0, 170.0, dist)) * (0.35 + 0.65 * smoothstep(0.0, 1.2, depth));
    vec3 N = normalize(vec3(-slope.x, 1.0, -slope.y));

    float NdV = max(dot(N, V), 0.0);
    float fresnel = 0.02 + 0.98 * pow(1.0 - NdV, 5.0);
    vec3 R = reflect(-V, N);
    R.y = abs(R.y);
    vec3 reflection = skyGradient(normalize(R));

    // Water body: turquoise over sand, deep blue-green further out, with a
    // little large-scale variation so the depth bands are not straight.
    float variation = texture2D(uNoise, p * 0.006).r;
    float depthT = smoothstep(0.0, 4.5, depth * (0.75 + 0.5 * variation));
    vec3 body = mix(uShallow, uDeep, depthT) * uBodyLight;
    vec3 color = mix(body, reflection, fresnel);

    // Sun glitter path.
    float sunDot = max(dot(R, uSunDir), 0.0);
    color += uGlint * pow(sunDot, SPEC_POWER) * SPEC_STRENGTH;

    // Foam: a broken line at the waterline plus soft bands rolling in.
    float foamNoise = texture2D(uNoise, p * 0.17 + uTime * vec2(0.015, 0.02)).g * 0.6
      + texture2D(uNoise, p * 0.53 - uTime * vec2(0.02, 0.01)).b * 0.4;
    float rolling = sin(depth * 26.0 - uTime * 1.7) * 0.5 + 0.5;
    float shore = 1.0 - smoothstep(0.0, 0.18, depth);
    float foam = shore * smoothstep(0.45, 0.8, foamNoise * 0.8 + rolling * 0.45);
    foam = max(foam, (1.0 - smoothstep(0.0, 0.035, depth)) * 0.75);
    color = mix(color, uFoam, foam * 0.85);

    // Clear in the shallows (the wet sand shows through), opaque further out:
    // the light path through the water grows as the view gets flatter.
    float path = max(depth, 0.0) / max(V.y, 0.06);
    float alpha = mix(0.12 + 0.88 * (1.0 - exp(-1.6 * path)), 1.0, fresnel);
    alpha = max(alpha, foam * 0.9);

    // Fade into the sky's horizon colour toward the far plane.
    float far = smoothstep(110.0, 630.0, dist);
    color = mix(color, seaHorizon(-V), far);
    alpha = mix(alpha, 1.0, far);

    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

/**
 * The endless sea: one transparent plane at the water level that follows the
 * camera. Waves, depth colour, foam and the sun glint are all in the
 * fragment shader; the water depth comes from the analytic sea floor
 * (beach-layout.ts), so no depth texture or extra pass is needed. Low uses
 * two waves, one ripple lookup and a wider glint.
 */
export function Sea({ quality, land }: { quality: EnvironmentQuality; land: Land }) {
  const meshRef = useRef<THREE.Mesh>(null);
  const geometry = useMemo(() => {
    const plane = new THREE.PlaneGeometry(SEA_SIZE, SEA_SIZE, 1, 1);
    plane.rotateX(-Math.PI / 2);
    return plane;
  }, []);
  const pans = useMemo(createPansUniform, []);
  const material = useMemo(() => {
    const low = quality === "low";
    return new THREE.ShaderMaterial({
      uniforms: {
        ...SKY_UNIFORMS,
        uIslets: createIsletUniform(),
        uLand: { value: new THREE.Vector4() },
        uPans: pans.uniform,
        uTime: sceneryTime,
        uNoise: { value: getNoiseTexture() },
        uDeep: { value: new THREE.Color("#11587c") },
        uShallow: { value: new THREE.Color("#4fc0bd") },
        uFoam: { value: new THREE.Color("#f6faf9") },
        uBodyLight: { value: new THREE.Color("#ffffff").multiplyScalar(0.85) },
        uGlint: { value: new THREE.Color("#fff6e4") },
      },
      defines: {
        WATER_DETAIL: low ? 0 : 1,
        SPEC_POWER: low ? "180.0" : "420.0",
        SPEC_STRENGTH: low ? "3.0" : "7.0",
      },
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: true,
      fog: false,
      toneMapped: false,
    });
  }, [pans, quality]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  // A number, not a part of the shader's text: all maps share one shader.
  useLayoutEffect(() => {
    material.uniforms.uLand.value.set(land.minX, land.maxX, land.minZ, land.duneZ);
    pans.set(land);
  }, [land, material, pans]);

  useFrame((state) => {
    const mesh = meshRef.current;
    if (!mesh) return;
    mesh.position.set(state.camera.position.x, WATER_LEVEL, state.camera.position.z);
  });

  return (
    <mesh
      ref={meshRef}
      name="sea"
      geometry={geometry}
      material={material}
      frustumCulled={false}
      // First among the transparent objects, so tracers and markings draw over it.
      renderOrder={-10}
      userData={{ skipCollision: true, bulletHittable: false }}
    />
  );
}
