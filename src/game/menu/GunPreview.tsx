import { useEffect, useState } from "react";
import { getWeapon, type WeaponId } from "../weapons/catalog";
import { type FinishId, getFinish } from "../weapons/finishes/catalog";
import { getGunThumbnail } from "./gun-thumbnails";

/** A still picture of one gun in its finish (see gun-thumbnails.ts). */
export function GunPreview({
  id,
  finish,
  className,
}: {
  id: WeaponId;
  finish: FinishId;
  className?: string;
}) {
  const [shown, setShown] = useState<{ id: WeaponId; finish: FinishId; url: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getGunThumbnail(id, finish).then((url) => {
      if (!cancelled) setShown({ id, finish, url });
    });
    return () => {
      cancelled = true;
    };
  }, [id, finish]);

  // Keep the last picture up while the next one draws, so hovering is calm.
  const url = shown?.url ?? null;
  const ready = shown?.id === id && shown.finish === finish;
  return (
    <div className={`gt-gun-preview${ready ? "" : " is-loading"}${className ? ` ${className}` : ""}`}>
      {url && shown
        ? <img src={url} alt={`${getWeapon(shown.id).name}, ${getFinish(shown.finish).name} finish`} draggable={false} />
        : null}
    </div>
  );
}
