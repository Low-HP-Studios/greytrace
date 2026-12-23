import { memo, useEffect, useState } from "react";
import { gameNow } from "../game-clock";
import { formatKeyCode } from "../settings-labels";
import type { ControlBindings } from "../types";
import type { WeaponSlotId } from "../Weapon";
import { getWeapon, WEAPON_IDS, type WeaponId } from "../weapons/catalog";
import { type GunWait, type HudGun, useLoadoutHud } from "./loadout-hud-store";
import "./gun-hud.css";

/** At this share of the magazine or less the number turns to the warning colour. */
const LOW_SHARE = 0.25;

/** Where a row stands: the big place at the bottom, or small above it. */
type RowPlace = "held" | "above" | "top" | "away";

// Outlines made from our own models by scripts/weapons/make-marks.mjs.
const markUrl = (gun: WeaponId) => `/assets/weapons/marks/${gun}.png`;
let marks: HTMLImageElement[] = [];

/** All marks are ready before a gun is picked: 20 KB together, decoded off the main thread. */
function loadMarks() {
  if (marks.length > 0) return;
  marks = WEAPON_IDS.map((gun) => {
    const image = new Image();
    image.src = markUrl(gun);
    image.decode().catch(() => undefined);
    return image;
  });
}

/** The key and the name; an action without a key has no cap. */
function RowHead({ keyCode, name }: { keyCode: string; name: string }) {
  const key = keyCode === "" ? "" : formatKeyCode(keyCode);
  return (
    <span className={`gun-row__head${key.length > 2 ? " has-long-key" : ""}`}>
      {key === "" ? null : <kbd className="gun-row__key">{key}</kbd>}
      <span className="gun-row__name">{name}</span>
    </span>
  );
}

/**
 * Runs to its full width and is gone when the gun can fire. The browser moves
 * it; mounted late (back from the pause menu) it starts where the wait is. It
 * stands empty as long as the gun waits for its model.
 */
function WaitLine({ wait: { startedAt, durationMs } }: { wait: GunWait }) {
  const [elapsed] = useState(() => startedAt === null ? 0 : gameNow() - startedAt);
  return (
    <span className="gun-row__line">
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

/** Lights the row up once when its gun is replaced by another. */
function NewGunFlash({ gun }: { gun: WeaponId }) {
  const [seen, setSeen] = useState({ gun, changes: 0 });
  if (seen.gun !== gun) setSeen({ gun, changes: seen.changes + 1 });
  return seen.changes > 0 ? <span key={seen.changes} className="gun-row__flash" /> : null;
}

const GunRow = memo(function GunRow({
  slot,
  place,
  keyCode,
  wait,
}: {
  slot: HudGun;
  place: RowPlace;
  keyCode: string;
  wait: GunWait | null;
}) {
  const { gun, rounds, magazine } = slot;
  if (!gun) return null;
  const low = rounds <= magazine * LOW_SHARE;
  return (
    <div
      className={`gun-row is-${place}${wait ? " is-waiting" : ""}${low ? " is-low" : ""}`}
      data-gun={gun}
    >
      <RowHead keyCode={keyCode} name={getWeapon(gun).name} />
      <img className="gun-row__mark" src={markUrl(gun)} alt="" decoding="sync" />
      {/* One cell per digit: the display face has no equal-width digits. */}
      <span className="gun-row__rounds">
        {Array.from(String(rounds), (digit, index) => <span key={index}>{digit}</span>)}
      </span>
      <span className="gun-row__magazine">/ {magazine}</span>
      {wait ? <WaitLine key={wait.startedAt} wait={wait} /> : null}
      <NewGunFlash gun={gun} />
    </div>
  );
});

const HandsRow = memo(function HandsRow({ held, keyCode }: { held: boolean; keyCode: string }) {
  return (
    <div className={`gun-row gun-row--hands is-${held ? "held" : "away"}`} aria-hidden={!held}>
      <RowHead keyCode={keyCode} name="Unarmed" />
      <svg className="gun-row__mark" viewBox="0 0 53 40" aria-hidden="true">
        <path d="M2 14h13l6-5h22c3 0 4.5 1.7 4.5 3.6 0 1-.4 1.9-1 2.5 1.7.6 2.7 1.9 2.7 3.6 0 1.5-.8 2.8-2 3.4 1 .7 1.6 1.8 1.6 3 0 2-1.5 3.5-3.5 3.7.4.6.6 1.2.6 1.9 0 1.9-1.5 3.3-3.7 3.3H23l-8-4H2z" />
        <path className="gaps" d="M31 15.5h15M31 21.7h16M31 27.9h13" />
      </svg>
    </div>
  );
});

/**
 * Both carried guns, lower right, for as long as play is on. The gun of the
 * last gun key has the big place at the bottom from the first frame, the other
 * stands small above it; on a switch they slide past each other. Empty hands
 * take the big place too, with both guns above.
 */
export const GunHud = memo(function GunHud({ keybinds }: { keybinds: ControlBindings }) {
  const { wanted, slotA, slotB, wait } = useLoadoutHud();
  useEffect(loadMarks, []);

  const placeOf = (slot: WeaponSlotId): RowPlace =>
    slot === wanted ? "held" : slot === "slotA" && wanted === null ? "top" : "above";
  return (
    <div className="gun-hud" role="group" aria-label="Guns">
      <GunRow
        slot={slotA}
        place={placeOf("slotA")}
        keyCode={keybinds.equipRifle}
        wait={wanted === "slotA" ? wait : null}
      />
      <GunRow
        slot={slotB}
        place={placeOf("slotB")}
        keyCode={keybinds.equipSniper}
        wait={wanted === "slotB" ? wait : null}
      />
      <HandsRow held={wanted === null} keyCode={keybinds.unarmSlot || keybinds.unarm} />
    </div>
  );
});
