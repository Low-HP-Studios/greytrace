import { type CSSProperties, useState, useSyncExternalStore } from "react";
import { getLostParts, subscribeLostParts } from "./load-part";

// Written here and not in a stylesheet: that may be the file which is missing.
const BUTTON: CSSProperties = {
  minWidth: 104, minHeight: 44, padding: "0 16px", border: "1px solid rgba(235, 233, 228, 0.28)", borderRadius: 0,
  background: "transparent", color: "#ebe9e4", font: "inherit", fontWeight: 600, cursor: "pointer",
};
const MAIN: CSSProperties = { ...BUTTON, border: "1px solid #ff5b14", background: "#ff5b14", color: "#1a0b03" };
const CARD: CSSProperties = {
  position: "fixed", zIndex: 10100, left: "50%", top: "50%", transform: "translate(-50%, -50%)", boxSizing: "border-box",
  width: "max-content", maxWidth: "min(420px, calc(100vw - 32px))", padding: "18px 20px", background: "#15181b",
  border: "1px solid rgba(235, 233, 228, 0.28)", color: "#ebe9e4", textAlign: "center",
  font: "16px/1.4 'Archivo Variable', 'Segoe UI', system-ui, sans-serif",
};

/** Says that a part of the game did not come, and what to do. `playing`: he is in the middle of it, so only what he cannot play without is said. */
export function PartNotice({ playing = false }: { playing?: boolean }) {
  const lost = useSyncExternalStore(subscribeLostParts, getLostParts);
  const [closed, setClosed] = useState<readonly string[]>([]);
  const isStuck = lost.includes("app") || (playing && lost.includes("buttons"));
  const isNew = lost.some((name) => !closed.includes(name));
  if (lost.length === 0 || (!isStuck && (playing || !isNew))) return null;
  const what = lost.includes("app") ? "The game" : isStuck ? "The buttons" : "Part of the game";
  return (
    <div role="alertdialog" aria-label="Loading failed" data-part-notice="" style={CARD}>
      <p style={{ margin: "0 0 14px" }}>{what} did not load. Check your connection, then reload.</p>
      <div style={{ display: "flex", gap: 10, justifyContent: "center" }}>
        <button type="button" style={MAIN} onClick={() => window.location.reload()}>Reload</button>
        {isStuck ? null : <button type="button" style={BUTTON} data-safe="" onClick={() => setClosed(lost)}>Not now</button>}
      </div>
    </div>
  );
}
