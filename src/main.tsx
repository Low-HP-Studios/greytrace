import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { MaintenanceScreen } from "./maintenance/MaintenanceScreen";

/**
 * While this is set, production shows the maintenance screen instead of the
 * game, and the game bundle is never downloaded. Set it to null to reopen.
 * The dev server always runs the game.
 */
const MAINTENANCE_UNTIL: string | null = "2026-12-11T03:30:00Z";

const maintenanceActive = MAINTENANCE_UNTIL !== null && !import.meta.env.DEV;

const App = lazy(() => import("./App"));

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {maintenanceActive && MAINTENANCE_UNTIL ? (
      <MaintenanceScreen until={new Date(MAINTENANCE_UNTIL)} />
    ) : (
      <Suspense fallback={null}>
        <App />
      </Suspense>
    )}
  </React.StrictMode>,
);
