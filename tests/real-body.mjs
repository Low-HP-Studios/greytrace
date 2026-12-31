import { readFileSync } from "node:fs";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";

/** A body without its pictures, which Node cannot read. */
export function loadBody(file) {
  const glb = readFileSync(new URL(`../public/assets/models/character/base/${file}`, import.meta.url));
  const length = glb.readUInt32LE(12);
  const json = JSON.parse(glb.toString("utf8", 20, 20 + length));
  for (const key of ["materials", "textures", "images", "samplers", "extensionsUsed", "extensionsRequired"]) delete json[key];
  for (const { primitives } of json.meshes) for (const primitive of primitives) delete primitive.material;
  let text = JSON.stringify(json);
  while (text.length % 4) text += " ";
  const head = Buffer.from(glb.subarray(0, 20));
  const rest = glb.subarray(20 + length);
  head.writeUInt32LE(20 + text.length + rest.length, 8);
  head.writeUInt32LE(text.length, 12);
  const all = Uint8Array.from(Buffer.concat([head, Buffer.from(text), rest]));
  return new Promise((resolve, reject) => new GLTFLoader().parse(all.buffer, "", ({ scene }) => resolve(scene), reject));
}

export const BODIES = { male: "gt_m_body_noedge.glb", female: "gt_f_body_swat.glb", robot: "../robot/gt_robot.glb" };
