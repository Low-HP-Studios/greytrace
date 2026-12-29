import * as THREE from "three";
import { getMeshLevels, setMeshLevels } from "./character-mesh-lod";

/**
 * A body as one mesh, for the dummies and bots on a phone. Their seven parts
 * share a skeleton, one set of pictures for the skin and one for the cloth, and
 * differ only in colour and roughness: drawn apart, 21 dummies were 147 of 209
 * draws. Here the part is a number on each point, and one material looks up what
 * the seven had. The picture is the same; a PC keeps the parts.
 */

/** What one part had in a material of its own. */
export type PartLook = {
  color: THREE.Color;
  /** With the skin's own colours and roughness; else plain fabric. */
  isSkin: boolean;
  /** Its relief is that of the cloth. */
  isCloth: boolean;
  roughness: number;
  /** How strong its relief is. */
  relief: number;
};

/** The player's body has the same shapes, and more on some of them (clothes, gloves): that stays out. */
const ATTRIBUTES = ["position", "normal", "uv", "color", "skinIndex", "skinWeight"];

const joinedByFirst = new WeakMap<THREE.BufferGeometry, THREE.BufferGeometry>();

function joinGeometries(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const joined = new THREE.BufferGeometry();
  const total = parts.reduce((sum, part) => sum + part.getAttribute("position").count, 0);
  for (const name of ATTRIBUTES) {
    const first = parts[0].getAttribute(name) as THREE.BufferAttribute;
    const Values = first.array.constructor as new (length: number) => THREE.TypedArray;
    const values = new Values(total * first.itemSize);
    let at = 0;
    for (const part of parts) {
      const from = part.getAttribute(name) as THREE.BufferAttribute;
      values.set(from.array, at);
      at += from.array.length;
    }
    joined.setAttribute(name, new THREE.BufferAttribute(values, first.itemSize, first.normalized));
  }
  const numbers = new Uint8Array(total);
  const index: number[] = [];
  let points = 0;
  parts.forEach((part, number) => {
    const { count } = part.getAttribute("position");
    numbers.fill(number, points, points + count);
    const own = part.getIndex();
    for (let i = 0; i < (own?.count ?? count); i += 1) index.push(points + (own ? own.getX(i) : i));
    points += count;
  });
  joined.setAttribute("bodyPart", new THREE.BufferAttribute(numbers, 1));
  joined.setIndex(index);
  return joined;
}

/** Can they be one mesh? The same attributes, plain ones, and the same bones. */
function fitTogether(meshes: readonly THREE.SkinnedMesh[]): boolean {
  const kindOf = (geometry: THREE.BufferGeometry, name: string) => {
    const attribute = geometry.attributes[name];
    return attribute instanceof THREE.BufferAttribute ? `${attribute.itemSize} ${attribute.normalized} ${attribute.array.constructor.name}` : null;
  };
  const [{ geometry, skeleton }] = meshes;
  const kinds = ATTRIBUTES.map((name) => kindOf(geometry, name));
  return kinds.every((kind) => kind !== null) && meshes.every((mesh) =>
    getMeshLevels(mesh.geometry).every((level) => ATTRIBUTES.every((name, i) => kindOf(level, name) === kinds[i])) &&
    mesh.skeleton.bones.length === skeleton.bones.length && mesh.skeleton.bones.every((bone, i) => bone === skeleton.bones[i]));
}

/**
 * Puts one mesh in the place of all skinned meshes of `model`, near and far
 * ones, and returns it; null when they do not fit together, and nothing changed.
 * It is the first of them with another shape, so its name still says which body it is.
 */
export function joinBody(model: THREE.Object3D, material: THREE.Material): THREE.SkinnedMesh | null {
  const meshes: THREE.SkinnedMesh[] = [];
  model.traverse((child) => {
    if ((child as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(child as THREE.SkinnedMesh);
  });
  if (meshes.length < 2 || !fitTogether(meshes)) return null;
  const [body, ...others] = meshes;
  const parts = meshes.map(({ geometry }) => getMeshLevels(geometry));
  let joined = joinedByFirst.get(body.geometry);
  if (!joined) {
    const count = Math.min(...parts.map((levels) => levels.length));
    const levels = Array.from({ length: count }, (_, level) => joinGeometries(parts.map((part) => part[level])));
    [joined] = levels;
    joinedByFirst.set(body.geometry, joined);
    setMeshLevels(levels);
  }
  body.geometry = joined;
  body.material = material;
  for (const mesh of others) mesh.removeFromParent();
  return body;
}

const replace = (chunk: string, from: string, to: string) => {
  if (!chunk.includes(from)) throw new Error(`three's shader has changed: no "${from}"`);
  return chunk.replace(from, to);
};
const { ShaderChunk } = THREE;

/**
 * The material of a joined body. `skin` is that of a part with all pictures of the skin, `clothRelief` the cloth's
 * normal picture. `looks` is read at every draw, one for each part in the order of the meshes: a colour is changed in it.
 */
export function createJoinedMaterial(
  skin: THREE.MeshStandardMaterial,
  clothRelief: THREE.Texture,
  looks: readonly PartLook[],
): THREE.MeshStandardMaterial {
  const material = skin.clone();
  const uniforms = {
    partColor: { value: looks.map(({ color }) => color) },
    /** Skin or fabric, roughness, relief, cloth or skin's relief. */
    partLook: { value: looks.map(({ isSkin, isCloth, roughness, relief }) => new THREE.Vector4(isSkin ? 1 : 0, roughness, relief, isCloth ? 1 : 0)) },
    clothRelief: { value: clothRelief },
  };
  const count = looks.length;
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = replace(
      replace(shader.vertexShader, "#include <common>", `#include <common>
attribute float bodyPart;
uniform vec3 partColor[${count}];
uniform vec4 partLook[${count}];
flat varying vec3 vPartColor;
flat varying vec4 vPartLook;`),
      "#include <uv_vertex>",
      `#include <uv_vertex>
int part = int(bodyPart + 0.5);
vPartColor = partColor[part];
vPartLook = partLook[part];`,
    );
    const swaps: Array<[string, string]> = [
      ["#include <common>", `#include <common>
uniform sampler2D clothRelief;
flat varying vec3 vPartColor;
flat varying vec4 vPartLook;`],
      ["#include <map_fragment>", `diffuseColor.rgb *= vPartColor;
if (vPartLook.x > 0.5) {
${ShaderChunk.map_fragment}
}`],
      ["#include <roughnessmap_fragment>", `${ShaderChunk.roughnessmap_fragment}
if (vPartLook.x < 0.5) roughnessFactor = vPartLook.y;`],
      ["#include <metalnessmap_fragment>", `${ShaderChunk.metalnessmap_fragment}
if (vPartLook.x < 0.5) metalnessFactor = 0.0;`],
      ["#include <normal_fragment_maps>", replace(
        replace(ShaderChunk.normal_fragment_maps, "vec3 mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;",
          `vec3 mapN;
if (vPartLook.w > 0.5) mapN = texture2D( clothRelief, vNormalMapUv ).xyz * 2.0 - 1.0;
else mapN = texture2D( normalMap, vNormalMapUv ).xyz * 2.0 - 1.0;`),
        "mapN.xy *= normalScale;",
        "mapN.xy *= normalScale * vPartLook.z;",
      )],
      ["#include <aomap_fragment>", replace(ShaderChunk.aomap_fragment, "* aoMapIntensity + 1.0;", "* aoMapIntensity * (1.0 - vPartLook.w) + 1.0;")],
    ];
    for (const [from, to] of swaps) shader.fragmentShader = replace(shader.fragmentShader, from, to);
  };
  material.customProgramCacheKey = () => `joined-body ${count}`;
  return material;
}
