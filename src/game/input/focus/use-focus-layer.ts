import { useLayoutEffect, useRef } from "react";
import { type FocusLayer, padFocus } from "./focus-move";

/**
 * While `open`, the controller is on this layer: its focus goes to where the layer starts, and back to the one
 * below when it closes. A new `id` is a new layer; everything else may change at every render.
 *
 * All of it in the commit of the page (layout effects): the controller is read between two frames, and a reading
 * that found the new page with the layer of the old one stood him on its first tab, and kept that as his place there.
 */
export function useFocusLayer(layer: FocusLayer, open: boolean) {
  const latest = useRef(layer);
  useLayoutEffect(() => {
    latest.current = layer;
  });
  const { id, level } = layer;
  const movesItself = layer.move !== undefined;
  useLayoutEffect(() => {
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
