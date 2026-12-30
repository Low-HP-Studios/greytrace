import { memo } from "react";
import { StillGun } from "../../menu/StillGun";
import { isPhone } from "../../phone/phone-profile";
import { loadGun } from "../../scene/WeaponModels";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "../../weapons/catalog";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getLoadoutSight, type SightId } from "../../weapons/sight-choice";
import { describeGun } from "./gun-facts";
import type { RackLookEvent } from "./rack-look";
import { RACK_BAYS } from "./rack-places";

type GunCellProps = {
  gun: WeaponId;
  finish: FinishId;
  sight: SightId;
  /** null: no keys are shown, he has a controller. */
  keyName: string | null;
  /** "Slot 1", "Slot 2" or "In hand"; empty for a gun he does not carry. */
  tag: string;
  inHand: boolean;
  looked: boolean;
  stepLook: (event: RackLookEvent) => void;
  onPick: (gun: WeaponId) => void;
};

const GunCell = memo(function GunCell({
  gun,
  finish,
  sight,
  keyName,
  tag,
  inHand,
  looked,
  stepLook,
  onPick,
}: GunCellProps) {
  const { name } = getWeapon(gun);
  return (
    <button
      type="button"
      data-gun={gun}
      className={`gt-rack-gun${looked ? " is-looked" : ""}${inHand ? " is-in-hand" : ""}`}
      aria-label={`${name}, ${describeGun(gun)}${tag ? `, ${tag}` : ""}${keyName === null ? "" : `, key ${keyName}`}`}
      // The enter comes too when the rack opens under a resting mouse: only a
      // move takes the look (rack-look.ts).
      onPointerEnter={() => stepLook({ type: "mouseEnter" })}
      onPointerMove={(event) => {
        if (event.movementX !== 0 || event.movementY !== 0) stepLook({ type: "mouseMove", gun });
      }}
      // Only the carried guns are there on a phone: this one gets the time until the finger is up.
      onPointerDown={isPhone ? () => void loadGun(gun, finish) : undefined}
      onFocus={() => stepLook({ type: "look", gun })}
      onClick={() => {
        onPick(gun);
        stepLook({ type: "look", gun });
      }}
    >
      <StillGun id={gun} finish={finish} sight={sight} className="gt-rack-picture" />
      {keyName === null ? null : <kbd>{keyName}</kbd>}
      <span className="gt-rack-name">{name}</span>
      {tag ? <span className="gt-rack-tag">{tag}</span> : null}
    </button>
  );
});

type RackWallProps = {
  loadout: WeaponLoadout;
  /** The gun in the hands, or on its way there. */
  hand: WeaponId | null;
  look: WeaponId | null;
  keyNames: ((code: string) => string) | null;
  stepLook: (event: RackLookEvent) => void;
  onPick: (gun: WeaponId) => void;
};

/** Two bays of guns, each gun at the place of its key. */
export const RackWall = memo(function RackWall({
  loadout,
  hand,
  look,
  keyNames,
  stepLook,
  onPick,
}: RackWallProps) {
  return (
    <div className="gt-rack-bays" onPointerLeave={() => stepLook({ type: "mouseLeaveWall" })}>
      {RACK_BAYS.map(({ id, heads, places }, bay) => (
        <div key={id} className={`gt-rack-bay is-${id}`} data-solid>
          <div className="gt-rack-heads">
            {heads.map((head) => <h2 key={head}>{head}</h2>)}
          </div>
          <div className="gt-rack-places">
            {places.map(({ code, gun }) => (
              <GunCell
                key={gun}
                gun={gun}
                finish={getLoadoutFinish(loadout, gun)}
                sight={getLoadoutSight(loadout, gun)}
                keyName={keyNames && keyNames(code)}
                tag={hand === gun ? "In hand" : loadout[id] === gun ? `Slot ${bay + 1}` : ""}
                inHand={hand === gun}
                looked={look === gun}
                stepLook={stepLook}
                onPick={onPick}
              />
            ))}
          </div>
        </div>
      ))}
    </div>
  );
});
