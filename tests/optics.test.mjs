import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { describe, test } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";

const { OPTICS, opticOfModel, zoomStepShare } = await loadModule("/src/game/weapons/optics.ts");
const { getWeapon } = await loadModule("/src/game/weapons/catalog.ts");
const { addSightGlass, SightWindow } = await loadModule("/src/game/scene/runtime/sight-glass.ts");
const { makeViewModel, ownMaterials } = await loadModule("/src/game/scene/runtime/view-model.ts");
const guns = JSON.parse(readFileSync(new URL("../public/assets/weapons/weapons.json", import.meta.url), "utf8"));

/** Names of a GLB's nodes. */
function nodes(url) {
  const data = readFileSync(new URL(`../public${url}`, import.meta.url));
  return JSON.parse(data.subarray(20, 20 + data.readUInt32LE(12)).toString()).nodes.map((node) => node.name);
}

test("every gun's optic is known, has a glass and an eye point, and zooms as it says", () => {
  for (const [id, { optic, opticMagnification }] of Object.entries(guns)) {
    if (!optic) continue;
    const known = opticOfModel(optic);
    assert.ok(known, `${id}: ${optic}`);
    const names = nodes(optic);
    assert.ok(names.includes("sight_glass") && names.includes("sight_eye"), optic);
    assert.equal(names.includes("part_lever"), OPTICS[known].zoomLights, optic);
    const { adsZoom } = getWeapon(id);
    assert.equal(OPTICS[known].scope, opticMagnification > 1, id);
    if (OPTICS[known].scope) assert.equal(Math.max(...adsZoom), opticMagnification, id);
    assert.equal(OPTICS[known].zoomLights, adsZoom.length > 1, id);
  }
  assert.equal(opticOfModel("/assets/weapons/gt_opt_none.glb"), null);
  assert.equal(opticOfModel("/assets/weapons/gt_wpn_arc.glb"), null);
});

test("each optic has the data its finishes need", () => {
  for (const id of Object.keys(OPTICS)) {
    assert.ok(existsSync(new URL(`../public/assets/weapons/finishes/gt_fin_opt_${id}.webp`, import.meta.url)), id);
  }
});

test("the lever goes from the first step to the last, evenly by zoom", () => {
  assert.equal(zoomStepShare(4, [4, 8]), 0);
  assert.equal(zoomStepShare(8, [4, 8]), 1);
  assert.ok(Math.abs(zoomStepShare(Math.sqrt(32), [4, 8]) - 0.5) < 1e-12);
  assert.equal(zoomStepShare(12, [4, 8]), 1);
  assert.equal(zoomStepShare(3, [3]), 0);
});

describe("the glass cuts only what the player carries", () => {
  /** A gun as `SightWindow` sees it, built from materials the bots' guns use too. */
  function carriedGun(shared) {
    const hand = new THREE.Group().add(new THREE.Mesh(new THREE.BufferGeometry(), shared));
    const back = hand.clone(true);
    ownMaterials(back);
    makeViewModel(hand);
    const mesh = () => new THREE.Mesh(new THREE.BufferGeometry(), new THREE.ShaderMaterial({ uniforms: { uGlassPixels: { value: 0 } } }));
    const glass = {
      weaponId: "forge", scope: false, plain: mesh(), window: mesh(), open: new THREE.Group(),
      tangent: 0.1, foot: 0.1, zoomLights: false, lever: null,
    };
    return { hand, back, glass };
  }
  const isCut = (root) => root.children[0].material.stencilWrite;

  test("not the loaded model's own materials", () => {
    const shared = new THREE.MeshStandardMaterial();
    const gun = carriedGun(shared);
    new SightWindow().step(gun, { slotA: gun, slotB: null }, null, 1, 1, -1);
    assert.ok(isCut(gun.hand) && isCut(gun.back));
    assert.equal(shared.stencilWrite, false);
  });

  test("and never the mask of a glass, with two optics on one gun", () => {
    const hand = new THREE.Group();
    const glasses = ["dot", "holo"].map((id) => {
      const plain = new THREE.Mesh(new THREE.PlaneGeometry(0.02, 0.02), new THREE.MeshStandardMaterial());
      plain.name = "sight_glass";
      const optic = new THREE.Group().add(plain);
      hand.add(optic);
      return addSightGlass(hand, optic, new THREE.Vector3(0, 0, -0.1), "forge", id);
    });
    const gun = { hand, back: new THREE.Group(), glass: glasses[0] };
    const window = new SightWindow();
    for (const glass of [...glasses, null, glasses[0]]) {
      gun.glass = glass;
      window.step(gun, { slotA: gun, slotB: null }, null, 1, 1, -1);
      for (const { open } of glasses) {
        assert.equal(open.visible, open === glass?.open);
        assert.equal(open.children[0].material.stencilFunc, THREE.AlwaysStencilFunc);
        assert.equal(open.children[1].material.stencilWrite, false);
      }
    }
  });

  test("a gun that is changed while aiming is whole again", () => {
    const [first, second] = [0, 1].map(() => carriedGun(new THREE.MeshStandardMaterial()));
    const window = new SightWindow();
    window.step(first, { slotA: first, slotB: null }, null, 1, 1, -1);
    // While the next one loads there is none.
    window.step(null, { slotA: null, slotB: null }, null, 1, 1, -1);
    assert.ok(!isCut(first.hand) && !isCut(first.back));
    window.step(first, { slotA: first, slotB: null }, null, 1, 1, -1);
    window.step(second, { slotA: second, slotB: null }, null, 1, 1, -1);
    assert.ok(!isCut(first.hand) && !isCut(first.back) && isCut(second.hand) && isCut(second.back));
    window.step(second, { slotA: second, slotB: null }, null, 0, 1, -1);
    assert.ok(!isCut(second.hand) && !isCut(second.back));
  });
});
