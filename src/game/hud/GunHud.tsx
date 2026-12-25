import { memo, useEffect, useState } from "react";
import { gameNow } from "../game-clock";
import { formatKeyCode } from "../settings-labels";
import type { ControlBindings } from "../types";
import type { WeaponSlotId } from "../Weapon";
import { getWeapon, WEAPON_IDS, type WeaponId, type WeaponLoadout } from "../weapons/catalog";
import { getDefaultSight, getLoadoutSight, getSightChoices, isOtherSight, type SightId } from "../weapons/sight-choice";
import { KeyPrint } from "./KeyPrint";
import { type GunWait, type HudGun, useLoadoutHud } from "./loadout-hud-store";
import "./gun-hud.css";

/** At this share of the magazine or less the number turns to the warning colour. */
const LOW_SHARE = 0.25;

/** Where a row stands: big at the bottom, small in that same place (empty hands), or small above it. */
type RowPlace = "held" | "resting" | "above";

// Outlines made from our own models by scripts/weapons/make-marks.mjs.
const markUrl = (gun: WeaponId, sight: SightId) =>
  `/assets/weapons/marks/${isOtherSight(gun, sight) ? `${gun}.${sight}` : gun}.png`;
let marks: HTMLImageElement[] = [];

/** All marks are ready before a gun or a sight is picked: 30 KB together, decoded off the main thread. */
function loadMarks() {
  if (marks.length > 0) return;
  marks = WEAPON_IDS.flatMap((gun) =>
    [...new Set([getDefaultSight(gun), ...getSightChoices(gun)])].map((sight) => {
      const image = new Image();
      image.src = markUrl(gun, sight);
      image.decode().catch(() => undefined);
      return image;
    })
  );
}

/** The key and the name; an action without a key has no cap. */
function RowHead({ keyCode, name }: { keyCode: string; name: string }) {
  const long = keyCode !== "" && formatKeyCode(keyCode).length > 2;
  return (
    <span className={`gun-row__head${long ? " has-long-key" : ""}`}>
      {keyCode === "" ? null : <kbd className="gun-row__key"><KeyPrint code={keyCode} /></kbd>}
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
  loadout,
  place,
  keyCode,
  wait,
}: {
  slot: HudGun;
  loadout: WeaponLoadout;
  place: RowPlace;
  keyCode: string;
  wait: GunWait | null;
}) {
  const { gun, rounds, magazine } = slot;
  if (!gun) return null;
  const low = rounds <= magazine * LOW_SHARE;
  const mark = markUrl(gun, getLoadoutSight(loadout, gun));
  return (
    <div
      className={`gun-row is-${place}${wait ? " is-waiting" : ""}${low ? " is-low" : ""}`}
      data-gun={gun}
    >
      <RowHead keyCode={keyCode} name={getWeapon(gun).name} />
      {/* A new element for a new mark: one that gets another picture shows the old one for a frame more. */}
      <img key={mark} className="gun-row__mark" src={mark} alt="" decoding="sync" />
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

/**
 * Both carried guns, lower right, for as long as play is on. The gun of the
 * last gun key has the big place at the bottom from the first frame, the other
 * stands small above it; on a switch they slide past each other. With empty
 * hands both are small: the big one folds up, and its key and name stay put.
 */
export const GunHud = memo(function GunHud({ keybinds, loadout }: {
  keybinds: ControlBindings;
  /** For the sights on the guns; which guns they are comes with the ammo. */
  loadout: WeaponLoadout;
}) {
  const { wanted, lastGun, slotA, slotB, wait } = useLoadoutHud();
  useEffect(loadMarks, []);

  const placeOf = (slot: WeaponSlotId): RowPlace =>
    slot === wanted ? "held" : slot === lastGun ? "resting" : "above";
  return (
    <div className="gun-hud" role="group" aria-label="Guns">
      <GunRow
        slot={slotA}
        loadout={loadout}
        place={placeOf("slotA")}
        keyCode={keybinds.equipRifle}
        wait={wanted === "slotA" ? wait : null}
      />
      <GunRow
        slot={slotB}
        loadout={loadout}
        place={placeOf("slotB")}
        keyCode={keybinds.equipSniper}
        wait={wanted === "slotB" ? wait : null}
      />
    </div>
  );
});
