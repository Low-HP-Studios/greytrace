import { memo, useEffect, useRef } from "react";
import type { StatsBarMode } from "../types";
import {
  PERF_GRAPH_COLUMNS,
  perfReadout,
  setPerfMeterMode,
  subscribePerfReadout,
} from "./perf-metrics-store";
import "./minimal-stats-bar.css";

/** No numbers for this long (ms): the canvas draws nothing, so show none. */
const STALE_MS = 2000;
const EMPTY = "–";
/** Graph scale: a frame of this many frame budgets reaches the top. */
const GRAPH_TOP = 4;
const GRAPH_COLOR = "rgba(235, 233, 228, 0.5)";
const GRAPH_HITCH_COLOR = "#ff8048";

const percent = (value: number) => `${Math.round(value)}%`;

function setText(node: Element, text: string) {
  if (node.textContent !== text) node.textContent = text;
}

/** One cell per digit: the display face has no equal-width digits. */
function setFps(cells: Element, value: number | null) {
  const text = value === null ? EMPTY : String(Math.min(999, Math.round(value)));
  for (let index = 0; index < 3; index += 1) {
    setText(cells.children[index], text[text.length - 3 + index] ?? "");
  }
}

function drawGraph(canvas: HTMLCanvasElement) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const { width, height } = canvas;
  context.clearRect(0, 0, width, height);
  const step = width / PERF_GRAPH_COLUMNS;
  for (let column = 0; column < PERF_GRAPH_COLUMNS; column += 1) {
    // Oldest on the left, newest on the right.
    const index = (perfReadout.graphHead + column) % PERF_GRAPH_COLUMNS;
    const budgets = perfReadout.graph[index];
    if (budgets <= 0) continue;
    const left = Math.round(column * step);
    const barHeight = Math.max(1, Math.round((Math.min(budgets, GRAPH_TOP) / GRAPH_TOP) * height));
    context.fillStyle = perfReadout.graphHitch[index] ? GRAPH_HITCH_COLOR : GRAPH_COLOR;
    context.fillRect(left, height - barHeight, Math.round((column + 1) * step) - left, barHeight);
  }
}

/**
 * The game's own performance numbers, top right. FPS keeps its place when the
 * other numbers come and go. The numbers and the graph are written straight
 * into the DOM a few times per second, so nothing in React renders for them.
 */
export const MinimalStatsBar = memo(function MinimalStatsBar({ mode }: { mode: StatsBarMode }) {
  return mode === "off" ? null : <StatsBarReadout key={mode} full={mode === "full"} />;
});

function StatsBarReadout({ full }: { full: boolean }) {
  const barRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const bar = barRef.current;
    if (!bar) return;
    const cell = (name: string) => bar.querySelector<HTMLElement>(`[data-stat="${name}"]`);
    const fps = cell("fps");
    const frame = cell("frame");
    const low = cell("low");
    const gpu = cell("gpu");
    const cpu = cell("cpu");
    const scale = cell("scale");
    const write = (target: HTMLElement | null, text: string, problem = false) => {
      if (!target) return;
      setText(target.lastElementChild ?? target, text);
      target.classList.toggle("is-problem", problem);
    };

    const show = () => {
      const { ready, renderScale } = perfReadout;
      if (fps) {
        setFps(fps.firstElementChild ?? fps, ready ? perfReadout.fps : null);
        fps.classList.toggle("is-problem", ready && perfReadout.slow);
      }
      const { frameMs, lowFps, cpuPercent, gpuPercent } = perfReadout;
      write(frame, ready ? `${frameMs < 99.95 ? frameMs.toFixed(1) : Math.round(frameMs)} ms` : EMPTY);
      write(
        low,
        ready && lowFps > 0 ? String(Math.min(999, Math.round(lowFps))) : EMPTY,
        ready && perfReadout.uneven,
      );
      write(cpu, ready ? percent(cpuPercent) : EMPTY, ready && perfReadout.cpuLimits);
      write(gpu, ready && gpuPercent >= 0 ? percent(gpuPercent) : EMPTY, ready && perfReadout.gpuLimits);
      if (gpu) gpu.hidden = !perfReadout.gpuTiming;
      write(scale, percent(renderScale * 100));
      if (scale) scale.hidden = renderScale > 0.995;
    };

    let textVersion = -1;
    let updated = true;
    const update = () => {
      updated = true;
      if (textVersion !== perfReadout.textVersion) {
        textVersion = perfReadout.textVersion;
        show();
      }
      if (canvasRef.current) drawGraph(canvasRef.current);
    };
    show();
    setPerfMeterMode(full ? "full" : "fps");
    const unsubscribe = subscribePerfReadout(update);
    const staleTimer = window.setInterval(() => {
      if (!updated) {
        perfReadout.ready = false;
        show();
      }
      updated = false;
    }, STALE_MS);
    return () => {
      window.clearInterval(staleTimer);
      unsubscribe();
      setPerfMeterMode("off");
    };
  }, [full]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const observer = new ResizeObserver(() => {
      const ratio = window.devicePixelRatio || 1;
      canvas.width = Math.max(1, Math.round(canvas.clientWidth * ratio));
      canvas.height = Math.max(1, Math.round(canvas.clientHeight * ratio));
      drawGraph(canvas);
    });
    observer.observe(canvas);
    return () => observer.disconnect();
  }, []);

  return (
    <div className={`stats-bar${full ? " stats-bar--full" : ""}`} ref={barRef} role="group" aria-label="Performance">
      <span className="stats-bar__fps" data-stat="fps">
        <span className="stats-bar__digits">
          <span /><span /><span />
        </span>
        <span className="stats-bar__label">fps</span>
      </span>
      {full
        ? (
          <>
            <span className="stats-bar__cell stats-bar__cell--frame" data-stat="frame">
              <span className="stats-bar__value" />
            </span>
            <span className="stats-bar__cell stats-bar__cell--low" data-stat="low">
              <span className="stats-bar__label">1% low</span>
              <span className="stats-bar__value" />
            </span>
            <span className="stats-bar__cell" data-stat="gpu">
              <span className="stats-bar__label">GPU</span>
              <span className="stats-bar__value" />
            </span>
            <span className="stats-bar__cell" data-stat="cpu">
              <span className="stats-bar__label">CPU</span>
              <span className="stats-bar__value" />
            </span>
            <span className="stats-bar__cell" data-stat="scale">
              <span className="stats-bar__label">Res</span>
              <span className="stats-bar__value" />
            </span>
            <canvas className="stats-bar__graph" ref={canvasRef} aria-hidden="true" />
          </>
        )
        : null}
    </div>
  );
}
