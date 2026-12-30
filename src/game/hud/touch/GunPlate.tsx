import { type CSSProperties, useState } from "react";
import { gameNow } from "../../game-clock";
import type { GlassPlace } from "../../input/touch/touch-play";
import { getLoadoutFinish, getWeapon, type WeaponLoadout } from "../../weapons/catalog";
import { getLoadoutSight } from "../../weapons/sight-choice";
import { markUrl } from "../gun-marks";
import type { GunWait, HudGun } from "../loadout-hud-store";

/** At this share of the magazine or less the number turns to the warning color. */
const LOW_SHARE = 0.25;

/** Runs to its full width, moved by the browser. Without a start it stands empty. */
export function Line({ wait: { startedAt, durationMs } }: { wait: GunWait }) {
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

/** A carried gun. A tap takes it, or puts it away when it is in the hands. `last`: with empty hands, the gun that was in them. */
export function GunPlate({ place, style, slot, held, last, wait, loadout }: {
  place?: GlassPlace;
  style: CSSProperties;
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
      data-place={place}
      style={style}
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
