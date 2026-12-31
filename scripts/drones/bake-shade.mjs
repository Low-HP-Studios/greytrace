// Works out how open every point of the drone is to what lies around it (the
// soft dark in its corners) and writes drone-shade.ts. Run it after every change
// to the shape in src/game/scene/playground/drone-shape.ts:
//   node scripts/drones/bake-shade.mjs
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as THREE from "three";
import { closeLoader, loadModule } from "../load-module.mjs";

const RAYS = 160;
/** Nothing further away than this darkens a point (metres). */
const REACH = 0.22;

const { createDroneGeometry, DroneBody, shadePlaces } = await loadModule("/src/game/scene/playground/drone-shape.ts");
const warn = console.warn;
console.warn = () => {};
const geometry = createDroneGeometry();
console.warn = warn;
const body = new DroneBody(geometry);
const { places, count } = shadePlaces(geometry);
const at = geometry.getAttribute("position");
const normals = geometry.getAttribute("normal");

const point = new THREE.Vector3();
const normal = new THREE.Vector3();
const side = new THREE.Vector3();
const up = new THREE.Vector3();
const way = new THREE.Vector3();
const hit = { distance: 0, zone: "body", normal: new THREE.Vector3() };
const bytes = new Uint8Array(count);
const done = new Set();
for (let i = 0; i < at.count; i += 1) {
  const place = places[i];
  if (done.has(place)) continue;
  done.add(place);
  normal.fromBufferAttribute(normals, i).normalize();
  // A little into the triangle, off the seam with its neighbours.
  const first = i - (i % 3);
  point.set(0, 0, 0);
  for (let k = 0; k < 3; k += 1) point.addScaledVector(side.fromBufferAttribute(at, first + k), 1 / 3);
  point.lerp(side.fromBufferAttribute(at, i), 0.94).addScaledVector(normal, 0.0015);
  side.set(Math.abs(normal.y) < 0.9 ? 0 : 1, Math.abs(normal.y) < 0.9 ? 1 : 0, 0).cross(normal).normalize();
  up.crossVectors(normal, side);
  let open = 0;
  for (let ray = 0; ray < RAYS; ray += 1) {
    const share = (ray + 0.5) / RAYS;
    const turn = ray * 2.399963;
    const out = Math.sqrt(share);
    way.copy(normal).multiplyScalar(Math.sqrt(1 - share))
      .addScaledVector(side, out * Math.cos(turn)).addScaledVector(up, out * Math.sin(turn)).normalize();
    open += body.raycast(point, way, REACH, hit) ? (hit.distance / REACH) ** 2 : 1;
  }
  bytes[place] = Math.round((open / RAYS) * 255);
}

const letters = Buffer.from(bytes).toString("base64");
const file = fileURLToPath(new URL("../../src/game/scene/playground/drone-shade.ts", import.meta.url));
writeFileSync(file, `/** Made by scripts/drones/bake-shade.mjs: a byte for each point of the drone, never by hand. */\nexport const DRONE_SHADE =\n  "${letters}";\n`);
console.log(`${at.count / 3} triangles, ${count} places, ${letters.length} letters`);
await closeLoader();
