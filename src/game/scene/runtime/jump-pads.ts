import type { JumpPad } from "../../map-layout";

export const EMPTY_JUMP_PADS: readonly JumpPad[] = [];
export const JUMP_PAD_FLASH_MS = 260;

export function getJumpPadCenter(pad: JumpPad) {
  return {
    x: (pad.minX + pad.maxX) / 2,
    z: (pad.minZ + pad.maxZ) / 2,
    width: pad.maxX - pad.minX,
    depth: pad.maxZ - pad.minZ,
  };
}

export function findJumpPadIndexAtXZ(
  pads: readonly JumpPad[],
  x: number,
  z: number,
): number {
  for (let index = 0; index < pads.length; index += 1) {
    const pad = pads[index];
    if (x >= pad.minX && x <= pad.maxX && z >= pad.minZ && z <= pad.maxZ) {
      return index;
    }
  }
  return -1;
}
