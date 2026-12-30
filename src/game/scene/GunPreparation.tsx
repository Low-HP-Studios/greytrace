import { useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import { sharedAudioManager } from "../Audio";
import { markBootEvent } from "../boot-trace";
import { isPhone } from "../phone/phone-profile";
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
import {
  compileForStage,
  compileGun,
  copyUnseenSights,
  readyGunForPlay,
  uploadOnce,
  uploadTextures,
  whenIdle,
} from "./gun-readiness";
import { isDrawnForPlay } from "./runtime/compile-for-play";
import { type LoadedGun, loadGun } from "./WeaponModels";

/** Smaller than a pixel: drawn, but not seen. */
const WARMUP_SCALE = 0.0002;
/** The primaries carry the optics, whose lens shaders take longest. */
const PREPARATION_ORDER = [...PRIMARY_WEAPON_IDS, ...SIDEARM_WEAPON_IDS];

/**
 * The first drawing of the HUD (`hudAhead` in GameRoot.tsx), and that of the range on a new canvas, keep the
 * graphics card busy for a moment. A texture sent to it meanwhile waits in its queue, and the menu or play with it.
 */
const AFTER_FIRST_DRAWING_MS = 400;

type GunPreparationProps = {
  /** The loading screen is gone. */
  enabled: boolean;
  playing: boolean;
  /** Whether the sun casts in play. Part of every shader: a change builds them again. */
  shadows: boolean;
  loadout: WeaponLoadout;
};

/**
 * Gets every gun ready before it can be picked, in small slices: its model, its
 * textures, its shaders and one draw that nobody sees. Without it the first pick
 * of a gun stops the picture for up to 0.2 s. The same goes for the sights a
 * gun does not wear. It begins behind the menu, as soon as the game has loaded,
 * where a slice disturbs nobody; what is left when play starts is done there.
 *
 * On a phone these are only the two he carries: all of them would fill its memory. The files of the others wait on
 * its disk (phone/files.ts), and one is unpacked when the finger comes down on it (PhoneRack.tsx, GunsPage.tsx).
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

  const carried = isPhone
    ? [loadout.primary, loadout.sidearm].map((id) => `${id} ${getLoadoutFinish(loadout, id)}`).join(" ")
    : "all";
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
      if (isPhone) {
        const { primary, sidearm } = loadoutRef.current;
        return id === primary || id === sidearm ? [[id, finish]] : [];
      }
      return [[id, DEFAULT_FINISH_ID], ...(getGunLook(id, finish) ? [[id, finish]] : [])] as [WeaponId, FinishId][];
    });

    /** The two in the loadout are in the picture already, with the sight they wear. */
    const drawOnce = (gun: LoadedGun) => {
      if (!isCarried(gun)) queue.push(gun.hand, gun.back);
      const unseen = copyUnseenSights(gun);
      if (unseen) queue.push(unseen);
    };

    const stage = { gl, camera, scene, shadows };
    /** In what he gave it, which the job of the pick may have done already (use-play-preparation.ts). */
    const dress = (gun: LoadedGun) => {
      const finish = getLoadoutFinish(loadoutRef.current, gun.id);
      if (gun.look !== getGunLook(gun.id, finish)) return null;
      return gun.finish.wear(finish, [gun.hand, gun.back], (objects) => compileForStage(stage, objects));
    };
    const isReady = (gun: LoadedGun) => isDrawnForPlay(gl, gun.hand, shadows) && isDrawnForPlay(gl, gun.back, shadows);

    /** So that a gun picked in play waits for nothing. A phone unpacks a gun's sounds when he picks it. */
    const loadSounds = async () => {
      if (isPhone) return;
      for (const [id, finish] of wanted) {
        await whenIdle();
        if (cancelled) return;
        const look = getGunLook(id, finish);
        await sharedAudioManager.loadGunSounds(id, look?.sounds ?? null, look?.killSound ?? null);
      }
    };

    /** On a phone paint is picked for one of the two in the hands: the first one shows at once. */
    const readyFinishes = async () => {
      if (!isPhone) return;
      for (const [id, look] of wanted) {
        await whenIdle();
        if (cancelled) return;
        const gun = await loadGun(id, look);
        if (gun && !cancelled) await gun.finish.prepare([gun.hand, gun.back], (objects) => compileForStage(stage, objects));
      }
    };

    const prepareBehindMenu = async () => {
      for (const [id, look] of wanted) {
        await whenIdle();
        if (cancelled) return;
        const gun = await loadGun(id, look);
        if (cancelled) return;
        if (!gun) continue;
        await dress(gun);
        if (cancelled) return;
        await readyGunForPlay(stage, gun, whenIdle, () => cancelled);
        if (cancelled) return;
      }
      markBootEvent("guns:prepared");
      await readyFinishes();
      await loadSounds();
    };

    const prepareInPlay = async () => {
      const guns: { gun: LoadedGun; compiled: Promise<void> }[] = [];
      for (const [id, look] of wanted) {
        await whenIdle();
        if (cancelled) return;
        const gun = await loadGun(id, look);
        if (cancelled) return;
        // Shaders take longest but run by themselves: all start before the first texture.
        if (gun && !isReady(gun)) guns.push({ gun, compiled: compileGun(stage, gun, whenIdle) });
      }
      for (const { gun, compiled } of guns) {
        await uploadTextures(gl, gun.hand, whenIdle);
        await compiled;
        if (cancelled) return;
        drawOnce(gun);
      }
      for (const { gun } of guns) {
        await whenIdle();
        if (cancelled) return;
        const dressed = dress(gun);
        if (!dressed) continue;
        await dressed;
        if (cancelled) return;
        // Once more, now with the finish's own shader and texture.
        if (getLoadoutFinish(loadoutRef.current, gun.id) !== DEFAULT_FINISH_ID) drawOnce(gun);
      }
      markBootEvent("guns:prepared");
      await readyFinishes();
      await loadSounds();
    };

    // Drawn in code, in about 30 ms: in the menu it holds up nothing else.
    uploadOnce(gl, getFinishDetailTexture());
    const starting = window.setTimeout(() => void (playing ? prepareInPlay() : prepareBehindMenu()), AFTER_FIRST_DRAWING_MS);

    const group = groupRef.current;
    return () => {
      cancelled = true;
      window.clearTimeout(starting);
      queue.length = 0;
      drawing.current = null;
      group?.clear();
    };
  }, [camera, carried, enabled, gl, playing, scene, shadows]);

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
