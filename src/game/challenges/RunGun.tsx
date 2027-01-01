import { type KeyboardEvent, useEffect, useRef } from "react";
import { count } from "../career/career-numbers";
import type { ChallengeRecord } from "../career/career-data";
import { RACK_BAYS } from "../hud/rack/rack-places";
import { useBack } from "../menu/back";
import { listGuns } from "../menu/gun-list";
import { ListRow } from "../menu/kit/Pieces";
import { StillGun } from "../menu/StillGun";
import { closeOnBack } from "../phone/close-on-back";
import { isPhone } from "../phone/phone-profile";
import { loadGun } from "../scene/WeaponModels";
import { getLoadoutFinish, getWeapon, type WeaponId, type WeaponLoadout } from "../weapons/catalog";
import { getLoadoutSight } from "../weapons/sight-choice";

const KINDS = RACK_BAYS.map((bay) => ({ id: bay.id, name: bay.id === "primary" ? "Main guns" : "Sidearms", guns: listGuns(bay) }));
const ALL = KINDS.flatMap(({ guns }) => guns.map((id) => ({ id })));

export const RunGunPicture = ({ gun, loadout }: { gun: WeaponId; loadout: WeaponLoadout }) => (
  <span className="gt-ch-picture">
    <StillGun id={gun} finish={getLoadoutFinish(loadout, gun)} sight={getLoadoutSight(loadout, gun)} className="gt-ch-still" />
  </span>
);

/**
 * All guns to take into a run, each with its best in this challenge. It stands in the place of the numbers and goes
 * with a pick, Esc or back. The arrow keys only walk: a gun is taken with Enter, for it is then the one he carries.
 */
export function RunGunList({ gun, loadout, record, onPick, onClose }: {
  gun: WeaponId;
  loadout: WeaponLoadout;
  record: ChallengeRecord | null;
  onPick: (gun: WeaponId) => void;
  onClose: () => void;
}) {
  const rootRef = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  useEffect(() => {
    close.current = onClose;
  });
  useBack(onClose, true);
  useEffect(() => {
    const picked = rootRef.current?.querySelector<HTMLElement>('[aria-checked="true"]');
    picked?.focus({ preventScroll: true });
    picked?.scrollIntoView({ block: "nearest" });
    return closeOnBack(() => close.current());
  }, []);

  const onKeyDown = (event: KeyboardEvent) => {
    const by = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!by) return;
    event.preventDefault();
    const at = ALL.findIndex(({ id }) => id === (document.activeElement as HTMLElement | null)?.dataset.option);
    const { id } = ALL[(at + by + ALL.length) % ALL.length];
    rootRef.current?.querySelector<HTMLElement>(`[data-option="${id}"]`)?.focus();
  };

  return (
    <div className="gt-ch-guns" ref={rootRef} role="radiogroup" aria-label="Gun for the run" onKeyDown={onKeyDown}>
      {KINDS.map(({ id: kind, name, guns }) => (
        <div key={kind} role="group" aria-label={name}>
          <h2 className="gt-label">{name}</h2>
          {guns.map((id) => {
            const best = record?.guns[id]?.best;
            return (
              <ListRow
                key={id}
                name={getWeapon(id).name}
                note={best ? `Best ${count(best.score)}` : "No run yet"}
                lit={best !== undefined}
                picked={id === gun}
                picture={<RunGunPicture gun={id} loadout={loadout} />}
                data-option={id}
                // As on the page of the guns: on a phone it loads from the touch on.
                onPointerDown={isPhone ? () => void loadGun(id, getLoadoutFinish(loadout, id)) : undefined}
                onClick={() => onPick(id)}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}
