import { type GlassArea, type Placed, placeSign, type SignPlace } from "../../../sim/input/touch/layout";
import { isRunCardUp } from "../../challenges/run-store";
import { gameNow } from "../../game-clock";
import { getLoadoutHud, subscribeLoadoutHud } from "../../hud/loadout-hud-store";
import { getSession, isHeldByHands } from "../../session";
import type { TouchPlace } from "../../settings/touch/touch-settings";
import { handSettings, onHandSettings } from "../hand-settings";
import { hands } from "../hands";
import { setTouchLayer } from "../poll";
import { MORE_PLACES } from "./layouts";
import { TiltReader } from "./tilt-reader";
import { TOUCH } from "./touch-numbers";
import { type GlassPlace, TouchPlay } from "./touch-play";

/**
 * The glass during play. One element over the whole screen takes every finger;
 * the buttons on it are only pictures (hud/touch/TouchHud.tsx) and
 * touch-play.ts knows what lies where. So nothing under a finger is ever
 * replaced, which would lose the finger. What changes while playing is
 * written here straight into the elements, and only when it is new.
 */

const getHeldPlate = () => {
  const { wanted } = getLoadoutHud();
  return wanted === null ? null : wanted === "slotA" ? "longGun" : "shortGun";
};
export const touchPlay = new TouchPlay(hands, getHeldPlate);
const tilt = new TiltReader(hands);

/** What React draws: it changes with the size of the glass, the settings and the gun in the hands. */
export type Glass = Readonly<{ placed: readonly Placed<GlassPlace>[]; opacity: number }>;
let glass: Glass = { placed: [], opacity: 1 };
const listeners = new Set<() => void>();
export const getGlass = () => glass;
export function subscribeGlass(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** The plates of the guns, millimetres: the one of the last gun in the hands is wide. They keep their sides. */
const PLATE = { wide: 21.5, small: 14, high: 7.6, gap: 1, bottom: 0.2 };
/** What stands left and right of them on the lower edge. */
const PLATES_FROM = { left: 25, right: 32.7 };

function placePlates(area: GlassArea, perMm: number, mirror: boolean): Placed<GlassPlace>[] {
  // With empty hands nothing moves: the next tap in the same place takes the gun again.
  const isShort = getLoadoutHud().lastGun === "slotB";
  const long = (isShort ? PLATE.small : PLATE.wide) * perMm;
  const short = (isShort ? PLATE.wide : PLATE.small) * perMm;
  const gap = PLATE.gap * perMm;
  const { left, right } = PLATES_FROM;
  const from = area.left + (mirror ? right : left) * perMm;
  const to = area.right - (mirror ? left : right) * perMm;
  const start = (from + to - long - gap - short) / 2;
  const halfH = (PLATE.high * perMm) / 2;
  const y = area.bottom - PLATE.bottom * perMm - halfH;
  return [
    { place: "longGun", x: start + long / 2, y, halfW: long / 2, halfH, round: false },
    { place: "shortGun", x: start + long + gap + short / 2, y, halfW: short / 2, halfH, round: false },
  ];
}

/** The small sign for the sprint: half its size, as in touch-hud.css, and how far off the ring it stands (points). */
const SPRINT_SIGN = { half: 13, gap: 13 };
/** What it keeps off. The sheet under "More" is on the other side. */
const isInItsWay = (place: GlassPlace) => place !== "stick" && !MORE_PLACES.includes(place as TouchPlace);

/** The nub goes so far on its way to the rim, so the thumb leaves the sign above it free. */
const NUB_WAY = 0.7;

/** The elements that are written to: `place` buttons, and the parts of the stick. */
export type GlassParts = {
  /** All of the glass; it carries `data-` words for what is on. */
  root: HTMLElement;
  /** As large as the part of the screen without camera and home bar; the element in it is as wide as its left edge. */
  safe: HTMLElement;
  ring: HTMLElement;
  nub: HTMLElement;
  /** The small sign for the sprint, in the middle of the ring until it is moved. */
  sign: HTMLElement;
  zoom: HTMLElement;
};

const isOpen = () => {
  const session = getSession();
  return session.by === "touch" && isHeldByHands(session) && !isRunCardUp();
};

/** Listens and paints until the returned function is called. */
export function attachGlass({ root, safe, ring, nub, sign, zoom }: GlassParts): () => void {
  const attached = new AbortController();
  const { signal } = attached;

  function lay() {
    const { left, right, top, bottom } = safe.getBoundingClientRect();
    if (right - left <= 0) return;
    const { innerWidth } = window;
    const area: GlassArea = {
      left: Math.max(left, TOUCH.sideEdge), right: Math.min(right, innerWidth - TOUCH.sideEdge), top, bottom,
    };
    whole = area;
    touchPlay.lay(area, placePlates(area, touchPlay.perMm, handSettings.touch.mirror));
    glass = { placed: touchPlay.placed, opacity: handSettings.touch.opacity };
    for (const listener of listeners) listener();
    written.clear();
  }
  const written = new Map<string, string | boolean>();
  let whole: GlassArea = { left: 0, top: 0, right: 0, bottom: 0 };
  const signAt: SignPlace = { way: 0, x: 0, y: 0 };
  lay();
  const sizes = new ResizeObserver(lay);
  sizes.observe(safe);
  // Turned to its other side the phone has a safe area of the same size in another place.
  if (safe.firstElementChild) sizes.observe(safe.firstElementChild);
  let held = getHeldPlate();
  const removeGuns = subscribeLoadoutHud(() => {
    if (held === (held = getHeldPlate())) return;
    lay();
  });
  const removeSettings = onHandSettings(lay);

  // ── Fingers ─────────────────────────────────────────────

  /** The one way out of everything: a call, a gesture of the system. A phone held upright pauses (phone/PhoneShell.tsx). */
  const letGo = () => {
    hands.letGo(gameNow());
    touchPlay.sync(isOpen(), gameNow());
  };

  function on(type: "touchstart" | "touchmove" | "touchend", act: (touch: Touch, nowMs: number, atMs: number) => void) {
    root.addEventListener(type, (event) => {
      if (event.cancelable) event.preventDefault();
      // eslint-disable-next-line no-restricted-properties -- real time: compared with the event's own stamp
      const realMs = performance.now();
      const age = realMs - event.timeStamp;
      const lateBy = age >= 0 && age < 1000 ? age : 0;
      const nowMs = realMs - lateBy;
      const atMs = gameNow() - lateBy;
      touchPlay.sync(isOpen(), atMs);
      for (const touch of event.changedTouches) act(touch, nowMs, atMs);
      const { touches } = event;
      touchPlay.keep((id) => {
        for (const touch of touches) if (touch.identifier === id) return true;
        return false;
      }, nowMs, atMs);
    }, { passive: false, signal });
  }
  on("touchstart", ({ identifier, clientX, clientY }, nowMs, atMs) => touchPlay.down(identifier, clientX, clientY, nowMs, atMs));
  on("touchmove", ({ identifier, clientX, clientY }, nowMs) => touchPlay.move(identifier, clientX, clientY, nowMs));
  on("touchend", ({ identifier }, nowMs, atMs) => touchPlay.up(identifier, nowMs, atMs));
  root.addEventListener("touchcancel", (event) => {
    letGo();
    const { touches } = event;
    touchPlay.keep((id) => [...touches].some(({ identifier }) => identifier === id), 0, gameNow());
  }, { signal });
  root.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
  // The canvas is made anew, and with it the player's frame.
  window.addEventListener("webglcontextlost", letGo, { capture: true, signal });

  // ── Picture ─────────────────────────────────────────────

  const isNew = (key: string, value: string | boolean) => {
    if (written.get(key) === value) return false;
    written.set(key, value);
    return true;
  };
  const flag = (key: string, on: boolean) => {
    if (isNew(key, on)) root.toggleAttribute(`data-${key}`, on);
  };

  function paint() {
    const { stick } = touchPlay;
    const { seen } = hands;
    flag("stick", stick.held);
    flag("sprint", stick.sprints);
    flag("lock", stick.locked || stick.wouldLock);
    flag("more", touchPlay.moreOpen);
    flag("zooms", touchPlay.zooms);
    let atRest = null;
    for (const button of touchPlay.placed) {
      const { place } = button;
      if (place === "stick") atRest = button;
      else if (isNew(`place-${place}`, touchPlay.isDown(place))) {
        root.querySelector(`[data-place="${place}"]`)?.toggleAttribute("data-down", touchPlay.isDown(place));
      }
    }
    if (atRest) {
      const x = stick.held ? stick.middleX - atRest.x : 0;
      const y = stick.held ? stick.middleY - atRest.y : 0;
      const ringAt = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
      if (isNew("ring", ringAt)) {
        ring.style.transform = ringAt;
        const middle = { x: atRest.x + x, y: atRest.y + y, half: atRest.halfW };
        if (!stick.held) signAt.way = 0;
        placeSign(signAt, middle, SPRINT_SIGN, touchPlay.placed, isInItsWay, whole, handSettings.touch.mirror);
        const signIs = `translate(${(signAt.x - middle.x).toFixed(1)}px, ${(signAt.y - middle.y).toFixed(1)}px)`;
        if (isNew("sign", signIs)) sign.style.transform = signIs;
      }
      const out = Math.hypot(stick.outX, stick.outUp);
      const most = atRest.halfW * NUB_WAY;
      const share = stick.held && out > 0 ? Math.min(1, most / out) : 0;
      const nubAt = stick.locked && !stick.held
        ? `translate(0, ${(-most).toFixed(1)}px)`
        : `translate(${(stick.outX * share).toFixed(1)}px, ${(-stick.outUp * share).toFixed(1)}px)`;
      if (isNew("nub", nubAt)) nub.style.transform = nubAt;
    }
    if (touchPlay.zooms && seen.raise === 1) {
      const word = `${Math.round(seen.zoom * 10) / 10}x`;
      if (isNew("zoom-word", word)) zoom.textContent = word;
    }
  }

  setTouchLayer({
    step(nowMs) {
      const atMs = gameNow();
      const open = isOpen();
      touchPlay.sync(open, atMs);
      touchPlay.step(nowMs, atMs);
      tilt.step(nowMs, open, touchPlay.touched);
      paint();
    },
  });

  return () => {
    attached.abort();
    sizes.disconnect();
    removeGuns();
    removeSettings();
    setTouchLayer(null);
    tilt.stop();
    touchPlay.sync(false, gameNow());
    paint();
  };
}
