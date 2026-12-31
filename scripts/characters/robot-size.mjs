// How large the robot is to hit beside the man's body it took the place of: from 24 sides, in four poses, with all three meshes.
//
//   node scripts/characters/robot-size.mjs [near,lod1,lod2]
//
// Shots meet what is drawn, so the shape of the robot is a rule of the game: keep every number within 5% (see "The robot"
// in scripts/blender/README.md). About half a minute for each mesh and the man.
import { closeLoader } from "../load-module.mjs";
import { measureSize, SIZE_POSES } from "../../tests/target-size.mjs";

const robot = (level) => ({ file: `../robot/gt_robot${level === "near" ? "" : `_${level}`}.glb`, id: "m-noedge" });
const levels = (process.argv[2] ?? "near,lod1,lod2").split(",");
for (const pose of Object.keys(SIZE_POSES)) {
  const man = await measureSize({ file: "gt_m_body_noedge.glb", id: "m-noedge" }, pose);
  console.log(`${pose}: the man ${Object.entries(man).map(([zone, size]) => `${zone} ${size.toFixed(0)} cm2`).join(", ")}`);
  for (const level of levels) {
    const size = await measureSize(robot(level), pose);
    console.log(`  ${level.padEnd(5)} ${Object.keys(size).map((zone) => `${zone} ${((size[zone] / man[zone] - 1) * 100).toFixed(1)}%`).join("  ")}`);
  }
}
await closeLoader();
