import { type CSSProperties, type PointerEvent, useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import type { GlassArea, Placed } from "../../../sim/input/touch/layout";
import { boxOf } from "../../hud/touch/box-of";
import { ButtonFace, Ground } from "../../hud/touch/ButtonFace";
import { GunPlate } from "../../hud/touch/GunPlate";
import { useLoadoutHud } from "../../hud/loadout-hud-store";
import { useFocusLayer } from "../../input/focus/use-focus-layer";
import { getSeenShare, splitPlates } from "../../input/touch/layouts";
import { measureGlass } from "../../input/touch/touch-layer";
import { TOUCH } from "../../input/touch/touch-numbers";
import type { GlassPlace } from "../../input/touch/touch-play";
import { type EditView, getPlaceName, LayoutEdit, type LayoutParts, partsOf } from "../../settings/touch/layout-edit";
import type { TouchPlace, TouchSettings } from "../../settings/touch/touch-settings";
import type { WeaponLoadout } from "../../weapons/catalog";
import { closeOnBack } from "../close-on-back";
import { EditHand, type InHand, SLIP } from "./edit-hand";
import { EditorPanel } from "./EditorPanel";
import { type Corner, isClear, keepOnGlass, placePanel } from "./panel-place";
import "../../hud/touch/touch-hud.css";
import "./layout-editor.css";

/** So long after the last change (ms) it is saved: a slider gives many numbers. */
const SAVE_AFTER_MS = 250;
const RANGE_PICTURE = "/assets/phone/editor-range.webp";

/** Kept through "Try it", with its steps back. */
let kept: LayoutEdit | null = null;

function takeEdit(touch: TouchSettings): LayoutEdit {
  const parts = partsOf(touch);
  const now = kept?.view.parts;
  const isHis = now && (Object.keys(parts) as (keyof LayoutParts)[]).every((key) => JSON.stringify(parts[key]) === JSON.stringify(now[key]));
  kept = isHis && kept ? kept : new LayoutEdit(parts);
  return kept;
}

function Item({ button, view, loadout }: { button: Placed<TouchPlace>; view: EditView; loadout: WeaponLoadout }) {
  const { place, halfW } = button;
  const { slotA, slotB, lastGun } = useLoadoutHud();
  const { parts, selected, covered } = view;
  const least = (TOUCH.leastButton * TOUCH.perMm) / 2;
  const isOn = place === selected;
  const isCovered = covered.some((two) => two.includes(place));
  let picture;
  if (place === "plates") {
    const [long, short] = splitPlates({ ...button, place, x: button.halfW, y: button.halfH }, lastGun === "slotB");
    picture = (
      <>
        <GunPlate style={boxOf(long)} slot={slotA} held={lastGun === "slotA"} last={false} wait={null} loadout={loadout} />
        <GunPlate style={boxOf(short)} slot={slotB} held={lastGun === "slotB"} last={false} wait={null} loadout={loadout} />
      </>
    );
  } else if (place === "stick") {
    picture = <span className="touch-stick"><Ground /><span className="touch-nub"><Ground /></span></span>;
  } else {
    picture = (
      <span className="touch-button">
        {place === "zoom" ? <><Ground /><b className="touch-zoom">2x</b></> : <ButtonFace place={place as GlassPlace} withWord={false} />}
      </span>
    );
  }
  return (
    <span
      className={`gt-le-item${isOn ? " is-on" : ""}${isCovered ? " is-covered" : ""}${button.round ? "" : " is-plates"}`}
      data-edit={place}
      style={{ ...boxOf(button), "--touch-opacity": getSeenShare(parts, place) } as CSSProperties}
    >
      {picture}
      {button.round && halfW < least ? <i className="gt-le-field" style={{ inset: halfW - least }} /> : null}
      <i className="gt-le-mark" />
    </span>
  );
}

/** Where nothing can be put: beside the camera, and where the phone has gestures of its own. */
const Edges = ({ glass: { left, right, top, bottom } }: { glass: GlassArea }) => (
  <>
    <i className="gt-le-edge" style={{ left: 0, top: 0, width: left, height: "100%" }} />
    <i className="gt-le-edge" style={{ left: right, top: 0, right: 0, height: "100%" }} />
    <i className="gt-le-edge" style={{ left, top: 0, width: right - left, height: top }} />
    <i className="gt-le-edge" style={{ left, top: bottom, width: right - left, bottom: 0 }} />
  </>
);

/** Over a still picture of the range: from the pause it is the range itself, in the menu a photo of it. */
export default function LayoutEditor({ touch, loadout, hasRange, onSave, onTry, onClose }: {
  touch: TouchSettings;
  loadout: WeaponLoadout;
  hasRange: boolean;
  onSave: (parts: LayoutParts) => void;
  onTry: () => void;
  onClose: () => void;
}) {
  const [edit] = useState(() => takeEdit(touch));
  const view = useSyncExternalStore(edit.subscribe, edit.getView);
  const root = useRef<HTMLDivElement>(null);
  const safe = useRef<HTMLDivElement>(null);
  const stage = useRef<HTMLDivElement>(null);
  const lineX = useRef<HTMLElement>(null);
  const lineY = useRef<HTMLElement>(null);
  const panel = useRef<HTMLElement>(null);
  const panelAt = useRef<Corner | null>(null);

  const [isFolded, setIsFolded] = useState(false);
  /** The finger on the head has moved the panel: its click does not fold it. */
  const hasMoved = useRef(false);

  // ── Saving ──────────────────────────────────────────────
  const saved = useRef(view.parts);
  const latest = useRef(onSave);
  useEffect(() => {
    latest.current = onSave;
  });
  const save = useCallback(() => {
    const { parts } = edit.view;
    if (parts === saved.current) return;
    saved.current = parts;
    latest.current(parts);
  }, [edit]);
  useEffect(() => {
    const timer = window.setTimeout(save, SAVE_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [save, view.parts]);
  useEffect(() => {
    // A call, or the page thrown away in the background.
    document.addEventListener("visibilitychange", save);
    return () => document.removeEventListener("visibilitychange", save);
  }, [save]);
  const close = useCallback(() => {
    save();
    kept = null;
    onClose();
  }, [onClose, save]);
  const tryIt = () => {
    save();
    onTry();
  };
  useEffect(() => closeOnBack(close), [close]);
  useFocusLayer({ id: "layout-editor", level: 4, root: () => panel.current, start: ".is-accent", buttons: { east: close } }, true);

  // ── The glass and the panel ─────────────────────────────
  useLayoutEffect(() => {
    if (!safe.current) return;
    const lay = () => {
      const area = safe.current && measureGlass(safe.current);
      if (area) edit.lay(area);
    };
    lay();
    const sizes = new ResizeObserver(lay);
    sizes.observe(safe.current);
    if (safe.current.firstElementChild) sizes.observe(safe.current.firstElementChild);
    return () => sizes.disconnect();
  }, [edit]);

  const putPanel = useCallback((at: Corner) => {
    const { current: box } = panel;
    if (!box) return;
    // It is there at once, and glides only from then on.
    if (!panelAt.current) box.style.transition = "none";
    box.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
    if (!panelAt.current) {
      void box.offsetWidth;
      box.style.transition = "";
    }
    panelAt.current = at;
  }, []);
  /** Out of the way of the button in his hand, or of the one he has picked. */
  const keepPanelOff = useCallback((held: Placed<TouchPlace> | null) => {
    const { current: box } = panel;
    if (!box || edit.view.placed.length === 0) return;
    const size = { width: box.offsetWidth, height: box.offsetHeight };
    const from = panelAt.current;
    const others = edit.view.placed.filter(({ place }) => place !== held?.place);
    if (!from || (held && !isClear(keepOnGlass(from, size, edit.glass), size, held))) putPanel(placePanel(size, edit.glass, others, held, from));
    else putPanel(keepOnGlass(from, size, edit.glass));
  }, [edit, putPanel]);
  useLayoutEffect(() => {
    keepPanelOff(view.placed.find(({ place }) => place === view.selected) ?? null);
  }, [isFolded, keepPanelOff, view]);
  // What he has just picked wants its sliders.
  const picked = `${view.page} ${view.selected ?? ""}`;
  const [shownFor, setShownFor] = useState(picked);
  if (shownFor !== picked) {
    setShownFor(picked);
    setIsFolded(false);
  }

  const grabPanel = (event: PointerEvent<HTMLElement>) => {
    const { pointerId, clientX, clientY } = event;
    const head: HTMLElement = event.currentTarget;
    const from = panelAt.current;
    const box = panel.current;
    if (!from || !box) return;
    head.setPointerCapture(pointerId);
    box.dataset.held = "";
    hasMoved.current = false;
    const size = { width: box.offsetWidth, height: box.offsetHeight };
    const over = new AbortController();
    head.addEventListener("pointermove", (move) => {
      if (move.pointerId !== pointerId) return;
      const [wayX, wayY] = [move.clientX - clientX, move.clientY - clientY];
      hasMoved.current ||= Math.hypot(wayX, wayY) > SLIP;
      if (hasMoved.current) putPanel(keepOnGlass({ x: from.x + wayX, y: from.y + wayY }, size, edit.glass));
    }, { signal: over.signal });
    const end = () => {
      delete box.dataset.held;
      over.abort();
    };
    head.addEventListener("pointerup", end, { signal: over.signal });
    head.addEventListener("pointercancel", end, { signal: over.signal });
  };

  // ── Fingers ─────────────────────────────────────────────
  useEffect(() => {
    const glass = stage.current;
    if (!glass) return;
    const itemOf = (place: TouchPlace) => glass.querySelector<HTMLElement>(`[data-edit="${place}"]`);
    const buttonOf = (wanted: TouchPlace) => edit.view.placed.find(({ place }) => place === wanted);
    const line = (element: HTMLElement | null, at: number | null, way: "X" | "Y") => {
      if (!element) return;
      element.hidden = at === null;
      if (at !== null) element.style.transform = `translate${way}(${at}px)`;
    };
    const hand = new EditHand({
      placed: () => edit.view.placed,
      selected: () => edit.view.selected,
      area: () => edit.glass,
      perMm: () => edit.perMm,
      select: (place) => flushSync(() => edit.select(place)),
      show: ({ place, x, y, scale, lineX: atX, lineY: atY }: InHand) => {
        const button = buttonOf(place);
        const item = itemOf(place);
        if (!button || !item) return;
        item.style.transform = `translate(${(x - button.x).toFixed(1)}px, ${(y - button.y).toFixed(1)}px) scale(${scale.toFixed(3)})`;
        if (root.current) root.current.dataset.dragging = "";
        line(lineX.current, atX, "X");
        line(lineY.current, atY, "Y");
        keepPanelOff({ ...button, x, y, halfW: button.halfW * scale, halfH: button.halfH * scale });
      },
      done: (now) => {
        delete root.current?.dataset.dragging;
        line(lineX.current, null, "X");
        line(lineY.current, null, "Y");
        if (now) {
          const button = edit.buttonOf(now.place);
          flushSync(() => edit.put(now.place, now.x, now.y, now.scale === 1 || !button ? undefined : button.size * now.scale));
        }
        for (const item of glass.querySelectorAll<HTMLElement>("[data-edit]")) item.style.transform = "";
      },
    });
    const removed = new AbortController();
    const { signal } = removed;
    glass.addEventListener("pointerdown", (event) => {
      if (event.pointerType === "mouse" && event.button !== 0) return;
      event.preventDefault();
      // A field with a name in it takes the name.
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
      glass.setPointerCapture(event.pointerId);
      hand.down(event.pointerId, event.clientX, event.clientY);
    }, { signal });
    glass.addEventListener("pointermove", (event) => hand.move(event.pointerId, event.clientX, event.clientY), { signal });
    glass.addEventListener("pointerup", (event) => hand.up(event.pointerId), { signal });
    glass.addEventListener("pointercancel", () => hand.cancel(), { signal });
    glass.addEventListener("contextmenu", (event) => event.preventDefault(), { signal });
    return () => removed.abort();
  }, [edit, keepPanelOff]);

  // The one he has picked lies on top of the others.
  const { placed, selected } = view;
  return (
    <div ref={root} className="gt-le" role="dialog" aria-modal="true" aria-label={selected ? `Edit buttons: ${getPlaceName(selected)}` : "Edit buttons"}>
      {hasRange ? null : <img className="gt-le-range" src={RANGE_PICTURE} alt="" />}
      <div ref={safe} className="touch-safe"><i className="touch-edge" /></div>
      <Edges glass={edit.glass} />
      <div ref={stage} className="touch-hud gt-le-stage">
        <i ref={lineX} className="gt-le-guide is-upright" hidden />
        <i ref={lineY} className="gt-le-guide" hidden />
        {placed.map((button) => <Item key={button.place} button={button} view={view} loadout={loadout} />)}
      </div>
      <EditorPanel
        edit={edit} view={view} box={panel} isFolded={isFolded} onFold={() => { if (!hasMoved.current) setIsFolded((now) => !now); }}
        onGrab={grabPanel} onTry={tryIt} onDone={close}
      />
    </div>
  );
}
