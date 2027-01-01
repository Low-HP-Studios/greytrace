// The files of scripts/phone/make-phone-set.py: all there, up to date, and only the pictures differ.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { loadModule } from "../scripts/load-module.mjs";

const { phoneFile } = await loadModule("/src/game/phone/phone-files.ts");
const { PRIMARY_WEAPON_IDS, SIDEARM_WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { getFinishChoices, getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
const { CHARACTER_REGISTRY, ROBOT } = await loadModule("/src/game/characters.ts");

const ASSETS = new URL("../public/assets/", import.meta.url);
const SET = JSON.parse(readFileSync(new URL("../src/game/phone/phone-set.json", import.meta.url), "utf8"));
const NAMES = Object.keys(SET);
const MAKE_THEM = "run: python scripts/phone/make-phone-set.py";
const GUNS = [...PRIMARY_WEAPON_IDS, ...SIDEARM_WEAPON_IDS];

const small = (name) => `phone/${name.replace(/\.(wav|ogg)$/, ".flac")}`;
const read = (name) => readFileSync(new URL(name, ASSETS));

/** The described part of a GLB and its data. */
function open(name) {
  const file = read(name);
  const length = file.readUInt32LE(12);
  assert.equal(file.readUInt32LE(8), file.length, `${name}: length in the header`);
  return { model: JSON.parse(file.toString("utf8", 20, 20 + length)), data: file.subarray(28 + length), file };
}

const partOf = ({ model, data }, index) => {
  const { byteOffset = 0, byteLength } = model.bufferViews[index];
  return data.subarray(byteOffset, byteOffset + byteLength);
};

/** Width and height of a WebP. */
function sizeOf(webp) {
  const kind = webp.toString("latin1", 12, 16);
  if (kind === "VP8 ") return [webp.readUInt16LE(26) & 0x3fff, webp.readUInt16LE(28) & 0x3fff];
  if (kind === "VP8L") {
    const bits = webp.readUInt32LE(21);
    return [(bits & 0x3fff) + 1, ((bits >> 14) & 0x3fff) + 1];
  }
  assert.equal(kind, "VP8X");
  return [webp.readUIntLE(24, 3) + 1, webp.readUIntLE(27, 3) + 1];
}

test("every source is as it was when its phone file was made", () => {
  const stale = NAMES.filter((name) =>
    !existsSync(new URL(name, ASSETS)) || !existsSync(new URL(small(name), ASSETS)) ||
    createHash("sha256").update(read(name)).digest("hex").slice(0, 10) !== SET[name]);
  assert.deepEqual(stale, [], MAKE_THEM);
});

test("no file is left there whose source is gone", () => {
  const wanted = new Set(NAMES.map(small));
  const there = readdirSync(new URL("phone/", ASSETS), { recursive: true }).map((name) => `phone/${name.replaceAll("\\", "/")}`);
  assert.deepEqual(there.filter((name) => /\.\w+$/.test(name) && name !== "phone/editor-range.webp" && !wanted.has(name)), [], MAKE_THEM);
});

test("every sound is packed, and the packed one is as long", () => {
  const sounds = readdirSync(new URL("audio/", ASSETS), { recursive: true }).map((name) => `audio/${name.replaceAll("\\", "/")}`)
    .filter((name) => /\.(wav|ogg)$/.test(name));
  assert.ok(sounds.length > 150);
  assert.deepEqual(sounds.filter((name) => !(name in SET)), [], MAKE_THEM);
  for (const name of sounds) {
    const packed = read(small(name));
    assert.equal(packed.toString("latin1", 0, 4), "fLaC", name);
    // Rate and number of samples, out of the first block of the file.
    const rate = packed.readUIntBE(18, 3) >> 4;
    const samples = (packed.readUInt8(21) & 15) * 2 ** 32 + packed.readUInt32BE(22);
    const full = read(name);
    if (!name.endsWith(".wav")) continue;
    let at = 12;
    while (full.toString("latin1", at, at + 4) !== "data") at += 8 + full.readUInt32LE(at + 4) + full.readUInt32LE(at + 4) % 2;
    const at16 = full.toString("latin1", 12, 16) === "fmt " ? 20 : full.indexOf("fmt ") + 8;
    assert.equal(rate, full.readUInt32LE(at16 + 4), name);
    assert.equal(samples, Math.floor(full.readUInt32LE(at + 4) / full.readUInt16LE(at16 + 12)), name);
  }
});

test("whatever a phone loads that holds pictures is on the list", () => {
  const list = (folder, pattern) => readdirSync(new URL(folder, ASSETS)).filter((name) => pattern.test(name)).map((name) => folder + name);
  const guns = GUNS.flatMap((id) => [
    `weapons/gt_wpn_${id}.glb`,
    ...getFinishChoices(id).flatMap((finish) => getGunLook(id, finish.id)?.model.replace("/assets/", "") ?? []),
  ]);
  assert.ok(guns.length >= 26);
  const wanted = [
    ...guns,
    ...list("weapons/", /^gt_opt_.*\.glb$/),
    ...CHARACTER_REGISTRY.map(({ modelUrl }) => modelUrl.replace("/assets/", "")),
    ...list("models/character/outfits/", /\.webp$/),
    ...list("weapons/finishes/", /\.webp$/),
    ...list("menu/", /^hero-.*\.webp$/),
  ];
  assert.deepEqual(wanted.filter((name) => !(name in SET)), [], MAKE_THEM);
  // The rest has no pictures, so there is nothing to make smaller.
  for (const name of [
    ...list("models/character/hair/", /\.glb$/),
    ...list("models/character/outfits/", /\.glb$/),
    ...[ROBOT.modelUrl, ...ROBOT.farModelUrls].map((url) => url.replace("/assets/", "")),
  ]) {
    assert.equal(open(name).model.images?.length ?? 0, 0, `${name} holds pictures: add it to MODELS in make-phone-set.py`);
  }
});

test("a phone model is the full one but for its pictures", () => {
  let before = 0;
  let after = 0;
  for (const name of NAMES.filter((each) => each.endsWith(".glb"))) {
    const full = open(name);
    const small = open(`phone/${name}`);
    before += full.file.length;
    after += small.file.length;
    const pictures = new Map(full.model.images.map((image, index) => [image.bufferView, index]));
    for (const part of ["nodes", "meshes", "materials", "skins", "scenes", "samplers", "accessors", "asset"]) {
      assert.deepEqual(small.model[part], full.model[part], `${name}: ${part}`);
    }
    assert.deepEqual(small.model.images.map((image) => image.name), full.model.images.map((image) => image.name), name);
    const used = ({ model }) => model.textures.map((texture) =>
      [texture.source ?? texture.extensions.EXT_texture_webp.source, texture.sampler]);
    assert.deepEqual(used(small), used(full), `${name}: textures`);
    full.model.bufferViews.forEach((view, index) => {
      const { byteOffset: _, byteLength: __, ...how } = view;
      const { byteOffset, byteLength: ___, ...smallHow } = small.model.bufferViews[index];
      assert.deepEqual(smallHow, how, name);
      assert.equal(byteOffset % 4, 0, name);
      if (pictures.has(index)) {
        const [width, height] = sizeOf(partOf(small, index));
        assert.ok(width <= 1024 && height <= 1024 && width >= 256, `${name}: ${width} x ${height}`);
        assert.equal(small.model.images[pictures.get(index)].mimeType, "image/webp");
      } else {
        assert.ok(partOf(small, index).equals(partOf(full, index)), `${name}: part ${index} differs`);
      }
    });
  }
  assert.ok(after < before * 0.45, `${after} of ${before} bytes`);
});

test("only a phone asks for them", () => {
  for (const name of NAMES) {
    assert.equal(phoneFile(`/assets/${name}`, true), `/assets/${small(name)}`);
    assert.equal(phoneFile(`/assets/${name}`, false), `/assets/${name}`);
    // No phone here either.
    assert.equal(phoneFile(`/assets/${name}`), `/assets/${name}`);
  }
  for (const other of ["/assets/models/character/hair/gt_male_hair_crop.glb", "/assets/toString", "weapons/gt_wpn_forge.glb", ""]) {
    assert.equal(phoneFile(other, true), other);
  }
});
