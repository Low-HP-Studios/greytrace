import { useEffect } from "react";
import type { TargetColor } from "../types";
import { bulletMarks } from "./runtime/shot-fx/bullet-marks";
import { casings } from "./runtime/shot-fx/casings";
import { gunSmoke } from "./runtime/shot-fx/gun-smoke";
import { impactParticles, impactSpots, setBodyHitColor } from "./runtime/shot-fx/impact-particles";
import { tracers } from "./runtime/shot-fx/tracers";

/**
 * Draws the pools of runtime/shot-visuals.ts: marks under spots under cases under dust under
 * smoke under tracers, one draw call each. Always in the scene, also with nothing to show, so their
 * shaders are built while the range loads. (The muzzle flash is a child of the
 * held gun, see GameplayRuntime.)
 */
export function ShotEffects({ color }: { color: TargetColor }) {
  useEffect(() => setBodyHitColor(color), [color]);
  return (
    <>
      <mesh
        geometry={bulletMarks.ring.geometry}
        material={bulletMarks.material}
        frustumCulled={false}
        renderOrder={3}
        dispose={null}
      />
      <mesh
        geometry={impactSpots.ring.geometry}
        material={impactSpots.material}
        frustumCulled={false}
        renderOrder={3.2}
        dispose={null}
      />
      <mesh
        geometry={impactParticles.ring.geometry}
        material={impactParticles.material}
        frustumCulled={false}
        renderOrder={4}
        dispose={null}
      />
      <mesh
        geometry={casings.ring.geometry}
        material={casings.material}
        frustumCulled={false}
        renderOrder={3.5}
        dispose={null}
      />
      <mesh
        geometry={gunSmoke.ring.geometry}
        material={gunSmoke.material}
        frustumCulled={false}
        renderOrder={6}
        dispose={null}
      />
      <mesh
        geometry={tracers.ring.geometry}
        material={tracers.material}
        frustumCulled={false}
        renderOrder={8}
        dispose={null}
      />
    </>
  );
}
