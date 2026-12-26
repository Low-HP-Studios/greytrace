// A made-up body for the tests of clothes and hair: no GLB, a few points on each part.
import * as THREE from "three";

/** Bone, the one it hangs on, and where it is; the left side is mirrored. */
const JOINTS = [
  ["Hips", null, 0, 1], ["Spine", "Hips", 0, 1.1], ["Spine1", "Spine", 0, 1.2], ["Spine2", "Spine1", 0, 1.3],
  ["Neck", "Spine2", 0, 1.45], ["Head", "Neck", 0, 1.55],
  ["LeftShoulder", "Spine2", 0.05, 1.4], ["LeftArm", "LeftShoulder", 0.2, 1.4],
  ["LeftForeArm", "LeftArm", 0.45, 1.4], ["LeftHand", "LeftForeArm", 0.7, 1.4],
  ["LeftUpLeg", "Hips", 0.1, 0.95], ["LeftLeg", "LeftUpLeg", 0.1, 0.5], ["LeftFoot", "LeftLeg", 0.1, 0.08], ["LeftToeBase", "LeftFoot", 0.1, 0.02, 0.12],
];

/** `order`: the file of an outfit may list the same bones in another way. */
function createSkeleton(order = (bones) => bones) {
  const bones = new Map();
  const place = new Map();
  const add = (name, parent, x, y, z) => {
    const bone = new THREE.Bone();
    bone.name = `mixamorig:${name}`;
    const from = place.get(parent) ?? new THREE.Vector3();
    place.set(name, new THREE.Vector3(x, y, z));
    bone.position.copy(place.get(name)).sub(from);
    bones.get(parent)?.add(bone);
    bones.set(name, bone);
  };
  for (const [name, parent, x, y, z = 0] of JOINTS) {
    add(name, parent, x, y, z);
    if (name.startsWith("Left")) add(name.replace("Left", "Right"), parent.replace("Left", "Right"), -x, y, z);
  }
  const root = bones.get("Hips");
  root.updateMatrixWorld(true);
  return { root, skeleton: new THREE.Skeleton(order([...bones.values()])) };
}

/** Small triangles, one at each point, held by the bone of the same number. */
function createGeometry(skeleton, points, zones) {
  const position = [];
  const index = [];
  const color = [];
  points.forEach(([bone, x, y, z = 0], i) => {
    for (const [dx, dz] of [[0, 0], [0.01, 0], [0, 0.01]]) {
      position.push(x + dx, y, z + dz);
      index.push(skeleton.bones.findIndex(({ name }) => name === `mixamorig:${bone}`), 0, 0, 0);
      // As in the files: a byte, eight steps of it for each zone.
      if (zones) color.push(Math.round((zones[i] / 8) * 255), 0, 0, 255);
    }
  });
  const count = position.length / 3;
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(position, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [0, 1, 0]).flat(), 3));
  geometry.setAttribute("uv", new THREE.Float32BufferAttribute(new Float32Array(count * 2), 2));
  geometry.setAttribute("skinIndex", new THREE.Uint16BufferAttribute(index, 4));
  geometry.setAttribute("skinWeight", new THREE.Float32BufferAttribute(Array.from({ length: count }, () => [1, 0, 0, 0]).flat(), 4));
  if (zones) geometry.setAttribute("color", new THREE.BufferAttribute(new Uint8Array(color), 4, true));
  geometry.setIndex(Array.from({ length: count }, (_, i) => i));
  return geometry;
}

export const ARM = [0.22, 0.3, 0.38, 0.42, 0.5, 0.6].flatMap((x) => [["LeftArm", x, 1.4], ["RightArm", -x, 1.4]]);
export const PARTS = {
  skin_head: [["Head", 0, 1.6]],
  cloth_base_top: [["Spine2", 0, 1.42], ["Spine", 0, 1]],
  skin_arms: ARM,
  skin_hands: [["LeftHand", 0.75, 1.4], ["RightHand", -0.75, 1.4]],
  cloth_base_bottom: [["Hips", 0, 0.9]],
  skin_legs: [["LeftLeg", 0.1, 0.4], ["RightLeg", -0.1, 0.4]],
  skin_feet: [[0.06, 0.08], [0.14, 0.08], [0.06, 0.2], [0.14, 0.2]].flatMap(([x, z]) => [["LeftFoot", x, 0.02, z], ["RightFoot", -x, 0.02, z]]),
};

export function createBody(geometries) {
  const model = new THREE.Group();
  const { root, skeleton } = createSkeleton();
  model.add(root);
  const meshes = {};
  for (const [name, points] of Object.entries(PARTS)) {
    const material = new THREE.MeshStandardMaterial();
    material.name = name;
    const mesh = new THREE.SkinnedMesh(geometries?.[name] ?? createGeometry(skeleton, points), material);
    mesh.name = `gt_m_${name}`;
    model.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
    meshes[name] = mesh;
  }
  return { model, meshes, skeleton };
}

/** Zone 0 on the hips, 2 on the chest, 7 on the left arm. */
export const CLOTHES = [["Hips", 0, 1], ["Spine2", 0, 1.3], ["LeftArm", 0.25, 1.4]];
export const ZONES = [0, 2, 7];

/** What the file of an outfit holds. */
export function createOutfit() {
  const scene = new THREE.Group();
  // The other way round than in the body.
  const { root, skeleton } = createSkeleton((bones) => bones.reverse());
  scene.add(root);
  for (const [name, points, zones] of [["clothes", CLOTHES, ZONES], ["hat", [["Head", 0, 1.7]], [1]]]) {
    const mesh = new THREE.SkinnedMesh(createGeometry(skeleton, points, zones), new THREE.MeshStandardMaterial());
    mesh.name = name;
    scene.add(mesh);
    mesh.bind(skeleton, new THREE.Matrix4());
  }
  return scene;
}
