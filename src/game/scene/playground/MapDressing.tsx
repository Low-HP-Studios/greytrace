import { useEffect, useMemo } from "react";
import * as THREE from "three";
import { createBlockMaterial, createBlockShadowMaterial } from "../block-material";
import { buildGreyboxGeometry, type GreyboxPropBox } from "../greybox-geometry";
import type { FloorMarking } from "./layout";
import { LINE_SEGMENT_M, patchLinePaint } from "./line-paint";
import { SIGN_FACE_RAISE } from "./sign-frames";

/** What lies and stands on the ground of a map without collision, the same way on all of them. */

const SIGN_USER_DATA = { bulletHittable: true, bulletMarkLift: SIGN_FACE_RAISE + 0.001 };
const linePaintCacheKey = () => "playground-line-paint";

function buildMarkingGeometry(markings: readonly FloorMarking[]) {
  const positions: number[] = [];
  const colors: number[] = [];
  const normals: number[] = [];
  const linePaint: number[] = [];
  const color = new THREE.Color();
  markings.forEach((marking, index) => {
    // Later markings sit a hair higher so overlaps never z-fight.
    const y = (marking.y ?? 0) + 0.012 + (marking.layer ?? index) * 0.0015;
    color.set(marking.color);
    const a = marking.opacity ?? 0.5;
    const pieces = marking.line ? Math.ceil((marking.maxX - marking.minX) / LINE_SEGMENT_M) : 1;
    const pieceW = (marking.maxX - marking.minX) / pieces;
    for (let piece = 0; piece < pieces; piece += 1) {
      const x0 = marking.minX + piece * pieceW;
      const x1 = x0 + pieceW;
      const quad = [
        [x0, marking.minZ],
        [x0, marking.maxZ],
        [x1, marking.maxZ],
        [x0, marking.minZ],
        [x1, marking.maxZ],
        [x1, marking.minZ],
      ];
      for (const [x, z] of quad) {
        positions.push(x, y, z);
        colors.push(color.r, color.g, color.b, a);
        normals.push(0, 1, 0);
        const edge = z === marking.minZ ? -1 : 1;
        linePaint.push(marking.minZ, marking.maxZ, marking.line ? edge : 0);
      }
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colors, 4));
  geometry.setAttribute("linePaint", new THREE.Float32BufferAttribute(linePaint, 3));
  geometry.computeBoundingSphere();
  return geometry;
}

/** Paint on the floor, in one mesh. */
export function FloorMarkings({ markings, shadows }: { markings: readonly FloorMarking[]; shadows: boolean }) {
  const geometry = useMemo(() => buildMarkingGeometry(markings), [markings]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry} receiveShadow={shadows} renderOrder={1}>
      <meshStandardMaterial
        onBeforeCompile={patchLinePaint}
        customProgramCacheKey={linePaintCacheKey}
        vertexColors
        transparent
        depthWrite={false}
        roughness={0.9}
        metalness={0}
        polygonOffset
        polygonOffsetFactor={-2}
        polygonOffsetUnits={-2}
      />
    </mesh>
  );
}

/** Boards and posts of signs, in one mesh. Bullets stop on them. */
export function SignFrames({ frames, shadows }: { frames: readonly GreyboxPropBox[]; shadows: boolean }) {
  const geometry = useMemo(() => buildGreyboxGeometry([], [], frames), [frames]);
  const material = useMemo(() => createBlockMaterial(), []);
  const shadowMaterial = useMemo(() => createBlockShadowMaterial(), []);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => {
    material.dispose();
    shadowMaterial.dispose();
  }, [material, shadowMaterial]);
  if (!geometry) return null;
  return (
    <mesh
      geometry={geometry}
      material={material}
      customDepthMaterial={shadowMaterial}
      castShadow={shadows}
      receiveShadow={shadows}
      userData={SIGN_USER_DATA}
    />
  );
}
