import React from "react";
import ReactDOM from "react-dom/client";
import "@fontsource/big-shoulders-display/latin-700";
import "@fontsource/big-shoulders-display/latin-800";
import "@fontsource/big-shoulders-display/latin-900";
import "@fontsource-variable/archivo/wdth";
import { Root } from "./Root";

// The tuning menu. The condition is false in a build, which then holds none of it.
if (import.meta.env.DEV) void import("./game/tuning");

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    <Root />
  </React.StrictMode>,
);
