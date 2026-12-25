import type { CSSProperties } from "react";
import { getPictureLayers, getPictureSize } from "../hud/rack/gun-pictures";
import type { WeaponId } from "../weapons/catalog";
import type { FinishId } from "../weapons/finishes/catalog";
import type { SightId } from "../weapons/sight-choice";

const percent = (part: number) => `${(part * 100).toFixed(3)}%`;

/**
 * A gun in its finish and with its sight as a still picture, from the files of the gun rack. `className`
 * gives the width, by the gun's length in metres (`--metres`) or its shape (`--ratio`, width to height).
 */
export function StillGun({ id, finish, sight, className }: {
  id: WeaponId;
  finish: FinishId;
  sight: SightId;
  className: string;
}) {
  const { width, height } = getPictureSize(id);
  return (
    <span
      className={className}
      style={{ "--metres": width.toFixed(4), "--ratio": (width / height).toFixed(3), aspectRatio: `${width} / ${height}` } as CSSProperties}
    >
      {getPictureLayers(id, finish, sight).map((layer) => (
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
