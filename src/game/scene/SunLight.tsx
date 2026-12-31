import { type MutableRefObject, useEffect, useLayoutEffect, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { ShadowQuality } from "../types";
import type { TargetVisualHandle } from "../target-logic";
import {
  applyCasterShadowFlags,
  getCasterInfo,
  getShadowCasters,
  type ShadowCaster,
} from "./runtime/shadow-casters";
import {
  keyLight,
  setKeyDirection,
  SHADOW_FAR,
  SHADOW_NEAR,
  SUN_DISTANCE,
  SUN_SHADOW_PROFILES,
  snapShadowFocus,
  sunShadowState,
} from "./runtime/sun-shadow";

/** The focus sits this share of the box ahead of the camera, along the view. */
const FOCUS_AHEAD = 0.5;
/** A target farther than this outside the box (metres) casts no shadow. */
const CASTER_MARGIN = 3;

const _focus = new THREE.Vector3();
const _forward = new THREE.Vector3();
const _rootPos = new THREE.Vector3();

type SunLightProps = {
  intensity: number;
  color: THREE.ColorRepresentation;
  /** Toward the light. */
  direction: THREE.Vector3;
  /** Real-time shadows on (the setting, and the live world showing). */
  shadows: boolean;
  quality: ShadowQuality;
  targetVisualRegistryRef?: MutableRefObject<Map<string, TargetVisualHandle>>;
};

/**
 * The sun: a directional light whose shadow box follows the camera
 * (sun-shadow.ts). It also decides which characters cast and receive this
 * frame: only those inside the box cast (so the blob shadows know who has a
 * real one), and on the cheap profile the characters do not receive.
 */
export function SunLight({
  intensity,
  color,
  direction,
  shadows,
  quality,
  targetVisualRegistryRef,
}: SunLightProps) {
  const lightRef = useRef<THREE.DirectionalLight>(null);
  const profile = SUN_SHADOW_PROFILES[quality];

  useLayoutEffect(() => setKeyDirection(direction), [direction]);

  useEffect(() => {
    const light = lightRef.current;
    if (!light) return;
    const half = profile.boxSize / 2;
    const camera = light.shadow.camera;
    camera.left = -half;
    camera.right = half;
    camera.top = half;
    camera.bottom = -half;
    camera.near = SHADOW_NEAR;
    camera.far = SHADOW_FAR;
    camera.updateProjectionMatrix();
    light.shadow.bias = profile.bias;
    light.shadow.normalBias = profile.normalBias;
    light.shadow.radius = profile.radius;
    if (light.shadow.mapSize.x !== profile.mapSize) {
      light.shadow.mapSize.set(profile.mapSize, profile.mapSize);
      // A new size needs a new render target.
      light.shadow.map?.dispose();
      light.shadow.map = null;
    }
  }, [profile]);

  useEffect(() => () => {
    sunShadowState.active = false;
  }, []);

  useFrame((state) => {
    const light = lightRef.current;
    if (!light) return;
    sunShadowState.active = shadows;

    const camera = state.camera;
    camera.getWorldDirection(_forward);
    _forward.y = 0;
    if (_forward.lengthSq() < 1e-6) _forward.set(0, 0, -1);
    _forward.normalize();
    _focus.setFromMatrixPosition(camera.matrixWorld);
    _focus.y = 0;
    _focus.addScaledVector(_forward, profile.boxSize * 0.5 * FOCUS_AHEAD);
    snapShadowFocus(_focus, profile);

    light.position.copy(_focus).addScaledVector(keyLight.direction, SUN_DISTANCE);
    light.target.position.copy(_focus);
    light.updateMatrixWorld();
    light.target.updateMatrixWorld();

    if (!shadows) return;
    _flags.reach = profile.boxSize / 2 + CASTER_MARGIN;
    _flags.receive = profile.fullScene;
    targetVisualRegistryRef?.current.forEach(flagTarget);
    getShadowCasters().forEach(flagCaster);
  });

  return (
    <directionalLight
      ref={lightRef}
      intensity={intensity}
      color={color}
      castShadow={shadows}
    />
  );
}

const _rel = new THREE.Vector3();
const _flags = { reach: 0, receive: true };

/** Targets and bots cast only inside the shadow box (plus a margin). */
function flagTarget(handle: TargetVisualHandle) {
  handle.root.getWorldPosition(_rootPos);
  applyCasterShadowFlags(
    getCasterInfo(handle.root),
    isInsideBox(_rootPos, _flags.reach),
    _flags.receive,
  );
}

/** Registered casters (the player) are always near the camera. */
function flagCaster(caster: ShadowCaster) {
  applyCasterShadowFlags(getCasterInfo(caster.root), true, _flags.receive);
}

/** Inside the shadow box (grown by `reach - half`) in the light's right/up axes. */
function isInsideBox(position: THREE.Vector3, reach: number): boolean {
  _rel.copy(position).sub(_focus);
  return Math.abs(_rel.dot(keyLight.right)) < reach && Math.abs(_rel.dot(keyLight.up)) < reach;
}
