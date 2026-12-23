import * as THREE from "three";

/**
 * Shooting gloves on the player's own hands, painted in code over the skin of
 * the arm materials: no texture, no download, no extra mesh. A bare hand of our
 * body is one smooth brown shape from behind; the knuckle guard, the finger
 * pads and the seams are what make it read as a hand holding something.
 *
 * Everything is worked out in the rest pose, where the arms point sideways and
 * the fingers lie side by side, so the pattern sits still on the moving hand.
 * Every edge is chosen by where a point lies between the bones, never by which
 * way the skin looks: the hand has few triangles, and a line that follows
 * their normals jumps from one to the next and looks torn.
 */
export const GLOVES_ENABLED = typeof window === "undefined" || !new URLSearchParams(window.location.search).has("barehands");

export type GloveUniforms = {
  /** The wrist, and which way the fingers and the back of the hand look; the left hand, x mirrored for the right. */
  gtGloveWrist: { value: THREE.Vector3 };
  gtGloveAlong: { value: THREE.Vector3 };
  gtGloveBack: { value: THREE.Vector3 };
  /** Index to little finger, three joints each, in the hand's frame: along, towards the back, towards the thumb. */
  gtGloveFinger: { value: THREE.Vector3[] };
  /** The thumb's three joints and its tip, and which way its nail looks, in the same frame. */
  gtGloveThumb: { value: THREE.Vector3[] };
  gtGloveNail: { value: THREE.Vector3 };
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
  const back = new THREE.Vector3(-along.y, along.x, 0);
  const inHand = (joint: string) => {
    const p = at.get(joint)!.clone().sub(wrist);
    return new THREE.Vector3(p.dot(along), p.dot(back), p.z);
  };
  const thumb = [inHand("thumb1"), inHand("thumb2"), inHand("thumb3")];
  const last = thumb[2].clone().sub(thumb[1]);
  thumb.push(thumb[2].clone().add(last));
  last.normalize();
  const nail = new THREE.Vector3(-0.3, 0.5, 0.5);
  nail.addScaledVector(last, -nail.dot(last)).normalize();
  return {
    gtGloveWrist: { value: wrist },
    gtGloveAlong: { value: along },
    gtGloveBack: { value: back },
    gtGloveFinger: { value: FINGERS.flatMap((f) => [inHand(`${f}1`), inHand(`${f}2`), inHand(`${f}3`)]) },
    gtGloveThumb: { value: thumb },
    gtGloveNail: { value: nail },
  };
}

const VARYINGS = /* glsl */ `
varying vec3 vGtRest;`;

const PARS = /* glsl */ `
${VARYINGS}
uniform vec3 gtGloveWrist, gtGloveAlong, gtGloveBack, gtGloveFinger[12], gtGloveThumb[4], gtGloveNail;
float gtGloveHeight, gtGloveOn, gtGloveRough;

float gtEdge(float d) { return clamp(0.5 - d / max(fwidth(d), 1e-6), 0.0, 1.0); }
// A line of half this width (metres) where d is 0; it fades instead of flickering when it gets finer than a pixel.
float gtLine(float d, float halfWidth) {
  float pixel = max(fwidth(d), 1e-6);
  return clamp(0.5 - (abs(d) - halfWidth) / pixel, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / pixel);
}
// Distance to a box with round corners; inside negative.
float gtBox(vec2 p, vec2 size, float r) {
  vec2 q = abs(p) - size + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
// Where two shapes overlap, the corner between them rounded by r.
float gtBoth(float a, float b, float r) {
  float h = max(r - abs(a - b), 0.0);
  return max(a, b) + h * h * 0.25 / r;
}
float gtSegment(vec3 p, vec3 a, vec3 b) {
  vec3 d = b - a;
  return distance(p, a + d * clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0));
}
// The bones of one finger at u, from the wrist to past its tip: towards the back, towards the thumb.
vec2 gtFinger(int first, float u) {
  vec3 a = gtGloveFinger[first], b = gtGloveFinger[first + 1], c = gtGloveFinger[first + 2];
  if (u < a.x) return mix(vec2(0.0, a.z * 0.7), a.yz, max(u, 0.0) / a.x);
  return u < b.x ? mix(a.yz, b.yz, (u - a.x) / (b.x - a.x)) : mix(b.yz, c.yz, (u - b.x) / (c.x - b.x));
}

vec3 gtGlove(vec3 skin) {
  vec3 q = vec3(abs(vGtRest.x), vGtRest.yz) - gtGloveWrist;
  q = vec3(dot(q, gtGloveAlong), dot(q, gtGloveBack), q.z);
  float u = q.x;
  float cuff = u + 0.030;
  gtGloveOn = 1.0 - gtEdge(cuff);
  gtGloveHeight = 0.0;
  gtGloveRough = 0.9;
  if (cuff < -0.004) return skin;

  vec3 fabric = vec3(0.036, 0.040, 0.047);
  vec3 panel = vec3(0.105, 0.112, 0.122);
  vec3 rubber = vec3(0.016, 0.017, 0.020);
  vec3 leather = vec3(0.092, 0.084, 0.078);

  // Woven cloth, gone where its threads are finer than a pixel.
  vec2 weave = vec2(u, q.z + q.y) * 2400.0;
  float fine = 1.0 - smoothstep(0.3, 1.0, fwidth(weave.x) + fwidth(weave.y));
  fabric *= 1.0 + 0.12 * fine * sin(weave.x) * sin(weave.y);

  // The finger this point is on, and the height of the bones here, joined from finger to finger into one sheet.
  vec2 f0 = gtFinger(0, u), f1 = gtFinger(3, u), f2 = gtFinger(6, u), f3 = gtFinger(9, u);
  float bones = mix(f3.x, f2.x, clamp((q.z - f3.y) / (f2.y - f3.y), 0.0, 1.0));
  bones = mix(bones, f1.x, clamp((q.z - f2.y) / (f1.y - f2.y), 0.0, 1.0));
  bones = mix(bones, f0.x, clamp((q.z - f1.y) / (f0.y - f1.y), 0.0, 1.0));
  int first = q.z > 0.5 * (f0.y + f1.y) ? 0 : q.z > 0.5 * (f1.y + f2.y) ? 3 : q.z > 0.5 * (f2.y + f3.y) ? 6 : 9;
  float across = q.z - (first == 0 ? f0.y : first == 3 ? f1.y : first == 6 ? f2.y : f3.y);
  float knuckle = gtGloveFinger[first].x, middle = gtGloveFinger[first + 1].x, tip = gtGloveFinger[first + 2].x;
  float spread = (gtGloveFinger[0].z - gtGloveFinger[9].z) / 3.0;
  // The line of the knuckles, without a step between two fingers.
  float row = mix(gtGloveFinger[9].x, gtGloveFinger[0].x, clamp((q.z - gtGloveFinger[9].z) / (3.0 * spread), 0.0, 1.0));

  // How much of the thumb this is: the thumb stands apart and is turned to the side.
  float toHand = length(vec2(q.y - bones, max(q.z - f0.y, 0.0)));
  float toThumb = min(gtSegment(q, gtGloveThumb[0], gtGloveThumb[1]), gtSegment(q, gtGloveThumb[1], gtGloveThumb[3]));
  float nearThumb = toHand - toThumb;
  float thumb = smoothstep(-0.010, 0.010, nearThumb);

  // Over the bones towards the back of the hand and the nail (above 0), or under them towards the palm.
  vec3 bone = gtGloveThumb[2] - gtGloveThumb[1];
  float boneLength = length(bone);
  bone /= boneLength;
  vec3 onThumb = q - gtGloveThumb[1];
  float over = mix(q.y - bones, dot(onThumb, gtGloveNail), thumb);
  float top = 1.0 - gtEdge(over - 0.0015);

  // Leather in the palm and on the inside of the fingers, cloth all round the wrist.
  float palm = gtBoth(over + 0.0035, 0.024 - u, 0.016);
  vec3 colour = mix(fabric, leather, gtEdge(palm));
  float seam = gtLine(palm, 0.0006);
  float stitch = gtLine(palm + 0.0022, 0.0003) * smoothstep(-0.2, 0.2, sin((u + q.z) * 2100.0)) *
    (1.0 - smoothstep(row, row + 0.012, u) * (1.0 - thumb));

  // The panel on the back of the hand, two stitched lines up its middle.
  float centre = 0.5 * (f0.y + f3.y);
  float panelWide = 1.5 * spread + 0.002;
  float handPanel = gtBox(vec2(u - row * 0.47, q.z - centre), vec2(row * 0.36, panelWide), 0.009);
  float onPanel = gtEdge(handPanel) * top;
  colour = mix(colour, panel, onPanel);
  seam = max(seam, gtLine(handPanel, 0.0006) * top);
  seam = max(seam, gtLine(abs(q.z - centre) - 0.5 * spread, 0.0004) * onPanel * 0.7);

  // The patch the gun's tail rests in, between thumb and index finger, with ribs. It ends before the fold beside the thumb,
  // where the skin cuts through itself and would tear its edge.
  float saddle = gtBoth(gtBox(vec2(u - row * 0.60, 0.0), vec2(row * 0.25, 1.0), 0.0), centre + panelWide + 0.0025 - q.z, 0.008);
  saddle = gtBoth(saddle, nearThumb + 0.0045, 0.008);
  float onSaddle = gtEdge(saddle) * top;
  float rib = u * 1750.0;
  float ribs = (0.5 + 0.5 * sin(rib)) * (1.0 - smoothstep(0.8, 2.4, fwidth(rib)));
  colour = mix(colour, panel * mix(0.75, 1.15, ribs), onSaddle);
  seam = max(seam, gtLine(saddle, 0.0006) * top);

  // The knuckle guard, a hump for each finger, then a pad on each finger bone and one on the thumb.
  float guard = gtBox(vec2(u - knuckle + 0.001, across), vec2(0.0100, spread * 0.41), 0.0035);
  float pads = gtBox(vec2(u - mix(knuckle, middle, 0.63), across), vec2((middle - knuckle) * 0.22, spread * 0.30), 0.0022);
  pads = min(pads, gtBox(vec2(u - mix(middle, tip, 0.52), across), vec2((tip - middle) * 0.34, spread * 0.28), 0.0022));
  float thumbPad = gtBox(
    vec2(dot(onThumb, bone) - boneLength * 0.40, dot(onThumb, cross(bone, gtGloveNail))),
    vec2(boneLength * 0.50, 0.0062), 0.003);
  // Both edges first: across the border between thumb and hand the distance jumps.
  float onThumbPad = gtEdge(thumbPad), onGuard = gtEdge(min(guard, pads));
  float raised = (thumb > 0.5 ? onThumbPad : onGuard) * top;
  colour = mix(colour, rubber, raised);
  seam *= 1.0 - raised;

  colour = mix(colour, colour * 1.7 + 0.012, stitch);
  colour *= 1.0 - 0.6 * seam;
  gtGloveRough = mix(0.92, 0.55, raised);
  gtGloveHeight = raised * 0.0011 + onSaddle * (0.0004 + 0.0004 * ribs) - seam * 0.0005;

  // The strap round the wrist.
  float onStrap = gtEdge(gtBox(vec2(u + 0.013, 0.0), vec2(0.0085, 1.0), 0.0015));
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
    .replace("#include <begin_vertex>", "#include <begin_vertex>\nvGtRest = position;");
  shader.fragmentShader = shader.fragmentShader
    .replace("#include <common>", `#include <common>\n${PARS}`)
    .replace("#include <map_fragment>", "#include <map_fragment>\ndiffuseColor.rgb = gtGlove(diffuseColor.rgb);")
    .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, gtGloveRough, gtGloveOn);")
    // Cloth hides the skin's own relief.
    .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>
normal = normalize(mix(normal, nonPerturbedNormal, gtGloveOn));
normal = gtGloveNormal(-vViewPosition, normal, faceDirection);`);
}
