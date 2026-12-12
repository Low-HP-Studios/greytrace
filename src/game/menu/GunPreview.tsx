import { useEffect, useState } from "react";
import { getWeapon, type WeaponId } from "../weapons/catalog";
import { getGunThumbnail } from "./gun-thumbnails";

/** A still picture of one gun (see gun-thumbnails.ts). */
export function GunPreview({ id, className }: { id: WeaponId; className?: string }) {
  const [shown, setShown] = useState<{ id: WeaponId; url: string | null } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void getGunThumbnail(id).then((url) => {
      if (!cancelled) setShown({ id, url });
    });
    return () => {
      cancelled = true;
    };
  }, [id]);

  // Keep the last picture up while the next one draws, so hovering is calm.
  const url = shown?.url ?? null;
  const ready = shown?.id === id;
  return (
    <div className={`gt-gun-preview${ready ? "" : " is-loading"}${className ? ` ${className}` : ""}`}>
      {url ? <img src={url} alt={`${getWeapon(shown?.id ?? id).name} preview`} draggable={false} /> : null}
    </div>
  );
}
