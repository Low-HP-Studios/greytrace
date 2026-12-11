import { useEffect, useRef, useState } from "react";
import {
  getWeapon,
  isWeaponId,
  type WeaponDefinition,
} from "../src/game/weapons/catalog";
import manifestJson from "./manifest.json";

export type ReviewOptic = {
  id: string;
  /** Shown until the info file gives a name. */
  name: string;
  /** `{model}` is replaced by the gun's model option id (optics that match the gun's style). */
  file: string;
  /** A scope: the sight view looks through it with a scope mask. */
  magnified?: boolean;
  /**
   * Where this optic's `{ id, name, description }` is: `infoFile[infoKey][id = infoId]`.
   * infoFile is `{ "<infoKey>": [{ id, name, description }] }`, written by the model build.
   */
  infoFile?: string;
  infoKey?: string;
  infoId?: string;
};

/** Shape of review/manifest.json. Paths are relative to review/assets. */
export type ReviewManifest = {
  round: number;
  title: string;
  assetsRoot: string;
  /** The overall art direction choices; infoFile is `[{ id, name, description }]`. */
  styleDirection: { infoFile: string; options: string[] };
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
    /** The gun's own model options (styles in round 1, shape variants in round 2). */
    models: {
      /** `{model}` is replaced by the option id. */
      file: string;
      /** `[{ id, name, description }]`, written by the model build. */
      infoFile: string;
      options: string[];
    };
    /** What the Sight control offers for this gun. */
    sights: {
      iron: boolean;
      /** "iron" or an optic id. */
      default: string;
      optics: ReviewOptic[];
    };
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

export const IRON_SIGHTS = "iron";

export function gunModelPath(gun: ReviewGun, model: string): string {
  return gun.models.file.replace("{model}", model);
}

export function opticPath(optic: ReviewOptic, model: string): string {
  return optic.file.replace("{model}", model);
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

export type OptionInfo = { id: string; name: string; description: string };

function parseOptionInfo(body: unknown): OptionInfo[] {
  if (!Array.isArray(body)) return [];
  return body.flatMap((entry: unknown): OptionInfo[] => {
    if (!entry || typeof entry !== "object") return [];
    const { id, name, description } = entry as Record<string, unknown>;
    if (typeof id !== "string") return [];
    return [{
      id,
      name: typeof name === "string" ? name : "",
      description: typeof description === "string" ? description : "",
    }];
  });
}

/** Several JSON files under review/assets by path; a file is null until it is built. */
export function useAssetJsonFiles(files: AssetFiles, relPaths: string[]): Record<string, unknown> {
  const key = relPaths.map((path) => `${path}@${files[path] ?? ""}`).join("|");
  const [loaded, setLoaded] = useState<{ key: string; bodies: Record<string, unknown> } | null>(null);

  useEffect(() => {
    let disposed = false;
    const entries = key.split("|").filter(Boolean).map((entry) => entry.split("@"));
    void Promise.all(entries.map(async ([path, modified]) => {
      if (!modified) return [path, null] as const;
      const body: unknown = await fetch(`/__review/assets/${path}?m=${modified}`)
        .then((response) => (response.ok ? response.json() : null))
        .catch(() => null);
      return [path, body] as const;
    })).then((bodies) => {
      if (!disposed) setLoaded({ key, bodies: Object.fromEntries(bodies) });
    });
    return () => {
      disposed = true;
    };
  }, [key]);

  return loaded?.key === key ? loaded.bodies : EMPTY_BODIES;
}

const EMPTY_BODIES: Record<string, unknown> = {};

/** A JSON file under review/assets; null until it is built (or if it does not parse). */
export function useAssetJson(files: AssetFiles, relPath: string | undefined): unknown {
  const url = relPath ? assetUrl(files, relPath) : null;
  const [loaded, setLoaded] = useState<{ url: string; body: unknown } | null>(null);

  useEffect(() => {
    if (!url) return;
    let disposed = false;
    fetch(url)
      .then((response) => (response.ok ? response.json() : null))
      .catch(() => null)
      .then((body: unknown) => {
        if (!disposed) setLoaded({ url, body });
      });
    return () => {
      disposed = true;
    };
  }, [url]);

  return url && loaded?.url === url ? loaded.body : null;
}

/** Names and descriptions for option ids from an info file; the bare id until it exists. */
export function resolveOptions(body: unknown, ids: string[], fallbackPrefix: string): OptionInfo[] {
  const known = parseOptionInfo(body);
  return ids.map((id) => {
    const info = known.find((entry) => entry.id === id);
    return {
      id,
      name: info?.name || `${fallbackPrefix} ${id.toUpperCase()}`,
      description: info?.description ?? "",
    };
  });
}

/** The optic info files a gun's sights refer to (at most a few), in a stable order. */
export function opticInfoFiles(gun: ReviewGun): string[] {
  const files = new Set<string>();
  for (const optic of gun.sights.optics) {
    if (optic.infoFile) files.add(optic.infoFile);
  }
  return [...files].sort();
}

/** Display name of an optic: "<key> <variant name>" from its info file, else the manifest name. */
export function opticLabel(optic: ReviewOptic, infoByFile: Record<string, unknown>): string {
  const sightsInfo = optic.infoFile ? infoByFile[optic.infoFile] : null;
  if (!optic.infoKey || !optic.infoId || !sightsInfo || typeof sightsInfo !== "object") {
    return optic.name;
  }
  const variants = parseOptionInfo((sightsInfo as Record<string, unknown>)[optic.infoKey]);
  const name = variants.find((entry) => entry.id === optic.infoId)?.name;
  const key = optic.infoKey.charAt(0).toUpperCase() + optic.infoKey.slice(1);
  return name ? `${key} ${name}` : optic.name;
}
