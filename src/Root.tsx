import { MaintenanceScreen } from "./maintenance/MaintenanceScreen";
import { lazyPart } from "./parts/lazy-part";
import { PartNotice } from "./parts/PartNotice";

/**
 * While this is set, production shows the maintenance screen instead of the
 * game, and the game bundle is never downloaded. Set it to null to reopen.
 * The dev server always runs the game.
 */
const MAINTENANCE_UNTIL: string | null = null;

const maintenanceActive = MAINTENANCE_UNTIL !== null && !import.meta.env.DEV;

const App = lazyPart("app", () => import("./App"), (app) => app.default, PartNotice);

export function Root() {
  return maintenanceActive && MAINTENANCE_UNTIL ? (
    <MaintenanceScreen until={new Date(MAINTENANCE_UNTIL)} />
  ) : (
    <App />
  );
}
