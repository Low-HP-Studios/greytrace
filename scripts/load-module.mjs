// Loads the game's TypeScript in Node through Vite, so extensionless imports
// and import.meta.env work without a bundle. Has its own settings and cache:
// a dev server running next to it is left alone.
import { fileURLToPath } from "node:url";
import { createServer } from "vite";
import { phoneFilesPlugin } from "./phone/file-list-plugin.mjs";

const server = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)),
  configFile: false,
  cacheDir: "node_modules/.vite-test",
  appType: "custom",
  plugins: [phoneFilesPlugin()],
  logLevel: "error",
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { middlewareMode: true, hmr: false, ws: false, watch: null },
});

/** `path` from the project root, for example "/src/game/Weapon.ts". */
export const loadModule = (path) => server.ssrLoadModule(path);

export const closeLoader = () => server.close();
