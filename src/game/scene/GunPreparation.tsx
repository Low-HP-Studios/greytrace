import { useEffect, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { markBootEvent } from "../boot-trace";
import { getLoadoutFinish, WEAPON_IDS, type WeaponId, type WeaponLoadout } from "../weapons/catalog";
import { getFinishDetailTexture } from "../weapons/finishes/detail-texture";
import { type LoadedGun, loadGun } from "./WeaponModels";

/** Smaller than a pixel: drawn, but not seen. */
const WARMUP_SCALE = 0.0002;
/**
 * A slice runs at the latest after this long: with an unlimited frame rate the
 * browser never has a moment to spare. The largest slice takes a few ms.
 */
const IDLE_TIMEOUT_MS = 40;

/** Resolves when the browser has a moment to spare. */
function whenIdle(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window.requestIdleCallback === "function") {
      window.requestIdleCallback(() => resolve(), { timeout: IDLE_TIMEOUT_MS });
    } else {
      window.setTimeout(resolve, 16);
    }
  });
}

/** The textures its materials need, each once. */
function texturesOf(gun: LoadedGun): Set<THREE.Texture> {
  const textures = new Set<THREE.Texture>();
  gun.hand.traverse((object) => {
    const { material } = object as THREE.Mesh;
    for (const one of Array.isArray(material) ? material : material ? [material] : []) {
      for (const value of Object.values(one)) {
        if (value instanceof THREE.Texture) textures.add(value);
      }
    }
  });
  return textures;
}

type GunPreparationProps = {
  /** The loading screen is gone. */
  enabled: boolean;
  /** Shaders are built for the lights of play, so those steps wait for it. */
  playing: boolean;
  /** Part of every shader too: a change builds them again. */
  shadows: boolean;
  loadout: WeaponLoadout;
};

/**
 * Gets every gun ready before it can be picked in the rack, in small slices:
 * the models and their textures as soon as the game has loaded, then, in the
 * range, the shaders and one draw too small to see. Without it the first pick
 * of a gun stops the picture for up to 0.2 s.
 */
export function GunPreparation({ enabled, playing, shadows, loadout }: GunPreparationProps) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  /** Compiled guns that still have to be drawn once. */
  const toDraw = useRef<LoadedGun[]>([]);
  const drawing = useRef<LoadedGun | null>(null);
  /** Textures on the graphics card: this lives and dies with its renderer. */
  const [uploaded] = useState(() => new WeakSet<THREE.Texture>());
  const loadoutRef = useRef(loadout);
  useEffect(() => {
    loadoutRef.current = loadout;
  }, [loadout]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const queue: LoadedGun[] = [];
    toDraw.current = queue;
    const isCarried = (id: WeaponId) =>
      id === loadoutRef.current.primary || id === loadoutRef.current.sidearm;

    void (async () => {
      const guns: LoadedGun[] = [];
      const upload = (texture: THREE.Texture) => {
        if (!uploaded.has(texture)) gl.initTexture(texture);
        uploaded.add(texture);
      };
      // Drawn in code, in about 30 ms: here it holds up nothing but the menu.
      upload(getFinishDetailTexture());
      for (const id of WEAPON_IDS) {
        await whenIdle();
        if (cancelled) return;
        const gun = await loadGun(id);
        if (!gun) continue;
        guns.push(gun);
        for (const texture of texturesOf(gun)) {
          if (uploaded.has(texture)) continue;
          await whenIdle();
          if (cancelled) return;
          upload(texture);
        }
      }
      if (!playing) return;
      for (const gun of guns) {
        await whenIdle();
        if (cancelled) return;
        // The two in the loadout are drawn already.
        if (!isCarried(gun.id)) {
          const compile = (objects: THREE.Object3D) => gl.compileAsync(objects, camera, scene);
          await Promise.all([
            compile(gun.hand),
            compile(gun.back),
            gun.finish.wear(getLoadoutFinish(loadoutRef.current, gun.id), [gun.hand, gun.back], compile),
          ]);
          if (cancelled) return;
          queue.push(gun);
        }
      }
      markBootEvent("guns:prepared");
    })();

    const group = groupRef.current;
    return () => {
      cancelled = true;
      queue.length = 0;
      drawing.current = null;
      group?.clear();
    };
  }, [camera, enabled, gl, playing, scene, shadows, uploaded]);

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    const drawn = drawing.current;
    if (drawn) {
      // Picked in the meantime: it has a new parent.
      if (drawn.hand.parent === group) group.remove(drawn.hand);
      if (drawn.back.parent === group) group.remove(drawn.back);
      drawing.current = null;
    }
    const next = toDraw.current.shift();
    if (!next) return;
    group.position.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    if (!next.hand.parent) group.add(next.hand);
    if (!next.back.parent) group.add(next.back);
    drawing.current = next;
  });

  return <group ref={groupRef} scale={WARMUP_SCALE} />;
}
