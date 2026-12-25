import { useEffect, useState } from "react";
import { getWeapon, type WeaponId } from "../weapons/catalog";
import { type FinishId, getFinish } from "../weapons/finishes/catalog";
import { getSightChoices, SIGHT_NAMES, type SightId } from "../weapons/sight-choice";
import { getGunThumbnail } from "./gun-thumbnails";

/** A still picture of one gun in its finish and with its sight (see gun-thumbnails.ts). */
export function GunPreview({
  id,
  finish,
  sight,
  className,
}: {
  id: WeaponId;
  finish: FinishId;
  sight: SightId;
  className?: string;
}) {
  const [shown, setShown] = useState<
    { id: WeaponId; finish: FinishId; sight: SightId; url: string | null } | null
  >(null);

  useEffect(() => {
    let cancelled = false;
    void getGunThumbnail(id, finish, sight).then((url) => {
      if (!cancelled) setShown({ id, finish, sight, url });
    });
    return () => {
      cancelled = true;
    };
  }, [id, finish, sight]);

  // Keep the last picture up while the next one draws, so hovering is calm.
  const url = shown?.url ?? null;
  const ready = shown?.id === id && shown.finish === finish && shown.sight === sight;
  const alt = shown &&
    `${getWeapon(shown.id).name}, ${getFinish(shown.finish).name} finish${
      getSightChoices(shown.id).length > 0 ? `, ${SIGHT_NAMES[shown.sight].toLowerCase()}` : ""
    }`;
  return (
    <div className={`gt-gun-preview${ready ? "" : " is-loading"}${className ? ` ${className}` : ""}`}>
      {url && shown
        ? <img src={url} alt={alt ?? ""} draggable={false} />
        : null}
    </div>
  );
}
