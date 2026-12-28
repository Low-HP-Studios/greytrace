import { useEffect, useRef, useState } from "react";
import { addAfterEffect, addEffect } from "@react-three/fiber";
import { sharedAudioManager } from "../Audio";
import { hands } from "../input/hands";
import { handSettings } from "../input/hand-settings";
import { perfReadout } from "../hud/perf-metrics-store";
import { getSession } from "../session";
import { isFullscreen } from "../session-input";
import type { GameSettings } from "../types";
import { PlayReport, readReport, writeReport } from "./play-report";
import "./report.css";

/**
 * `?touch&report`: measures while he plays and gives a text to copy in the
 * pause. A phone cannot be looked into from here, so the game has to say it.
 * It is kept in this tab and sent to nobody.
 */

const KEY = "greytrace.report";
/** What the page was doing when it was last heard of. A page the phone has closed says nothing more. */
const STATE_KEY = "greytrace.report.state";
type PageState = "closed" | "inPlay" | "away" | "menu";
/** Longer than this nothing was drawn at all: the page stood still. */
const BREAK_MS = 2000;

const report = new PlayReport(readReport(sessionStorage.getItem(KEY)));
const trouble = { errors: 0, last: "", lost: 0 };
let phone = "";

const isRunning = () => {
  const { phase, overlay } = getSession();
  return phase === "playing" && overlay === "none" && document.visibilityState === "visible";
};

function tell(state: PageState) {
  try {
    sessionStorage.setItem(STATE_KEY, state);
    sessionStorage.setItem(KEY, JSON.stringify(report.saved));
  } catch {
    // Full or forbidden: then it holds until the page is loaded again.
  }
}

const say = () => tell(document.visibilityState === "hidden" ? "away" : getSession().phase === "playing" ? "inPlay" : "menu");

/** Once, when the game is loaded. */
function begin() {
  const before = sessionStorage.getItem(STATE_KEY) as PageState | null;
  const { reloads } = report.saved;
  if (before === "closed") reloads.asked += 1;
  else if (before === "away") reloads.away += 1;
  else if (before !== null) reloads.inPlay += 1;
  say();
  document.addEventListener("visibilitychange", say);
  window.addEventListener("pagehide", () => tell("closed"));
  window.addEventListener("pageshow", ({ persisted }) => { if (persisted) say(); });
  const wrong = (text: string) => {
    trouble.errors += 1;
    trouble.last = text.slice(0, 200);
  };
  window.addEventListener("error", ({ message }) => { if (message) wrong(message); });
  window.addEventListener("unhandledrejection", ({ reason }) => wrong(String(reason)));
  window.addEventListener("webglcontextlost", () => { trouble.lost += 1; }, { capture: true });
  const { userAgentData } = navigator as Navigator & {
    userAgentData?: { getHighEntropyValues?: (names: string[]) => Promise<{ model?: string; platformVersion?: string }> };
  };
  userAgentData?.getHighEntropyValues?.(["model", "platformVersion"]).then(({ model, platformVersion }) => {
    phone = [model, platformVersion && `Android ${platformVersion}`].filter(Boolean).join(", ");
  }, () => undefined);
  measure();
}

function measure() {
  let startedMs = 0;
  let lastMs = -1;
  let scriptMs = 0;
  /* eslint-disable no-restricted-properties -- real time: what a frame costs this phone */
  addEffect(() => {
    if (!isRunning()) {
      lastMs = -1;
      return;
    }
    startedMs = performance.now();
    const { currentTime } = document.timeline;
    const nowMs = typeof currentTime === "number" ? currentTime : startedMs;
    const intervalMs = nowMs - lastMs;
    if (lastMs >= 0 && intervalMs > 0 && intervalMs < BREAK_MS && report.frame(intervalMs, scriptMs, perfReadout.renderScale)) say();
    lastMs = nowMs;
    scriptMs = 0;
  });
  addAfterEffect(() => {
    if (lastMs >= 0) scriptMs = performance.now() - startedMs;
  });
  /* eslint-enable no-restricted-properties */
}

function getFacts({ graphicsPreset, touch, fov }: GameSettings): string[] {
  const canvas = document.querySelector<HTMLCanvasElement>(".app-shell canvas");
  const gl = canvas?.getContext("webgl2");
  const chip = gl?.getExtension("WEBGL_debug_renderer_info");
  const probe = document.body.appendChild(document.createElement("i"));
  probe.style.cssText = "position:fixed;visibility:hidden;padding:env(safe-area-inset-top,0) env(safe-area-inset-right,0) env(safe-area-inset-bottom,0) env(safe-area-inset-left,0)";
  const { paddingTop, paddingRight, paddingBottom, paddingLeft } = getComputedStyle(probe);
  const edges = [paddingTop, paddingRight, paddingBottom, paddingLeft].map((edge) => Math.round(parseFloat(edge))).join(" ");
  probe.remove();
  return [
    ...(phone ? [`Phone: ${phone}`] : []),
    `Browser: ${navigator.userAgent}`,
    `Chip: ${gl && chip ? String(gl.getParameter(chip.UNMASKED_RENDERER_WEBGL)) : "not told"}`,
    `Window: ${window.innerWidth} x ${window.innerHeight} of ${screen.width} x ${screen.height}, ${window.devicePixelRatio} pixels a point, ` +
      `safe edges ${edges}, ${isFullscreen() ? "fullscreen" : "no fullscreen"}, turned ${screen.orientation?.angle ?? "?"}`,
    `Picture: ${canvas?.width ?? 0} x ${canvas?.height ?? 0}, ${graphicsPreset}, view ${fov}`,
    `Play: ${hands.device}, layout ${touch.layout}, thumb ${touch.thumb}, buttons ${touch.size}, assist ${touch.assist}, tilt ${touch.tilt} ${touch.tiltRatio}`,
    `Sound: ${sharedAudioManager.isAwake ? "on" : "asleep"} (it rests in the pause)`,
    `Errors: ${trouble.errors}${trouble.last ? ` (last: ${trouble.last})` : ""}, picture lost ${trouble.lost} times`,
  ];
}

begin();

export default function Report({ paused, settings }: { paused: boolean; settings: GameSettings }) {
  const [text, setText] = useState<string | null>(null);
  const [answer, setAnswer] = useState("Copy");
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    say();
    if (!paused) setText(null);
  }, [paused]);
  if (!paused) return null;
  if (text === null) {
    return (
      <button
        type="button"
        className="gt-report-open"
        onClick={() => {
          setAnswer("Copy");
          setText(writeReport(report, getFacts(settings)));
        }}
      >
        Report
      </button>
    );
  }
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      setAnswer("Copied");
    } catch {
      field.current?.focus();
      field.current?.select();
      setAnswer("Marked: copy it by hand");
    }
  };
  return (
    <div className="gt-report" role="dialog" aria-label="Report">
      <p>Copy this text and paste it in the chat. The game sends it to nobody.</p>
      <textarea ref={field} readOnly value={text} />
      <div>
        <button type="button" onClick={() => setText(null)}>Close</button>
        <button type="button" className="is-main" onClick={() => void copy()}>{answer}</button>
      </div>
    </div>
  );
}
