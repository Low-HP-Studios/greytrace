import type { CSSProperties, ReactNode } from "react";
import { CROSSHAIR_COLOR_HEX } from "../settings/crosshair-colors";
import { type CrosshairSettings, DEFAULT_CROSSHAIR_SETTINGS } from "../types";
import type { GunCrosshairShape } from "./gun-crosshairs";

/** The crosshairs at the hip, in play and in the settings preview: the player's own, and those of some guns. */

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

type Parts = Pick<CrosshairSettings, "centerDot" | "innerLines" | "outerLines">;
const hasBars = ({ centerDot }: Parts) => centerDot.enabled && centerDot.shape === "bars";

type CrosshairShapeProps = {
  parts: Parts;
  style: CSSProperties;
  className: string;
};

function CrosshairShape({ parts, style, className }: CrosshairShapeProps) {
  return (
    <div
      className={`crosshair ${className}`.trim()}
      style={style}
    >
      {hasBars(parts)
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

/** A light core with the dark edge outside it. */
function getInk({ color, outline }: CrosshairSettings) {
  return {
    core: CROSSHAIR_COLOR_HEX[color],
    dark: `rgba(0, 0, 0, ${outline.opacity})`,
    edge: outline.enabled ? outline.thickness : 0,
  };
}

/** The core lies over the inner half of its stroke. */
function getFilled(crosshair: CrosshairSettings) {
  const { core, dark, edge } = getInk(crosshair);
  return { fill: core, stroke: dark, strokeWidth: 2 * edge, paintOrder: "stroke" } as const;
}

/** Fills its parent: a small box would be moved to whole pixels, and the middle of the picture is often between two. */
function Middle({ className = "", style, children }: { className?: string; style?: CSSProperties; children: ReactNode }) {
  return (
    <svg className={`crosshair-middle ${className}`.trim()} style={style} aria-hidden="true">
      <svg x="50%" y="50%" overflow="visible">{children}</svg>
    </svg>
  );
}

export function Crosshair({ crosshair, className = "" }: CrosshairProps) {
  const { centerDot, innerLines, outerLines } = crosshair;
  return (
    <>
      {hasBars(crosshair) || innerLines.enabled || outerLines.enabled
        ? (
          <CrosshairShape
            parts={crosshair}
            style={getCrosshairStyle(crosshair)}
            className={className}
          />
        )
        : null}
      {centerDot.enabled && centerDot.shape === "round"
        ? <Middle><circle r={centerDot.size / 2} {...getFilled(crosshair)} /></Middle>
        : null}
    </>
  );
}

/** Half of the ring's brackets, in degrees up and down from the side; above and below them the target stays free. */
const BRACKET_HALF = 46;
const BRACKET_WIDTH = 2;
const x = Math.cos((BRACKET_HALF * Math.PI) / 180).toFixed(4);
const y = Math.sin((BRACKET_HALF * Math.PI) / 180).toFixed(4);
/** On a ring of size 1, which the page makes as large as the pellets' reach. */
const BRACKETS = `M${x} -${y}A1 1 0 0 1 ${x} ${y}M-${x} -${y}A1 1 0 0 0 -${x} ${y}`;

/** Shotgun: all pellets land between the brackets, up and down as far as to the sides. */
function ShotgunMarks({ crosshair }: { crosshair: CrosshairSettings }) {
  const { core, dark, edge } = getInk(crosshair);
  const line = { d: BRACKETS, className: "crosshair-ring", fill: "none", strokeLinecap: "round" } as const;
  return (
    <>
      <path {...line} stroke={dark} strokeWidth={BRACKET_WIDTH + 2 * edge} />
      <path {...line} stroke={core} strokeWidth={BRACKET_WIDTH} />
      <circle r={DEFAULT_CROSSHAIR_SETTINGS.centerDot.size / 2} {...getFilled(crosshair)} />
    </>
  );
}

/** Sniper from the hip: posts that end at the ring, and nothing to aim with inside it. */
function SniperMarks({ crosshair }: { crosshair: CrosshairSettings }) {
  const post = { height: 2, y: -1, ...getFilled(crosshair) };
  return (
    <>
      <rect className="crosshair-post" width="34" {...post} />
      <g transform="scale(-1 1)"><rect className="crosshair-post" width="34" {...post} /></g>
      <g transform="rotate(90)"><rect className="crosshair-post is-down" width="14" {...post} /></g>
    </>
  );
}

const GUN_MARKS: Record<GunCrosshairShape, typeof ShotgunMarks> = { shotgun: ShotgunMarks, sniper: SniperMarks };

/** The crosshair of a kind of gun, in the player's color and outline; it always shows the real ring. */
export function GunCrosshair({ shape, crosshair }: { shape: GunCrosshairShape; crosshair: CrosshairSettings }) {
  const Marks = GUN_MARKS[shape];
  const { edge } = getInk(crosshair);
  return (
    <Middle className={`gun-crosshair ${shape}`} style={{ "--ch-edge": edge, "--ch-half": BRACKET_WIDTH / 2 } as CSSProperties}>
      <Marks crosshair={crosshair} />
    </Middle>
  );
}

/** All of them; `data-shape` above says which one shows (hud/spread-readout.ts). */
export function GunCrosshairs({ crosshair }: { crosshair: CrosshairSettings }) {
  return (
    <>
      <GunCrosshair shape="shotgun" crosshair={crosshair} />
      <GunCrosshair shape="sniper" crosshair={crosshair} />
    </>
  );
}
