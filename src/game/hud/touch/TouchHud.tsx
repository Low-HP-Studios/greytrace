import { type CSSProperties, memo, useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Placed } from "../../../sim/input/touch/layout";
import { isCardPhase, useRun } from "../../challenges/run-store";
import { gameNow } from "../../game-clock";
import { MORE_PLACES } from "../../input/touch/layouts";
import { attachGlass, getGlass, subscribeGlass } from "../../input/touch/touch-layer";
import type { GlassPlace } from "../../input/touch/touch-play";
import type { TouchPlace } from "../../settings/touch/touch-settings";
import type { WeaponSlotId } from "../../Weapon";
import { getLoadoutFinish, getWeapon, type WeaponLoadout } from "../../weapons/catalog";
import { getLoadoutSight } from "../../weapons/sight-choice";
import { markUrl } from "../gun-marks";
import { type GunWait, type HudGun, useLoadoutHud } from "../loadout-hud-store";
import { useSlideWait } from "../slide-wait";
import { Runner, TouchIcon } from "./touch-icons";
import "./touch-hud.css";

/** At this share of the magazine or less the number turns to the warning color. */
const LOW_SHARE = 0.25;
const WORDS: Partial<Record<GlassPlace, string>> = { guns: "Guns", view: "Camera", inspect: "Look" };

/** The ground of a button, as round as the place where a finger counts: see-through, with a light line and a dark one round it, for sand and for sky. */
const Ground = () => (
  <svg className="touch-ground" viewBox="0 0 100 100">
    <circle className="edge" cx="50" cy="50" r="50" />
    <circle className="face" cx="50" cy="50" r="50" />
  </svg>
);

/** Runs to its full width, moved by the browser. Without a start it stands empty. */
function Line({ wait: { startedAt, durationMs } }: { wait: GunWait }) {
  const [elapsed] = useState(() => (startedAt === null ? 0 : gameNow() - startedAt));
  return (
    <span className="touch-line">
      <i
        style={{
          animationDuration: `${durationMs}ms`,
          animationDelay: `${-elapsed}ms`,
          animationPlayState: startedAt === null ? "paused" : "running",
        }}
      />
    </span>
  );
}

const boxOf = ({ x, y, halfW, halfH }: Placed<GlassPlace>): CSSProperties =>
  ({ left: x - halfW, top: y - halfH, width: halfW * 2, height: halfH * 2 });

function SlideLine() {
  const wait = useSlideWait();
  return wait ? <Line key={wait.startedAt} wait={wait} /> : null;
}

const Button = memo(function Button({ button }: { button: Placed<GlassPlace> }) {
  const { place } = button;
  const word = WORDS[place];
  return (
    <span
      className={`touch-button${MORE_PLACES.includes(place as TouchPlace) ? " in-more" : ""}`}
      data-place={place}
      style={boxOf(button)}
    >
      <Ground />
      <TouchIcon place={place} />
      {word ? <b className="touch-word">{word}</b> : null}
      {place === "crouch" ? <SlideLine /> : null}
    </span>
  );
});

/** A carried gun. A tap takes it, or puts it away when it is in the hands. `last`: with empty hands, the gun that was in them. */
function Plate({ button, slot, held, last, wait, loadout }: {
  button: Placed<GlassPlace>;
  slot: HudGun;
  held: boolean;
  last: boolean;
  wait: GunWait | null;
  loadout: WeaponLoadout;
}) {
  const { gun, rounds, magazine } = slot;
  if (!gun) return null;
  const mark = markUrl(gun, getLoadoutSight(loadout, gun), getLoadoutFinish(loadout, gun));
  // Without a start the gun is still down: its model is on the way.
  const loads = held && wait?.startedAt === null;
  return (
    <span
      className={`touch-plate${held ? " is-held" : ""}${last ? " is-last" : ""}${wait ? " is-waiting" : ""}${loads ? " is-loading" : ""}${rounds <= magazine * LOW_SHARE ? " is-low" : ""}`}
      data-place={button.place}
      style={boxOf(button)}
    >
      <b className="touch-plate__name">{getWeapon(gun).name}</b>
      <img key={mark} src={mark} alt="" decoding="sync" />
      <b className="touch-plate__rounds">{rounds}</b>
      {held ? <span className="touch-plate__magazine">{magazine}</span> : null}
      {loads ? <b className="touch-plate__loads">Loading</b> : null}
      {last ? <b className="touch-plate__away">Put away</b> : null}
      {wait ? <Line key={wait.startedAt} wait={wait} /> : null}
    </span>
  );
}

/**
 * The buttons on the glass. They are pictures: the fingers land on the element
 * around them (input/touch/touch-layer.ts), which also writes what is pressed.
 */
export default function TouchHud({ paused, loadout }: { paused: boolean; loadout: WeaponLoadout }) {
  const root = useRef<HTMLDivElement>(null);
  const safe = useRef<HTMLDivElement>(null);
  const ring = useRef<HTMLSpanElement>(null);
  const nub = useRef<HTMLSpanElement>(null);
  const sign = useRef<HTMLSpanElement>(null);
  const zoom = useRef<HTMLElement>(null);
  const { placed, opacity } = useSyncExternalStore(subscribeGlass, getGlass);
  const { wanted, lastGun, slotA, slotB, wait } = useLoadoutHud();
  // The card of a challenge has buttons of its own.
  const covered = isCardPhase(useRun().phase) || paused;

  useLayoutEffect(() => {
    if (!root.current || !safe.current || !ring.current || !nub.current || !sign.current || !zoom.current) return;
    return attachGlass({
      root: root.current, safe: safe.current, ring: ring.current, nub: nub.current, sign: sign.current, zoom: zoom.current,
    });
  }, []);

  const spotOf = (place: GlassPlace) => placed.find((button) => button.place === place);
  const stateOf = (slot: WeaponSlotId) =>
    ({ held: wanted === slot, last: wanted === null && lastGun === slot, wait: wanted === slot ? wait : null });
  const stick = spotOf("stick");
  const zoomSpot = spotOf("zoom");
  const long = spotOf("longGun");
  const short = spotOf("shortGun");
  return (
    <div
      ref={root}
      className={`touch-hud${covered ? " is-covered" : ""}`}
      style={{ "--touch-opacity": opacity } as CSSProperties}
      aria-hidden="true"
    >
      <div ref={safe} className="touch-safe"><i className="touch-edge" /></div>
      <span ref={ring} className="touch-stick" style={stick ? boxOf(stick) : undefined}>
        <Ground />
        <span ref={sign} className="touch-runner">
          <Ground />
          <svg className="touch-icon" viewBox="0 0 56 56"><Runner /></svg>
        </span>
        <span ref={nub} className="touch-nub"><Ground /></span>
      </span>
      {placed.map((button) => (
        ["stick", "zoom", "longGun", "shortGun"].includes(button.place) ? null : <Button key={button.place} button={button} />
      ))}
      <span className="touch-button in-zoom" data-place="zoom" style={zoomSpot ? boxOf(zoomSpot) : undefined}>
        <Ground />
        <b ref={zoom} className="touch-zoom" />
      </span>
      {long ? <Plate button={long} slot={slotA} {...stateOf("slotA")} loadout={loadout} /> : null}
      {short ? <Plate button={short} slot={slotB} {...stateOf("slotB")} loadout={loadout} /> : null}
    </div>
  );
}
