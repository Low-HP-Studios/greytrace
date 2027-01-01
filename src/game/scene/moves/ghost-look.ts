import * as THREE from "three";

/**
 * The look of the ghost: light and nothing solid, bright at its edges and nearly clear in the middle, so the
 * way is always seen through it. Two passes: the first writes only depth, or one would see his arms through
 * his chest. No light of the map counts for it, so its shader is the same on every map.
 */

const COLOR = new THREE.Color("#45ffe0");
/** In his face it is gone, and from here on it is whole (metres from the camera). */
const GONE_AT = 1.6;
const WHOLE_AT = 5;

export type GhostLook = {
  depth: THREE.ShaderMaterial;
  light: THREE.ShaderMaterial;
  trail: THREE.ShaderMaterial;
  /** 0 to 1: it comes and goes with its run. */
  setShare: (share: number) => void;
  dispose: () => void;
};

const NEAR_FADE = /* glsl */ `
  float nearFade(float away) { return smoothstep(${GONE_AT.toFixed(1)}, ${WHOLE_AT.toFixed(1)}, away); }
`;

export function createGhostLook(): GhostLook {
  const uniforms = { uColor: { value: COLOR }, uShare: { value: 0 } };
  const body = {
    uniforms,
    vertexShader: /* glsl */ `
      #include <common>
      #include <skinning_pars_vertex>
      varying vec3 vOut;
      varying vec3 vEye;
      void main() {
        #include <beginnormal_vertex>
        #include <skinbase_vertex>
        #include <skinnormal_vertex>
        #include <begin_vertex>
        #include <skinning_vertex>
        #include <project_vertex>
        vOut = normalMatrix * objectNormal;
        vEye = -mvPosition.xyz;
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform vec3 uColor;
      uniform float uShare;
      varying vec3 vOut;
      varying vec3 vEye;
      ${NEAR_FADE}
      void main() {
        float facing = abs(dot(normalize(vOut), normalize(vEye)));
        float rim = pow(1.0 - facing, 1.7);
        gl_FragColor = vec4(mix(uColor, vec3(1.0), rim * 0.35), (0.2 + 0.7 * rim) * uShare * nearFade(length(vEye)));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  };
  const depth = new THREE.ShaderMaterial({ ...body, transparent: true, colorWrite: false });
  const light = new THREE.ShaderMaterial({ ...body, transparent: true, depthWrite: false });
  const trail = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: /* glsl */ `
      attribute float share;
      varying float vShare;
      varying float vAway;
      void main() {
        vec4 seen = modelViewMatrix * vec4(position, 1.0);
        vShare = share;
        vAway = length(seen.xyz);
        gl_Position = projectionMatrix * seen;
      }
    `,
    fragmentShader: /* glsl */ `
      #include <common>
      uniform vec3 uColor;
      uniform float uShare;
      varying float vShare;
      varying float vAway;
      ${NEAR_FADE}
      void main() {
        gl_FragColor = vec4(uColor, 0.38 * vShare * vShare * uShare * nearFade(vAway));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
    transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  return {
    depth, light, trail,
    setShare: (share) => {
      uniforms.uShare.value = share;
    },
    dispose: () => {
      for (const material of [depth, light, trail]) material.dispose();
    },
  };
}
