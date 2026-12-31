// Measures the hitboxes of the two bodies without their clothes and of the robot, and writes src/game/hitbox-fits.json.
//
//   node scripts/characters/measure-hitboxes.mjs [folder]
//
// The folder holds gt_m_body.glb and gt_f_body.glb, the forms that scripts/blender/make_base_clothes.py leaves
// beside the .blend files. Run it after that script when a body itself has changed, not after a change of clothes, and
// after scripts/blender/make_robot.py.
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { GLTFLoader } from "three/addons/loaders/GLTFLoader.js";
import { closeLoader, loadModule } from "../load-module.mjs";

const folder = process.argv[2] ?? "D:/claude/greytrace-assets/blender/bodies/forms";
const { measureHitboxes } = await loadModule("/src/game/hitboxes.ts");
const bodies = [];
const robot = fileURLToPath(new URL("../../public/assets/models/character/robot", import.meta.url));
for (const [name, from] of [["gt_m_body", folder], ["gt_f_body", folder], ["gt_robot", robot]]) {
  const file = readFileSync(join(from, `${name}.glb`));
  const { scene } = await new Promise((resolve, reject) => new GLTFLoader().parse(Uint8Array.from(file).buffer, "", resolve, reject));
  const shapes = measureHitboxes(scene);
  if (shapes.length < 20) throw new Error(`${name}: only ${shapes.length} shapes`);
  bodies.push(`  "${name}": [\n${shapes.map((shape) => `    ${JSON.stringify(shape)}`).join(",\n")}\n  ]`);
  console.log(`${name}: ${shapes.length} shapes`);
}
writeFileSync(fileURLToPath(new URL("../../src/game/hitbox-fits.json", import.meta.url)), `{\n${bodies.join(",\n")}\n}\n`);
await closeLoader();
