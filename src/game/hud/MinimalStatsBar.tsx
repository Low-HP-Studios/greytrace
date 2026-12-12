import { memo, useSyncExternalStore } from "react";
import { getPerfReadout, subscribePerfReadout } from "./perf-metrics-store";
import "./minimal-stats-bar.css";

type MinimalStatsBarProps = {
  visible: boolean;
};

export const MinimalStatsBar = memo(function MinimalStatsBar({
  visible,
}: MinimalStatsBarProps) {
  if (!visible) {
    return null;
  }
  return <MinimalStatsBarReadout />;
});

function MinimalStatsBarReadout() {
  const metrics = useSyncExternalStore(subscribePerfReadout, getPerfReadout);

  return (
    <div className="minimal-stats-bar" role="status">
      <span>Ping: -</span>
      <span>FPS: {Math.round(metrics.fps)}</span>
      <span>CPU: {metrics.cpuUtilPercent}%</span>
      <span>GPU: {metrics.gpuUtilPercent}%</span>
      {metrics.renderScale < 0.999
        ? <span>Res: {Math.round(metrics.renderScale * 100)}%</span>
        : null}
    </div>
  );
}
