import { memo } from "react";
import { StillGun } from "../../menu/StillGun";
import { isPhone } from "../../phone/phone-profile";
import { loadGun } from "../../scene/WeaponModels";
import { getWeapon, type WeaponId } from "../../weapons/catalog";
import type { FinishId } from "../../weapons/finishes/catalog";
import { getNextSight, listSights, SIGHT_NAMES, type SightId } from "../../weapons/sight-choice";
import { describeGun } from "./gun-facts";
import type { RackLookEvent } from "./rack-look";
import { SightIcon } from "./SightIcon";

type GunTileProps = {
  gun: WeaponId;
  finish: FinishId;
  sight: SightId;
  /** null: no keys are shown, he has a controller or a finger. */
  keyName: string | null;
  /** "In hand" or "Carried"; empty for a gun he does not carry. */
  tag: string;
  inHand: boolean;
  looked: boolean;
  /** On a phone or tablet one button, large enough for a finger, that takes the next sight; else a button for each. */
  oneSight: boolean;
  stepLook: (event: RackLookEvent) => void;
  onPick: (gun: WeaponId) => void;
  onSight: (gun: WeaponId, sight: SightId) => void;
};

/**
 * One gun of the menu: the whole tile takes it, and the small buttons in its corner only change its sight.
 * They are on the tile and not beside the list, so the mouse crosses no other gun on its way to them.
 */
export const GunTile = memo(function GunTile({
  gun,
  finish,
  sight,
  keyName,
  tag,
  inHand,
  looked,
  oneSight,
  stepLook,
  onPick,
  onSight,
}: GunTileProps) {
  const { name } = getWeapon(gun);
  const next = getNextSight(gun, sight);
  return (
    <div
      className={`gt-rack-gun${looked ? " is-looked" : ""}${inHand ? " is-in-hand" : ""}`}
      // The enter comes too when the menu opens under a resting mouse: only a
      // move takes the look (rack-look.ts).
      onPointerEnter={() => stepLook({ type: "mouseEnter" })}
      onPointerMove={(event) => {
        if (event.movementX !== 0 || event.movementY !== 0) stepLook({ type: "mouseMove", gun });
      }}
    >
      <button
        type="button"
        data-gun={gun}
        className="gt-rack-take"
        aria-label={`${name}, ${describeGun(gun)}${tag ? `, ${tag}` : ""}${keyName === null ? "" : `, key ${keyName}`}`}
        // Only the carried guns are there on a phone: this one gets the time until the finger is up.
        onPointerDown={isPhone ? () => void loadGun(gun, finish) : undefined}
        onFocus={() => stepLook({ type: "look", gun })}
        onClick={() => onPick(gun)}
      >
        <StillGun id={gun} finish={finish} sight={sight} className="gt-rack-picture" />
        {keyName === null ? null : <kbd>{keyName}</kbd>}
        <span className="gt-rack-name">{name}</span>
        {tag ? <span className="gt-rack-tag">{tag}</span> : null}
      </button>
      {next === null ? null : oneSight
        ? (
          <button
            type="button"
            data-sight={sight}
            className="gt-rack-sight is-on is-step"
            aria-label={`${name}: ${SIGHT_NAMES[sight]}, change`}
            onClick={() => {
              stepLook({ type: "look", gun });
              onSight(gun, next);
            }}
          >
            <SightIcon sight={sight} />
          </button>
        )
        : (
          <div className="gt-rack-sights" role="radiogroup" aria-label={`${name} sight`}>
            {listSights(gun).map((id) => (
              <button
                key={id}
                type="button"
                role="radio"
                data-sight={id}
                aria-checked={id === sight}
                aria-label={SIGHT_NAMES[id]}
                className={`gt-rack-sight${id === sight ? " is-on" : ""}`}
                onFocus={() => stepLook({ type: "look", gun })}
                onClick={() => onSight(gun, id)}
              >
                <SightIcon sight={id} />
              </button>
            ))}
          </div>
        )}
    </div>
  );
});
