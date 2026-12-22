import * as THREE from "three";

/**
 * Material of the bullet tracer (a unit box stretched along the shot, z -0.5
 * at the muzzle to 0.5 at the impact). In daylight a faint glow drowns in the
 * bright sky and pale sand, so the tracer carries its own contrast: a hot,
 * nearly white core in a deep orange edge. The vertex shader flattens the box
 * into a ribbon that faces the camera and never gets thinner than a few
 * pixels, whatever the distance or zoom. It fades in just past the muzzle and
 * thins toward the impact, so it does not cover what is being aimed at.
 */

const vertexShader = /* glsl */ `
  varying float vAlong;
  varying float vMetres;
  varying vec2 vRibbon;
  void main() {
    vAlong = position.z + 0.5;
    vMetres = vAlong * length(modelMatrix[2].xyz);
    vec4 center = modelViewMatrix * vec4(0.0, 0.0, position.z, 1.0);
    vec3 axis = normalize(modelViewMatrix[2].xyz);
    vec3 across = cross(axis, center.xyz);
    float size = length(across);
    across = size > 1e-6 ? across / size : vec3(1.0, 0.0, 0.0);
    // At least about 1.7 px to each side on a 1080-line screen.
    float halfWidth = max(0.004, -center.z * 0.0031 / projectionMatrix[1][1]);
    float side = sign(position.x);
    // Width-weighted, so the edge stays straight along the tapering ribbon.
    vRibbon = vec2(side, 1.0) * halfWidth;
    gl_Position = projectionMatrix * vec4(center.xyz + across * side * halfWidth, 1.0);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uCore;
  uniform vec3 uEdge;
  varying float vAlong;
  varying float vMetres;
  varying vec2 vRibbon;
  void main() {
    float across = abs(vRibbon.x / vRibbon.y);
    vec3 color = mix(uCore, uEdge, smoothstep(0.25, 0.7, across));
    float alpha = (1.0 - smoothstep(0.7, 1.0, across))
      * smoothstep(0.0, 0.8, vMetres)
      * mix(0.95, 0.45, smoothstep(0.1, 0.9, vAlong));
    gl_FragColor = vec4(color, alpha);
    #include <colorspace_fragment>
  }
`;

export const TRACER_SHADER: THREE.ShaderMaterialParameters = {
  uniforms: {
    uCore: { value: new THREE.Color("#fff3cf") },
    uEdge: { value: new THREE.Color("#f0700c") },
  },
  vertexShader,
  fragmentShader,
  transparent: true,
  depthWrite: false,
  fog: false,
  toneMapped: false,
  side: THREE.DoubleSide,
};
