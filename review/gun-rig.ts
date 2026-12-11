import { useEffect, useState } from "react";
import * as THREE from "three";
import { loadGlbAsset } from "../src/game/AssetLoader";

export type GlbState =
  | { status: "missing" }
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; scene: THREE.Group };

/** Loads a review GLB; a null url means the file has not been built. */
export function useGlb(url: string | null): GlbState {
  const [loaded, setLoaded] = useState<{ url: string; scene: THREE.Group | null } | null>(null);

  useEffect(() => {
    if (!url) return;
    let disposed = false;
    void loadGlbAsset(url).then((scene) => {
      if (!disposed) setLoaded({ url, scene });
    });
    return () => {
      disposed = true;
    };
  }, [url]);

  if (!url) return { status: "missing" };
  if (loaded?.url !== url) return { status: "loading" };
  return loaded.scene ? { status: "ready", scene: loaded.scene } : { status: "error" };
}

export { buildGunRig, setGunRigScoped, type GunRig } from "../src/game/weapons/gun-rig";
