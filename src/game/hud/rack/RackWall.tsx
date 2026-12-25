import { type CSSProperties, memo } from "react";
import {
  getLoadoutFinish,
  getWeapon,
  type WeaponId,
  type WeaponLoadout,
} from "../../weapons/catalog";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getLoadoutSight, type SightId } from "../../weapons/sight-choice";
import { describeGun } from "./gun-facts";
import { getPictureLayers, getPictureSize } from "./gun-pictures";
import type { RackLookEvent } from "./rack-look";
import { RACK_BAYS } from "./rack-places";

const percent = (part: number) => `${(part * 100).toFixed(3)}%`;

/** A gun at the scale of its bay, so a small gun looks small. */
function GunPicture({ gun, finish, sight }: { gun: WeaponId; finish: FinishId; sight: SightId }) {
  const { width, height } = getPictureSize(gun);
  return (
    <span
      className="gt-rack-picture"
      style={{ "--metres": width.toFixed(4), aspectRatio: `${width} / ${height}` } as CSSProperties}
    >
      {getPictureLayers(gun, finish, sight).map((layer) => (
        <img
          key={layer.url}
          src={layer.url}
          alt=""
          draggable={false}
          style={{ left: percent(layer.left), top: percent(layer.top), width: percent(layer.width) }}
        />
      ))}
    </span>
  );
}

type GunCellProps = {
  gun: WeaponId;
  finish: FinishId;
  sight: SightId;
  keyName: string;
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
      aria-label={`${name}, ${describeGun(gun)}${tag ? `, ${tag}` : ""}, key ${keyName}`}
      // The enter comes too when the rack opens under a resting mouse: only a
      // move takes the look (rack-look.ts).
      onPointerEnter={() => stepLook({ type: "mouseEnter" })}
      onPointerMove={(event) => {
        if (event.movementX !== 0 || event.movementY !== 0) stepLook({ type: "mouseMove", gun });
      }}
      onFocus={() => stepLook({ type: "look", gun })}
      onClick={() => {
        onPick(gun);
        stepLook({ type: "look", gun });
      }}
    >
      <GunPicture gun={gun} finish={finish} sight={sight} />
      <kbd>{keyName}</kbd>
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
  keyNames: (code: string) => string;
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
                keyName={keyNames(code)}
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
