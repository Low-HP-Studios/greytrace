import { useEffect, useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import * as THREE from "three";
import { createHitboxHit, HITBOX_PART_ZONE, type HitboxPart, type HitboxRig, type HitboxZone } from "../hitboxes";
import {
  raycastTarget,
  raycastVisibleTargets,
  type TargetRaycastHit,
  type TargetVisualRegistryRef,
} from "../target-logic";
import type { TargetState } from "../types";
import type { WeaponId } from "../weapons/catalog";
import {
  type DebugApi,
  type HitboxDebugMotion,
  hitboxDebugApi as api,
  hitboxDebugMotion,
  toVector,
  type Vec3Like,
} from "./hitbox-debug";
import {
  addCoverageView,
  bakeSkinnedTriangles,
  type CoverageMesh,
  type CoverageView,
  emptyCoverage,
} from "./hitbox-coverage";

const ZONE_COLORS: Record<HitboxZone, string> = {
  head: "#ff3b3b",
  body: "#ffd23b",
  leg: "#3ba0ff",
};

const createTargetHit = (): TargetRaycastHit => ({
  id: "", zone: "body", part: null, point: new THREE.Vector3(), normal: new THREE.Vector3(), distance: 0,
});

type DrawnShape = { mesh: THREE.Mesh; rigIndex: number };
type DrawnRig = { rig: HitboxRig; group: THREE.Group; shapes: DrawnShape[] };

function buildRigDrawing(rig: HitboxRig): DrawnRig {
  const group = new THREE.Group();
  const shapes: DrawnShape[] = [];
  rig.shapes.forEach((shape, index) => {
    const geometry = shape.kind === "capsule"
      ? new THREE.CapsuleGeometry(shape.localRadius, shape.localLength, 2, 8)
      : shape.kind === "ellipsoid"
      // Unit sphere: the shape's local matrix scales it to the semi-axes.
      ? new THREE.SphereGeometry(1, 12, 8)
      : new THREE.BoxGeometry(shape.half.x * 2, shape.half.y * 2, shape.half.z * 2);
    const material = new THREE.MeshBasicMaterial({
      color: ZONE_COLORS[shape.zone],
      wireframe: true,
      depthTest: false,
      transparent: true,
      opacity: 0.55,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = 999;
    mesh.frustumCulled = false;
    mesh.raycast = () => {};
    group.add(mesh);
    shapes.push({ mesh, rigIndex: index });
  });
  return { rig, group, shapes };
}

/** Draws the hitboxes and installs `window.__hitboxDebug` (see hitbox-debug.ts). */
export function HitboxDebugOverlay({
  registryRef,
  targets,
}: {
  registryRef?: TargetVisualRegistryRef;
  targets: readonly TargetState[];
}) {
  const rootGroup = useMemo(() => new THREE.Group(), []);
  const drawnRef = useRef(new Map<string, DrawnRig>());
  const targetsRef = useRef(targets);
  targetsRef.current = targets;

  useEffect(() => {
    const debug = api();
    debug.list = () =>
      targetsRef.current.map((target) => ({
        id: target.id,
        position: target.position,
        hp: target.hp,
        disabled: target.disabled,
      }));
    debug.partCenter = (id: string, part: HitboxPart) => {
      const rig = registryRef?.current.get(id)?.hitboxes;
      const out = new THREE.Vector3();
      return rig && rig.getPartCenter(part, out) ? [out.x, out.y, out.z] : null;
    };
    debug.shapes = (id: string) => {
      const rig = registryRef?.current.get(id)?.hitboxes;
      if (!rig) return null;
      rig.update();
      return rig.shapes.map((shape) => ({
        part: shape.part,
        kind: shape.kind,
        radius: shape.worldRadius,
        a: shape.worldA.toArray(),
        b: shape.worldB.toArray(),
        half: shape.half.toArray(),
      }));
    };
    debug.ray = (origin: Vec3Like, direction: Vec3Like) => {
      const registry = registryRef?.current;
      if (!registry) return null;
      const hit = raycastVisibleTargets(
        toVector(origin),
        toVector(direction).normalize(),
        targetsRef.current,
        registry,
      );
      return hit
        ? { id: hit.id, zone: hit.zone, part: hit.part, distance: hit.distance, point: hit.point.toArray() }
        : null;
    };
    debug.fire = (origin: Vec3Like, aimPoint: Vec3Like, weaponId: WeaponId, agoMs = 0) => {
      const from = toVector(origin);
      debug.queue.push({
        origin: from,
        direction: toVector(aimPoint).sub(from).normalize(),
        weaponId,
        agoMs,
      });
    };
    debug.meshRay = (id: string, origin: Vec3Like, direction: Vec3Like) => {
      const handle = registryRef?.current.get(id);
      if (!handle) return null;
      const raycaster = new THREE.Raycaster(toVector(origin), toVector(direction).normalize());
      const hit = raycaster.intersectObjects(handle.shootableMeshes, false)[0];
      return hit ? { distance: hit.distance, point: hit.point.toArray() } : null;
    };
    debug.overlay = (visible: boolean) => {
      rootGroup.visible = visible;
    };
    debug.fireAtPart = (
      id: string,
      part: HitboxPart,
      offset: Vec3Like,
      from: Vec3Like,
      weaponId: WeaponId,
    ) => {
      debug.queue.push({
        origin: new THREE.Vector3(),
        direction: new THREE.Vector3(0, 0, -1),
        weaponId,
        aim: { target: id, part, offset: toVector(offset), from: toVector(from) },
      });
    };
    debug.motion = (id: string, motion: HitboxDebugMotion | null) => {
      if (motion) hitboxDebugMotion.set(id, motion);
      else hitboxDebugMotion.delete(id);
    };
    debug.compare = (id: string, from: Vec3Like, samples = 60) => {
      const handle = registryRef?.current.get(id);
      if (!handle?.hitboxes) return null;
      const rig = handle.hitboxes;
      rig.update();
      const origin = toVector(from);
      const raycaster = new THREE.Raycaster();
      const center = rig.worldBoundsCenter.clone();
      const forward = center.clone().sub(origin).normalize();
      const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
      const up = new THREE.Vector3().crossVectors(right, forward).normalize();
      const halfWidth = rig.worldBoundsRadius;
      const hit = { part: "chest", zone: "body", distance: 0, point: new THREE.Vector3(), normal: new THREE.Vector3() } as Parameters<HitboxRig["raycast"]>[2];
      let both = 0;
      let meshOnly = 0;
      let boxOnly = 0;
      let none = 0;
      const partHits: Record<string, number> = {};
      const partLoose: Record<string, number> = {};
      const ray = new THREE.Ray();
      for (let iy = 0; iy < samples; iy += 1) {
        for (let ix = 0; ix < samples; ix += 1) {
          const sx = ((ix + 0.5) / samples * 2 - 1) * halfWidth;
          const sy = ((iy + 0.5) / samples * 2 - 1) * halfWidth;
          const point = center.clone().addScaledVector(right, sx).addScaledVector(up, sy);
          ray.origin.copy(origin);
          ray.direction.copy(point).sub(origin).normalize();
          raycaster.ray.copy(ray);
          const meshHits = raycaster.intersectObjects(handle.shootableMeshes, false);
          const boxHit = rig.raycast(ray, Infinity, hit, true);
          if (meshHits.length > 0 && boxHit) {
            both += 1;
            partHits[hit.part] = (partHits[hit.part] ?? 0) + 1;
          } else if (meshHits.length > 0) meshOnly += 1;
          else if (boxHit) {
            boxOnly += 1;
            partLoose[hit.part] = (partLoose[hit.part] ?? 0) + 1;
          }
          else none += 1;
        }
      }
      const meshTotal = both + meshOnly;
      return {
        samples: samples * samples,
        meshHits: meshTotal,
        hitboxHits: both + boxOnly,
        both,
        meshOnly,
        hitboxOnly: boxOnly,
        none,
        coverage: meshTotal ? both / meshTotal : 0,
        precision: both + boxOnly ? both / (both + boxOnly) : 0,
        partHits,
        partLoose,
      };
    };
    // World bounds of the posed mesh and the root position (floating-feet checks).
    debug.meshBounds = (id: string) => {
      const handle = registryRef?.current.get(id);
      if (!handle?.hitboxes) return null;
      handle.root.updateWorldMatrix(true, true);
      const rig = handle.hitboxes;
      const mesh = bakeSkinnedTriangles(handle.shootableMeshes, (bone) => rig.partOfBone(bone));
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      for (let i = 0; i < mesh.positions.length; i += 3) box.expandByPoint(v.fromArray(mesh.positions, i));
      const root = handle.root.getWorldPosition(new THREE.Vector3());
      return { min: box.min.toArray(), max: box.max.toArray(), root: root.toArray(), scale: handle.root.scale.x };
    };
    // The drawn mesh against what a bullet meets, or with `shapes` against the hitboxes,
    // over many views (hitbox-coverage.ts). Works on dead targets too (their pose is still measured).
    debug.coverage = (id: string, views: CoverageView[], cell = 0.01, shapes = false) => {
      const handle = registryRef?.current.get(id);
      if (!handle) return null;
      const out = emptyCoverage();
      const center = new THREE.Vector3();
      const front = new THREE.Vector3();
      let radius = 0;
      let mesh: CoverageMesh | null = null;
      let hitTest: ((ray: THREE.Ray) => string | null) | null = null;
      if (handle.hitboxes) {
        const rig = handle.hitboxes;
        handle.root.updateWorldMatrix(true, true);
        rig.update();
        center.copy(rig.worldBoundsCenter);
        radius = rig.worldBoundsRadius;
        mesh = bakeSkinnedTriangles(handle.shootableMeshes, (bone) => rig.partOfBone(bone));
        if (shapes) {
          const hit = createHitboxHit();
          hitTest = (ray) => (rig.raycast(ray, Infinity, hit, true) ? hit.part : null);
        } else {
          const hit = createTargetHit();
          hitTest = (ray) => (raycastTarget(handle, ray, Infinity, hit) ? hit.part : null);
        }
      } else if (handle.raycast) {
        const drone = (window as unknown as {
          __droneTriangles?: (id: string) => { mesh: CoverageMesh; center: number[]; radius: number } | null;
        }).__droneTriangles?.(id);
        if (!drone) return null;
        mesh = drone.mesh;
        center.fromArray(drone.center);
        radius = drone.radius;
        const raycast = handle.raycast;
        const hit = createTargetHit();
        hitTest = (ray) => (raycast(ray, Infinity, hit) ? "drone" : null);
      }
      if (!mesh || !hitTest) return null;
      // The root faces -Z in its own frame (the model is turned half round).
      handle.root.getWorldDirection(front).negate().setY(0).normalize();
      const zoneOf = (label: string) => HITBOX_PART_ZONE[label as HitboxPart] ?? label;
      for (const view of views) {
        addCoverageView(out, mesh, center, radius, front, view, cell, hitTest, zoneOf);
      }
      return out;
    };
    return () => {
      const w = window as unknown as { __hitboxDebug?: DebugApi };
      for (const key of ["list", "partCenter", "shapes", "ray", "fire", "fireAtPart", "meshRay", "overlay", "motion", "compare", "coverage", "meshBounds"]) {
        delete w.__hitboxDebug?.[key];
      }
    };
  }, [registryRef, rootGroup]);

  useEffect(() => () => {
    for (const drawn of drawnRef.current.values()) {
      for (const shape of drawn.shapes) {
        shape.mesh.geometry.dispose();
        (shape.mesh.material as THREE.Material).dispose();
      }
    }
    drawnRef.current.clear();
  }, []);

  useFrame(() => {
    const registry = registryRef?.current;
    if (!registry) return;
    const drawn = drawnRef.current;
    for (const target of targetsRef.current) {
      const handle = registry.get(target.id);
      const rig = handle?.hitboxes ?? null;
      let entry = drawn.get(target.id);
      if (entry && entry.rig !== rig) {
        rootGroup.remove(entry.group);
        drawn.delete(target.id);
        entry = undefined;
      }
      if (!rig || !handle) continue;
      if (!entry) {
        entry = buildRigDrawing(rig);
        drawn.set(target.id, entry);
        rootGroup.add(entry.group);
      }
      entry.group.visible = !target.disabled && handle.root.visible;
      if (!entry.group.visible) continue;
      rig.update();
      for (const shape of entry.shapes) {
        const source = rig.shapes[shape.rigIndex];
        shape.mesh.matrix.multiplyMatrices(source.boneWorld, source.localMatrix);
        shape.mesh.matrixWorldNeedsUpdate = true;
      }
    }
  });

  return <primitive object={rootGroup} />;
}
