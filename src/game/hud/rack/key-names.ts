import { useCallback, useEffect, useState } from "react";
import { formatKeyCode } from "../../settings-labels";

type LayoutMap = { get: (code: string) => string | undefined };
type KeyboardWithLayout = { getLayoutMap?: () => Promise<LayoutMap> };

/**
 * What is printed on a key: the places are key codes, and on a French keyboard
 * the key left of W's place says A. Browsers without the layout (Firefox,
 * Safari) show the English letter.
 */
export function useKeyNames(): (code: string) => string {
  const [layout, setLayout] = useState<LayoutMap | null>(null);
  useEffect(() => {
    const { keyboard } = navigator as Navigator & { keyboard?: KeyboardWithLayout };
    let cancelled = false;
    keyboard?.getLayoutMap?.().then(
      (map) => {
        if (!cancelled) setLayout(map);
      },
      () => undefined,
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return useCallback((code) => {
    const name = /^Key/.test(code) ? layout?.get(code) : undefined;
    return name ? name.toUpperCase() : formatKeyCode(code);
  }, [layout]);
}
