import { useEffect, useRef } from "react";
import { type FocusLayer, padFocus } from "./focus-move";

/**
 * While `open`, the controller is on this layer: its focus goes to where the layer starts, and back to the one
 * below when it closes. A new `id` is a new layer; everything else may change at every render.
 */
export function useFocusLayer(layer: FocusLayer, open: boolean) {
  const latest = useRef(layer);
  useEffect(() => {
    latest.current = layer;
  });
  const { id, level } = layer;
  const movesItself = layer.move !== undefined;
  useEffect(() => {
    if (!open) return;
    const entry = padFocus.add({
      id,
      level,
      root: () => latest.current.root(),
      get start() {
        return latest.current.start;
      },
      get buttons() {
        return latest.current.buttons;
      },
      get scroll() {
        return latest.current.scroll;
      },
      model: () => latest.current.model?.() ?? null,
      move: movesItself ? (direction) => latest.current.move?.(direction) : undefined,
    });
    return () => padFocus.remove(entry);
  }, [id, level, movesItself, open]);
}
