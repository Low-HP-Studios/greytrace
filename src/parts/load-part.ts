/**
 * Parts of the game that come in a file of their own. On a bad line one of them may be missing, and React would then
 * take the whole page away. Here each is asked for once more, and if it still does not come, the page goes on without
 * it and says so (PartNotice.tsx).
 */

/** `app` is the game itself, `buttons` those on the glass of a phone: without them nobody can play. */
export type PartName = "app" | "phone" | "pages" | "firstPlay" | "editor" | "report" | "buttons" | "models";

/** So long after the first try comes the second one. */
const AGAIN_AFTER_MS = 1200;

const lost = new Set<PartName>();
let shown: readonly PartName[] = [];
const listeners = new Set<() => void>();
const under = new Map<PartName, Promise<unknown>>();

export const getLostParts = () => shown;
export function subscribeLostParts(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
function setLost(name: PartName, isLost: boolean) {
  if (lost.has(name) === isLost) return;
  if (isLost) lost.add(name);
  else lost.delete(name);
  shown = [...lost];
  for (const listener of listeners) listener();
}

/** Where the file of `() => import("./x.js")` is. The bundler has written its name into the function. */
export function readImport(load: () => Promise<unknown>, from: string): string | null {
  const name = /\bimport\(\s*["'`]([^"'`]+)["'`]\s*\)/.exec(String(load))?.[1];
  return name ? new URL(name, from).href : null;
}

/** Whether these styles came. For a file that did not, some browsers have a sheet all the same, one that nobody may read. */
function hasStyles({ sheet }: HTMLLinkElement): boolean {
  try {
    return sheet !== null && sheet.cssRules !== null;
  } catch {
    return false;
  }
}

/** The styles that did not come, once more: the bundler's own loader asks for each only once. */
function loadStylesAgain(): Promise<unknown> {
  if (typeof document === "undefined") return Promise.resolve();
  const missing = [...document.querySelectorAll<HTMLLinkElement>("head link[rel=stylesheet]")].filter((link) => !hasStyles(link));
  return Promise.all(missing.map((old) => new Promise<void>((resolve, reject) => {
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.crossOrigin = old.crossOrigin;
    link.href = `${old.href.split("?")[0]}?again`;
    link.onload = () => {
      old.remove();
      resolve();
    };
    link.onerror = () => {
      link.remove();
      reject(new Error(`No styles: ${old.href}`));
    };
    old.after(link);
  })));
}

async function loadAgain<T>(name: PartName, load: () => Promise<T>): Promise<T> {
  await loadStylesAgain();
  try {
    return await load();
  } catch (error) {
    // Some browsers remember that a file failed and never ask for it again under its name. The game itself has to
    // keep its name: other files bring it in by that, and would get a second copy.
    const url = name === "app" ? null : readImport(load, import.meta.url);
    if (!url) throw error;
    return await import(/* @vite-ignore */ `${url}${url.includes("?") ? "&" : "?"}again`) as T;
  }
}

/** One load for all who ask, with a second try. Rejects when that fails too; a later call then starts anew. */
export function loadPart<T>(name: PartName, load: () => Promise<T>, againAfterMs = AGAIN_AFTER_MS): Promise<T> {
  const running = under.get(name);
  if (running) return running as Promise<T>;
  // One that is known to be lost may lack only its styles, and the bundler does not ask for those again by itself.
  const request = (lost.has(name) ? loadAgain(name, load) : load()).catch(async () => {
    await new Promise((resolve) => { setTimeout(resolve, againAfterMs); });
    return loadAgain(name, load);
  });
  under.set(name, request);
  request.then(() => setLost(name, false), () => {
    under.delete(name);
    setLost(name, true);
  });
  return request;
}
