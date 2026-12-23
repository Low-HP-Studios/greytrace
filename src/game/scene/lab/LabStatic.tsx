import { useEffect, useMemo } from "react";
import type { ControlBindings } from "../../types";
import { createLabSigns, LAB_SIGN_FONT } from "./lab-signs";

/**
 * All that is written in the movement lab, in one mesh. Its blocks, floor
 * paint and sign frames are drawn with those of the range. Never culled: the
 * picture goes to the graphics card while the range loads, not in the frame in
 * which the player first turns round.
 */
export function LabStatic({ keybinds }: { keybinds: ControlBindings }) {
  const signs = useMemo(createLabSigns, []);
  useEffect(() => {
    if (!signs) return;
    signs.paint(keybinds);
    signs.texture.needsUpdate = true;
    // The first painting uses a fallback font if the game's own has not loaded yet.
    let cancelled = false;
    void document.fonts.load(LAB_SIGN_FONT).then(() => {
      if (cancelled) return;
      signs.paint(keybinds);
      signs.texture.needsUpdate = true;
    }, () => undefined);
    return () => {
      cancelled = true;
    };
  }, [keybinds, signs]);
  useEffect(() => () => {
    signs?.geometry.dispose();
    signs?.texture.dispose();
  }, [signs]);
  if (!signs) return null;
  return (
    <mesh name="lab-signs" geometry={signs.geometry} frustumCulled={false} renderOrder={1}>
      <meshBasicMaterial map={signs.texture} transparent toneMapped={false} polygonOffset polygonOffsetFactor={-3} polygonOffsetUnits={-4} />
    </mesh>
  );
}
