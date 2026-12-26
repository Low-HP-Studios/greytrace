import type * as THREE from "three";
import { FINISH_NOISE_GLSL } from "../weapons/finishes/finish-shader";

/**
 * The range suit, painted over the bare body: a zipped jacket, trousers with
 * quilted knees, and shoes. The cut (seams, panels, cuffs, soles) is the same
 * for every suit; a pattern only lays its second tone over the main cloth.
 *
 * Everything is worked out in the rest pose from where a point lies between
 * the bones, in metres, the right side mirrored. A pattern is a drawing in
 * space, not on a flat sheet, so it runs over seams and round limbs without
 * stretching. A suit is a set of uniform values: changing it compiles nothing.
 */

/** Jersey and shorts hang over a close base layer: its sleeves and its leggings. `outfit`: clothes with a shape of their own. */
export const SUIT_PARTS = { none: 0, jersey: 1, sleeves: 2, shorts: 3, leggings: 4, shoes: 5, outfit: 6 } as const;

/**
 * The parts that share a compiled program: a program holds the code of its own
 * parts only, or each would take three times as long to build as the plain body.
 */
const PROGRAMS: ReadonlyArray<readonly number[]> = [
  [SUIT_PARTS.none, SUIT_PARTS.leggings, SUIT_PARTS.shoes],
  [SUIT_PARTS.jersey, SUIT_PARTS.shorts],
  [SUIT_PARTS.sleeves],
  [SUIT_PARTS.outfit],
];

export function suitProgramOf(part: number): number {
  return PROGRAMS.findIndex((parts) => parts.includes(part));
}

/**
 * `gsIs(part)`: false for the compiler already where the program does not hold
 * the part. `GT_OUTFIT` is set in the program of the clothes with a shape, `GT_FOLDS` where
 * the normal picture holds folds of cloth and not the relief of skin.
 */
export function suitPartsGlsl(program: number): string {
  const bits = PROGRAMS[program].reduce((sum, part) => sum | (1 << part), 0);
  const outfit = PROGRAMS[program].includes(SUIT_PARTS.outfit) ? "#define GT_OUTFIT\n" : "";
  const folds = PROGRAMS[program].some((part) => part === SUIT_PARTS.outfit || part === SUIT_PARTS.jersey) ? "#define GT_FOLDS\n" : "";
  return `${outfit}${folds}#define gsIs(part) (((${bits} >> part) & 1) == 1 && gtSuitPart == part)`;
}

/** The collar is lower in front: its edge is level in y + this times z. */
export const COLLAR_SLOPE = 0.4;

export type SuitUniforms = {
  /** The pattern (catalog.ts); below 0 nothing is painted. */
  gtSuitPattern: { value: number };
  /** Main, tone, panel, trim, accent, sole. */
  gtSuitColor: { value: THREE.Color[] };
  /** Left arm: shoulder, elbow, wrist. Left leg: hip, knee, ankle, ball of the foot. */
  gtSuitArm: { value: THREE.Vector3[] };
  gtSuitLeg: { value: THREE.Vector3[] };
  /** Heights of the neck and chest joints. */
  gtSuitTrunk: { value: THREE.Vector2 };
  /** Where the loose clothes end: collar and lower hem of the jersey, its sleeve (metres from the shoulder), the shorts' legs. */
  gtSuitEnds: { value: THREE.Vector4 };
  /** Which clothes this material wears (SUIT_PARTS). */
  gtSuitPart: { value: number };
};

export const SUIT_VERTEX_PARS = /* glsl */ `
attribute vec3 gtSuitShift;
attribute vec3 gtSuitNormal;
#ifdef GT_OUTFIT
attribute float gtZone;
varying float vGtZone;
#endif
uniform int gtSuitPattern, gtSuitPart;`;
/** A shoe closes over the toes: player-suit.ts works out where each point of the foot goes. */
export const SUIT_VERTEX_NORMAL = /* glsl */ `
bool gtShod = gtSuitPattern >= 0 && gtSuitPart == ${SUIT_PARTS.shoes};
if (gtShod) objectNormal = gtSuitNormal;`;
export const SUIT_VERTEX = /* glsl */ `
if (gtShod) transformed += gtSuitShift;
#ifdef GT_OUTFIT
vGtZone = gtZone;
#endif`;

export const SUIT_GLSL = /* glsl */ `
${FINISH_NOISE_GLSL}
uniform int gtSuitPattern, gtSuitPart;
uniform vec3 gtSuitColor[6], gtSuitArm[3], gtSuitLeg[4];
uniform vec2 gtSuitTrunk;
uniform vec4 gtSuitEnds;
#ifdef GT_OUTFIT
varying float vGtZone;
#endif

// Edges and lines in metres, as sharp as a pixel allows.
float gsIn(float d) { return clamp(0.5 - d / gtPixel, 0.0, 1.0); }
float gsLine(float d, float halfWidth) {
  return clamp(0.5 - (abs(d) - halfWidth) / gtPixel, 0.0, 1.0) * min(1.0, 2.0 * halfWidth / gtPixel);
}

// The distance along the cloth to where a plane cuts it, from the distance to the plane: a plane that
// meets the body at a flat angle would draw a line many times too wide.
float gsAlong(float d, vec3 plane) {
  float into = dot(plane, normalize(vGtRestNormal * vec3(sign(vGtRest.x), 1.0, 1.0)));
  return d / sqrt(max(dot(plane, plane) - into * into, 0.06));
}

// The cloth being cut: colour, how much of it is the main cloth that carries the pattern, seams, relief.
vec3 gsColor;
float gsCloth, gsSeam, gsStitch, gsRelief, gsRough;

// Sews another cloth on where d is below 0, with a seam and a line of stitches inside its edge.
void gsPanel(float d, float where, vec3 color, float raised) {
  float on = gsIn(d) * where;
  gsColor = mix(gsColor, color, on);
  gsCloth *= 1.0 - on;
  gsRelief = mix(gsRelief, raised, on);
  float inside = where * step(d, 0.004);
  gsSeam = max(gsSeam * (1.0 - on), gsLine(d, 0.0008) * where);
  gsStitch = max(gsStitch * (1.0 - on), gsLine(d + 0.0042, 0.0004) * inside);
}

// How much of the second tone the pattern lays here, and its thin accent line.
vec2 gsPattern(vec3 p, vec3 q) {
  if (gtSuitPattern == 1) {
    // Two raked bands and a line, round the chest, the sleeves and the thighs.
    float s = q.x;
    float bands = max(gsIn(abs(s) - 0.030), gsIn(abs(s + 0.058) - 0.011));
    return vec2(bands, gsLine(s - 0.041, 0.0022));
  }
  if (gtSuitPattern == 3) {
    // Stripes that change direction and width from one patch to the next.
    vec3 c = vGtRest * vec3(1.0, 1.0, 0.8);
    float a = dot(c, vec3(0.80, 0.52, 0.30)), b = dot(c, vec3(-0.45, 0.78, 0.44)), e = dot(c, vec3(0.30, -0.62, 0.72));
    float k = mod(floor(a * 5.2 + 0.3) + 2.0 * floor(b * 4.1 + 0.6) + 3.0 * floor(e * 3.7), 4.0);
    float s = k < 0.5 ? b * 15.0 : k < 1.5 ? a * 11.0 : k < 2.5 ? (a + b) * 9.0 : e * 13.0;
    float f = abs(fract(s) - 0.5) / 13.0;
    return vec2(gsIn(0.25 / 13.0 - f), 0.0);
  }
  return vec2(0.0);
}

vec3 gtSuit(vec3 skin) {
  // Slow noise first: its gradient must not sit in a branch.
  float depth = 0.0;
  if (gtSuitPattern == 2) depth = (finNoise(vGtRest / 0.115 + 3.0) * 0.76 + finNoise(vGtRest / 0.048 + 11.0) * 0.24) * 15.0;
  float depthStep = max(fwidth(depth), 1e-5);
  if (gtSuitPattern < 0 || gsIs(${SUIT_PARTS.none})) return skin;

  vec3 p = vec3(abs(vGtRest.x), vGtRest.yz);
  vec3 main = gtSuitColor[0], tone = gtSuitColor[1], panel = gtSuitColor[2], trim = gtSuitColor[3], accent = gtSuitColor[4], sole = gtSuitColor[5];
  gsColor = main;
  gsCloth = 1.0;
  gsSeam = gsStitch = gsRelief = 0.0;
  gsRough = 0.86;
  float piping = 0.0, ribs = 0.0, folds = 0.0, dark = 0.0;
  vec3 run = p.yxz; // along the limb first, for folds and ribs
  vec3 q = p;       // where the bands sit
  float near = 1.0 - smoothstep(0.0006, 0.0022, gtPixel);

#ifdef GT_OUTFIT
  // The mesh says what each part is made of: 0 main (the only one with the pattern), 1 panel, 2 trim,
  // 3 accent, 4 sole, 5 tone, 6 ribbing, 7 the inside of a sleeve or hem. Its seams and folds are real.
  int zone = int(vGtZone + 0.5);
  gsColor = zone == 0 ? main : zone == 1 ? panel : zone == 2 ? trim : zone == 3 ? accent : zone == 4 ? sole : zone == 5 ? tone
    : zone == 6 ? mix(panel, tone, 0.12) : trim * 0.5;
  gsCloth = zone == 0 ? 1.0 : 0.0;
  gsRough = zone == 4 ? 0.7 : zone == 2 ? 0.75 : 0.92;
  // The bands run round the chest, as on the jersey.
  q.x = (p.y - gtSuitTrunk.y) - 0.42 * vGtRest.x + 0.012;
#endif

  if (gsIs(${SUIT_PARTS.jersey}) || gsIs(${SUIT_PARTS.sleeves})) {
    vec3 along = gtSuitArm[2] - gtSuitArm[0];
    float wrist = length(along);
    along /= wrist;
    vec3 a = p - gtSuitArm[0];
    float u = dot(a, along);
    float elbow = dot(gtSuitArm[1] - gtSuitArm[0], along);
    float up = dot(a, normalize(vec3(-along.y, along.x, 0.0)));
    float fore = a.z - u * along.z;

    if (gsIs(${SUIT_PARTS.jersey})) {
      float neck = gtSuitTrunk.x, top = gtSuitEnds.x, bottom = gtSuitEnds.y;
      // The sleeve is set in along a slanted seam from the collar to the armpit.
      vec2 armpit = vec2(gtSuitArm[0].x - 0.046, gtSuitArm[0].y - 0.150), throat = vec2(0.060, neck + 0.01);
      vec2 cut = normalize(armpit - throat);
      float seam = dot(p.xy - throat, vec2(-cut.y, cut.x)), down = dot(p.xy - throat, cut);
      // Under the armpit it turns to the back, or a wide hip would count as sleeve again.
      float sleeve = -gtBoth(-seam, armpit.y - 0.050 - p.y, 0.030);
      float onSleeve = gsIn(-sleeve), onTrunk = 1.0 - onSleeve;

      // Side panels, cut in at the waist.
      float flank = abs(p.z + 0.034) - mix(0.028, 0.052, smoothstep(0.0, 0.17, abs(p.y - bottom - 0.15)));
      gsPanel(gtBoth(flank, 0.07 - p.x, 0.01), onTrunk, panel, 0.0);
      // A dark yoke and sleeves in one, with piping along the yoke's lower edge.
      float yoke = gsAlong(gtSuitArm[0].y - 0.086 + 0.26 * p.x - p.y, vec3(0.26, -1.0, 0.0));
      gsPanel(min(yoke, -sleeve), 1.0, panel, 0.0);
      gsSeam = max(gsSeam, gsLine(sleeve, 0.0009));
      piping = gsLine(yoke - 0.0035, 0.0016) * onTrunk;

      // The recoil patch, along the seam in front of the right shoulder.
      float front = gsIn(-0.03 - p.z) * step(vGtRest.x, 0.0);
      float butt = gtBox(vec2(seam - 0.006, down - 0.108), vec2(0.029, 0.052), 0.014);
      gsPanel(butt, front, trim, 0.0012);
      ribs = 0.8 * gsIn(butt) * front;
      piping *= 1.0 - gsIn(butt) * front;

      // Hems, collar and zip.
      float hem = min(p.y - bottom - 0.030, onSleeve < 0.5 ? 1.0 : gtSuitEnds.z - 0.020 - u);
      gsPanel(hem, 1.0, trim, 0.0006);
      ribs = max(ribs * (1.0 - gsIn(hem)), gsIn(hem));
      float collar = gsAlong(top - 0.020 - p.y - ${COLLAR_SLOPE.toFixed(2)} * p.z, vec3(0.0, -1.0, -${COLLAR_SLOPE.toFixed(2)}));
      collar = gtBoth(collar, p.x - 0.088, 0.02);
      gsPanel(collar, 1.0, trim, 0.0010);
      float trimmed = max(gsIn(hem), gsIn(collar));
      piping = max(piping * (1.0 - trimmed), max(gsLine(collar - 0.0022, 0.0013), gsLine(hem - 0.0024, 0.0013) * onSleeve));
      float zipSide = gsIn(-0.02 - p.z);
      gsSeam = max(gsSeam, gsLine(p.x - 0.013, 0.0007) * zipSide);
      gsRelief = mix(gsRelief, 0.0008, gsIn(p.x - 0.013) * zipSide);
      float teeth = gsIn(p.x - 0.0030) * zipSide;
      gsColor = mix(gsColor, trim * mix(0.7, 1.8, near * step(0.5, fract(p.y * 420.0))), teeth);
      gsCloth *= 1.0 - teeth;
      piping *= 1.0 - teeth;

      float gather = exp(-pow((p.y - bottom - 0.10) / 0.07, 2.0)) * smoothstep(0.03, 0.12, p.x) * onTrunk;
      folds = max(gather, 0.8 * exp(-pow(sleeve / 0.05, 2.0)) * gsIn(p.y - gtSuitArm[0].y + 0.03));
      run = mix(vec3(p.y + 0.5 * p.x, p.x, p.z), vec3(u, up, fore), onSleeve);
      q.x = mix((p.y - gtSuitTrunk.y) - 0.42 * vGtRest.x + 0.012, u - 0.10 + 0.35 * up, onSleeve);
    } else if (gsIs(${SUIT_PARTS.sleeves})) {
      // The base layer's sleeve: dark on the inside of the arm, a pad on the elbow, a ribbed cuff under the glove.
      gsPanel(up + 0.014 + 0.10 * abs(fore), 1.0, panel, 0.0);
      float elbowPad = gtBox(vec2(u - elbow - 0.008, up + 0.002), vec2(0.060, 0.030), 0.018);
      gsPanel(elbowPad, gsIn(fore + 0.004), trim, 0.0010);
      ribs = 0.8 * gsIn(elbowPad) * gsIn(fore + 0.004);
      float cuff = wrist - 0.054 - u;
      gsPanel(cuff, 1.0, trim, 0.0010);
      piping = gsLine(cuff - 0.0028, 0.0018);
      ribs = max(ribs * (1.0 - gsIn(cuff)), gsIn(cuff));
      folds = exp(-pow((u - elbow) / 0.055, 2.0));
      run = vec3(u, up, fore);
      q.x = u - elbow - 0.095 + 0.35 * up;
    }
  } else if (!gsIs(${SUIT_PARTS.outfit})) {
    vec3 hip = gtSuitLeg[0], knee = gtSuitLeg[1], ankle = gtSuitLeg[2], ball = gtSuitLeg[3];
    vec2 axis = p.y > knee.y ? mix(knee.xz, hip.xz, (p.y - knee.y) / (hip.y - knee.y)) : mix(ankle.xz, knee.xz, (p.y - ankle.y) / (knee.y - ankle.y));
    vec2 l = p.xz - axis;
    if (gsIs(${SUIT_PARTS.shorts})) {
      float waist = gtSuitEnds.y, bottom = gtSuitEnds.w;
      // A side panel, wider towards the leg's end, piped along its front edge.
      float wide = mix(0.030, 0.018, smoothstep(bottom, waist, p.y));
      gsPanel(abs(l.y + 0.004) - wide, gsIn(-l.x), panel, 0.0);
      piping = gsLine(l.y + 0.004 - wide - 0.0030, 0.0014) * gsIn(-l.x);
      gsPanel(gtBoth(l.x + 0.040, p.y - hip.y + 0.07, 0.03), 1.0, panel, 0.0);
      // Pocket mouths and the fly.
      float pocket = dot(vec2(p.x - 0.085, p.y - waist + 0.045), vec2(0.83, 0.56));
      gsSeam = max(gsSeam, gsLine(pocket, 0.0010) * gsIn(-l.y) * gsIn(abs(p.y - waist + 0.085) - 0.050));
      gsSeam = max(gsSeam, gsLine(p.x, 0.0009) * gsIn(hip.y - 0.09 - p.y));
      float hem = p.y - bottom - 0.020;
      gsPanel(hem, 1.0, trim, 0.0006);
      ribs = gsIn(hem);
      piping = max(piping * (1.0 - ribs), gsLine(hem - 0.0024, 0.0013));
      folds = 0.9 * exp(-pow((p.y - hip.y + 0.07) / 0.05, 2.0));
      q.x = p.y - mix(bottom, waist, 0.42) - 0.35 * l.y;
    } else if (gsIs(${SUIT_PARTS.leggings})) {
      // The base layer's leg: dark round the calf and the inside, a quilted knee, a ribbed cuff over the shoe.
      gsPanel(l.y + 0.004 + 0.22 * abs(l.x), 1.0, panel, 0.0);
      float pad = gtBox(vec2(atan(l.x, l.y) * length(l), p.y - knee.y + 0.004), vec2(0.046, 0.074), 0.024);
      gsPanel(pad, gsIn(-l.y), trim, 0.0016);
      ribs = 0.8 * gsIn(pad) * gsIn(-l.y);
      float cuff = p.y - ankle.y - 0.082;
      gsPanel(cuff, 1.0, trim, 0.0010);
      piping = gsLine(cuff - 0.0028, 0.0018);
      ribs = max(ribs * (1.0 - gsIn(cuff)), gsIn(cuff));
      folds = max(exp(-pow((p.y - knee.y + 0.01) / 0.07, 2.0)) * (1.0 - ribs), 0.8 * exp(-pow((p.y - ankle.y - 0.11) / 0.03, 2.0)));
      q.x = p.y - mix(ankle.y, knee.y, 0.52) - 0.35 * l.y;
    } else if (gsIs(${SUIT_PARTS.shoes})) {
      // Shoe: rubber sole, a bright line, a toe cap, a heel cup, laces.
      gsRough = 0.62;
      gsCloth = 0.0;
      gsColor = panel;
      float t = p.z - ball.z;
      float ridge = p.x - mix(ankle.x, ball.x, (p.z - ankle.z) / (ball.z - ankle.z));
      gsPanel(-t - 0.006 + 0.7 * abs(ridge), 1.0, trim, 0.0010);
      gsPanel(p.z - ankle.z + 0.004 + 0.5 * (p.y - 0.05), 1.0, trim, 0.0010);
      float throatLine = gtBox(vec2(ridge, t + 0.062), vec2(0.019, 0.052), 0.012);
      gsPanel(throatLine, gsIn(0.045 - p.y), trim * 0.7, -0.0006);
      float lace = abs(fract((t - 0.35 * abs(ridge)) / 0.0145) - 0.5) * 0.0145;
      float laces = gsIn(lace - 0.0026) * gsIn(abs(ridge) - 0.0165) * gsIn(abs(t + 0.060) - 0.040) * gsIn(0.045 - p.y);
      gsColor = mix(gsColor, accent, laces);
      gsRelief = mix(gsRelief, 0.0014, laces);
      float edge = p.y - 0.018 - 0.007 * smoothstep(-0.03, -0.13, t);
      float onSole = gsIn(edge);
      piping = gsLine(edge - 0.0022, 0.0016);
      gsColor = mix(gsColor, sole, onSole);
      gsColor = mix(gsColor, sole * 0.45, gsIn(p.y - 0.006));
      gsRelief = mix(gsRelief, 0.0016 - 0.0008 * near * step(0.5, fract(p.z * 130.0)), onSole);
      gsStitch *= 1.0 - onSole;
      gsSeam *= 1.0 - onSole;
    }
  }

  // The pattern, on the main cloth only.
  if (gtSuitPattern == 2) {
    float level = clamp((floor(depth) - 4.0) / 7.0, 0.0, 1.0);
    float major = 1.0 - step(0.5, mod(floor(depth + 0.5), 3.0));
    float line = abs(fract(depth + 0.5) - 0.5) / depthStep * gtPixel;
    // The accent only draws lines on cloth much darker than itself; on pale cloth they are inked.
    vec3 light = vec3(0.21, 0.72, 0.07);
    bool pale = dot(accent, light) < 2.0 * dot(main, light);
    vec3 ink = pale ? mix(tone, panel, 0.35 + 0.65 * major) : mix(tone, accent, major * 0.8);
    vec3 chart = mix(main, tone, pale ? level * 0.45 : level);
    chart = mix(chart, ink, gsLine(line, mix(0.0006, 0.0013, major)) * mix(0.6, 0.95, major));
    gsColor = mix(gsColor, chart, gsCloth);
  } else {
    vec2 laid = gsPattern(p, q) * gsCloth;
    gsColor = mix(gsColor, tone, laid.x);
    gsColor = mix(gsColor, accent, laid.y);
  }
  gsColor = mix(gsColor, accent, piping);

  // Twill, ribs and folds. Each fades before it gets finer than a pixel.
  float thread = (run.x + run.y + run.z) * 2600.0;
  float fine = 1.0 - smoothstep(0.00025, 0.0009, gtPixel);
  gsColor *= 1.0 + 0.10 * fine * sin(thread);
  float wale = sin(run.x * 1050.0);
  float ribbed = ribs * (1.0 - smoothstep(0.0010, 0.0028, gtPixel));
  gsColor *= 1.0 + 0.22 * ribbed * wale;
  gsRelief += 0.0005 * ribbed * wale;
  if (gtPixel < 0.006 && folds > 0.02) {
    float crease = finNoise(run * vec3(62.0, 17.0, 17.0) + 5.0) - 0.5;
    gsRelief += 0.0050 * folds * crease * (1.0 - 0.7 * ribs);
    gsColor *= 1.0 + 0.30 * folds * crease;
  }
  float dash = smoothstep(-0.2, 0.2, sin((p.x + p.y * 1.1 + p.z * 0.9) * 1300.0));
  gsColor = mix(gsColor, gsColor * 1.5 + 0.015, gsStitch * mix(0.5, dash, near));
  gsColor *= 1.0 - 0.6 * gsSeam;
  gsRelief -= 0.0006 * gsSeam;

  gtPaintOn = 1.0;
  gtPaintRough = gsRough;
  gtPaintHeight = gsRelief * (1.0 - smoothstep(0.002, 0.006, gtPixel));
  return gsColor;
}
`;
