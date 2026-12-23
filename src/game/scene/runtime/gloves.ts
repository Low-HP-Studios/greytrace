import * as THREE from "three";

/**
 * Shooting gloves on the player's own hands, painted in code over the skin of
 * the arm materials: no texture, no download, no extra mesh. A bare hand of our
 * body is one smooth brown shape from behind; the knuckle guard, the finger
 * pads and the seams are what make it read as a hand holding something.
 *
 * Everything is worked out in the rest pose, where the arms point sideways and
 * the fingers lie side by side, so the pattern sits still on the moving hand.
 */
export const GLOVES_ENABLED = typeof window === "undefined" || !new URLSearchParams(window.location.search).has("barehands");

export type GloveUniforms = {
  /** The wrist, and which way the fingers and the back of the hand look; the left hand, x mirrored for the right. */
  gtGloveWrist: { value: THREE.Vector3 };
  gtGloveAlong: { value: THREE.Vector3 };
  gtGloveBack: { value: THREE.Vector3 };
  /** Index to little finger: where each lies sideways, and its three joints along the hand. */
  gtGloveAcross: { value: THREE.Vector4 };
  gtGloveKnuckle: { value: THREE.Vector4 };
  gtGloveMiddle: { value: THREE.Vector4 };
  gtGloveTip: { value: THREE.Vector4 };
  gtGloveThumb: { value: [THREE.Vector3, THREE.Vector3, THREE.Vector3] };
  /** The middle of the skin between the thumb and the index finger. */
  gtGloveWeb: { value: THREE.Vector3 };
};

const FINGERS = ["index", "middle", "ring", "pinky"] as const;

/** The left hand of the rest pose; null for a body without finger bones. */
export function createGloveUniforms(skeleton: THREE.Skeleton): GloveUniforms | null {
  const at = new Map<string, THREE.Vector3>();
  skeleton.bones.forEach((bone, i) => {
    const name = bone.name.replace(/^mixamorig[:_]?/i, "").toLowerCase();
    if (name.startsWith("lefthand")) {
      at.set(name.slice(8), new THREE.Vector3().setFromMatrixPosition(skeleton.boneInverses[i].clone().invert()));
    }
  });
  const wrist = at.get("");
  const middle = at.get("middle1");
  if (!wrist || !middle || !at.has("thumb3") || FINGERS.some((f) => !at.has(`${f}3`))) return null;
  const along = middle.clone().sub(wrist);
  along.z = 0;
  along.normalize();
  const joints = (joint: number, axis: (p: THREE.Vector3) => number) =>
    ({ value: new THREE.Vector4(...FINGERS.map((f) => axis(at.get(`${f}${joint}`)!)) as [number, number, number, number]) });
  const reach = (p: THREE.Vector3) => p.clone().sub(wrist).dot(along);
  return {
    gtGloveWrist: { value: wrist },
    gtGloveAlong: { value: along },
    gtGloveBack: { value: new THREE.Vector3(-along.y, along.x, 0) },
    gtGloveAcross: joints(2, (p) => p.z),
    gtGloveKnuckle: joints(1, reach),
    gtGloveMiddle: joints(2, reach),
    gtGloveTip: joints(3, reach),
    gtGloveThumb: { value: [at.get("thumb1")!, at.get("thumb2")!, at.get("thumb3")!] },
    gtGloveWeb: { value: at.get("thumb1")!.clone().lerp(at.get("index1")!, 0.45).lerp(at.get("thumb2")!, 0.15) },
  };
}

const VARYINGS = /* glsl */ `
varying vec3 vGtRest;
varying vec3 vGtRestNormal;`;

const PARS = /* glsl */ `
${VARYINGS}
uniform vec3 gtGloveWrist, gtGloveAlong, gtGloveBack, gtGloveThumb[3], gtGloveWeb;
uniform vec4 gtGloveAcross, gtGloveKnuckle, gtGloveMiddle, gtGloveTip;
float gtGloveHeight, gtGloveOn, gtGloveRough;

float gtEdge(float d) { return clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0); }
// Distance to a box with round corners; inside negative.
float gtBox(vec2 p, vec2 size, float r) {
  vec2 q = abs(p) - size + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

vec3 gtGlove(vec3 skin) {
  vec3 p = vec3(abs(vGtRest.x), vGtRest.yz) - gtGloveWrist;
  vec3 n = normalize(vec3(vGtRestNormal.x * sign(vGtRest.x), vGtRestNormal.yz));
  float u = dot(p, gtGloveAlong);
  float z = vGtRest.z;
  float back = dot(n, gtGloveBack);
  float cuff = u + 0.030;
  gtGloveOn = 1.0 - gtEdge(cuff);
  gtGloveHeight = 0.0;
  gtGloveRough = 0.9;
  if (cuff < -0.004) return skin;

  vec3 fabric = vec3(0.036, 0.040, 0.047);
  vec3 panel = vec3(0.105, 0.112, 0.122);
  vec3 rubber = vec3(0.016, 0.017, 0.020);
  vec3 palm = vec3(0.150, 0.112, 0.074);

  // Woven cloth, gone where its threads are finer than a pixel.
  vec2 weave = vec2(u, z + dot(p, gtGloveBack)) * 2400.0;
  float fine = 1.0 - smoothstep(0.4, 1.4, fwidth(weave.x) + fwidth(weave.y));
  fabric *= 1.0 + 0.12 * fine * sin(weave.x) * sin(weave.y);

  // Which finger: they lie side by side.
  vec4 a = gtGloveAcross;
  float knuckle, middle, tip, across;
  if (z > 0.5 * (a.x + a.y)) { across = z - a.x; knuckle = gtGloveKnuckle.x; middle = gtGloveMiddle.x; tip = gtGloveTip.x; }
  else if (z > 0.5 * (a.y + a.z)) { across = z - a.y; knuckle = gtGloveKnuckle.y; middle = gtGloveMiddle.y; tip = gtGloveTip.y; }
  else if (z > 0.5 * (a.z + a.w)) { across = z - a.z; knuckle = gtGloveKnuckle.z; middle = gtGloveMiddle.z; tip = gtGloveTip.z; }
  else { across = z - a.w; knuckle = gtGloveKnuckle.w; middle = gtGloveMiddle.w; tip = gtGloveTip.w; }

  // The thumb stands apart from the hand.
  vec3 q = vec3(abs(vGtRest.x), vGtRest.yz);
  vec3 bone = gtGloveThumb[2] - gtGloveThumb[1];
  float boneLength = length(bone);
  bone /= boneLength;
  float onThumb = dot(q - gtGloveThumb[1], bone);
  float thumb = step(a.x + 0.016, z) * step(-0.030, onThumb);

  // Leather in the palm, cloth all round the wrist.
  vec3 colour = mix(palm, fabric, max(smoothstep(-0.30, -0.22, back), 1.0 - smoothstep(0.24, 0.26, u / knuckle)));
  float seam = 1.0;
  float raised = 0.0;
  if (thumb > 0.5) {
    float side = dot(cross(bone, gtGloveBack), q - gtGloveThumb[1]);
    float pad = gtBox(vec2(onThumb - boneLength * 0.35, side), vec2(boneLength * 0.52, 0.0062), 0.003);
    raised = gtEdge(pad) * step(0.1, back);
    seam = smoothstep(0.0, 0.0012, abs(onThumb + 0.012));
  } else {
    float topSide = smoothstep(0.15, 0.32, back);
    // The panel on the back of the hand.
    float middleZ = 0.5 * (a.x + a.w);
    float handPanel = gtBox(vec2(u - knuckle * 0.46, z - middleZ - 0.004), vec2(knuckle * 0.37, 0.0325), 0.009);
    colour = mix(colour, panel, gtEdge(handPanel) * topSide);
    seam = mix(1.0, smoothstep(0.0, 0.0011, abs(handPanel)), topSide);
    // Two stitched lines up the panel.
    seam = min(seam, mix(1.0, smoothstep(0.0, 0.0009, abs(abs(z - middleZ) - 0.0095)), gtEdge(handPanel) * topSide * 0.7));
    // The knuckle guard, a hump for each finger, then a pad on each finger bone.
    float guard = gtBox(vec2(u - knuckle + 0.001, across), vec2(0.0100, 0.0078), 0.0035);
    float first = gtBox(vec2(u - mix(knuckle, middle, 0.63), across), vec2((middle - knuckle) * 0.22, 0.0056), 0.0022);
    float second = gtBox(vec2(u - mix(middle, tip, 0.52), across), vec2((tip - middle) * 0.34, 0.0052), 0.0022);
    raised = gtEdge(min(guard, min(first, second))) * topSide;
    // The seam between back and palm runs up the sides of the fingers.
    seam = min(seam, smoothstep(0.0, 0.10, abs(back + 0.05)) + step(u, knuckle * 0.3));
  }
  colour = mix(colour, rubber, raised);
  // The patch the gun's tail rests in, between thumb and index finger, with ribs: the part seen while aiming.
  vec3 web = q - gtGloveWeb;
  float saddle = gtBox(vec2(dot(web, gtGloveAlong) + 0.35 * web.z, length(vec2(dot(web, gtGloveBack), web.z)) - 0.004), vec2(0.0165, 0.0150), 0.006);
  float onSaddle = gtEdge(saddle) * (1.0 - raised);
  float rib = dot(web, gtGloveAlong) * 1750.0;
  float ribs = (0.5 + 0.5 * sin(rib)) * (1.0 - smoothstep(0.8, 2.4, fwidth(rib)));
  colour = mix(colour, panel * mix(0.75, 1.15, ribs), onSaddle);
  seam = min(mix(seam, 1.0, onSaddle), smoothstep(0.0, 0.0011, abs(saddle)));
  colour *= mix(0.45, 1.0, seam);
  gtGloveRough = mix(0.92, 0.55, raised);
  gtGloveHeight = raised * 0.0011 + onSaddle * (0.0004 + 0.0004 * ribs) + (seam - 1.0) * 0.0005;

  // The strap round the wrist.
  float strap = gtBox(vec2(u + 0.013, 0.0), vec2(0.0085, 1.0), 0.0015);
  float onStrap = gtEdge(strap);
  colour = mix(colour, rubber * 1.6, onStrap);
  gtGloveHeight = mix(gtGloveHeight, 0.0014, onStrap);
  float hem = 1.0 - gtEdge(cuff - 0.0022);
  colour *= mix(0.55, 1.0, hem);
  return mix(skin, colour, gtGloveOn);
}

vec3 gtGloveNormal(vec3 at, vec3 n, float facing) {
  vec3 dx = dFdx(at), dy = dFdy(at);
  vec3 r1 = cross(dy, n), r2 = cross(n, dx);
  float det = dot(dx, r1) * facing;
  vec3 slope = sign(det) * (dFdx(gtGloveHeight) * r1 + dFdy(gtGloveHeight) * r2);
  return normalize(abs(det) * n - slope);
}`;

/** Adds the gloves to an arm material's shader; `uniforms` are shared by all arms of the body. */
export function paintGloves(shader: THREE.WebGLProgramParametersWithUniforms, uniforms: GloveUniforms): void {
  Object.assign(shader.uniforms, uniforms);
  shader.vertexShader = shader.vertexShader
    .replace("#include <common>", `#include <common>\n${VARYINGS}`)
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGtRest = position;\nvGtRestNormal = normal;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${PARS}`)
    .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb = gtGlove(diffuseColor.rgb);")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, gtGloveRough, gtGloveOn);")
    // Cloth hides the skin's own relief.
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
normal = normalize(mix(normal, nonPerturbedNormal, gtGloveOn));
normal = gtGloveNormal(-vViewPosition, normal, faceDirection);`);
}
