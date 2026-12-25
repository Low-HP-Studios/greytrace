import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { markBootEvent } from "../boot-trace";
import {
  getLoadoutFinish,
  PRIMARY_WEAPON_IDS,
  SIDEARM_WEAPON_IDS,
  type WeaponId,
  type WeaponLoadout,
} from "../weapons/catalog";
import { getGunLook } from "../weapons/collections";
import { DEFAULT_FINISH_ID, type FinishId } from "../weapons/finishes/catalog";
import { getFinishDetailTexture } from "../weapons/finishes/detail-texture";
import { compileGun, copyUnseenSights, uploadOnce, uploadTextures, whenIdle } from "./gun-readiness";
import { compileAhead } from "./runtime/compile-ahead";
import { type LoadedGun, loadGun } from "./WeaponModels";

/** Smaller than a pixel: drawn, but not seen. */
const WARMUP_SCALE = 0.0002;
/** The primaries carry the optics, whose lens shaders take longest. */
const PREPARATION_ORDER = [...PRIMARY_WEAPON_IDS, ...SIDEARM_WEAPON_IDS];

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
 * of a gun stops the picture for up to 0.2 s. The same goes for the sights a
 * gun does not wear.
 */
export function GunPreparation({ enabled, playing, shadows, loadout }: GunPreparationProps) {
  const gl = useThree((state) => state.gl);
  const camera = useThree((state) => state.camera);
  const scene = useThree((state) => state.scene);
  const groupRef = useRef<THREE.Group>(null);
  /** Compiled guns, and sights that are not on them, that still have to be drawn once. */
  const toDraw = useRef<THREE.Object3D[]>([]);
  const drawing = useRef<THREE.Object3D | null>(null);
  const loadoutRef = useRef(loadout);
  useEffect(() => {
    loadoutRef.current = loadout;
  }, [loadout]);

  useEffect(() => {
    if (!enabled) return;
    let cancelled = false;
    const queue: THREE.Object3D[] = [];
    toDraw.current = queue;
    const isCarried = ({ id, look }: LoadedGun) =>
      (id === loadoutRef.current.primary || id === loadoutRef.current.sidearm) &&
      look === getGunLook(id, getLoadoutFinish(loadoutRef.current, id));
    // Every gun as it is, and in its collection if he has given it one.
    const wanted: [WeaponId, FinishId][] = PREPARATION_ORDER.flatMap((id) => {
      const finish = getLoadoutFinish(loadoutRef.current, id);
      return [[id, DEFAULT_FINISH_ID], ...(getGunLook(id, finish) ? [[id, finish]] : [])] as [WeaponId, FinishId][];
    });

    /** The two in the loadout are in the picture already, with the sight they wear. */
    const drawOnce = (gun: LoadedGun) => {
      if (!isCarried(gun)) queue.push(gun.hand, gun.back);
      const unseen = copyUnseenSights(gun);
      if (unseen) queue.push(unseen);
    };

    void (async () => {
      // Drawn in code, in about 30 ms: here it holds up nothing but the menu.
      uploadOnce(gl, getFinishDetailTexture());
      const guns: { gun: LoadedGun; compiled: Promise<void> | null }[] = [];
      for (const [id, look] of wanted) {
        await whenIdle();
        if (cancelled) return;
        const gun = await loadGun(id, look);
        if (cancelled) return;
        // Shaders take longest but run by themselves: all start before the first texture.
        if (gun) guns.push({ gun, compiled: playing ? compileGun({ gl, camera, scene }, gun, whenIdle) : null });
      }
      for (const { gun, compiled } of guns) {
        await uploadTextures(gl, gun.hand, whenIdle);
        await compiled;
        if (cancelled) return;
        if (playing) drawOnce(gun);
      }
      if (!playing) return;
      for (const { gun } of guns) {
        await whenIdle();
        if (cancelled) return;
        const finish = getLoadoutFinish(loadoutRef.current, gun.id);
        if (gun.look !== getGunLook(gun.id, finish)) continue;
        await gun.finish.wear(
          finish,
          [gun.hand, gun.back],
          (objects) => compileAhead(gl, objects, camera, scene),
        );
        if (cancelled) return;
        // Once more, now with the finish's own shader and texture.
        if (finish !== DEFAULT_FINISH_ID) drawOnce(gun);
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
  }, [camera, enabled, gl, playing, scene, shadows]);

  useFrame(() => {
    const group = groupRef.current;
    if (!group) return;
    const drawn = drawing.current;
    if (drawn) {
      // Picked in the meantime: it has a new parent.
      if (drawn.parent === group) group.remove(drawn);
      drawing.current = null;
    }
    const next = toDraw.current.shift();
    if (!next) return;
    group.position.set(0, 0, -1).applyQuaternion(camera.quaternion).add(camera.position);
    if (!next.parent) group.add(next);
    drawing.current = next;
  });

  return <group ref={groupRef} scale={WARMUP_SCALE} />;
}
