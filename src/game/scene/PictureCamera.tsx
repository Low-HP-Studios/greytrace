import { type MutableRefObject, useEffect, useRef } from "react";
import { useFrame, useThree } from "@react-three/fiber";
import * as THREE from "three";
import type { PictureShot } from "../menu/play/play-places";
import type { TargetVisualHandle } from "../target-logic";
import type { BlockingVolume } from "../map-layout";

/** Dev server only, with `?picture`: for scripts/menu/make-play-pictures.cjs. */
export const PICTURE_CAMERA = import.meta.env.DEV &&
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("picture");

/** Where a target stands in the picture: 0 to 1 from its left and top, how far away, and whether a block hides it. */
export type SeenTarget = { id: string; at: readonly number[]; x: number; y: number; metres: number; hidden: boolean };

export function aimPictureCamera(camera: THREE.PerspectiveCamera, { at, yaw, pitch, fov }: PictureShot) {
  camera.position.fromArray(at);
  camera.rotation.set(pitch, yaw, 0, "YXZ");
  camera.fov = fov;
  camera.updateProjectionMatrix();
  camera.updateMatrixWorld();
}

/** Draws the range from a place of its own, whoever moves the camera: the last one in the frame. */
export function PictureCamera({ registry, blocks }: {
  registry: MutableRefObject<Map<string, TargetVisualHandle>>;
  blocks: readonly BlockingVolume[];
}) {
  const camera = useThree((state) => state.camera) as THREE.PerspectiveCamera;
  const gl = useThree((state) => state.gl);
  const scene = useThree((state) => state.scene);
  const shot = useRef<PictureShot | null>(null);

  useEffect(() => {
    const boxes = blocks.map(({ center, size }) =>
      new THREE.Box3().setFromCenterAndSize(new THREE.Vector3(...center), new THREE.Vector3(...size)));
    const ray = new THREE.Ray();
    const at = new THREE.Vector3();
    const hit = new THREE.Vector3();
    Object.assign(window, {
      __picture: {
        gl,
        scene,
        camera,
        aim: (next: PictureShot | null) => {
          shot.current = next;
        },
        seen: (): SeenTarget[] => [...registry.current.values()].map(({ targetId, root, middle }) => {
          at.copy(middle ?? root.getWorldPosition(at).setY(at.y + 1.1));
          ray.origin.copy(camera.position);
          ray.direction.subVectors(at, ray.origin).normalize();
          const metres = ray.origin.distanceTo(at);
          const hidden = boxes.some((box) => (ray.intersectBox(box, hit)?.distanceTo(ray.origin) ?? Infinity) < metres);
          const place = at.toArray();
          at.project(camera);
          return { id: targetId, at: place, x: at.z < 1 ? (at.x + 1) / 2 : -1, y: (1 - at.y) / 2, metres, hidden };
        }),
      },
    });
  }, [blocks, camera, gl, registry, scene]);

  useFrame(() => {
    if (shot.current) aimPictureCamera(camera, shot.current);
  });
  return null;
}
