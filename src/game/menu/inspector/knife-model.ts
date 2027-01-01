/**
 * A knife of the menu's 3D view, for its page and for the body's right hand: the game's model on copies of its
 * own. Its bars run slowly while it is looked at; a fan claps at every hit and flies open at the kill.
 */
import * as THREE from "three";
import { loadGlbAsset } from "../../AssetLoader";
import { createHurry, uploadTextures } from "../../scene/gun-readiness";
import { compileAhead } from "../../scene/runtime/compile-ahead";
import { createKnifeSheath, type KnifeSheath } from "../../scene/runtime/knife-sheath";
import { createMeleeModel, type MeleeModel } from "../../scene/runtime/melee-model";
import { clapFan, FAN_OPEN, getMeleeLook, type MeleeLook, type MeleeLookId, readLights } from "../../weapons/melee-looks";
import type { LiveView, Subject } from "./live-view";
import { createOwnCopies } from "./menu-scene";

export type MenuKnife = {
  look: MeleeLook;
  subject: Subject;
  model: MeleeModel;
  /** Seen from all sides, with three hits and a kill as its bars show them. */
  work: () => void;
  /** Lying in the page: seen from its right side, the tip to the right. */
  layDown: () => void;
  /** For the hand, in the knife's own frame. The caller puts it there. */
  takeUp: () => THREE.Object3D;
  /** For the left thigh of a body, with a knife of its own in it. */
  sheath: KnifeSheath | null;
  dispose: () => void;
};

/** At rest one bar after another counts a hit, then they go out again: so long for each (ms). */
const BAR_MS = 1100;
/** Shown by hand it is quicker, about as fast as he can hit. */
const HIT_MS = 480;
/** The way round it (ms): near by while the kill lights all of it. */
const LOOK_ROUND = [[0, "left"], [1100, "close"], [3400, "right"]] as const;

/** Null: a file is missing, or nobody wants it any more. */
export async function createMenuKnife(id: MeleeLookId, view: LiveView, stopped: () => boolean): Promise<MenuKnife | null> {
  const look = getMeleeLook(id);
  const source = look && await loadGlbAsset(look.model);
  if (!source || stopped()) return null;
  const own = createOwnCopies();
  const copy = source.clone(true);
  own.adopt(copy);
  const model = createMeleeModel(look, copy, false);
  if (!model) {
    own.dispose();
    return null;
  }
  const materials = new Set<THREE.Material>();
  model.root.traverse((object) => {
    const mesh = object as THREE.Mesh;
    object.frustumCulled = false;
    if (!mesh.isMesh) return;
    mesh.castShadow = mesh.receiveShadow = !mesh.name.startsWith("skin_light");
    materials.add(mesh.material as THREE.Material);
  });

  const sheath = createKnifeSheath(look, copy);
  sheath?.root.traverse((object) => {
    object.frustumCulled = false;
  });

  const root = new THREE.Group();
  root.add(model.root);
  const box = new THREE.Box3().setFromObject(model.root);
  const { y: height, z: length } = box.getSize(new THREE.Vector3());
  const lit = new THREE.Box3();
  for (const name of look.light.bars) lit.expandByObject(model.root.getObjectByName(name)!);
  const bars = look.light.bars.length;
  const levels: number[] = [];
  const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  let since = 0;
  /** null: at rest. */
  let worked: number | null = null;

  const { apartMs, holdMs, outMs } = look.light;
  const killMs = bars * apartMs + holdMs + outMs;
  const shine = (dt: number) => {
    since += dt * 1000;
    if (worked !== null) {
      worked += dt * 1000;
      const hits = Math.floor(worked / HIT_MS);
      const sinceKill = worked - bars * HIT_MS;
      model.light(readLights(look.light, Math.min(hits, bars), sinceKill >= 0 ? sinceKill : null, levels));
      // Wide open at once, then slowly back.
      const wide = sinceKill >= 0 ? THREE.MathUtils.smoothstep(sinceKill, 0, 60) * (1 - THREE.MathUtils.smoothstep(sinceKill, killMs - outMs, killMs)) : 0;
      const open = hits > 0 && sinceKill < HIT_MS ? clapFan(worked % HIT_MS) : FAN_OPEN.rest;
      model.fan(open + wide * (FAN_OPEN.wide - open));
      if (sinceKill < killMs + BAR_MS / 2) return;
      model.fan(FAN_OPEN.rest);
      worked = null;
      since = 0;
      return;
    }
    model.light(readLights(look.light, still ? bars : Math.floor(since / BAR_MS) % (bars + 1), null, levels));
  };

  const made: MenuKnife = {
    look,
    model,
    subject: {
      key: `knife|${id}`,
      root,
      box,
      // It is a third of a sidearm: shown large, or its bars are lost.
      width: length * 1.3,
      height: height * 1.35,
      tilt: [-1.2, 1.35],
      maxZoom: 6,
      sway: THREE.MathUtils.degToRad(14),
      start: "right",
      views: {
        right: { yaw: -0.3, tilt: 0.14, zoom: 1 },
        left: { yaw: Math.PI + 0.3, tilt: 0.14, zoom: 1 },
        top: { yaw: -0.05, tilt: 1.25, zoom: 1 },
        // The bars.
        close: { yaw: -0.45, tilt: 0.24, zoom: 2.2, focus: lit.getCenter(new THREE.Vector3()).toArray() },
      },
      step: shine,
    },
    work: () => {
      worked = 0;
      view.tour(LOOK_ROUND);
    },
    layDown: () => {
      model.root.position.set(0, 0, 0);
      model.root.quaternion.identity();
      root.add(model.root);
    },
    takeUp: () => model.root,
    sheath,
    dispose: () => {
      sheath?.root.removeFromParent();
      sheath?.dispose();
      for (const material of materials) material.dispose();
      own.dispose();
    },
  };

  shine(0);
  await uploadTextures(view.renderer, model.root, createHurry(), stopped);
  // If this fails the shaders are built at the first draw instead.
  for (const part of [model.root, ...(sheath ? [sheath.root] : [])]) {
    if (!stopped()) await compileAhead(view.renderer, part, view.camera, view.scene).catch(() => undefined);
  }
  if (stopped()) {
    made.dispose();
    return null;
  }
  return made;
}
