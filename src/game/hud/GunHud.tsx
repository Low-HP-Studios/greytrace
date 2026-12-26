import { memo, useState } from "react";
import { gameNow } from "../game-clock";
import { formatKeyCode } from "../settings-labels";
import { useDevice } from "../input/hands";
import type { PadPicture } from "../input/pad/pad-names";
import { usePadPicture } from "../input/use-pad-look";
import type { ControlBindings } from "../types";
import type { WeaponSlotId } from "../Weapon";
import { getLoadoutFinish, getWeapon, type WeaponId, type WeaponLoadout } from "../weapons/catalog";
import { getLoadoutSight } from "../weapons/sight-choice";
import { markUrl } from "./gun-marks";
import { KeyPrint } from "./KeyPrint";
import { PadPicturePrint } from "./PadPrint";
import { type GunWait, type HudGun, useLoadoutHud } from "./loadout-hud-store";
import "./gun-hud.css";

/** At this share of the magazine or less the number turns to the warning colour. */
const LOW_SHARE = 0.25;

/** Where a row stands: big at the bottom, small in that same place (empty hands), or small above it. */
type RowPlace = "held" | "resting" | "above";

/** The key and the name; an action without a key has no cap. Other devices than the mouse have no keys, a controller may have a button. */
function RowHead({ keyCode, button, name }: { keyCode: string; button: PadPicture | null; name: string }) {
  const code = useDevice() === "mouse" ? keyCode : "";
  const long = code !== "" && formatKeyCode(code).length > 2;
  return (
    <span className={`gun-row__head${long ? " has-long-key" : ""}`}>
      {code === "" ? null : <kbd className="gun-row__key"><KeyPrint code={code} /></kbd>}
      {button ? <PadPicturePrint picture={button} /> : null}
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
  button,
  wait,
}: {
  slot: HudGun;
  loadout: WeaponLoadout;
  place: RowPlace;
  keyCode: string;
  button: PadPicture | null;
  wait: GunWait | null;
}) {
  const { gun, rounds, magazine } = slot;
  if (!gun) return null;
  const low = rounds <= magazine * LOW_SHARE;
  const mark = markUrl(gun, getLoadoutSight(loadout, gun), getLoadoutFinish(loadout, gun));
  return (
    <div
      className={`gun-row is-${place}${wait ? " is-waiting" : ""}${low ? " is-low" : ""}`}
      data-gun={gun}
    >
      <RowHead keyCode={keyCode} button={button} name={getWeapon(gun).name} />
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
export const GunHud = memo(function GunHud({ keybinds, loadout, pickingGuns }: {
  keybinds: ControlBindings;
  /** For the sights and collections on the guns; which guns they are comes with the ammo. */
  loadout: WeaponLoadout;
  /** The gun rack is open: other buttons work there. */
  pickingGuns: boolean;
}) {
  const { wanted, lastGun, slotA, slotB, wait } = useLoadoutHud();
  // One button takes the other gun, so in play only that one has a picture.
  const other = usePadPicture("otherGun");

  const placeOf = (slot: WeaponSlotId): RowPlace =>
    slot === wanted ? "held" : slot === lastGun ? "resting" : "above";
  const buttonOf = (slot: WeaponSlotId): PadPicture | null =>
    other && pickingGuns ? (slot === "slotA" ? "l1" : "r1") : placeOf(slot) === "above" ? other : null;
  return (
    <div className="gun-hud" role="group" aria-label="Guns">
      <GunRow
        slot={slotA}
        loadout={loadout}
        place={placeOf("slotA")}
        keyCode={keybinds.equipRifle}
        button={buttonOf("slotA")}
        wait={wanted === "slotA" ? wait : null}
      />
      <GunRow
        slot={slotB}
        loadout={loadout}
        place={placeOf("slotB")}
        keyCode={keybinds.equipSniper}
        button={buttonOf("slotB")}
        wait={wanted === "slotB" ? wait : null}
      />
    </div>
  );
});
