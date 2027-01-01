// The Play page without a browser: its pictures and the man who is drawn into them, and the drone to shoot.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import * as THREE from "three";
import { loadModule } from "../scripts/load-module.mjs";
import { readPlaySources } from "../scripts/menu/play-picture-sources.mjs";

const { MAN_FROM, PICTURE_SHAPE, PLAY_PLACES } = await loadModule("/src/game/menu/play/play-places.ts");
const { cutPicture } = await loadModule("/src/game/menu/inspector/place-view.ts");
const { getListedMenuModes, isModePlayable } = await loadModule("/src/game/menu/menu-modes.ts");
const { createRandom } = await loadModule("/src/sim/random.ts");
const { atRest, bringNext, DRONE_ROUND, pickWait, REST_SPOT, shoot, tellAverage } = await loadModule("/src/game/menu/play/drone-round.ts");

const ROOT = new URL("../", import.meta.url);
const places = Object.entries(PLAY_PLACES);
/** What is behind the page (hall.css) in windows from a phone to an ultrawide screen. */
const BOXES = [[1304, 602], [1944, 912], [824, 482], [664, 480], [3464, 1240], [957, 360], [903, 199]].map(([width, height]) => ({ width, height }));

/** A point beside his feet in the picture, 0 to 1 from its left and top. */
function see({ hero, man }, [x, y, z]) {
  const camera = new THREE.PerspectiveCamera(hero.fov, PICTURE_SHAPE, 0.1, 100);
  camera.position.fromArray(hero.at);
  camera.rotation.set(hero.pitch, hero.yaw, 0, "YXZ");
  camera.updateMatrixWorld();
  const point = new THREE.Vector3(x, y, z).applyAxisAngle(new THREE.Vector3(0, 1, 0), man.yaw).add(new THREE.Vector3(...man.feet)).project(camera);
  return [(point.x + 1) / 2, (1 - point.y) / 2];
}

describe("the pictures of the Play page", () => {
  it("were taken with the cameras of today", async () => {
    const list = JSON.parse(await readFile(new URL("src/game/menu/play/play-pictures.json", ROOT), "utf8")).places;
    const old = places.filter(([place, { map, hero, tile }]) =>
      JSON.stringify([list[place]?.map, list[place]?.cameras]) !== JSON.stringify([map, { hero, tile }])).map(([place]) => place);
    assert.deepEqual(old, [], `run: node scripts/menu/make-play-pictures.cjs --only ${old}`);
  });

  it("are there for every mode, and it is known what they are made from", async () => {
    for (const mode of getListedMenuModes()) if (isModePlayable(mode)) assert.ok(PLAY_PLACES[mode.mapId], mode.id);
    for (const [, { map }] of places) assert.ok(Object.keys(await readPlaySources(new URL(ROOT).pathname.replace(/^\/(?=\w:)/, ""), map)).length > 5);
  });

  it("have the whole man in them, at the same place in each", () => {
    const body = [[0, 1.82, 0], [0.45, 0, 0.3], [-0.45, 0, -0.3], [0, 1.4, -0.85]];
    const first = body.map((point) => see(places[0][1], point));
    for (const [place, about] of places) {
      body.forEach((point, i) => {
        const at = see(about, point);
        assert.ok(at[0] > MAN_FROM + 0.02 && at[0] < 0.99 && at[1] > 0.05 && at[1] < 0.99, `${place}: ${at}`);
        assert.ok(Math.hypot(at[0] - first[i][0], at[1] - first[i][1]) < 1e-9, `${place}: he would jump when it changes`);
      });
    }
  });

  it("show their best part in every window, and he is drawn into that part", async () => {
    // For every window, and for the lowest of a phone.
    const [every, low] = await Promise.all(["menu/hall.css", "phone/phone.css"].map(async (file) =>
      /\.gt-hall\.is-play i \{\s*background-position: (\d+)% (\d+)%;/.exec(await readFile(new URL(`src/game/${file}`, ROOT), "utf8"))
        .slice(1).map((share) => share / 100)));
    for (const box of BOXES) {
      const [x, y] = box.height < 240 ? low : every;
      const cut = cutPicture(box, x, y, MAN_FROM);
      const height = cut.pictureWidth / PICTURE_SHAPE;
      assert.ok(cut.pictureWidth >= box.width && height >= box.height);
      assert.ok(Math.abs(cut.pictureWidth - box.width) < 1e-9 || Math.abs(height - box.height) < 1e-9);
      assert.ok(cut.left >= 0 && cut.left + cut.width <= cut.pictureWidth + 1e-9);
      assert.ok(cut.top >= 0 && cut.top + cut.height <= height + 1e-9);
      // The canvas reaches the right edge, and the same point of the picture lies under both.
      assert.ok(Math.abs(cut.inBox + cut.width - box.width) < 1e-9);
      assert.ok(Math.abs(cut.left - cut.inBox - (cut.pictureWidth - box.width) * x) < 1e-9);
      // Head and gun are in the window.
      for (const point of [[0, 1.78, 0], [0, 1.4, -0.85]]) {
        const [right, down] = see(places[0][1], point);
        assert.ok(right * cut.pictureWidth > cut.left && right * cut.pictureWidth < cut.left + cut.width, `${box.width} x ${box.height}`);
        assert.ok(down * height > cut.top && down * height < cut.top + cut.height, `${box.width} x ${box.height}`);
      }
    }
  });
});

describe("the drone to shoot", () => {
  it("counts nothing until it is shot, and nothing for that first shot", () => {
    const round = atRest();
    assert.equal(tellAverage(round), null);
    const begun = shoot(round, 1000);
    assert.equal(begun.phase, "wait");
    assert.deepEqual(begun.times, []);
    assert.equal(shoot(begun, 1100), begun, "there is nothing to shoot");
  });

  it("tells the average of a round, and a new round begins anew", () => {
    const random = createRandom(4);
    let round = shoot(atRest(), 0);
    for (const ms of [300, 500]) round = shoot({ ...bringNext(round, random), up: 1000 }, 1000 + ms);
    assert.equal(tellAverage(round), "400 ms on average, 2 drones");
    const rested = atRest(round.times, round.serial + 1);
    assert.equal(tellAverage(rested), "400 ms on average, 2 drones");
    assert.equal(tellAverage(shoot(rested, 9000)), null);
    assert.equal(tellAverage({ ...round, times: [250.4] }), "250 ms on average, 1 drone");
  });

  it("does not count one that was shot before it was drawn", () => {
    assert.deepEqual(shoot({ ...bringNext(shoot(atRest(), 0), createRandom(1)), up: null }, 50).times, []);
  });

  it("comes up somewhere else each time, under the words, after a wait one cannot guess", () => {
    const random = createRandom(9);
    let round = shoot(atRest(), 0);
    const waits = new Set();
    for (let i = 0; i < 300; i += 1) {
      const next = bringNext(round, random);
      assert.ok(Math.hypot(next.spot.x - round.spot.x, next.spot.y - round.spot.y) >= DRONE_ROUND.apart);
      assert.ok(next.spot.y > REST_SPOT.y + 0.25 && next.spot.y < 1 && next.spot.x > 0 && next.spot.x < 1);
      assert.equal(next.serial, round.serial + 1);
      const wait = pickWait(random);
      assert.ok(wait >= DRONE_ROUND.waits[0] && wait <= DRONE_ROUND.waits[1]);
      waits.add(Math.round(wait));
      round = { ...next, phase: "wait" };
    }
    assert.ok(waits.size > 100);
  });
});
