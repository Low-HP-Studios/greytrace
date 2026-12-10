import { useEffect, useMemo, useState } from "react";
import {
  assetDiskPath,
  assetUrl,
  gunModelPath,
  manifest,
  opticPath,
  type AssetFiles,
  type ReviewGun,
  type StyleInfo,
} from "./data";
import {
  DEFAULT_ORBIT,
  ModelViewport,
  type LightingMode,
  type OrbitState,
  type ViewMode,
} from "./ModelViewport";
import { Segmented } from "./Segmented";

const VIEW_OPTIONS: Array<{ value: ViewMode; label: string }> = [
  { value: "turntable", label: "Turntable" },
  { value: "firstPerson", label: "First person" },
  { value: "sight", label: "Sight / ADS" },
  { value: "thirdPerson", label: "Third person" },
];

const VIEW_HINTS: Record<ViewMode, string> = {
  turntable: "Drag to orbit, scroll to zoom. All styles turn together.",
  firstPerson: "Game field of view, gun at the game's hip position.",
  sight: "Eye at the sight, looking down the barrel at the gun's ADS field of view.",
  thirdPerson: "Base M body, armed idle, gun in the right hand. Drag to orbit, scroll to zoom.",
};

const AUTO_ROTATE_SPEED = 0.4;
const DEFAULT_ADS_FOV = 55;

export function ModelSection({
  gun,
  files,
  styles,
  pickedStyle,
  onPick,
}: {
  gun: ReviewGun;
  files: AssetFiles;
  styles: StyleInfo[];
  pickedStyle: string | null;
  onPick: (style: string | null) => void;
}) {
  const [view, setView] = useState<ViewMode>("turntable");
  const [lighting, setLighting] = useState<LightingMode>("game");
  const [redDot, setRedDot] = useState(true);
  const [layout, setLayout] = useState<"compare" | "single">("compare");
  const [singleStyle, setSingleStyle] = useState(styles[0]?.id ?? "");
  const [autoRotate, setAutoRotate] = useState(true);
  const orbit = useMemo<OrbitState>(() => ({ ...DEFAULT_ORBIT, dragging: false }), []);

  useEffect(() => {
    if (!autoRotate) return;
    let frame = 0;
    let last = performance.now();
    const tick = (now: number) => {
      const delta = Math.min(0.1, (now - last) / 1000);
      last = now;
      if (!orbit.dragging) orbit.azimuth += delta * AUTO_ROTATE_SPEED;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [autoRotate, orbit]);

  const resetView = () => Object.assign(orbit, DEFAULT_ORBIT);
  const shownStyles = layout === "compare"
    ? styles
    : styles.filter((style) => style.id === singleStyle);

  return (
    <section className="panel">
      <header className="panel-head">
        <h2>Model</h2>
        <p>{VIEW_HINTS[view]}</p>
      </header>

      <div className="toolbar">
        <Segmented label="View" value={view} options={VIEW_OPTIONS} onChange={setView} />
        <Segmented
          label="Sight"
          value={redDot ? "reddot" : "iron"}
          options={[
            { value: "reddot", label: manifest.optic.name },
            { value: "iron", label: "Iron sights" },
          ]}
          onChange={(value) => setRedDot(value === "reddot")}
        />
        <Segmented
          label="Lighting"
          value={lighting}
          options={[
            { value: "game", label: "Game range" },
            { value: "studio", label: "Grey studio" },
          ]}
          onChange={setLighting}
        />
        <Segmented
          label="Layout"
          value={layout}
          options={[
            { value: "compare", label: "Side by side" },
            { value: "single", label: "Single" },
          ]}
          onChange={setLayout}
        />
        {layout === "single" ? (
          <Segmented
            label="Style"
            value={singleStyle}
            options={styles.map((style) => ({ value: style.id, label: style.id.toUpperCase() }))}
            onChange={setSingleStyle}
          />
        ) : null}
        <div className="toolbar-group">
          <span className="toolbar-label">Orbit</span>
          <div className="toolbar-buttons">
            <button
              type="button"
              className={autoRotate ? "is-on" : ""}
              aria-pressed={autoRotate}
              onClick={() => setAutoRotate((value) => !value)}
            >
              Auto-rotate
            </button>
            <button type="button" onClick={resetView}>Reset</button>
          </div>
        </div>
      </div>

      <div className={`viewports viewports-${layout}`}>
        {shownStyles.map((style) => {
          const modelPath = gunModelPath(gun, style.id);
          const picked = pickedStyle === style.id;
          return (
            <article key={style.id} className={`option-card${picked ? " is-picked" : ""}`}>
              <ModelViewport
                gunUrl={assetUrl(files, modelPath)}
                gunDiskPath={assetDiskPath(modelPath)}
                opticUrl={assetUrl(files, opticPath(style.id))}
                redDot={redDot}
                view={view}
                lighting={lighting}
                adsFov={gun.weapon?.adsFov[0] ?? DEFAULT_ADS_FOV}
                orbit={orbit}
              />
              <footer className="option-foot">
                <div className="option-text">
                  <h3>
                    <span className="option-letter">{style.id.toUpperCase()}</span>
                    {style.name}
                  </h3>
                  {style.description ? <p>{style.description}</p> : null}
                </div>
                <button
                  type="button"
                  className={`pick-button${picked ? " is-on" : ""}`}
                  aria-pressed={picked}
                  onClick={() => onPick(picked ? null : style.id)}
                >
                  {picked ? "Picked" : "Pick"}
                </button>
              </footer>
            </article>
          );
        })}
      </div>
    </section>
  );
}
