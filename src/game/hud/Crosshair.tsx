import type { CSSProperties } from "react";
import { CROSSHAIR_COLOR_HEX } from "../settings/crosshair-colors";
import type { CrosshairSettings } from "../types";

/** The crosshair at the hip, in play and in the settings preview. */

function getCrosshairStyle(crosshair: CrosshairSettings) {
  // Set on the HUD element around the crosshair (hud/spread-readout.ts); the
  // preview in the settings has none and shows the closed crosshair.
  const spread = crosshair.dynamic.enabled ? "var(--ch-spread, 0)" : "0";
  const innerGap = (radius: string) => `max(${crosshair.innerLines.gap}, ${radius})`;
  const outerGap = (radius: string) =>
    `calc(${crosshair.outerLines.gap} + max(0, ${radius} - ${crosshair.innerLines.gap}))`;
  // In a stretched picture (GameRoot.tsx) the shots spread wider to the sides, so the lines there
  // open further. Their own size, and the closed crosshair, stay as the player made them.
  const spreadAcross = `${spread} * var(--picture-stretch, 1)`;
  return ({
    ["--ch-color" as string]: CROSSHAIR_COLOR_HEX[crosshair.color],
    ["--ch-outline-enabled" as string]: crosshair.outline.enabled
      ? "1"
      : "0",
    ["--ch-outline-thickness" as string]: `${crosshair.outline.thickness}`,
    ["--ch-outline-opacity" as string]: `${crosshair.outline.opacity}`,
    ["--ch-center-size" as string]: `${crosshair.centerDot.size}`,
    ["--ch-center-thickness" as string]: `${crosshair.centerDot.thickness}`,
    ["--ch-inner-length" as string]: `${crosshair.innerLines.length}`,
    ["--ch-inner-thickness" as string]: `${crosshair.innerLines.thickness}`,
    ["--ch-inner-gap" as string]: innerGap(spread),
    ["--ch-inner-gap-across" as string]: innerGap(spreadAcross),
    ["--ch-outer-length" as string]: `${crosshair.outerLines.length}`,
    ["--ch-outer-thickness" as string]: `${crosshair.outerLines.thickness}`,
    ["--ch-outer-gap" as string]: outerGap(spread),
    ["--ch-outer-gap-across" as string]: outerGap(spreadAcross),
  } as CSSProperties);
}

function CrosshairLines() {
  return (
    <>
      <span className="line top" />
      <span className="line right" />
      <span className="line bottom" />
      <span className="line left" />
    </>
  );
}

type CrosshairShapeProps = {
  parts: Pick<CrosshairSettings, "centerDot" | "innerLines" | "outerLines">;
  style: CSSProperties;
  className: string;
};

function CrosshairShape({ parts, style, className }: CrosshairShapeProps) {
  return (
    <div
      className={`crosshair ${className}`.trim()}
      style={style}
    >
      {parts.centerDot.enabled
        ? (
          <div className="crosshair-center" aria-hidden="true">
            <span className="crosshair-center-line horizontal" />
            <span className="crosshair-center-line vertical" />
          </div>
        )
        : null}
      {parts.innerLines.enabled
        ? (
          <div className="crosshair-lines inner" aria-hidden="true">
            <CrosshairLines />
          </div>
        )
        : null}
      {parts.outerLines.enabled
        ? (
          <div className="crosshair-lines outer" aria-hidden="true">
            <CrosshairLines />
          </div>
        )
        : null}
    </div>
  );
}

type CrosshairProps = {
  crosshair: CrosshairSettings;
  className?: string;
};

export function Crosshair({ crosshair, className = "" }: CrosshairProps) {
  return (
    <CrosshairShape
      parts={crosshair}
      style={getCrosshairStyle(crosshair)}
      className={className}
    />
  );
}
