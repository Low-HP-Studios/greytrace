import { memo, useEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import {
  HPBar,
  resolveTargetVisualHandle,
  type TargetCharacterAsset,
  targetDummyGroupScale,
  type TargetVisualRegistryRef,
  useTargetCharacterAsset,
} from "../../Targets";
import type { TargetState } from "../../types";
import type { CharacterModelOverride } from "../CharacterModel";
import type { GtClipName } from "../character-clip-set";
import { HITBOX_DEBUG_ENABLED } from "../hitbox-debug";
import {
  attachTargetAnimLod,
  beginTargetAnimLodFrame,
  createTargetAnimLod,
  stepTargetAnimLod,
} from "../runtime/target-anim-lod";
import { createBotSim, pickBotSpawn, resetBotSim, stepBotSim } from "./bot-brain";
import { BOT_ARENA, PLAYGROUND_BOTS } from "./layout";
import { BOT_SPEEDS, getPlaygroundHud } from "./playground-store";

/**
 * Playground bots: the range's target character (same model, clips, hitboxes
 * and animation LOD as the dummies), moved by bot-brain.ts. They are entries
 * of the shared target list, so shots, damage, kills and respawns go through
 * the normal target path; on respawn a bot appears at a new random spot.
 */

const BOT_CLIPS = [
  "rifleIdle",
  "rifleJog",
  "rifleJogBack",
  "rifleJogLeft",
  "rifleJogRight",
  "rifleCrouchIdle",
  "rifleCrouchWalk",
  "rifleCrouchWalkBack",
  "rifleCrouchWalkLeft",
  "rifleCrouchWalkRight",
] as const satisfies readonly GtClipName[];

type BotClip = (typeof BOT_CLIPS)[number];

/** Ground speed of each loop at 1x (character-clip-set.ts). */
const CLIP_SPEED: Partial<Record<BotClip, number>> = {
  rifleJog: 5.6,
  rifleJogBack: 4.2,
  rifleJogLeft: 4.5,
  rifleJogRight: 4.5,
  rifleCrouchWalk: 2.73,
  rifleCrouchWalkBack: 2.73,
  rifleCrouchWalkLeft: 2.73,
  rifleCrouchWalkRight: 2.73,
};

const CROSSFADE_S = 0.14;
const SPAWN_GAP_M = 5;
const PATTERN_BY_ID = new Map(PLAYGROUND_BOTS.map((bot) => [bot.id, bot.pattern]));

/** Live bot positions (spawn spacing). */
const livePositions = new Map<string, { x: number; z: number }>();

function pickClip(crouch: boolean, speed: number, forward: number, right: number): BotClip {
  if (speed < 0.35) return crouch ? "rifleCrouchIdle" : "rifleIdle";
  if (Math.abs(forward) >= Math.abs(right)) {
    if (crouch) return forward >= 0 ? "rifleCrouchWalk" : "rifleCrouchWalkBack";
    return forward >= 0 ? "rifleJog" : "rifleJogBack";
  }
  if (crouch) return right >= 0 ? "rifleCrouchWalkRight" : "rifleCrouchWalkLeft";
  return right >= 0 ? "rifleJogRight" : "rifleJogLeft";
}

const _spawn = { x: 0, z: 0 };

const BotActor = memo(function BotActor({
  target,
  shadows,
  reveal,
  asset,
  visualRegistryRef,
}: {
  target: TargetState;
  shadows: boolean;
  reveal: number;
  asset: TargetCharacterAsset;
  visualRegistryRef?: TargetVisualRegistryRef;
}) {
  const groupRef = useRef<THREE.Group>(null);
  const camera = useThree((state) => state.camera);
  const sim = useMemo(() => {
    const [x, , z] = target.position;
    return createBotSim(PATTERN_BY_ID.get(target.id) ?? "adad", x, z, target.facingYaw);
    // The sim lives for the bot's lifetime; respawns reset it in place.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [target.id]);
  const character = useMemo(
    () => (asset.model ? (SkeletonUtils.clone(asset.model) as THREE.Group) : null),
    [asset.model],
  );
  const lodRef = useRef(createTargetAnimLod());
  const mixerRef = useRef<THREE.AnimationMixer | null>(null);
  const actionsRef = useRef(new Map<string, THREE.AnimationAction>());
  const currentClipRef = useRef<string | null>(null);
  const deathRef = useRef<THREE.AnimationAction | null>(null);
  const [dead, setDead] = useState(target.disabled);
  const wasDisabledRef = useRef(target.disabled);

  useEffect(() => {
    if (character) attachTargetAnimLod(lodRef.current, character);
  }, [character]);

  useEffect(() => {
    livePositions.set(target.id, sim);
    return () => {
      livePositions.delete(target.id);
    };
  }, [sim, target.id]);

  useEffect(() => {
    if (!character || !asset.debugClips) return;
    const mixer = new THREE.AnimationMixer(character);
    const actions = actionsRef.current;
    actions.clear();
    for (const name of BOT_CLIPS) {
      const clip = asset.debugClips.get(name);
      if (!clip) continue;
      const action = mixer.clipAction(clip);
      action.setLoop(THREE.LoopRepeat, Infinity);
      actions.set(name, action);
    }
    if (asset.deathClip) {
      const death = mixer.clipAction(asset.deathClip);
      death.setLoop(THREE.LoopOnce, 1);
      death.clampWhenFinished = true;
      deathRef.current = death;
    }
    const idle = actions.get("rifleIdle");
    idle?.play();
    currentClipRef.current = idle ? "rifleIdle" : null;
    mixerRef.current = mixer;
    return () => {
      mixer.stopAllAction();
      mixerRef.current = null;
      deathRef.current = null;
      actions.clear();
      currentClipRef.current = null;
    };
  }, [asset.deathClip, asset.debugClips, character]);

  // Death and respawn.
  useEffect(() => {
    const wasDisabled = wasDisabledRef.current;
    wasDisabledRef.current = target.disabled;
    if (target.disabled && !wasDisabled) {
      const current = currentClipRef.current ? actionsRef.current.get(currentClipRef.current) : null;
      current?.fadeOut(0.08);
      currentClipRef.current = null;
      const death = deathRef.current;
      if (death) {
        death.reset();
        death.play();
      }
      sim.vx = 0;
      sim.vz = 0;
      setDead(true);
    } else if (!target.disabled && wasDisabled) {
      deathRef.current?.stop();
      const others: Array<{ x: number; z: number }> = [];
      for (const [id, position] of livePositions) if (id !== target.id) others.push(position);
      pickBotSpawn(BOT_ARENA.roam, others, SPAWN_GAP_M, _spawn);
      resetBotSim(sim, _spawn.x, _spawn.z);
      setDead(false);
    }
  }, [sim, target.disabled, target.id]);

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
    if (handle) registry.set(target.id, handle);
    return () => {
      if (registry.get(target.id)?.root === root) registry.delete(target.id);
    };
  }, [character, target.id, visualRegistryRef]);

  useFrame((state, delta) => {
    const group = groupRef.current;
    const mixer = mixerRef.current;
    if (!group || reveal <= 0.01) return;

    const prevX = sim.x;
    const prevZ = sim.z;
    const prevYaw = sim.yaw;
    if (!dead) {
      const speedScale = BOT_SPEEDS[getPlaygroundHud().botSpeed].scale;
      stepBotSim(sim, delta, BOT_ARENA.observer[0], BOT_ARENA.observer[1], speedScale, BOT_ARENA.roam);
    }
    const moved = sim.x !== prevX || sim.z !== prevZ || sim.yaw !== prevYaw;
    group.position.set(sim.x, 0, sim.z);
    group.rotation.y = sim.yaw;

    if (!mixer) return;
    if (!dead) {
      const forward = -Math.sin(sim.yaw) * sim.vx - Math.cos(sim.yaw) * sim.vz;
      const right = Math.cos(sim.yaw) * sim.vx - Math.sin(sim.yaw) * sim.vz;
      const clip = pickClip(sim.crouch, sim.speed, forward, right);
      const actions = actionsRef.current;
      if (clip !== currentClipRef.current) {
        const next = actions.get(clip);
        if (next) {
          const previous = currentClipRef.current ? actions.get(currentClipRef.current) : null;
          previous?.fadeOut(CROSSFADE_S);
          next.reset().fadeIn(CROSSFADE_S).play();
          currentClipRef.current = clip;
        }
      }
      const natural = CLIP_SPEED[clip];
      const action = actions.get(clip);
      if (action) {
        action.timeScale = natural ? THREE.MathUtils.clamp(sim.speed / natural, 0.6, 1.6) : 1;
      }
    }

    if (HITBOX_DEBUG_ENABLED) {
      mixer.update(delta);
      return;
    }
    beginTargetAnimLodFrame(camera, state.clock.elapsedTime);
    const step = stepTargetAnimLod(lodRef.current, group, camera, delta, dead || reveal < 0.999);
    if (step > 0) mixer.update(step);
    // A frozen skeleton keeps its last world pose (and bone texture); a bot
    // that moved must follow its root, so unfreeze it (the pose still steps
    // at the LOD rate).
    if (moved) lodRef.current.frozen = false;
  });

  const scale = targetDummyGroupScale(reveal);
  return (
    <group
      ref={groupRef}
      position={[sim.x, 0, sim.z]}
      rotation={[0, sim.yaw, 0]}
      scale={scale}
      visible={reveal > 0.01}
    >
      {character ? <primitive object={character} /> : null}
      {!target.disabled && reveal >= 0.55 && target.hp < target.maxHp
        ? <HPBar hp={target.hp} maxHp={target.maxHp} />
        : null}
    </group>
  );
});

export function PlaygroundBots({
  targets,
  shadows,
  reveal,
  loadCharacterAsset = true,
  characterOverride,
  visualRegistryRef,
}: {
  targets: readonly TargetState[];
  shadows: boolean;
  reveal: number;
  loadCharacterAsset?: boolean;
  characterOverride?: CharacterModelOverride;
  visualRegistryRef?: TargetVisualRegistryRef;
}) {
  const asset = useTargetCharacterAsset(loadCharacterAsset, characterOverride, BOT_CLIPS);
  return (
    <group name="playground-bots">
      {targets.map((target) =>
        target.kind === "bot"
          ? (
            <BotActor
              key={target.id}
              target={target}
              shadows={shadows}
              reveal={reveal}
              asset={asset}
              visualRegistryRef={visualRegistryRef}
            />
          )
          : null
      )}
    </group>
  );
}
