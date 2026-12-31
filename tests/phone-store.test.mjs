// The files a phone keeps: fetched ahead, asked for first, checked, and never an old one with a new version.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { describe, test } from "node:test";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import { loadModule } from "../scripts/load-module.mjs";
import { listPhoneFiles } from "../scripts/phone/file-list-plugin.mjs";

const { FileStore } = await loadModule("/src/game/phone/file-store.ts");
const { planFiles } = await loadModule("/src/game/phone/file-plan.ts");
const { DEFAULT_GAME_SETTINGS } = await loadModule("/src/game/settings/settings-storage.ts");
const { WEAPON_IDS } = await loadModule("/src/game/weapons/catalog.ts");
const { getFinishChoices, getGunLook } = await loadModule("/src/game/weapons/collections/index.ts");
const { getPictureUrls } = await loadModule("/src/game/hud/rack/gun-pictures.ts");

const sum = (bytes) => createHash("sha256").update(Buffer.from(bytes)).digest("hex");
const text = (bytes) => bytes && Buffer.from(bytes).toString();
const settle = async () => { for (let i = 0; i < 30; i += 1) await new Promise((resolve) => { setImmediate(resolve); }); };

function makeDisk() {
  const kept = new Map();
  return {
    kept,
    match: async (key) => (kept.has(key) ? new Response(kept.get(key)) : undefined),
    put: async (key, response) => { kept.set(key, Buffer.from(await response.arrayBuffer())); },
    delete: async (key) => kept.delete(key.replace("https://game", "")),
    keys: async () => [...kept.keys()].map((key) => ({ url: `https://game${key}` })),
  };
}

/** `files`: what the site has. `listed`: what this version of the game expects; the same if not given. */
function makeStore({ files, listed = files, disk = makeDisk(), packs = [], ...more }) {
  const asked = [];
  const site = new Map(Object.entries(files));
  const list = Object.fromEntries(Object.entries(listed).map(([url, content]) => {
    const checksum = sum(content).slice(0, 16);
    if (!packs.includes(url)) return [url, [checksum, content.length]];
    const small = gzipSync(content);
    site.set(`/assets/packed/${checksum}.bin`, small);
    return [url, [checksum, content.length, small.length]];
  }));
  /** With it a request waits until it is let go. */
  const gates = more.gates ?? new Map();
  const store = new FileStore({
    list: async () => list,
    fetch: async (url, init) => {
      asked.push(url);
      await gates.get(url);
      if (init.signal.aborted) throw new Error("aborted");
      // Like the host: its page for what it does not have.
      return site.has(url)
        ? new Response(site.get(url), { headers: { "content-type": "application/octet-stream" } })
        : new Response("<!doctype html>", { headers: { "content-type": "text/html; charset=utf-8" } });
    },
    openDisk: async () => disk,
    unpack: async (bytes) => new Response(new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"))).arrayBuffer(),
    checksum: async (bytes) => sum(bytes),
    loadPicture: async (url) => { asked.push(url); return true; },
    wait: async () => {},
    most: 24,
    ...more,
  });
  return { store, asked, disk, site };
}

describe("the files of a phone", () => {
  test("a file comes over the line once and from the disk from then on, also at the next visit", async () => {
    const files = { "/assets/a.glb": "a gun ".repeat(200), "/assets/b.json": "{}" };
    const first = makeStore({ files, packs: ["/assets/a.glb"] });
    assert.equal(text(await first.store.read("/assets/a.glb")), files["/assets/a.glb"]);
    assert.equal(text(await first.store.read("/assets/a.glb")), files["/assets/a.glb"]);
    assert.equal(first.asked.length, 1);
    assert.match(first.asked[0], /packed/);
    const next = makeStore({ files, packs: ["/assets/a.glb"], disk: first.disk });
    assert.equal(text(await next.store.read("/assets/a.glb")), files["/assets/a.glb"]);
    assert.deepEqual(next.asked, []);
  });

  test("a new version takes nothing of the old one, and clears it away", async () => {
    const { store, disk } = makeStore({ files: { "/assets/a.flac": "old", "/assets/same.flac": "same" } });
    await store.read("/assets/a.flac");
    await store.read("/assets/same.flac");
    const next = makeStore({ files: { "/assets/a.flac": "new", "/assets/same.flac": "same" }, disk });
    assert.equal(text(await next.store.read("/assets/a.flac")), "new");
    assert.equal(text(await next.store.read("/assets/same.flac")), "same");
    assert.deepEqual(next.asked, ["/assets/a.flac"]);
    assert.equal(disk.kept.size, 2);
  });

  test("a page in the place of a file is no file, and what is not on the list is not kept", async () => {
    const { store, disk } = makeStore({ files: { "/assets/other.wav": "x" }, listed: { "/assets/gone.flac": "sound", "/assets/other.wav": "y" } });
    assert.equal(await store.read("/assets/gone.flac"), null);
    // A new version went live meanwhile: used, not kept.
    assert.equal(text(await store.read("/assets/other.wav")), "x");
    assert.equal(await store.read("/assets/unknown.wav"), null);
    assert.equal(disk.kept.size, 0);
  });

  test("a broken file on the disk is fetched again", async () => {
    const files = { "/assets/a.glb": "a gun ".repeat(200) };
    const { store, disk, asked } = makeStore({ files, packs: ["/assets/a.glb"] });
    await store.read("/assets/a.glb");
    for (const key of disk.kept.keys()) disk.kept.set(key, disk.kept.get(key).subarray(0, 12));
    assert.equal(text(await store.read("/assets/a.glb")), files["/assets/a.glb"]);
    assert.equal(asked.length, 2);
  });

  test("without a packed copy, a disk, checksums or a way to unpack the file still comes", async () => {
    const files = { "/assets/a.glb": "a gun ".repeat(200) };
    for (const less of [
      { openDisk: async () => { throw new Error("private window"); } },
      { checksum: null },
      { unpack: null },
      { disk: { ...makeDisk(), put: async () => { throw new Error("full"); } } },
      { list: async () => { throw new Error("no list"); } },
    ]) {
      const { store } = makeStore({ files, packs: ["/assets/a.glb"], ...less });
      assert.equal(text(await store.read("/assets/a.glb")), files["/assets/a.glb"]);
      assert.equal(text(await store.read("/assets/a.glb")), files["/assets/a.glb"]);
    }
    const { store, site } = makeStore({ files, packs: ["/assets/a.glb"] });
    for (const url of site.keys()) if (url.includes("packed")) site.delete(url);
    assert.equal(text(await store.read("/assets/a.glb")), files["/assets/a.glb"]);
  });

  test("pictures hold the loading screen only at the first visit, and are taken into the page at each", async () => {
    const files = { "/assets/a.webp": "a", "/assets/b.png": "b", "/assets/c.flac": "c" };
    const wanted = [{ url: "/assets/a.webp?v=1", isPicture: true }, { url: "/assets/b.png", isPicture: true }, { url: "/assets/c.flac" }];
    const first = makeStore({ files });
    first.store.fetchAhead(wanted);
    assert.equal(await first.store.whenAllThere(5000), true);
    await settle();
    const taken = [];
    const next = makeStore({ files, disk: first.disk, loadPicture: async (url) => { taken.push(url); return true; } });
    next.store.fetchAhead(wanted);
    assert.equal(await next.store.whenAllThere(5000), true);
    await settle();
    assert.deepEqual(taken, ["/assets/a.webp?v=1", "/assets/b.png"]);
    assert.deepEqual(next.asked, []);
    // Another picture under the same name.
    const later = makeStore({ files: { ...files, "/assets/a.webp": "new" }, disk: first.disk, loadPicture: async () => false });
    later.store.fetchAhead(wanted);
    await settle();
    assert.ok(!later.disk.kept.has([...first.disk.kept.keys()].find((key) => key.startsWith("/assets/a.webp"))));
  });

  test("a file that is asked for goes before those fetched ahead", async () => {
    const files = Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`/assets/${i}.flac`, `${i}`]));
    const gates = new Map();
    let open = () => {};
    gates.set("/assets/29.flac", new Promise((resolve) => { open = resolve; }));
    const { store, asked } = makeStore({ files, gates });
    const read = store.read("/assets/29.flac");
    store.fetchAhead(Object.keys(files).map((url) => ({ url })));
    await settle();
    assert.deepEqual(asked, ["/assets/29.flac"], "nothing else starts while somebody waits");
    open();
    assert.equal(text(await read), "29");
    assert.equal(await store.whenAllThere(5000), true);
    assert.equal(asked.length, 30, "each once");
    const { there, total, left } = store.progress;
    assert.deepEqual([there, left], [total, 0]);
  });

  test("the loading screen waits for all, but not for ever, and a file that never comes holds nobody", async () => {
    let open = () => {};
    const gates = new Map([["/assets/slow.flac", new Promise((resolve) => { open = resolve; })]]);
    const slow = makeStore({ files: { "/assets/slow.flac": "s", "/assets/b.flac": "b" }, gates });
    slow.store.fetchAhead([{ url: "/assets/slow.flac" }, { url: "/assets/b.flac" }]);
    assert.equal(await slow.store.whenAllThere(30), false);
    assert.equal(slow.store.progress.left, 1);
    open();
    const gone = makeStore({ files: {}, listed: { "/assets/gone.flac": "x" } });
    gone.store.fetchAhead([{ url: "/assets/gone.flac" }]);
    assert.equal(await gone.store.whenAllThere(5000), true);
    assert.equal(gone.asked.length, 4);
    // The line is back.
    gone.site.set("/assets/gone.flac", "x");
    gone.store.tryAgain();
    await settle();
    assert.equal(text(await gone.store.read("/assets/gone.flac")), "x");
    assert.equal(gone.asked.length, 5);
  });

  test("everything he can click is in the plan, what he carries first", async () => {
    const { list } = await listPhoneFiles(fileURLToPath(new URL("../public/assets", import.meta.url)));
    const { loadout, suit, killSound } = DEFAULT_GAME_SETTINGS;
    for (const characterId of ["m-noedge", "f-swat"]) {
      const plan = planFiles(list, { loadout, suit, killSound, characterId });
      const urls = plan.map(({ url }) => url);
      const inPlan = new Set(urls.map((url) => url.split("?")[0]));
      // The whole list, so nothing a phone has files of is left out.
      assert.deepEqual(Object.keys(list).filter((url) => !inPlan.has(url)), []);
      assert.equal(new Set(urls).size, urls.length);
      const at = (part) => urls.findIndex((url) => url.includes(part));
      assert.ok(at(`gt_wpn_${loadout.primary}.glb`) < 20);
      // The knife he has chosen comes with what he carries, else just before the collections.
      const withKnife = planFiles(list, { loadout: { ...loadout, melee: "fantail" }, suit, killSound, characterId }).map(({ url }) => url);
      const knifeAt = (all) => all.findIndex((url) => url.includes("gt_melee_fantail.glb"));
      assert.ok(knifeAt(withKnife) < 60 && knifeAt(urls) > 200, `${knifeAt(withKnife)}, ${knifeAt(urls)}`);
      assert.deepEqual([...withKnife].sort(), [...urls].sort());
      const other = characterId === "m-noedge" ? "gt_f_body" : "gt_m_body";
      assert.ok(at(other) > at("grinder/"));
      for (const gun of WEAPON_IDS) {
        for (const { id } of getFinishChoices(gun)) {
          const look = getGunLook(gun, id);
          if (look) assert.ok(inPlan.has(look.model.replace("/assets/", "/assets/phone/")), look.model);
          for (const url of getPictureUrls(gun, id)) assert.ok(urls.includes(url), url);
        }
      }
    }
  });
});
