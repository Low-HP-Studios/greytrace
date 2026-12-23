import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { EnvironmentQuality } from "../settings/graphics-presets";
import {
  getNoiseTexture,
  SKY_COLORS,
  SKY_GRADIENT_GLSL,
  SKY_UNIFORMS,
} from "./beach/beach-shaders";

const vertexShader = /* glsl */ `
  varying vec3 vDirection;
  void main() {
    vDirection = normalize(position);
    // Rotate with the camera but ignore its translation, so the dome is
    // always centred on the viewer; then pin depth to the far plane.
    vec4 clip = projectionMatrix * vec4(mat3(viewMatrix) * position, 1.0);
    gl_Position = clip.xyww;
  }
`;

const fragmentShader = /* glsl */ `
  ${SKY_GRADIENT_GLSL}
  uniform sampler2D uNoise;
  uniform float uTime;
  uniform vec3 uSunColor;
  uniform vec3 uCloudLit;
  uniform vec3 uCloudShade;
  varying vec3 vDirection;

  // Cloud thickness of a layer seen in plan: rolled-off noise at rising
  // detail. Each lookup is turned and shifted, so neither the noise's square
  // cells nor its repeat show.
  float cloudField(vec2 uv) {
    vec4 broad = texture2D(uNoise, uv * 0.085 + vec2(0.13, 0.55));
    vec4 mid = texture2D(uNoise, mat2(0.80, -0.60, 0.60, 0.80) * uv * 0.19 + vec2(0.31, 0.17));
    float v = broad.r * 0.42 + mid.r * 0.3 + mid.g * 0.16;
    #if CLOUD_OCTAVES > 2
      vec4 fine = texture2D(uNoise, mat2(0.29, 0.96, -0.96, 0.29) * uv * 0.43 + broad.ga * 0.05);
      // Folded noise makes the detail round puffs with creases, not smears.
      v += abs(fine.g * 2.0 - 1.0) * 0.095 + abs(fine.b * 2.0 - 1.0) * 0.055;
      #if CLOUD_OCTAVES > 3
        v += abs(fine.a * 2.0 - 1.0) * 0.03;
      #endif
    #else
      v += mid.b * 0.1 + 0.01;
    #endif
    return v;
  }

  void main() {
    vec3 dir = normalize(vDirection);
    vec3 color;
    if (dir.y < 0.0) {
      color = seaHorizon(dir);
    } else {
      color = skyGradient(dir);
      float mu = max(dot(dir, uSunDir), 0.0);

      // Fair-weather clouds on a curved layer above the viewer. The curve
      // (the added height) keeps them round toward the horizon, where a flat
      // layer would smear them into streaks; there they thin out, so the
      // strip of sky behind the targets stays plain.
      vec2 uv = dir.xz / (dir.y + 0.34) * 1.7;
      uv += vec2(uTime * 0.0022, uTime * 0.0009);
      float field = cloudField(uv);
      float cover = smoothstep(0.55, 0.76, field) * smoothstep(0.05, 0.24, dir.y);
      // Side toward the sun bright, thick middles and far sides soft blue-grey.
      #if CLOUD_OCTAVES > 2
        float toward = cloudField(uv + normalize(uSunDir.xz) * 0.16);
        float light = clamp(0.8 + (field - toward) * 2.4 - cover * 0.22, 0.0, 1.0);
      #else
        float light = 0.75;
      #endif
      vec3 cloud = mix(uCloudShade, uCloudLit, light);
      color = mix(color, cloud, cover * 0.86);

      // The sun: a bright disc with a soft rim, dimmed behind cloud.
      float disc = smoothstep(0.99965, 0.99982, mu);
      float rim = pow(mu, 700.0) * 0.5;
      color += uSunColor * (disc * 1.5 + rim) * (1.0 - cover * 0.6);
    }
    // Half a colour step of noise hides banding in the smooth gradient.
    color += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453) - 0.5) / 400.0;
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * Daylight sky dome: pale haze at the horizon deepening to blue overhead, a
 * few soft fair-weather clouds, and the sun in the SUN_DIRECTION the sun
 * light uses. Below the horizon it shows the far sea colour, so the sea plane
 * fades into it without a seam.
 */
export function DaySky({ quality = "high" }: { quality?: EnvironmentQuality }) {
  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        ...SKY_UNIFORMS,
        uNoise: { value: getNoiseTexture() },
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color(SKY_COLORS.sun) },
        uCloudLit: { value: new THREE.Color(SKY_COLORS.cloudLit) },
        uCloudShade: { value: new THREE.Color(SKY_COLORS.cloudShade) },
      },
      defines: { CLOUD_OCTAVES: quality === "low" ? 2 : quality === "medium" ? 3 : 4 },
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
  }, [quality]);
  useEffect(() => () => material.dispose(), [material]);

  useFrame((state) => {
    // eslint-disable-next-line no-restricted-syntax -- real time: scenery keeps moving behind the pause menu
    material.uniforms.uTime.value = state.clock.elapsedTime;
  });

  return (
    <mesh
      material={material}
      frustumCulled={false}
      renderOrder={-100}
      userData={{ skipCollision: true, bulletHittable: false }}
    >
      <sphereGeometry args={[1, 32, 16]} />
    </mesh>
  );
}
