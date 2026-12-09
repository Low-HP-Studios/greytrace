import { useMemo } from "react";
import * as THREE from "three";
import { DAY_SKY } from "./day-environment";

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
  uniform vec3 zenithColor;
  uniform vec3 horizonColor;
  uniform vec3 groundColor;
  uniform vec3 sunColor;
  uniform vec3 sunDirection;
  uniform float horizonSharpness;
  uniform float sunSize;
  uniform float sunGlow;
  varying vec3 vDirection;

  void main() {
    vec3 dir = normalize(vDirection);
    float up = dir.y;
    float skyT = pow(clamp(up, 0.0, 1.0), horizonSharpness);
    vec3 color = mix(horizonColor, zenithColor, skyT);
    color = mix(color, groundColor, smoothstep(0.0, -0.08, up));

    float sunDot = max(dot(dir, sunDirection), 0.0);
    float disc = smoothstep(1.0 - sunSize, 1.0 - sunSize * 0.6, sunDot);
    float glow = pow(sunDot, 64.0) * sunGlow;
    color += sunColor * (disc + glow);

    gl_FragColor = vec4(color, 1.0);
    #include <colorspace_fragment>
  }
`;

/** Static gradient sky dome with a soft sun, rendered behind everything. */
export function DaySky() {
  const material = useMemo(() => {
    const sunDirection = new THREE.Vector3(...DAY_SKY.sunPosition).normalize();
    return new THREE.ShaderMaterial({
      uniforms: {
        zenithColor: { value: new THREE.Color(DAY_SKY.zenithColor) },
        horizonColor: { value: new THREE.Color(DAY_SKY.horizonColor) },
        groundColor: { value: new THREE.Color(DAY_SKY.groundColor) },
        sunColor: { value: new THREE.Color(DAY_SKY.sunColor) },
        sunDirection: { value: sunDirection },
        horizonSharpness: { value: DAY_SKY.horizonSharpness },
        sunSize: { value: DAY_SKY.sunSize },
        sunGlow: { value: DAY_SKY.sunGlow },
      },
      vertexShader,
      fragmentShader,
      side: THREE.BackSide,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
  }, []);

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
