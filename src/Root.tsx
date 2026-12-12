import { lazy, Suspense } from "react";
import { MaintenanceScreen } from "./maintenance/MaintenanceScreen";

/**
 * While this is set, production shows the maintenance screen instead of the
 * game, and the game bundle is never downloaded. Set it to null to reopen.
 * The dev server always runs the game.
 */
const MAINTENANCE_UNTIL: string | null = null;

const maintenanceActive = MAINTENANCE_UNTIL !== null && !import.meta.env.DEV;

const App = lazy(() => import("./App"));

export function Root() {
  return maintenanceActive && MAINTENANCE_UNTIL ? (
    <MaintenanceScreen until={new Date(MAINTENANCE_UNTIL)} />
  ) : (
    <Suspense fallback={null}>
      <App />
    </Suspense>
  );
}
