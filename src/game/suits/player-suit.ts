import * as THREE from "three";
import type { GloveUniforms } from "../scene/runtime/gloves";
import { PLAIN_GLOVES } from "../scene/runtime/gloves";
import { getOutfit, getSuitColors, getSuitPattern, type SuitChoice } from "./catalog";
import { HairMesh } from "./hair-mesh";
import type { OutfitMeshes } from "./outfit-meshes";
import { restJoint } from "./rest-pose";
import { COLLAR_SLOPE, SUIT_PARTS, type SuitUniforms } from "./suit-shader";

/** By GLB material name; the head keeps its skin. */
const PART_OF_MATERIAL: Record<string, number> = {
  cloth_base_top: SUIT_PARTS.jersey,
  skin_arms: SUIT_PARTS.sleeves,
  skin_hands: SUIT_PARTS.sleeves,
  cloth_base_bottom: SUIT_PARTS.shorts,
  skin_legs: SUIT_PARTS.leggings,
  skin_feet: SUIT_PARTS.shoes,
  outfit: SUIT_PARTS.outfit,
};

const SHIFT = "gtSuitShift";
const NORMAL = "gtSuitNormal";

/** The suit of one body: the values its materials share, changed in place, the meshes of the outfits, and the hair. */
export class PlayerSuit {
  private readonly shared: Omit<SuitUniforms, "gtSuitPart">;
  /** The latest pick: an older one that is still loading is dropped. */
  private pick = 0;
  /** Metres the gun on the back hangs further out over what is worn now (weapon-visuals.ts). */
  backRoom = 0;
  /** What is worn has a shape of its own over the body, not only paint. */
  shaped = false;

  constructor(
    meshes: readonly THREE.SkinnedMesh[],
    private readonly gloves: GloveUniforms | null,
    private readonly outfits: OutfitMeshes,
    readonly hair: HairMesh | null = null,
  ) {
    const { skeleton } = meshes[0];
    const arm = ["leftarm", "leftforearm", "lefthand"].map((name) => restJoint(skeleton, name));
    const leg = ["leftupleg", "leftleg", "leftfoot", "lefttoebase"].map((name) => restJoint(skeleton, name));
    const along = arm[2].clone().sub(arm[0]).normalize();
    const ends = new THREE.Vector4(0, Infinity, 0, Infinity);
    const at = new THREE.Vector3();
    const leggings = meshes.find(({ material }) => PART_OF_MATERIAL[(material as THREE.Material).name] === SUIT_PARTS.leggings);
    for (const { geometry, material } of meshes) {
      const part = PART_OF_MATERIAL[(material as THREE.Material).name];
      if (part === SUIT_PARTS.shoes && leggings) shapeShoes(geometry, leggings.geometry, skeleton);
      if (part !== SUIT_PARTS.jersey && part !== SUIT_PARTS.shorts) continue;
      const position = geometry.getAttribute("position");
      for (let i = 0; i < position.count; i++) {
        at.fromBufferAttribute(position, i);
        if (part === SUIT_PARTS.shorts) {
          ends.w = Math.min(ends.w, at.y);
          continue;
        }
        ends.x = Math.max(ends.x, at.y + COLLAR_SLOPE * at.z);
        ends.y = Math.min(ends.y, at.y);
        if (at.y > arm[0].y - 0.17) ends.z = Math.max(ends.z, at.sub(arm[0]).dot(along));
      }
    }
    this.shared = {
      gtSuitPattern: { value: -1 },
      gtSuitColor: { value: Array.from({ length: 6 }, () => new THREE.Color()) },
      gtSuitArm: { value: arm },
      gtSuitLeg: { value: leg },
      gtSuitTrunk: { value: new THREE.Vector2(restJoint(skeleton, "neck").y, restJoint(skeleton, "spine2").y) },
      gtSuitEnds: { value: ends },
    };
  }

  uniformsFor(material: THREE.Material): SuitUniforms {
    return { ...this.shared, gtSuitPart: { value: PART_OF_MATERIAL[material.name] ?? SUIT_PARTS.none } };
  }

  /**
   * The only way to change clothes and hair. The T-shirt and the fitted suit show from
   * the next frame on. An outfit is loaded first and until then the old clothes
   * stay on, the colours too; if a file is missing the fitted suit takes its
   * place, and the next pick tries again. The same goes for the hair, by itself:
   * neither waits for the file of the other. Without its file hair is only the paint
   * on the scalp. Nothing is ever compiled. `gl` gets the outfit's picture ahead of
   * the change, so no frame has to wait for it. Resolves to whether every file was
   * there, once both are on.
   */
  async wear(suit: SuitChoice, gl?: THREE.WebGLRenderer): Promise<boolean> {
    const { clothes, hair } = this.wearApart(suit, gl);
    return (await clothes) && hair;
  }

  /** `wear` for someone who does not want to wait for both. */
  wearApart(suit: SuitChoice, gl?: THREE.WebGLRenderer): { clothes: Promise<boolean>; hair: Promise<boolean> } {
    const pick = ++this.pick;
    return { clothes: this.wearClothes(suit, pick, gl), hair: this.wearHair(suit, pick) };
  }

  private async wearClothes(suit: SuitChoice, pick: number, gl?: THREE.WebGLRenderer): Promise<boolean> {
    const outfit = getOutfit(suit.outfit);
    const shape = outfit.files ? await this.outfits.load(outfit, gl) : null;
    if (pick === this.pick) {
      this.outfits.show(shape, suit.hat);
      // Only a hat that is really there presses the hair flat.
      this.hair?.wearHat(shape && suit.hat ? outfit.files : null);
      this.backRoom = shape ? outfit.backRoom : 0;
      this.shaped = shape !== null;
      this.paint(suit);
    }
    return shape !== null || !outfit.files;
  }

  private async wearHair({ hair, hairColor }: SuitChoice, pick: number): Promise<boolean> {
    const { hair: mesh } = this;
    if (!mesh) return true;
    // A body that has just come is not bald while its first locks load.
    if (!mesh.started) mesh.show(null, hair, hairColor);
    const locks = await mesh.load(hair);
    if (pick === this.pick) mesh.show(locks, hair, hairColor);
    return locks !== null || !HairMesh.needsFile(hair);
  }

  dispose(): void {
    this.pick += 1;
    this.outfits.dispose();
    this.hair?.dispose();
  }

  private paint({ outfit, pattern, color }: SuitChoice): void {
    const shader = outfit === "none" ? -1 : getSuitPattern(pattern).shader;
    this.shared.gtSuitPattern.value = shader;
    const colors = getSuitColors(color);
    [colors.main, colors.tone, colors.panel, colors.trim, colors.accent, colors.sole]
      .forEach((hex, i) => this.shared.gtSuitColor.value[i].set(hex));
    const { gloves } = this;
    if (!gloves) return;
    if (shader < 0) {
      for (const [key, value] of Object.entries(PLAIN_GLOVES)) gloves[key as keyof typeof PLAIN_GLOVES].value.copy(value);
      return;
    }
    gloves.gtGloveFabric.value.set(colors.panel);
    gloves.gtGlovePanel.value.set(colors.main);
    gloves.gtGloveRubber.value.set(colors.trim);
    gloves.gtGloveLeather.value.set(colors.trim).lerp(gloves.gtGloveFabric.value, 0.5);
    gloves.gtGloveStrap.value.set(colors.trim);
  }
}

/** Metres: thickness of the leather, height of the sole, and how far in from the edge the toe cap rounds off. */
const LEATHER = 0.004;
const SOLE = 0.020;
const CAP = 0.030;
/** How far a toe may reach forward or sideways to the shoe's edge. */
const STRETCH = 0.018;

type Point = { x: number; z: number };

/** The outline round some points of the ground, counter-clockwise. */
function outlineOf(points: Point[]): Point[] {
  const sorted = [...points].sort((a, b) => a.x - b.x || a.z - b.z);
  const half = (from: Point[]) => {
    const chain: Point[] = [];
    for (const p of from) {
      while (chain.length > 1) {
        const [a, b] = chain.slice(-2);
        if ((b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x) > 0) break;
        chain.pop();
      }
      chain.push(p);
    }
    return chain.slice(0, -1);
  };
  return [...half(sorted), ...half(sorted.reverse())];
}

/** How far inside an outline a point lies (below 0: outside), and which way is out. */
function insideOf(outline: Point[], x: number, z: number) {
  let depth = Infinity;
  let outX = 0;
  let outZ = 0;
  let weight = 0;
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i];
    const b = outline[(i + 1) % outline.length];
    const length = Math.hypot(b.x - a.x, b.z - a.z);
    const nx = (b.z - a.z) / length;
    const nz = -(b.x - a.x) / length;
    const d = (a.x - x) * nx + (a.z - z) * nz;
    depth = Math.min(depth, d);
    // The nearer edges share the direction, so it turns smoothly round a corner.
    const w = length * Math.exp(-Math.max(d, 0) / 0.004);
    outX += nx * w;
    outZ += nz * w;
    weight += w;
  }
  return { depth, outX: outX / weight, outZ: outZ / weight };
}

/**
 * Bare toes under paint look like socks at best. For each point of the foot
 * this finds its place on a shoe: the toes are spread to one outline and lie
 * under one toe cap, the rest gets the thickness of the leather. The mesh keeps
 * its points, triangles and weights; the shader moves them only while a suit is
 * worn, and the shadow keeps the foot. `leg` is the mesh the foot is joined to.
 */
function shapeShoes(geometry: THREE.BufferGeometry, leg: THREE.BufferGeometry, skeleton: THREE.Skeleton): void {
  if (geometry.getAttribute(SHIFT)) return;
  const position = geometry.getAttribute("position");
  const normal = geometry.getAttribute("normal");
  const ankle = restJoint(skeleton, "leftfoot");
  const front = ankle.z + 0.06;
  const at = new THREE.Vector3();
  const place = (point: THREE.Vector3) => point.toArray().map((v) => Math.round(v * 5000)).join();
  const onLeg = new Set<string>();
  const legPosition = leg.getAttribute("position");
  for (let i = 0; i < legPosition.count; i++) onLeg.add(place(at.fromBufferAttribute(legPosition, i)));

  const joint: THREE.Vector3[] = [];
  const sole: Point[] = [];
  let ground = Infinity;
  let toe = -Infinity;
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i);
    if (onLeg.has(place(at))) joint.push(at.clone());
    ground = Math.min(ground, at.y);
    toe = Math.max(toe, at.z);
    if (at.x > 0 && at.z > front) sole.push({ x: at.x, z: at.z });
  }
  const outline = outlineOf(sole);
  // Height of the foot along its length, closed over the gaps and smoothed.
  const STEPS = 24;
  const tops = Array.from({ length: STEPS + 1 }, () => 0);
  for (let i = 0; i < position.count; i++) {
    at.fromBufferAttribute(position, i);
    for (let k = 0; k <= STEPS; k++) {
      if (Math.abs(at.z - THREE.MathUtils.lerp(front, toe, k / STEPS)) < 0.012) tops[k] = Math.max(tops[k], at.y - ground);
    }
  }
  const topAt = (z: number) => {
    let sum = 0;
    let weight = 0;
    for (let k = 0; k <= STEPS; k++) {
      const w = Math.exp(-(((z - THREE.MathUtils.lerp(front, toe, k / STEPS)) / 0.014) ** 2));
      sum += tops[k] * w;
      weight += w;
    }
    return weight > 1e-9 ? sum / weight : tops[STEPS];
  };
  const capAt = (x: number, z: number) => {
    const inside = THREE.MathUtils.clamp((insideOf(outline, x, z).depth + LEATHER) / CAP, 0, 1);
    return SOLE + Math.max(topAt(z) + LEATHER - SOLE, 0.004) * Math.sqrt(1 - (1 - inside) ** 2);
  };

  const shift = new Float32Array(position.count * 3);
  const normals = new Float32Array(position.count * 3);
  const from = new THREE.Vector3();
  const to = new THREE.Vector3();
  const own = new THREE.Vector3();
  const out = new THREE.Vector3();
  for (let i = 0; i < position.count; i++) {
    from.fromBufferAttribute(position, i);
    own.fromBufferAttribute(normal, i);
    const side = from.x < 0 ? -1 : 1;
    let seam = Infinity;
    for (const point of joint) seam = Math.min(seam, point.distanceTo(from));
    from.x *= side;
    own.x *= side;

    // Out to the edge of the shoe, the way this point of the toe looks.
    const flat = Math.hypot(own.x, own.z);
    let x = from.x;
    let z = from.z;
    let edge = insideOf(outline, x, z);
    const reach = Math.min(Math.max(edge.depth, 0) + LEATHER, STRETCH) * THREE.MathUtils.smoothstep(flat, 0.15, 0.6);
    if (flat > 1e-3) {
      x += (own.x / flat) * reach;
      z += (own.z / flat) * reach;
    }
    edge = insideOf(outline, x, z);
    // What is close to the edge now goes onto it, and nothing past it.
    const left = edge.depth + LEATHER;
    const pull = left * (1 - THREE.MathUtils.smoothstep(left, 0.005, 0.013));
    x += edge.outX * pull;
    z += edge.outZ * pull;
    edge = insideOf(outline, x, z);
    const upper = from.y - ground > 0.42 * topAt(from.z);
    const height = capAt(x, z);
    to.set(x, upper ? ground + height : ground, z);
    const e = 0.002;
    const wall = 1 - THREE.MathUtils.smoothstep(edge.depth + LEATHER, 0.0, 0.006);
    out.set(capAt(x - e, z) - capAt(x + e, z), 2 * e, capAt(x, z - e) - capAt(x, z + e)).normalize();
    if (!upper) out.set(0, -1, 0);
    out.lerp(new THREE.Vector3(edge.outX, 0, edge.outZ).normalize(), upper ? wall * 0.6 : wall);

    // The front of the foot takes the shoe's shape, the heel and the ankle only its thickness.
    const share = THREE.MathUtils.smoothstep(from.z, front, front + 0.045);
    const thick = LEATHER * THREE.MathUtils.smoothstep(seam, 0.001, 0.014);
    to.lerpVectors(from.clone().addScaledVector(own, thick), to, share);
    to.y = Math.max(to.y, ground);
    out.lerpVectors(own, out, share).normalize();
    shift.set([(to.x - from.x) * side, to.y - from.y, to.z - from.z], i * 3);
    normals.set([out.x * side, out.y, out.z], i * 3);
  }
  geometry.setAttribute(SHIFT, new THREE.BufferAttribute(shift, 3));
  geometry.setAttribute(NORMAL, new THREE.BufferAttribute(normals, 3));
}
