import { type CSSProperties, memo, useLayoutEffect, useRef, useSyncExternalStore } from "react";
import { attachGlass, getGlass, type GlassButton, subscribeGlass } from "../../input/touch/touch-layer";
import type { GlassPlace } from "../../input/touch/touch-play";
import type { WeaponSlotId } from "../../Weapon";
import type { WeaponLoadout } from "../../weapons/catalog";
import { useIsCardUp } from "../card-up";
import { useLoadoutHud } from "../loadout-hud-store";
import { useSlideWait } from "../slide-wait";
import { boxOf } from "./box-of";
import { ButtonFace, Ground } from "./ButtonFace";
import { GunPlate, Line } from "./GunPlate";
import { RunPlate } from "./RunPlate";
import { Runner } from "./touch-icons";
import "./touch-hud.css";

const styleOf = (button: GlassButton): CSSProperties => ({ ...boxOf(button), "--touch-opacity": button.seen } as CSSProperties);

function SlideLine() {
  const wait = useSlideWait();
  return wait ? <Line key={wait.startedAt} wait={wait} /> : null;
}

const Button = memo(function Button({ button }: { button: GlassButton }) {
  const { place, inSheet } = button;
  return (
    <span className={`touch-button${inSheet ? " in-more" : ""}`} data-place={place} style={styleOf(button)}>
      <ButtonFace place={place} withWord={inSheet} />
      {place === "crouch" ? <SlideLine /> : null}
    </span>
  );
});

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
  const placed = useSyncExternalStore(subscribeGlass, getGlass);
  const { wanted, lastGun, slotA, slotB, wait } = useLoadoutHud();
  // A card has buttons of its own.
  const covered = useIsCardUp() || paused;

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
      className={`touch-hud${covered ? " is-covered" : ""}${wanted === null ? " has-empty-hands" : ""}`}
      aria-hidden="true"
    >
      <div ref={safe} className="touch-safe"><i className="touch-edge" /></div>
      <span ref={ring} className="touch-stick" style={stick ? styleOf(stick) : undefined}>
        <Ground />
        <span ref={sign} className="touch-runner">
          <Ground />
          <svg className="touch-icon" viewBox="0 0 56 56"><Runner /></svg>
        </span>
        <span ref={nub} className="touch-nub"><Ground /></span>
      </span>
      {placed.map((button) => {
        const { place, round } = button;
        if ((place === "reload" || place === "reset") && !round) return <RunPlate key={place} place={place} style={styleOf(button)} />;
        return ["stick", "zoom", "longGun", "shortGun"].includes(place) ? null : <Button key={place} button={button} />;
      })}
      <span className="touch-button in-zoom" data-place="zoom" style={zoomSpot ? styleOf(zoomSpot) : { display: "none" }}>
        <Ground />
        <b ref={zoom} className="touch-zoom" />
      </span>
      {long ? <GunPlate place="longGun" style={styleOf(long)} slot={slotA} {...stateOf("slotA")} loadout={loadout} /> : null}
      {short ? <GunPlate place="shortGun" style={styleOf(short)} slot={slotB} {...stateOf("slotB")} loadout={loadout} /> : null}
    </div>
  );
}
