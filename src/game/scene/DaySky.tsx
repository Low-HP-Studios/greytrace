import { useEffect, useMemo } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { EnvironmentQuality } from "../settings/graphics-presets";
import {
  getNoiseTexture,
  SKY_GRADIENT_GLSL,
  SKY_UNIFORMS,
  SUNSET_COLORS,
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
  uniform vec3 uCloudSunLit;
  uniform vec3 uCloudShade;
  varying vec3 vDirection;

  float cloudField(vec2 uv) {
    // Broad soft banks (R, G) carved by finer detail (B, A).
    float v = texture2D(uNoise, uv * 0.11).r * 0.5;
    v += texture2D(uNoise, uv * 0.23 + vec2(0.31, 0.17)).g * 0.3;
    #if CLOUD_OCTAVES > 2
      v += texture2D(uNoise, uv * 0.61 + vec2(0.7, 0.4)).b * 0.14;
    #endif
    #if CLOUD_OCTAVES > 3
      v += texture2D(uNoise, uv * 1.37 + vec2(0.2, 0.9)).a * 0.06;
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
      float bearing = sunBearing(dir);

      // A cloud layer on a plane above the viewer, stretched into long
      // evening streaks and drifting slowly.
      vec2 uv = dir.xz / (dir.y + 0.09);
      uv = vec2(uv.x * 0.55 + uv.y * 0.25, uv.y * 1.6 - uv.x * 0.2);
      uv += vec2(uTime * 0.0035, uTime * 0.0012);
      float field = cloudField(uv);
      float cover = smoothstep(0.42, 0.72, field);
      cover *= smoothstep(0.015, 0.16, dir.y) * (1.0 - smoothstep(0.55, 0.95, dir.y) * 0.6);
      // Lit from below by the low sun: brighter where the field thins toward the sun.
      #if CLOUD_OCTAVES > 2
        float toward = cloudField(uv + normalize(uSunDir.xz) * 0.06);
        float light = clamp(0.55 + (field - toward) * 4.0, 0.0, 1.0);
      #else
        float light = 0.6;
      #endif
      vec3 lit = mix(uCloudLit, uCloudSunLit, bearing * bearing);
      vec3 cloud = mix(uCloudShade, lit, light);
      cloud += uHalo * pow(mu, 10.0) * 0.6;
      // Thin clouds catch the colour of the sky behind them.
      cloud = mix(color, cloud, 0.55 + 0.45 * cover);
      color = mix(color, cloud, cover * 0.85);

      // The sun: a bright disc with a soft rim, dimmed behind cloud.
      float disc = smoothstep(0.99955, 0.99975, mu);
      float rim = pow(mu, 900.0) * 0.6;
      color += uSunColor * (disc * 2.2 + rim) * (1.0 - cover * 0.7);
    }
    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

/**
 * Golden hour sky dome: warm pink-orange near the horizon, deepening to
 * blue-violet overhead, soft streaky clouds lit from below, and the sun low
 * in the SUN_DIRECTION the sun light uses. Below the horizon it shows the
 * far sea colour, so the sea plane fades into it without a seam.
 */
export function DaySky({ quality = "high" }: { quality?: EnvironmentQuality }) {
  const material = useMemo(() => {
    return new THREE.ShaderMaterial({
      uniforms: {
        ...SKY_UNIFORMS,
        uNoise: { value: getNoiseTexture() },
        uTime: { value: 0 },
        uSunColor: { value: new THREE.Color(SUNSET_COLORS.sun) },
        uCloudLit: { value: new THREE.Color(SUNSET_COLORS.cloudLit) },
        uCloudSunLit: { value: new THREE.Color(SUNSET_COLORS.cloudSunLit) },
        uCloudShade: { value: new THREE.Color(SUNSET_COLORS.cloudShade) },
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
