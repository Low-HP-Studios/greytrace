import { useEffect } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import type { TargetVisualHandle, TargetVisualRegistryRef } from "../target-logic";
import { HITBOX_DEBUG_ENABLED } from "./hitbox-debug";
import { updateCharacterMeshLod } from "./runtime/character-mesh-lod";
import { PERF_PROBE_ENABLED } from "./runtime/perf-probe";

/**
 * Test hook, with `?perfprobe` or `?hitboxes` only: `window.__meshLod.force`
 * pins every target to a mesh level (0 full, 1, 2) or, as null, lets the size
 * decide; `list()` gives each target's level and height in pixels. `?hitboxes`
 * starts on the full meshes, since its tools compare hitboxes with the drawn mesh.
 */
const debug: { force: 0 | 1 | 2 | null } = { force: HITBOX_DEBUG_ENABLED ? 0 : null };

const _cameraPosition = new THREE.Vector3();
const _frame = { pixelsPerUnit: 0 };

function updateTarget(handle: TargetVisualHandle) {
  if (!handle.meshLod || !handle.root.visible) return;
  updateCharacterMeshLod(
    handle.meshLod,
    handle.root,
    _cameraPosition,
    _frame.pixelsPerUnit,
    debug.force,
  );
}

/** Picks the mesh detail and moves the culling bounds of every target and bot. */
export function TargetMeshLod({ registryRef }: { registryRef?: TargetVisualRegistryRef }) {
  useEffect(() => {
    if (!PERF_PROBE_ENABLED && !HITBOX_DEBUG_ENABLED) return;
    (window as unknown as Record<string, unknown>).__meshLod = Object.assign(debug, {
      list: () =>
        [...(registryRef?.current.values() ?? [])]
          .filter((handle) => handle.meshLod)
          .map((handle) => ({
            id: handle.targetId,
            level: handle.meshLod!.level,
            pixels: handle.meshLod!.pixels,
            handle,
          })),
    });
  }, [registryRef]);

  useFrame((state) => {
    const registry = registryRef?.current;
    if (!registry) return;
    const camera = state.camera as THREE.PerspectiveCamera;
    _cameraPosition.setFromMatrixPosition(camera.matrixWorld);
    // projectionMatrix[5] is 1 / tan(half the vertical field of view), so a
    // scope's zoom counts; the drawing buffer height counts render scale.
    _frame.pixelsPerUnit = camera.projectionMatrix.elements[5] *
      state.size.height * state.viewport.dpr * 0.5;
    registry.forEach(updateTarget);
  });

  return null;
}
