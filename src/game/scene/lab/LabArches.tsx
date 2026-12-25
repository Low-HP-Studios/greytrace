import { useEffect, useLayoutEffect, useMemo } from "react";
import * as THREE from "three";
import { createBlockMaterial } from "../block-material";
import { buildGreyboxGeometry } from "../greybox-geometry";
import { MAP_COLORS } from "../map-palette";
import { LAB_ARCH_BOXES, LAB_ARCHES } from "./lab-layout";
import { useNextGate } from "./lab-store";

const YELLOW = new THREE.Color(MAP_COLORS.marker);
const GREEN = new THREE.Color(MAP_COLORS.control);

/**
 * The arches at the gates of the course: thin and yellow, the next one green.
 * Without collision, and bullets pass. One mesh with the shader of the blocks;
 * a new gate only writes two colours.
 */
export function LabArches({ shadows }: { shadows: boolean }) {
  const next = useNextGate();
  const geometry = useMemo(() => buildGreyboxGeometry([], [], LAB_ARCH_BOXES), []);
  const material = useMemo(() => createBlockMaterial(), []);
  useEffect(() => () => geometry?.dispose(), [geometry]);
  useEffect(() => () => material.dispose(), [material]);
  useLayoutEffect(() => {
    const color = geometry?.getAttribute("color");
    if (!color) return;
    const perArch = color.count / LAB_ARCHES.length;
    for (let i = 0; i < color.count; i += 1) {
      const { r, g, b } = Math.floor(i / perArch) === next ? GREEN : YELLOW;
      color.setXYZ(i, r, g, b);
    }
    color.needsUpdate = true;
  }, [geometry, next]);
  return geometry ? <mesh name="lab-arches" geometry={geometry} material={material} castShadow={shadows} receiveShadow={shadows} /> : null;
}
