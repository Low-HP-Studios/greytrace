import { useEffect, useMemo, useState } from "react";
import {
  assetDiskPath,
  assetUrl,
  gunModelPath,
  IRON_SIGHTS,
  opticInfoFiles,
  opticLabel,
  opticPath,
  resolveOptions,
  useAssetJson,
  useAssetJsonFiles,
  type AssetFiles,
  type ReviewGun,
} from "./data";
import { DEFAULT_ORBIT } from "./orbit";
import {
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
  turntable: "Drag to orbit, scroll to zoom. All options turn together.",
  firstPerson: "Game field of view, gun at the game's hip position.",
  sight: "Eye at the sight, looking down the barrel at the gun's ADS field of view.",
  thirdPerson: "Base M body, armed idle, gun in the right hand. Drag to orbit, scroll to zoom.",
};

const AUTO_ROTATE_SPEED = 0.4;
const DEFAULT_ADS_FOV = 55;

export function ModelSection({
  gun,
  files,
  pickedStyle,
  onPick,
  pickedSight,
  onPickSight,
}: {
  gun: ReviewGun;
  files: AssetFiles;
  pickedStyle: string | null;
  onPick: (style: string | null) => void;
  pickedSight: string | null;
  onPickSight: (sight: string | null) => void;
}) {
  const styles = resolveOptions(
    useAssetJson(files, gun.models.infoFile),
    gun.models.options,
    "Option",
  );
  const sightsInfo = useAssetJsonFiles(files, opticInfoFiles(gun));
  const sightOptions = [
    ...(gun.sights.iron ? [{ value: IRON_SIGHTS, label: "Iron sights" }] : []),
    ...gun.sights.optics.map((entry) => ({
      value: entry.id,
      label: opticLabel(entry, sightsInfo),
    })),
  ];
  const [sight, setSight] = useState(pickedSight ?? gun.sights.default);
  const optic = gun.sights.optics.find((entry) => entry.id === sight) ?? null;
  const adsLevels = gun.weapon?.adsFov ?? [DEFAULT_ADS_FOV];
  const [zoomLevel, setZoomLevel] = useState(0);
  const adsFov = adsLevels[Math.min(zoomLevel, adsLevels.length - 1)];
  const [view, setView] = useState<ViewMode>("turntable");
  const [lighting, setLighting] = useState<LightingMode>("game");
  const [layout, setLayout] = useState<"compare" | "single">("compare");
  const [singleStyle, setSingleStyle] = useState(styles[0]?.id ?? "");
  const [autoRotate, setAutoRotate] = useState(true);
  // Dev preview of the moving parts: each press fires one shot.
  const [fireCount, setFireCount] = useState(0);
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
        {sightOptions.length > 1 ? (
          <div className="sight-pick">
            <Segmented label="Sight" value={sight} options={sightOptions} onChange={setSight} />
            <button
              type="button"
              className={`pick-button${pickedSight === sight ? " is-on" : ""}`}
              aria-pressed={pickedSight === sight}
              onClick={() => onPickSight(pickedSight === sight ? null : sight)}
            >
              {pickedSight === sight ? "Sight picked" : "Pick sight"}
            </button>
          </div>
        ) : (
          <div className="toolbar-group">
            <span className="toolbar-label">Sight</span>
            <span className="muted">{sightOptions[0]?.label ?? "None"} only</span>
          </div>
        )}
        {adsLevels.length > 1 ? (
          <Segmented
            label="ADS zoom"
            value={String(Math.min(zoomLevel, adsLevels.length - 1))}
            options={adsLevels.map((fov, index) => ({
              value: String(index),
              label: `Level ${index + 1} (${fov}°)`,
            }))}
            onChange={(value) => setZoomLevel(Number(value))}
          />
        ) : null}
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
            label="Option"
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
        {gun.weapon ? (
          <div className="toolbar-group">
            <span className="toolbar-label">Parts</span>
            <div className="toolbar-buttons">
              <button type="button" onClick={() => setFireCount((count) => count + 1)}>
                Fire
              </button>
            </div>
          </div>
        ) : null}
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
                optic={optic
                  ? {
                    name: opticLabel(optic, sightsInfo),
                    url: assetUrl(files, opticPath(optic, style.id)),
                    magnified: optic.magnified === true,
                  }
                  : null}
                view={view}
                lighting={lighting}
                adsFov={adsFov}
                orbit={orbit}
                weaponId={gun.weapon?.id ?? null}
                fireCount={fireCount}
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
