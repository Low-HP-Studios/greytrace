import { useState } from "react";
import { getWeapon, PRIMARY_WEAPON_IDS, SIDEARM_WEAPON_IDS, type WeaponId } from "../weapons/catalog";
import { familyName, gunsOfFamily } from "./gun-values";
import type { Tuner, TunerSlot } from "./tuner-store";

const LISTS = [["Primary", PRIMARY_WEAPON_IDS], ["Sidearm", SIDEARM_WEAPON_IDS]] as const;

type GunBarProps = {
  tuner: Tuner;
  slot: TunerSlot;
  gun: WeaponId;
  onPick: (gun: WeaponId) => void;
};

/** Which gun the values below are about, and what can be done with all of them. */
export function GunBar({ tuner, slot, gun, onPick }: GunBarProps) {
  const [copied, setCopied] = useState<{ gun: WeaponId; text: string } | null>(null);
  const { name } = getWeapon(gun);
  const values = tuner.book.tabs.flatMap((tab) => tab.groups).flatMap((group) =>
    group.gun === undefined ? [] : group.values.filter(({ field }) => field !== undefined).map((value) => ({ gun: group.gun!, value }))
  );
  const changedOn = (id: WeaponId) => values.filter((entry) => entry.gun === id && entry.value.key in slot.values);
  const changed = changedOn(gun);

  const copy = () => {
    const wanted: Record<string, number> = {};
    const reached = new Set<WeaponId>();
    const taken = new Set<string>();
    for (const other of gunsOfFamily(gun)) {
      if (other === gun) continue;
      for (const { value } of changed) {
        const twin = values.find((entry) => entry.gun === other && entry.value.field === value.field)?.value;
        if (!twin) continue;
        wanted[twin.key] = slot.values[value.key];
        reached.add(other);
        taken.add(value.key);
      }
    }
    tuner.put(wanted);
    const left = changed.filter(({ value }) => !taken.has(value.key)).map(({ value }) => value.name);
    const names = [...reached].map((id) => getWeapon(id).name).join(", ");
    setCopied({
      gun,
      text: (reached.size > 0 ? `Copied to ${names}, where they have the same value.` : "The other guns do not have this value.") +
        (reached.size > 0 && left.length > 0 ? ` Only on this gun: ${left.join(", ")}.` : ""),
    });
  };

  return (
    <div className="gt-tune-gun">
      <div className="gt-tune-line">
        <select aria-label="Gun" value={gun} onChange={(event) => onPick(event.currentTarget.value as WeaponId)}>
          {LISTS.map(([label, ids]) => (
            <optgroup key={label} label={label}>
              {ids.map((id) => {
                const count = changedOn(id).length;
                return <option key={id} value={id}>{getWeapon(id).name}{count > 0 ? ` (${count} changed)` : ""}</option>;
              })}
            </optgroup>
          ))}
        </select>
        <button
          type="button"
          className="gt-tune-small"
          disabled={changed.length === 0}
          onClick={() => tuner.reset(changed.map(({ value }) => value.key))}
        >
          Reset {name}
        </button>
        <button
          type="button"
          className="gt-tune-small"
          disabled={changed.length === 0}
          title={`Gives the values you changed on the ${name} to ${gunsOfFamily(gun).filter((id) => id !== gun).map((id) => getWeapon(id).name).join(", ")}`}
          onClick={copy}
        >
          Copy to all {familyName(gun)} guns
        </button>
      </div>
      {copied?.gun === gun ? <p className="gt-tune-hint" role="status">{copied.text}</p> : null}
    </div>
  );
}
