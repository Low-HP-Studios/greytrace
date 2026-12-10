import { useEffect, useRef, useState } from "react";
import {
  getWeapon,
  isWeaponId,
  type WeaponDefinition,
} from "../src/game/weapons/catalog";
import manifestJson from "./manifest.json";

/** Shape of review/manifest.json. Paths are relative to review/assets. */
export type ReviewManifest = {
  round: number;
  title: string;
  assetsRoot: string;
  /** `[{ id, name, description }]`, written by the model build. */
  stylesFile: string;
  modelStyles: string[];
  /** `{style}` is replaced by the style id. */
  optic: { id: string; name: string; file: string };
  soundFiles: {
    shots: string[];
    tail: string;
    farShot: string;
    farTail: string;
    info: string;
  };
  referenceSound: { name: string; url: string };
  guns: Array<{
    /** Weapon id in src/game/weapons/catalog.ts; stats come from there. */
    id: string;
    name: string;
    class: string;
    /** `{style}` is replaced by the style id. */
    model: string;
    /** `{option}` is replaced by the sound option id. */
    soundDir: string;
    soundOptions: string[];
  }>;
};

export const manifest: ReviewManifest = manifestJson;

export type ReviewGun = ReviewManifest["guns"][number] & {
  /** Catalog entry, or null when the id is not in the catalog (yet). */
  weapon: WeaponDefinition | null;
};

export const REVIEW_GUNS: ReviewGun[] = manifest.guns.map((gun) => ({
  ...gun,
  weapon: isWeaponId(gun.id) ? getWeapon(gun.id) : null,
}));

export function gunModelPath(gun: ReviewGun, style: string): string {
  return gun.model.replace("{style}", style);
}

export function opticPath(style: string): string {
  return manifest.optic.file.replace("{style}", style);
}

export function soundOptionDir(gun: ReviewGun, option: string): string {
  return gun.soundDir.replace("{option}", option);
}

/** Files under review/assets (relative path -> modified time). */
export type AssetFiles = Record<string, number>;

/** URL of a review asset, or null while the file has not been built. */
export function assetUrl(files: AssetFiles, relPath: string): string | null {
  const modified = files[relPath];
  if (modified === undefined) return null;
  // The modified time makes a rebuilt file a new URL for every cache.
  return `/__review/assets/${relPath}?m=${modified}`;
}

export function assetDiskPath(relPath: string): string {
  return `${manifest.assetsRoot}/${relPath}`;
}

const INDEX_POLL_MS = 3000;

/** Polls the dev server for what exists under review/assets. */
export function useAssetFiles(): { files: AssetFiles; ready: boolean; offline: boolean } {
  const [files, setFiles] = useState<AssetFiles>({});
  const [ready, setReady] = useState(false);
  const [offline, setOffline] = useState(false);
  const lastJson = useRef("");

  useEffect(() => {
    let disposed = false;
    const poll = async () => {
      try {
        const response = await fetch("/__review/index", { cache: "no-store" });
        if (!response.ok) throw new Error(String(response.status));
        const body = (await response.json()) as { files?: AssetFiles };
        if (disposed) return;
        const next = body.files ?? {};
        const json = JSON.stringify(next);
        if (json !== lastJson.current) {
          lastJson.current = json;
          setFiles(next);
        }
        setOffline(false);
      } catch {
        if (!disposed) setOffline(true);
      } finally {
        if (!disposed) setReady(true);
      }
    };
    void poll();
    const timer = window.setInterval(() => void poll(), INDEX_POLL_MS);
    return () => {
      disposed = true;
      window.clearInterval(timer);
    };
  }, []);

  return { files, ready, offline };
}

export type StyleInfo = { id: string; name: string; description: string };

function fallbackStyle(id: string): StyleInfo {
  return { id, name: `Style ${id.toUpperCase()}`, description: "" };
}

/** Style names and descriptions from styles.json; plain letters until it exists. */
export function useStyles(files: AssetFiles): StyleInfo[] {
  const url = assetUrl(files, manifest.stylesFile);
  const [loaded, setLoaded] = useState<{ url: string; styles: StyleInfo[] } | null>(null);

  useEffect(() => {
    if (!url) return;
    let disposed = false;
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .then((body: unknown) => {
        if (disposed) return;
        const styles = Array.isArray(body)
          ? body.flatMap((entry: unknown): StyleInfo[] => {
            if (!entry || typeof entry !== "object") return [];
            const { id, name, description } = entry as Record<string, unknown>;
            if (typeof id !== "string") return [];
            return [{
              id,
              name: typeof name === "string" ? name : fallbackStyle(id).name,
              description: typeof description === "string" ? description : "",
            }];
          })
          : [];
        setLoaded({ url, styles });
      })
      .catch(() => {
        if (!disposed) setLoaded({ url, styles: [] });
      });
    return () => {
      disposed = true;
    };
  }, [url]);

  const known = url && loaded?.url === url ? loaded.styles : [];
  return manifest.modelStyles.map(
    (id) => known.find((style) => style.id === id) ?? fallbackStyle(id),
  );
}
