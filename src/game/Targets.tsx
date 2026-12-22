import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import * as SkeletonUtils from "three/examples/jsm/utils/SkeletonUtils.js";
import { gameNow } from "./game-clock";
import { type TargetStore, useTargets } from "./targets/target-store";
import type { TargetColor, TargetState } from "./types";
import { type CharacterModelOverride } from "./scene/CharacterModel";
import { HitboxDebugOverlay } from "./scene/HitboxDebug";
import { HITBOX_DEBUG_ENABLED, hitboxDebugMotion } from "./scene/hitbox-debug";
import { useTargetHitFlash } from "./scene/target-look";
import { TargetMeshLod } from "./scene/TargetMeshLod";
import {
  attachTargetAnimLod,
  beginTargetAnimLodFrame,
  createTargetAnimLod,
  forceTargetAnimStep,
  stepTargetAnimLod,
} from "./scene/runtime/target-anim-lod";
import {
  findProbeBone,
  probeClips,
  probeMatrix,
  probePosition,
  registerProbeLod,
  registerProbeSource,
} from "./scene/runtime/behaviour-probe";
import {
  T,
  TARGET_HP_BAR_Y,
  resolveTargetVisualHandle,
  targetDummyGroupScale,
  useTargetCharacterAsset,
  type TargetCharacterAsset,
  type TargetVisualRegistryRef,
} from "./target-logic";

type TargetsProps = {
  store: TargetStore;
  shadows: boolean;
  reveal: number;
  /** Clothing colour (settings). */
  color: TargetColor;
  loadCharacterAsset?: boolean;
  onReadyChange?: (ready: boolean) => void;
  characterOverride?: CharacterModelOverride;
  visualRegistryRef?: TargetVisualRegistryRef;
  /**
   * The range dummies are on (playground target lanes). Off: not updated,
   * not drawn, and (hidden root) not hit. Default on.
   */
  active?: boolean;
};

const _hpBarParentQuat = new THREE.Quaternion();

const HP_BAR_WIDTH = 1.0;
const HP_BAR_HEIGHT = 0.12;

// Shared by every bar: a bar appears on a hit, which is no time to build these.
const hpBarPlane = new THREE.PlaneGeometry(1, 1);
const hpBarFrame = new THREE.MeshBasicMaterial({
  color: "#000000",
  opacity: 0.6,
  transparent: true,
});
const hpBarEmpty = new THREE.MeshBasicMaterial({ color: "#1a1a1a" });
const hpBarHigh = new THREE.MeshBasicMaterial({ color: "#4ade80" });
const hpBarHalf = new THREE.MeshBasicMaterial({ color: "#facc15" });
const hpBarLow = new THREE.MeshBasicMaterial({ color: "#ef4444" });

export const HPBar = memo(
  function HPBar({ hp, maxHp }: { hp: number; maxHp: number }) {
    const camera = useThree((state) => state.camera);
    const groupRef = useRef<THREE.Group>(null);

    useFrame(() => {
      const group = groupRef.current;
      if (!group || !group.parent) return;
      // Compensate for parent rotation so the bar always truly faces the camera
      // localQuat = inverse(parentWorldQuat) * cameraQuat
      group.parent.getWorldQuaternion(_hpBarParentQuat);
      _hpBarParentQuat.invert();
      group.quaternion.copy(camera.quaternion).premultiply(_hpBarParentQuat);
    });

    const ratio = Math.max(0, hp / maxHp);
    const fillWidth = HP_BAR_WIDTH * ratio;
    const fill = ratio > 0.5 ? hpBarHigh : ratio > 0.25 ? hpBarHalf : hpBarLow;

    return (
      <group ref={groupRef} position={[0, TARGET_HP_BAR_Y, 0]}>
        <mesh
          geometry={hpBarPlane}
          material={hpBarFrame}
          position={[0, 0, -0.005]}
          scale={[HP_BAR_WIDTH + 0.06, HP_BAR_HEIGHT + 0.06, 1]}
          dispose={null}
        />
        <mesh
          geometry={hpBarPlane}
          material={hpBarEmpty}
          position={[0, 0, -0.003]}
          scale={[HP_BAR_WIDTH, HP_BAR_HEIGHT, 1]}
          dispose={null}
        />
        {fillWidth > 0.001
          ? (
            <mesh
              geometry={hpBarPlane}
              material={fill}
              position={[(fillWidth - HP_BAR_WIDTH) / 2, 0, 0]}
              scale={[fillWidth, HP_BAR_HEIGHT, 1]}
              dispose={null}
            />
          )
          : null}
      </group>
    );
  },
);

const TargetDummy = memo(function TargetDummy({
  target,
  shadows,
  reveal,
  characterAsset,
  visualRegistryRef,
  active,
}: {
  target: TargetState;
  shadows: boolean;
  reveal: number;
  characterAsset: TargetCharacterAsset;
  visualRegistryRef?: TargetVisualRegistryRef;
  active: boolean;
}) {
  const [x, baseY, z] = target.position;
  const characterMixerRef = useRef<THREE.AnimationMixer | null>(null);
  const idleActionRef = useRef<THREE.AnimationAction | null>(null);
  const deathActionRef = useRef<THREE.AnimationAction | null>(null);
  const groupRef = useRef<THREE.Group>(null);
  const previousDisabledRef = useRef(target.disabled);
  const [showDeathPose, setShowDeathPose] = useState(false);
  const characterInstance = useMemo(
    () => (characterAsset.model
      ? (SkeletonUtils.clone(characterAsset.model) as THREE.Group)
      : null),
    [characterAsset.model],
  );
  useTargetHitFlash(characterInstance, characterAsset.look, target.hitUntil);
  // Perf: far and off-screen targets animate at a lower rate (target-anim-lod.ts).
  const camera = useThree((state) => state.camera);
  const animLodRef = useRef(createTargetAnimLod());
  useEffect(() => {
    if (characterInstance) attachTargetAnimLod(animLodRef.current, characterInstance);
  }, [characterInstance]);

  useEffect(() => {
    if (!characterInstance) return;

    if (characterAsset.idleClip) {
      const mixer = new THREE.AnimationMixer(characterInstance);
      const idleAction = mixer.clipAction(characterAsset.idleClip);
      idleAction.setLoop(THREE.LoopRepeat, Infinity);
      idleAction.play();
      idleActionRef.current = idleAction;

      if (characterAsset.deathClip) {
        const deathAction = mixer.clipAction(characterAsset.deathClip);
        deathAction.setLoop(THREE.LoopOnce, 1);
        deathAction.clampWhenFinished = true;
        deathAction.enabled = true;
        deathActionRef.current = deathAction;
      }

      characterMixerRef.current = mixer;

      return () => {
        mixer.stopAllAction();
        characterMixerRef.current = null;
        idleActionRef.current = null;
        deathActionRef.current = null;
      };
    }

    return undefined;
  }, [characterAsset.deathClip, characterAsset.idleClip, characterInstance]);

  // Layout effect: the death pose is on in the same commit as the kill. A plain
  // effect runs after it, and frames drawn in between showed no body at all.
  useLayoutEffect(() => {
    const wasDisabled = previousDisabledRef.current;
    previousDisabledRef.current = target.disabled;

    if (target.disabled) {
      if (!wasDisabled) {
        const deathAction = deathActionRef.current;
        if (deathAction) {
          idleActionRef.current?.fadeOut(0.08);
          deathAction.reset();
          deathAction.paused = false;
          deathAction.timeScale = 1;
          deathAction.play();
          setShowDeathPose(true);
        }
      }
      return;
    }

    if (wasDisabled) {
      const deathAction = deathActionRef.current;
      if (deathAction) {
        deathAction.stop();
      }
      const idleAction = idleActionRef.current;
      if (idleAction) {
        idleAction.reset();
        idleAction.enabled = true;
        idleAction.setEffectiveTimeScale(1);
        idleAction.setEffectiveWeight(1);
        // No fade: with nothing to fade from, the arms would swing down from the rest pose.
        idleAction.play();
      }
      // At the lower animation rate the body would stand up a few frames late.
      forceTargetAnimStep(animLodRef.current);
      setShowDeathPose(false);
    }
  }, [target.disabled]);

  useEffect(() => {
    if (!characterInstance) return;
    characterInstance.traverse((child) => {
      if (!(child as THREE.Mesh).isMesh) return;
      const mesh = child as THREE.Mesh;
      mesh.castShadow = shadows;
      mesh.receiveShadow = shadows;
      const materials = Array.isArray(mesh.material)
        ? mesh.material
        : [mesh.material];
      for (const material of materials) {
        material.transparent = reveal < 0.999;
        material.opacity = reveal;
      }
    });
  }, [characterInstance, reveal, shadows]);

  useEffect(() => {
    const registry = visualRegistryRef?.current;
    const root = groupRef.current;
    if (!registry) {
      return;
    }

    if (!root || !characterInstance) {
      registry.delete(target.id);
      return;
    }

    const handle = resolveTargetVisualHandle(target.id, root, characterInstance);
    if (handle) {
      registry.set(target.id, handle);
    } else {
      registry.delete(target.id);
    }

    return () => {
      const current = registry.get(target.id);
      if (current?.root === root) {
        registry.delete(target.id);
      }
    };
  }, [characterInstance, target.id, visualRegistryRef]);

  // Dev (?behaviour): what this dummy shows, in full for a near and a far one.
  useEffect(() => registerProbeLod(target.id, animLodRef.current), [target.id]);
  useEffect(() => {
    const head = findProbeBone(characterInstance, "Head");
    const hand = findProbeBone(characterInstance, "RightHand");
    const full = target.id === "t4" || target.id === "t23";
    return registerProbeSource("dummies", target.id, () => {
      const mixer = characterMixerRef.current;
      if (!mixer || !head || !hand) return null;
      return {
        visible: groupRef.current?.visible,
        mixerTime: mixer.time,
        clips: probeClips(mixer),
        head: full ? probeMatrix(head.matrixWorld) : probePosition(head),
        hand: full ? probeMatrix(hand.matrixWorld) : null,
      };
    });
  }, [characterInstance, target.id]);

  const debugActionRef = useRef<{ name: string; action: THREE.AnimationAction } | null>(null);
  const debugStrafeTimeRef = useRef(0);

  useFrame((state, delta) => {
    if (!active || reveal <= 0.01 || (target.disabled && !showDeathPose)) return;
    if (HITBOX_DEBUG_ENABLED) {
      // Dev hitbox checks need every frame posed, so skip the animation LOD.
      applyDebugMotion(delta);
      characterMixerRef.current?.update(delta);
      return;
    }
    const mixer = characterMixerRef.current;
    const root = groupRef.current;
    if (!mixer || !root) return;
    // eslint-disable-next-line no-restricted-syntax -- real time: only tells frames apart
    beginTargetAnimLodFrame(camera, state.clock.elapsedTime);
    const step = stepTargetAnimLod(
      animLodRef.current,
      root,
      camera,
      delta,
      target.disabled || reveal < 0.999,
    );
    if (step > 0) mixer.update(step);
  });

  /** Dev only (?hitboxes): plays a moving clip and strafes the target. */
  function applyDebugMotion(delta: number) {
    const motion = hitboxDebugMotion.get(target.id);
    const mixer = characterMixerRef.current;
    const group = groupRef.current;
    const current = debugActionRef.current;
    const clipName = motion && !target.disabled ? motion.clip ?? null : null;
    if (current && current.name !== clipName) {
      current.action.stop();
      debugActionRef.current = null;
      if (!target.disabled) idleActionRef.current?.reset().play();
    }
    if (clipName && !debugActionRef.current && mixer) {
      const clip = characterAsset.debugClips?.get(clipName);
      if (clip) {
        idleActionRef.current?.stop();
        const action = mixer.clipAction(clip);
        action.setLoop(THREE.LoopRepeat, Infinity);
        action.reset().play();
        debugActionRef.current = { name: clipName, action };
      }
    }
    if (!group) return;
    const strafe = motion?.strafe ?? 0;
    if (strafe > 0 && !target.disabled) {
      debugStrafeTimeRef.current += delta;
      const speed = motion?.speed ?? 3;
      const period = (4 * strafe) / Math.max(0.01, speed);
      const phase = (debugStrafeTimeRef.current % period) / period;
      const offset = strafe * (phase < 0.5 ? phase * 4 - 1 : 3 - phase * 4);
      group.position.set(
        x + Math.cos(target.facingYaw) * offset,
        baseY,
        z - Math.sin(target.facingYaw) * offset,
      );
    } else {
      group.position.set(x, baseY, z);
    }
  }

  const scale = targetDummyGroupScale(reveal);
  const visible = active && reveal > 0.01 && (!target.disabled || showDeathPose);

  return (
    <group
      ref={groupRef}
      position={[x, baseY, z]}
      rotation={[0, target.facingYaw, 0]}
      scale={scale}
      visible={visible}
    >
      {characterInstance
        ? <primitive object={characterInstance} renderOrder={0} />
        : (
          <mesh
            position={[0, 0.95 * T, 0]}
            castShadow={shadows}
            receiveShadow={shadows}
            renderOrder={0}
          >
            <sphereGeometry args={[0.085 * T, 12, 12]} />
            <meshStandardMaterial
              color="#e8d5b7"
              transparent={reveal < 0.999}
              opacity={reveal}
            />
          </mesh>
        )}
      {active && !target.disabled && reveal >= 0.55 && target.hp < target.maxHp
        ? <HPBar hp={target.hp} maxHp={target.maxHp} />
        : null}
    </group>
  );
});

/** Static range dummies; playground bots and drones are drawn by their own systems. */
function isDummyTarget(target: TargetState) {
  return !target.kind || target.kind === "dummy";
}

export function Targets({
  store,
  shadows,
  reveal,
  color,
  loadCharacterAsset = true,
  onReadyChange,
  characterOverride,
  visualRegistryRef,
  active = true,
}: TargetsProps) {
  const targets = useTargets(store);
  const characterAsset = useTargetCharacterAsset(loadCharacterAsset, color, characterOverride);
  const assetReady = characterAsset.ready;

  useEffect(() => {
    onReadyChange?.(assetReady);
  }, [assetReady, onReadyChange]);

  // Dev (?behaviour): every target's state as last rendered.
  const targetsRef = useRef(targets);
  useEffect(() => {
    targetsRef.current = targets;
  }, [targets]);
  useEffect(() => registerProbeSource("targets", "all", () =>
    Object.fromEntries(targetsRef.current.map(({ id, hp, disabled, hitUntil }) => [
      id,
      [hp, disabled, Math.max(0, hitUntil - gameNow())],
    ]))), []);

  return (
    <group>
      <TargetMeshLod registryRef={visualRegistryRef} />
      {HITBOX_DEBUG_ENABLED
        ? <HitboxDebugOverlay registryRef={visualRegistryRef} targets={targets} />
        : null}
      {targets.filter(isDummyTarget).map((target) => (
        <TargetDummy
          key={target.id}
          target={target}
          shadows={shadows}
          reveal={reveal}
          characterAsset={characterAsset}
          visualRegistryRef={visualRegistryRef}
          active={active}
        />
      ))}
    </group>
  );
}
