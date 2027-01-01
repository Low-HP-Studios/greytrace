import { memo, type RefObject, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useThree } from "@react-three/fiber";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { FallWorld } from "../../../sim/ragdoll/ragdoll";
import { createRandom, hashSeed } from "../../../sim/random";
import { loadGlbAsset } from "../../AssetLoader";
import { ROBOT } from "../../characters";
import { gameRandom } from "../../game-random";
import { HPBar } from "../../Targets";
import {
  resolveTargetVisualHandle,
  type TargetCharacterAsset,
  targetDummyGroupScale,
  type TargetVisualRegistryRef,
  useTargetCharacterAsset,
} from "../../target-logic";
import { type CastPlay, type TargetStore, useTargetCast, useTargets } from "../../targets/target-store";
import type { TargetColor, TargetState } from "../../types";
import { type GunGrip, getBodyGrips } from "../../weapons/grips";
import { normalizeBoneName } from "../CharacterModel";
import { useTargetSignals } from "../target-look";
import { useSkeletonRelease } from "../use-character-readiness";
import {
  findProbeBone,
  findProbeJoints,
  probeMatrix,
  probeTurns,
  registerProbeLod,
  registerProbeReset,
  registerProbeSource,
} from "../runtime/behaviour-probe";
import {
  attachTargetAnimLod,
  beginTargetAnimLodFrame,
  createTargetAnimLod,
  forceTargetAnimStep,
  stepMotionLod,
} from "../runtime/target-anim-lod";
import type { KeptPlay } from "../runtime/kept-play";
import { useActorFrame, useRangeFrame } from "../runtime/range-frame";
import { TargetFlinch } from "../runtime/target-flinch";
import { TargetFall } from "../runtime/target-fall";
import { BotMotion } from "../runtime/target-motion";
import type { GameplayRuntimeHandle } from "../runtime/types";
import {
  createWeaponHandAttach,
  type HandAttachPose,
  type WeaponHandAttach,
} from "../runtime/weapon-visuals";
import type { BotArena, BotLife } from "./bot-arena";

/**
 * Playground bots: the range's target character (same model, hitboxes
 * and rates as the dummies), moved by the arena of the map that is
 * played (bot-arena.ts). They are entries of the shared target list, so shots,
 * damage, kills and respawns go through the normal target path; on respawn the
 * arena puts a bot somewhere else.
 * Our own motion moves them (runtime/target-motion.ts). He falls by himself, and
 * his gun beside him (runtime/target-fall.ts).
 * While the bot arena section is off (`active` false) the bots and their guns
 * are hidden and not stepped; they stay mounted so turning on is instant. So
 * are the bots a challenge leaves out (`TargetCast`); those it takes move by its
 * pattern, seed and level, whatever the plates say.
 */

/** The most bots of any map: they share one buffer of guns, of which only as many are drawn as the map has bots. */
const MOST_BOTS = 8;

// ── Bot guns ──────────────────────────────────────────────────
// Every bot holds a Forge: one merged geometry drawn as one InstancedMesh
// (one draw call, plus one per shadow pass, for all bots). Each bot writes
// its slot from its right-hand bone once that is posed.

const BOT_GUN_URL = "/assets/weapons/gt_wpn_forge.glb";
/** The gun GLB (barrel +Z) in the weapon group frame (barrel +X); see WeaponModels.ts. */
const GUN_TO_WEAPON_GROUP = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, Math.PI / 2, 0));
const HIDDEN_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const _bonePos = new THREE.Vector3();
const _boneQuat = new THREE.Quaternion();
const _boneScale = new THREE.Vector3();
const _gunPos = new THREE.Vector3();
const _gunQuat = new THREE.Quaternion();
const _gunScale = new THREE.Vector3();
const _gunMatrix = new THREE.Matrix4();

function isRightHandBone(name: string) {
  const normalized = normalizeBoneName(name).toLowerCase();
  return normalized.includes("righthand") ||
    normalized.includes("right_hand") ||
    normalized.includes("r_hand") ||
    normalized.includes("hand_r") ||
    normalized === "hand.r";
}

/** The Forge's meshes (one material) merged into one geometry in the gun's frame. */
async function buildBotGunMesh(count: number): Promise<THREE.InstancedMesh | null> {
  const gun = await loadGlbAsset(BOT_GUN_URL);
  if (!gun) return null;
  gun.updateMatrixWorld(true);
  const toGun = new THREE.Matrix4().copy(gun.matrixWorld).invert();
  const geometries: THREE.BufferGeometry[] = [];
  let material: THREE.Material | null = null;
  gun.traverse((child) => {
    const mesh = child as THREE.Mesh;
    if (!mesh.isMesh || !mesh.visible) return;
    const meshMaterial = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    material ??= meshMaterial;
    if (meshMaterial !== material) return;
    const geometry = mesh.geometry.clone();
    geometry.applyMatrix4(new THREE.Matrix4().multiplyMatrices(toGun, mesh.matrixWorld));
    geometries.push(geometry);
  });
  if (!material || geometries.length === 0) return null;
  const merged = mergeGeometries(geometries, false);
  for (const geometry of geometries) geometry.dispose();
  if (!merged) return null;
  const instanced = new THREE.InstancedMesh(merged, material, count);
  instanced.name = "playground-bot-guns";
  // The slots move every frame and span the arena: skip the stale bound.
  instanced.frustumCulled = false;
  for (let index = 0; index < count; index += 1) instanced.setMatrixAt(index, HIDDEN_MATRIX);
  instanced.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
  return instanced;
}

function useBotGuns(count: number, shadows: boolean) {
  const [mesh, setMesh] = useState<THREE.InstancedMesh | null>(null);
  useEffect(() => {
    let disposed = false;
    let built: THREE.InstancedMesh | null = null;
    void buildBotGunMesh(count).then((instanced) => {
      if (disposed) {
        instanced?.geometry.dispose();
        instanced?.dispose();
        return;
      }
      built = instanced;
      setMesh(instanced);
    });
    return () => {
      disposed = true;
      // The material belongs to the cached GLB (the player's Forge shares it).
      built?.geometry.dispose();
      built?.dispose();
    };
  }, [count]);
  useEffect(() => {
    if (!mesh) return;
    mesh.castShadow = shadows;
    mesh.receiveShadow = shadows;
  }, [mesh, shadows]);
  return mesh;
}

/** Puts gun slot `index` in `hand` (or hides it), in world space. The hand's world matrix has to be this frame's. */
function placeBotGun(
  guns: THREE.InstancedMesh,
  index: number,
  hand: THREE.Bone | null,
  attach: HandAttachPose,
  visible: boolean,
  scale: number,
) {
  if (!visible || !hand) {
    guns.setMatrixAt(index, HIDDEN_MATRIX);
  } else {
    hand.matrixWorld.decompose(_bonePos, _boneQuat, _boneScale);
    // A made grip is in metres, for the body at the height it has in the game.
    _gunPos.copy(attach.position).multiplyScalar(scale).applyQuaternion(_boneQuat).add(_bonePos);
    _gunQuat.copy(_boneQuat).multiply(attach.quaternion).multiply(GUN_TO_WEAPON_GROUP);
    _gunScale.setScalar(scale);
    guns.setMatrixAt(index, _gunMatrix.compose(_gunPos, _gunQuat, _gunScale));
  }
  guns.instanceMatrix.needsUpdate = true;
}

const BotActor = memo(function BotActor({
  kept,
  arena,
  target,
  shadows,
  reveal,
  asset,
  visualRegistryRef,
  guns,
  gunIndex,
  gunAttach,
  handAttach,
  grip,
  active,
  inCast,
  play,
  ground,
}: {
  kept: KeptPlay;
  arena: BotArena;
  active: boolean;
  /** False: a challenge does without this one. */
  inCast: boolean;
  /** How the challenge wants it to move; null in free play. */
  play: CastPlay | null;
  /** What he falls on. */
  ground: FallWorld;
  target: TargetState;
  shadows: boolean;
  reveal: number;
  asset: TargetCharacterAsset;
  visualRegistryRef?: TargetVisualRegistryRef;
  guns: THREE.InstancedMesh | null;
  gunIndex: number;
  gunAttach: HandAttachPose;
  handAttach: WeaponHandAttach | null;
  /** The made hold of the bots' gun. */
  grip: GunGrip;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  const sim = useMemo(
    () => kept.get(`${arena.name}.${target.id}`, () => arena.make(target)),
    // The sim lives for the bot's lifetime; respawns reset it in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [arena, target.id],
  );
  const placedRef = useRef(arena.placed);
  const character = useMemo(
    () => (asset.model ? (SkeletonUtils.clone(asset.model) as THREE.Group) : null),
    [asset.model],
  );
  useSkeletonRelease(character);
  useTargetSignals(character, target);
  const handBone = useMemo(() => {
    let found: THREE.Bone | null = null;
    character?.traverse((child) => {
      if (!found && (child as THREE.Bone).isBone && isRightHandBone(child.name)) found = child as THREE.Bone;
    });
    return found as THREE.Bone | null;
  }, [character]);
  /** What it walked in this frame's step, for the bullets in the air. */
  const movedRef = useRef(new THREE.Vector3());
  const lodRef = useRef(createTargetAnimLod());
  /**
   * Switched together with his fall below, not React state: a frame between a
   * kill and the next render would move him on while he falls.
   */
  const deadRef = useRef(target.disabled);
  const wasDisabledRef = useRef(target.disabled);
  const lastHpRef = useRef(target.hp);

  const [flinch] = useState(() => new TargetFlinch());
  const motion = useMemo(
    () => (character && handAttach ? new BotMotion(character, handAttach, grip, lodRef.current, flinch) : null),
    [character, flinch, grip, handAttach],
  );
  const fall = useMemo(() => (character ? new TargetFall(character, lodRef.current) : null), [character]);

  // A hit that does not kill: the bot jukes after its reaction time.
  useEffect(() => {
    const lastHp = lastHpRef.current;
    lastHpRef.current = target.hp;
    if (target.hp < lastHp && target.hp > 0 && !target.disabled) {
      arena.hit(sim, play);
    }
  }, [arena, play, sim, target.disabled, target.hp]);

  useEffect(() => {
    if (character) attachTargetAnimLod(lodRef.current, character);
  }, [character]);

  useLayoutEffect(() => {
    if (!inCast) return;
    const { crowd } = arena;
    crowd.push(sim);
    return () => {
      crowd.splice(crowd.indexOf(sim), 1);
    };
  }, [arena, inCast, sim]);

  // Before its first step, which a frame may ask for ahead of the effect below.
  useLayoutEffect(() => {
    motion?.start(sim);
  }, [motion, sim]);

  /** In a challenge every life has random numbers of its own, so one bot's end does not shift the others. */
  const lifeRef = useRef<BotLife & { justBegun: boolean }>({
    id: target.id,
    number: 0,
    random: gameRandom,
    play: null,
    justBegun: false,
  });
  const beginLife = useCallback((of: CastPlay | null, number: number) => {
    const life = lifeRef.current;
    life.number = number;
    life.random = of ? createRandom(hashSeed(of.seed, gunIndex, number)) : gameRandom;
    life.play = of;
    fall?.rise();
    arena.respawn(sim, camera.position, life);
    motion?.start(sim);
    forceTargetAnimStep(lodRef.current);
  }, [arena, camera, fall, gunIndex, motion, sim]);

  // A challenge begins or is over.
  const playedRef = useRef<CastPlay | null>(null);
  useLayoutEffect(() => {
    if (playedRef.current === play) return;
    playedRef.current = play;
    beginLife(play, 0);
    lifeRef.current.justBegun = true;
  }, [beginLife, play]);

  useEffect(() => {
    if (character) character.userData.posedWhenDrawn = true;
    if (deadRef.current) return;
    motion?.start(sim);
    forceTargetAnimStep(lodRef.current);
  }, [character, motion, sim]);

  // The gun follows the hand of a body that is posed as it is drawn.
  useEffect(() => {
    const lod = lodRef.current;
    if (!motion || !guns) return;
    // (Also called for a body that is not drawn.)
    lod.posed = () => {
      if (!fall?.down) placeBotGun(guns, gunIndex, handBone, gunAttach, inCast, groupRef.current?.scale.x ?? 1);
    };
    forceTargetAnimStep(lod);
    return () => {
      lod.posed = null;
    };
  }, [fall, gunAttach, gunIndex, guns, handBone, inCast, motion]);

  // All guns are one mesh, so the one of a bot that is not there is put away by itself.
  useEffect(() => {
    if (!inCast && guns) placeBotGun(guns, gunIndex, null, gunAttach, false, 1);
  }, [gunAttach, gunIndex, guns, inCast]);

  // Death and respawn.
  useEffect(() => {
    const wasDisabled = wasDisabledRef.current;
    wasDisabledRef.current = target.disabled;
    if (target.disabled) {
      if (fall && !fall.down) {
        flinch.clear();
        const root = groupRef.current;
        // Taken over from the canvas before: he lies there already.
        if (wasDisabled) root?.updateWorldMatrix(true, true);
        if (guns && wasDisabled) placeBotGun(guns, gunIndex, handBone, gunAttach, true, root?.scale.x ?? 1);
        guns?.getMatrixAt(gunIndex, _gunMatrix);
        fall.start(ground, sim.y ?? 0, sim.vx, sim.vz, guns ? _gunMatrix : null, wasDisabled);
      }
      sim.vx = 0;
      sim.vz = 0;
      deadRef.current = true;
    } else if (wasDisabled) {
      fall?.rise();
      const life = lifeRef.current;
      if (!life.justBegun) beginLife(play, life.number + 1);
      deadRef.current = false;
    }
    lifeRef.current.justBegun = false;
  }, [beginLife, fall, flinch, ground, gunAttach, gunIndex, guns, handBone, play, sim, target.disabled]);

  useEffect(() => {
    if (!character) return;
    character.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const material of materials) {
        material.transparent = reveal < 0.999;
        material.opacity = reveal;
      }
    });
  }, [character, reveal, shadows]);

  useEffect(() => {
    const registry = visualRegistryRef?.current;
    const root = groupRef.current;
    if (!registry) return;
    if (!root || !character) {
      registry.delete(target.id);
      return;
    }
    const handle = resolveTargetVisualHandle(target.id, root, character);
    if (handle) {
      handle.moved = movedRef.current;
      handle.flinch = flinch;
      handle.fall = fall;
      registry.set(target.id, handle);
    }
    return () => {
      if (registry.get(target.id)?.root === root) registry.delete(target.id);
    };
  }, [character, fall, flinch, target.id, visualRegistryRef]);

  // Dev (?behaviour): what this bot shows, and its sim from a known start.
  useEffect(() => registerProbeLod(target.id, lodRef.current), [target.id]);
  useEffect(() => {
    return registerProbeReset(`bot:${target.id}`, () => {
      Object.assign(sim, arena.make(target));
      motion?.start(sim);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [arena, motion, sim, target.facingYaw, target.id, target.position]);
  useEffect(() => {
    const head = findProbeBone(character, "Head");
    const joints = character ? findProbeJoints(character) : [];
    return registerProbeSource("bots", target.id, () => {
      if (!head || !handBone || !guns) return null;
      guns.getMatrixAt(gunIndex, _gunMatrix);
      return {
        visible: groupRef.current?.visible,
        sim: { ...sim },
        head: probeMatrix(head.matrixWorld),
        hand: probeMatrix(handBone.matrixWorld),
        gun: probeMatrix(_gunMatrix),
        joints: probeTurns(joints),
        wait: lodRef.current.wait,
      };
    });
  }, [character, gunIndex, guns, handBone, motion, sim, target.id]);

  useActorFrame((state, delta, live) => {
    const group = groupRef.current;
    if (!active) return;
    if (!group || reveal <= 0.01) {
      if (guns) placeBotGun(guns, gunIndex, null, gunAttach, false, 1);
      return;
    }

    if (placedRef.current !== arena.placed) {
      placedRef.current = arena.placed;
      motion?.start(sim);
      forceTargetAnimStep(lodRef.current);
    }
    const prevX = sim.x;
    const prevY = sim.y ?? 0;
    const prevZ = sim.z;
    const prevYaw = sim.yaw;
    const dead = deadRef.current;
    if (!dead && live) arena.step(sim, delta, camera.position, lifeRef.current);
    const y = sim.y ?? 0;
    movedRef.current.set(sim.x - prevX, y - prevY, sim.z - prevZ);
    const moved = sim.x !== prevX || sim.z !== prevZ || sim.yaw !== prevYaw;
    group.position.set(sim.x, y, sim.z);
    group.rotation.y = sim.yaw;

    if (dead && fall?.down) {
      if (fall.step(delta) && guns && fall.placeGun(_gunMatrix)) {
        guns.setMatrixAt(gunIndex, _gunMatrix);
        guns.instanceMatrix.needsUpdate = true;
      }
      return;
    }
    if (!motion) {
      if (guns) placeBotGun(guns, gunIndex, null, gunAttach, false, 1);
      return false;
    }
    if (!live || flinch.on) forceTargetAnimStep(lodRef.current);
    // eslint-disable-next-line no-restricted-syntax -- real time: only tells frames apart
    beginTargetAnimLodFrame(camera, state.clock.elapsedTime);
    const step = stepMotionLod(lodRef.current, group, camera, delta, false);
    if (step > 0) motion.step(sim, step);
    // Between two poses he keeps his last one, but follows his root.
    else if (moved) lodRef.current.frozen = false;
  }, [arena, character, fall, guns, motion]);

  const scale = targetDummyGroupScale(reveal);
  return (
    <group
      ref={groupRef}
      position={[sim.x, sim.y ?? 0, sim.z]}
      rotation={[0, sim.yaw, 0]}
      scale={scale}
      visible={active && reveal > 0.01}
    >
      {character ? <primitive object={character} /> : null}
      {active && !target.disabled && reveal >= 0.55 && target.hp < target.maxHp
        ? <HPBar hp={target.hp} maxHp={target.maxHp} />
        : null}
    </group>
  );
});

export function PlaygroundBots({
  kept,
  arena,
  store,
  shadows,
  reveal,
  color,
  loadCharacterAsset = true,
  visualRegistryRef,
  active,
  runtimeRef,
  ground,
}: {
  kept: KeptPlay;
  /** How they move on the map that is played. */
  arena: BotArena;
  store: TargetStore;
  shadows: boolean;
  reveal: number;
  /** Colour of the robots (settings). */
  color: TargetColor;
  loadCharacterAsset?: boolean;
  visualRegistryRef?: TargetVisualRegistryRef;
  /** The bot arena section is on. */
  active: boolean;
  /** Where the player is. */
  runtimeRef: RefObject<GameplayRuntimeHandle | null>;
  /** What they fall on. */
  ground: FallWorld;
}) {
  const targets = useTargets(store);
  const cast = useTargetCast(store);
  const asset = useTargetCharacterAsset(loadCharacterAsset, color);
  const guns = useBotGuns(MOST_BOTS, shadows);
  const botCount = useMemo(() => targets.filter(({ kind }) => kind === "bot").length, [targets]);
  useLayoutEffect(() => {
    if (guns) guns.count = Math.min(botCount, MOST_BOTS);
  }, [botCount, guns]);
  useRangeFrame(({ camera }, delta) => {
    if (!active || !arena.meet) return;
    const feet = runtimeRef.current?.getPlayerPosition();
    if (feet) arena.meet(feet, camera.position.y, delta);
  });
  const handAttach = useMemo(() => createWeaponHandAttach(ROBOT.weaponAttach), []);
  const grip = getBodyGrips(ROBOT.gripsOf)!.guns.forge!;
  const gunAttach = useMemo(
    (): HandAttachPose => ({
      position: grip.right.wrist.clone().negate().applyQuaternion(_boneQuat.copy(grip.right.turn).invert()),
      quaternion: grip.right.turn.clone().invert().multiply(_gunQuat.copy(GUN_TO_WEAPON_GROUP).invert()),
    }),
    [grip],
  );
  let gunIndex = 0;
  return (
    <group name="playground-bots">
      {guns ? <primitive object={guns} visible={active} /> : null}
      {targets.map((target) =>
        target.kind === "bot"
          ? (
            <BotActor
              key={target.id}
              kept={kept}
              arena={arena}
              target={target}
              shadows={shadows}
              reveal={reveal}
              asset={asset}
              visualRegistryRef={visualRegistryRef}
              guns={guns}
              gunIndex={Math.min(gunIndex++, MOST_BOTS - 1)}
              gunAttach={gunAttach}
              handAttach={handAttach}
              grip={grip}
              active={active && (!cast || cast.ids.has(target.id))}
              inCast={!cast || cast.ids.has(target.id)}
              ground={ground}
              play={cast?.ids.has(target.id) ? cast.play : null}
            />
          )
          : null
      )}
    </group>
  );
}
